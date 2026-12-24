"""Отчёт «Итоги месяца» (FIN-264).

Собирает за месяц доходы, расходы, накопления и их долю в доходах,
изменение чистого капитала, исполнение бюджетов, значимые изменения
по категориям, крупнейшую покупку и превышения бюджета.

Правила периода:
- закрытый месяц сравнивается с предыдущим календарным месяцем;
- текущий месяц сравнивается с теми же днями предыдущего месяца;
- при нулевом доходе процент накоплений не рассчитывается (None).

Денежные суммы считаются по тем же правилам, что и исходные отчёты:
факт — ACTUAL без родительских сплитов, в рублях по курсу на дату операции
(или ближайший предыдущий); капитал — по правилам «Факторов изменения
капитала»; бюджеты — по истории лимитов из снапшотов планов.
"""

from __future__ import annotations

import json
import calendar
from dataclasses import dataclass
from datetime import date as date_type
from datetime import datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from budget_history import plan_amount_for_period
from capital_change import build_capital_change_factors
from models import Category, FxRate, Goal, Item, PlanSnapshot, Transaction, User
from schemas import (
    MonthlySummaryBudgetOut,
    MonthlySummaryCategoryChangeOut,
    MonthlySummaryLargestPurchaseOut,
    MonthlySummaryMonthOptionOut,
    MonthlySummaryOut,
    MonthlySummaryStatusOut,
)
from timezones import effective_timezone, transaction_instant

MONTH_NAMES_NOMINATIVE = (
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
)

MONTH_NAMES_GENITIVE = (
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

CATEGORY_CHANGES_LIMIT = 5
AVAILABLE_MONTHS_LIMIT = 120


@dataclass
class CashflowEntry:
    tx_id: int | None
    direction: str
    category_id: int | None
    amount_primary_minor: int
    rub_cents: int
    local_date: date_type
    comment: str | None
    item_id: int | None
    item_name: str | None
    currency_code: str


def parse_month_key(month_key: str) -> tuple[int, int]:
    raw = (month_key or "").strip()
    parts = raw.split("-")
    if len(parts) != 2 or len(parts[0]) != 4 or len(parts[1]) != 2:
        raise ValueError("Месяц должен быть в формате ГГГГ-ММ.")
    try:
        year = int(parts[0])
        month = int(parts[1])
    except ValueError as exc:
        raise ValueError("Месяц должен быть в формате ГГГГ-ММ.") from exc
    if year < 2000 or year > 9999 or month < 1 or month > 12:
        raise ValueError("Некорректный месяц.")
    return year, month


def month_key_for(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def month_bounds(year: int, month: int) -> tuple[date_type, date_type]:
    last_day = calendar.monthrange(year, month)[1]
    return date_type(year, month, 1), date_type(year, month, last_day)


def previous_month_key(month_key: str) -> str:
    year, month = parse_month_key(month_key)
    if month == 1:
        return month_key_for(year - 1, 12)
    return month_key_for(year, month - 1)


def month_label_ru(month_key: str, *, genitive: bool = False) -> str:
    year, month = parse_month_key(month_key)
    names = MONTH_NAMES_GENITIVE if genitive else MONTH_NAMES_NOMINATIVE
    name = names[month - 1]
    if not genitive:
        return f"{name} {year}"
    return f"{name} {year}"


def latest_closed_month(today: date_type) -> str:
    """Последний завершённый календарный месяц перед датой `today`."""
    if today.month == 1:
        return month_key_for(today.year - 1, 12)
    return month_key_for(today.year, today.month - 1)


def _local_date(value: Any, zone: ZoneInfo, fallback: date_type) -> date_type:
    if value is None:
        return fallback
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(zone).date()
    if isinstance(value, date_type):
        return value
    try:
        return date_type.fromisoformat(str(value)[:10])
    except ValueError:
        return fallback


def _rate_on_or_before(
    series: list[tuple[date_type, float]], day: date_type
) -> float | None:
    best: float | None = None
    for rate_date, rate in series:
        if rate_date <= day:
            best = rate
        else:
            break
    return best


def _format_amount(cents: int) -> str:
    sign = "−" if cents < 0 else ""
    whole, frac = divmod(abs(cents), 100)
    grouped = f"{whole:,}".replace(",", " ")
    if frac == 0:
        return f"{sign}{grouped}"
    frac_text = f"{frac:02d}".rstrip("0")
    return f"{sign}{grouped},{frac_text}"


def _format_money(cents: int) -> str:
    return f"{_format_amount(cents)} ₽"


def _format_signed_money(cents: int) -> str:
    if cents > 0:
        return f"+{_format_amount(cents)} ₽"
    return _format_money(cents)


def _format_percent(value: float | None) -> str:
    if value is None:
        return "—"
    text = f"{value:.1f}".rstrip("0").rstrip(".").replace(".", ",")
    return f"{text}%"


def _range_is_partial(start: date_type, end: date_type, year: int, month: int) -> bool:
    month_start, month_end = month_bounds(year, month)
    return start != month_start or end != month_end


def _load_categories(
    db: Session,
) -> tuple[dict[int, int | None], dict[int, str], dict[int, str], dict[int, set[int]]]:
    rows = (
        db.query(Category.id, Category.parent_id, Category.name, Category.scope)
        .all()
    )
    parents: dict[int, int | None] = {}
    names: dict[int, str] = {}
    scopes: dict[int, str] = {}
    children: dict[int, list[int]] = {}
    for row in rows:
        try:
            if hasattr(row, "id"):
                raw_cid = row.id
                raw_pid = getattr(row, "parent_id", None)
                raw_name = getattr(row, "name", None)
                raw_scope = getattr(row, "scope", None)
            else:
                raw_cid = row[0]
                raw_pid = row[1]
                raw_name = row[2]
                raw_scope = row[3] if len(row) > 3 else "EXPENSE"
            cid = int(raw_cid)
            pid = None if raw_pid is None else int(raw_pid)
            name = str(raw_name or "")
            scope = str(raw_scope or "EXPENSE").upper()
        except (TypeError, ValueError, IndexError):
            continue
        parents[cid] = pid
        names[cid] = name
        scopes[cid] = scope
        if pid is not None:
            children.setdefault(pid, []).append(cid)

    descendants: dict[int, set[int]] = {}

    def collect(category_id: int) -> set[int]:
        cached = descendants.get(category_id)
        if cached is not None:
            return cached
        found = {category_id}
        stack = [category_id]
        while stack:
            current = stack.pop()
            for child in children.get(current, []):
                if child in found:
                    continue
                found.add(child)
                stack.append(child)
        descendants[category_id] = found
        return found

    for cid in parents:
        collect(cid)
    return parents, names, scopes, descendants


def _root_resolver(
    parents: dict[int, int | None], names: dict[int, str]
) -> dict[int, tuple[int, str]]:
    roots: dict[int, tuple[int, str]] = {}

    def resolve(category_id: int) -> tuple[int, str]:
        cached = roots.get(category_id)
        if cached is not None:
            return cached
        seen: set[int] = set()
        current = category_id
        while parents.get(current) is not None and current not in seen:
            seen.add(current)
            parent = parents.get(current)
            if parent is None:
                break
            current = parent
        resolved = (current, names.get(current) or "Без категории")
        for seen_id in seen | {category_id, current}:
            roots[seen_id] = resolved
        return resolved

    for category_id in parents:
        resolve(category_id)
    return roots


def _load_cashflow_entries(
    db: Session,
    user: User,
    zone: ZoneInfo,
    window_start: date_type,
    window_end: date_type,
) -> list[CashflowEntry]:
    """Фактические доходы/расходы за окно в рублях по правилам cashflow-отчётов."""
    start_dt = datetime.combine(window_start, time.min) - timedelta(days=1)
    end_dt = datetime.combine(window_end, time.max) + timedelta(days=1)
    rows = (
        db.query(Transaction, Item.currency_code, Item.name)
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            Transaction.direction.in_(("INCOME", "EXPENSE")),
            Transaction.transaction_type == "ACTUAL",
            Transaction.transaction_date >= start_dt,
            Transaction.transaction_date <= end_dt,
        )
        .all()
    )
    if not rows:
        return []

    currencies: set[str] = set()
    unpacked: list[tuple[Any, str, str | None]] = []
    for row in rows:
        try:
            tx = row[0]
            currency_code = str(row[1] or "RUB").upper()
            item_name = row[2]
        except (TypeError, IndexError):
            continue
        unpacked.append((tx, currency_code, item_name))
        if currency_code != "RUB":
            currencies.add(currency_code)

    rate_series: dict[str, list[tuple[date_type, float]]] = {}
    if currencies:
        rate_rows = (
            db.query(FxRate.rate_date, FxRate.char_code, FxRate.rate)
            .filter(
                FxRate.char_code.in_(currencies),
                FxRate.rate_date <= window_end,
                FxRate.rate_date >= window_start - timedelta(days=60),
                FxRate.rate > 0,
            )
            .order_by(FxRate.rate_date.asc())
            .all()
        )
        for rate_date, code, rate in rate_rows:
            rate_series.setdefault(str(code).upper(), []).append(
                (rate_date, float(rate))
            )

    entries: list[CashflowEntry] = []
    for tx, currency_code, item_name in unpacked:
        tx_date = getattr(tx, "transaction_date", None)
        if not isinstance(tx_date, datetime):
            continue
        local_day = (
            transaction_instant(tx_date, getattr(tx, "timezone", None))
            .astimezone(zone)
            .date()
        )
        if local_day < window_start or local_day > window_end:
            continue
        amount = int(getattr(tx, "amount_primary_minor", 0) or 0)
        if currency_code == "RUB":
            rub = amount
        else:
            rate = _rate_on_or_before(rate_series.get(currency_code, []), local_day)
            if rate is None:
                continue
            rub = int(round((amount / 100) * rate * 100))
        if rub == 0:
            continue
        entries.append(
            CashflowEntry(
                tx_id=getattr(tx, "id", None),
                direction=str(getattr(tx, "direction", "") or "").upper(),
                category_id=getattr(tx, "category_id", None),
                amount_primary_minor=amount,
                rub_cents=rub,
                local_date=local_day,
                comment=getattr(tx, "comment", None),
                item_id=getattr(tx, "primary_item_id", None),
                item_name=str(item_name) if item_name is not None else None,
                currency_code=currency_code,
            )
        )
    return entries


def _snapshot_budget_timelines(
    db: Session, user: User, zone: ZoneInfo
) -> dict[int, list[tuple[date_type, int]]]:
    rows = (
        db.query(PlanSnapshot.as_of, PlanSnapshot.payload)
        .filter(PlanSnapshot.user_id == user.id)
        .order_by(PlanSnapshot.as_of.asc(), PlanSnapshot.id.asc())
        .all()
    )
    timelines: dict[int, list[tuple[date_type, int]]] = {}
    for row in rows:
        try:
            as_of = row[0]
            payload = row[1]
        except (TypeError, IndexError):
            continue
        if as_of is None:
            continue
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except json.JSONDecodeError:
                continue
        if not isinstance(payload, dict):
            continue
        budgets = (payload.get("sections") or {}).get("budgets") or []
        if not isinstance(budgets, list):
            continue
        local_day = _local_date(as_of, zone, date_type.today())
        for item in budgets:
            if not isinstance(item, dict):
                continue
            try:
                goal_id = int(item.get("id"))
                amount = int(item.get("amount_rub") or 0)
            except (TypeError, ValueError):
                continue
            timelines.setdefault(goal_id, []).append((local_day, amount))
    for timeline in timelines.values():
        timeline.sort(key=lambda pair: pair[0])
    return timelines


def _build_budgets(
    db: Session,
    user: User,
    zone: ZoneInfo,
    *,
    entries: list[CashflowEntry],
    period_start: date_type,
    period_end: date_type,
    full_start: date_type,
    full_end: date_type,
    today: date_type,
    scopes: dict[int, str],
    descendants: dict[int, set[int]],
) -> list[MonthlySummaryBudgetOut]:
    goals = (
        db.query(Goal)
        .filter(Goal.user_id == user.id)
        .all()
    )
    timelines = _snapshot_budget_timelines(db, user, zone)
    period_entries = [
        entry
        for entry in entries
        if period_start <= entry.local_date <= period_end
    ]
    result: list[MonthlySummaryBudgetOut] = []
    for goal in goals:
        period = str(getattr(goal, "period", "") or "").upper()
        if period != "MONTHLY":
            continue
        created = _local_date(
            getattr(goal, "created_at", None), zone, period_start
        )
        deleted_raw = getattr(goal, "deleted_at", None)
        deleted = (
            _local_date(deleted_raw, zone, today)
            if deleted_raw is not None
            else None
        )
        if created > period_end:
            continue
        if deleted is not None and deleted < period_start:
            continue

        category_id = int(getattr(goal, "category_id", 0) or 0)
        scope = scopes.get(category_id, "EXPENSE")
        direction = "INCOME" if scope == "INCOME" else "EXPENSE"
        category_ids = descendants.get(category_id, {category_id})
        fact = 0
        for entry in period_entries:
            if entry.direction != direction:
                continue
            if entry.category_id is None or int(entry.category_id) not in category_ids:
                continue
            fact += entry.rub_cents

        current_amount = int(getattr(goal, "amount_rub", 0) or 0)
        plan = plan_amount_for_period(
            timelines.get(int(getattr(goal, "id", 0) or 0), []),
            full_start,
            full_end,
            today,
            current_amount,
        )
        overrun = fact - plan if direction == "EXPENSE" and fact > plan else 0
        execution_percent = (
            round(fact / plan * 100, 1) if plan > 0 else None
        )
        result.append(
            MonthlySummaryBudgetOut(
                id=int(getattr(goal, "id", 0) or 0),
                name=str(getattr(goal, "name", "") or "Бюджет"),
                category_id=category_id,
                direction=direction,  # type: ignore[arg-type]
                plan_rub_cents=plan,
                fact_rub_cents=fact,
                remaining_rub_cents=plan - fact,
                overrun_rub_cents=overrun,
                execution_percent=execution_percent,
                is_overrun=overrun > 0,
            )
        )
    result.sort(
        key=lambda item: (
            -item.overrun_rub_cents,
            item.name.casefold(),
            item.id,
        )
    )
    return result


def build_monthly_summary_status(
    user: User, today: date_type
) -> MonthlySummaryStatusOut:
    target_month = latest_closed_month(today)
    target_year, target_month_number = parse_month_key(target_month)
    _, target_month_end = month_bounds(target_year, target_month_number)
    viewed = getattr(user, "monthly_summary_last_viewed_month", None)
    accounting_start = getattr(user, "accounting_start_date", None)

    show_widget = True
    if viewed and str(viewed) >= target_month:
        show_widget = False
    if accounting_start is not None and accounting_start > target_month_end:
        show_widget = False

    months: list[MonthlySummaryMonthOptionOut] = []
    year, month = target_year, target_month_number
    for _ in range(AVAILABLE_MONTHS_LIMIT):
        key = month_key_for(year, month)
        months.append(
            MonthlySummaryMonthOptionOut(
                month=key,
                label=month_label_ru(key),
            )
        )
        if month == 1:
            year, month = year - 1, 12
        else:
            month -= 1

    return MonthlySummaryStatusOut(
        target_month=target_month,
        target_month_label=month_label_ru(target_month),
        show_widget=show_widget,
        viewed_through_month=str(viewed) if viewed else None,
        months=months,
    )


def mark_month_viewed(user: User, month_key: str, today: date_type) -> bool:
    """Отмечает просмотр закрытого месяца. Возвращает True, если что-то изменилось."""
    year, month = parse_month_key(month_key)
    normalized = month_key_for(year, month)
    target_month = latest_closed_month(today)
    if normalized > target_month:
        return False
    current = getattr(user, "monthly_summary_last_viewed_month", None)
    if current and str(current) >= normalized:
        return False
    user.monthly_summary_last_viewed_month = normalized
    return True


def build_monthly_summary(
    db: Session,
    user: User,
    month_key: str,
    *,
    cost_history_fn: Any,
    fx_rate_fn: Any,
    today: date_type | None = None,
) -> MonthlySummaryOut:
    year, month = parse_month_key(month_key)
    normalized_month = month_key_for(year, month)
    zone_name = effective_timezone(user)
    zone = ZoneInfo(zone_name)
    if today is None:
        today = datetime.now(zone).date()

    current_year, current_month = today.year, today.month
    if (year, month) > (current_year, current_month):
        raise ValueError("Нельзя построить итоги за будущий месяц.")

    full_start, full_end = month_bounds(year, month)
    is_current = (year, month) == (current_year, current_month)
    period_start = full_start
    period_end = min(full_end, today) if is_current else full_end

    prev_year, prev_month = (
        (year - 1, 12) if month == 1 else (year, month - 1)
    )
    prev_full_start, prev_full_end = month_bounds(prev_year, prev_month)
    if is_current:
        period_days = (period_end - period_start).days + 1
        prev_last_day = prev_full_end.day
        comparison_start = prev_full_start
        comparison_end = date_type(
            prev_year, prev_month, min(max(period_days, 1), prev_last_day)
        )
    else:
        comparison_start = prev_full_start
        comparison_end = prev_full_end
    comparison_month = month_key_for(prev_year, prev_month)

    parents, names, scopes, descendants = _load_categories(db)
    root_resolver = _root_resolver(parents, names)

    window_start = min(comparison_start, period_start)
    window_end = max(comparison_end, period_end)
    entries = _load_cashflow_entries(db, user, zone, window_start, window_end)

    period_entries = [
        entry for entry in entries if period_start <= entry.local_date <= period_end
    ]
    comparison_entries = [
        entry
        for entry in entries
        if comparison_start <= entry.local_date <= comparison_end
    ]

    income = sum(e.rub_cents for e in period_entries if e.direction == "INCOME")
    expense = sum(e.rub_cents for e in period_entries if e.direction == "EXPENSE")
    savings = income - expense
    savings_rate = round(savings / income * 100, 1) if income > 0 else None

    previous_income = sum(
        e.rub_cents for e in comparison_entries if e.direction == "INCOME"
    )
    previous_expense = sum(
        e.rub_cents for e in comparison_entries if e.direction == "EXPENSE"
    )
    previous_savings = previous_income - previous_expense
    previous_savings_rate = (
        round(previous_savings / previous_income * 100, 1)
        if previous_income > 0
        else None
    )

    category_totals: dict[tuple[str, int | None], dict[str, Any]] = {}

    def add_category(
        entry: CashflowEntry, field: str
    ) -> None:
        root_id: int | None
        root_name: str
        if entry.category_id is not None and int(entry.category_id) in root_resolver:
            root_id, root_name = root_resolver[int(entry.category_id)]
        else:
            root_id, root_name = None, "Без категории"
        key = (entry.direction, root_id)
        bucket = category_totals.get(key)
        if bucket is None:
            bucket = {
                "category_id": root_id,
                "category_name": root_name,
                "direction": entry.direction,
                "current": 0,
                "previous": 0,
            }
            category_totals[key] = bucket
        bucket[field] += entry.rub_cents

    for entry in period_entries:
        if entry.direction not in ("INCOME", "EXPENSE"):
            continue
        add_category(entry, "current")
    for entry in comparison_entries:
        if entry.direction not in ("INCOME", "EXPENSE"):
            continue
        add_category(entry, "previous")

    category_changes: list[MonthlySummaryCategoryChangeOut] = []
    for bucket in category_totals.values():
        current_value = int(bucket["current"])
        previous_value = int(bucket["previous"])
        delta = current_value - previous_value
        if delta == 0:
            continue
        category_changes.append(
            MonthlySummaryCategoryChangeOut(
                category_id=bucket["category_id"],
                category_name=bucket["category_name"],
                direction=bucket["direction"],  # type: ignore[arg-type]
                current_rub_cents=current_value,
                previous_rub_cents=previous_value,
                delta_rub_cents=delta,
            )
        )
    category_changes.sort(
        key=lambda item: (
            -abs(item.delta_rub_cents),
            -max(item.current_rub_cents, item.previous_rub_cents),
            item.category_name.casefold(),
            item.direction,
        )
    )
    category_changes = category_changes[:CATEGORY_CHANGES_LIMIT]

    largest_purchase: MonthlySummaryLargestPurchaseOut | None = None
    expense_entries = [
        e
        for e in period_entries
        if e.direction == "EXPENSE" and e.rub_cents > 0
    ]
    if expense_entries:
        best = max(
            expense_entries,
            key=lambda e: (
                e.rub_cents,
                -e.local_date.toordinal(),
                -(e.tx_id or 0),
            ),
        )
        category_name: str | None = None
        if best.category_id is not None:
            category_name = names.get(int(best.category_id))
            if not category_name and int(best.category_id) in root_resolver:
                category_name = root_resolver[int(best.category_id)][1]
        largest_purchase = MonthlySummaryLargestPurchaseOut(
            transaction_id=int(best.tx_id or 0),
            date=best.local_date,
            amount_rub_cents=best.rub_cents,
            amount_primary_minor=best.amount_primary_minor,
            currency_code=best.currency_code,
            comment=best.comment,
            category_id=best.category_id,
            category_name=category_name or ("Без категории" if best.category_id is None else None),
            item_id=best.item_id,
            item_name=best.item_name,
        )

    net_worth_report = build_capital_change_factors(
        db,
        user,
        period_start - timedelta(days=1),
        period_end,
        cost_history_fn=cost_history_fn,
        fx_rate_fn=fx_rate_fn,
        today=today,
    )
    previous_net_worth_report = build_capital_change_factors(
        db,
        user,
        comparison_start - timedelta(days=1),
        comparison_end,
        cost_history_fn=cost_history_fn,
        fx_rate_fn=fx_rate_fn,
        today=today,
    )

    budgets = _build_budgets(
        db,
        user,
        zone,
        entries=entries,
        period_start=period_start,
        period_end=period_end,
        full_start=full_start,
        full_end=full_end,
        today=today,
        scopes=scopes,
        descendants=descendants,
    )
    overrun_budgets = [b for b in budgets if b.is_overrun]
    overrun_total = sum(b.overrun_rub_cents for b in overrun_budgets)

    has_data = bool(
        income
        or expense
        or net_worth_report.opening_rub_cents
        or net_worth_report.closing_rub_cents
        or any(factor.amount_rub_cents for factor in net_worth_report.factors)
        or budgets
        or largest_purchase
        or category_changes
        or net_worth_report.unvalued_items
    )

    comparison_is_partial = _range_is_partial(
        comparison_start, comparison_end, prev_year, prev_month
    )

    summary_lines: list[str] = []
    if not has_data:
        summary_lines.append(
            f"За {month_label_ru(normalized_month).lower()} нет данных: "
            "операций, изменения капитала и бюджетов не найдено."
        )
    else:
        summary_lines.append(
            f"Доходы — {_format_money(income)}, расходы — {_format_money(expense)}."
        )
        if income > 0:
            summary_lines.append(
                f"Накопления — {_format_signed_money(savings)} "
                f"({_format_percent(savings_rate)} доходов)."
            )
        else:
            summary_lines.append(
                f"Накопления — {_format_signed_money(savings)}; "
                "доля в доходах не рассчитывается, потому что доходов нет."
            )
        net_worth_has_data = bool(
            net_worth_report.opening_rub_cents
            or net_worth_report.closing_rub_cents
            or net_worth_report.change_rub_cents
        )
        if net_worth_has_data:
            summary_lines.append(
                f"Чистый капитал на конец периода — "
                f"{_format_money(net_worth_report.closing_rub_cents)}; "
                f"изменение — {_format_signed_money(net_worth_report.change_rub_cents)}."
            )
        if budgets:
            if overrun_budgets:
                summary_lines.append(
                    f"Бюджеты: превышение в {len(overrun_budgets)} из {len(budgets)} "
                    f"на {_format_money(overrun_total)}."
                )
            else:
                summary_lines.append(
                    f"Бюджеты: все {len(budgets)} в пределах лимита."
                )
        if category_changes:
            top = category_changes[0]
            direction_label = (
                "доходы" if top.direction == "INCOME" else "расходы"
            )
            summary_lines.append(
                f"Самое заметное изменение — {direction_label} в категории "
                f"«{top.category_name}»: {_format_signed_money(top.delta_rub_cents)} "
                "к сравниваемому периоду."
            )
        if largest_purchase is not None:
            purchase_name = (
                (largest_purchase.comment or "").strip()
                or largest_purchase.category_name
                or largest_purchase.item_name
                or "Без описания"
            )
            summary_lines.append(
                f"Крупнейшая покупка — «{purchase_name}» на "
                f"{_format_money(largest_purchase.amount_rub_cents)} "
                f"({largest_purchase.date.strftime('%d.%m.%Y')})."
            )

    return MonthlySummaryOut(
        month=normalized_month,
        month_label=month_label_ru(normalized_month),
        start_date=period_start,
        end_date=period_end,
        is_current=is_current,
        comparison_month=comparison_month,
        comparison_start_date=comparison_start,
        comparison_end_date=comparison_end,
        comparison_is_partial=comparison_is_partial,
        has_data=has_data,
        income_rub_cents=income,
        expense_rub_cents=expense,
        savings_rub_cents=savings,
        savings_rate_percent=savings_rate,
        previous_income_rub_cents=previous_income,
        previous_expense_rub_cents=previous_expense,
        previous_savings_rub_cents=previous_savings,
        previous_savings_rate_percent=previous_savings_rate,
        income_delta_rub_cents=income - previous_income,
        expense_delta_rub_cents=expense - previous_expense,
        savings_delta_rub_cents=savings - previous_savings,
        net_worth_opening_rub_cents=net_worth_report.opening_rub_cents,
        net_worth_closing_rub_cents=net_worth_report.closing_rub_cents,
        net_worth_change_rub_cents=net_worth_report.change_rub_cents,
        previous_net_worth_change_rub_cents=previous_net_worth_report.change_rub_cents,
        net_worth_opening_assets_rub_cents=net_worth_report.opening_assets_rub_cents,
        net_worth_opening_liabilities_rub_cents=net_worth_report.opening_liabilities_rub_cents,
        net_worth_closing_assets_rub_cents=net_worth_report.closing_assets_rub_cents,
        net_worth_closing_liabilities_rub_cents=net_worth_report.closing_liabilities_rub_cents,
        net_worth_unvalued_items_count=len(
            {
                int(item.id)
                for item in (
                    list(net_worth_report.unvalued_items)
                    + list(previous_net_worth_report.unvalued_items)
                )
            }
        ),
        category_changes=category_changes,
        largest_purchase=largest_purchase,
        budgets=budgets,
        budgets_overrun_count=len(overrun_budgets),
        budgets_overrun_total_rub_cents=overrun_total,
        summary_lines=summary_lines,
    )
