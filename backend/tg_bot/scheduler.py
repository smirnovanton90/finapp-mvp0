"""APScheduler jobs: Telegram notifications and period plan-snapshot baselines."""

import logging
from datetime import datetime
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import select

from db import SessionLocal
from models import Goal, Plan, User
from timezones import effective_timezone
from tg_bot.bot import get_bot
from tg_bot.services.notify import (
    build_notification_text,
    get_planned_transactions_for_notification,
)

logger = logging.getLogger(__name__)

_scheduler: AsyncIOScheduler | None = None
_default_tz = "Europe/Moscow"


def _get_users_to_notify(db) -> list[User]:
    """Пользователи с включёнными уведомлениями. Час сверяется в их поясе."""
    return (
        db.query(User)
        .filter(
            User.telegram_chat_id.isnot(None),
            User.telegram_notify_enabled == True,
            User.telegram_notify_hour.isnot(None),
            User.telegram_notify_minute.isnot(None),
        )
        .all()
    )


def _get_users_for_plan_baselines(db) -> list[User]:
    """Пользователи, у которых есть живые планы или бюджеты."""
    plan_user_ids = select(Plan.user_id).where(Plan.deleted_at.is_(None))
    goal_user_ids = select(Goal.user_id).where(Goal.deleted_at.is_(None))
    return (
        db.query(User)
        .filter(User.id.in_(plan_user_ids.union(goal_user_ids)))
        .all()
    )


async def _send_notifications_job() -> None:
    """Async job that runs every minute."""
    bot = get_bot()
    if not bot:
        return

    db = SessionLocal()
    try:
        users = _get_users_to_notify(db)

        for user in users:
            try:
                tz = ZoneInfo(effective_timezone(user))
                now = datetime.now(tz)
                if user.telegram_notify_hour != now.hour or user.telegram_notify_minute != now.minute:
                    continue
                target_date = now.date()
                today_txs, overdue_txs = get_planned_transactions_for_notification(
                    db, user, target_date
                )
                text = build_notification_text(today_txs, overdue_txs, target_date)
                await bot.send_message(chat_id=user.telegram_chat_id, text=text)
            except Exception as e:
                logger.exception("Failed to send notification to user %s: %s", user.id, e)
    finally:
        db.close()


async def _ensure_plan_baselines_job() -> None:
    """Раз в сутки: period baselines + on_change-срез при изменении плана/бюджетов."""
    from plan_snapshots import capture_daily_change_for_user, ensure_baselines_for_user

    db = SessionLocal()
    try:
        users = _get_users_for_plan_baselines(db)
        for user in users:
            try:
                ensure_baselines_for_user(db, user)
            except Exception:
                logger.exception("Failed plan baselines for user %s", user.id)
            capture_daily_change_for_user(db, user)
    finally:
        db.close()


def start_scheduler() -> None:
    """Start the notification scheduler."""
    global _scheduler
    if _scheduler:
        return

    _scheduler = AsyncIOScheduler(timezone=_default_tz)
    _scheduler.add_job(
        _send_notifications_job,
        "interval",
        minutes=1,
        id="telegram_notify",
    )
    _scheduler.add_job(
        _ensure_plan_baselines_job,
        "cron",
        hour=0,
        minute=10,
        id="plan_snapshot_baselines",
    )
    _scheduler.start()
    logger.info("Telegram notification scheduler started")


def stop_scheduler() -> None:
    """Stop the scheduler."""
    global _scheduler
    if _scheduler:
        _scheduler.shutdown(wait=False)
        _scheduler = None
        logger.info("Telegram notification scheduler stopped")
