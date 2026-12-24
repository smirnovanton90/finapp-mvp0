"""Уведомление «Посмотрите ваши итоги месяца» — 1-го числа каждого месяца."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from models import User
from monthly_summary import month_bounds, parse_month_key, previous_month_key
from reminder_delivery import deliver_user_reminder

MONTHLY_SUMMARY_PUSH_TEXT = "Посмотрите ваши итоги месяца"


def send_monthly_summary_reminder(
    db: Session, user: User, now_local: datetime
) -> bool:
    if not bool(getattr(user, "monthly_summary_reminders_enabled", True)):
        return False
    today = now_local.date()
    if today.day != 1:
        return False
    if getattr(user, "monthly_summary_reminder_sent_on", None) == today:
        return False

    current_month = f"{today.year:04d}-{today.month:02d}"
    target_month = previous_month_key(current_month)
    year, month = parse_month_key(target_month)
    _start, target_end = month_bounds(year, month)
    accounting_start = getattr(user, "accounting_start_date", None)
    if accounting_start is not None and accounting_start > target_end:
        return False

    user.monthly_summary_reminder_sent_on = today
    db.add(user)
    db.commit()

    url = f"/reports/monthly-summary?month={target_month}"
    deliver_user_reminder(
        db,
        user,
        chat_content=MONTHLY_SUMMARY_PUSH_TEXT,
        push_text=MONTHLY_SUMMARY_PUSH_TEXT,
        fallback_url=url,
        push_url=url,
    )
    return True
