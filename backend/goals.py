import json
from datetime import datetime, time, timedelta, timezone, date as date_type
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from auth import get_current_user
from budget_history import month_end as _month_end
from budget_history import plan_amount_for_period, ranges_since_creation
from category_service import resolve_category_or_400
from db import get_db
from models import Category, Currency, FxRate, Goal, Item, PlanSnapshot, Transaction, User
from schemas import (
    GoalCreate,
    GoalDeletedAtUpdate,
    GoalRemindersUpdate,
    GoalHistoryOut,
    GoalHistoryPeriodOut,
    GoalOut,
    GoalProgressOut,
    GoalProgressPeriodOut,
)
from timezones import effective_timezone, transaction_instant

# Prefix задаётся при include_router: /budgets (основной) и /goals (alias).
router = APIRouter(tags=["budgets"])


def _resolve_goal_category(db: Session, user: User, category_id: int | None):
    """Категория бюджета: расходы (EXPENSE/BOTH) и доходы (INCOME/BOTH)."""
    category = resolve_category_or_400(db, user, category_id)
    if not category:
        raise HTTPException(status_code=400, detail="category_id is required")
    if category.scope not in ("EXPENSE", "INCOME", "BOTH"):
        raise HTTPException(
            status_code=400,
            detail="Budget category must be EXPENSE, INCOME or BOTH",
        )
    return category


def _ensure_accounting_start_date(user: User) -> date_type:
    if not user.accounting_start_date:
        raise HTTPException(status_code=400, detail="Accounting start date is not set.")
    return user.accounting_start_date


def _validate_custom_start_date(user: User, start_date: date_type | None) -> None:
    if start_date is None:
        return
    min_date = _ensure_accounting_start_date(user)
    if start_date < min_date:
        raise HTTPException(
            status_code=400,
            detail="custom_start_date cannot be earlier than accounting start date",
        )


def _goal_currency(goal: Goal) -> str:
    return (getattr(goal, "currency_code", None) or "RUB").strip().upper() or "RUB"


def _goal_amount_base(
    db: Session,
    user: User,
    amount_minor: int,
    currency_code: str,
    on_date: date_type | None = None,
) -> int:
    """Пересчёт суммы бюджета/цели из её валюты в базовую валюту пользователя."""
    from main import (
        _convert_amount_between_currencies,
        _convert_amount_strict,
        _user_base_currency,
    )

    base_currency = _user_base_currency(user)
    code = (currency_code or "RUB").strip().upper()
    amount = int(amount_minor or 0)
    if code == base_currency:
        return amount
    if on_date is None:
        zone = ZoneInfo(effective_timezone(user))
        on_date = datetime.now(zone).date()
    converted = _convert_amount_strict(
        amount, code, base_currency, on_date, db
    )
    if converted is None:
        converted = _convert_amount_between_currencies(
            amount, code, base_currency, on_date, db
        )
    return int(converted or 0)


def _validate_goal_currency(db: Session, code: str) -> str:
    normalized = (code or "RUB").strip().upper()
    if normalized == "RUB":
        return "RUB"
    exists = (
        db.query(Currency.iso_char_code)
        .filter(Currency.iso_char_code == normalized)
        .first()
    )
    if not exists:
        raise HTTPException(status_code=400, detail="Выбранная валюта недоступна.")
    return normalized


def _goal_out(db: Session, user: User, goal: Goal) -> GoalOut:
    from main import _user_base_currency

    out = GoalOut.model_validate(goal, from_attributes=True)
    base_currency = _user_base_currency(user)
    stored_currency = _goal_currency(goal)
    out.currency_code = stored_currency
    out.base_currency = base_currency
    out.amount_base = _goal_amount_base(
        db, user, int(goal.amount_rub or 0), stored_currency
    )
    return out


@router.get("", response_model=list[GoalOut])
def list_goals(
    include_deleted: bool = Query(default=False),
    deleted_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Goal).where(Goal.user_id == user.id)
    if deleted_only:
        stmt = stmt.where(Goal.deleted_at.isnot(None))
    elif not include_deleted:
        stmt = stmt.where(Goal.deleted_at.is_(None))
    stmt = stmt.order_by(Goal.created_at.desc(), Goal.id.desc())
    goals = list(db.execute(stmt).scalars())
    return [_goal_out(db, user, goal) for goal in goals]


def _local_day(value: datetime, zone: ZoneInfo) -> date_type:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(zone).date()


def _goal_created_day(goal: Goal, zone: ZoneInfo, today: date_type) -> date_type:
    if goal.created_at is None:
        return today
    return _local_day(goal.created_at, zone)


def _history_until(goal: Goal, zone: ZoneInfo, today: date_type) -> date_type:
    if goal.deleted_at is None:
        return today
    return min(today, _local_day(goal.deleted_at, zone))


def _current_goal_range(goal: Goal, today: date_type) -> tuple[date_type, date_type] | None:
    if goal.period == "CUSTOM":
        if not goal.custom_start_date or not goal.custom_end_date:
            return None
        return goal.custom_start_date, goal.custom_end_date
    if goal.period == "WEEKLY":
        start = today - timedelta(days=today.weekday())
        return start, start + timedelta(days=6)
    if goal.period == "MONTHLY":
        return today.replace(day=1), _month_end(today)
    return date_type(today.year, 1, 1), date_type(today.year, 12, 31)


def _history_ranges(
    goal: Goal,
    today: date_type,
    created: date_type,
) -> list[tuple[date_type, date_type]]:
    current = _current_goal_range(goal, today)
    if not current or goal.period == "CUSTOM":
        return []
    ranges: list[tuple[date_type, date_type]] = []
    if goal.period == "MONTHLY":
        year, month = today.year, today.month - 1
        if month == 0:
            year, month = year - 1, 12
        while (year, month) >= (created.year, created.month):
            start = date_type(year, month, 1)
            ranges.append((start, _month_end(start)))
            month -= 1
            if month == 0:
                year, month = year - 1, 12
    elif goal.period == "WEEKLY":
        start = today - timedelta(days=today.weekday()) - timedelta(days=7)
        while start >= created and len(ranges) < 24:
            ranges.append((start, start + timedelta(days=6)))
            start -= timedelta(days=7)
    elif goal.period == "YEARLY":
        for year in range(today.year - 1, created.year - 1, -1):
            ranges.append((date_type(year, 1, 1), date_type(year, 12, 31)))
            if len(ranges) >= 12:
                break
    return ranges


def _category_descendants(db: Session) -> dict[int, set[int]]:
    rows = db.query(Category.id, Category.parent_id).all()
    children: dict[int, list[int]] = {}
    for category_id, parent_id in rows:
        if parent_id is not None:
            children.setdefault(parent_id, []).append(category_id)
    descendants: dict[int, set[int]] = {}

    def collect(category_id: int) -> set[int]:
        cached = descendants.get(category_id)
        if cached is not None:
            return cached
        found = {category_id}
        for child_id in children.get(category_id, []):
            found |= collect(child_id)
        descendants[category_id] = found
        return found

    for category_id, _parent_id in rows:
        collect(category_id)
    return descendants


def _rate_on_or_before(series: list[tuple[date_type, float]], day: date_type) -> float | None:
    best: float | None = None
    for rate_date, rate in series:
        if rate_date <= day:
            best = rate
        else:
            break
    return best


def _load_buckets_in_currency(
    db: Session,
    user: User,
    zone: ZoneInfo,
    window_start: date_type,
    window_end: date_type,
    target_currency: str,
    category_ids: set[int] | None = None,
) -> dict[int, dict[date_type, dict[str, int]]]:
    """Факт ACTUAL в указанной валюте по категории и дню. Реализованные PLANNED не входят."""
    from main import (
        _convert_amount_between_currencies,
        _convert_amount_strict,
    )

    target = (target_currency or "RUB").strip().upper() or "RUB"
    buckets: dict[int, dict[date_type, dict[str, int]]] = {}
    filters = [
        Transaction.user_id == user.id,
        Transaction.deleted_at.is_(None),
        Transaction.is_split_parent.is_(False),
        Transaction.category_id.isnot(None),
        Transaction.direction.in_(("INCOME", "EXPENSE")),
        Transaction.transaction_type == "ACTUAL",
        Transaction.transaction_date >= datetime.combine(window_start, time.min) - timedelta(days=1),
        Transaction.transaction_date <= datetime.combine(window_end, time.max) + timedelta(days=1),
    ]
    if category_ids is not None:
        filters.append(Transaction.category_id.in_(category_ids))
    tx_rows = (
        db.query(
            Transaction.direction,
            Transaction.category_id,
            Transaction.amount_primary_minor,
            Transaction.transaction_date,
            Transaction.timezone,
            Item.currency_code,
        )
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(*filters)
        .all()
    )
    for row in tx_rows:
        if row.category_id is None:
            continue
        local_day = transaction_instant(row.transaction_date, row.timezone).astimezone(zone).date()
        if local_day < window_start or local_day > window_end:
            continue
        code = (row.currency_code or "RUB").upper()
        amount = row.amount_primary_minor or 0
        converted = _convert_amount_strict(
            amount, code, target, local_day, db
        )
        if converted is None:
            converted = _convert_amount_between_currencies(
                amount, code, target, local_day, db
            )
        if converted == 0:
            continue
        days = buckets.setdefault(row.category_id, {})
        dirs = days.setdefault(local_day, {})
        dirs[row.direction] = dirs.get(row.direction, 0) + converted
    return buckets


def _load_rub_buckets(
    db: Session,
    user: User,
    zone: ZoneInfo,
    window_start: date_type,
    window_end: date_type,
    category_ids: set[int] | None = None,
) -> dict[int, dict[date_type, dict[str, int]]]:
    """Факт ACTUAL в базовой валюте пользователя по категории и дню."""
    from main import _user_base_currency

    return _load_buckets_in_currency(
        db,
        user,
        zone,
        window_start,
        window_end,
        _user_base_currency(user),
        category_ids,
    )


def _budget_entry_from_budgets_json(
    raw: object, goal_id: int
) -> tuple[int, str] | None:
    budgets = raw
    if isinstance(raw, str):
        try:
            budgets = json.loads(raw)
        except json.JSONDecodeError:
            return None
    if not isinstance(budgets, list):
        return None
    for item in budgets:
        if not isinstance(item, dict):
            continue
        try:
            if int(item.get("id")) != goal_id:
                continue
            return (
                int(item.get("amount_rub")),
                str(item.get("currency_code") or "RUB").upper(),
            )
        except (TypeError, ValueError):
            continue
    return None


def _amount_from_budgets_json(raw: object, goal_id: int) -> int | None:
    entry = _budget_entry_from_budgets_json(raw, goal_id)
    return entry[0] if entry else None


def _budget_amount_timeline(
    db: Session,
    user_id: int,
    goal_id: int,
    zone: ZoneInfo,
) -> list[tuple[date_type, int, str]]:
    """Снимки лимита этого бюджета по дате: (дата, сумма, валюта)."""
    rows = (
        db.query(PlanSnapshot.as_of, PlanSnapshot.payload["sections"]["budgets"])
        .filter(PlanSnapshot.user_id == user_id)
        .order_by(PlanSnapshot.as_of.asc(), PlanSnapshot.id.asc())
        .all()
    )
    timeline: list[tuple[date_type, int, str]] = []
    for as_of, budgets in rows:
        if as_of is None:
            continue
        entry = _budget_entry_from_budgets_json(budgets, goal_id)
        if entry is None:
            continue
        timeline.append((_local_day(as_of, zone), entry[0], entry[1]))
    return timeline


@router.get("/progress", response_model=list[GoalProgressOut])
def goal_progress(
    include_deleted: bool = Query(default=False),
    include_history: bool = Query(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Факт по целям: в валюте бюджета и дополнительно в базовой валюте пользователя."""
    from main import _user_base_currency

    stmt = select(Goal).where(Goal.user_id == user.id)
    if not include_deleted:
        stmt = stmt.where(Goal.deleted_at.is_(None))
    goals = list(db.execute(stmt).scalars())
    if not goals:
        return []
    base_currency = _user_base_currency(user)
    zone = ZoneInfo(effective_timezone(user))
    today = datetime.now(zone).date()
    scopes = {
        row.id: row.scope
        for row in db.query(Category.id, Category.scope).all()
    }
    descendants = _category_descendants(db)
    ranges_by_goal: dict[int, tuple[tuple[date_type, date_type] | None, list[tuple[date_type, date_type]]]] = {}
    window_start: date_type | None = None
    window_end: date_type | None = None
    for goal in goals:
        current = _current_goal_range(goal, today)
        created_at = goal.created_at
        if created_at is not None and created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        created = created_at.astimezone(zone).date() if created_at else today
        history = _history_ranges(goal, today, created) if include_history else []
        ranges_by_goal[goal.id] = (current, history)
        for start, end in ([current] if current else []) + history:
            window_start = start if window_start is None else min(window_start, start)
            window_end = end if window_end is None else max(window_end, end)

    currencies = {base_currency, *(_goal_currency(goal) for goal in goals)}
    buckets_by_currency: dict[str, dict[int, dict[date_type, dict[str, int]]]] = {}
    if window_start and window_end:
        for currency in currencies:
            buckets_by_currency[currency] = _load_buckets_in_currency(
                db, user, zone, window_start, window_end, currency
            )

    def amount_for(
        buckets: dict[int, dict[date_type, dict[str, int]]],
        goal: Goal,
        start: date_type,
        end: date_type,
    ) -> int:
        scope = scopes.get(goal.category_id)
        direction = "INCOME" if scope == "INCOME" else "EXPENSE"
        category_ids = descendants.get(goal.category_id, {goal.category_id})
        total = 0
        for category_id in category_ids:
            for day, dirs in buckets.get(category_id, {}).items():
                if start <= day <= end:
                    total += dirs.get(direction, 0)
        return total

    base_buckets = buckets_by_currency.get(base_currency, {})
    result: list[GoalProgressOut] = []
    for goal in goals:
        current, history = ranges_by_goal[goal.id]
        goal_currency = _goal_currency(goal)
        goal_buckets = buckets_by_currency.get(goal_currency, {})
        result.append(
            GoalProgressOut(
                goal_id=goal.id,
                currency_code=goal_currency,
                base_currency=base_currency,
                rub_cents=amount_for(base_buckets, goal, *current) if current else 0,
                amount_cents=amount_for(goal_buckets, goal, *current) if current else 0,
                history=[
                    GoalProgressPeriodOut(
                        start_date=start,
                        end_date=end,
                        rub_cents=amount_for(base_buckets, goal, start, end),
                        amount_cents=amount_for(goal_buckets, goal, start, end),
                    )
                    for start, end in history
                ],
            )
        )
    return result


@router.get("/{goal_id}/history", response_model=GoalHistoryOut)
def goal_history(
    goal_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """План и факт по каждому периоду с момента создания бюджета."""
    from main import (
        _convert_amount_between_currencies,
        _convert_amount_strict,
        _user_base_currency,
    )

    goal = (
        db.query(Goal)
        .filter(Goal.id == goal_id, Goal.user_id == user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")

    base_currency = _user_base_currency(user)
    zone = ZoneInfo(effective_timezone(user))
    today = datetime.now(zone).date()
    created = _goal_created_day(goal, zone, today)
    until = _history_until(goal, zone, today)
    ranges = ranges_since_creation(
        goal.period,
        created,
        until,
        goal.custom_start_date,
        goal.custom_end_date,
    )
    timeline = _budget_amount_timeline(db, user.id, goal.id, zone)
    current_amount = int(goal.amount_rub or 0)
    current_currency = _goal_currency(goal)
    scope = db.query(Category.scope).filter(Category.id == goal.category_id).scalar()
    direction = "INCOME" if scope == "INCOME" else "EXPENSE"
    category_ids = _category_descendants(db).get(goal.category_id, {goal.category_id})
    buckets_base: dict[int, dict[date_type, dict[str, int]]] = {}
    buckets_goal: dict[int, dict[date_type, dict[str, int]]] = {}
    if ranges:
        window_start = min(start for start, _end in ranges)
        window_end = max(end for _start, end in ranges)
        buckets_base = _load_buckets_in_currency(
            db, user, zone, window_start, window_end, base_currency, category_ids
        )
        if current_currency == base_currency:
            buckets_goal = buckets_base
        else:
            buckets_goal = _load_buckets_in_currency(
                db, user, zone, window_start, window_end, current_currency, category_ids
            )

    def amount_for(
        buckets: dict[int, dict[date_type, dict[str, int]]],
        start: date_type,
        end: date_type,
    ) -> int:
        total = 0
        for category_id in category_ids:
            for day, dirs in buckets.get(category_id, {}).items():
                if start <= day <= end:
                    total += dirs.get(direction, 0)
        return total

    def plan_amounts_for(start: date_type, end: date_type) -> tuple[int, int]:
        if start <= today <= end or start > today:
            amount, currency = current_amount, current_currency
        else:
            chosen: tuple[int, str] | None = None
            for snap_day, snap_amount, snap_currency in timeline:
                if snap_day <= end:
                    chosen = (snap_amount, snap_currency)
                else:
                    break
            if chosen is None and timeline:
                chosen = (timeline[0][1], timeline[0][2])
            if chosen is None:
                chosen = (current_amount, current_currency)
            amount, currency = chosen
        ref_date = today if end >= today else end
        amount_base = _goal_amount_base(db, user, amount, currency, ref_date)
        if currency == current_currency:
            amount_goal = amount
        else:
            converted = _convert_amount_strict(
                amount, currency, current_currency, ref_date, db
            )
            if converted is None:
                converted = _convert_amount_between_currencies(
                    amount, currency, current_currency, ref_date, db
                )
            amount_goal = int(converted or 0)
        return amount_goal, amount_base

    periods: list[GoalHistoryPeriodOut] = []
    for start, end in ranges:
        plan_goal, plan_base = plan_amounts_for(start, end)
        periods.append(
            GoalHistoryPeriodOut(
                start_date=start,
                end_date=end,
                plan_amount=plan_goal,
                plan_rub=plan_base,
                amount_cents=amount_for(buckets_goal, start, end),
                rub_cents=amount_for(buckets_base, start, end),
                is_current=goal.deleted_at is None and start <= today <= end,
            )
        )

    return GoalHistoryOut(
        goal_id=goal.id,
        currency_code=current_currency,
        base_currency=base_currency,
        periods=periods,
    )


@router.post("", response_model=GoalOut)
def create_goal(
    data: GoalCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    category = _resolve_goal_category(db, user, data.category_id)
    if data.period == "CUSTOM":
        _validate_custom_start_date(user, data.custom_start_date)
    currency_code = _validate_goal_currency(db, data.currency_code)
    goal = Goal(
        user_id=user.id,
        name=data.name,
        period=data.period,
        custom_start_date=data.custom_start_date,
        custom_end_date=data.custom_end_date,
        category_id=category.id,
        amount_rub=data.amount_rub,
        currency_code=currency_code,
        source=getattr(data, "source", "MANUAL") or "MANUAL",
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return _goal_out(db, user, goal)


@router.patch("/{goal_id}", response_model=GoalOut)
def update_goal(
    goal_id: int,
    data: GoalCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    goal = (
        db.query(Goal)
        .filter(Goal.id == goal_id, Goal.user_id == user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    if goal.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit deleted goal")

    category = _resolve_goal_category(db, user, data.category_id)
    if data.period == "CUSTOM":
        _validate_custom_start_date(user, data.custom_start_date)

    currency_code = _validate_goal_currency(db, data.currency_code)
    goal.name = data.name
    goal.period = data.period
    goal.custom_start_date = data.custom_start_date
    goal.custom_end_date = data.custom_end_date
    goal.category_id = category.id
    goal.amount_rub = data.amount_rub
    goal.currency_code = currency_code
    if "source" in getattr(data, "model_fields_set", set()):
        goal.source = getattr(data, "source", "MANUAL") or "MANUAL"

    db.commit()
    db.refresh(goal)
    return _goal_out(db, user, goal)


@router.patch("/{goal_id}/reminders", response_model=GoalOut)
def update_goal_reminders(
    goal_id: int,
    payload: GoalRemindersUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    goal = (
        db.query(Goal)
        .filter(Goal.id == goal_id, Goal.user_id == user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    if goal.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit deleted goal")
    goal.status_reminders_enabled = payload.status_reminders_enabled
    db.commit()
    db.refresh(goal)
    return _goal_out(db, user, goal)


@router.delete("/{goal_id}")
def delete_goal(
    goal_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    goal = (
        db.query(Goal)
        .filter(Goal.id == goal_id, Goal.user_id == user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    if goal.deleted_at is not None:
        return {"ok": True}

    goal.deleted_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.patch("/{goal_id}/deleted_at", response_model=GoalOut)
def update_goal_deleted_at(
    goal_id: int,
    payload: GoalDeletedAtUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Установить или обновить дату удаления цели (при восстановлении из бэкапа)."""
    goal = (
        db.query(Goal)
        .filter(Goal.id == goal_id, Goal.user_id == user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    deleted_dt = datetime.combine(payload.deleted_date, time.min, tzinfo=timezone.utc)
    goal.deleted_at = deleted_dt
    db.commit()
    db.refresh(goal)
    return _goal_out(db, user, goal)
