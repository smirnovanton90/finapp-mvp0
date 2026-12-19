"""Проверка времени и частоты пользовательских уведомлений."""

from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from actualization import _add_months

FREQUENCIES = ("DAILY", "WEEKLY", "MONTHLY", "SEMIANNUAL", "YEARLY", "NEVER")
REPEAT_DAYS = {
    "DAILY": 1,
    "EVERY_2_DAYS": 2,
    "WEEKLY": 7,
}
BUDGET_MODES = ("IMMEDIATE", "DAILY")
SUMMARY_FREQUENCIES = ("WEEKLY", "MONTHLY", "BOTH")
UPCOMING_HORIZONS = (1, 2, 3)
DEPOSIT_ADVANCE_DAYS = (1, 3, 7, 14)


def repeat_is_due(sent_on: date | None, today: date, repeat: str | None) -> bool:
    frequency = (repeat or "DAILY").upper()
    if frequency == "NEVER":
        return False
    if sent_on is None:
        return True
    if frequency == "WEEKLY":
        return (today - sent_on).days >= 7
    if frequency == "MONTHLY":
        return today >= _add_months(sent_on, 1)
    if frequency == "SEMIANNUAL":
        return today >= _add_months(sent_on, 6)
    if frequency == "YEARLY":
        return today >= _add_months(sent_on, 12)
    need = REPEAT_DAYS.get(frequency, 1)
    return (today - sent_on).days >= need


def normalize_time(value: str) -> str:
    raw = (value or "").strip()
    parts = raw.split(":")
    if len(parts) != 2:
        raise ValueError("Время уведомления: ЧЧ:ММ")
    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError as exc:
        raise ValueError("Время уведомления: ЧЧ:ММ") from exc
    if hour < 0 or hour > 23 or minute < 0 or minute > 59:
        raise ValueError("Время уведомления: ЧЧ:ММ")
    return f"{hour:02d}:{minute:02d}"


def normalize_timezone(value: str) -> str:
    raw = (value or "").strip()
    try:
        ZoneInfo(raw)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError("Неизвестный часовой пояс") from exc
    return raw


def schedule_reached(now_local: datetime, hhmm: str | None) -> bool:
    stamp = normalize_time(hhmm or "08:00")
    hour, minute = (int(part) for part in stamp.split(":"))
    return (now_local.hour, now_local.minute) >= (hour, minute)


def reminder_now(timezone_name: str | None, fallback: str) -> datetime:
    name = (timezone_name or fallback or "Europe/Moscow").strip() or "Europe/Moscow"
    try:
        zone = ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo(fallback or "Europe/Moscow")
    return datetime.now(zone)


def normalize_hour(value: int) -> int:
    if value < 0 or value > 23:
        raise ValueError("Время уведомления: час от 0 до 23")
    return value


def normalize_repeat(value: str) -> str:
    raw = (value or "").strip().upper()
    if raw == "EVERY_2_DAYS":
        return "DAILY"
    if raw not in FREQUENCIES:
        raise ValueError("Частота: раз в день, неделю, месяц, полгода, год или не напоминать")
    return raw


def normalize_budget_mode(value: str) -> str:
    raw = (value or "").strip().upper()
    if raw not in BUDGET_MODES:
        raise ValueError("Бюджеты: сразу или раз в день")
    return raw


def normalize_summary_frequency(value: str) -> str:
    raw = (value or "").strip().upper()
    if raw not in SUMMARY_FREQUENCIES:
        raise ValueError("Финансовые результаты: раз в неделю, раз в месяц или оба")
    return raw


def normalize_weekday(value: int) -> int:
    if value < 0 or value > 6:
        raise ValueError("День недели: от понедельника до воскресенья")
    return value


def normalize_horizon(value: int) -> int:
    if value not in UPCOMING_HORIZONS:
        raise ValueError("Ближайшие платежи: за 1, 2 или 3 дня")
    return value


def normalize_advance_days(value: int) -> int:
    if value not in DEPOSIT_ADVANCE_DAYS:
        raise ValueError("Окончание вклада: за 1, 3, 7 или 14 дней")
    return value
