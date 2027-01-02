"""Частота актуализации активов и ежедневная сводка для чата."""

from __future__ import annotations

import calendar
import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from models import AiChatMessage, Item, ItemBalanceCheckpoint, User
from timezones import effective_timezone

logger = logging.getLogger(__name__)

FREQUENCIES = ("DAILY", "WEEKLY", "MONTHLY", "SEMIANNUAL", "YEARLY", "NEVER")
SETTLEMENT_TYPE = "counterparty_settlements"
REMINDER_HOUR = 8
ROBOT_PERSONA_ID = "robot"

FREQUENCY_LABELS = {
    "DAILY": "раз в день",
    "WEEKLY": "раз в неделю",
    "MONTHLY": "раз в месяц",
    "SEMIANNUAL": "раз в полгода",
    "YEARLY": "раз в год",
}


def normalize_frequency(value: str | None, *, default: str = "MONTHLY") -> str:
    raw = (value or default).strip().upper()
    if raw not in FREQUENCIES:
        raise ValueError(
            "Частота актуализации: раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать"
        )
    return raw


def mark_item_actualized(item: Item, when: datetime | None = None) -> None:
    moment = when or datetime.now(timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    item.last_actualized_at = moment


def mark_instrument_actualized_from_tx(item: Item | None, transaction_type: str | None) -> None:
    if item is None:
        return
    if (transaction_type or "").upper() != "ACTUAL":
        return
    if not item.instrument_id:
        return
    mark_item_actualized(item)


def _add_months(day: date, months: int) -> date:
    month_index = day.month - 1 + months
    year = day.year + month_index // 12
    month = month_index % 12 + 1
    last = calendar.monthrange(year, month)[1]
    return date(year, month, min(day.day, last))


def next_due_date(item: Item, tz_name: str) -> date:
    zone = ZoneInfo(tz_name)
    last = item.last_actualized_at
    if last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    last_day = last.astimezone(zone).date()
    freq = (item.actualization_frequency or "MONTHLY").upper()
    if freq == "DAILY":
        return last_day + timedelta(days=1)
    if freq == "WEEKLY":
        return last_day + timedelta(days=7)
    if freq == "SEMIANNUAL":
        return _add_months(last_day, 6)
    if freq == "YEARLY":
        return _add_months(last_day, 12)
    return _add_months(last_day, 1)


def item_in_reminder_scope(item: Item) -> bool:
    if item.archived_at is not None or item.closed_at is not None:
        return False
    if item.type_code == SETTLEMENT_TYPE:
        return False
    if item.card_account_id is not None:
        return False
    return True


def item_actualization_state(
    item: Item, tz_name: str, today: date
) -> tuple[bool, bool]:
    """Возвращает (пора ли актуализировать, просрочено ли), по действующим правилам."""
    if not item_in_reminder_scope(item):
        return False, False
    if (item.actualization_frequency or "MONTHLY").upper() == "NEVER":
        return False, False
    due_on = next_due_date(item, tz_name)
    if today < due_on:
        return False, False
    return True, today > due_on


def item_actualization_due(item: Item, tz_name: str, today: date) -> bool:
    """Нужно ли показывать бейдж «Требуется актуализация» у актива."""
    due, _overdue = item_actualization_state(item, tz_name, today)
    return due


def due_items_for_user(db: Session, user: User, today: date) -> list[tuple[Item, bool]]:
    tz_name = effective_timezone(user)
    rows = (
        db.query(Item)
        .filter(
            Item.user_id == user.id,
            Item.archived_at.is_(None),
            Item.closed_at.is_(None),
        )
        .order_by(Item.name.asc(), Item.id.asc())
        .all()
    )
    due: list[tuple[Item, bool]] = []
    for item in rows:
        is_due, is_overdue = item_actualization_state(item, tz_name, today)
        if is_due:
            due.append((item, is_overdue))
    return due


def actualization_chat_intro(due: list[tuple[Item, bool]]) -> str:
    has_assets = any((item.kind or "").upper() == "ASSET" for item, _overdue in due)
    has_liabilities = any((item.kind or "").upper() == "LIABILITY" for item, _overdue in due)
    if has_assets and has_liabilities:
        what = "некоторые твои активы и обязательства"
    elif has_liabilities:
        what = "некоторые твои обязательства"
    else:
        what = "некоторые твои активы"
    return (
        f"Привет! Настало время обновить {what}. "
        "Пришли мне операции по ним и текущие остатки, чтобы я сверил."
    )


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


def _format_amount(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    whole, frac = divmod(abs(cents), 100)
    grouped = f"{whole:,}".replace(",", " ")
    if frac == 0:
        return f"{sign}{grouped}"
    frac_text = f"{frac:02d}".rstrip("0")
    return f"{sign}{grouped},{frac_text}"


def _format_checkpoint_at(moment: datetime, tz_name: str) -> str:
    zone = ZoneInfo(tz_name)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    local = moment.astimezone(zone)
    label = f"{local.day} {_MONTHS_RU[local.month - 1]}"
    if local.year != datetime.now(zone).year:
        label = f"{label} {local.year}"
    if local.hour or local.minute:
        label = f"{label} {local:%H:%M}"
    return label


def latest_checkpoints_by_item(
    db: Session, item_ids: list[int]
) -> dict[int, ItemBalanceCheckpoint]:
    if not item_ids:
        return {}
    rows = (
        db.query(ItemBalanceCheckpoint)
        .filter(ItemBalanceCheckpoint.item_id.in_(item_ids))
        .order_by(
            ItemBalanceCheckpoint.checkpoint_at.desc(),
            ItemBalanceCheckpoint.id.desc(),
        )
        .all()
    )
    latest: dict[int, ItemBalanceCheckpoint] = {}
    for row in rows:
        latest.setdefault(row.item_id, row)
    return latest


def _checkpoint_payload(checkpoint: ItemBalanceCheckpoint | None) -> dict | None:
    if checkpoint is None:
        return None
    return {
        "checkpoint_at": checkpoint.checkpoint_at.isoformat(),
        "stated_balance_cents": checkpoint.stated_balance_cents,
    }


def _item_payload(
    item: Item, checkpoint: ItemBalanceCheckpoint | None
) -> dict:
    return {
        "id": item.id,
        "name": item.name,
        "type_code": item.type_code,
        "card_kind": item.card_kind,
        "currency_code": item.currency_code,
        "counterparty_id": item.counterparty_id,
        "checkpoint": _checkpoint_payload(checkpoint),
    }


def _checkpoint_text(
    item: Item, checkpoint: ItemBalanceCheckpoint | None, tz_name: str
) -> str:
    if checkpoint is None:
        return "контрольной точки нет"
    amount = _format_amount(checkpoint.stated_balance_cents)
    when = _format_checkpoint_at(checkpoint.checkpoint_at, tz_name)
    return f"{item.currency_code} {amount}, {when}"


def build_actualization_parts(
    due: list[tuple[Item, bool]],
    checkpoints: dict[int, ItemBalanceCheckpoint],
    tz_name: str,
) -> tuple[str, dict]:
    today_items = [item for item, overdue in due if not overdue]
    overdue_items = [item for item, overdue in due if overdue]
    lines = [actualization_chat_intro(due)]
    card = {"today": [], "overdue": []}
    for title, bucket, items in (
        ("Актуализировать сегодня", "today", today_items),
        ("Просрочено", "overdue", overdue_items),
    ):
        if not items:
            continue
        lines.extend(["", title])
        for item in items:
            checkpoint = checkpoints.get(item.id)
            card[bucket].append(_item_payload(item, checkpoint))
            lines.append(f"- {item.name}: {_checkpoint_text(item, checkpoint, tz_name)}")
    return "\n".join(lines), card


def post_assistant_message(
    db: Session,
    user: User,
    content: str,
    ui_cards: list[dict] | None = None,
) -> AiChatMessage:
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
    db.refresh(row)
    return row


def _reminder_due_to_send(user: User, now_local: datetime) -> bool:
    return user.actualization_reminder_sent_on != now_local.date()


def send_due_actualization_reminders(db: Session, user: User, now_local: datetime) -> bool:
    """Шлёт напоминание об актуализации, если оно включено и пора."""
    if not user.actualization_reminders_enabled:
        return False
    today = now_local.date()
    if not _reminder_due_to_send(user, now_local):
        return False
    due = due_items_for_user(db, user, today)
    if not due:
        return False
    tz_name = effective_timezone(user)
    checkpoints = latest_checkpoints_by_item(db, [item.id for item, _overdue in due])
    _content, card = build_actualization_parts(due, checkpoints, tz_name)
    from ai_chat.availability import user_has_ai_chat

    posted_to_chat = user_has_ai_chat(db, user)
    if posted_to_chat:
        post_assistant_message(
            db,
            user,
            actualization_chat_intro(due),
            [{"kind": "actualization", "payload": card}],
        )
    user.actualization_reminder_sent_on = today
    user.actualization_reminder_sent_at = datetime.now(timezone.utc)
    db.add(user)
    db.commit()
    try:
        from push_notify import send_chat_push

        send_chat_push(
            db,
            user,
            "Актуализация счетов",
            url="/assistant" if posted_to_chat else "/assets",
        )
    except Exception:
        logger.exception("Failed to send actualization push for user %s", user.id)
    return True
