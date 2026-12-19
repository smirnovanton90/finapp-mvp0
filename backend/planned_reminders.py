"""Напоминания о сегодняшних и просроченных плановых платежах."""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from actualization import REMINDER_TEST_INTERVAL, ROBOT_PERSONA_ID
from models import AiChatMessage, Item, Transaction, User
from timezones import effective_timezone, transaction_instant

logger = logging.getLogger(__name__)

_PLANNED_CLOSED_STATUSES = ("REALIZED", "SKIPPED")


def _reminder_due_to_send(user: User, now_local: datetime) -> bool:
    if REMINDER_TEST_INTERVAL is not None:
        last = user.planned_payment_reminder_sent_at
        if last is None:
            return True
        if last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        return datetime.now(timezone.utc) - last >= REMINDER_TEST_INTERVAL
    from notification_schedule import repeat_is_due

    return repeat_is_due(
        user.planned_payment_reminder_sent_on,
        now_local.date(),
        user.planned_payment_reminder_repeat,
    )


def due_planned_payments(
    db: Session, user: User, today: date, tz_name: str
) -> tuple[list[tuple[Transaction, str, date]], list[tuple[Transaction, str, date]]]:
    zone = ZoneInfo(tz_name)
    rows = (
        db.query(Transaction, Item.currency_code)
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.transaction_type == "PLANNED",
            Transaction.status.notin_(_PLANNED_CLOSED_STATUSES),
            Transaction.is_split_parent.is_(False),
        )
        .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        .all()
    )
    today_rows: list[tuple[Transaction, str, date]] = []
    overdue_rows: list[tuple[Transaction, str, date]] = []
    for tx, currency_code in rows:
        local_day = transaction_instant(tx.transaction_date, tx.timezone).astimezone(zone).date()
        packed = (tx, (currency_code or "RUB").upper(), local_day)
        if local_day < today:
            overdue_rows.append(packed)
        elif local_day == today:
            today_rows.append(packed)
    return today_rows, overdue_rows


def upcoming_planned_payments(
    db: Session, user: User, today: date, tz_name: str, days: int = 3
) -> list[tuple[Transaction, str, date]]:
    zone = ZoneInfo(tz_name)
    last_day = today + timedelta(days=days)
    rows = (
        db.query(Transaction, Item.currency_code)
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.transaction_type == "PLANNED",
            Transaction.status.notin_(_PLANNED_CLOSED_STATUSES),
            Transaction.is_split_parent.is_(False),
        )
        .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        .all()
    )
    upcoming: list[tuple[Transaction, str, date]] = []
    for tx, currency_code in rows:
        local_day = transaction_instant(tx.transaction_date, tx.timezone).astimezone(zone).date()
        if today < local_day <= last_day:
            upcoming.append((tx, (currency_code or "RUB").upper(), local_day))
    return upcoming


def burning_payments_chat(
    today_rows: list[tuple[Transaction, str, date]],
    overdue_rows: list[tuple[Transaction, str, date]],
) -> str:
    if today_rows and overdue_rows:
        what = "запланированные на сегодня и просроченные платежи"
    elif overdue_rows:
        what = "просроченные платежи"
    else:
        what = "запланированные на сегодня платежи"
    return f"Привет! У тебя есть {what}."


def upcoming_payments_chat(horizon: int) -> str:
    if horizon <= 1:
        when = "ближайший день"
    else:
        when = f"ближайшие {horizon} дня" if horizon < 5 else f"ближайшие {horizon} дней"
    return f"Привет! У тебя есть запланированные на {when} платежи."


def build_planned_payment_card(
    today_rows: list[tuple[Transaction, str, date]],
    overdue_rows: list[tuple[Transaction, str, date]],
) -> dict:
    return {
        "today": [{"id": tx.id} for tx, _currency, _day in today_rows],
        "overdue": [{"id": tx.id} for tx, _currency, _day in overdue_rows],
    }


def _post_robot_message(
    db: Session,
    user: User,
    content: str,
    ui_cards: list[dict] | None = None,
) -> None:
    from ai_chat.memory import get_or_create_primary_thread

    thread = get_or_create_primary_thread(db, user)
    row = AiChatMessage(
        thread_id=thread.id,
        role="assistant",
        content=content,
        persona_id=ROBOT_PERSONA_ID,
        ui_cards_json=ui_cards,
    )
    db.add(row)
    thread.updated_at = datetime.now(timezone.utc)
    db.add(thread)
    db.commit()


def send_due_planned_payment_reminders(db: Session, user: User, now_local: datetime) -> bool:
    """Шлёт напоминание о плановых платежах, если оно включено и есть что показать."""
    if not user.planned_payment_reminders_enabled:
        return False
    today = now_local.date()
    if not _reminder_due_to_send(user, now_local):
        return False
    tz_name = effective_timezone(user)
    today_rows, overdue_rows = due_planned_payments(db, user, today, tz_name)
    if not today_rows and not overdue_rows:
        return False
    chat_text = burning_payments_chat(today_rows, overdue_rows)
    from ai_chat.availability import user_has_ai_chat

    posted_to_chat = user_has_ai_chat(db, user)
    if posted_to_chat:
        _post_robot_message(
            db,
            user,
            chat_text,
            [
                {
                    "kind": "planned_payments",
                    "payload": build_planned_payment_card(today_rows, overdue_rows),
                }
            ],
        )
    user.planned_payment_reminder_sent_on = today
    user.planned_payment_reminder_sent_at = datetime.now(timezone.utc)
    db.add(user)
    db.commit()
    try:
        from push_notify import send_chat_push

        send_chat_push(
            db,
            user,
            "Горящие платежи!",
            url="/assistant" if posted_to_chat else "/transactions?preset=planned",
        )
    except Exception:
        logger.exception("Failed to send planned payment push for user %s", user.id)
    return True


def send_upcoming_planned_payment_reminders(db: Session, user: User, now_local: datetime) -> bool:
    """Вечерняя сводка платежей на ближайшие 1–3 дня."""
    if not user.upcoming_payment_reminders_enabled:
        return False
    today = now_local.date()
    if user.upcoming_payment_reminder_sent_on == today:
        return False
    tz_name = effective_timezone(user)
    horizon = int(user.upcoming_payment_horizon_days or 3)
    rows = upcoming_planned_payments(db, user, today, tz_name, days=horizon)
    if not rows:
        return False
    from reminder_delivery import deliver_user_reminder

    deliver_user_reminder(
        db,
        user,
        chat_content=upcoming_payments_chat(horizon),
        push_text="Ближайшие платежи",
        fallback_url="/transactions?preset=planned",
        ui_cards=[
            {
                "kind": "upcoming_payments",
                "payload": {
                    "horizon_days": horizon,
                    "items": [{"id": tx.id} for tx, _currency, _day in rows],
                },
            }
        ],
    )
    user.upcoming_payment_reminder_sent_on = today
    db.add(user)
    db.commit()
    return True
