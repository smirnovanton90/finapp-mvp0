"""Итог недели и месяца: чистые активы, доходы, расходы и бюджеты."""

from __future__ import annotations

import calendar
import logging
from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import Session
from zoneinfo import ZoneInfo

from actualization import _format_amount
from budget_reminders import _spent_by_goal
from models import Goal, Item, NetWorthSnapshot, Transaction, User
from reminder_delivery import deliver_user_reminder
from timezones import effective_timezone, transaction_instant

logger = logging.getLogger(__name__)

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


def current_net_worth_rub(db: Session, user: User) -> int:
    rows = (
        db.query(Item.kind, Item.current_value_rub)
        .filter(
            Item.user_id == user.id,
            Item.archived_at.is_(None),
            Item.closed_at.is_(None),
        )
        .all()
    )
    assets = 0
    liabilities = 0
    for kind, value in rows:
        amount = abs(int(value or 0))
        if kind == "LIABILITY":
            liabilities += amount
        else:
            assets += amount
    return assets - liabilities


def _save_snapshot(db: Session, user: User, as_of: date, net_worth: int) -> None:
    row = (
        db.query(NetWorthSnapshot)
        .filter(NetWorthSnapshot.user_id == user.id, NetWorthSnapshot.as_of == as_of)
        .first()
    )
    if row is None:
        db.add(NetWorthSnapshot(user_id=user.id, as_of=as_of, net_worth_rub=net_worth))
    else:
        row.net_worth_rub = net_worth
        db.add(row)


def _snapshot_on_or_before(db: Session, user: User, day: date) -> NetWorthSnapshot | None:
    return (
        db.query(NetWorthSnapshot)
        .filter(NetWorthSnapshot.user_id == user.id, NetWorthSnapshot.as_of <= day)
        .order_by(NetWorthSnapshot.as_of.desc())
        .first()
    )


def _cashflow(db: Session, user: User, start: date, end: date) -> tuple[int, int]:
    from main import (
        _convert_amount_between_currencies,
        _convert_amount_strict,
        _user_base_currency,
    )

    zone = ZoneInfo(effective_timezone(user))
    base_currency = _user_base_currency(user)
    rows = (
        db.query(
            Transaction.direction,
            Transaction.amount_primary_minor,
            Transaction.transaction_date,
            Transaction.timezone,
            Item.currency_code,
        )
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            Transaction.direction.in_(("INCOME", "EXPENSE")),
            Transaction.transaction_type == "ACTUAL",
            Transaction.transaction_date >= datetime.combine(start, time.min) - timedelta(days=1),
            Transaction.transaction_date <= datetime.combine(end, time.max) + timedelta(days=1),
        )
        .all()
    )
    income = 0
    expense = 0
    for row in rows:
        local_day = transaction_instant(row.transaction_date, row.timezone).astimezone(zone).date()
        if local_day < start or local_day > end:
            continue
        code = (row.currency_code or "RUB").upper()
        amount = row.amount_primary_minor or 0
        converted = _convert_amount_strict(
            amount, code, base_currency, local_day, db
        )
        if converted is None:
            converted = _convert_amount_between_currencies(
                amount, code, base_currency, local_day, db
            )
        if row.direction == "INCOME":
            income += converted
        else:
            expense += converted
    return income, expense


def _day_label(day: date) -> str:
    return f"{day.day} {_MONTHS_RU[day.month - 1]}"


def _build_summary(
    db: Session,
    user: User,
    *,
    title: str,
    start: date,
    end: date,
    today: date,
) -> str:
    from main import (
        _convert_amount_between_currencies,
        _convert_amount_strict,
        _user_base_currency,
    )
    from goals import _goal_amount_base, _goal_currency

    base_currency = _user_base_currency(user)
    net_rub = current_net_worth_rub(db, user)
    net = _convert_amount_strict(net_rub, "RUB", base_currency, today, db)
    if net is None:
        net = _convert_amount_between_currencies(
            net_rub, "RUB", base_currency, today, db
        )
    previous = _snapshot_on_or_before(db, user, start - timedelta(days=1))
    income, expense = _cashflow(db, user, start, end)
    lines = [
        title,
        f"Период: {_day_label(start)} — {_day_label(end)}.",
        f"Чистые активы: {base_currency} {_format_amount(net)}.",
    ]
    if previous is not None:
        delta_rub = net_rub - int(previous.net_worth_rub)
        delta = _convert_amount_strict(
            delta_rub, "RUB", base_currency, today, db
        )
        if delta is None:
            delta = _convert_amount_between_currencies(
                delta_rub, "RUB", base_currency, today, db
            )
        sign = "+" if delta > 0 else "−" if delta < 0 else ""
        lines.append(
            f"Изменение чистых активов: {sign}{base_currency} {_format_amount(abs(delta))}."
        )
    else:
        lines.append("Изменение чистых активов появится в следующем итоге.")
    lines.append(f"Доходы: {base_currency} {_format_amount(income)}.")
    lines.append(f"Расходы: {base_currency} {_format_amount(expense)}.")
    goals = (
        db.query(Goal)
        .filter(Goal.user_id == user.id, Goal.deleted_at.is_(None))
        .order_by(Goal.name.asc())
        .all()
    )
    if goals:
        spent = _spent_by_goal(db, user, goals, today)
        lines.append("Бюджеты:")
        for goal in goals:
            goal_currency = _goal_currency(goal)
            goal_amount = int(goal.amount_rub or 0)
            spent_native = int(spent.get(goal.id, 0))
            line = (
                f"- {goal.name}: {goal_currency} {_format_amount(spent_native)} "
                f"из {_format_amount(goal_amount)}"
            )
            if goal_currency != base_currency:
                goal_base = _goal_amount_base(
                    db, user, goal_amount, goal_currency, today
                )
                spent_base = _convert_amount_strict(
                    spent_native, goal_currency, base_currency, today, db
                )
                if spent_base is None:
                    spent_base = _convert_amount_between_currencies(
                        spent_native, goal_currency, base_currency, today, db
                    )
                line += (
                    f" (≈ {base_currency} {_format_amount(spent_base)} "
                    f"из {_format_amount(goal_base)})"
                )
            lines.append(line)
    _save_snapshot(db, user, today, net_rub)
    db.commit()
    return "\n".join(lines)


def _ai_period_analysis(db: Session, user: User, facts: str, period_label: str) -> str | None:
    from ai_chat.availability import user_has_ai_chat
    from ai_chat.credentials import PROVIDER_DEEPSEEK, PROVIDER_YANDEX, resolve_credentials
    from ai_chat.memory import get_or_create_primary_thread
    from ai_chat.providers import deepseek as deepseek_provider
    from ai_chat.providers import yandex as yandex_provider
    from ai_chat.usage import assert_platform_quota, record_usage

    if not user_has_ai_chat(db, user):
        return None
    thread = get_or_create_primary_thread(db, user)
    preferred = (thread.provider or "").strip().lower()
    creds = None
    if preferred in (PROVIDER_DEEPSEEK, PROVIDER_YANDEX):
        creds = resolve_credentials(db, user, preferred)
    if creds is None:
        creds = resolve_credentials(db, user, PROVIDER_DEEPSEEK) or resolve_credentials(
            db, user, PROVIDER_YANDEX
        )
    if creds is None:
        return None
    try:
        assert_platform_quota(db, user, billed_to=creds.source)
    except RuntimeError:
        logger.info("Period summary AI skipped: quota exhausted for user %s", user.id)
        return None
    messages = [
        {
            "role": "system",
            "content": (
                "Ты Финатик, финансовый помощник. Пиши по-русски, тепло и кратко. "
                "Сделай анализ финансовых результатов пользователя за указанный период. "
                "Опирайся только на переданные цифры и не выдумывай данные. "
                "2–5 коротких абзацев, без списков ради списков. "
                "Можно дать один практичный вывод."
            ),
        },
        {
            "role": "user",
            "content": f"Период: {period_label}.\n\nДанные:\n{facts}",
        },
    ]
    try:
        if creds.provider == PROVIDER_YANDEX:
            folder_id = creds.folder_id or ""
            if not folder_id:
                return None
            model = (creds.default_model or "yandexgpt/latest").strip()
            raw = yandex_provider.chat_completions(
                api_key=creds.api_key,
                folder_id=folder_id,
                model=model,
                messages=messages,
                tools=None,
                base_url=creds.base_url,
                timeout_s=40.0,
            )
        else:
            model = (creds.default_model or "deepseek-chat").strip() or "deepseek-chat"
            raw = deepseek_provider.chat_completions(
                api_key=creds.api_key,
                model=model,
                messages=messages,
                tools=None,
                base_url=creds.base_url,
                timeout_s=40.0,
            )
        try:
            record_usage(
                db,
                user,
                raw=raw,
                provider=creds.provider,
                model=model,
                billed_to=creds.source,
                source="period_summary",
                messages=messages,
            )
        except Exception:
            logger.exception("Period summary usage record failed for user %s", user.id)
        choice = (raw.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        text = str(msg.get("content") or "").strip()
        return text or None
    except Exception:
        logger.exception("Period summary AI analysis failed for user %s", user.id)
        return None


def _period_chat_text(db: Session, user: User, facts: str, period_label: str) -> str:
    analysis = _ai_period_analysis(db, user, facts, period_label)
    return analysis or facts


def send_weekly_period_summary(db: Session, user: User, now_local: datetime) -> bool:
    if not user.period_summary_reminders_enabled:
        return False
    today = now_local.date()
    frequency = (user.period_summary_frequency or "BOTH").upper()
    if frequency not in ("WEEKLY", "BOTH"):
        return False
    weekday = int(user.period_summary_weekday if user.period_summary_weekday is not None else 0)
    if today.weekday() != weekday or user.period_summary_weekly_sent_on == today:
        return False
    end = today - timedelta(days=1)
    start = end - timedelta(days=6)
    text = _build_summary(
        db,
        user,
        title="Итог недели.",
        start=start,
        end=end,
        today=today,
    )
    user.period_summary_weekly_sent_on = today
    db.add(user)
    db.commit()
    deliver_user_reminder(
        db,
        user,
        chat_content=_period_chat_text(db, user, text, "неделя"),
        push_text="Финансовые результаты недели",
        fallback_url="/dashboard",
    )
    return True


def send_monthly_period_summary(db: Session, user: User, now_local: datetime) -> bool:
    if not user.period_summary_reminders_enabled:
        return False
    today = now_local.date()
    frequency = (user.period_summary_frequency or "BOTH").upper()
    if frequency not in ("MONTHLY", "BOTH"):
        return False
    last_day = calendar.monthrange(today.year, today.month)[1]
    if today.day != last_day or user.period_summary_monthly_sent_on == today:
        return False
    start = today.replace(day=1)
    text = _build_summary(
        db,
        user,
        title="Итог месяца.",
        start=start,
        end=today,
        today=today,
    )
    user.period_summary_monthly_sent_on = today
    db.add(user)
    db.commit()
    deliver_user_reminder(
        db,
        user,
        chat_content=_period_chat_text(db, user, text, "месяц"),
        push_text="Финансовые результаты месяца",
        fallback_url="/dashboard",
    )
    return True
