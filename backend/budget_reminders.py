"""Напоминания о доходных и расходных бюджетах: 80% и 100%."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy.orm import Session
from zoneinfo import ZoneInfo

from actualization import _format_amount
from goals import (
    _category_descendants,
    _current_goal_range,
    _goal_currency,
    _load_buckets_in_currency,
)
from models import BudgetReminderSend, Category, Goal, User
from reminder_delivery import deliver_user_reminder
from timezones import effective_timezone

THRESHOLD_WARN = 80
THRESHOLD_FULL = 100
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


def _period_end_label(day: date, today: date) -> str:
    label = f"{day.day} {_MONTHS_RU[day.month - 1]}"
    if day.year != today.year:
        label = f"{label} {day.year}"
    return label


def _alert_line(
    name: str,
    income: bool,
    threshold: int,
    used: int,
    limit: int,
    period_end: date,
    today: date,
    currency_code: str = "RUB",
) -> str:
    if threshold == THRESHOLD_FULL:
        if income:
            return f"Привет! Бюджет {name} полностью достигнут!"
        return f"Привет! Бюджет {name} полностью выбран!"
    remaining = max(0, limit - used)
    until = _period_end_label(period_end, today)
    amount = f"{currency_code} {_format_amount(remaining)}"
    if income:
        return (
            f"Привет! Доходы по бюджету {name} уже достигли 80%. "
            f"До {until} осталось получить {amount}!"
        )
    return (
        f"Привет! Расходы по бюджету {name} уже достигли 80%. "
        f"До {until} осталось потратить {amount}!"
    )


def _spent_by_goal(db: Session, user: User, goals: list[Goal], today) -> dict[int, int]:
    zone = ZoneInfo(effective_timezone(user))
    scopes = {row.id: row.scope for row in db.query(Category.id, Category.scope).all()}
    descendants = _category_descendants(db)
    ranges: dict[int, tuple] = {}
    window_start = None
    window_end = None
    for goal in goals:
        current = _current_goal_range(goal, today)
        ranges[goal.id] = current
        if not current:
            continue
        start, end = current
        window_start = start if window_start is None else min(window_start, start)
        window_end = end if window_end is None else max(window_end, end)
    buckets_by_currency: dict[str, dict[int, dict]] = {}
    if window_start and window_end:
        for currency in {_goal_currency(goal) for goal in goals}:
            buckets_by_currency[currency] = _load_buckets_in_currency(
                db, user, zone, window_start, window_end, currency
            )
    spent: dict[int, int] = {}
    for goal in goals:
        current = ranges.get(goal.id)
        if not current:
            spent[goal.id] = 0
            continue
        start, end = current
        direction = "INCOME" if scopes.get(goal.category_id) == "INCOME" else "EXPENSE"
        buckets = buckets_by_currency.get(_goal_currency(goal), {})
        total = 0
        for category_id in descendants.get(goal.category_id, {goal.category_id}):
            for day, dirs in buckets.get(category_id, {}).items():
                if start <= day <= end:
                    total += dirs.get(direction, 0)
        spent[goal.id] = total
    return spent


def send_due_budget_reminders(db: Session, user: User, now_local: datetime) -> bool:
    if not user.budget_reminders_enabled:
        return False
    today = now_local.date()
    goals = (
        db.query(Goal)
        .filter(
            Goal.user_id == user.id,
            Goal.deleted_at.is_(None),
            Goal.status_reminders_enabled.is_(True),
        )
        .all()
    )
    if not goals:
        return False
    scopes = {row.id: row.scope for row in db.query(Category.id, Category.scope).all()}
    tracked_goals = [
        goal
        for goal in goals
        if scopes.get(goal.category_id) in ("INCOME", "EXPENSE", "BOTH", None)
    ]
    if not tracked_goals:
        return False
    spent = _spent_by_goal(db, user, tracked_goals, today)
    already = {
        (row.goal_id, row.period_start, row.threshold)
        for row in db.query(BudgetReminderSend).filter(BudgetReminderSend.user_id == user.id).all()
    }
    alerts: list[tuple[Goal, int, int, int, bool, date]] = []
    for goal in tracked_goals:
        limit = int(goal.amount_rub or 0)
        if limit <= 0:
            continue
        current = _current_goal_range(goal, today)
        if not current:
            continue
        period_start, period_end = current
        used = spent.get(goal.id, 0)
        due_thresholds: list[int] = []
        if used * 100 >= limit * THRESHOLD_WARN:
            due_thresholds.append(THRESHOLD_WARN)
        if used >= limit:
            due_thresholds.append(THRESHOLD_FULL)
        income = scopes.get(goal.category_id) == "INCOME"
        for threshold in due_thresholds:
            key = (goal.id, period_start, threshold)
            if key in already:
                continue
            db.add(
                BudgetReminderSend(
                    user_id=user.id,
                    goal_id=goal.id,
                    period_start=period_start,
                    threshold=threshold,
                )
            )
            alerts.append((goal, threshold, used, limit, income, period_end))
    if not alerts:
        return False
    db.commit()
    reached_full = {
        goal.id
        for goal, threshold, _used, _limit, _income, _period_end in alerts
        if threshold == THRESHOLD_FULL
    }
    lines = []
    for goal, threshold, used, limit, income, period_end in alerts:
        if threshold == THRESHOLD_WARN and goal.id in reached_full:
            continue
        lines.append(
            _alert_line(
                goal.name,
                income,
                threshold,
                used,
                limit,
                period_end,
                today,
                _goal_currency(goal),
            )
        )
    if not lines:
        return False
    text = "\n\n".join(lines)
    goal_ids = []
    for goal, _threshold, _used, _limit, _income, _period_end in alerts:
        if goal.id not in goal_ids:
            goal_ids.append(goal.id)
    fallback = f"/budgets/{goal_ids[0]}" if len(goal_ids) == 1 else "/budgets"
    deliver_user_reminder(
        db,
        user,
        chat_content=text,
        push_text="Выполнение бюджета",
        fallback_url=fallback,
        ui_cards=[{"kind": "budget_alerts", "payload": {"ids": goal_ids}}],
    )
    return True
