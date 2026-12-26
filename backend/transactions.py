from dataclasses import dataclass
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, aliased, selectinload

from db import get_db
from auth import get_current_user
from category_service import resolve_category_or_400, resolve_category_or_none
from models import Transaction, Item, User, Counterparty, Category, Plan
from capital_flow import prepare_capital_transaction, tracks_money_balance
from market_utils import is_crypto_item, is_moex_item
from schemas import (
    TransactionCreate,
    TransactionDebtsCreate,
    TransactionTheyPaidForMeCreate,
    TransactionOut,
    TransactionStatusUpdate,
    TransactionPageOut,
    TransactionCountsByDirectionOut,
    TransactionFilterFacetsOut,
    IdCountOut,
    TransactionSplitCreate,
    TransactionSplitOut,
    TransactionDirection,
    TransactionStatus,
    TransactionType,
    RealizePlannedOut,
    PlannedDueItemOut,
    PlannedDueSummaryOut,
)
from sqlalchemy import String, select, and_, or_, func, cast, exists
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from timezones import (
    as_wall_clock,
    effective_timezone,
    is_occurred,
    resolve_timezone_name,
    today_in_timezone,
    transaction_instant,
)

from counterparty_settlements import (
    ensure_counterparty_settlements_item,
    create_counterparty_settlements_item,
    update_settlements_item_closed_status,
    COUNTERPARTY_SETTLEMENTS_TYPE,
)

router = APIRouter(prefix="/transactions", tags=["transactions"])

# Плановая закрыта: либо фактом (REALIZED), либо сознательно без платежа (SKIPPED).
_PLANNED_CLOSED_STATUSES = ("REALIZED", "SKIPPED")


def ensure_plan_direction_compatible(plan: Plan, direction: str) -> None:
    """Доход — к плану дохода, расход — к плану расхода; перевод можно к любому плану."""
    if direction == "TRANSFER":
        return
    if direction not in ("INCOME", "EXPENSE"):
        raise HTTPException(
            status_code=400,
            detail="Only INCOME/EXPENSE/TRANSFER transactions can be linked to a plan",
        )
    plan_direction = plan.direction or "EXPENSE"
    if plan_direction != direction:
        raise HTTPException(
            status_code=400,
            detail="Transaction direction must match plan direction",
        )


@dataclass(frozen=True)
class ResolvedSide:
    selected_item: Item
    effective_item: Item
    card_item: Item | None
    start_date: date


def _cover_transaction_date(db: Session, user: User, tx_date: date, *items: Item | None) -> None:
    from accounting_start import ensure_accounting_covers_date

    ensure_accounting_covers_date(db, user, tx_date, [item for item in items if item is not None])


def _resolve_min_date(user: User, item: Item, account: Item | None = None) -> date:
    if not user.accounting_start_date:
        raise HTTPException(status_code=400, detail="Accounting start date is not set.")
    min_date = user.accounting_start_date
    if item.open_date and item.open_date > min_date:
        min_date = item.open_date
    if account and account.open_date and account.open_date > min_date:
        min_date = account.open_date
    return min_date


def _load_item(
    db: Session, user: User, item_id: int, lock: bool, role_label: str
) -> Item:
    query = db.query(Item).filter(Item.id == item_id, Item.user_id == user.id)
    if lock:
        query = query.with_for_update()
    item = query.first()
    if not item:
        raise HTTPException(status_code=400, detail=f"Invalid {role_label}_item_id")
    return item


def _resolve_effective_side(
    db: Session, user: User, item_id: int, lock: bool, role_label: str
) -> ResolvedSide:
    item = _load_item(db, user, item_id, lock, role_label)
    if item.type_code != "bank_card" or not item.card_account_id:
        return ResolvedSide(
            selected_item=item,
            effective_item=item,
            card_item=None,
            start_date=_resolve_min_date(user, item),
        )

    account = _load_item(db, user, item.card_account_id, lock, role_label)
    if account.type_code != "bank_account" or account.kind != "ASSET":
        raise HTTPException(status_code=400, detail="Invalid card_account_id")
    if account.currency_code != item.currency_code:
        raise HTTPException(
            status_code=400, detail="Card and account currencies must match"
        )
    if account.counterparty_id != item.counterparty_id:
        raise HTTPException(status_code=400, detail="Card and account counterparties must match")

    start_date = _resolve_min_date(user, item, account)
    return ResolvedSide(
        selected_item=item,
        effective_item=account,
        card_item=item,
        start_date=start_date,
    )

def _expand_category_ids_with_descendants(
    db: Session, user_id: int, category_ids: list[int]
) -> list[int]:
    """Return category_ids plus all descendant category IDs (recursive)."""
    if not category_ids:
        return []
    result = set(category_ids)
    current = set(category_ids)
    while current:
        children = (
            db.query(Category.id)
            .filter(
                Category.parent_id.in_(current),
                or_(
                    Category.owner_user_id.is_(None),
                    Category.owner_user_id == user_id,
                ),
            )
            .all()
        )
        next_ids = {r[0] for r in children}
        added = next_ids - result
        if not added:
            break
        result |= added
        current = added
    return list(result)


def _apply_search_query(stmt, *, user_id: int, search_query: str | None):
    """Full-text-ish filter across comment, counterparties, items, categories, amounts."""
    if not search_query:
        return stmt
    trimmed = search_query.strip()
    if not trimmed:
        return stmt

    pattern = f"%{trimmed}%"
    clauses = [Transaction.comment.ilike(pattern)]

    clauses.append(
        select(Counterparty.id)
        .where(
            Counterparty.id == Transaction.counterparty_id,
            or_(
                Counterparty.owner_user_id.is_(None),
                Counterparty.owner_user_id == user_id,
            ),
            or_(
                Counterparty.name.ilike(pattern),
                Counterparty.first_name.ilike(pattern),
                Counterparty.last_name.ilike(pattern),
            ),
        )
        .exists()
    )

    for item_col in (
        Transaction.primary_item_id,
        Transaction.counterparty_item_id,
        Transaction.primary_card_item_id,
        Transaction.counterparty_card_item_id,
        Transaction.related_item_id,
    ):
        clauses.append(
            select(Item.id)
            .where(
                Item.id == item_col,
                Item.user_id == user_id,
                Item.name.ilike(pattern),
            )
            .exists()
        )

    clauses.append(
        select(Category.id)
        .where(
            Category.id == Transaction.category_id,
            or_(Category.owner_user_id.is_(None), Category.owner_user_id == user_id),
            Category.name.ilike(pattern),
        )
        .exists()
    )

    digit_only = "".join(ch for ch in trimmed if ch.isdigit())
    if digit_only:
        amount_pattern = f"%{digit_only}%"
        clauses.append(
            cast(func.abs(Transaction.amount_primary_minor), String).ilike(amount_pattern)
        )
        clauses.append(
            and_(
                Transaction.amount_counterparty.isnot(None),
                cast(func.abs(Transaction.amount_counterparty), String).ilike(
                    amount_pattern
                ),
            )
        )

    return stmt.where(or_(*clauses))


def acquisition_filter(item: Item):
    purchase = and_(
        Transaction.related_item_id == item.id,
        Transaction.asset_link_type == "ASSET_PURCHASE",
        Transaction.direction == "EXPENSE",
    )
    if not (is_moex_item(item) or is_crypto_item(item)):
        return purchase
    return or_(
        purchase,
        and_(Transaction.direction == "TRANSFER", Transaction.counterparty_item_id == item.id),
    )


def _apply_transaction_list_filters(
    stmt,
    *,
    db: Session,
    user: User,
    deleted_only: bool = False,
    include_deleted: bool = False,
    date_from: date | None = None,
    date_to: date | None = None,
    status: list[TransactionStatus] | None = None,
    direction: list[TransactionDirection] | None = None,
    transaction_type: list[TransactionType] | None = None,
    ids: list[int] | None = None,
    item_ids: list[int] | None = None,
    card_item_ids: list[int] | None = None,
    currency_item_ids: list[int] | None = None,
    category_ids: list[int] | None = None,
    counterparty_ids: list[int] | None = None,
    counterparty_missing: bool = False,
    plan_ids: list[int] | None = None,
    plan_missing: bool = False,
    comment_query: str | None = None,
    search_query: str | None = None,
    related_item_ids: list[int] | None = None,
    transfer_destination_item_ids: list[int] | None = None,
    asset_flow_item_id: int | None = None,
    asset_flow: str | None = None,
    parent_transaction_ids: list[int] | None = None,
    realizes_planned_ids: list[int] | None = None,
    realize_link_missing: bool = False,
    realize_link_present: bool = False,
    due_state: str | None = None,
    due_as_of: date | None = None,
    min_amount: int | None = None,
    max_amount: int | None = None,
    source: list[str] | None = None,
    omit: frozenset[str] = frozenset(),
):
    """Общие фильтры списка транзакций. omit — разделы, чей собственный фильтр не применяется."""
    if deleted_only:
        stmt = stmt.where(Transaction.deleted_at.isnot(None))
    elif not include_deleted:
        stmt = stmt.where(Transaction.deleted_at.is_(None))

    if ids:
        stmt = stmt.where(Transaction.id.in_(ids))
    if parent_transaction_ids:
        stmt = stmt.where(Transaction.parent_transaction_id.in_(parent_transaction_ids))
    if realizes_planned_ids:
        stmt = stmt.where(Transaction.realizes_planned_id.in_(realizes_planned_ids))
    if realize_link_missing or realize_link_present:
        # ACTUAL: по realizes_planned_id; PLANNED: по наличию реализующей ACTUAL.
        Realizing = aliased(Transaction)
        has_realizing_actual = exists().where(
            Realizing.user_id == user.id,
            Realizing.deleted_at.is_(None),
            Realizing.realizes_planned_id == Transaction.id,
        )
        if realize_link_missing and not realize_link_present:
            stmt = stmt.where(
                or_(
                    and_(
                        Transaction.transaction_type == "ACTUAL",
                        Transaction.realizes_planned_id.is_(None),
                    ),
                    and_(
                        Transaction.transaction_type == "PLANNED",
                        ~has_realizing_actual,
                    ),
                )
            )
        elif realize_link_present and not realize_link_missing:
            stmt = stmt.where(
                or_(
                    and_(
                        Transaction.transaction_type == "ACTUAL",
                        Transaction.realizes_planned_id.isnot(None),
                    ),
                    and_(
                        Transaction.transaction_type == "PLANNED",
                        has_realizing_actual,
                    ),
                )
            )
    if due_state in ("overdue", "not_overdue"):
        as_of = due_as_of or today_in_timezone(effective_timezone(user)).date()
        boundary = datetime.combine(as_of, time.min)
        DueRealizing = aliased(Transaction)
        due_has_realizing_actual = exists().where(
            DueRealizing.user_id == user.id,
            DueRealizing.deleted_at.is_(None),
            DueRealizing.realizes_planned_id == Transaction.id,
        )
        open_planned = and_(
            Transaction.transaction_type == "PLANNED",
            Transaction.status.notin_(_PLANNED_CLOSED_STATUSES),
            Transaction.is_split_parent.is_(False),
            ~due_has_realizing_actual,
        )
        if due_state == "overdue":
            stmt = stmt.where(open_planned, Transaction.transaction_date < boundary)
        else:
            stmt = stmt.where(open_planned, Transaction.transaction_date >= boundary)
    if date_from:
        stmt = stmt.where(
            Transaction.transaction_date >= datetime.combine(date_from, time.min)
        )
    if date_to:
        stmt = stmt.where(
            Transaction.transaction_date <= datetime.combine(date_to, time.max)
        )
    if status:
        stmt = stmt.where(Transaction.status.in_(status))
    if direction:
        stmt = stmt.where(Transaction.direction.in_(direction))
    if transaction_type:
        stmt = stmt.where(Transaction.transaction_type.in_(transaction_type))
    if category_ids and "category" not in omit:
        expanded = _expand_category_ids_with_descendants(db, user.id, category_ids)
        if expanded:
            stmt = stmt.where(Transaction.category_id.in_(expanded))
    if "counterparty" not in omit:
        if counterparty_missing:
            stmt = stmt.where(Transaction.counterparty_id.is_(None))
        elif counterparty_ids:
            stmt = stmt.where(Transaction.counterparty_id.in_(counterparty_ids))
    if "plan" not in omit:
        if plan_ids:
            stmt = stmt.where(Transaction.plan_id.in_(plan_ids))
        if plan_missing:
            stmt = stmt.where(Transaction.plan_id.is_(None))
    if "items" not in omit:
        item_filters = []
        if item_ids:
            item_filters.append(
                or_(
                    Transaction.primary_item_id.in_(item_ids),
                    Transaction.counterparty_item_id.in_(item_ids),
                )
            )
        if card_item_ids:
            item_filters.append(
                or_(
                    Transaction.primary_card_item_id.in_(card_item_ids),
                    Transaction.counterparty_card_item_id.in_(card_item_ids),
                )
            )
        if item_filters:
            stmt = stmt.where(or_(*item_filters))
    if currency_item_ids:
        stmt = stmt.where(
            or_(
                Transaction.primary_item_id.in_(currency_item_ids),
                Transaction.counterparty_item_id.in_(currency_item_ids),
            )
        )
    if comment_query:
        trimmed = comment_query.strip()
        if trimmed:
            stmt = stmt.where(Transaction.comment.ilike(f"%{trimmed}%"))
    stmt = _apply_search_query(stmt, user_id=user.id, search_query=search_query)
    if related_item_ids and "related" not in omit:
        stmt = stmt.where(Transaction.related_item_id.in_(related_item_ids))
    if transfer_destination_item_ids and "transfer" not in omit:
        stmt = stmt.where(
            Transaction.direction == "TRANSFER",
            Transaction.counterparty_item_id.in_(transfer_destination_item_ids),
        )
    if asset_flow_item_id and asset_flow:
        if asset_flow == "income_expense":
            stmt = stmt.where(
                Transaction.related_item_id == asset_flow_item_id,
                Transaction.asset_link_type.in_(("ASSET_INCOME", "ASSET_EXPENSE")),
            )
        elif asset_flow == "income":
            stmt = stmt.where(
                Transaction.related_item_id == asset_flow_item_id,
                Transaction.asset_link_type == "ASSET_INCOME",
            )
        elif asset_flow == "expense":
            stmt = stmt.where(
                Transaction.related_item_id == asset_flow_item_id,
                Transaction.asset_link_type == "ASSET_EXPENSE",
            )
        elif asset_flow == "investment":
            asset = _load_item(db, user, asset_flow_item_id, False, "asset_flow")
            investment = and_(
                Transaction.related_item_id == asset.id,
                Transaction.asset_link_type == "ASSET_INVESTMENT",
            )
            if is_moex_item(asset) or is_crypto_item(asset):
                investment = or_(investment, acquisition_filter(asset))
            stmt = stmt.where(
                investment,
                Transaction.transaction_type == "ACTUAL",
                Transaction.is_split_parent.is_(False),
            )
    if min_amount is not None or max_amount is not None:
        abs_amount = func.abs(Transaction.amount_primary_minor)
        if min_amount is not None:
            stmt = stmt.where(abs_amount >= min_amount)
        if max_amount is not None:
            stmt = stmt.where(abs_amount <= max_amount)
    if source and "source" not in omit:
        wanted = {value.lower() for value in source}
        clauses = []
        if "mine" in wanted:
            clauses.append(
                or_(Transaction.source.is_(None), Transaction.source == "MANUAL")
            )
        if "finatik" in wanted:
            clauses.append(Transaction.source == "AI_MCP_IMPORT")
        if clauses:
            stmt = stmt.where(or_(*clauses))
    return stmt


def _grouped_id_counts(db: Session, stmt, column) -> dict[int, int]:
    grouped = (
        stmt.with_only_columns(column, func.count(Transaction.id))
        .where(column.isnot(None))
        .group_by(column)
    )
    counts: dict[int, int] = {}
    for raw_id, cnt in db.execute(grouped).all():
        if raw_id is None:
            continue
        counts[int(raw_id)] = counts.get(int(raw_id), 0) + int(cnt)
    return counts


def _id_counts_out(counts: dict[int, int]) -> list[IdCountOut]:
    return [
        IdCountOut(id=item_id, count=count)
        for item_id, count in counts.items()
        if count > 0
    ]


def _parse_cursor(value: str) -> tuple[datetime, datetime | None, int]:
    """Returns (transaction_date, created_at or None, id). Old format 'date|id' supported for backward compatibility."""
    parts = value.split("|")
    if len(parts) == 2:
        try:
            cursor_dt = datetime.fromisoformat(parts[0])
            cursor_id = int(parts[1])
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid cursor value") from exc
        if cursor_dt.tzinfo is not None:
            cursor_dt = cursor_dt.replace(tzinfo=None)
        return cursor_dt, None, cursor_id
    if len(parts) != 3:
        raise HTTPException(status_code=400, detail="Invalid cursor format")
    try:
        cursor_dt = datetime.fromisoformat(parts[0])
        cursor_created_at = datetime.fromisoformat(parts[1])
        cursor_id = int(parts[2])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid cursor value") from exc
    if cursor_dt.tzinfo is not None:
        cursor_dt = cursor_dt.replace(tzinfo=None)
    if cursor_created_at.tzinfo is not None:
        cursor_created_at = cursor_created_at.replace(tzinfo=None)
    return cursor_dt, cursor_created_at, cursor_id

def transfer_delta(kind: str, is_primary: bool, amount: int) -> int:
    if kind == "LIABILITY":
        return amount if is_primary else -amount
    return -amount if is_primary else amount


def get_min_balance(item: Item) -> int:
    if item.type_code == "bank_card" and item.card_kind == "CREDIT":
        return -(item.credit_limit or 0)
    if item.type_code == "counterparty_settlements":
        return -(2**62)
    # Обязательства (кредиты, займы): допускаем отрицательное сальдо (переплата) при импорте и вводе
    if item.kind == "LIABILITY":
        return -(2**62)
    # Активы: допускаем отрицательное сальдо (по требованию продукта)
    if item.kind == "ASSET":
        return -(2**62)
    return 0


def _lock_user_item(db: Session, user: User, item_id: int | None) -> Item | None:
    if item_id is None:
        return None
    return (
        db.query(Item)
        .filter(Item.id == item_id, Item.user_id == user.id)
        .with_for_update()
        .first()
    )


def _apply_stored_actual_balance(db: Session, user: User, tx: Transaction) -> None:
    """Учесть уже сохранённую фактическую транзакцию в остатках."""
    primary = _lock_user_item(db, user, tx.primary_item_id)
    if not primary:
        raise HTTPException(status_code=400, detail="Primary item not found")
    counter = None
    if tx.direction == "TRANSFER":
        counter = _lock_user_item(db, user, tx.counterparty_item_id)
        if not counter:
            raise HTTPException(status_code=400, detail="Counterparty item not found")
    related = _lock_user_item(db, user, tx.related_item_id)

    primary_is_moex = is_moex_item(primary)
    primary_is_crypto = is_crypto_item(primary)
    counter_is_moex = is_moex_item(counter) if counter else False
    related_is_moex = is_moex_item(related) if related else False
    related_is_crypto = is_crypto_item(related) if related else False
    amt = tx.amount_rub
    amt_counterparty = tx.amount_counterparty if tx.amount_counterparty is not None else amt
    tx_date = tx.transaction_date

    if tx.direction == "INCOME":
        if primary_is_moex:
            _apply_position_delta(primary, tx.primary_quantity_lots or 0, tx_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, float(tx.primary_quantity_units or 0), tx_date)
        else:
            primary.current_value_rub += amt
    elif tx.direction == "EXPENSE":
        if primary_is_moex:
            _apply_position_delta(primary, -(tx.primary_quantity_lots or 0), tx_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, -float(tx.primary_quantity_units or 0), tx_date)
        else:
            next_balance = primary.current_value_rub - amt
            if next_balance < get_min_balance(primary):
                raise HTTPException(
                    status_code=400,
                    detail=balance_violation_detail(primary, amt, tx_date),
                )
            primary.current_value_rub = next_balance
    elif tx.direction == "TRANSFER":
        if primary_is_moex:
            _apply_position_delta(primary, -(tx.primary_quantity_lots or 0), tx_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, -float(tx.primary_quantity_units or 0), tx_date)
        if tracks_money_balance(primary):
            primary_delta = transfer_delta(primary.kind, True, amt)
            primary_next = primary.current_value_rub + primary_delta
            if primary_next < get_min_balance(primary):
                raise HTTPException(
                    status_code=400,
                    detail=balance_violation_detail(primary, -primary_delta, tx_date),
                )
            primary.current_value_rub = primary_next
        if counter_is_moex and counter is not None:
            _apply_position_delta(counter, tx.counterparty_quantity_lots or 0, tx_date)
        elif (
            counter is not None
            and is_crypto_item(counter)
            and tx.counterparty_quantity_units is not None
        ):
            _apply_quantity_units_delta(counter, float(tx.counterparty_quantity_units or 0), tx_date)
        if counter is not None and tracks_money_balance(counter):
            counter_delta = transfer_delta(counter.kind, False, amt_counterparty)
            counter_next = counter.current_value_rub + counter_delta
            if counter_next < get_min_balance(counter):
                raise HTTPException(
                    status_code=400,
                    detail=balance_violation_detail(counter, -counter_delta, tx_date),
                )
            counter.current_value_rub = counter_next

    if related and related_is_moex and tx.primary_quantity_lots is not None:
        if tx.direction == "EXPENSE":
            _apply_position_delta(related, tx.primary_quantity_lots or 0, tx_date)
        elif tx.direction == "INCOME":
            _apply_position_delta(related, -(tx.primary_quantity_lots or 0), tx_date)
    if related and related_is_crypto and tx.primary_quantity_units is not None:
        if tx.direction == "EXPENSE":
            _apply_quantity_units_delta(related, float(tx.primary_quantity_units or 0), tx_date)
        elif tx.direction == "INCOME":
            _apply_quantity_units_delta(related, -float(tx.primary_quantity_units or 0), tx_date)

    if tx.direction == "TRANSFER" and counter is not None:
        update_settlements_item_closed_status(db, primary)
        update_settlements_item_closed_status(db, counter)


def apply_due_transaction_balances(db: Session, user: User) -> None:
    """Доначислить фактические транзакции, чей момент уже наступил.

    Если таких нет в ближайшие двое суток, запрос списка счетов не берёт блокировку.
    """
    now = datetime.now(timezone.utc)
    horizon = (datetime.now(ZoneInfo("Europe/Moscow")) + timedelta(days=2)).replace(tzinfo=None)
    pending_filter = (
        Transaction.user_id == user.id,
        Transaction.deleted_at.is_(None),
        Transaction.transaction_type == "ACTUAL",
        Transaction.balance_applied.is_(False),
        Transaction.is_split_parent.is_(False),
        Transaction.transaction_date <= horizon,
    )
    has_pending = db.query(Transaction.id).filter(*pending_filter).limit(1).first()
    if has_pending is None:
        return
    pending = (
        db.query(Transaction)
        .filter(*pending_filter)
        .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        .with_for_update()
        .all()
    )
    changed = False
    for tx in pending:
        if getattr(tx, "is_split_parent", False):
            continue
        if not is_occurred(tx.transaction_date, tx.timezone, now):
            continue
        nested = db.begin_nested()
        try:
            _apply_transaction_balance(db, user, tx)
            tx.balance_applied = True
            nested.commit()
            changed = True
        except HTTPException:
            nested.rollback()
    if changed:
        db.commit()


def format_amount_value(value: int) -> str:
    abs_value = abs(value)
    if abs_value % 100 == 0:
        rubles = abs_value // 100
        formatted = f"{rubles:,}"
        return formatted.replace(",", " ")
    rub = abs_value / 100
    formatted = f"{rub:,.2f}"
    return formatted.replace(",", " ").replace(".", ",")


def format_tx_datetime(value: datetime | date) -> str:
    if isinstance(value, datetime):
        dt = value
    else:
        dt = datetime.combine(value, datetime.min.time())
    return dt.strftime("%d.%m.%Y %H:%M")


def resolve_counterparty(
    db: Session,
    user: User,
    counterparty_id: int | None,
) -> Counterparty | None:
    if counterparty_id is None:
        return None
    counterparty = db.get(Counterparty, counterparty_id)
    if (
        not counterparty
        or counterparty.deleted_at is not None
        or (
            counterparty.owner_user_id is not None
            and counterparty.owner_user_id != user.id
        )
    ):
        raise HTTPException(status_code=400, detail="Invalid counterparty_id")
    return counterparty


def insufficient_funds_detail(amount: int, balance: int, item_name: str, tx_date) -> str:
    amount_label = format_amount_value(amount)
    balance_label = format_amount_value(balance)
    date_label = format_tx_datetime(tx_date)
    return (
        f"Недостаточно средств для добавления транзакции по счету \"{item_name}\". "
        f"Сумма: {amount_label}, остаток на дату {date_label}: {balance_label}. "
        "Добавление транзакции приведет к отрицательному остатку."
    )


def balance_violation_detail(item: Item, amount: int, tx_date) -> str:
    min_balance = get_min_balance(item)
    if min_balance < 0:
        limit_label = format_amount_value(abs(min_balance))
        return (
            "Сумма транзакции превышает кредитный лимит по "
            f"{item.name}. Текущий кредитный лимит: {limit_label}."
        )
    balance = getattr(item, "current_balance_minor", item.current_value_rub)
    return insufficient_funds_detail(
        amount=amount,
        balance=balance,
        item_name=item.name,
        tx_date=tx_date,
    )


def _apply_position_delta(item: Item, delta_lots: int, tx_date) -> None:
    if delta_lots == 0:
        return
    current = item.position_lots or 0
    next_value = current + delta_lots
    if next_value < 0:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient lots for item '{item.name}' on {format_tx_datetime(tx_date)}.",
        )
    item.position_lots = next_value


def _apply_quantity_units_delta(item: Item, delta_units: float, tx_date) -> None:
    if delta_units == 0:
        return
    current = float(item.quantity_units or 0)
    next_value = current + delta_units
    if next_value < 0:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient quantity for item '{item.name}' on {format_tx_datetime(tx_date)}.",
        )
    item.quantity_units = next_value


@router.get("", response_model=list[TransactionOut])
def list_transactions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    # показываем только транзакции текущего пользователя
    rows = (
        db.query(Transaction)
        .filter(Transaction.user_id == user.id)
        .filter(Transaction.deleted_at.is_(None))
        .options(selectinload(Transaction.plan))
        .order_by(
            Transaction.transaction_date.desc(),
            Transaction.created_at.desc(),
            Transaction.id.desc(),
        )
        .all()
    )
    return _to_transaction_outs(db, user, list(rows))


MAX_PAGE_LIMIT = 10000

@router.get("/page", response_model=TransactionPageOut)
def list_transactions_page(
    limit: int = Query(50, ge=1, le=MAX_PAGE_LIMIT),
    cursor: str | None = None,
    include_deleted: bool = False,
    deleted_only: bool = False,
    date_from: date | None = None,
    date_to: date | None = None,
    status: list[TransactionStatus] | None = Query(default=None),
    direction: list[TransactionDirection] | None = Query(default=None),
    transaction_type: list[TransactionType] | None = Query(default=None),
    ids: list[int] | None = Query(default=None),
    item_ids: list[int] | None = Query(default=None),
    card_item_ids: list[int] | None = Query(default=None),
    currency_item_ids: list[int] | None = Query(default=None),
    category_ids: list[int] | None = Query(default=None),
    counterparty_ids: list[int] | None = Query(default=None),
    counterparty_missing: bool = False,
    plan_ids: list[int] | None = Query(default=None),
    plan_missing: bool = False,
    comment_query: str | None = None,
    search_query: str | None = None,
    related_item_ids: list[int] | None = Query(default=None),
    transfer_destination_item_ids: list[int] | None = Query(default=None),
    asset_flow_item_id: int | None = Query(default=None),
    asset_flow: str | None = Query(default=None),
    parent_transaction_ids: list[int] | None = Query(default=None),
    realizes_planned_ids: list[int] | None = Query(default=None),
    realize_link_missing: bool = False,
    realize_link_present: bool = False,
    due_state: str | None = None,
    due_as_of: date | None = None,
    min_amount: int | None = Query(default=None, ge=0),
    max_amount: int | None = Query(default=None, ge=0),
    source: list[str] | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = _apply_transaction_list_filters(
        select(Transaction).where(Transaction.user_id == user.id),
        db=db,
        user=user,
        deleted_only=deleted_only,
        include_deleted=include_deleted,
        date_from=date_from,
        date_to=date_to,
        status=status,
        direction=direction,
        transaction_type=transaction_type,
        ids=ids,
        item_ids=item_ids,
        card_item_ids=card_item_ids,
        currency_item_ids=currency_item_ids,
        category_ids=category_ids,
        counterparty_ids=counterparty_ids,
        counterparty_missing=counterparty_missing,
        plan_ids=plan_ids,
        plan_missing=plan_missing,
        comment_query=comment_query,
        search_query=search_query,
        related_item_ids=related_item_ids,
        transfer_destination_item_ids=transfer_destination_item_ids,
        asset_flow_item_id=asset_flow_item_id,
        asset_flow=asset_flow,
        parent_transaction_ids=parent_transaction_ids,
        realizes_planned_ids=realizes_planned_ids,
        realize_link_missing=realize_link_missing,
        realize_link_present=realize_link_present,
        due_state=due_state,
        due_as_of=due_as_of,
        min_amount=min_amount,
        max_amount=max_amount,
        source=source,
    )
    if cursor:
        cursor_dt, cursor_created_at, cursor_id = _parse_cursor(cursor)
        if cursor_created_at is not None:
            # next page = rows after last in order (transaction_date desc, created_at desc, id desc)
            stmt = stmt.where(
                or_(
                    Transaction.transaction_date < cursor_dt,
                    and_(
                        Transaction.transaction_date == cursor_dt,
                        Transaction.created_at < cursor_created_at,
                    ),
                    and_(
                        Transaction.transaction_date == cursor_dt,
                        Transaction.created_at == cursor_created_at,
                        Transaction.id < cursor_id,
                    ),
                )
            )
        else:
            # backward compatibility: old cursor format "date|id"
            stmt = stmt.where(
                or_(
                    Transaction.transaction_date < cursor_dt,
                    and_(
                        Transaction.transaction_date == cursor_dt,
                        Transaction.id < cursor_id,
                    ),
                )
            )

    stmt = (
        stmt.options(selectinload(Transaction.plan))
        .order_by(
            Transaction.transaction_date.desc(),
            Transaction.created_at.desc(),
            Transaction.id.desc(),
        )
        .limit(limit + 1)
    )
    rows = list(db.execute(stmt).scalars())
    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]
    next_cursor = None
    if rows:
        last = rows[-1]
        next_cursor = f"{last.transaction_date.isoformat()}|{last.created_at.isoformat()}|{last.id}"

    return TransactionPageOut(
        items=_to_transaction_outs(db, user, rows),
        next_cursor=next_cursor,
        has_more=has_more,
    )


@router.get("/counts", response_model=TransactionCountsByDirectionOut)
def list_transactions_counts(
    include_deleted: bool = False,
    deleted_only: bool = False,
    date_from: date | None = None,
    date_to: date | None = None,
    status: list[TransactionStatus] | None = Query(default=None),
    direction: list[TransactionDirection] | None = Query(default=None),
    transaction_type: list[TransactionType] | None = Query(default=None),
    ids: list[int] | None = Query(default=None),
    item_ids: list[int] | None = Query(default=None),
    card_item_ids: list[int] | None = Query(default=None),
    currency_item_ids: list[int] | None = Query(default=None),
    category_ids: list[int] | None = Query(default=None),
    counterparty_ids: list[int] | None = Query(default=None),
    counterparty_missing: bool = False,
    plan_ids: list[int] | None = Query(default=None),
    plan_missing: bool = False,
    comment_query: str | None = None,
    search_query: str | None = None,
    related_item_ids: list[int] | None = Query(default=None),
    transfer_destination_item_ids: list[int] | None = Query(default=None),
    asset_flow_item_id: int | None = Query(default=None),
    asset_flow: str | None = Query(default=None),
    due_state: str | None = None,
    due_as_of: date | None = None,
    min_amount: int | None = Query(default=None, ge=0),
    max_amount: int | None = Query(default=None, ge=0),
    source: list[str] | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Count transactions by direction (INCOME, EXPENSE, TRANSFER) with same filters as /page."""
    stmt = _apply_transaction_list_filters(
        select(Transaction.direction, func.count(Transaction.id)).where(
            Transaction.user_id == user.id
        ),
        db=db,
        user=user,
        deleted_only=deleted_only,
        include_deleted=include_deleted,
        date_from=date_from,
        date_to=date_to,
        status=status,
        direction=direction,
        transaction_type=transaction_type,
        ids=ids,
        item_ids=item_ids,
        card_item_ids=card_item_ids,
        currency_item_ids=currency_item_ids,
        category_ids=category_ids,
        counterparty_ids=counterparty_ids,
        counterparty_missing=counterparty_missing,
        plan_ids=plan_ids,
        plan_missing=plan_missing,
        comment_query=comment_query,
        search_query=search_query,
        related_item_ids=related_item_ids,
        transfer_destination_item_ids=transfer_destination_item_ids,
        asset_flow_item_id=asset_flow_item_id,
        asset_flow=asset_flow,
        due_state=due_state,
        due_as_of=due_as_of,
        min_amount=min_amount,
        max_amount=max_amount,
        source=source,
    )

    stmt = stmt.group_by(Transaction.direction)
    rows = db.execute(stmt).all()
    counts = {"income": 0, "expense": 0, "transfer": 0}
    for direction_val, cnt in rows:
        if direction_val == "INCOME":
            counts["income"] = cnt
        elif direction_val == "EXPENSE":
            counts["expense"] = cnt
        elif direction_val == "TRANSFER":
            counts["transfer"] = cnt
    return TransactionCountsByDirectionOut(**counts)


@router.get("/filter-facets", response_model=TransactionFilterFacetsOut)
def list_transaction_filter_facets(
    include_deleted: bool = False,
    deleted_only: bool = False,
    date_from: date | None = None,
    date_to: date | None = None,
    status: list[TransactionStatus] | None = Query(default=None),
    direction: list[TransactionDirection] | None = Query(default=None),
    transaction_type: list[TransactionType] | None = Query(default=None),
    ids: list[int] | None = Query(default=None),
    item_ids: list[int] | None = Query(default=None),
    card_item_ids: list[int] | None = Query(default=None),
    currency_item_ids: list[int] | None = Query(default=None),
    category_ids: list[int] | None = Query(default=None),
    counterparty_ids: list[int] | None = Query(default=None),
    counterparty_missing: bool = False,
    plan_ids: list[int] | None = Query(default=None),
    plan_missing: bool = False,
    comment_query: str | None = None,
    search_query: str | None = None,
    related_item_ids: list[int] | None = Query(default=None),
    transfer_destination_item_ids: list[int] | None = Query(default=None),
    asset_flow_item_id: int | None = Query(default=None),
    asset_flow: str | None = Query(default=None),
    due_state: str | None = None,
    due_as_of: date | None = None,
    min_amount: int | None = Query(default=None, ge=0),
    max_amount: int | None = Query(default=None, ge=0),
    source: list[str] | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Счётчики вариантов фильтров. В каждом разделе собственный фильтр не учитывается, чтобы мультивыбор не скрывал остальные значения."""

    def base(omit: frozenset[str]):
        return _apply_transaction_list_filters(
            select(Transaction).where(Transaction.user_id == user.id),
            db=db,
            user=user,
            deleted_only=deleted_only,
            include_deleted=include_deleted,
            date_from=date_from,
            date_to=date_to,
            status=status,
            direction=direction,
            transaction_type=transaction_type,
            ids=ids,
            item_ids=item_ids,
            card_item_ids=card_item_ids,
            currency_item_ids=currency_item_ids,
            category_ids=category_ids,
            counterparty_ids=counterparty_ids,
            counterparty_missing=counterparty_missing,
            plan_ids=plan_ids,
            plan_missing=plan_missing,
            comment_query=comment_query,
            search_query=search_query,
            related_item_ids=related_item_ids,
            transfer_destination_item_ids=transfer_destination_item_ids,
            asset_flow_item_id=asset_flow_item_id,
            asset_flow=asset_flow,
            due_state=due_state,
            due_as_of=due_as_of,
            min_amount=min_amount,
            max_amount=max_amount,
            source=source,
            omit=omit,
        )

    item_counts: dict[int, int] = {}
    for column in (
        Transaction.primary_item_id,
        Transaction.counterparty_item_id,
        Transaction.primary_card_item_id,
        Transaction.counterparty_card_item_id,
    ):
        for item_id, count in _grouped_id_counts(db, base(frozenset({"items"})), column).items():
            item_counts[item_id] = item_counts.get(item_id, 0) + count

    transfer_stmt = base(frozenset({"transfer"})).where(Transaction.direction == "TRANSFER")

    return TransactionFilterFacetsOut(
        categories=_id_counts_out(
            _grouped_id_counts(db, base(frozenset({"category"})), Transaction.category_id)
        ),
        items=_id_counts_out(item_counts),
        counterparties=_id_counts_out(
            _grouped_id_counts(
                db, base(frozenset({"counterparty"})), Transaction.counterparty_id
            )
        ),
        plans=_id_counts_out(
            _grouped_id_counts(db, base(frozenset({"plan"})), Transaction.plan_id)
        ),
        related_items=_id_counts_out(
            _grouped_id_counts(db, base(frozenset({"related"})), Transaction.related_item_id)
        ),
        transfer_destinations=_id_counts_out(
            _grouped_id_counts(db, transfer_stmt, Transaction.counterparty_item_id)
        ),
    )


@router.get("/deleted", response_model=list[TransactionOut])
def list_deleted_transactions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return (
        db.query(Transaction)
        .filter(Transaction.user_id == user.id)
        .filter(Transaction.deleted_at.isnot(None))
        .options(selectinload(Transaction.plan))
        .order_by(
            Transaction.transaction_date.desc(),
            Transaction.created_at.desc(),
            Transaction.id.desc(),
        )
        .all()
    )


@router.post("", response_model=TransactionOut)
def create_transaction(
    data: TransactionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return _create_transaction_impl(db, user, data)


@router.post("/debts", response_model=TransactionOut)
def create_debts_transaction(
    data: TransactionDebtsCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    resolve_counterparty(db, user, data.counterparty_id)

    primary_item = _load_item(db, user, data.primary_item_id, True, "primary")
    if primary_item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
        raise HTTPException(
            status_code=400,
            detail="Выберите обычный актив/обязательство, а не «Взаиморасчёты».",
        )
    if is_moex_item(primary_item):
        raise HTTPException(
            status_code=400,
            detail="Операция «Долги» не поддерживается для MOEX инструментов.",
        )

    has_item_id = data.counterparty_settlements_item_id is not None
    has_new_name = data.new_settlement_name is not None and (data.new_settlement_name or "").strip()
    if has_item_id and has_new_name:
        raise HTTPException(
            status_code=400,
            detail="Укажите либо существующий долг (counterparty_settlements_item_id), либо название нового (new_settlement_name), но не оба.",
        )
    if not has_item_id and not has_new_name:
        raise HTTPException(
            status_code=400,
            detail="Укажите существующий долг по контрагенту или создайте новый (название).",
        )

    tx_date = data.transaction_date.date()
    _cover_transaction_date(db, user, tx_date, primary_item)
    accounting_start = user.accounting_start_date
    open_date = max(accounting_start, tx_date) if accounting_start else tx_date

    if has_item_id:
        settlements_item = _load_item(db, user, data.counterparty_settlements_item_id, True, "counterparty_settlements")
        if (
            settlements_item.type_code != COUNTERPARTY_SETTLEMENTS_TYPE
            or settlements_item.counterparty_id != data.counterparty_id
            or settlements_item.archived_at is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="Выбранный элемент не является активом взаиморасчётов по этому контрагенту или архивован.",
            )
    else:
        settlements_item = create_counterparty_settlements_item(
            db=db,
            user=user,
            counterparty_id=data.counterparty_id,
            currency_code=primary_item.currency_code,
            open_date=open_date,
            accounting_start_date=accounting_start,
            name=(data.new_settlement_name or "").strip(),
        )

    if data.debt_direction == "I_PAID":
        primary_item_id = primary_item.id
        counterparty_item_id = settlements_item.id
    else:
        primary_item_id = settlements_item.id
        counterparty_item_id = primary_item.id

    tx_counterparty_id = data.transaction_counterparty_id if data.transaction_counterparty_id is not None else data.counterparty_id
    if data.transaction_counterparty_id is not None:
        resolve_counterparty(db, user, data.transaction_counterparty_id)

    # TRANSFER does not allow counterparty_id in TransactionCreate; it is only resolved for validation
    payload = TransactionCreate(
        transaction_date=data.transaction_date,
        timezone=data.timezone,
        primary_item_id=primary_item_id,
        counterparty_item_id=counterparty_item_id,
        counterparty_id=None,
        amount_primary_minor=data.amount_primary_minor,
        amount_counterparty=data.amount_counterparty,
        primary_quantity_lots=None,
        counterparty_quantity_lots=None,
        direction="TRANSFER",
        transaction_type=data.transaction_type,
        category_id=None,
        comment=data.comment,
        status=data.status,
        parent_transaction_id=data.parent_transaction_id,
    )
    return _create_transaction_impl(db, user, payload)


@router.post("/they-paid-for-me", response_model=TransactionOut)
def create_they_paid_for_me_transaction(
    data: TransactionTheyPaidForMeCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """«Кто-то заплатил за меня» — expense from Взаиморасчёты (who paid) with counterparty (where paid)."""
    if data.who_paid_counterparty_id == data.where_paid_counterparty_id:
        raise HTTPException(
            status_code=400,
            detail="Кто заплатил и Где заплатил должны различаться.",
        )
    resolve_counterparty(db, user, data.who_paid_counterparty_id)
    resolve_counterparty(db, user, data.where_paid_counterparty_id)

    has_item_id = data.counterparty_settlements_item_id is not None
    has_new_name = data.new_settlement_name is not None and (data.new_settlement_name or "").strip()
    if has_item_id and has_new_name:
        raise HTTPException(
            status_code=400,
            detail="Укажите либо существующий долг (counterparty_settlements_item_id), либо название нового (new_settlement_name), но не оба.",
        )
    if not has_item_id and not has_new_name:
        raise HTTPException(
            status_code=400,
            detail="Укажите существующий долг по контрагенту «Кто платит» или создайте новый (название).",
        )

    try:
        tz_name = resolve_timezone_name(data.timezone, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if data.transaction_date:
        tx_date = as_wall_clock(data.transaction_date).date()
    else:
        tx_date = today_in_timezone(tz_name).date()
    _cover_transaction_date(db, user, tx_date)
    accounting_start = user.accounting_start_date
    open_date = max(accounting_start, tx_date) if accounting_start else tx_date

    if has_item_id:
        settlements_item = _load_item(db, user, data.counterparty_settlements_item_id, True, "counterparty_settlements")
        if (
            settlements_item.type_code != COUNTERPARTY_SETTLEMENTS_TYPE
            or settlements_item.counterparty_id != data.who_paid_counterparty_id
            or settlements_item.archived_at is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="Выбранный элемент не является активом взаиморасчётов по контрагенту «Кто платит» или архивован.",
            )
    else:
        settlements_item = create_counterparty_settlements_item(
            db=db,
            user=user,
            counterparty_id=data.who_paid_counterparty_id,
            currency_code="RUB",
            open_date=open_date,
            accounting_start_date=accounting_start,
            name=(data.new_settlement_name or "").strip(),
        )

    category_id = data.category_id
    if category_id is None:
        default_cat = (
            db.query(Category)
            .filter(
                Category.archived_at.is_(None),
                or_(Category.owner_user_id.is_(None), Category.owner_user_id == user.id),
                or_(Category.scope == "EXPENSE", Category.scope == "BOTH"),
            )
            .first()
        )
        if not default_cat:
            raise HTTPException(
                status_code=400,
                detail="Нет доступной категории расхода. Создайте категорию или укажите категорию.",
            )
        category_id = default_cat.id
    category = resolve_category_or_400(db, user, category_id)
    if not category:
        raise HTTPException(status_code=400, detail="Invalid category_id")

    transaction_date = datetime.combine(tx_date, time(0, 0, 0))

    payload = TransactionCreate(
        transaction_date=transaction_date,
        timezone=tz_name,
        primary_item_id=settlements_item.id,
        counterparty_item_id=None,
        counterparty_id=data.where_paid_counterparty_id,
        amount_primary_minor=data.amount_primary_minor,
        amount_counterparty=None,
        primary_quantity_lots=None,
        counterparty_quantity_lots=None,
        direction="EXPENSE",
        transaction_type="ACTUAL",
        category_id=category.id,
        comment=data.comment,
        status=None,
    )
    tx = _create_transaction_impl(db, user, payload)
    update_settlements_item_closed_status(db, settlements_item)
    return tx


def _create_transaction_impl(
    db: Session,
    user: User,
    data: TransactionCreate,
) -> Transaction:
    data = prepare_capital_transaction(db, user, data)
    parent: Transaction | None = None
    if data.parent_transaction_id is not None:
        parent = (
            db.query(Transaction)
            .filter(
                Transaction.id == data.parent_transaction_id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(True),
            )
            .first()
        )
        if not parent:
            raise HTTPException(
                status_code=400,
                detail="Invalid parent_transaction_id: parent must exist, belong to user, not be deleted, and be a split parent.",
            )
        if parent.transaction_type != data.transaction_type:
            raise HTTPException(
                status_code=400,
                detail="PART_TYPE_MISMATCH: child transaction_type must match the parent",
            )

    primary_side = _resolve_effective_side(db, user, data.primary_item_id, True, "primary")
    primary = primary_side.effective_item
    primary_is_moex = is_moex_item(primary)

    tx_date = data.transaction_date.date()
    related_item = (
        _load_item(db, user, data.related_item_id, True, "related_item")
        if data.related_item_id is not None
        else None
    )
    _cover_transaction_date(
        db,
        user,
        tx_date,
        primary_side.selected_item,
        primary_side.effective_item,
        primary_side.card_item,
        related_item,
    )
    primary_start = _resolve_min_date(
        user,
        primary_side.selected_item,
        primary_side.effective_item if primary_side.card_item else None,
    )
    if tx_date < primary_start:
        if primary_side.selected_item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
            primary_side.selected_item.open_date = tx_date
        else:
            raise HTTPException(
                status_code=400,
                detail="Дата транзакции не может быть раньше даты начала действия актива/обязательства.",
            )

    resolve_counterparty(db, user, data.counterparty_id)
    related_is_moex = is_moex_item(related_item) if related_item else False
    primary_is_crypto = is_crypto_item(primary)
    related_is_crypto = is_crypto_item(related_item) if related_item else False

    needs_primary_quantity = (
        data.direction in ("INCOME", "EXPENSE")
        and data.asset_link_type in ("ASSET_PURCHASE", "ASSET_SALE")
    )
    if primary_is_moex and needs_primary_quantity and data.primary_quantity_lots is None:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_lots is required for MOEX items",
        )
    if primary_is_crypto and needs_primary_quantity and data.primary_quantity_units is None:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_units is required for crypto items",
        )
    if not primary_is_moex and data.primary_quantity_lots is not None and not related_is_moex:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_lots is only allowed for MOEX items",
        )
    if not primary_is_crypto and data.primary_quantity_units is not None and not related_is_crypto:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_units is only allowed for crypto items",
        )

    counter_side = None
    counter = None
    amount_counterparty = None
    counter_is_moex = False

    if data.direction == "TRANSFER":
        if data.counterparty_id is not None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_id is not allowed for TRANSFER",
            )
        if data.related_item_id is not None:
            raise HTTPException(
                status_code=400,
                detail="related_item_id is not allowed for TRANSFER",
            )
        if not data.counterparty_item_id:
            raise HTTPException(
                status_code=400,
                detail="counterparty_item_id is required for TRANSFER",
            )

        counter_side = _resolve_effective_side(
            db, user, data.counterparty_item_id, True, "counterparty"
        )
        counter = counter_side.effective_item
        counter_is_moex = is_moex_item(counter)
        if (
            counter_is_moex
            and data.counterparty_quantity_lots is None
            and not data.is_split_parent
        ):
            raise HTTPException(
                status_code=400,
                detail="counterparty_quantity_lots is required for MOEX items",
            )
        if (
            primary_is_moex
            and not counter_is_moex
            and data.primary_quantity_lots is None
            and not data.is_split_parent
        ):
            raise HTTPException(
                status_code=400,
                detail="primary_quantity_lots is required for MOEX items",
            )
        if (
            primary_is_crypto
            and not is_crypto_item(counter)
            and data.primary_quantity_units is None
            and not data.is_split_parent
        ):
            raise HTTPException(
                status_code=400,
                detail="primary_quantity_units is required for crypto items",
            )
        if not counter_is_moex and data.counterparty_quantity_lots is not None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_quantity_lots is only allowed for MOEX items",
            )

        if counter_side.selected_item.id == primary_side.selected_item.id:
            raise HTTPException(status_code=400, detail="Transfer items must be different")
        if counter.id == primary.id:
            raise HTTPException(status_code=400, detail="Transfer items must be different")

        _cover_transaction_date(
            db,
            user,
            tx_date,
            counter_side.selected_item,
            counter_side.effective_item,
            counter_side.card_item,
        )
        counter_start = _resolve_min_date(
            user,
            counter_side.selected_item,
            counter_side.effective_item if counter_side.card_item else None,
        )
        if tx_date < counter_start:
            if counter_side.selected_item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
                counter_side.selected_item.open_date = tx_date
            else:
                raise HTTPException(
                    status_code=400,
                    detail="Дата транзакции не может быть раньше даты начала действия корреспондирующего актива/обязательства.",
                )

        if not primary_is_moex and not counter_is_moex:
            if primary.currency_code != counter.currency_code:
                if data.amount_counterparty is None:
                    raise HTTPException(
                        status_code=400,
                        detail="amount_counterparty is required for cross-currency transfer",
                    )
                amount_counterparty = data.amount_counterparty
            else:
                if data.amount_counterparty is None:
                    amount_counterparty = data.amount_primary_minor
                elif data.amount_counterparty != data.amount_primary_minor:
                    raise HTTPException(
                        status_code=400,
                        detail="amount_counterparty must match amount_rub for same-currency transfer",
                    )
                else:
                    amount_counterparty = data.amount_counterparty
        else:
            amount_counterparty = data.amount_counterparty
    else:
        if data.counterparty_item_id is not None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_item_id is only allowed for TRANSFER",
            )
        if data.counterparty_quantity_lots is not None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_quantity_lots is only allowed for TRANSFER",
            )

    status_value = data.status or "CONFIRMED"

    category_id = data.category_id
    category = resolve_category_or_none(db, user, category_id)
    if category is None and data.direction in ("INCOME", "EXPENSE"):
        # category_id was not provided or not found (e.g. import from another DB) — use default
        scope_filter = "INCOME" if data.direction == "INCOME" else "EXPENSE"
        default_cat = (
            db.query(Category)
            .filter(
                Category.archived_at.is_(None),
                or_(Category.owner_user_id.is_(None), Category.owner_user_id == user.id),
                or_(Category.scope == scope_filter, Category.scope == "BOTH"),
            )
            .first()
        )
        if default_cat:
            category_id = default_cat.id
            category = resolve_category_or_400(db, user, category_id)
        else:
            raise HTTPException(
                status_code=400,
                detail="Нет доступной категории. Создайте категорию или укажите category_id.",
            )
    if (
        category is not None
        and data.direction in ("INCOME", "EXPENSE")
        and category.scope not in (data.direction, "BOTH")
    ):
        raise HTTPException(
            status_code=400,
            detail={
                "code": "CATEGORY_SCOPE_MISMATCH",
                "message": (
                    f"Category {category.id} scope={category.scope} "
                    f"does not match direction={data.direction}"
                ),
                "category_id": category.id,
                "category_scope": category.scope,
                "direction": data.direction,
            },
        )

    wall = as_wall_clock(data.transaction_date)
    try:
        tx_timezone = resolve_timezone_name(data.timezone, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    due = data.transaction_type == "ACTUAL" and is_occurred(wall, tx_timezone)

    plan_id = data.plan_id
    # Часть разбиения (в т.ч. перевод основного долга) остаётся в плане матери.
    inherit_plan = (
        plan_id is None
        and parent is not None
        and parent.plan_id is not None
        and data.direction in ("INCOME", "EXPENSE", "TRANSFER")
    )
    if inherit_plan:
        plan_id = parent.plan_id
    if plan_id is not None:
        plan = (
            db.query(Plan)
            .filter(
                Plan.id == plan_id,
                Plan.user_id == user.id,
                Plan.deleted_at.is_(None),
                Plan.closed_at.is_(None),
            )
            .first()
        )
        if not plan:
            raise HTTPException(status_code=400, detail="Invalid plan_id")
        ensure_plan_direction_compatible(plan, data.direction)

    planned_to_realize: Transaction | None = None
    if data.realizes_planned_id is not None:
        planned_to_realize = (
            db.query(Transaction)
            .filter(
                Transaction.id == data.realizes_planned_id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
            )
            .with_for_update()
            .first()
        )
        if (
            not planned_to_realize
            or planned_to_realize.transaction_type != "PLANNED"
        ):
            raise HTTPException(status_code=400, detail="Invalid realizes_planned_id")
        _ensure_realize_directions_compatible(
            data.direction, planned_to_realize.direction
        )
        _ensure_planned_available_for_realize(db, user, planned_to_realize)
        if plan_id is None:
            plan_id = planned_to_realize.plan_id
            if plan_id is not None:
                inherited_plan = (
                    db.query(Plan)
                    .filter(
                        Plan.id == plan_id,
                        Plan.user_id == user.id,
                        Plan.deleted_at.is_(None),
                    )
                    .first()
                )
                if inherited_plan:
                    ensure_plan_direction_compatible(inherited_plan, data.direction)

    tx = Transaction(
        user_id=user.id,
        transaction_date=wall,
        timezone=tx_timezone,
        balance_applied=due,
        primary_item_id=primary.id,
        primary_card_item_id=primary_side.card_item.id if primary_side.card_item else None,
        counterparty_item_id=counter.id if counter_side else None,
        counterparty_card_item_id=(
            counter_side.card_item.id if counter_side and counter_side.card_item else None
        ),
        counterparty_id=None if data.direction == "TRANSFER" else data.counterparty_id,
        amount_primary_minor=data.amount_primary_minor,
        amount_counterparty=amount_counterparty,
        primary_quantity_lots=data.primary_quantity_lots,
        counterparty_quantity_lots=data.counterparty_quantity_lots,
        primary_quantity_units=data.primary_quantity_units,
        counterparty_quantity_units=(
            data.counterparty_quantity_units if data.direction == "TRANSFER" else None
        ),
        direction=data.direction,
        transaction_type=data.transaction_type,
        status=status_value,
        category_id=category.id if category else None,
        comment=data.comment,
        related_item_id=None if data.direction == "TRANSFER" else data.related_item_id,
        asset_link_type=data.asset_link_type,
        parent_transaction_id=data.parent_transaction_id,
        is_split_parent=data.is_split_parent,
        plan_id=plan_id,
        realizes_planned_id=data.realizes_planned_id,
        source=data.source,
    )

    if due and not data.is_split_parent:
        amt = data.amount_primary_minor

        if data.direction == "INCOME":
            if primary_is_moex:
                _apply_position_delta(primary, data.primary_quantity_lots or 0, data.transaction_date)
            elif primary_is_crypto and data.primary_quantity_units is not None:
                _apply_quantity_units_delta(primary, data.primary_quantity_units or 0, data.transaction_date)
            else:
                primary.current_balance_minor += amt
                if (primary.currency_code or "RUB").upper() == "RUB":
                    primary.current_value_rub = primary.current_balance_minor

        elif data.direction == "EXPENSE":
            if primary_is_moex:
                _apply_position_delta(primary, -(data.primary_quantity_lots or 0), data.transaction_date)
            elif primary_is_crypto and data.primary_quantity_units is not None:
                _apply_quantity_units_delta(primary, -(data.primary_quantity_units or 0), data.transaction_date)
            else:
                next_balance = primary.current_balance_minor - amt
                if next_balance < get_min_balance(primary):
                    raise HTTPException(
                        status_code=400,
                        detail=balance_violation_detail(primary, amt, data.transaction_date),
                    )
                primary.current_balance_minor = next_balance
                if (primary.currency_code or "RUB").upper() == "RUB":
                    primary.current_value_rub = primary.current_balance_minor

        elif data.direction == "TRANSFER":
            if not counter:
                raise HTTPException(status_code=400, detail="Counterparty item not found")
            primary_is_settlement = primary.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
            counter_is_settlement = counter.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
            if primary_is_settlement and not counter_is_settlement:
                amt_primary = amount_counterparty if amount_counterparty is not None else amt
                amt_counter = amt
            elif counter_is_settlement and not primary_is_settlement:
                amt_primary = amt
                amt_counter = amount_counterparty if amount_counterparty is not None else amt
            else:
                amt_primary = amt
                amt_counter = amount_counterparty or amt
            if primary_is_moex:
                _apply_position_delta(primary, -(data.primary_quantity_lots or 0), data.transaction_date)
            elif primary_is_crypto and data.primary_quantity_units is not None:
                _apply_quantity_units_delta(primary, -(data.primary_quantity_units or 0), data.transaction_date)
            if tracks_money_balance(primary):
                primary_delta = transfer_delta(primary.kind, True, amt_primary)
                primary_next = primary.current_balance_minor + primary_delta
                if primary_next < get_min_balance(primary):
                    raise HTTPException(
                        status_code=400,
                        detail=balance_violation_detail(primary, -primary_delta, data.transaction_date),
                    )
                primary.current_balance_minor = primary_next
                if (primary.currency_code or "RUB").upper() == "RUB":
                    primary.current_value_rub = primary.current_balance_minor

            if counter_is_moex:
                _apply_position_delta(counter, data.counterparty_quantity_lots or 0, data.transaction_date)
            elif is_crypto_item(counter) and data.counterparty_quantity_units is not None:
                _apply_quantity_units_delta(
                    counter, float(data.counterparty_quantity_units or 0), data.transaction_date
                )
            if tracks_money_balance(counter):
                counter_delta = transfer_delta(counter.kind, False, amt_counter)
                counter_next = counter.current_balance_minor + counter_delta
                if counter_next < get_min_balance(counter):
                    raise HTTPException(
                        status_code=400,
                        detail=balance_violation_detail(counter, -counter_delta, data.transaction_date),
                    )
                counter.current_balance_minor = counter_next
                if (counter.currency_code or "RUB").upper() == "RUB":
                    counter.current_value_rub = counter.current_balance_minor

        if related_item and related_is_moex and data.primary_quantity_lots is not None:
            if data.direction == "EXPENSE":
                _apply_position_delta(related_item, data.primary_quantity_lots or 0, data.transaction_date)
            elif data.direction == "INCOME":
                _apply_position_delta(related_item, -(data.primary_quantity_lots or 0), data.transaction_date)
        if related_item and related_is_crypto and data.primary_quantity_units is not None:
            if data.direction == "EXPENSE":
                _apply_quantity_units_delta(related_item, data.primary_quantity_units or 0, data.transaction_date)
            elif data.direction == "INCOME":
                _apply_quantity_units_delta(related_item, -(data.primary_quantity_units or 0), data.transaction_date)

    if data.direction == "TRANSFER" and counter:
        update_settlements_item_closed_status(db, primary)
        update_settlements_item_closed_status(db, counter)

    if planned_to_realize is not None:
        planned_to_realize.status = "REALIZED"
        db.add(planned_to_realize)

    db.add(tx)
    from actualization import mark_instrument_actualized_from_tx

    mark_instrument_actualized_from_tx(primary, data.transaction_type)
    if counter is not None:
        mark_instrument_actualized_from_tx(counter, data.transaction_type)
    if related_item is not None:
        mark_instrument_actualized_from_tx(related_item, data.transaction_type)
    db.commit()
    db.refresh(tx)
    return tx


@router.get("/counterparty-counts")
def counterparty_transaction_counts(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[int, int]:
    """Число операций по контрагенту без выгрузки самих транзакций."""
    rows = db.execute(
        select(Transaction.counterparty_id, func.count())
        .where(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.counterparty_id.isnot(None),
        )
        .group_by(Transaction.counterparty_id)
    ).all()
    return {int(counterparty_id): int(count) for counterparty_id, count in rows}


@router.get("/dashboard-feed", response_model=list[TransactionOut])
def list_dashboard_transactions(
    date_from: date,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Транзакции для дашборда: окно с date_from + все открытые PLANNED (в т.ч. просрочка).

    Фактические операции раньше date_from в ответ не входят: их эффект уже
    сидит в current_balance_minor, от которого клиент строит график.
    """
    start = datetime.combine(date_from, time.min)
    stmt = (
        select(Transaction)
        .where(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            or_(
                Transaction.transaction_date >= start,
                and_(
                    Transaction.transaction_type == "PLANNED",
                    Transaction.status.notin_(_PLANNED_CLOSED_STATUSES),
                ),
            ),
        )
        .options(selectinload(Transaction.plan))
        .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
    )
    return _to_transaction_outs(db, user, list(db.execute(stmt).scalars()))


@router.get("/planned-due-summary", response_model=PlannedDueSummaryOut)
def planned_due_summary(
    limit: int = Query(default=3, ge=1, le=20),
    today: date | None = Query(default=None),
    display_timezone: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Лёгкая сводка для виджета плановых/просроченных на дашборде.

    Только открытые PLANNED (без REALIZED/SKIPPED и без полного dashboard-feed).
    """
    zone_name = resolve_timezone_name(display_timezone, user)
    zone = ZoneInfo(zone_name)
    today_key = today or datetime.now(zone).date()
    rows = (
        db.query(Transaction, Item.currency_code)
        .join(Item, Item.id == Transaction.primary_item_id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.transaction_type == "PLANNED",
            Transaction.status.notin_(_PLANNED_CLOSED_STATUSES),
            Transaction.is_split_parent.is_(False),
        )
        .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        .all()
    )

    today_items: list[PlannedDueItemOut] = []
    overdue_items: list[PlannedDueItemOut] = []
    for tx, currency_code in rows:
        local_day = (
            transaction_instant(tx.transaction_date, tx.timezone)
            .astimezone(zone)
            .date()
        )
        item = PlannedDueItemOut(
            id=tx.id,
            direction=tx.direction,  # type: ignore[arg-type]
            amount_primary_minor=tx.amount_primary_minor,
            transaction_date=tx.transaction_date,
            timezone=tx.timezone,
            category_id=tx.category_id,
            comment=tx.comment,
            currency_code=(currency_code or "RUB").upper(),
        )
        if local_day < today_key:
            overdue_items.append(item)
        elif local_day == today_key:
            today_items.append(item)

    return PlannedDueSummaryOut(
        today=today_items[:limit],
        today_total=len(today_items),
        overdue=overdue_items[:limit],
        overdue_total=len(overdue_items),
    )


def _find_realizing_actual_id(db: Session, user: User, planned_id: int) -> int | None:
    row = (
        db.query(Transaction.id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.realizes_planned_id == planned_id,
        )
        .first()
    )
    return int(row[0]) if row else None


def _revert_planned_status_if_unlinked(
    db: Session,
    user: User,
    planned_id: int,
    *,
    except_tx_id: int | None = None,
) -> None:
    """REALIZED → UNCONFIRMED, если живой ACTUAL больше не держит связь."""
    # Flush, чтобы сброшенный в сессии realizes_planned_id был виден SELECT'у.
    db.flush()
    planned = (
        db.query(Transaction)
        .filter(
            Transaction.id == planned_id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .with_for_update()
        .first()
    )
    if (
        not planned
        or planned.transaction_type != "PLANNED"
        or planned.status != "REALIZED"
    ):
        return
    remaining_q = db.query(Transaction.id).filter(
        Transaction.user_id == user.id,
        Transaction.deleted_at.is_(None),
        Transaction.realizes_planned_id == planned_id,
    )
    if except_tx_id is not None:
        remaining_q = remaining_q.filter(Transaction.id != except_tx_id)
    if remaining_q.first() is not None:
        return
    planned.status = "UNCONFIRMED"
    db.add(planned)


def _clear_actual_realize_link(
    db: Session,
    user: User,
    actual: Transaction,
    *,
    revert_planned: bool = True,
) -> int | None:
    """Снять realizes_planned_id у ACTUAL. Вернуть прежний planned_id."""
    previous_planned_id = actual.realizes_planned_id
    if previous_planned_id is None:
        return None
    actual.realizes_planned_id = None
    if revert_planned:
        _revert_planned_status_if_unlinked(
            db, user, previous_planned_id, except_tx_id=actual.id
        )
    return previous_planned_id


def _release_deleted_realize_holders(
    db: Session,
    user: User,
    planned_id: int,
    *,
    except_tx_id: int | None = None,
) -> None:
    """Освободить soft-deleted ACTUAL, держащие unique на realizes_planned_id."""
    stmt = db.query(Transaction).filter(
        Transaction.realizes_planned_id == planned_id,
        Transaction.user_id == user.id,
        Transaction.deleted_at.isnot(None),
    )
    if except_tx_id is not None:
        stmt = stmt.filter(Transaction.id != except_tx_id)
    holders = stmt.with_for_update().all()
    for holder in holders:
        holder.realizes_planned_id = None
        db.add(holder)


def _ensure_realize_directions_compatible(
    actual_direction: str, planned_direction: str
) -> None:
    """Фактическая и плановая должны быть одного направления (в т.ч. TRANSFER↔TRANSFER)."""
    if actual_direction != planned_direction:
        raise HTTPException(
            status_code=400,
            detail="ACTUAL and PLANNED directions must match",
        )


def _ensure_planned_available_for_realize(
    db: Session,
    user: User,
    planned: Transaction,
    *,
    except_tx_id: int | None = None,
) -> None:
    """Освободить удалённых держателей связи; 400, если живой ACTUAL уже связан."""
    _release_deleted_realize_holders(
        db, user, planned.id, except_tx_id=except_tx_id
    )
    existing_q = db.query(Transaction).filter(
        Transaction.realizes_planned_id == planned.id,
        Transaction.user_id == user.id,
        Transaction.deleted_at.is_(None),
    )
    if except_tx_id is not None:
        existing_q = existing_q.filter(Transaction.id != except_tx_id)
    if existing_q.first() is not None:
        raise HTTPException(
            status_code=400, detail="Planned transaction already has an ACTUAL"
        )


def _realizing_actual_ids_by_planned(
    db: Session, user: User, planned_ids: list[int]
) -> dict[int, int]:
    if not planned_ids:
        return {}
    rows = (
        db.query(Transaction.realizes_planned_id, Transaction.id)
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.realizes_planned_id.in_(planned_ids),
        )
        .all()
    )
    out: dict[int, int] = {}
    for planned_id, actual_id in rows:
        if planned_id is None:
            continue
        # Первая найденная фактическая; уникальность связи гарантируется на записи.
        out.setdefault(int(planned_id), int(actual_id))
    return out


def _heal_planned_realize_status(
    tx: Transaction, realizing_id: int | None
) -> str | None:
    """Синхронизирует status PLANNED со связью 1:1. Возвращает новый status или None."""
    if tx.transaction_type != "PLANNED":
        return None
    if realizing_id is not None:
        if tx.status != "REALIZED":
            tx.status = "REALIZED"
            return "REALIZED"
        return None
    # SKIPPED — закрытие без факта; heal его не трогает.
    if tx.status == "SKIPPED":
        return None
    # Без фактической связи REALIZED быть не должен.
    if tx.status == "REALIZED":
        tx.status = "UNCONFIRMED"
        return "UNCONFIRMED"
    return None


def _load_planned_for_skip(
    db: Session, user: User, tx_id: int
) -> Transaction:
    planned = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not planned:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if planned.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot update deleted transaction")
    if planned.transaction_type != "PLANNED":
        raise HTTPException(
            status_code=400,
            detail="Only PLANNED transactions can be skipped",
        )
    return planned


def skip_planned_transaction_impl(
    db: Session, user: User, tx_id: int, *, commit: bool = True
) -> Transaction:
    """Закрыть PLANNED без ACTUAL (SKIPPED). План остаётся в отчётах, факт = 0."""
    planned = _load_planned_for_skip(db, user, tx_id)
    if planned.status == "SKIPPED":
        return planned
    if _find_realizing_actual_id(db, user, planned.id) is not None:
        raise HTTPException(
            status_code=400,
            detail="Unlink the ACTUAL before skipping the planned transaction",
        )
    if planned.status == "REALIZED":
        raise HTTPException(
            status_code=400,
            detail="Cannot skip a realized planned transaction",
        )
    planned.status = "SKIPPED"
    db.add(planned)
    if commit:
        db.commit()
        db.refresh(planned)
    return planned


def unskip_planned_transaction_impl(
    db: Session, user: User, tx_id: int, *, commit: bool = True
) -> Transaction:
    """Вернуть SKIPPED PLANNED в открытый план (UNCONFIRMED)."""
    planned = _load_planned_for_skip(db, user, tx_id)
    if planned.status != "SKIPPED":
        raise HTTPException(
            status_code=400,
            detail="Only SKIPPED planned transactions can be unskipped",
        )
    planned.status = "UNCONFIRMED"
    db.add(planned)
    if commit:
        db.commit()
        db.refresh(planned)
    return planned


def _to_transaction_out(db: Session, user: User, tx: Transaction) -> TransactionOut:
    out = TransactionOut.model_validate(tx)
    if tx.transaction_type != "PLANNED":
        return out
    realizing_id = _find_realizing_actual_id(db, user, tx.id)
    updates: dict = {"realizing_actual_id": realizing_id}
    healed_status = _heal_planned_realize_status(tx, realizing_id)
    if healed_status is not None:
        db.add(tx)
        db.commit()
        db.refresh(tx)
        updates["status"] = healed_status
    return out.model_copy(update=updates)


def _to_transaction_outs(
    db: Session, user: User, txs: list[Transaction]
) -> list[TransactionOut]:
    planned_ids = [tx.id for tx in txs if tx.transaction_type == "PLANNED"]
    realizing_map = _realizing_actual_ids_by_planned(db, user, planned_ids)
    healed = False
    result: list[TransactionOut] = []
    for tx in txs:
        out = TransactionOut.model_validate(tx)
        if tx.transaction_type == "PLANNED":
            realizing_id = realizing_map.get(tx.id)
            updates: dict = {"realizing_actual_id": realizing_id}
            healed_status = _heal_planned_realize_status(tx, realizing_id)
            if healed_status is not None:
                db.add(tx)
                healed = True
                updates["status"] = healed_status
            out = out.model_copy(update=updates)
        result.append(out)
    if healed:
        db.commit()
    return result


@router.get("/{tx_id}", response_model=TransactionOut)
def get_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .options(selectinload(Transaction.plan))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    return _to_transaction_out(db, user, tx)


@router.post("/{tx_id}/link-planned/{planned_id}", response_model=TransactionOut)
def link_actual_to_planned_transaction(
    tx_id: int,
    planned_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Связать ACTUAL с PLANNED 1:1 (выставить realizes_planned_id)."""
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit deleted transaction")
    if tx.transaction_type != "ACTUAL":
        raise HTTPException(
            status_code=400,
            detail="Only ACTUAL transactions can realize a planned one",
        )

    planned = (
        db.query(Transaction)
        .filter(
            Transaction.id == planned_id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .with_for_update()
        .first()
    )
    if not planned or planned.transaction_type != "PLANNED":
        raise HTTPException(status_code=400, detail="Invalid realizes_planned_id")

    _ensure_realize_directions_compatible(tx.direction, planned.direction)
    _ensure_planned_available_for_realize(
        db, user, planned, except_tx_id=tx.id
    )

    previous_planned_id = tx.realizes_planned_id
    if previous_planned_id is not None and previous_planned_id != planned.id:
        tx.realizes_planned_id = None
        _revert_planned_status_if_unlinked(
            db, user, previous_planned_id, except_tx_id=tx.id
        )

    tx.realizes_planned_id = planned.id
    if tx.plan_id is None and planned.plan_id is not None:
        linked_plan = (
            db.query(Plan)
            .filter(
                Plan.id == planned.plan_id,
                Plan.user_id == user.id,
                Plan.deleted_at.is_(None),
            )
            .first()
        )
        if linked_plan:
            ensure_plan_direction_compatible(linked_plan, tx.direction)
        tx.plan_id = planned.plan_id
    planned.status = "REALIZED"
    db.add(tx)
    db.add(planned)
    db.commit()
    db.refresh(tx)
    return _to_transaction_out(db, user, tx)


@router.delete("/{tx_id}/link-planned", response_model=TransactionOut)
def unlink_actual_from_planned_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Снять связь ACTUAL↔PLANNED (очистить realizes_planned_id)."""
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit deleted transaction")
    if tx.transaction_type != "ACTUAL":
        raise HTTPException(
            status_code=400,
            detail="Only ACTUAL transactions carry realizes_planned_id",
        )

    if tx.realizes_planned_id is None:
        return _to_transaction_out(db, user, tx)

    _clear_actual_realize_link(db, user, tx)
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return _to_transaction_out(db, user, tx)


def _update_transaction_impl(
    db: Session,
    user: User,
    tx_id: int,
    data: TransactionCreate,
) -> Transaction:
    data = prepare_capital_transaction(db, user, data)
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit deleted transaction")

    old_primary = (
        db.query(Item)
        .filter(Item.id == tx.primary_item_id, Item.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not old_primary:
        raise HTTPException(status_code=400, detail="Primary item not found")

    old_counter = None
    if tx.direction == "TRANSFER":
        if not tx.counterparty_item_id and tx.transaction_type != "PLANNED":
            raise HTTPException(status_code=400, detail="Broken transfer transaction")
        if tx.counterparty_item_id:
            old_counter = (
                db.query(Item)
                .filter(Item.id == tx.counterparty_item_id, Item.user_id == user.id)
                .with_for_update()
                .first()
            )
            if not old_counter:
                raise HTTPException(status_code=400, detail="Counterparty item not found")
    old_primary_is_moex = is_moex_item(old_primary)
    old_counter_is_moex = is_moex_item(old_counter) if old_counter else False

    new_primary_side = _resolve_effective_side(
        db, user, data.primary_item_id, True, "primary"
    )
    new_primary = new_primary_side.effective_item
    new_primary_is_moex = is_moex_item(new_primary)
    new_primary_is_crypto = is_crypto_item(new_primary)
    new_related_item = (
        _load_item(db, user, data.related_item_id, True, "related_item")
        if data.related_item_id is not None
        else None
    )
    new_related_is_moex = is_moex_item(new_related_item) if new_related_item else False
    new_related_is_crypto = is_crypto_item(new_related_item) if new_related_item else False
    needs_primary_quantity = (
        data.direction in ("INCOME", "EXPENSE")
        and data.asset_link_type in ("ASSET_PURCHASE", "ASSET_SALE")
    )
    if new_primary_is_moex and needs_primary_quantity and data.primary_quantity_lots is None:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_lots is required for MOEX items",
        )
    if new_primary_is_crypto and needs_primary_quantity and data.primary_quantity_units is None:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_units is required for crypto items",
        )
    if not new_primary_is_moex and data.primary_quantity_lots is not None and not new_related_is_moex:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_lots is only allowed for MOEX items",
        )
    if not new_primary_is_crypto and data.primary_quantity_units is not None and not new_related_is_crypto:
        raise HTTPException(
            status_code=400,
            detail="primary_quantity_units is only allowed for crypto items",
        )

    new_tx_date = data.transaction_date.date()
    _cover_transaction_date(
        db,
        user,
        new_tx_date,
        new_primary_side.selected_item,
        new_primary_side.effective_item,
        new_primary_side.card_item,
        new_related_item,
    )
    new_primary_start = _resolve_min_date(
        user,
        new_primary_side.selected_item,
        new_primary_side.effective_item if new_primary_side.card_item else None,
    )
    if new_tx_date < new_primary_start:
        if new_primary_side.selected_item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
            new_primary_side.selected_item.open_date = new_tx_date
        else:
            raise HTTPException(
                status_code=400,
                detail="Transaction date cannot be earlier than the item's start date.",
            )

    resolve_counterparty(db, user, data.counterparty_id)

    new_counter_side = None
    new_counter = None
    amount_counterparty = None
    new_counter_is_moex = False

    if data.direction == "TRANSFER":
        if data.counterparty_id is not None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_id is not allowed for TRANSFER",
            )
        if data.related_item_id is not None:
            raise HTTPException(
                status_code=400,
                detail="related_item_id is not allowed for TRANSFER",
            )
        if not data.counterparty_item_id and tx.transaction_type != "PLANNED":
            raise HTTPException(
                status_code=400,
                detail="counterparty_item_id is required for TRANSFER",
            )

        if data.counterparty_item_id:
            new_counter_side = _resolve_effective_side(
                db, user, data.counterparty_item_id, True, "counterparty"
            )
            new_counter = new_counter_side.effective_item
            new_counter_is_moex = is_moex_item(new_counter)
            if (
                new_counter_is_moex
                and data.counterparty_quantity_lots is None
                and not data.is_split_parent
            ):
                raise HTTPException(
                    status_code=400,
                    detail="counterparty_quantity_lots is required for MOEX items",
                )
            if (
                new_primary_is_moex
                and not new_counter_is_moex
                and data.primary_quantity_lots is None
                and not data.is_split_parent
            ):
                raise HTTPException(
                    status_code=400,
                    detail="primary_quantity_lots is required for MOEX items",
                )
            if (
                new_primary_is_crypto
                and new_counter is not None
                and not is_crypto_item(new_counter)
                and data.primary_quantity_units is None
                and not data.is_split_parent
            ):
                raise HTTPException(
                    status_code=400,
                    detail="primary_quantity_units is required for crypto items",
                )
            if not new_counter_is_moex and data.counterparty_quantity_lots is not None:
                raise HTTPException(
                    status_code=400,
                    detail="counterparty_quantity_lots is only allowed for MOEX items",
                )

            if new_counter_side.selected_item.id == new_primary_side.selected_item.id:
                raise HTTPException(status_code=400, detail="Transfer items must be different")
            if new_counter.id == new_primary.id:
                raise HTTPException(status_code=400, detail="Transfer items must be different")

            _cover_transaction_date(
                db,
                user,
                new_tx_date,
                new_counter_side.selected_item,
                new_counter_side.effective_item,
                new_counter_side.card_item,
            )
            new_counter_start = _resolve_min_date(
                user,
                new_counter_side.selected_item,
                new_counter_side.effective_item if new_counter_side.card_item else None,
            )
            if new_tx_date < new_counter_start:
                if new_counter_side.selected_item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
                    new_counter_side.selected_item.open_date = new_tx_date
                else:
                    raise HTTPException(
                        status_code=400,
                        detail="Transaction date cannot be earlier than the counterparty start date.",
                    )
        else:
            new_counter_is_moex = False

        if not new_primary_is_moex and not new_counter_is_moex and new_counter is not None:
            if new_primary.currency_code != new_counter.currency_code:
                if data.amount_counterparty is None:
                    raise HTTPException(
                        status_code=400,
                        detail="amount_counterparty is required for cross-currency transfer",
                    )
                amount_counterparty = data.amount_counterparty
            else:
                if data.amount_counterparty is None:
                    amount_counterparty = data.amount_primary_minor
                elif data.amount_counterparty != data.amount_primary_minor:
                    raise HTTPException(
                        status_code=400,
                        detail="amount_counterparty must match amount_rub for same-currency transfer",
                    )
                else:
                    amount_counterparty = data.amount_counterparty
        else:
            amount_counterparty = data.amount_counterparty
    else:
        if data.counterparty_item_id is not None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_item_id is only allowed for TRANSFER",
            )
        if data.counterparty_quantity_lots is not None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_quantity_lots is only allowed for TRANSFER",
            )

    wall = as_wall_clock(data.transaction_date)
    try:
        tx_timezone = resolve_timezone_name(data.timezone, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    new_due = data.transaction_type == "ACTUAL" and is_occurred(wall, tx_timezone)

    old_primary_is_crypto = is_crypto_item(old_primary)
    old_counter_is_crypto = is_crypto_item(old_counter) if old_counter else False

    deltas: dict[int, int] = {}
    lot_deltas: dict[int, int] = {}
    units_deltas: dict[int, float] = {}

    def add_delta(item_id: int, delta: int) -> None:
        if delta == 0:
            return
        deltas[item_id] = deltas.get(item_id, 0) + delta

    def add_lot_delta(item_id: int, delta: int) -> None:
        if delta == 0:
            return
        lot_deltas[item_id] = lot_deltas.get(item_id, 0) + delta

    def add_units_delta(item_id: int, delta: float) -> None:
        if delta == 0:
            return
        units_deltas[item_id] = units_deltas.get(item_id, 0.0) + delta

    if tx.transaction_type == "ACTUAL" and tx.balance_applied:
        old_amt = tx.amount_primary_minor
        old_counter_amt = (
            tx.amount_counterparty if tx.amount_counterparty is not None else old_amt
        )

        if tx.direction == "INCOME":
            if old_primary_is_moex:
                add_lot_delta(old_primary.id, -(tx.primary_quantity_lots or 0))
            elif old_primary_is_crypto and tx.primary_quantity_units is not None:
                add_units_delta(old_primary.id, -(float(tx.primary_quantity_units or 0)))
            else:
                add_delta(old_primary.id, -old_amt)
        elif tx.direction == "EXPENSE":
            if old_primary_is_moex:
                add_lot_delta(old_primary.id, tx.primary_quantity_lots or 0)
            elif old_primary_is_crypto and tx.primary_quantity_units is not None:
                add_units_delta(old_primary.id, float(tx.primary_quantity_units or 0))
            else:
                add_delta(old_primary.id, old_amt)
        elif tx.direction == "TRANSFER":
            if not old_counter:
                raise HTTPException(status_code=400, detail="Counterparty item not found")
            # Revert: subtract what was applied (same swap as create/rollback)
            old_primary_is_settlement = old_primary.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
            old_counter_is_settlement = old_counter.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
            if old_primary_is_settlement and not old_counter_is_settlement:
                old_amt_primary = old_counter_amt
                old_amt_counter = old_amt
            elif old_counter_is_settlement and not old_primary_is_settlement:
                old_amt_primary = old_amt
                old_amt_counter = old_counter_amt
            else:
                old_amt_primary = old_amt
                old_amt_counter = old_counter_amt
            if old_primary_is_moex:
                add_lot_delta(old_primary.id, tx.primary_quantity_lots or 0)
            elif old_primary_is_crypto and tx.primary_quantity_units is not None:
                add_units_delta(old_primary.id, float(tx.primary_quantity_units or 0))
            if tracks_money_balance(old_primary):
                old_primary_delta = transfer_delta(old_primary.kind, True, old_amt_primary)
                add_delta(old_primary.id, -old_primary_delta)
            if old_counter_is_moex:
                add_lot_delta(old_counter.id, -(tx.counterparty_quantity_lots or 0))
            elif old_counter_is_crypto and tx.counterparty_quantity_units is not None:
                add_units_delta(old_counter.id, -float(tx.counterparty_quantity_units or 0))
            if tracks_money_balance(old_counter):
                old_counter_delta = transfer_delta(old_counter.kind, False, old_amt_counter)
                add_delta(old_counter.id, -old_counter_delta)

    if new_due:
        new_amt = data.amount_primary_minor
        new_counter_amt = (
            amount_counterparty if amount_counterparty is not None else new_amt
        )

        if data.direction == "INCOME":
            if new_primary_is_moex:
                add_lot_delta(new_primary.id, data.primary_quantity_lots or 0)
            elif new_primary_is_crypto and data.primary_quantity_units is not None:
                add_units_delta(new_primary.id, float(data.primary_quantity_units or 0))
            else:
                add_delta(new_primary.id, new_amt)
        elif data.direction == "EXPENSE":
            if new_primary_is_moex:
                add_lot_delta(new_primary.id, -(data.primary_quantity_lots or 0))
            elif new_primary_is_crypto and data.primary_quantity_units is not None:
                add_units_delta(new_primary.id, -float(data.primary_quantity_units or 0))
            else:
                add_delta(new_primary.id, -new_amt)
        elif data.direction == "TRANSFER":
            if not new_counter:
                raise HTTPException(status_code=400, detail="Counterparty item not found")
            new_primary_is_settlement = new_primary.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
            new_counter_is_settlement = new_counter.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
            if new_primary_is_settlement and not new_counter_is_settlement:
                new_amt_primary = amount_counterparty if amount_counterparty is not None else new_amt
                new_amt_counter = new_amt
            elif new_counter_is_settlement and not new_primary_is_settlement:
                new_amt_primary = new_amt
                new_amt_counter = amount_counterparty if amount_counterparty is not None else new_amt
            else:
                new_amt_primary = new_amt
                new_amt_counter = new_counter_amt
            if new_primary_is_moex:
                add_lot_delta(new_primary.id, -(data.primary_quantity_lots or 0))
            elif new_primary_is_crypto and data.primary_quantity_units is not None:
                add_units_delta(new_primary.id, -float(data.primary_quantity_units or 0))
            if tracks_money_balance(new_primary):
                new_primary_delta = transfer_delta(new_primary.kind, True, new_amt_primary)
                add_delta(new_primary.id, new_primary_delta)
            if new_counter_is_moex:
                add_lot_delta(new_counter.id, data.counterparty_quantity_lots or 0)
            elif is_crypto_item(new_counter) and data.counterparty_quantity_units is not None:
                add_units_delta(new_counter.id, float(data.counterparty_quantity_units or 0))
            if tracks_money_balance(new_counter):
                new_counter_delta = transfer_delta(new_counter.kind, False, new_amt_counter)
                add_delta(new_counter.id, new_counter_delta)

    items_by_id = {
        item.id: item
        for item in [old_primary, old_counter, new_primary, new_counter]
        if item is not None
    }

    for item_id, delta in deltas.items():
        item = items_by_id.get(item_id)
        if not item:
            raise HTTPException(status_code=400, detail="Item not found")
        min_balance = get_min_balance(item)
        balance = getattr(item, "current_balance_minor", item.current_value_rub)
        if balance + delta < min_balance:
            detail = "Cannot update: would make balance negative. Update later transactions first."
            if min_balance < 0:
                detail = "Cannot update: would exceed credit limit. Update later transactions first."
            raise HTTPException(
                status_code=409,
                detail=detail,
            )

    for item_id, delta in lot_deltas.items():
        item = items_by_id.get(item_id)
        if not item:
            raise HTTPException(status_code=400, detail="Item not found")
        current = item.position_lots or 0
        if current + delta < 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot update: would make position negative. Update later transactions first.",
            )

    for item_id, delta in units_deltas.items():
        item = items_by_id.get(item_id)
        if not item:
            raise HTTPException(status_code=400, detail="Item not found")
        current = float(item.quantity_units or 0)
        if current + delta < 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot update: would make quantity negative. Update later transactions first.",
            )

    for item_id, delta in deltas.items():
        it = items_by_id[item_id]
        it.current_balance_minor += delta
        if (it.currency_code or "RUB").upper() == "RUB":
            it.current_value_rub = it.current_balance_minor

    for item_id, delta in lot_deltas.items():
        item = items_by_id[item_id]
        item.position_lots = (item.position_lots or 0) + delta

    for item_id, delta in units_deltas.items():
        item = items_by_id[item_id]
        item.quantity_units = float(item.quantity_units or 0) + delta

    category = resolve_category_or_400(db, user, data.category_id)

    tx.transaction_date = wall
    tx.timezone = tx_timezone
    tx.balance_applied = new_due
    tx.primary_item_id = new_primary.id
    tx.primary_card_item_id = (
        new_primary_side.card_item.id if new_primary_side.card_item else None
    )
    tx.counterparty_item_id = (
        (new_counter.id if new_counter else None) if data.direction == "TRANSFER" else None
    )
    tx.counterparty_card_item_id = (
        (
            new_counter_side.card_item.id
            if new_counter_side and new_counter_side.card_item
            else None
        )
        if data.direction == "TRANSFER"
        else None
    )
    tx.counterparty_id = None if data.direction == "TRANSFER" else data.counterparty_id
    tx.amount_primary_minor = data.amount_primary_minor
    tx.amount_counterparty = amount_counterparty if data.direction == "TRANSFER" else None
    if data.primary_quantity_lots is not None or tx.asset_link_type not in ("ASSET_PURCHASE", "ASSET_SALE"):
        tx.primary_quantity_lots = data.primary_quantity_lots
    if data.primary_quantity_units is not None or tx.asset_link_type not in ("ASSET_PURCHASE", "ASSET_SALE"):
        tx.primary_quantity_units = data.primary_quantity_units
    tx.counterparty_quantity_lots = data.counterparty_quantity_lots if data.direction == "TRANSFER" else None
    tx.counterparty_quantity_units = data.counterparty_quantity_units if data.direction == "TRANSFER" else None
    tx.direction = data.direction
    tx.transaction_type = data.transaction_type
    if data.status is not None and data.status != tx.status:
        if data.status == "SKIPPED":
            if tx.transaction_type != "PLANNED":
                raise HTTPException(
                    status_code=400,
                    detail="Only PLANNED transactions can be SKIPPED",
                )
            if _find_realizing_actual_id(db, user, tx.id) is not None:
                raise HTTPException(
                    status_code=400,
                    detail="Unlink the ACTUAL before skipping the planned transaction",
                )
            if tx.status == "REALIZED":
                raise HTTPException(
                    status_code=400,
                    detail="Cannot skip a realized planned transaction",
                )
        elif tx.status == "SKIPPED" and data.status in ("CONFIRMED", "UNCONFIRMED"):
            pass  # unskip
        elif tx.transaction_type == "PLANNED" and data.status == "REALIZED":
            if _find_realizing_actual_id(db, user, tx.id) is None:
                raise HTTPException(
                    status_code=400,
                    detail="Planned transaction can be REALIZED only via a linked ACTUAL",
                )
        elif (
            tx.transaction_type == "PLANNED"
            and data.status != "REALIZED"
            and _find_realizing_actual_id(db, user, tx.id) is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="Unlink the ACTUAL before changing realized planned status",
            )
        tx.status = data.status
    tx.category_id = category.id if category else None
    tx.comment = data.comment
    tx.related_item_id = None if data.direction == "TRANSFER" else data.related_item_id
    tx.asset_link_type = data.asset_link_type
    if data.parent_transaction_id is not None:
        tx.parent_transaction_id = data.parent_transaction_id
    if data.plan_id is not None or "plan_id" in getattr(data, "model_fields_set", set()):
        if data.plan_id is not None:
            plan = (
                db.query(Plan)
                .filter(
                    Plan.id == data.plan_id,
                    Plan.user_id == user.id,
                    Plan.deleted_at.is_(None),
                    Plan.closed_at.is_(None),
                )
                .first()
            )
            if not plan:
                raise HTTPException(status_code=400, detail="Invalid plan_id")
            ensure_plan_direction_compatible(plan, data.direction)
        tx.plan_id = data.plan_id
        # Части разбиения (в т.ч. перевод основного долга) остаются в том же плане.
        if tx.is_split_parent:
            children = (
                db.query(Transaction)
                .filter(
                    Transaction.user_id == user.id,
                    Transaction.parent_transaction_id == tx.id,
                    Transaction.deleted_at.is_(None),
                )
                .all()
            )
            for child in children:
                if data.plan_id is not None:
                    ensure_plan_direction_compatible(plan, child.direction)
                child.plan_id = data.plan_id
    elif tx.plan_id is not None:
        linked_plan = (
            db.query(Plan)
            .filter(Plan.id == tx.plan_id, Plan.user_id == user.id, Plan.deleted_at.is_(None))
            .first()
        )
        if linked_plan:
            ensure_plan_direction_compatible(linked_plan, data.direction)

    if data.realizes_planned_id is not None or "realizes_planned_id" in getattr(
        data, "model_fields_set", set()
    ):
        previous_planned_id = tx.realizes_planned_id
        if data.realizes_planned_id is None:
            if previous_planned_id is not None:
                _clear_actual_realize_link(db, user, tx)
        else:
            if tx.transaction_type != "ACTUAL":
                raise HTTPException(
                    status_code=400,
                    detail="Only ACTUAL transactions can realize a planned one",
                )
            planned = (
                db.query(Transaction)
                .filter(
                    Transaction.id == data.realizes_planned_id,
                    Transaction.user_id == user.id,
                    Transaction.deleted_at.is_(None),
                )
                .with_for_update()
                .first()
            )
            if not planned or planned.transaction_type != "PLANNED":
                raise HTTPException(status_code=400, detail="Invalid realizes_planned_id")
            _ensure_realize_directions_compatible(tx.direction, planned.direction)
            _ensure_planned_available_for_realize(
                db, user, planned, except_tx_id=tx.id
            )
            if (
                previous_planned_id is not None
                and previous_planned_id != planned.id
            ):
                tx.realizes_planned_id = None
                _revert_planned_status_if_unlinked(
                    db, user, previous_planned_id, except_tx_id=tx.id
                )
            tx.realizes_planned_id = planned.id
            if tx.plan_id is None and planned.plan_id is not None:
                linked_plan = (
                    db.query(Plan)
                    .filter(
                        Plan.id == planned.plan_id,
                        Plan.user_id == user.id,
                        Plan.deleted_at.is_(None),
                    )
                    .first()
                )
                if linked_plan:
                    ensure_plan_direction_compatible(linked_plan, tx.direction)
                tx.plan_id = planned.plan_id
            planned.status = "REALIZED"
            db.add(planned)

    for item in items_by_id.values():
        if item and item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
            update_settlements_item_closed_status(db, item)

    from actualization import mark_instrument_actualized_from_tx

    mark_instrument_actualized_from_tx(tx.primary_item, tx.transaction_type)
    if tx.counterparty_item is not None:
        mark_instrument_actualized_from_tx(tx.counterparty_item, tx.transaction_type)

    db.commit()
    db.refresh(tx)
    return _to_transaction_out(db, user, tx)


@router.patch("/{tx_id}", response_model=TransactionOut)
def update_transaction(
    tx_id: int,
    data: TransactionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return _update_transaction_impl(db, user, tx_id, data)



def _rollback_transaction_balance(db: Session, user: User, tx: Transaction) -> None:
    """Reverse the balance impact of an ACTUAL transaction (without setting deleted_at)."""
    if tx.transaction_type != "ACTUAL" or not tx.balance_applied:
        return
    primary = (
        db.query(Item)
        .filter(Item.id == tx.primary_item_id, Item.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not primary:
        raise HTTPException(status_code=400, detail="Primary item not found")
    counter = None
    if tx.direction == "TRANSFER" and tx.counterparty_item_id:
        counter = (
            db.query(Item)
            .filter(Item.id == tx.counterparty_item_id, Item.user_id == user.id)
            .with_for_update()
            .first()
        )
        if not counter:
            raise HTTPException(status_code=400, detail="Counterparty item not found")
    primary_is_moex = is_moex_item(primary)
    counter_is_moex = is_moex_item(counter) if counter else False
    primary_is_crypto = is_crypto_item(primary)
    counter_is_crypto = is_crypto_item(counter) if counter else False

    amt = tx.amount_primary_minor
    amt_counterparty = tx.amount_counterparty or amt

    if tx.direction == "INCOME":
        if primary_is_moex:
            _apply_position_delta(primary, -(tx.primary_quantity_lots or 0), tx.transaction_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, -(float(tx.primary_quantity_units or 0)), tx.transaction_date)
        else:
            primary.current_balance_minor -= amt
            if (primary.currency_code or "RUB").upper() == "RUB":
                primary.current_value_rub = primary.current_balance_minor
    elif tx.direction == "EXPENSE":
        if primary_is_moex:
            _apply_position_delta(primary, tx.primary_quantity_lots or 0, tx.transaction_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, float(tx.primary_quantity_units or 0), tx.transaction_date)
        else:
            primary.current_balance_minor += amt
            if (primary.currency_code or "RUB").upper() == "RUB":
                primary.current_value_rub = primary.current_balance_minor
    elif tx.direction == "TRANSFER" and counter:
        primary_is_settlement = primary.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
        counter_is_settlement = counter.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
        if primary_is_settlement and not counter_is_settlement:
            amt_primary = amt_counterparty
            amt_counter = amt
        elif counter_is_settlement and not primary_is_settlement:
            amt_primary = amt
            amt_counter = amt_counterparty
        else:
            amt_primary = amt
            amt_counter = amt_counterparty
        if primary_is_moex:
            _apply_position_delta(primary, tx.primary_quantity_lots or 0, tx.transaction_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, float(tx.primary_quantity_units or 0), tx.transaction_date)
        elif tracks_money_balance(primary):
            primary_delta = -transfer_delta(primary.kind, True, amt_primary)
            primary.current_balance_minor += primary_delta
            if (primary.currency_code or "RUB").upper() == "RUB":
                primary.current_value_rub = primary.current_balance_minor
        if counter_is_moex:
            _apply_position_delta(counter, -(tx.counterparty_quantity_lots or 0), tx.transaction_date)
        elif counter_is_crypto and tx.counterparty_quantity_units is not None:
            _apply_quantity_units_delta(counter, -float(tx.counterparty_quantity_units or 0), tx.transaction_date)
        elif tracks_money_balance(counter):
            counter_delta = -transfer_delta(counter.kind, False, amt_counter)
            counter.current_balance_minor += counter_delta
            if (counter.currency_code or "RUB").upper() == "RUB":
                counter.current_value_rub = counter.current_balance_minor

    if tx.related_item_id:
        related_item = db.query(Item).filter(Item.id == tx.related_item_id, Item.user_id == user.id).with_for_update().first()
        if related_item and tx.primary_quantity_lots is not None and is_moex_item(related_item):
            if tx.direction == "EXPENSE":
                _apply_position_delta(related_item, -(tx.primary_quantity_lots or 0), tx.transaction_date)
            elif tx.direction == "INCOME":
                _apply_position_delta(related_item, tx.primary_quantity_lots or 0, tx.transaction_date)
        if related_item and tx.primary_quantity_units is not None and is_crypto_item(related_item):
            if tx.direction == "EXPENSE":
                _apply_quantity_units_delta(related_item, -(float(tx.primary_quantity_units or 0)), tx.transaction_date)
            elif tx.direction == "INCOME":
                _apply_quantity_units_delta(related_item, float(tx.primary_quantity_units or 0), tx.transaction_date)

    update_settlements_item_closed_status(db, primary)
    if counter:
        update_settlements_item_closed_status(db, counter)


def _apply_transaction_balance(db: Session, user: User, tx: Transaction) -> None:
    """Apply the balance impact of an ACTUAL transaction (tx already has all fields set)."""
    if tx.transaction_type != "ACTUAL":
        return
    primary = (
        db.query(Item)
        .filter(Item.id == tx.primary_item_id, Item.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not primary:
        raise HTTPException(status_code=400, detail="Primary item not found")
    counter = None
    if tx.direction == "TRANSFER" and tx.counterparty_item_id:
        counter = (
            db.query(Item)
            .filter(Item.id == tx.counterparty_item_id, Item.user_id == user.id)
            .with_for_update()
            .first()
        )
        if not counter:
            raise HTTPException(status_code=400, detail="Counterparty item not found")
    primary_is_moex = is_moex_item(primary)
    counter_is_moex = is_moex_item(counter) if counter else False
    primary_is_crypto = is_crypto_item(primary)
    counter_is_crypto = is_crypto_item(counter) if counter else False

    amt = tx.amount_primary_minor
    amt_counterparty = tx.amount_counterparty or amt

    if tx.direction == "INCOME":
        if primary_is_moex:
            _apply_position_delta(primary, tx.primary_quantity_lots or 0, tx.transaction_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, float(tx.primary_quantity_units or 0), tx.transaction_date)
        else:
            primary.current_balance_minor += amt
            if (primary.currency_code or "RUB").upper() == "RUB":
                primary.current_value_rub = primary.current_balance_minor
    elif tx.direction == "EXPENSE":
        if primary_is_moex:
            _apply_position_delta(primary, -(tx.primary_quantity_lots or 0), tx.transaction_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, -float(tx.primary_quantity_units or 0), tx.transaction_date)
        else:
            next_balance = primary.current_balance_minor - amt
            if next_balance < get_min_balance(primary):
                raise HTTPException(
                    status_code=400,
                    detail=balance_violation_detail(primary, amt, tx.transaction_date),
                )
            primary.current_balance_minor = next_balance
            if (primary.currency_code or "RUB").upper() == "RUB":
                primary.current_value_rub = primary.current_balance_minor
    elif tx.direction == "TRANSFER" and counter:
        primary_is_settlement = primary.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
        counter_is_settlement = counter.type_code == COUNTERPARTY_SETTLEMENTS_TYPE
        if primary_is_settlement and not counter_is_settlement:
            amt_primary = amt_counterparty
            amt_counter = amt
        elif counter_is_settlement and not primary_is_settlement:
            amt_primary = amt
            amt_counter = amt_counterparty
        else:
            amt_primary = amt
            amt_counter = amt_counterparty
        if primary_is_moex:
            _apply_position_delta(primary, -(tx.primary_quantity_lots or 0), tx.transaction_date)
        elif primary_is_crypto and tx.primary_quantity_units is not None:
            _apply_quantity_units_delta(primary, -(float(tx.primary_quantity_units or 0)), tx.transaction_date)
        elif tracks_money_balance(primary):
            primary_delta = transfer_delta(primary.kind, True, amt_primary)
            primary.current_balance_minor += primary_delta
            if (primary.currency_code or "RUB").upper() == "RUB":
                primary.current_value_rub = primary.current_balance_minor
        if counter_is_moex:
            _apply_position_delta(counter, tx.counterparty_quantity_lots or 0, tx.transaction_date)
        elif counter_is_crypto and tx.counterparty_quantity_units is not None:
            _apply_quantity_units_delta(counter, float(tx.counterparty_quantity_units or 0), tx.transaction_date)
        elif tracks_money_balance(counter):
            counter_delta = transfer_delta(counter.kind, False, amt_counter)
            counter.current_balance_minor += counter_delta
            if (counter.currency_code or "RUB").upper() == "RUB":
                counter.current_value_rub = counter.current_balance_minor

    if tx.related_item_id:
        related_item = db.query(Item).filter(Item.id == tx.related_item_id, Item.user_id == user.id).with_for_update().first()
        if related_item and tx.primary_quantity_lots is not None and is_moex_item(related_item):
            if tx.direction == "EXPENSE":
                _apply_position_delta(related_item, tx.primary_quantity_lots or 0, tx.transaction_date)
            elif tx.direction == "INCOME":
                _apply_position_delta(related_item, -(tx.primary_quantity_lots or 0), tx.transaction_date)
        if related_item and tx.primary_quantity_units is not None and is_crypto_item(related_item):
            if tx.direction == "EXPENSE":
                _apply_quantity_units_delta(related_item, float(tx.primary_quantity_units or 0), tx.transaction_date)
            elif tx.direction == "INCOME":
                _apply_quantity_units_delta(related_item, -(float(tx.primary_quantity_units or 0)), tx.transaction_date)

    update_settlements_item_closed_status(db, primary)
    if counter:
        update_settlements_item_closed_status(db, counter)


def _apply_transaction_soft_delete(db: Session, user: User, tx: Transaction) -> None:
    if tx.deleted_at is not None:
        return
    _rollback_transaction_balance(db, user, tx)
    tx.balance_applied = False
    # Unique на realizes_planned_id включает soft-deleted — связь надо снять.
    _clear_actual_realize_link(db, user, tx)
    tx.deleted_at = datetime.now(timezone.utc)


def _apply_transaction_restore(
    db: Session,
    user: User,
    tx: Transaction,
    *,
    restore_split_children: bool = True,
) -> None:
    """Снять soft-delete и вернуть влияние ACTUAL на остатки (если дата уже наступила)."""
    if tx.deleted_at is None:
        return

    if tx.parent_transaction_id is not None:
        parent = (
            db.query(Transaction)
            .filter(
                Transaction.id == tx.parent_transaction_id,
                Transaction.user_id == user.id,
            )
            .with_for_update()
            .first()
        )
        if (
            parent is not None
            and parent.deleted_at is None
            and not parent.is_split_parent
        ):
            _rollback_transaction_balance(db, user, parent)
            parent.balance_applied = False
            parent.is_split_parent = True

    apply_balance = (
        tx.transaction_type == "ACTUAL"
        and not tx.is_split_parent
        and is_occurred(tx.transaction_date, tx.timezone)
    )
    if apply_balance:
        _apply_transaction_balance(db, user, tx)
        tx.balance_applied = True
    else:
        tx.balance_applied = False
    tx.deleted_at = None

    if restore_split_children and tx.is_split_parent:
        children = (
            db.query(Transaction)
            .filter(
                Transaction.parent_transaction_id == tx.id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.isnot(None),
            )
            .with_for_update()
            .all()
        )
        for child in children:
            _apply_transaction_restore(
                db, user, child, restore_split_children=False
            )


def purge_card_transactions(db: Session, user: User, card_item_id: int) -> int:
    txs = (
        db.query(Transaction)
        .filter(Transaction.user_id == user.id)
        .filter(Transaction.deleted_at.is_(None))
        .filter(
            or_(
                Transaction.primary_item_id == card_item_id,
                Transaction.counterparty_item_id == card_item_id,
                Transaction.primary_card_item_id == card_item_id,
                Transaction.counterparty_card_item_id == card_item_id,
            )
        )
        .order_by(
            Transaction.transaction_date.desc(),
            Transaction.created_at.desc(),
            Transaction.id.desc(),
        )
        .with_for_update()
        .all()
    )
    for tx in txs:
        _apply_transaction_soft_delete(db, user, tx)
    return len(txs)


@router.patch("/{tx_id}/status", response_model=TransactionOut)
def update_transaction_status(
    tx_id: int,
    data: TransactionStatusUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot update deleted transaction")

    if tx.status != data.status:
        if data.status == "SKIPPED":
            if tx.transaction_type != "PLANNED":
                raise HTTPException(
                    status_code=400,
                    detail="Only PLANNED transactions can be SKIPPED",
                )
            return _to_transaction_out(
                db, user, skip_planned_transaction_impl(db, user, tx.id)
            )
        if tx.status == "SKIPPED" and data.status in ("CONFIRMED", "UNCONFIRMED"):
            return _to_transaction_out(
                db, user, unskip_planned_transaction_impl(db, user, tx.id)
            )
        if tx.transaction_type == "PLANNED" and data.status == "REALIZED":
            # REALIZED только через связь 1:1 с ACTUAL (realizes_planned_id).
            if _find_realizing_actual_id(db, user, tx.id) is None:
                raise HTTPException(
                    status_code=400,
                    detail="Planned transaction can be REALIZED only via a linked ACTUAL",
                )
        if (
            tx.transaction_type == "PLANNED"
            and data.status != "REALIZED"
            and _find_realizing_actual_id(db, user, tx.id) is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="Unlink the ACTUAL before changing realized planned status",
            )
        tx.status = data.status
        db.commit()
        db.refresh(tx)
    return _to_transaction_out(db, user, tx)


@router.post("/{tx_id}/skip", response_model=TransactionOut)
def skip_planned_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Закрыть плановую без фактической: SKIPPED, план в отчётах, факт 0."""
    planned = skip_planned_transaction_impl(db, user, tx_id)
    return _to_transaction_out(db, user, planned)


@router.post("/{tx_id}/unskip", response_model=TransactionOut)
def unskip_planned_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Вернуть SKIPPED плановую в открытый план."""
    planned = unskip_planned_transaction_impl(db, user, tx_id)
    return _to_transaction_out(db, user, planned)


@router.post("/{tx_id}/realize", response_model=RealizePlannedOut)
def realize_planned_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Провести плановую транзакцию: создать ACTUAL с балансом и пометить PLANNED как REALIZED."""
    planned = (
        db.query(Transaction)
        .options(selectinload(Transaction.plan))
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not planned:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if planned.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot realize deleted transaction")
    if planned.transaction_type != "PLANNED":
        raise HTTPException(status_code=400, detail="Only PLANNED transactions can be realized")
    _release_deleted_realize_holders(db, user, planned.id)
    existing = _find_realizing_actual_id(db, user, planned.id)
    if existing is not None or planned.status == "REALIZED":
        # После очистки soft-deleted holders статус REALIZED без живой связи — «осиротевший».
        if existing is None and planned.status == "REALIZED":
            planned.status = "UNCONFIRMED"
            db.add(planned)
        else:
            raise HTTPException(
                status_code=400, detail="Planned transaction already has an ACTUAL"
            )

    payload = TransactionCreate(
        transaction_date=planned.transaction_date,
        timezone=planned.timezone,
        primary_item_id=planned.primary_card_item_id or planned.primary_item_id,
        counterparty_item_id=(
            planned.counterparty_card_item_id or planned.counterparty_item_id
            if planned.direction == "TRANSFER"
            else None
        ),
        counterparty_id=planned.counterparty_id,
        amount_primary_minor=planned.amount_primary_minor,
        amount_counterparty=planned.amount_counterparty,
        primary_quantity_lots=planned.primary_quantity_lots,
        counterparty_quantity_lots=planned.counterparty_quantity_lots,
        primary_quantity_units=planned.primary_quantity_units,
        counterparty_quantity_units=planned.counterparty_quantity_units,
        direction=planned.direction,  # type: ignore[arg-type]
        transaction_type="ACTUAL",
        category_id=planned.category_id,
        comment=planned.comment,
        related_item_id=planned.related_item_id,
        asset_link_type=planned.asset_link_type,  # type: ignore[arg-type]
        status="CONFIRMED",
        plan_id=planned.plan_id,
        realizes_planned_id=planned.id,
    )
    actual = _create_transaction_impl(db, user, payload)
    planned.status = "REALIZED"
    db.commit()
    db.refresh(planned)
    db.refresh(actual)
    return RealizePlannedOut(
        planned=TransactionOut.model_validate(planned),
        actual=TransactionOut.model_validate(actual),
    )

def _load_transaction_for_update(
    db: Session, user: User, tx_id: int, *, for_split: bool = False
) -> Transaction:
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx.deleted_at is not None:
        detail = "Cannot split deleted transaction" if for_split else "Cannot edit deleted transaction"
        raise HTTPException(status_code=400, detail=detail)
    return tx


def _split_transaction_impl(
    db: Session,
    user: User,
    tx: Transaction,
    data: TransactionSplitCreate,
    *,
    commit: bool = True,
) -> TransactionSplitOut:
    if tx.transaction_type not in ("ACTUAL", "PLANNED"):
        raise HTTPException(status_code=400, detail="Can only split ACTUAL or PLANNED transactions")
    if tx.parent_transaction_id is not None:
        raise HTTPException(status_code=400, detail="Cannot split a transaction that is already a part")

    parts_sum = sum(p.amount_rub for p in data.parts)
    if parts_sum > tx.amount_primary_minor:
        raise HTTPException(
            status_code=400,
            detail="Sum of parts must not exceed the transaction amount",
        )
    if not data.parts:
        raise HTTPException(status_code=400, detail="At least one part is required")

    _rollback_transaction_balance(db, user, tx)
    tx.is_split_parent = True

    parts_out = []
    for part_data in data.parts:
        category = resolve_category_or_none(db, user, part_data.category_id)
        if part_data.category_id is not None and category is None:
            raise HTTPException(status_code=400, detail=f"Invalid category_id {part_data.category_id}")
        if category is None and tx.direction in ("INCOME", "EXPENSE"):
            scope_filter = "INCOME" if tx.direction == "INCOME" else "EXPENSE"
            default_cat = (
                db.query(Category)
                .filter(
                    Category.archived_at.is_(None),
                    or_(Category.owner_user_id.is_(None), Category.owner_user_id == user.id),
                    or_(Category.scope == scope_filter, Category.scope == "BOTH"),
                )
                .first()
            )
            category = default_cat
        cat_id = category.id if category else None

        amount_counterparty_part = None
        if tx.direction == "TRANSFER" and tx.amount_counterparty is not None and tx.amount_primary_minor:
            amount_counterparty_part = int(round(tx.amount_counterparty * part_data.amount_rub / tx.amount_primary_minor))

        part_lots = None
        part_counterparty_lots = None
        part_units = None
        part_counterparty_units = None
        if tx.amount_primary_minor:
            if tx.primary_quantity_lots is not None:
                part_lots = int(round(tx.primary_quantity_lots * part_data.amount_rub / tx.amount_primary_minor))
            if tx.counterparty_quantity_lots is not None:
                part_counterparty_lots = int(round(tx.counterparty_quantity_lots * part_data.amount_rub / tx.amount_primary_minor))
            if tx.primary_quantity_units is not None:
                part_units = round(float(tx.primary_quantity_units) * part_data.amount_rub / tx.amount_primary_minor, 10)
            if tx.counterparty_quantity_units is not None:
                part_counterparty_units = round(float(tx.counterparty_quantity_units) * part_data.amount_rub / tx.amount_primary_minor, 10)

        part_related_id = tx.related_item_id
        part_link_type = tx.asset_link_type
        if part_data.related_item_id is not None or part_data.asset_link_type is not None:
            if tx.direction == "TRANSFER":
                raise HTTPException(
                    status_code=400,
                    detail="related_item_id is not allowed for TRANSFER",
                )
            if part_data.related_item_id is not None:
                related_part = _load_item(
                    db, user, part_data.related_item_id, True, "related_item"
                )
                part_related_id = related_part.id
            link_type = part_data.asset_link_type or part_link_type
            if link_type is None:
                link_type = "ASSET_EXPENSE" if tx.direction == "EXPENSE" else "ASSET_INCOME"
            allowed_links = (
                {"ASSET_PURCHASE", "ASSET_INVESTMENT", "ASSET_EXPENSE"}
                if tx.direction == "EXPENSE"
                else {"ASSET_SALE", "ASSET_INCOME"}
            )
            if link_type not in allowed_links:
                raise HTTPException(
                    status_code=400,
                    detail=f"asset_link_type {link_type} does not match direction {tx.direction}",
                )
            if part_related_id is None:
                raise HTTPException(
                    status_code=400,
                    detail="related_item_id is required when asset_link_type is set",
                )
            part_link_type = link_type

        part_tx = Transaction(
            user_id=user.id,
            transaction_date=tx.transaction_date,
            timezone=tx.timezone,
            # Плановая часть баланс не двигает. Фактическая — да, как и раньше.
            balance_applied=tx.transaction_type == "ACTUAL",
            source=tx.source,
            # План только у плановых частей: фактические части в метриках плана не дублируем.
            plan_id=tx.plan_id if tx.transaction_type == "PLANNED" else None,
            primary_item_id=tx.primary_item_id,
            primary_card_item_id=tx.primary_card_item_id,
            counterparty_item_id=tx.counterparty_item_id,
            counterparty_card_item_id=tx.counterparty_card_item_id,
            counterparty_id=tx.counterparty_id,
            amount_primary_minor=part_data.amount_rub,
            amount_counterparty=amount_counterparty_part if tx.direction == "TRANSFER" else None,
            primary_quantity_lots=part_lots,
            counterparty_quantity_lots=part_counterparty_lots,
            primary_quantity_units=part_units,
            counterparty_quantity_units=part_counterparty_units,
            direction=tx.direction,
            transaction_type=tx.transaction_type,
            status=tx.status,
            category_id=cat_id,
            comment=part_data.comment if part_data.comment is not None else tx.comment,
            related_item_id=part_related_id,
            asset_link_type=part_link_type,
            parent_transaction_id=tx.id,
        )
        db.add(part_tx)
        db.flush()
        _apply_transaction_balance(db, user, part_tx)
        db.refresh(part_tx)
        parts_out.append(part_tx)

    if commit:
        db.commit()
        db.refresh(tx)
    else:
        db.flush()
        db.refresh(tx)
    return TransactionSplitOut(parent=tx, parts=parts_out)


@router.post("/{tx_id}/split", response_model=TransactionSplitOut)
def split_transaction(
    tx_id: int,
    data: TransactionSplitCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    tx = _load_transaction_for_update(db, user, tx_id, for_split=True)
    return _split_transaction_impl(db, user, tx, data, commit=True)


def _do_unsplit(db: Session, user: User, parent: Transaction) -> None:
    """Unsplit: rollback all parts, soft-delete them, set parent.is_split_parent=False, apply parent balance."""
    children = (
        db.query(Transaction)
        .filter(
            Transaction.parent_transaction_id == parent.id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .with_for_update()
        .all()
    )
    for child in children:
        _rollback_transaction_balance(db, user, child)
        _clear_actual_realize_link(db, user, child)
        child.deleted_at = datetime.now(timezone.utc)
    parent.is_split_parent = False
    _apply_transaction_balance(db, user, parent)


@router.post("/{tx_id}/unsplit", response_model=TransactionOut)
def unsplit_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    parent = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not parent:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if parent.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot unsplit deleted transaction")
    if not parent.is_split_parent:
        raise HTTPException(status_code=400, detail="Transaction is not a split parent")

    children = (
        db.query(Transaction)
        .filter(
            Transaction.parent_transaction_id == parent.id,
            Transaction.deleted_at.is_(None),
        )
        .limit(1)
        .all()
    )
    if not children:
        raise HTTPException(status_code=400, detail="No non-deleted parts to unsplit")

    _do_unsplit(db, user, parent)
    db.commit()
    db.refresh(parent)
    return parent


@router.post("/{tx_id}/restore", response_model=TransactionOut)
def restore_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx.deleted_at is None:
        return _to_transaction_out(db, user, tx)
    _apply_transaction_restore(db, user, tx)
    db.commit()
    db.refresh(tx)
    return _to_transaction_out(db, user, tx)


@router.delete("/{tx_id}")
def delete_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")

    if tx.deleted_at is not None:
        return {"ok": True}

    if tx.is_split_parent:
        children = (
            db.query(Transaction)
            .filter(
                Transaction.parent_transaction_id == tx.id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
            )
            .with_for_update()
            .all()
        )
        for child in children:
            _apply_transaction_soft_delete(db, user, child)
        _clear_actual_realize_link(db, user, tx)
        tx.deleted_at = datetime.now(timezone.utc)
    else:
        parent_id = tx.parent_transaction_id
        _apply_transaction_soft_delete(db, user, tx)
    parent_id = tx.parent_transaction_id
    db.commit()

    if parent_id is not None:
        remaining_parts = (
            db.query(Transaction)
            .filter(
                Transaction.parent_transaction_id == parent_id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
            )
            .count()
        )
        if remaining_parts == 0:
            parent = (
                db.query(Transaction)
                .filter(Transaction.id == parent_id, Transaction.user_id == user.id)
                .with_for_update()
                .first()
            )
            if parent and parent.is_split_parent:
                _do_unsplit(db, user, parent)
                db.commit()

    return {"ok": True}
