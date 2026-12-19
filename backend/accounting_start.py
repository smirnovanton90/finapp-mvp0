"""Дата начала учёта: сдвиг назад и покрытие дат операций."""

from __future__ import annotations

from datetime import date as date_type

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from models import Item, User


def resolve_history_status(open_date: date_type, accounting_start_date: date_type) -> str:
    # Элементы, созданные в день начала учёта или раньше, считаются историческими.
    # Только элементы, созданные после дня начала учёта, считаются новыми.
    return "NEW" if open_date > accounting_start_date else "HISTORICAL"


def apply_accounting_start_date(
    db: Session,
    user: User,
    new_date: date_type,
    *,
    align_open_dates: bool = False,
    commit: bool = True,
) -> dict:
    """Move accounting start earlier. Later dates are rejected."""
    if new_date > date_type.today():
        raise HTTPException(
            status_code=400,
            detail="Accounting start date cannot be later than today.",
        )
    previous = user.accounting_start_date
    if previous is not None and new_date > previous:
        raise HTTPException(
            status_code=400,
            detail="Accounting start date cannot be later than the currently set date.",
        )

    aligned_ids: list[int] = []
    if align_open_dates and previous is not None and new_date < previous:
        # Счета, заведённые в день старта учёта, уже существовали раньше.
        # Без сдвига open_date операции до этой даты всё равно отклоняются.
        rows = (
            db.query(Item)
            .filter(
                Item.user_id == user.id,
                Item.archived_at.is_(None),
                Item.closed_at.is_(None),
                Item.open_date == previous,
                Item.open_date > new_date,
            )
            .all()
        )
        for item in rows:
            item.open_date = new_date
            aligned_ids.append(item.id)

    user.accounting_start_date = new_date
    db.add(user)
    db.flush()

    db.execute(
        text(
            """
            update items
               set start_date = :start_date,
                   history_status = case
                       when open_date > :start_date then 'NEW'
                       else 'HISTORICAL'
                   end
             where user_id = :user_id
            """
        ),
        {"start_date": new_date, "user_id": user.id},
    )

    if commit:
        db.commit()
        db.refresh(user)
    else:
        db.flush()
    return {
        "ok": True,
        "accounting_start_date": new_date.isoformat(),
        "previous_accounting_start_date": previous.isoformat() if previous else None,
        "aligned_item_ids": aligned_ids,
    }


def ensure_accounting_covers_date(
    db: Session,
    user: User,
    cover_date: date_type,
    items: list[Item] | None = None,
) -> None:
    """Сдвигает начало учёта и даты появления счетов, если операция раньше них."""
    today = date_type.today()
    target = cover_date if cover_date <= today else today
    previous = user.accounting_start_date
    if previous is None or target < previous:
        apply_accounting_start_date(
            db,
            user,
            target,
            align_open_dates=True,
            commit=False,
        )

    start = user.accounting_start_date
    if start is None:
        raise HTTPException(status_code=400, detail="Accounting start date is not set.")

    for item in items or []:
        if item is None:
            continue
        if item.open_date and cover_date < item.open_date:
            item.open_date = cover_date
        item.start_date = start
        if item.open_date:
            item.history_status = resolve_history_status(item.open_date, start)
        db.add(item)
    db.flush()
    db.refresh(user)
