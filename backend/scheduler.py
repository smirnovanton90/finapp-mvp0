"""APScheduler jobs: period plan-snapshot baselines and daily actualization reminders."""

import logging
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import select

from db import SessionLocal
from models import Goal, Plan, User
from timezones import effective_timezone

logger = logging.getLogger(__name__)

_scheduler: AsyncIOScheduler | None = None
_default_tz = "Europe/Moscow"


def _get_users_for_plan_baselines(db) -> list[User]:
    """Пользователи, у которых есть живые планы или бюджеты."""
    plan_user_ids = select(Plan.user_id).where(Plan.deleted_at.is_(None))
    goal_user_ids = select(Goal.user_id).where(Goal.deleted_at.is_(None))
    return (
        db.query(User)
        .filter(User.id.in_(plan_user_ids.union(goal_user_ids)))
        .all()
    )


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


async def _actualization_reminders_job() -> None:
    """Раз в минуту: уведомления по времени и частоте из личного кабинета."""
    from actualization import send_due_actualization_reminders
    from planned_reminders import send_due_planned_payment_reminders

    db = SessionLocal()
    try:
        users = db.query(User).all()
        for user in users:
            try:
                fallback_tz = effective_timezone(user)
                from budget_reminders import send_due_budget_reminders
                from deposit_reminders import send_due_deposit_reminders
                from notification_schedule import reminder_now, schedule_reached
                from period_summary_reminders import (
                    send_monthly_period_summary,
                    send_weekly_period_summary,
                )
                from planned_reminders import send_upcoming_planned_payment_reminders

                actualization_now = reminder_now(user.actualization_reminder_timezone, fallback_tz)
                if schedule_reached(
                    actualization_now, user.actualization_reminder_time
                ):
                    send_due_actualization_reminders(db, user, actualization_now)
                planned_now = reminder_now(user.planned_payment_reminder_timezone, fallback_tz)
                if schedule_reached(
                    planned_now, user.planned_payment_reminder_time
                ):
                    send_due_planned_payment_reminders(db, user, planned_now)
                deposit_now = reminder_now(user.deposit_reminder_timezone, fallback_tz)
                if schedule_reached(deposit_now, user.deposit_reminder_time):
                    send_due_deposit_reminders(db, user, deposit_now)
                summary_now = reminder_now(user.period_summary_timezone, fallback_tz)
                if schedule_reached(summary_now, user.period_summary_time):
                    send_weekly_period_summary(db, user, summary_now)
                    send_monthly_period_summary(db, user, summary_now)
                budget_now = reminder_now(user.timezone, fallback_tz)
                send_due_budget_reminders(db, user, budget_now)
                upcoming_now = reminder_now(user.upcoming_payment_reminder_timezone, fallback_tz)
                if schedule_reached(upcoming_now, user.upcoming_payment_reminder_time):
                    send_upcoming_planned_payment_reminders(db, user, upcoming_now)
            except Exception:
                logger.exception("Failed reminder for user %s", user.id)
                db.rollback()
    finally:
        db.close()


async def _cleanup_auth_storage_job() -> None:
    """Раз в сутки: чистит просроченные заявки, reset-токены и старые события rate limit."""
    from auth_service import cleanup_expired_auth_rows

    db = SessionLocal()
    try:
        cleanup_expired_auth_rows(db)
    except Exception:
        logger.exception("Failed auth storage cleanup")
        db.rollback()
    finally:
        db.close()


def start_scheduler() -> None:
    """Start the application scheduler."""
    global _scheduler
    if _scheduler:
        return

    _scheduler = AsyncIOScheduler(timezone=_default_tz)
    _scheduler.add_job(
        _ensure_plan_baselines_job,
        "cron",
        hour=0,
        minute=10,
        id="plan_snapshot_baselines",
    )
    _scheduler.add_job(
        _actualization_reminders_job,
        "interval",
        minutes=1,
        id="actualization_reminders",
    )
    _scheduler.add_job(
        _cleanup_auth_storage_job,
        "cron",
        hour=3,
        minute=20,
        id="auth_storage_cleanup",
    )
    _scheduler.start()
    logger.info("Application scheduler started")


def stop_scheduler() -> None:
    """Stop the scheduler."""
    global _scheduler
    if _scheduler:
        _scheduler.shutdown(wait=False)
        _scheduler = None
        logger.info("Application scheduler stopped")
