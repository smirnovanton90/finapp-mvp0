"""Immutable снапшоты планов / PLANNED / бюджетов и факт-план сравнение."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from auth import get_current_user
from db import get_db
from models import Category, FxRate, Goal, Item, Plan, PlanSnapshot, Transaction, User, UserCategoryState
from schemas import (
    PlanFactBudgetItem,
    PlanFactBudgetsSection,
    PlanFactDirectionTotals,
    PlanFactLiveCompareOut,
    PlanFactPaymentsSection,
    PlanFactTableOut,
    PlanFactTableRow,
    PlanFactTimelineBucket,
    PlanSnapshotCompareBudgetsSection,
    PlanSnapshotCompareCurrencyAmount,
    PlanSnapshotCompareOut,
    PlanSnapshotComparePlansSection,
    PlanSnapshotCreate,
    PlanSnapshotDiffFieldChange,
    PlanSnapshotDiffItem,
    PlanSnapshotDiffOut,
    PlanSnapshotDiffPlanRef,
    PlanSnapshotDiffSection,
    PlanSnapshotDiffSummary,
    PlanSnapshotImportIn,
    PlanSnapshotImportOut,
    PlanSnapshotListItemOut,
    PlanSnapshotOut,
    PlanSnapshotPeriodType,
    PlanSnapshotSection,
    PlanSnapshotSummaryOut,
    PlanSnapshotUpdate,
)
from timezones import effective_timezone, transaction_instant

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/plan-snapshots", tags=["plan-snapshots"])

SnapshotReason = Literal["period_start", "on_change", "manual"]
SECTION_NAMES: tuple[PlanSnapshotSection, ...] = (
    "plans",
    "planned_transactions",
    "budgets",
)


_PERIOD_START_TITLES: dict[str, str] = {
    "WEEKLY": "Начало недели",
    "MONTHLY": "Начало месяца",
    "YEARLY": "Начало года",
}

_MONTH_LABELS_RU = (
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


def format_period_key_label(period_type: str | None, period_key: str | None) -> str | None:
    if not period_key:
        return None
    if period_type == "YEARLY":
        return period_key
    if period_type == "MONTHLY":
        try:
            year_str, month_str = period_key.split("-", 1)
            year, month = int(year_str), int(month_str)
            if 1 <= month <= 12:
                return f"{_MONTH_LABELS_RU[month - 1]} {year}"
        except ValueError:
            pass
        return period_key
    if period_type == "WEEKLY":
        try:
            year_str, week_str = period_key.split("-W", 1)
            return f"Неделя {int(week_str)}, {year_str}"
        except ValueError:
            return period_key
    return period_key


def default_auto_snapshot_label(
    reason: SnapshotReason,
    *,
    period_type: str | None = None,
    period_key: str | None = None,
) -> str:
    """Название, фиксируемое при автоматическом создании среза."""
    if reason == "on_change":
        return "Ежедневный срез"
    if reason == "period_start":
        base = _PERIOD_START_TITLES.get(period_type or "", "Начало периода")
        period = format_period_key_label(period_type, period_key)
        return f"{base} · {period}" if period else base
    return "Срез плана"


def period_key_for(period_type: str, day: date) -> str:
    if period_type == "WEEKLY":
        iso = day.isocalendar()
        return f"{iso.year}-W{iso.week:02d}"
    if period_type == "MONTHLY":
        return f"{day.year}-{day.month:02d}"
    if period_type == "YEARLY":
        return str(day.year)
    raise ValueError(f"Unsupported period_type: {period_type}")


def period_bounds(period_type: str, period_key: str) -> tuple[date, date]:
    try:
        if period_type == "WEEKLY":
            year_str, week_str = period_key.split("-W", 1)
            year = int(year_str)
            week = int(week_str)
            start = date.fromisocalendar(year, week, 1)
            return start, start + timedelta(days=6)
        if period_type == "MONTHLY":
            year_str, month_str = period_key.split("-", 1)
            year = int(year_str)
            month = int(month_str)
            start = date(year, month, 1)
            if month == 12:
                end = date(year, 12, 31)
            else:
                end = date(year, month + 1, 1) - timedelta(days=1)
            return start, end
        if period_type == "YEARLY":
            year = int(period_key)
            return date(year, 1, 1), date(year, 12, 31)
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid period_key for {period_type}: {period_key}",
        ) from exc
    raise HTTPException(status_code=400, detail=f"Unsupported period_type: {period_type}")


def _json_default(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    raise TypeError(f"Object of type {type(value)!r} is not JSON serializable")


def hash_payload(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=_json_default)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _tx_date_iso(tx: Transaction) -> str:
    instant = transaction_instant(tx.transaction_date, getattr(tx, "timezone", None))
    return instant.date().isoformat()


def build_plan_snapshot_payload(db: Session, user_id: int) -> dict[str, Any]:
    plans = list(
        db.execute(
            select(Plan)
            .where(
                Plan.user_id == user_id,
                Plan.deleted_at.is_(None),
                Plan.closed_at.is_(None),
            )
            .order_by(Plan.id.asc())
        ).scalars()
    )
    planned_rows = (
        db.query(Transaction, Item.currency_code)
        .join(Item, Item.id == Transaction.primary_item_id)
        .outerjoin(Plan, Plan.id == Transaction.plan_id)
        .filter(
            Transaction.user_id == user_id,
            Transaction.deleted_at.is_(None),
            Transaction.transaction_type == "PLANNED",
            # Закрытые/удалённые планы и их операции в срезы не попадают.
            or_(Transaction.plan_id.is_(None), Plan.closed_at.is_(None)),
            or_(Plan.id.is_(None), Plan.deleted_at.is_(None)),
        )
        .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        .all()
    )
    budgets = list(
        db.execute(
            select(Goal)
            .where(Goal.user_id == user_id, Goal.deleted_at.is_(None))
            .order_by(Goal.id.asc())
        ).scalars()
    )

    plans_section = [
        {
            "id": p.id,
            "name": p.name,
            "direction": p.direction,
            "comment": p.comment,
        }
        for p in plans
    ]
    planned_section: list[dict[str, Any]] = []
    planned_amount_by_currency: dict[str, int] = {}
    planned_parent_count = 0
    for tx, currency_code in planned_rows:
        currency = (currency_code or "RUB").upper()
        amount = int(tx.amount_primary_minor or 0)
        row = {
            "id": tx.id,
            "plan_id": tx.plan_id,
            "date": _tx_date_iso(tx),
            "amount_minor": amount,
            "currency": currency,
            "category_id": tx.category_id,
            "direction": tx.direction,
            "status": tx.status,
            "comment": tx.comment,
            "parent_id": tx.parent_transaction_id,
            "is_split_parent": bool(tx.is_split_parent),
        }
        planned_section.append(row)
        if tx.parent_transaction_id is None:
            planned_parent_count += 1
            planned_amount_by_currency[currency] = (
                planned_amount_by_currency.get(currency, 0) + amount
            )

    budgets_section = [
        {
            "id": g.id,
            "name": g.name,
            "period": g.period,
            "category_id": g.category_id,
            "amount_rub": int(g.amount_rub or 0),
            "currency_code": (getattr(g, "currency_code", None) or "RUB").upper(),
            "custom_start_date": g.custom_start_date.isoformat() if g.custom_start_date else None,
            "custom_end_date": g.custom_end_date.isoformat() if g.custom_end_date else None,
        }
        for g in budgets
    ]
    budgets_target_rub = sum(int(g.amount_rub or 0) for g in budgets)

    return {
        "sections": {
            "plans": plans_section,
            "planned_transactions": planned_section,
            "budgets": budgets_section,
        },
        "summary": {
            "plans_count": len(plans_section),
            "planned_count": planned_parent_count,
            "planned_amount_by_currency": planned_amount_by_currency,
            "budgets_count": len(budgets_section),
            "budgets_target_rub": budgets_target_rub,
        },
    }


def _base_currency(user: User) -> str:
    return (getattr(user, "base_currency", None) or "RUB").strip().upper() or "RUB"


def _budget_target_base(
    db: Session,
    user: User,
    amount_minor: int,
    currency_code: str | None,
    ref_day: date | None = None,
) -> int:
    from goals import _goal_amount_base

    return _goal_amount_base(
        db,
        user,
        int(amount_minor or 0),
        (currency_code or "RUB").upper(),
        ref_day,
    )


def _summary_from_payload(
    db: Session | None,
    user: User | None,
    payload: dict[str, Any],
    as_of: datetime | None = None,
) -> PlanSnapshotSummaryOut:
    raw = payload.get("summary") or {}
    budgets_target_rub = int(raw.get("budgets_target_rub") or 0)
    if db is not None and user is not None:
        budgets = list((payload.get("sections") or {}).get("budgets") or [])
        if budgets:
            zone = ZoneInfo(effective_timezone(user))
            if as_of is not None:
                as_of_day = (
                    as_of.astimezone(zone).date()
                    if as_of.tzinfo is not None
                    else as_of.date()
                )
            else:
                as_of_day = datetime.now(zone).date()
            budgets_target_rub = sum(
                _budget_target_base(
                    db,
                    user,
                    int(b.get("amount_rub") or 0),
                    str(b.get("currency_code") or "RUB"),
                    as_of_day,
                )
                for b in budgets
            )
        elif budgets_target_rub and _base_currency(user) != "RUB":
            from main import _convert_amount_between_currencies

            zone = ZoneInfo(effective_timezone(user))
            day = (
                as_of.astimezone(zone).date()
                if as_of is not None and as_of.tzinfo is not None
                else (as_of.date() if as_of is not None else datetime.now(zone).date())
            )
            budgets_target_rub = _convert_amount_between_currencies(
                budgets_target_rub, "RUB", _base_currency(user), day, db
            )
    return PlanSnapshotSummaryOut(
        plans_count=int(raw.get("plans_count") or 0),
        planned_count=int(raw.get("planned_count") or 0),
        planned_amount_by_currency={
            str(k): int(v) for k, v in (raw.get("planned_amount_by_currency") or {}).items()
        },
        budgets_count=int(raw.get("budgets_count") or 0),
        budgets_target_rub=budgets_target_rub,
    )


def _to_list_item(
    snap: PlanSnapshot,
    db: Session | None = None,
    user: User | None = None,
) -> PlanSnapshotListItemOut:
    return PlanSnapshotListItemOut(
        id=snap.id,
        as_of=snap.as_of,
        reason=snap.reason,  # type: ignore[arg-type]
        period_type=snap.period_type,  # type: ignore[arg-type]
        period_key=snap.period_key,
        label=snap.label,
        comment=snap.comment,
        created_at=snap.created_at,
        summary=_summary_from_payload(db, user, snap.payload or {}, snap.as_of),
        content_hash=snap.content_hash,
    )


def _enrich_payload_with_base(
    db: Session,
    user: User,
    payload: dict[str, Any],
    as_of: datetime | None = None,
) -> dict[str, Any]:
    """Копия payload снапшота с пересчётом плановых сумм и бюджетов в базовую валюту."""
    import copy

    result = copy.deepcopy(payload or {})
    base_currency = _base_currency(user)
    zone = ZoneInfo(effective_timezone(user))
    if as_of is not None:
        as_of_day = (
            as_of.astimezone(zone).date()
            if as_of.tzinfo is not None
            else as_of.date()
        )
    else:
        as_of_day = datetime.now(zone).date()
    sections = result.get("sections") or {}
    series = _fx_series(db)
    planned = sections.get("planned_transactions") or []
    for row in planned:
        if not isinstance(row, dict):
            continue
        date_raw = str(row.get("date") or "")
        try:
            day = date.fromisoformat(date_raw[:10])
        except ValueError:
            day = as_of_day
        row["amount_base_minor"] = _amount_to_base(
            int(row.get("amount_minor") or 0),
            str(row.get("currency") or "RUB"),
            day,
            series,
            db,
            base_currency,
        )
    budgets = sections.get("budgets") or []
    for b in budgets:
        if not isinstance(b, dict):
            continue
        currency = str(b.get("currency_code") or "RUB").upper()
        b["currency_code"] = currency
        b["amount_base"] = _budget_target_base(
            db,
            user,
            int(b.get("amount_rub") or 0),
            currency,
            as_of_day,
        )
    result["base_currency"] = base_currency
    return result


def _filter_payload_sections(
    payload: dict[str, Any],
    sections: Iterable[str] | None,
) -> dict[str, Any]:
    if not sections:
        return payload
    wanted = {s for s in sections if s in SECTION_NAMES}
    full_sections = (payload.get("sections") or {}) if isinstance(payload, dict) else {}
    return {
        "sections": {name: full_sections.get(name, []) for name in wanted},
        "summary": payload.get("summary") or {},
    }


def _last_snapshot(db: Session, user_id: int) -> PlanSnapshot | None:
    return (
        db.query(PlanSnapshot)
        .filter(
            PlanSnapshot.user_id == user_id,
            PlanSnapshot.deleted_at.is_(None),
        )
        .order_by(PlanSnapshot.as_of.desc(), PlanSnapshot.id.desc())
        .first()
    )


def _get_active_snapshot(
    db: Session, user_id: int, snapshot_id: int
) -> PlanSnapshot | None:
    return (
        db.query(PlanSnapshot)
        .filter(
            PlanSnapshot.id == snapshot_id,
            PlanSnapshot.user_id == user_id,
            PlanSnapshot.deleted_at.is_(None),
        )
        .first()
    )


def _insert_snapshot(
    db: Session,
    user: User,
    *,
    reason: SnapshotReason,
    payload: dict[str, Any],
    content_hash: str,
    as_of: datetime | None = None,
    period_type: str | None = None,
    period_key: str | None = None,
    label: str | None = None,
    comment: str | None = None,
    commit: bool = True,
) -> PlanSnapshot:
    snap = PlanSnapshot(
        user_id=user.id,
        as_of=as_of or datetime.now(timezone.utc),
        reason=reason,
        period_type=period_type,
        period_key=period_key,
        content_hash=content_hash,
        payload=payload,
        label=label,
        comment=comment,
    )
    db.add(snap)
    if commit:
        db.commit()
        db.refresh(snap)
    else:
        db.flush()
        db.refresh(snap)
    return snap


def capture_daily_change_snapshot(
    db: Session, user: User, *, commit: bool = True
) -> PlanSnapshot | None:
    """Ежедневный on_change-срез, если содержимое изменилось относительно последнего снапшота."""
    payload = build_plan_snapshot_payload(db, user.id)
    content_hash = hash_payload(payload)
    last = _last_snapshot(db, user.id)
    if last is not None and last.content_hash == content_hash:
        return None
    return _insert_snapshot(
        db,
        user,
        reason="on_change",
        payload=payload,
        content_hash=content_hash,
        label=default_auto_snapshot_label("on_change"),
        commit=commit,
    )


def capture_manual_snapshot(
    db: Session,
    user: User,
    *,
    label: str | None = None,
    comment: str | None = None,
    commit: bool = True,
) -> PlanSnapshot:
    payload = build_plan_snapshot_payload(db, user.id)
    content_hash = hash_payload(payload)
    last = _last_snapshot(db, user.id)
    clean_label = (label.strip() if label else None) or None
    clean_comment = (comment.strip() if comment else None) or None
    if last is not None and last.content_hash == content_hash:
        # Дедуп: тот же контент уже зафиксирован — не плодим копии.
        changed = False
        if clean_label and clean_label != last.label:
            last.label = clean_label
            changed = True
        if clean_comment and clean_comment != last.comment:
            last.comment = clean_comment
            changed = True
        if changed:
            if commit:
                db.commit()
                db.refresh(last)
            else:
                db.flush()
        return last
    return _insert_snapshot(
        db,
        user,
        reason="manual",
        payload=payload,
        content_hash=content_hash,
        label=clean_label,
        comment=clean_comment,
        commit=commit,
    )


def ensure_period_baseline(
    db: Session,
    user: User,
    period_type: PlanSnapshotPeriodType,
    *,
    period_key: str | None = None,
    commit: bool = True,
) -> PlanSnapshot:
    zone = ZoneInfo(effective_timezone(user))
    today = datetime.now(zone).date()
    key = period_key or period_key_for(period_type, today)
    existing = (
        db.query(PlanSnapshot)
        .filter(
            PlanSnapshot.user_id == user.id,
            PlanSnapshot.reason == "period_start",
            PlanSnapshot.period_type == period_type,
            PlanSnapshot.period_key == key,
            PlanSnapshot.deleted_at.is_(None),
        )
        .first()
    )
    if existing:
        return existing

    start, _end = period_bounds(period_type, key)
    as_of = datetime.combine(start, time.min, tzinfo=zone).astimezone(timezone.utc)
    # Если период ещё идёт — as_of = сейчас (честный момент фиксации).
    if start <= today <= _end:
        as_of = datetime.now(timezone.utc)

    payload = build_plan_snapshot_payload(db, user.id)
    content_hash = hash_payload(payload)
    try:
        return _insert_snapshot(
            db,
            user,
            reason="period_start",
            payload=payload,
            content_hash=content_hash,
            as_of=as_of,
            period_type=period_type,
            period_key=key,
            label=default_auto_snapshot_label(
                "period_start", period_type=period_type, period_key=key
            ),
            commit=commit,
        )
    except Exception:
        # Гонка уникального индекса — перечитаем.
        db.rollback()
        existing = (
            db.query(PlanSnapshot)
            .filter(
                PlanSnapshot.user_id == user.id,
                PlanSnapshot.reason == "period_start",
                PlanSnapshot.period_type == period_type,
                PlanSnapshot.period_key == key,
                PlanSnapshot.deleted_at.is_(None),
            )
            .first()
        )
        if existing:
            return existing
        raise


def ensure_baselines_for_user(db: Session, user: User) -> None:
    for period_type in ("WEEKLY", "MONTHLY", "YEARLY"):
        try:
            ensure_period_baseline(db, user, period_type)  # type: ignore[arg-type]
        except Exception:
            logger.exception(
                "Failed to ensure %s baseline for user %s", period_type, user.id
            )


def capture_daily_change_for_user(db: Session, user: User) -> None:
    """Снять ежедневный срез при изменении плана/бюджетов (для cron)."""
    try:
        capture_daily_change_snapshot(db, user)
    except Exception:
        logger.exception("Failed daily plan snapshot for user %s", user.id)


# ---------------------------------------------------------------------------
# Compare helpers
# ---------------------------------------------------------------------------


def _parse_sections_param(raw: str | None) -> list[PlanSnapshotSection] | None:
    if not raw or not raw.strip():
        return None
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    invalid = [p for p in parts if p not in SECTION_NAMES]
    if invalid:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown sections: {', '.join(invalid)}",
        )
    # preserve order, unique
    seen: set[str] = set()
    out: list[PlanSnapshotSection] = []
    for p in parts:
        if p not in seen:
            seen.add(p)
            out.append(p)  # type: ignore[arg-type]
    return out


def _actuals_in_period(
    db: Session,
    user: User,
    start: date,
    end: date,
) -> list[tuple[Transaction, str]]:
    zone = ZoneInfo(effective_timezone(user))
    start_dt = datetime.combine(start, time.min, tzinfo=zone)
    end_dt = datetime.combine(end + timedelta(days=1), time.min, tzinfo=zone)
    # Грубый фильтр по wall-clock + точная проверка через transaction_instant.
    rows = (
        db.query(Transaction, Item.currency_code)
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.transaction_type == "ACTUAL",
            Transaction.is_split_parent.is_(False),
            Transaction.transaction_date >= start_dt.replace(tzinfo=None) - timedelta(days=2),
            Transaction.transaction_date < end_dt.replace(tzinfo=None) + timedelta(days=2),
        )
        .all()
    )
    result: list[tuple[Transaction, str]] = []
    for tx, currency_code in rows:
        instant = transaction_instant(tx.transaction_date, getattr(tx, "timezone", None))
        day = instant.astimezone(zone).date()
        if start <= day <= end:
            result.append((tx, (currency_code or "RUB").upper()))
    return result


def _budget_actual_rub(
    db: Session,
    user: User,
    category_id: int,
    start: date,
    end: date,
) -> int:
    """Факт по категории бюджета за период в базовой валюте пользователя."""
    from goals import _category_descendants
    from models import Category

    base_currency = _base_currency(user)
    descendants = _category_descendants(db)
    cat_ids = descendants.get(category_id, {category_id})
    zone = ZoneInfo(effective_timezone(user))
    rows = (
        db.query(
            Transaction.amount_primary_minor,
            Transaction.transaction_date,
            Transaction.timezone,
            Transaction.direction,
            Item.currency_code,
            Category.scope,
        )
        .join(Item, Item.id == Transaction.primary_item_id)
        .join(Category, Category.id == Transaction.category_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.transaction_type == "ACTUAL",
            Transaction.is_split_parent.is_(False),
            Transaction.category_id.in_(cat_ids),
        )
        .all()
    )
    series = _fx_series(db)

    total = 0
    for amount, tx_date, tz_name, direction, currency_code, scope in rows:
        instant = transaction_instant(tx_date, tz_name)
        day = instant.astimezone(zone).date()
        if not (start <= day <= end):
            continue
        if scope == "INCOME" and direction != "INCOME":
            continue
        if scope == "EXPENSE" and direction != "EXPENSE":
            continue
        if scope == "BOTH" and direction not in ("INCOME", "EXPENSE"):
            continue
        currency = (currency_code or "RUB").upper()
        converted = _amount_to_base(
            int(amount or 0), currency, day, series, db, base_currency
        )
        if converted is None:
            continue
        total += converted
    return total


def _compare_plans_section(
    db: Session,
    user: User,
    payload: dict[str, Any],
    actuals: list[tuple[Transaction, str]],
    start: date,
    end: date,
) -> PlanSnapshotComparePlansSection:
    sections = payload.get("sections") or {}
    planned_rows = list(sections.get("planned_transactions") or [])
    plans = list(sections.get("plans") or [])
    planned_parents = [r for r in planned_rows if r.get("parent_id") is None]
    planned_ids = {int(r["id"]) for r in planned_parents if r.get("id") is not None}

    base_currency = _base_currency(user)
    series = _fx_series(db)
    zone = ZoneInfo(effective_timezone(user))

    planned_base_total = 0
    planned_out: list[dict[str, Any]] = []
    for row in planned_parents:
        cur = str(row.get("currency") or "RUB").upper()
        amount = int(row.get("amount_minor") or 0)
        date_raw = str(row.get("date") or "")
        try:
            day = date.fromisoformat(date_raw[:10])
        except ValueError:
            day = min(end, datetime.now(zone).date())
        base_amount = _amount_to_base(
            amount, cur, day, series, db, base_currency
        )
        if base_amount:
            planned_base_total += base_amount
        row_copy = dict(row)
        row_copy["amount_base_minor"] = base_amount
        planned_out.append(row_copy)

    realizing = [
        (tx, cur)
        for tx, cur in actuals
        if tx.realizes_planned_id is not None and int(tx.realizes_planned_id) in planned_ids
    ]
    # Если realize-связей нет — учитываем ACTUAL с тем же plan_id, что у плановых из среза.
    plan_ids = {
        int(r["plan_id"])
        for r in planned_parents
        if r.get("plan_id") is not None
    }
    if not realizing and plan_ids:
        realizing = [
            (tx, cur) for tx, cur in actuals if tx.plan_id is not None and int(tx.plan_id) in plan_ids
        ]

    actual_base_total = 0
    realizing_out: list[dict[str, Any]] = []
    realized_planned_ids: set[int] = set()
    for tx, cur in realizing:
        instant = transaction_instant(
            tx.transaction_date, getattr(tx, "timezone", None)
        )
        local_day = instant.astimezone(zone).date()
        amount = int(tx.amount_primary_minor or 0)
        base_amount = _amount_to_base(
            amount, cur, local_day, series, db, base_currency
        )
        if base_amount:
            actual_base_total += base_amount
        if tx.realizes_planned_id is not None:
            realized_planned_ids.add(int(tx.realizes_planned_id))
        realizing_out.append(
            {
                "id": tx.id,
                "plan_id": tx.plan_id,
                "realizes_planned_id": tx.realizes_planned_id,
                "date": _tx_date_iso(tx),
                "amount_minor": amount,
                "amount_base_minor": base_amount,
                "currency": cur,
                "direction": tx.direction,
                "category_id": tx.category_id,
                "comment": tx.comment,
            }
        )

    planned_by_currency = {base_currency: planned_base_total}
    actual_by_currency = {base_currency: actual_base_total}
    amounts = [
        PlanSnapshotCompareCurrencyAmount(
            currency=base_currency,
            planned_minor=planned_base_total,
            actual_minor=actual_base_total,
            delta_minor=actual_base_total - planned_base_total,
        )
    ]

    return PlanSnapshotComparePlansSection(
        plans_count=len(plans),
        planned_count=len(planned_parents),
        planned_amount_by_currency=planned_by_currency,
        actual_amount_by_currency=actual_by_currency,
        realized_planned_count=len(realized_planned_ids),
        unrealized_planned_count=max(0, len(planned_parents) - len(realized_planned_ids)),
        amounts=amounts,
        planned_transactions=planned_out,
        realizing_actuals=realizing_out,
    )


def _compare_budgets_section(
    db: Session,
    user: User,
    payload: dict[str, Any],
    start: date,
    end: date,
    period_type: str | None = None,
) -> PlanSnapshotCompareBudgetsSection:
    budgets = list((payload.get("sections") or {}).get("budgets") or [])
    if period_type:
        budgets = [b for b in budgets if str(b.get("period") or "") == period_type]
    zone = ZoneInfo(effective_timezone(user))
    today = datetime.now(zone).date()
    ref_day = min(end, today) if end <= today else today
    items: list[dict[str, Any]] = []
    target_total = 0
    actual_total = 0
    for b in budgets:
        target = _budget_target_base(
            db,
            user,
            int(b.get("amount_rub") or 0),
            str(b.get("currency_code") or "RUB"),
            ref_day,
        )
        cat_id = int(b["category_id"])
        actual = _budget_actual_rub(db, user, cat_id, start, end)
        target_total += target
        actual_total += actual
        items.append(
            {
                "id": b.get("id"),
                "name": b.get("name"),
                "period": b.get("period"),
                "category_id": cat_id,
                "target_rub": target,
                "actual_rub": actual,
                "delta_rub": actual - target,
            }
        )
    return PlanSnapshotCompareBudgetsSection(
        budgets_count=len(budgets),
        budgets_target_rub=target_total,
        budgets_actual_rub=actual_total,
        delta_rub=actual_total - target_total,
        items=items,
    )


def _fx_series(db: Session) -> dict[str, list[tuple[date, float]]]:
    fx_rows = (
        db.query(FxRate.char_code, FxRate.rate_date, FxRate.rate)
        .filter(FxRate.rate > 0)
        .order_by(FxRate.char_code.asc(), FxRate.rate_date.asc())
        .all()
    )
    series: dict[str, list[tuple[date, float]]] = {}
    for code, rate_date, rate in fx_rows:
        series.setdefault(code, []).append((rate_date, float(rate)))
    return series


def _series_rate(
    series: dict[str, list[tuple[date, float]]],
    code: str,
    day: date,
) -> float | None:
    points = series.get(code) or []
    if not points:
        return None
    for rate_date, rate in points:
        if rate_date == day:
            return float(rate)
    best: float | None = None
    for rate_date, rate in points:
        if rate_date <= day:
            best = float(rate)
        else:
            break
    if best is not None:
        return best
    # Ближайшая дата после запрошенной.
    return float(points[0][1])


def _amount_to_base(
    amount_minor: int,
    currency: str,
    day: date,
    series: dict[str, list[tuple[date, float]]],
    db: Session,
    base_currency: str,
) -> int | None:
    code = (currency or "RUB").strip().upper() or "RUB"
    target = (base_currency or "RUB").strip().upper() or "RUB"
    amount = int(amount_minor or 0)
    if code == target:
        return amount
    from_rate = _series_rate(series, code, day)
    target_rate = 1.0 if target == "RUB" else _series_rate(series, target, day)
    if from_rate is not None and target_rate is not None and from_rate > 0 and target_rate > 0:
        return int(round(amount * from_rate / target_rate))
    from main import _convert_amount_strict

    return _convert_amount_strict(amount, code, target, day, db)


def _timeline_buckets(
    granularity: str,
    start: date,
    end: date,
) -> list[tuple[str, str, date, date]]:
    """Список (key, label, bucket_start, bucket_end) по нарезке внутри диапазона."""
    buckets: list[tuple[str, str, date, date]] = []
    if start > end:
        return buckets

    if granularity == "WEEKLY":
        cursor = start
        while cursor <= end:
            iso = cursor.isocalendar()
            week_start = date.fromisocalendar(iso.year, iso.week, 1)
            week_end = week_start + timedelta(days=6)
            bucket_start = max(week_start, start)
            bucket_end = min(week_end, end)
            key = f"{iso.year}-W{iso.week:02d}"
            label = f"Нед. {iso.week}"
            if not any(b[0] == key for b in buckets):
                buckets.append((key, label, bucket_start, bucket_end))
            cursor = week_end + timedelta(days=1)
        return buckets

    if granularity == "MONTHLY":
        month_labels = (
            "янв",
            "фев",
            "мар",
            "апр",
            "май",
            "июн",
            "июл",
            "авг",
            "сен",
            "окт",
            "ноя",
            "дек",
        )
        year, month = start.year, start.month
        while True:
            bucket_start = date(year, month, 1)
            if month == 12:
                bucket_end = date(year, 12, 31)
            else:
                bucket_end = date(year, month + 1, 1) - timedelta(days=1)
            if bucket_start > end:
                break
            if bucket_end >= start:
                key = f"{year}-{month:02d}"
                label = month_labels[month - 1]
                if year != start.year or year != end.year:
                    label = f"{label} {year}"
                buckets.append(
                    (key, label, max(bucket_start, start), min(bucket_end, end))
                )
            if month == 12:
                year, month = year + 1, 1
            else:
                month += 1
        return buckets

    # YEARLY — бакеты по календарным годам
    for year in range(start.year, end.year + 1):
        bucket_start = date(year, 1, 1)
        bucket_end = date(year, 12, 31)
        buckets.append(
            (str(year), str(year), max(bucket_start, start), min(bucket_end, end))
        )
    return buckets


def _live_payments_section(
    db: Session,
    user: User,
    granularity: str,
    start: date,
    end: date,
    *,
    snapshot_payload: dict[str, Any] | None = None,
) -> PlanFactPaymentsSection:
    zone = ZoneInfo(effective_timezone(user))
    series = _fx_series(db)
    base_currency = _base_currency(user)
    start_dt = datetime.combine(start, time.min, tzinfo=zone)
    end_dt = datetime.combine(end + timedelta(days=1), time.min, tzinfo=zone)

    income_planned = 0
    income_actual = 0
    expense_planned = 0
    expense_actual = 0
    bucket_defs = _timeline_buckets(granularity, start, end)
    expense_planned_by_key = {key: 0 for key, *_ in bucket_defs}
    expense_actual_by_key = {key: 0 for key, *_ in bucket_defs}

    def bucket_key_for(day: date) -> str | None:
        for key, _label, b_start, b_end in bucket_defs:
            if b_start <= day <= b_end:
                return key
        return None

    # Факт всегда из живых ACTUAL.
    actual_rows = (
        db.query(
            Transaction.direction,
            Transaction.amount_primary_minor,
            Transaction.transaction_date,
            Transaction.timezone,
            Transaction.category_id,
            Item.currency_code,
        )
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            Transaction.direction.in_(("INCOME", "EXPENSE")),
            Transaction.transaction_type == "ACTUAL",
            Transaction.transaction_date >= start_dt.replace(tzinfo=None) - timedelta(days=2),
            Transaction.transaction_date < end_dt.replace(tzinfo=None) + timedelta(days=2),
        )
        .all()
    )
    for direction, amount, tx_date, tz_name, category_id, currency_code in actual_rows:
        instant = transaction_instant(tx_date, tz_name)
        day = instant.astimezone(zone).date()
        if not (start <= day <= end):
            continue
        rub = _amount_to_base(
            int(amount or 0),
            currency_code or "RUB",
            day,
            series,
            db,
            base_currency,
        )
        if rub is None or rub == 0:
            continue
        if direction == "INCOME":
            income_actual += rub
        else:
            expense_actual += rub
            key = bucket_key_for(day)
            if key is not None:
                expense_actual_by_key[key] = expense_actual_by_key.get(key, 0) + rub

    if snapshot_payload is not None:
        planned_rows = list(
            (snapshot_payload.get("sections") or {}).get("planned_transactions") or []
        )
        for row in planned_rows:
            if row.get("parent_id") is not None:
                continue
            date_raw = str(row.get("date") or "")
            try:
                day = date.fromisoformat(date_raw[:10])
            except ValueError:
                continue
            if not (start <= day <= end):
                continue
            rub = _amount_to_base(
                int(row.get("amount_minor") or 0),
                str(row.get("currency") or "RUB"),
                day,
                series,
                db,
                base_currency,
            )
            if rub is None or rub == 0:
                continue
            direction = str(row.get("direction") or "")
            if direction == "INCOME":
                income_planned += rub
            elif direction == "EXPENSE":
                expense_planned += rub
                key = bucket_key_for(day)
                if key is not None:
                    expense_planned_by_key[key] = expense_planned_by_key.get(key, 0) + rub
    else:
        planned_rows = (
            db.query(
                Transaction.direction,
                Transaction.amount_primary_minor,
                Transaction.transaction_date,
                Transaction.timezone,
                Transaction.category_id,
                Item.currency_code,
            )
            .join(Item, Item.id == Transaction.primary_item_id)
            .filter(
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
                Transaction.direction.in_(("INCOME", "EXPENSE")),
                Transaction.transaction_type == "PLANNED",
                Transaction.status != "REALIZED",
                Transaction.transaction_date
                >= start_dt.replace(tzinfo=None) - timedelta(days=2),
                Transaction.transaction_date < end_dt.replace(tzinfo=None) + timedelta(days=2),
            )
            .all()
        )
        for direction, amount, tx_date, tz_name, category_id, currency_code in planned_rows:
            instant = transaction_instant(tx_date, tz_name)
            day = instant.astimezone(zone).date()
            if not (start <= day <= end):
                continue
            rub = _amount_to_base(
                int(amount or 0),
                currency_code or "RUB",
                day,
                series,
                db,
                base_currency,
            )
            if rub is None or rub == 0:
                continue
            if direction == "INCOME":
                income_planned += rub
            else:
                expense_planned += rub
                key = bucket_key_for(day)
                if key is not None:
                    expense_planned_by_key[key] = expense_planned_by_key.get(key, 0) + rub

    timeline = [
        PlanFactTimelineBucket(
            key=key,
            label=label,
            planned_rub=expense_planned_by_key.get(key, 0),
            actual_rub=expense_actual_by_key.get(key, 0),
        )
        for key, label, _s, _e in bucket_defs
    ]
    return PlanFactPaymentsSection(
        income=PlanFactDirectionTotals(
            planned_rub=income_planned,
            actual_rub=income_actual,
            delta_rub=income_actual - income_planned,
        ),
        expense=PlanFactDirectionTotals(
            planned_rub=expense_planned,
            actual_rub=expense_actual,
            delta_rub=expense_actual - expense_planned,
        ),
        timeline=timeline,
    )


def _live_budgets_section(
    db: Session,
    user: User,
    granularity: str,
    start: date,
    end: date,
    *,
    snapshot_payload: dict[str, Any] | None = None,
) -> PlanFactBudgetsSection:
    """Бюджеты только той же нарезки (WEEKLY/MONTHLY/YEARLY), факт — за выбранный диапазон."""
    items: list[PlanFactBudgetItem] = []
    target_total = 0
    actual_total = 0
    zone = ZoneInfo(effective_timezone(user))
    today = datetime.now(zone).date()
    ref_day = min(end, today)

    if snapshot_payload is not None:
        budgets = [
            b
            for b in list((snapshot_payload.get("sections") or {}).get("budgets") or [])
            if str(b.get("period") or "") == granularity
        ]
        for b in budgets:
            target = _budget_target_base(
                db,
                user,
                int(b.get("amount_rub") or 0),
                str(b.get("currency_code") or "RUB"),
                ref_day,
            )
            cat_id = int(b["category_id"])
            actual = _budget_actual_rub(db, user, cat_id, start, end)
            target_total += target
            actual_total += actual
            items.append(
                PlanFactBudgetItem(
                    id=int(b.get("id") or 0),
                    name=str(b.get("name") or f"Бюджет #{b.get('id')}"),
                    period=str(b.get("period") or granularity),
                    category_id=cat_id,
                    target_rub=target,
                    actual_rub=actual,
                    delta_rub=actual - target,
                )
            )
    else:
        budgets = list(
            db.execute(
                select(Goal)
                .where(
                    Goal.user_id == user.id,
                    Goal.deleted_at.is_(None),
                    Goal.period == granularity,
                )
                .order_by(Goal.id.asc())
            ).scalars()
        )
        for g in budgets:
            target = _budget_target_base(
                db,
                user,
                int(g.amount_rub or 0),
                getattr(g, "currency_code", None) or "RUB",
                ref_day,
            )
            actual = _budget_actual_rub(db, user, g.category_id, start, end)
            target_total += target
            actual_total += actual
            items.append(
                PlanFactBudgetItem(
                    id=g.id,
                    name=g.name,
                    period=g.period,
                    category_id=g.category_id,
                    target_rub=target,
                    actual_rub=actual,
                    delta_rub=actual - target,
                )
            )

    return PlanFactBudgetsSection(
        budgets_count=len(items),
        budgets_target_rub=target_total,
        budgets_actual_rub=actual_total,
        delta_rub=actual_total - target_total,
        items=items,
    )


# ---------------------------------------------------------------------------
# Plan-fact table (categories × planned / budget / remainders / fact)
# ---------------------------------------------------------------------------

_PERIOD_RANK = {"WEEKLY": 0, "MONTHLY": 1, "YEARLY": 2}


def _containing_month_bounds(day: date) -> tuple[date, date]:
    start = date(day.year, day.month, 1)
    if day.month == 12:
        end = date(day.year, 12, 31)
    else:
        end = date(day.year, day.month + 1, 1) - timedelta(days=1)
    return start, end


def _containing_year_bounds(day: date) -> tuple[date, date]:
    return date(day.year, 1, 1), date(day.year, 12, 31)


def _count_iso_weeks_overlapping(start: date, end: date) -> int:
    if start > end:
        return 0
    cursor = start
    seen: set[str] = set()
    while cursor <= end:
        iso = cursor.isocalendar()
        seen.add(f"{iso.year}-W{iso.week:02d}")
        week_end = date.fromisocalendar(iso.year, iso.week, 7)
        cursor = week_end + timedelta(days=1)
    return len(seen)


def _count_months_overlapping(start: date, end: date) -> int:
    if start > end:
        return 0
    return (end.year - start.year) * 12 + (end.month - start.month) + 1


def _budget_multiplier(
    budget_period: str,
    view_period: str,
    start: date,
    end: date,
) -> int:
    """Сколько раз бюджет меньшей нарезки входит в выбранный период."""
    if budget_period == view_period:
        if budget_period == "MONTHLY":
            return max(1, _count_months_overlapping(start, end))
        return 1
    if _PERIOD_RANK.get(budget_period, 99) > _PERIOD_RANK.get(view_period, -1):
        return 0
    if budget_period == "WEEKLY":
        return max(1, _count_iso_weeks_overlapping(start, end))
    if budget_period == "MONTHLY" and view_period == "YEARLY":
        return max(1, _count_months_overlapping(start, end))
    return 1


def _resolve_l1_id(
    category_id: int,
    parent_of: dict[int, int | None],
) -> int:
    current = category_id
    seen: set[int] = set()
    while True:
        if current in seen:
            return current
        seen.add(current)
        parent = parent_of.get(current)
        if parent is None:
            return current
        current = parent


def _rub_by_l1_in_window(
    db: Session,
    user: User,
    start: date,
    end: date,
    *,
    transaction_type: str,
    parent_of: dict[int, int | None],
    series: dict[str, list[tuple[date, float]]],
    resolve_l1: bool = True,
) -> dict[int, dict[str, int]]:
    """category_l1_id (or exact category_id) -> {INCOME|EXPENSE -> base_cents}."""
    zone = ZoneInfo(effective_timezone(user))
    base_currency = _base_currency(user)
    start_dt = datetime.combine(start, time.min, tzinfo=zone)
    end_dt = datetime.combine(end + timedelta(days=1), time.min, tzinfo=zone)
    q = (
        db.query(
            Transaction.direction,
            Transaction.amount_primary_minor,
            Transaction.transaction_date,
            Transaction.timezone,
            Transaction.category_id,
            Item.currency_code,
        )
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            Transaction.direction.in_(("INCOME", "EXPENSE")),
            Transaction.transaction_type == transaction_type,
            Transaction.category_id.isnot(None),
            Transaction.transaction_date >= start_dt.replace(tzinfo=None) - timedelta(days=2),
            Transaction.transaction_date < end_dt.replace(tzinfo=None) + timedelta(days=2),
        )
    )
    out: dict[int, dict[str, int]] = {}
    for direction, amount, tx_date, tz_name, category_id, currency_code in q.all():
        if category_id is None:
            continue
        instant = transaction_instant(tx_date, tz_name)
        day = instant.astimezone(zone).date()
        if not (start <= day <= end):
            continue
        rub = _amount_to_base(
            int(amount or 0),
            currency_code or "RUB",
            day,
            series,
            db,
            base_currency,
        )
        if rub is None or rub == 0:
            continue
        key = (
            _resolve_l1_id(int(category_id), parent_of)
            if resolve_l1
            else int(category_id)
        )
        bucket = out.setdefault(key, {"INCOME": 0, "EXPENSE": 0})
        if direction in ("INCOME", "EXPENSE"):
            bucket[direction] = bucket.get(direction, 0) + rub
    return out


def _planned_by_l1_from_snapshot(
    payload: dict[str, Any],
    start: date,
    end: date,
    *,
    parent_of: dict[int, int | None],
    series: dict[str, list[tuple[date, float]]],
    db: Session,
    base_currency: str,
    resolve_l1: bool = True,
) -> dict[int, dict[str, int]]:
    """Плановые из среза → L1 (или точная категория) → {INCOME|EXPENSE -> base}."""
    out: dict[int, dict[str, int]] = {}
    rows = list((payload.get("sections") or {}).get("planned_transactions") or [])
    for row in rows:
        if row.get("parent_id") is not None:
            continue
        cat_raw = row.get("category_id")
        if cat_raw is None:
            continue
        date_raw = str(row.get("date") or "")
        try:
            day = date.fromisoformat(date_raw[:10])
        except ValueError:
            continue
        if not (start <= day <= end):
            continue
        rub = _amount_to_base(
            int(row.get("amount_minor") or 0),
            str(row.get("currency") or "RUB"),
            day,
            series,
            db,
            base_currency,
        )
        if rub is None or rub == 0:
            continue
        direction = str(row.get("direction") or "")
        if direction not in ("INCOME", "EXPENSE"):
            continue
        key = (
            _resolve_l1_id(int(cat_raw), parent_of)
            if resolve_l1
            else int(cat_raw)
        )
        bucket = out.setdefault(key, {"INCOME": 0, "EXPENSE": 0})
        bucket[direction] = bucket.get(direction, 0) + rub
    return out


def _budget_maps_from_entries(
    entries: list[tuple[str, int, int]],
    *,
    period_type: PlanSnapshotPeriodType,
    start: date,
    end: date,
    parent_of: dict[int, int | None],
    need_month: bool,
    need_year: bool,
    resolve_l1: bool = True,
) -> tuple[dict[int, int], dict[int, int], dict[int, int]]:
    """entries: (period, category_id, amount_rub) → по L1 или точным категориям."""
    period_budget_by_l1: dict[int, int] = {}
    month_budget_by_l1: dict[int, int] = {}
    year_budget_by_l1: dict[int, int] = {}
    view_rank = _PERIOD_RANK[period_type]

    for g_period, category_id, amount in entries:
        if g_period not in _PERIOD_RANK:
            continue
        key = (
            _resolve_l1_id(int(category_id), parent_of)
            if resolve_l1
            else int(category_id)
        )
        if _PERIOD_RANK[g_period] <= view_rank:
            mult = _budget_multiplier(g_period, period_type, start, end)
            period_budget_by_l1[key] = period_budget_by_l1.get(key, 0) + amount * mult
        if need_month and g_period == "MONTHLY":
            month_budget_by_l1[key] = month_budget_by_l1.get(key, 0) + amount
        if need_year and g_period == "YEARLY":
            year_budget_by_l1[key] = year_budget_by_l1.get(key, 0) + amount
    return period_budget_by_l1, month_budget_by_l1, year_budget_by_l1


def _resolve_plan_fact_range(
    date_from: date, date_to: date
) -> tuple[PlanSnapshotPeriodType, str, date, date]:
    """Ограничение периода план-факта: неделя, месяц, несколько полных месяцев или год."""
    if date_from > date_to:
        date_from, date_to = date_to, date_from
    if (
        date_from == date(date_from.year, 1, 1)
        and date_to == date(date_from.year, 12, 31)
    ):
        return "YEARLY", str(date_from.year), date_from, date_to
    is_month_end = (date_to + timedelta(days=1)).month != date_to.month
    if date_from.day == 1 and is_month_end:
        if (date_from.year, date_from.month) == (date_to.year, date_to.month):
            key = f"{date_from.year:04d}-{date_from.month:02d}"
        else:
            key = (
                f"{date_from.year:04d}-{date_from.month:02d}"
                f"..{date_to.year:04d}-{date_to.month:02d}"
            )
        return "MONTHLY", key, date_from, date_to
    iso_from = date_from.isocalendar()
    iso_to = date_to.isocalendar()
    if (
        date_from.weekday() == 0
        and date_to == date_from + timedelta(days=6)
        and (iso_from.year, iso_from.week) == (iso_to.year, iso_to.week)
    ):
        return (
            "WEEKLY",
            f"{iso_from.year}-W{iso_from.week:02d}",
            date_from,
            date_to,
        )
    raise HTTPException(
        status_code=400,
        detail="Период должен быть неделей, месяцем, несколькими полными месяцами или годом",
    )


def _build_plan_fact_table(
    db: Session,
    user: User,
    period_type: PlanSnapshotPeriodType,
    period_key: str,
    *,
    snapshot_id: int | None = None,
    range_start: date | None = None,
    range_end: date | None = None,
) -> PlanFactTableOut:
    if range_start is not None and range_end is not None:
        start, end = range_start, range_end
    else:
        start, end = period_bounds(period_type, period_key)
    zone = ZoneInfo(effective_timezone(user))
    today = datetime.now(zone).date()
    # Для среза плановый период (в т.ч. будущий) допустим: смотрим план/бюджеты среза.
    # Для живого план-факта период должен быть историческим.
    if snapshot_id is None and start > today:
        raise HTTPException(
            status_code=400,
            detail="Период должен быть историческим (начало не позже сегодня)",
        )
    fact_end = min(end, today)

    snap: PlanSnapshot | None = None
    snapshot_payload: dict[str, Any] | None = None
    if snapshot_id is not None:
        snap = _get_active_snapshot(db, user.id, snapshot_id)
        if not snap:
            raise HTTPException(status_code=404, detail="Snapshot not found")
        snapshot_payload = snap.payload or {}

    categories = list(
        db.execute(
            select(Category).where(
                or_(Category.owner_user_id.is_(None), Category.owner_user_id == user.id),
                Category.archived_at.is_(None),
            )
        ).scalars()
    )
    states = {
        s.category_id: s
        for s in db.execute(
            select(UserCategoryState).where(UserCategoryState.user_id == user.id)
        ).scalars()
    }
    parent_of: dict[int, int | None] = {c.id: c.parent_id for c in categories}
    cat_by_id = {c.id: c for c in categories}

    def _is_enabled(cat_id: int) -> bool:
        state = states.get(cat_id)
        return True if state is None else bool(state.enabled)

    # L1 = корни дерева (нет родителя в доступном наборе), только включённые
    l1_cats = [
        c
        for c in categories
        if (c.parent_id is None or c.parent_id not in cat_by_id)
        and _is_enabled(c.id)
    ]
    l1_cats.sort(key=lambda c: (0 if c.scope == "INCOME" else 1, c.name.lower()))

    series = _fx_series(db)
    base_currency = _base_currency(user)
    ref_day = min(end, today)
    if snapshot_payload is not None:
        planned_by_l1 = _planned_by_l1_from_snapshot(
            snapshot_payload,
            start,
            end,
            parent_of=parent_of,
            series=series,
            db=db,
            base_currency=base_currency,
        )
    else:
        planned_by_l1 = _rub_by_l1_in_window(
            db,
            user,
            start,
            end,
            transaction_type="PLANNED",
            parent_of=parent_of,
            series=series,
        )
    fact_by_l1 = _rub_by_l1_in_window(
        db, user, start, fact_end, transaction_type="ACTUAL", parent_of=parent_of, series=series
    )

    month_start, month_end = _containing_month_bounds(start)
    year_start, year_end = _containing_year_bounds(start)
    month_fact_end = min(month_end, today)
    year_fact_end = min(year_end, today)
    need_month = period_type == "WEEKLY"
    need_year = period_type in ("WEEKLY", "MONTHLY")
    month_fact_by_l1 = (
        _rub_by_l1_in_window(
            db,
            user,
            month_start,
            month_fact_end,
            transaction_type="ACTUAL",
            parent_of=parent_of,
            series=series,
        )
        if need_month
        else {}
    )
    year_fact_by_l1 = (
        _rub_by_l1_in_window(
            db,
            user,
            year_start,
            year_fact_end,
            transaction_type="ACTUAL",
            parent_of=parent_of,
            series=series,
        )
        if need_year
        else {}
    )

    # Бюджеты → L1: period_budget / month_parent / year_parent
    if snapshot_payload is not None:
        budget_entries = [
            (
                str(b.get("period") or ""),
                int(b["category_id"]),
                _budget_target_base(
                    db,
                    user,
                    int(b.get("amount_rub") or 0),
                    str(b.get("currency_code") or "RUB"),
                    ref_day,
                ),
            )
            for b in list((snapshot_payload.get("sections") or {}).get("budgets") or [])
            if b.get("category_id") is not None
        ]
    else:
        goals = list(
            db.execute(
                select(Goal).where(
                    Goal.user_id == user.id,
                    Goal.deleted_at.is_(None),
                    Goal.period.in_(("WEEKLY", "MONTHLY", "YEARLY")),
                )
            ).scalars()
        )
        budget_entries = [
            (
                str(g.period),
                int(g.category_id),
                _budget_target_base(
                    db,
                    user,
                    int(g.amount_rub or 0),
                    getattr(g, "currency_code", None) or "RUB",
                    ref_day,
                ),
            )
            for g in goals
        ]

    period_budget_by_l1, month_budget_by_l1, year_budget_by_l1 = _budget_maps_from_entries(
        budget_entries,
        period_type=period_type,
        start=start,
        end=end,
        parent_of=parent_of,
        need_month=need_month,
        need_year=need_year,
    )

    show_month_remainder = need_month and bool(month_budget_by_l1)
    show_year_remainder = need_year and bool(year_budget_by_l1)

    # Точные суммы по категориям — для дочерних строк дерева категорий.
    if snapshot_payload is not None:
        planned_exact = _planned_by_l1_from_snapshot(
            snapshot_payload,
            start,
            end,
            parent_of=parent_of,
            series=series,
            db=db,
            base_currency=base_currency,
            resolve_l1=False,
        )
    else:
        planned_exact = _rub_by_l1_in_window(
            db,
            user,
            start,
            end,
            transaction_type="PLANNED",
            parent_of=parent_of,
            series=series,
            resolve_l1=False,
        )
    fact_exact = _rub_by_l1_in_window(
        db,
        user,
        start,
        fact_end,
        transaction_type="ACTUAL",
        parent_of=parent_of,
        series=series,
        resolve_l1=False,
    )
    month_fact_exact = (
        _rub_by_l1_in_window(
            db,
            user,
            month_start,
            month_fact_end,
            transaction_type="ACTUAL",
            parent_of=parent_of,
            series=series,
            resolve_l1=False,
        )
        if need_month
        else {}
    )
    year_fact_exact = (
        _rub_by_l1_in_window(
            db,
            user,
            year_start,
            year_fact_end,
            transaction_type="ACTUAL",
            parent_of=parent_of,
            series=series,
            resolve_l1=False,
        )
        if need_year
        else {}
    )
    period_budget_exact, month_budget_exact, year_budget_exact = (
        _budget_maps_from_entries(
            budget_entries,
            period_type=period_type,
            start=start,
            end=end,
            parent_of=parent_of,
            need_month=need_month,
            need_year=need_year,
            resolve_l1=False,
        )
    )
    children_by_parent: dict[int, list[Category]] = {}
    for category in categories:
        if (
            category.parent_id is not None
            and category.parent_id in cat_by_id
            and _is_enabled(category.id)
        ):
            children_by_parent.setdefault(category.parent_id, []).append(category)
    for child_list in children_by_parent.values():
        child_list.sort(key=lambda c: c.name.lower())

    def collect_child(
        category: Category, direction: Literal["INCOME", "EXPENSE"]
    ) -> tuple[PlanFactTableRow, dict[str, int | bool]] | None:
        totals: dict[str, int | bool] = {
            "planned": int(planned_exact.get(category.id, {}).get(direction, 0)),
            "fact": int(fact_exact.get(category.id, {}).get(direction, 0)),
            "budget": int(period_budget_exact.get(category.id, 0)),
            "month_budget": int(month_budget_exact.get(category.id, 0)),
            "month_fact": int(
                month_fact_exact.get(category.id, {}).get(direction, 0)
            ),
            "year_budget": int(year_budget_exact.get(category.id, 0)),
            "year_fact": int(
                year_fact_exact.get(category.id, {}).get(direction, 0)
            ),
            "has_month_budget": category.id in month_budget_exact,
            "has_year_budget": category.id in year_budget_exact,
        }
        child_rows: list[PlanFactTableRow] = []
        for child in children_by_parent.get(category.id, []):
            child_result = collect_child(child, direction)
            if not child_result:
                continue
            child_row, child_totals = child_result
            child_rows.append(child_row)
            for numeric_key in (
                "planned",
                "fact",
                "budget",
                "month_budget",
                "month_fact",
                "year_budget",
                "year_fact",
            ):
                totals[numeric_key] = int(totals[numeric_key]) + int(
                    child_totals[numeric_key]
                )
            totals["has_month_budget"] = bool(
                totals["has_month_budget"]
            ) or bool(child_totals["has_month_budget"])
            totals["has_year_budget"] = bool(
                totals["has_year_budget"]
            ) or bool(child_totals["has_year_budget"])

        has_values = (
            int(totals["planned"]) != 0
            or int(totals["fact"]) != 0
            or int(totals["budget"]) != 0
            or bool(totals["has_month_budget"])
            or bool(totals["has_year_budget"])
        )
        if not has_values and not child_rows:
            return None

        month_rem = (
            int(totals["month_budget"]) - int(totals["month_fact"])
            if show_month_remainder and bool(totals["has_month_budget"])
            else None
        )
        year_rem = (
            int(totals["year_budget"]) - int(totals["year_fact"])
            if show_year_remainder and bool(totals["has_year_budget"])
            else None
        )
        row = PlanFactTableRow(
            category_id=category.id,
            category_name=category.name,
            direction=direction,
            planned_rub=int(totals["planned"]),
            budget_rub=int(totals["budget"]),
            month_budget_remaining_rub=month_rem,
            year_budget_remaining_rub=year_rem,
            fact_rub=int(totals["fact"]),
            children=child_rows,
        )
        return row, totals

    def build_child_rows(
        parent_id: int, direction: Literal["INCOME", "EXPENSE"]
    ) -> list[PlanFactTableRow]:
        result: list[PlanFactTableRow] = []
        for child in children_by_parent.get(parent_id, []):
            child_result = collect_child(child, direction)
            if child_result:
                result.append(child_result[0])
        return result

    rows: list[PlanFactTableRow] = []
    tot_planned = tot_budget = tot_fact = 0
    tot_month_rem = 0
    tot_year_rem = 0
    has_month_rem = False
    has_year_rem = False

    for cat in l1_cats:
        scope = cat.scope
        if scope == "INCOME":
            direction: Literal["INCOME", "EXPENSE"] = "INCOME"
        elif scope == "EXPENSE":
            direction = "EXPENSE"
        else:
            # BOTH: направление по преобладанию факта/плана, иначе EXPENSE
            p = planned_by_l1.get(cat.id, {})
            f = fact_by_l1.get(cat.id, {})
            income_sum = p.get("INCOME", 0) + f.get("INCOME", 0)
            expense_sum = p.get("EXPENSE", 0) + f.get("EXPENSE", 0)
            direction = "INCOME" if income_sum >= expense_sum and income_sum > 0 else "EXPENSE"

        planned = int(planned_by_l1.get(cat.id, {}).get(direction, 0))
        fact = int(fact_by_l1.get(cat.id, {}).get(direction, 0))
        budget = int(period_budget_by_l1.get(cat.id, 0))

        month_rem: int | None = None
        if show_month_remainder and cat.id in month_budget_by_l1:
            m_fact = int(month_fact_by_l1.get(cat.id, {}).get(direction, 0))
            month_rem = int(month_budget_by_l1[cat.id]) - m_fact
            tot_month_rem += month_rem
            has_month_rem = True

        year_rem: int | None = None
        if show_year_remainder and cat.id in year_budget_by_l1:
            y_fact = int(year_fact_by_l1.get(cat.id, {}).get(direction, 0))
            year_rem = int(year_budget_by_l1[cat.id]) - y_fact
            tot_year_rem += year_rem
            has_year_rem = True

        # Показываем категорию, если есть хоть что-то, или это «живая» категория пользователя
        if planned == 0 and fact == 0 and budget == 0 and month_rem is None and year_rem is None:
            # всё равно показываем все L1 — пользователь просил все категории
            pass

        rows.append(
            PlanFactTableRow(
                category_id=cat.id,
                category_name=cat.name,
                direction=direction,
                planned_rub=planned,
                budget_rub=budget,
                month_budget_remaining_rub=month_rem,
                year_budget_remaining_rub=year_rem,
                fact_rub=fact,
                children=build_child_rows(cat.id, direction),
            )
        )
        tot_planned += planned
        tot_budget += budget
        tot_fact += fact

    return PlanFactTableOut(
        period_type=period_type,
        period_key=period_key,
        start_date=start,
        end_date=fact_end,
        base_currency=base_currency,
        snapshot_id=snap.id if snap else None,
        snapshot_as_of=snap.as_of if snap else None,
        snapshot_label=snap.label if snap else None,
        show_month_remainder=show_month_remainder,
        show_year_remainder=show_year_remainder,
        rows=rows,
        totals=PlanFactTableRow(
            category_id=0,
            category_name="Итого",
            direction="EXPENSE",
            planned_rub=tot_planned,
            budget_rub=tot_budget,
            month_budget_remaining_rub=tot_month_rem if has_month_rem else None,
            year_budget_remaining_rub=tot_year_rem if has_year_rem else None,
            fact_rub=tot_fact,
        ),
    )


# ---------------------------------------------------------------------------
# Snapshot ↔ snapshot diff
# ---------------------------------------------------------------------------

_DIFF_FIELDS: dict[str, tuple[str, ...]] = {
    "plans": ("name", "direction", "comment"),
    "planned_transactions": (
        "plan_id",
        "date",
        "amount_minor",
        "currency",
        "category_id",
        "direction",
        "status",
        "comment",
        "parent_id",
        "is_split_parent",
    ),
    "budgets": (
        "name",
        "period",
        "category_id",
        "amount_rub",
        "currency_code",
        "custom_start_date",
        "custom_end_date",
    ),
}


def _normalize_diff_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return stripped if stripped else None
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value
    return value


def _entity_map(rows: Iterable[dict[str, Any]]) -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {}
    for row in rows:
        raw_id = row.get("id")
        if raw_id is None:
            continue
        out[int(raw_id)] = row
    return out


def _diff_section_rows(
    section: str,
    from_rows: list[dict[str, Any]],
    to_rows: list[dict[str, Any]],
) -> PlanSnapshotDiffSection:
    fields = _DIFF_FIELDS[section]
    from_map = _entity_map(from_rows)
    to_map = _entity_map(to_rows)
    items: list[PlanSnapshotDiffItem] = []

    for entity_id in sorted(set(from_map) | set(to_map)):
        left = from_map.get(entity_id)
        right = to_map.get(entity_id)
        if left is None and right is not None:
            items.append(
                PlanSnapshotDiffItem(kind="added", id=entity_id, to_entity=right)
            )
            continue
        if left is not None and right is None:
            items.append(
                PlanSnapshotDiffItem(kind="removed", id=entity_id, from_entity=left)
            )
            continue
        assert left is not None and right is not None
        changes: list[PlanSnapshotDiffFieldChange] = []
        for field in fields:
            a = _normalize_diff_value(left.get(field))
            b = _normalize_diff_value(right.get(field))
            if a != b:
                changes.append(
                    PlanSnapshotDiffFieldChange(
                        field=field, from_value=a, to_value=b
                    )
                )
        if changes:
            items.append(
                PlanSnapshotDiffItem(
                    kind="changed",
                    id=entity_id,
                    from_entity=left,
                    to_entity=right,
                    changes=changes,
                )
            )

    return PlanSnapshotDiffSection(
        added_count=sum(1 for i in items if i.kind == "added"),
        removed_count=sum(1 for i in items if i.kind == "removed"),
        changed_count=sum(1 for i in items if i.kind == "changed"),
        items=items,
    )


def _currency_delta(
    from_amounts: dict[str, int], to_amounts: dict[str, int]
) -> dict[str, int]:
    keys = sorted(set(from_amounts) | set(to_amounts))
    out: dict[str, int] = {}
    for key in keys:
        delta = int(to_amounts.get(key, 0)) - int(from_amounts.get(key, 0))
        if delta:
            out[key] = delta
    return out


def _plans_by_id_from_payloads(
    *payloads: dict[str, Any],
) -> dict[str, PlanSnapshotDiffPlanRef]:
    """Имена планов из payload срезов — нужны, когда в дельте есть только plan_id."""
    out: dict[str, PlanSnapshotDiffPlanRef] = {}
    for payload in payloads:
        for row in list((payload.get("sections") or {}).get("plans") or []):
            raw_id = row.get("id")
            if raw_id is None:
                continue
            key = str(int(raw_id))
            name = str(row.get("name") or "").strip() or f"План #{key}"
            direction = str(row.get("direction") or "EXPENSE")
            # Более новый срез (последний payload) перекрывает имя при расхождении.
            out[key] = PlanSnapshotDiffPlanRef(name=name, direction=direction)
    return out


def _build_snapshot_diff(
    from_snap: PlanSnapshot,
    to_snap: PlanSnapshot,
    db: Session | None = None,
    user: User | None = None,
) -> PlanSnapshotDiffOut:
    import copy

    from_payload = copy.deepcopy(from_snap.payload or {})
    to_payload = copy.deepcopy(to_snap.payload or {})
    from_sections = from_payload.get("sections") or {}
    to_sections = to_payload.get("sections") or {}
    from_summary = _summary_from_payload(db, user, from_payload, from_snap.as_of)
    to_summary = _summary_from_payload(db, user, to_payload, to_snap.as_of)

    sections_out: dict[str, PlanSnapshotDiffSection] = {}
    total_changes = 0
    for section in SECTION_NAMES:
        diff = _diff_section_rows(
            section,
            list(from_sections.get(section) or []),
            list(to_sections.get(section) or []),
        )
        if diff.items and db is not None and user is not None:
            base_currency = _base_currency(user)
            series = _fx_series(db)
            zone = ZoneInfo(effective_timezone(user))

            def _snap_day(snap: PlanSnapshot) -> date:
                as_of = snap.as_of
                if as_of is None:
                    return datetime.now(zone).date()
                return (
                    as_of.astimezone(zone).date()
                    if as_of.tzinfo is not None
                    else as_of.date()
                )

            def _enrich_entity(entity: dict[str, Any] | None, snap: PlanSnapshot, sec: str) -> None:
                if not isinstance(entity, dict):
                    return
                if sec == "budgets":
                    cur = str(entity.get("currency_code") or "RUB").upper()
                    entity["currency_code"] = cur
                    entity["amount_base"] = _budget_target_base(
                        db,
                        user,
                        int(entity.get("amount_rub") or 0),
                        cur,
                        _snap_day(snap),
                    )
                elif sec == "planned_transactions":
                    date_raw = str(entity.get("date") or "")
                    try:
                        day = date.fromisoformat(date_raw[:10])
                    except ValueError:
                        day = _snap_day(snap)
                    entity["amount_base_minor"] = _amount_to_base(
                        int(entity.get("amount_minor") or 0),
                        str(entity.get("currency") or "RUB"),
                        day,
                        series,
                        db,
                        base_currency,
                    )

            for item in diff.items:
                _enrich_entity(item.from_entity, from_snap, section)
                _enrich_entity(item.to_entity, to_snap, section)
                if section == "budgets" and item.changes:
                    for change in item.changes:
                        if change.field != "amount_rub":
                            continue
                        if item.from_entity is not None and item.from_entity.get("amount_base") is not None:
                            change.from_value = item.from_entity["amount_base"]
                        if item.to_entity is not None and item.to_entity.get("amount_base") is not None:
                            change.to_value = item.to_entity["amount_base"]
        if diff.items:
            sections_out[section] = diff
            total_changes += len(diff.items)

    summary = PlanSnapshotDiffSummary(
        plans_count_delta=to_summary.plans_count - from_summary.plans_count,
        planned_count_delta=to_summary.planned_count - from_summary.planned_count,
        planned_amount_delta_by_currency=_currency_delta(
            from_summary.planned_amount_by_currency,
            to_summary.planned_amount_by_currency,
        ),
        budgets_count_delta=to_summary.budgets_count - from_summary.budgets_count,
        budgets_target_rub_delta=(
            to_summary.budgets_target_rub - from_summary.budgets_target_rub
        ),
        total_changes=total_changes,
    )

    return PlanSnapshotDiffOut(
        from_snapshot=_to_list_item(from_snap, db, user),
        to_snapshot=_to_list_item(to_snap, db, user),
        identical=total_changes == 0,
        summary=summary,
        sections=sections_out,
        plans_by_id=_plans_by_id_from_payloads(from_payload, to_payload),
    )


@router.get("/diff", response_model=PlanSnapshotDiffOut)
def diff_plan_snapshots(
    from_id: int = Query(..., description="Базовый срез (от)"),
    to_id: int = Query(..., description="Сравниваемый срез (к)"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Дельта между двумя срезами: только добавленные / удалённые / изменённые сущности."""
    if from_id == to_id:
        raise HTTPException(
            status_code=400, detail="Выберите два разных среза для сравнения"
        )

    rows = (
        db.query(PlanSnapshot)
        .filter(
            PlanSnapshot.user_id == user.id,
            PlanSnapshot.deleted_at.is_(None),
            PlanSnapshot.id.in_([from_id, to_id]),
        )
        .all()
    )
    by_id = {snap.id: snap for snap in rows}
    from_snap = by_id.get(from_id)
    to_snap = by_id.get(to_id)
    if from_snap is None or to_snap is None:
        raise HTTPException(status_code=404, detail="Snapshot not found")

    return _build_snapshot_diff(from_snap, to_snap, db, user)


@router.get("/plan-fact-table", response_model=PlanFactTableOut)
def plan_fact_table(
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
    snapshot_id: int | None = Query(
        default=None,
        description="Срез плана: если задан — план/бюджеты из снапшота, факт живой",
    ),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Таблица факт-план по категориям за целый исторический период."""
    if date_from is not None or date_to is not None:
        if date_from is None or date_to is None:
            raise HTTPException(
                status_code=400, detail="Укажите обе даты периода"
            )
        resolved_type, resolved_key, start, end = _resolve_plan_fact_range(
            date_from, date_to
        )
        return _build_plan_fact_table(
            db,
            user,
            resolved_type,
            resolved_key,
            snapshot_id=snapshot_id,
            range_start=start,
            range_end=end,
        )
    if period_type is None or period_key is None:
        raise HTTPException(
            status_code=400, detail="Укажите period_type и period_key или date_from и date_to"
        )
    return _build_plan_fact_table(
        db, user, period_type, period_key, snapshot_id=snapshot_id
    )


@router.get("/live-compare", response_model=PlanFactLiveCompareOut)
def live_plan_fact_compare(
    granularity: PlanSnapshotPeriodType = Query(
        ...,
        description="Нарезка таймлайна и фильтр бюджетов: WEEKLY / MONTHLY / YEARLY",
    ),
    date_from: date = Query(..., description="Начало периода наблюдения"),
    date_to: date = Query(..., description="Конец периода наблюдения"),
    snapshot_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Сравнение плана с фактом: нарезка отдельно, период (диапазон дат) отдельно."""
    start, end = date_from, date_to
    if start > end:
        start, end = end, start

    snap: PlanSnapshot | None = None
    payload: dict[str, Any] | None = None
    if snapshot_id is not None:
        snap = _get_active_snapshot(db, user.id, snapshot_id)
        if not snap:
            raise HTTPException(status_code=404, detail="Snapshot not found")
        payload = snap.payload or {}

    return PlanFactLiveCompareOut(
        granularity=granularity,
        start_date=start,
        end_date=end,
        base_currency=_base_currency(user),
        snapshot_id=snap.id if snap else None,
        snapshot_as_of=snap.as_of if snap else None,
        snapshot_label=snap.label if snap else None,
        payments=_live_payments_section(
            db, user, granularity, start, end, snapshot_payload=payload
        ),
        budgets=_live_budgets_section(
            db, user, granularity, start, end, snapshot_payload=payload
        ),
    )


@router.post("/import", response_model=PlanSnapshotImportOut)
def import_plan_snapshots(
    data: PlanSnapshotImportIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Восстановление срезов плана из резервной копии пользователя."""
    imported = 0
    skipped = 0
    for item in data.snapshots:
        payload = item.payload or {}
        content_hash = hash_payload(payload)
        as_of = item.as_of
        if as_of.tzinfo is None:
            as_of = as_of.replace(tzinfo=timezone.utc)
        clean_label = (item.label.strip() if item.label else None) or None
        clean_comment = (item.comment.strip() if item.comment else None) or None
        if item.reason == "period_start":
            existing = (
                db.query(PlanSnapshot)
                .filter(
                    PlanSnapshot.user_id == user.id,
                    PlanSnapshot.reason == "period_start",
                    PlanSnapshot.period_type == item.period_type,
                    PlanSnapshot.period_key == item.period_key,
                    PlanSnapshot.deleted_at.is_(None),
                )
                .first()
            )
            if existing is not None:
                existing.as_of = as_of
                existing.payload = payload
                existing.content_hash = content_hash
                existing.label = clean_label
                existing.comment = clean_comment
                db.add(existing)
                imported += 1
                continue
        snap = PlanSnapshot(
            user_id=user.id,
            as_of=as_of,
            reason=item.reason,
            period_type=item.period_type,
            period_key=item.period_key,
            content_hash=content_hash,
            payload=payload,
            label=clean_label,
            comment=clean_comment,
        )
        db.add(snap)
        imported += 1
    db.commit()
    return PlanSnapshotImportOut(imported=imported, skipped=skipped)


@router.get("", response_model=list[PlanSnapshotListItemOut])
def list_plan_snapshots(
    reason: str | None = Query(default=None),
    period_type: PlanSnapshotPeriodType | None = Query(default=None),
    period_key: str | None = Query(default=None),
    ensure_baselines: bool = Query(default=True),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if ensure_baselines:
        ensure_baselines_for_user(db, user)

    stmt = select(PlanSnapshot).where(
        PlanSnapshot.user_id == user.id,
        PlanSnapshot.deleted_at.is_(None),
    )
    if reason:
        stmt = stmt.where(PlanSnapshot.reason == reason)
    if period_type:
        stmt = stmt.where(PlanSnapshot.period_type == period_type)
    if period_key:
        stmt = stmt.where(PlanSnapshot.period_key == period_key)
    stmt = (
        stmt.order_by(PlanSnapshot.as_of.desc(), PlanSnapshot.id.desc())
        .offset(offset)
        .limit(limit)
    )
    rows = list(db.execute(stmt).scalars())
    return [_to_list_item(r, db, user) for r in rows]


@router.get("/{snapshot_id}", response_model=PlanSnapshotOut)
def get_plan_snapshot(
    snapshot_id: int,
    sections: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    snap = _get_active_snapshot(db, user.id, snapshot_id)
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    wanted = _parse_sections_param(sections)
    item = _to_list_item(snap, db, user)
    return PlanSnapshotOut(
        **item.model_dump(),
        payload=_enrich_payload_with_base(
            db,
            user,
            _filter_payload_sections(snap.payload or {}, wanted),
            snap.as_of,
        ),
    )


@router.post("", response_model=PlanSnapshotOut, status_code=201)
def create_manual_plan_snapshot(
    data: PlanSnapshotCreate = PlanSnapshotCreate(),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    snap = capture_manual_snapshot(
        db, user, label=data.label, comment=data.comment, commit=True
    )
    item = _to_list_item(snap, db, user)
    return PlanSnapshotOut(
        **item.model_dump(),
        payload=_enrich_payload_with_base(db, user, snap.payload or {}, snap.as_of),
    )


@router.patch("/{snapshot_id}", response_model=PlanSnapshotOut)
def update_plan_snapshot(
    snapshot_id: int,
    data: PlanSnapshotUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    snap = _get_active_snapshot(db, user.id, snapshot_id)
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    fields = data.model_fields_set
    if "label" in fields:
        snap.label = (data.label.strip() if data.label else None) or None
    if "comment" in fields:
        snap.comment = (data.comment.strip() if data.comment else None) or None
    db.commit()
    db.refresh(snap)
    item = _to_list_item(snap, db, user)
    return PlanSnapshotOut(
        **item.model_dump(),
        payload=_enrich_payload_with_base(db, user, snap.payload or {}, snap.as_of),
    )


@router.delete("/{snapshot_id}")
def delete_plan_snapshot(
    snapshot_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Soft-delete среза плана. Идемпотентно, если уже удалён."""
    snap = (
        db.query(PlanSnapshot)
        .filter(PlanSnapshot.id == snapshot_id, PlanSnapshot.user_id == user.id)
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    if snap.deleted_at is not None:
        return {"ok": True}

    snap.deleted_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.get("/{snapshot_id}/compare", response_model=PlanSnapshotCompareOut)
def compare_plan_snapshot(
    snapshot_id: int,
    period_type: PlanSnapshotPeriodType = Query(...),
    period_key: str = Query(...),
    sections: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    snap = _get_active_snapshot(db, user.id, snapshot_id)
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")

    start, end = period_bounds(period_type, period_key)
    wanted = _parse_sections_param(sections) or list(SECTION_NAMES)
    payload = snap.payload or {}
    actuals = _actuals_in_period(db, user, start, end)

    out_sections: dict[str, Any] = {}
    if "plans" in wanted or "planned_transactions" in wanted:
        out_sections["plans"] = _compare_plans_section(
            db, user, payload, actuals, start, end
        ).model_dump()
    if "budgets" in wanted:
        out_sections["budgets"] = _compare_budgets_section(
            db, user, payload, start, end, period_type=period_type
        ).model_dump()

    return PlanSnapshotCompareOut(
        base_currency=_base_currency(user),
        snapshot=_to_list_item(snap, db, user),
        period_type=period_type,
        period_key=period_key,
        start_date=start,
        end_date=end,
        sections=out_sections,
    )
