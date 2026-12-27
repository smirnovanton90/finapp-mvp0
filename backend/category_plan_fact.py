"""Отчёт «План-факт по категории»: планы, просрочка, бюджеты и факт."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from auth import get_current_user
from db import get_db
from models import Category, Goal, Item, Transaction, User
from plan_snapshots import (
    _PERIOD_RANK,
    _amount_to_base,
    _base_currency,
    _budget_actual_rub,
    _budget_multiplier,
    _budget_target_base,
    _fx_series,
    _resolve_plan_fact_range,
    period_bounds,
)
from schemas import (
    CategoryPlanFactActualItemOut,
    CategoryPlanFactActualSummaryOut,
    CategoryPlanFactBudgetItemOut,
    CategoryPlanFactBudgetsOut,
    CategoryPlanFactCategoryOut,
    CategoryPlanFactOut,
    CategoryPlanFactPlannedItemOut,
    CategoryPlanFactPlannedSummaryOut,
    PlanSnapshotPeriodType,
)
from timezones import effective_timezone, transaction_instant

router = APIRouter(prefix="/reports", tags=["reports"])


def _today_in_zone(zone: ZoneInfo) -> date:
    return datetime.now(zone).date()


def _local_day(tx: Transaction, zone: ZoneInfo) -> date:
    return transaction_instant(
        tx.transaction_date, getattr(tx, "timezone", None)
    ).astimezone(zone).date()


def _month_bounds(day: date) -> tuple[date, date]:
    start = date(day.year, day.month, 1)
    if day.month == 12:
        end = date(day.year, 12, 31)
    else:
        end = date(day.year, day.month + 1, 1) - timedelta(days=1)
    return start, end


def _occurrences_for_longer_budget(
    budget_period: str,
    start: date,
    end: date,
) -> list[tuple[date, date]]:
    """Полные вхождения бюджета, пересекающие выбранный диапазон."""
    if budget_period == "MONTHLY":
        year, month = start.year, start.month
        out: list[tuple[date, date]] = []
        while (year, month) <= (end.year, end.month):
            month_start = date(year, month, 1)
            if month == 12:
                month_end = date(year, 12, 31)
            else:
                month_end = date(year, month + 1, 1) - timedelta(days=1)
            if month_start <= end and month_end >= start:
                out.append((month_start, month_end))
            if month == 12:
                year, month = year + 1, 1
            else:
                month += 1
        return out
    if budget_period == "YEARLY":
        return [
            (date(year, 1, 1), date(year, 12, 31))
            for year in range(start.year, end.year + 1)
        ]
    if budget_period == "WEEKLY":
        out = []
        cursor = start - timedelta(days=start.weekday())
        while cursor <= end:
            week_end = cursor + timedelta(days=6)
            if cursor <= end and week_end >= start:
                out.append((cursor, week_end))
            cursor += timedelta(days=7)
        return out
    return []


def _accessible_categories(db: Session, user: User) -> dict[int, Category]:
    rows = list(
        db.execute(
            select(Category).where(
                or_(Category.owner_user_id.is_(None), Category.owner_user_id == user.id)
            )
        ).scalars()
    )
    return {int(c.id): c for c in rows}


def _subtree_ids(root_id: int, categories: dict[int, Category]) -> set[int]:
    children_by_parent: dict[int, list[int]] = {}
    for category in categories.values():
        parent_id = category.parent_id
        if parent_id is not None and int(parent_id) in categories:
            children_by_parent.setdefault(int(parent_id), []).append(int(category.id))

    found: set[int] = set()
    stack = [root_id]
    while stack:
        current = stack.pop()
        if current in found:
            continue
        found.add(current)
        stack.extend(children_by_parent.get(current, []))
    return found


def _budget_item(
    *,
    goal: Goal,
    category: Category,
    target_rub: int,
    actual_rub: int,
    period_start: date,
    period_end: date,
    is_longer_period: bool,
) -> CategoryPlanFactBudgetItemOut:
    remaining = target_rub - actual_rub
    execution = (actual_rub / target_rub * 100.0) if target_rub > 0 else 0.0
    return CategoryPlanFactBudgetItemOut(
        id=int(goal.id),
        name=goal.name,
        period=str(goal.period),
        category_id=int(goal.category_id),
        category_name=category.name,
        is_longer_period=is_longer_period,
        period_start=period_start,
        period_end=period_end,
        target_rub=target_rub,
        actual_rub=actual_rub,
        remaining_rub=remaining,
        excess_rub=max(0, actual_rub - target_rub),
        execution_percent=round(execution, 1),
    )


def build_category_plan_fact_report(
    db: Session,
    user: User,
    category_id: int,
    *,
    period_type: PlanSnapshotPeriodType,
    period_key: str,
    start: date,
    end: date,
) -> CategoryPlanFactOut:
    zone = ZoneInfo(effective_timezone(user))
    today = _today_in_zone(zone)
    fact_end = min(end, today)
    base_currency = _base_currency(user)
    series = _fx_series(db)

    categories = _accessible_categories(db, user)
    category = categories.get(int(category_id))
    if category is None:
        raise HTTPException(status_code=404, detail="Категория не найдена")
    subtree_ids = _subtree_ids(int(category.id), categories)
    scope = (category.scope or "EXPENSE").upper()
    direction: Literal["INCOME", "EXPENSE"] = "INCOME" if scope == "INCOME" else "EXPENSE"

    def to_base(amount: int, currency: str | None, day: date) -> int | None:
        return _amount_to_base(
            int(amount or 0),
            (currency or "RUB").upper(),
            day,
            series,
            db,
            base_currency,
        )

    # --- Фактические операции выбранного периода -------------------------
    actual_rows_period: list[tuple[Transaction, str, date, int]] = []
    if start <= fact_end:
        start_dt = datetime.combine(start, time.min, tzinfo=zone)
        end_dt = datetime.combine(fact_end + timedelta(days=1), time.min, tzinfo=zone)
        actual_query = (
            db.query(Transaction, Item.currency_code)
            .join(Item, Item.id == Transaction.primary_item_id)
            .filter(
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
                Transaction.transaction_type == "ACTUAL",
                Transaction.direction == direction,
                Transaction.category_id.in_(subtree_ids),
                Transaction.transaction_date >= start_dt.replace(tzinfo=None) - timedelta(days=2),
                Transaction.transaction_date < end_dt.replace(tzinfo=None) + timedelta(days=2),
            )
            .all()
        )
        for tx, currency_code in actual_query:
            day = _local_day(tx, zone)
            if not (start <= day <= fact_end):
                continue
            amount = to_base(tx.amount_primary_minor, currency_code, day)
            if amount is None or amount == 0:
                continue
            actual_rows_period.append((tx, currency_code, day, amount))

    # --- Плановые операции по категории (включая просроченные) ------------
    planned_rows = (
        db.query(Transaction, Item.currency_code)
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            Transaction.transaction_type == "PLANNED",
            Transaction.direction == direction,
            Transaction.category_id.in_(subtree_ids),
        )
        .all()
    )
    planned_by_id: dict[int, tuple[Transaction, str]] = {
        int(tx.id): (tx, currency_code) for tx, currency_code in planned_rows
    }

    # Связанные плановые могут быть вне выбранной ветки — догружаем по id.
    referenced_plan_ids = {
        int(tx.realizes_planned_id)
        for tx, _currency, _day, _amount in actual_rows_period
        if tx.realizes_planned_id is not None
        and int(tx.realizes_planned_id) not in planned_by_id
    }
    if referenced_plan_ids:
        extra_rows = (
            db.query(Transaction, Item.currency_code)
            .join(Item, Item.id == Transaction.primary_item_id)
            .filter(
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
                Transaction.transaction_type == "PLANNED",
                Transaction.id.in_(referenced_plan_ids),
            )
            .all()
        )
        for tx, currency_code in extra_rows:
            planned_by_id[int(tx.id)] = (tx, currency_code)

    planned_ids = list(planned_by_id.keys())
    linked_actual_by_planned: dict[int, tuple[Transaction, str, date, int]] = {}
    if planned_ids:
        linked_rows = (
            db.query(Transaction, Item.currency_code)
            .join(Item, Item.id == Transaction.primary_item_id)
            .filter(
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
                Transaction.transaction_type == "ACTUAL",
                Transaction.realizes_planned_id.in_(planned_ids),
            )
            .all()
        )
        for tx, currency_code in linked_rows:
            day = _local_day(tx, zone)
            amount = to_base(tx.amount_primary_minor, currency_code, day)
            if amount is None:
                continue
            linked_actual_by_planned[int(tx.realizes_planned_id)] = (
                tx,
                currency_code,
                day,
                amount,
            )

    planned_summary = CategoryPlanFactPlannedSummaryOut()
    planned_items: list[CategoryPlanFactPlannedItemOut] = []
    overdue_items: list[CategoryPlanFactPlannedItemOut] = []

    planned_records: list[
        tuple[
            Transaction,
            date,
            int,
            Literal["realized", "skipped", "overdue", "upcoming"],
            bool,
            tuple[Transaction, str, date, int] | None,
        ]
    ] = []
    for tx_id, (tx, currency_code) in planned_by_id.items():
        day = _local_day(tx, zone)
        amount = to_base(tx.amount_primary_minor, currency_code, day)
        if amount is None or amount == 0:
            continue
        linked = linked_actual_by_planned.get(tx_id)
        if linked is not None or tx.status == "REALIZED":
            state: Literal["realized", "skipped", "overdue", "upcoming"] = "realized"
        elif tx.status == "SKIPPED":
            state = "skipped"
        elif day < today:
            state = "overdue"
        else:
            state = "upcoming"
        in_period = start <= day <= end
        planned_records.append((tx, day, amount, state, in_period, linked))

    planned_records.sort(key=lambda row: (row[1], int(row[0].id)))
    for tx, day, amount, state, in_period, linked in planned_records:
        if in_period:
            planned_summary.scheduled_count += 1
            planned_summary.scheduled_amount_rub += amount
            if state == "realized":
                planned_summary.realized_count += 1
                planned_summary.realized_planned_amount_rub += amount
                if linked is not None:
                    planned_summary.realized_actual_amount_rub += linked[3]
            elif state == "skipped":
                planned_summary.skipped_count += 1
                planned_summary.skipped_amount_rub += amount
            elif state == "overdue":
                planned_summary.overdue_in_period_count += 1
                planned_summary.overdue_in_period_amount_rub += amount
            else:
                planned_summary.upcoming_count += 1
                planned_summary.upcoming_amount_rub += amount

        if state == "overdue":
            planned_summary.overdue_total_count += 1
            planned_summary.overdue_total_amount_rub += amount
            if day < start:
                planned_summary.overdue_before_period_count += 1
                planned_summary.overdue_before_period_amount_rub += amount

        item = CategoryPlanFactPlannedItemOut(
            id=int(tx.id),
            planned_date=day,
            amount_rub=amount,
            category_id=int(tx.category_id) if tx.category_id is not None else None,
            category_name=categories[int(tx.category_id)].name
            if tx.category_id is not None and int(tx.category_id) in categories
            else None,
            comment=tx.comment,
            status=tx.status,
            state=state,
            in_selected_period=in_period,
            linked_actual_id=int(linked[0].id) if linked is not None else None,
            linked_actual_date=linked[2] if linked is not None else None,
            linked_actual_amount_rub=linked[3] if linked is not None else None,
        )
        if in_period:
            planned_items.append(item)
        if state == "overdue":
            overdue_items.append(item)

    # --- Связи фактических операций периода с плановыми -------------------
    actual_summary = CategoryPlanFactActualSummaryOut()
    actual_items: list[CategoryPlanFactActualItemOut] = []
    actual_rows_period.sort(key=lambda row: (row[2], int(row[0].id)))
    for tx, _currency_code, day, amount in actual_rows_period:
        linked_planned_id = (
            int(tx.realizes_planned_id) if tx.realizes_planned_id is not None else None
        )
        linked_plan = (
            planned_by_id.get(linked_planned_id)
            if linked_planned_id is not None
            else None
        )
        plan_day: date | None = None
        plan_amount: int | None = None
        link_kind: Literal["period", "overdue", "future", "unlinked"]
        if linked_planned_id is None:
            link_kind = "unlinked"
        elif linked_plan is None:
            link_kind = "future"
        else:
            plan_tx, plan_currency = linked_plan
            plan_day = _local_day(plan_tx, zone)
            plan_amount = to_base(plan_tx.amount_primary_minor, plan_currency, plan_day)
            if plan_day < start:
                link_kind = "overdue"
            elif plan_day <= end:
                link_kind = "period"
            else:
                link_kind = "future"
        is_late = bool(plan_day is not None and day > plan_day)

        actual_summary.total_count += 1
        actual_summary.total_amount_rub += amount
        if linked_planned_id is not None:
            actual_summary.linked_count += 1
            actual_summary.linked_amount_rub += amount
            if link_kind == "period":
                actual_summary.linked_to_period_planned_count += 1
                actual_summary.linked_to_period_planned_amount_rub += amount
            elif link_kind == "overdue":
                actual_summary.linked_to_overdue_planned_count += 1
                actual_summary.linked_to_overdue_planned_amount_rub += amount
            else:
                actual_summary.linked_to_other_planned_count += 1
                actual_summary.linked_to_other_planned_amount_rub += amount
            if is_late:
                actual_summary.linked_late_count += 1
                actual_summary.linked_late_amount_rub += amount
        else:
            actual_summary.unlinked_count += 1
            actual_summary.unlinked_amount_rub += amount

        actual_items.append(
            CategoryPlanFactActualItemOut(
                id=int(tx.id),
                actual_date=day,
                amount_rub=amount,
                category_id=int(tx.category_id)
                if tx.category_id is not None
                else None,
                category_name=categories[int(tx.category_id)].name
                if tx.category_id is not None and int(tx.category_id) in categories
                else None,
                comment=tx.comment,
                link_kind=link_kind,
                linked_planned_id=linked_planned_id,
                linked_planned_date=plan_day,
                linked_planned_amount_rub=plan_amount,
                is_late=is_late,
            )
        )

    # --- Бюджеты категории и вложенных категорий -------------------------
    period_budgets: list[CategoryPlanFactBudgetItemOut] = []
    longer_budgets: list[CategoryPlanFactBudgetItemOut] = []
    view_rank = _PERIOD_RANK[period_type]
    ref_day = min(end, today)
    budget_actual_cache: dict[tuple[int, date, date], int] = {}

    def budget_actual(cat_id: int, actual_start: date, actual_end: date) -> int:
        if actual_start > actual_end:
            return 0
        key = (cat_id, actual_start, actual_end)
        if key not in budget_actual_cache:
            budget_actual_cache[key] = _budget_actual_rub(
                db, user, cat_id, actual_start, actual_end
            )
        return budget_actual_cache[key]

    goals = list(
        db.execute(
            select(Goal)
            .where(
                Goal.user_id == user.id,
                Goal.deleted_at.is_(None),
                Goal.category_id.in_(subtree_ids),
            )
            .order_by(Goal.id.asc())
        ).scalars()
    )
    for goal in goals:
        goal_category = categories.get(int(goal.category_id))
        if goal_category is None:
            continue
        goal_scope = (goal_category.scope or "EXPENSE").upper()
        if direction == "INCOME" and goal_scope not in ("INCOME", "BOTH"):
            continue
        if direction == "EXPENSE" and goal_scope not in ("EXPENSE", "BOTH"):
            continue
        goal_period = (goal.period or "").upper()
        target_per = _budget_target_base(
            db,
            user,
            int(goal.amount_rub or 0),
            (getattr(goal, "currency_code", None) or "RUB").upper(),
            ref_day,
        )

        if goal_period == "CUSTOM":
            custom_start = goal.custom_start_date
            custom_end = goal.custom_end_date
            if custom_start is None or custom_end is None:
                continue
            if custom_start > end or custom_end < start:
                continue
            if custom_start >= start and custom_end <= end:
                actual = budget_actual(
                    int(goal.category_id),
                    custom_start,
                    min(custom_end, fact_end),
                )
                period_budgets.append(
                    _budget_item(
                        goal=goal,
                        category=goal_category,
                        target_rub=target_per,
                        actual_rub=actual,
                        period_start=custom_start,
                        period_end=custom_end,
                        is_longer_period=False,
                    )
                )
            else:
                actual = budget_actual(
                    int(goal.category_id),
                    custom_start,
                    min(custom_end, today),
                )
                longer_budgets.append(
                    _budget_item(
                        goal=goal,
                        category=goal_category,
                        target_rub=target_per,
                        actual_rub=actual,
                        period_start=custom_start,
                        period_end=custom_end,
                        is_longer_period=True,
                    )
                )
            continue

        if goal_period not in _PERIOD_RANK:
            continue

        if _PERIOD_RANK[goal_period] <= view_rank:
            multiplier = _budget_multiplier(goal_period, period_type, start, end)
            target = target_per * max(1, multiplier)
            actual = budget_actual(int(goal.category_id), start, fact_end)
            period_budgets.append(
                _budget_item(
                    goal=goal,
                    category=goal_category,
                    target_rub=target,
                    actual_rub=actual,
                    period_start=start,
                    period_end=end,
                    is_longer_period=False,
                )
            )
            continue

        for occurrence_start, occurrence_end in _occurrences_for_longer_budget(
            goal_period, start, end
        ):
            actual = budget_actual(
                int(goal.category_id),
                occurrence_start,
                min(occurrence_end, today),
            )
            longer_budgets.append(
                _budget_item(
                    goal=goal,
                    category=goal_category,
                    target_rub=target_per,
                    actual_rub=actual,
                    period_start=occurrence_start,
                    period_end=occurrence_end,
                    is_longer_period=True,
                )
            )

    period_budgets.sort(
        key=lambda item: (item.category_name.lower(), item.period_start, item.id)
    )
    longer_budgets.sort(
        key=lambda item: (
            item.period_start,
            item.category_name.lower(),
            item.id,
        )
    )

    return CategoryPlanFactOut(
        category=CategoryPlanFactCategoryOut(
            id=int(category.id),
            name=category.name,
            scope=scope,
            direction=direction,
        ),
        period_type=period_type,
        period_key=period_key,
        start_date=start,
        end_date=end,
        fact_end_date=fact_end,
        today=today,
        base_currency=base_currency,
        planned=planned_summary,
        actual=actual_summary,
        budgets=CategoryPlanFactBudgetsOut(
            period_budgets=period_budgets,
            longer_budgets=longer_budgets,
        ),
        planned_items=planned_items,
        overdue_items=overdue_items,
        actual_items=actual_items,
    )


@router.get("/category-plan-fact", response_model=CategoryPlanFactOut)
def category_plan_fact_report(
    category_id: int = Query(..., description="Категория отчёта"),
    period_type: PlanSnapshotPeriodType | None = Query(
        default=None,
        description="Целый период: WEEKLY / MONTHLY / YEARLY",
    ),
    period_key: str | None = Query(
        default=None,
        description="Ключ периода: 2026-W12 / 2026-03 / 2026",
    ),
    date_from: date | None = Query(
        default=None,
        description="Начало диапазона полных месяцев / недели / года",
    ),
    date_to: date | None = Query(
        default=None,
        description="Конец диапазона полных месяцев / недели / года",
    ),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Разбивка план-факта по одной категории: планы, просрочка, бюджеты и факт."""
    if date_from is not None or date_to is not None:
        if date_from is None or date_to is None:
            raise HTTPException(
                status_code=400, detail="Укажите обе даты периода"
            )
        resolved_type, resolved_key, start, end = _resolve_plan_fact_range(
            date_from, date_to
        )
        return build_category_plan_fact_report(
            db,
            user,
            category_id,
            period_type=resolved_type,
            period_key=resolved_key,
            start=start,
            end=end,
        )
    if period_type is None or period_key is None:
        raise HTTPException(
            status_code=400,
            detail="Укажите period_type и period_key или date_from и date_to",
        )
    start, end = period_bounds(period_type, period_key)
    return build_category_plan_fact_report(
        db,
        user,
        category_id,
        period_type=period_type,
        period_key=period_key,
        start=start,
        end=end,
    )
