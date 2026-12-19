"""Напоминания об окончании вклада."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy.orm import Session

from models import DepositReminderSend, Item, User
from reminder_delivery import deliver_user_reminder

ADVANCE_DAYS = 3
_MONTHS_RU = (
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
)


def _deposit_date_label(end: date, today: date) -> str:
    if end == today:
        return "Сегодня"
    label = f"{end.day} {_MONTHS_RU[end.month - 1]}"
    if end.year != today.year:
        label = f"{label} {end.year}"
    return label


def deposit_chat_text(due: list[tuple[Item, str]], today: date) -> str:
    lines = []
    for item, _kind in due:
        end = item.deposit_end_date
        when = _deposit_date_label(end, today) if end is not None else "Сегодня"
        lines.append(f"Привет! {when} планируется окончание вклада {item.name}!")
    return "\n".join(lines)


def send_due_deposit_reminders(db: Session, user: User, now_local: datetime) -> bool:
    if not user.deposit_reminders_enabled:
        return False
    today = now_local.date()
    deposits = (
        db.query(Item)
        .filter(
            Item.user_id == user.id,
            Item.type_code == "deposit",
            Item.deposit_end_date.isnot(None),
            Item.archived_at.is_(None),
            Item.closed_at.is_(None),
        )
        .order_by(Item.deposit_end_date.asc(), Item.id.asc())
        .all()
    )
    if not deposits:
        return False
    already = {
        (row.item_id, row.end_date, row.kind)
        for row in db.query(DepositReminderSend).filter(DepositReminderSend.user_id == user.id).all()
    }
    due: list[tuple[Item, str]] = []
    for item in deposits:
        end = item.deposit_end_date
        if end is None:
            continue
        days_left = (end - today).days
        kind = None
        if days_left == 0:
            kind = "END"
        elif 1 <= days_left <= int(user.deposit_reminder_advance_days or ADVANCE_DAYS):
            kind = "ADVANCE"
        if kind is None or (item.id, end, kind) in already:
            continue
        db.add(
            DepositReminderSend(
                user_id=user.id,
                item_id=item.id,
                end_date=end,
                kind=kind,
            )
        )
        due.append((item, kind))
    if not due:
        return False
    db.commit()
    item_ids = [item.id for item, _kind in due]
    fallback = f"/assets/{item_ids[0]}" if len(item_ids) == 1 else "/assets"
    deliver_user_reminder(
        db,
        user,
        chat_content=deposit_chat_text(due, today),
        push_text="Окончание вклада",
        fallback_url=fallback,
        ui_cards=[
            {
                "kind": "deposit_reminders",
                "payload": {
                    "items": [
                        {
                            "id": item.id,
                            "name": item.name,
                            "end_date": item.deposit_end_date.isoformat(),
                            "kind": kind,
                        }
                        for item, kind in due
                    ]
                },
            }
        ],
    )
    return True
