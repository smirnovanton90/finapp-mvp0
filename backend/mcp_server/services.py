"""Shared AI/MCP services over existing Finatic queries and create path."""

from __future__ import annotations

from datetime import date, datetime, time, timezone
from decimal import Decimal
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from market_utils import is_crypto_item, is_crypto_type, is_moex_item, is_moex_type
from models import (
    Category,
    Counterparty,
    Currency,
    Goal,
    Item,
    ItemBalanceCheckpoint,
    ItemMarketValue,
    Plan,
    Transaction,
    User,
    UserCategoryState,
)
from schemas import (
    BalanceCheckpointCreate,
    BalanceCheckpointUpdate,
    CategoryCreate,
    CategoryIconUpdate,
    CategoryScopeUpdate,
    CategorySynonymsAdd,
    CategorySynonymsUpdate,
    CategoryVisibilityUpdate,
    CounterpartyCreate,
    CounterpartyUpdate,
    GoalCreate,
    ItemCloseRequest,
    ItemCreate,
    ItemMarketValueCreate,
    ItemSynonymsAdd,
    TransactionCreate,
    TransactionDebtsCreate,
    TransactionSplitCreate,
    TransactionSplitPartCreate,
    TransactionTheyPaidForMeCreate,
)
from transactions import (
    _create_transaction_impl,
    _find_realizing_actual_id,
    _split_transaction_impl,
    _update_transaction_impl,
    _apply_transaction_soft_delete,
    _clear_actual_realize_link,
    _do_unsplit,
    create_debts_transaction,
    create_they_paid_for_me_transaction,
    skip_planned_transaction_impl,
    unskip_planned_transaction_impl,
)

AI_MCP_IMPORT_SOURCE = "AI_MCP_IMPORT"
# Единый маркер для сущностей (активы, контрагенты, категории, цели, КТ), созданных через AI/MCP.
AI_ENTITY_SOURCE = "AI"
AI_CHECKPOINT_SOURCE = AI_ENTITY_SOURCE
SETTLEMENT_TYPE = "counterparty_settlements"
CREDIT_LIABILITY_TYPES = {
    "consumer_loan",
    "mortgage",
    "car_loan",
    "education_loan",
    "installment",
    "microloan",
}
BULK_MAX = 200
BULK_SAFE_PATCH_FIELDS = {"comment", "comment_find", "comment_replace", "category_id", "counterparty_id", "status"}

ACCOUNT_TYPE_CODES = {
    "bank_account",
    "bank_card",
    "deposit",
    "savings_account",
    "brokerage",
    "e_wallet",
    "cash",
    "consumer_loan",
    "mortgage",
    "car_loan",
    "education_loan",
    "installment",
    "microloan",
    "npf",
    "investment_life_insurance",
}


PROVIDER_LABELS = {
    "TBANK_INVEST": "Т-Инвестиции",
}

ITEM_TYPE_LABELS: dict[str, str] = {
    "cash": "Наличные",
    "bank_account": "Банковский счёт",
    "bank_card": "Банковская карта",
    "bank_card_debit": "Банковская карта (дебетовая)",
    "bank_card_credit": "Банковская карта (кредитная)",
    "savings_account": "Накопительный счет",
    "e_wallet": "Электронный кошелек",
    "brokerage": "Брокерский счёт",
    "deposit": "Вклад",
    "securities": "Акции",
    "bonds": "Облигации",
    "etf": "ETF",
    "bpif": "БПИФ",
    "pif": "ПИФ",
    "iis": "ИИС",
    "precious_metals": "Драгоценные металлы",
    "crypto": "Криптовалюта",
    "loan_to_third_party": "Предоставленные займы третьим лицам",
    "third_party_receivables": "Долги третьих лиц",
    "counterparty_settlements": "Взаиморасчёты",
    "real_estate": "Квартира",
    "townhouse": "Дом / таунхаус",
    "land_plot": "Земельный участок",
    "garage": "Гараж / машиноместо",
    "commercial_real_estate": "Коммерческая недвижимость",
    "real_estate_share": "Доля в недвижимости",
    "car": "Автомобиль",
    "motorcycle": "Мотоцикл",
    "boat": "Катер / лодка",
    "trailer": "Прицеп",
    "special_vehicle": "Спецтехника",
    "air_transport": "Воздушный транспорт",
    "jewelry": "Драгоценности",
    "electronics": "Техника и электроника",
    "art": "Ценные предметы искусства",
    "collectibles": "Коллекционные вещи",
    "other_valuables": "Прочие ценные вещи",
    "npf": "НПФ",
    "investment_life_insurance": "ИСЖ",
    "business_share": "Доля в бизнесе",
    "sole_proprietor": "ИП (оценка бизнеса)",
    "other_asset": "Прочие активы",
    "credit_card_debt": "Задолженность по кредитной карте",
    "consumer_loan": "Потребительский кредит",
    "mortgage": "Ипотека",
    "car_loan": "Автокредит",
    "education_loan": "Образовательный кредит",
    "installment": "Рассрочка",
    "microloan": "МФО",
    "private_loan": "Полученные займы от третьих лиц",
    "third_party_payables": "Долги третьим лицам",
    "tax_debt": "Налоги и обязательные платежи",
    "other_liability": "Прочие обязательства",
}


def _institution_name(item: Item, broker_provider_by_item: dict[int, str] | None = None) -> str | None:
    """Bank/broker name: item counterparty first, else linked integration provider."""
    cp = getattr(item, "counterparty", None)
    if cp is not None and (cp.name or "").strip():
        return cp.name.strip()
    if broker_provider_by_item:
        provider = broker_provider_by_item.get(item.id)
        if provider:
            return PROVIDER_LABELS.get(provider, provider)
    return None


def _balance_with_fx(
    db: Session, item: Item, as_of_date: date
) -> dict[str, Any]:
    """Balance fields with live FX (same semantics as items API).

    Lazy-import main helpers to avoid circular import at module load.
    current_balance_minor — minor units of currency_code
    current_value_rub — RUB kopecks equivalent
    fx_rate_to_rub — RUB per 1 unit of currency_code (None if rate missing)
    fx_rate_at — ISO date of the FX rate used
    """
    # Import after app boot: main mounts mcp_server at import time.
    from main import _convert_amount_between_currencies, _get_fx_rate_for_date
    from models import FxRate

    balance_minor = int(item.current_balance_minor or 0)
    currency = (item.currency_code or "RUB").upper()
    if currency == "RUB":
        return {
            "current_balance_minor": balance_minor,
            "current_value_rub": balance_minor,
            "fx_rate_to_rub": 1.0,
            "fx_rate_at": as_of_date.isoformat(),
        }

    rate = _get_fx_rate_for_date(as_of_date, currency, db)
    value_rub = _convert_amount_between_currencies(
        balance_minor, currency, "RUB", as_of_date, db
    )
    if value_rub is None:
        value_rub = 0
    rate_at: date | None = None
    if rate is not None and rate > 0:
        rate_at = db.execute(
            select(FxRate.rate_date)
            .where(
                FxRate.char_code == currency,
                FxRate.rate_date <= as_of_date,
                FxRate.rate > 0,
            )
            .order_by(FxRate.rate_date.desc())
            .limit(1)
        ).scalar()
        if rate_at is None:
            rate_at = as_of_date

    return {
        "current_balance_minor": balance_minor,
        "current_value_rub": int(value_rub),
        "fx_rate_to_rub": float(rate) if rate is not None and rate > 0 else None,
        "fx_rate_at": rate_at.isoformat() if rate_at else None,
    }


def _is_instrument_item(item: Item) -> bool:
    return (
        is_moex_item(item)
        or is_crypto_item(item)
        or is_moex_type(item.type_code)
        or is_crypto_type(item.type_code)
    )


def _item_brief(
    item: Item,
    *,
    db: Session | None = None,
    as_of_date: date | None = None,
    broker_provider_by_item: dict[int, str] | None = None,
    include_balance: bool = True,
) -> dict[str, Any]:
    is_instrument = _is_instrument_item(item)
    if item.type_code == SETTLEMENT_TYPE:
        role = "settlement"
    elif item.type_code in CREDIT_LIABILITY_TYPES:
        role = "credit_liability"
    elif is_instrument:
        role = "instrument"
    elif item.kind == "LIABILITY":
        role = "liability"
    elif item.type_code in ACCOUNT_TYPE_CODES:
        role = "cash_account"
    else:
        role = "other"
    brief: dict[str, Any] = {
        "id": item.id,
        "name": item.name,
        "kind": item.kind,
        "type_code": item.type_code,
        "role": role,
        "is_instrument": is_instrument,
        "currency_code": item.currency_code,
        "card_last4": item.card_last4,
        "account_last7": item.account_last7,
        "synonyms": item.synonyms or [],
        "institution_name": _institution_name(item, broker_provider_by_item),
        "counterparty_id": item.counterparty_id,
        "instrument_id": item.instrument_id,
        "instrument_board_id": item.instrument_board_id,
        "closed_at": item.closed_at.isoformat() if item.closed_at else None,
        "archived_at": item.archived_at.isoformat() if item.archived_at else None,
        "source": getattr(item, "source", None) or "MANUAL",
        "actualization_frequency": getattr(item, "actualization_frequency", None) or "MONTHLY",
        "last_actualized_at": (
            item.last_actualized_at.isoformat()
            if getattr(item, "last_actualized_at", None)
            else None
        ),
    }
    if include_balance:
        if db is None:
            raise ValueError("db is required when include_balance=True")
        brief.update(_balance_with_fx(db, item, as_of_date or date.today()))
    return brief


def _broker_provider_by_item(db: Session, user_id: int) -> dict[int, str]:
    from models import BrokerAccountLink, UserIntegration

    rows = db.execute(
        select(BrokerAccountLink.item_id, UserIntegration.provider)
        .join(UserIntegration, UserIntegration.id == BrokerAccountLink.integration_id)
        .where(
            UserIntegration.user_id == user_id,
            BrokerAccountLink.item_id.is_not(None),
        )
    ).all()
    return {int(item_id): provider for item_id, provider in rows if item_id is not None}


def _asset_link_sums_by_item(
    db: Session, user_id: int, item_ids: list[int], link_type: str
) -> dict[int, int]:
    """Суммы amount_primary_minor по related_item_id одним запросом."""
    if not item_ids:
        return {}
    rows = (
        db.query(
            Transaction.related_item_id,
            func.coalesce(func.sum(Transaction.amount_primary_minor), 0),
        )
        .filter(
            Transaction.user_id == user_id,
            Transaction.related_item_id.in_(item_ids),
            Transaction.asset_link_type == link_type,
            Transaction.transaction_type == "ACTUAL",
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
        )
        .group_by(Transaction.related_item_id)
        .all()
    )
    return {int(rid): int(total or 0) for rid, total in rows if rid is not None}


def _transfer_in_sums_by_item(
    db: Session, user_id: int, item_ids: list[int]
) -> dict[int, int]:
    """Переводы на актив: деньги, которые стали вложенным капиталом."""
    if not item_ids:
        return {}
    rows = (
        db.query(
            Transaction.counterparty_item_id,
            func.coalesce(func.sum(Transaction.amount_primary_minor), 0),
        )
        .filter(
            Transaction.user_id == user_id,
            Transaction.counterparty_item_id.in_(item_ids),
            Transaction.direction == "TRANSFER",
            Transaction.transaction_type == "ACTUAL",
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
        )
        .group_by(Transaction.counterparty_item_id)
        .all()
    )
    return {int(item_id): int(total or 0) for item_id, total in rows if item_id is not None}


def _latest_market_values_rub_by_item(
    db: Session, user_id: int, items: list[Item]
) -> dict[int, int]:
    """Последняя запись item_market_values → RUB-копейки (батч)."""
    if not items:
        return {}
    item_by_id = {int(item.id): item for item in items}
    ids = list(item_by_id.keys())
    rows = (
        db.execute(
            select(ItemMarketValue)
            .where(
                ItemMarketValue.user_id == user_id,
                ItemMarketValue.item_id.in_(ids),
                ItemMarketValue.value_date <= date.today(),
            )
            .distinct(ItemMarketValue.item_id)
            .order_by(ItemMarketValue.item_id, ItemMarketValue.value_date.desc())
        )
        .scalars()
        .all()
    )
    from main import _get_fx_rate_for_date

    out: dict[int, int] = {}
    for row in rows:
        item = item_by_id.get(int(row.item_id))
        if item is None:
            continue
        if getattr(row, "value_currency_cents", None) is not None:
            currency = (item.currency_code or "RUB").upper()
            if currency == "RUB":
                out[int(row.item_id)] = int(row.value_currency_cents)
                continue
            rate = _get_fx_rate_for_date(row.value_date, currency, db)
            if rate is None:
                continue
            out[int(row.item_id)] = int(
                round((int(row.value_currency_cents) / 100) * rate * 100)
            )
        else:
            out[int(row.item_id)] = int(row.value_rub)
    return out


def _enrich_item_valuation(
    db: Session,
    user: User,
    item: Item,
    brief: dict[str, Any],
    *,
    acquisition_rub: int | None = None,
    invested_extra_rub: int | None = None,
    prefetched_market_rub: int | None = None,
    use_prefetched_market: bool = False,
) -> None:
    """Добавить все виды стоимостей — как на карточке актива в UI.

    Суммы в копейках RUB (кроме face_value_cents — в валюте номинала).
    acquisition/invested можно передать снаружи (батч), иначе —
    лёгкий SUM по ASSET_PURCHASE / ASSET_INVESTMENT (без тяжёлой lot-basis).
    """
    from main import (
        _compute_market_value_rub,
        _get_fx_rate_for_date,
        _get_latest_item_market_value_rub,
        _get_latest_market_price,
        _get_market_price_usd_cents,
    )

    is_instrument = is_moex_item(item) or is_crypto_item(item)
    kind = (getattr(item, "primary_value_kind", None) or ("MARKET" if is_instrument else "BALANCE")).upper()
    brief["primary_value_kind"] = kind
    brief["type_label"] = ITEM_TYPE_LABELS.get(item.type_code, item.type_code)

    if is_instrument or is_moex_type(item.type_code) or is_crypto_type(item.type_code):
        brief["face_value_cents"] = item.face_value_cents
        brief["position_lots"] = item.position_lots
        brief["lot_size"] = item.lot_size
        brief["quantity_units"] = (
            float(item.quantity_units) if item.quantity_units is not None else None
        )

    market_rub: int | None = None
    market_currency_cents: int | None = None
    try:
        if is_instrument:
            price = _get_latest_market_price(
                db, item.instrument_id, item.instrument_board_id
            )
            value = _compute_market_value_rub(item, price, db)
            if value is not None:
                if is_crypto_item(item) and (item.currency_code or "RUB").upper() != "RUB":
                    usd_cents = _get_market_price_usd_cents(db, price) if price else None
                    if usd_cents is not None:
                        market_currency_cents = value
                        rate = _get_fx_rate_for_date(
                            date.today(), (item.currency_code or "USD").upper(), db
                        )
                        if rate is not None:
                            market_rub = int(round((value / 100) * rate * 100))
                    else:
                        market_rub = value
                else:
                    market_rub = value
        elif use_prefetched_market:
            market_rub = prefetched_market_rub
        elif kind == "MARKET":
            market_rub = _get_latest_item_market_value_rub(db, item.id, user.id, item)
    except Exception:  # noqa: BLE001
        market_rub = None

    brief["latest_market_value_rub"] = market_rub
    if market_currency_cents is not None:
        brief["latest_market_value_currency_cents"] = market_currency_cents

    if acquisition_rub is None or invested_extra_rub is None:
        sums = _asset_link_sums_by_item(db, user.id, [item.id], "ASSET_PURCHASE")
        transfers = _transfer_in_sums_by_item(db, user.id, [item.id])
        invs = _asset_link_sums_by_item(db, user.id, [item.id], "ASSET_INVESTMENT")
        acq = acquisition_rub if acquisition_rub is not None else sums.get(item.id, 0) + transfers.get(item.id, 0)
        inv_extra = (
            invested_extra_rub
            if invested_extra_rub is not None
            else invs.get(item.id, 0)
        )
    else:
        acq = acquisition_rub
        inv_extra = invested_extra_rub

    acq = int(acq or 0)
    inv_extra = int(inv_extra or 0)
    # Историческая стартовая стоимость (квартира/авто/техника и т.п.).
    if not is_instrument:
        acq += int(getattr(item, "initial_acquisition_rub", None) or 0)

    brief["acquisition_rub"] = acq
    brief["invested_rub"] = acq + inv_extra
    brief["acquisition_known"] = acq > 0
    brief["market_value_known"] = market_rub is not None and market_rub > 0

    balance_rub = brief.get("current_value_rub")
    if kind == "MARKET":
        primary = market_rub
        primary_known = market_rub is not None
    elif kind == "ACQUISITION":
        primary = acq if acq > 0 else None
        primary_known = acq > 0
    elif kind == "INVESTED":
        invested = acq + inv_extra
        primary = invested if invested > 0 else None
        primary_known = invested > 0
    else:
        primary = int(balance_rub or 0)
        primary_known = True

    brief["primary_value_rub"] = primary
    brief["primary_value_known"] = primary_known


# Обратная совместимость для старых вызовов.
_enrich_instrument_valuation = _enrich_item_valuation


def _item_matches_query(brief: dict[str, Any], query: str) -> bool:
    q = (query or "").strip().lower()
    if not q:
        return True
    haystacks: list[str] = [
        str(brief.get("name") or ""),
        str(brief.get("type_code") or ""),
        str(brief.get("type_label") or ""),
        str(brief.get("institution_name") or ""),
        str(brief.get("role") or ""),
    ]
    for syn in brief.get("synonyms") or []:
        haystacks.append(str(syn or ""))
    return any(q in h.lower() for h in haystacks if h)


def get_items(
    db: Session,
    user: User,
    *,
    include_closed: bool = False,
    query: str | None = None,
) -> list[dict[str, Any]]:
    """Все активы и пассивы пользователя с полной атрибутикой оценок.

    Один список: счета, недвижимость, прочие активы, кредиты, MOEX/крипта и т.д.
    query — опциональный фильтр по имени, синонимам, type_label / type_code / institution.
    """
    stmt = (
        select(Item)
        .where(Item.user_id == user.id, Item.archived_at.is_(None))
        .options(selectinload(Item.counterparty))
    )
    if not include_closed:
        stmt = stmt.where(Item.closed_at.is_(None))
    stmt = stmt.order_by(Item.name.asc(), Item.id.asc())
    items = list(db.execute(stmt).scalars())
    broker_map = _broker_provider_by_item(db, user.id)
    as_of = date.today()
    items_out: list[Item] = []
    for item in items:
        if _is_instrument_item(item):
            items_out.append(item)
        elif item.type_code in ACCOUNT_TYPE_CODES or item.kind in ("ASSET", "LIABILITY"):
            items_out.append(item)

    item_ids = [item.id for item in items_out]
    purchase_sums = _asset_link_sums_by_item(db, user.id, item_ids, "ASSET_PURCHASE")
    for item_id, total in _transfer_in_sums_by_item(db, user.id, item_ids).items():
        purchase_sums[item_id] = purchase_sums.get(item_id, 0) + total
    invest_sums = _asset_link_sums_by_item(db, user.id, item_ids, "ASSET_INVESTMENT")
    market_items = [
        item
        for item in items_out
        if (getattr(item, "primary_value_kind", None) or "").upper() == "MARKET"
        and not _is_instrument_item(item)
    ]
    market_map = _latest_market_values_rub_by_item(db, user.id, market_items)
    market_ids = {item.id for item in market_items}

    result: list[dict[str, Any]] = []
    for item in items_out:
        brief = _item_brief(
            item, db=db, as_of_date=as_of, broker_provider_by_item=broker_map
        )
        _enrich_item_valuation(
            db,
            user,
            item,
            brief,
            acquisition_rub=purchase_sums.get(item.id, 0),
            invested_extra_rub=invest_sums.get(item.id, 0),
            prefetched_market_rub=market_map.get(item.id),
            use_prefetched_market=item.id in market_ids,
        )
        if query and not _item_matches_query(brief, query):
            continue
        result.append(brief)
    return result


def _category_node(category: Category, enabled: bool = True) -> dict[str, Any]:
    # UserCategoryState has enabled/icon_override only — no custom_name.
    return {
        "id": category.id,
        "name": category.name,
        "parent_id": category.parent_id,
        "scope": category.scope,
        "synonyms": category.synonyms or [],
        "enabled": enabled,
        "children": [],
    }


def get_categories(
    db: Session, user: User, *, include_disabled: bool = False
) -> list[dict[str, Any]]:
    categories = list(
        db.execute(
            select(Category).where(
                or_(Category.owner_user_id.is_(None), Category.owner_user_id == user.id),
                Category.archived_at.is_(None),
            )
        ).scalars()
    )
    states = list(
        db.execute(select(UserCategoryState).where(UserCategoryState.user_id == user.id)).scalars()
    )
    # Missing state => enabled (same as UI defaults).
    enabled_map = {s.category_id: bool(s.enabled) for s in states}
    nodes: dict[int, dict[str, Any]] = {}
    for c in categories:
        enabled = enabled_map.get(c.id, True)
        if not include_disabled and not enabled:
            continue
        nodes[c.id] = _category_node(c, enabled=enabled)
    roots: list[dict[str, Any]] = []
    for node in nodes.values():
        parent = nodes.get(node["parent_id"]) if node["parent_id"] else None
        if parent:
            parent["children"].append(node)
        else:
            roots.append(node)

    def sort_tree(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        items.sort(key=lambda n: (n["name"].lower(), n["id"]))
        for n in items:
            sort_tree(n["children"])
        return items

    return sort_tree(roots)


def _category_name_maps(
    db: Session, user: User
) -> tuple[dict[int, str], dict[int, str]]:
    """Return (id→name, id→path) for categories visible to the user."""
    categories = list(
        db.execute(
            select(Category).where(
                or_(Category.owner_user_id.is_(None), Category.owner_user_id == user.id),
            )
        ).scalars()
    )
    by_id = {c.id: c for c in categories}
    names = {c.id: c.name for c in categories}
    paths: dict[int, str] = {}

    def path_for(cid: int) -> str:
        if cid in paths:
            return paths[cid]
        parts: list[str] = []
        seen: set[int] = set()
        cur: int | None = cid
        while cur is not None and cur in by_id and cur not in seen:
            seen.add(cur)
            cat = by_id[cur]
            parts.append(cat.name)
            cur = cat.parent_id
        paths[cid] = " / ".join(reversed(parts))
        return paths[cid]

    for cid in by_id:
        path_for(cid)
    return names, paths


def get_counterparties(
    db: Session,
    user: User,
    *,
    query: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    limit = max(1, min(limit, 200))
    stmt = select(Counterparty).where(
        or_(Counterparty.owner_user_id.is_(None), Counterparty.owner_user_id == user.id),
        Counterparty.deleted_at.is_(None),
    )
    if query and (q := query.strip()):
        pattern = f"%{q}%"
        stmt = stmt.where(
            or_(
                Counterparty.name.ilike(pattern),
                func.coalesce(Counterparty.first_name, "").ilike(pattern),
                func.coalesce(Counterparty.last_name, "").ilike(pattern),
            )
        )
    stmt = stmt.order_by(Counterparty.name.asc(), Counterparty.id.asc()).limit(limit)
    rows = list(db.execute(stmt).scalars())
    from counterparties import (
        apply_logo_url,
        apply_photo_url,
        counterparty_to_out,
        load_user_counterparty_synonyms_map,
    )

    from mcp_server.images import default_counterparty_has_branded_static

    syn_map = load_user_counterparty_synonyms_map(db, user.id)
    result = []
    for c in rows:
        apply_logo_url(c)
        apply_photo_url(c)
        out = counterparty_to_out(c, user_synonyms=syn_map.get(c.id))
        is_default = out.owner_user_id is None
        has_static = is_default and default_counterparty_has_branded_static(
            synonyms=out.synonyms or [],
            entity_type=out.entity_type,
            counterparty_id=out.id,
        )
        result.append(
            {
                "id": out.id,
                "name": out.name,
                "entity_type": out.entity_type,
                "first_name": out.first_name,
                "last_name": out.last_name,
                "is_bank": bool(out.is_bank),
                "is_default": is_default,
                "synonyms": out.synonyms or [],
                "user_synonyms": out.user_synonyms or [],
                "has_logo": bool(c.logo_data)
                or (is_default and out.entity_type == "LEGAL" and has_static),
                "has_photo": bool(c.photo_data)
                or (is_default and out.entity_type == "PERSON" and has_static),
                "logo_url": out.logo_url,
                "photo_url": out.photo_url,
            }
        )
    return result


def get_counterparty(
    db: Session, user: User, counterparty_id: int
) -> dict[str, Any]:
    from counterparties import _out_for_user

    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.owner_user_id not in (None, user.id):
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    out = _out_for_user(db, user, counterparty)
    brief = _counterparty_brief(out)
    is_default = out.owner_user_id is None
    brief["is_default"] = is_default
    # Defaults: icons live in frontend static files, not logo_data/photo_data.
    if is_default and out.entity_type == "LEGAL":
        brief["has_logo"] = True
        brief["has_photo"] = False
    elif is_default and out.entity_type == "PERSON":
        brief["has_logo"] = False
        brief["has_photo"] = True
    else:
        brief["has_logo"] = bool(counterparty.logo_data)
        brief["has_photo"] = bool(counterparty.photo_data)
    brief["user_synonyms"] = out.user_synonyms or []
    return brief


def get_item(db: Session, user: User, item_id: int) -> dict[str, Any]:
    item = db.execute(
        select(Item)
        .where(Item.id == item_id, Item.user_id == user.id)
        .options(selectinload(Item.counterparty))
    ).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Актив / счёт не найден.")
    broker_map = _broker_provider_by_item(db, user.id)
    brief = _item_brief(
        item, db=db, as_of_date=date.today(), broker_provider_by_item=broker_map
    )
    brief["has_photo"] = bool(item.photo_data)
    brief["counterparty_name"] = (
        item.counterparty.name if item.counterparty is not None else None
    )
    _enrich_item_valuation(db, user, item, brief)
    return brief


def get_category(db: Session, user: User, category_id: int) -> dict[str, Any]:
    from categories import apply_category_photo_url, fetch_category

    category = fetch_category(db, user, category_id)
    apply_category_photo_url(category)
    parent_name = None
    if category.parent_id:
        parent = db.get(Category, category.parent_id)
        if parent is not None:
            parent_name = parent.name
    state = db.execute(
        select(UserCategoryState).where(
            UserCategoryState.user_id == user.id,
            UserCategoryState.category_id == category.id,
        )
    ).scalar_one_or_none()
    enabled = True if state is None else bool(state.enabled)
    brief = _category_brief(category)
    brief["parent_name"] = parent_name
    brief["enabled"] = enabled
    brief["has_photo"] = bool(category.photo_data)
    brief["is_default"] = category.owner_user_id is None
    return brief


def get_goal(db: Session, user: User, goal_id: int) -> dict[str, Any]:
    from goals import _current_goal_range, goal_progress
    from timezones import effective_timezone
    from zoneinfo import ZoneInfo

    goal = db.get(Goal, goal_id)
    if not goal or goal.user_id != user.id or goal.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Бюджет не найден.")
    from goals import _goal_out

    brief = _goal_brief(_goal_out(db, user, goal))
    cat_names, cat_paths = _category_name_maps(db, user)
    category = db.get(Category, goal.category_id)
    scope = category.scope if category is not None else None
    brief["category_name"] = cat_names.get(goal.category_id)
    brief["category_path"] = cat_paths.get(goal.category_id)
    brief["category_scope"] = scope
    brief["is_income_goal"] = scope == "INCOME"
    brief["has_photo"] = bool(getattr(category, "photo_data", None)) if category else False
    zone = ZoneInfo(effective_timezone(user))
    today = datetime.now(zone).date()
    current = _current_goal_range(goal, today)
    brief["period_start"] = current[0].isoformat() if current else None
    brief["period_end"] = current[1].isoformat() if current else None
    progress_rows = goal_progress(
        include_deleted=False, include_history=False, db=db, user=user
    )
    match = next((row for row in progress_rows if row.goal_id == goal.id), None)
    brief["current_amount_cents"] = int(match.amount_cents) if match else 0
    brief["current_rub_cents"] = int(match.rub_cents) if match else 0
    if match is not None:
        brief["currency_code"] = match.currency_code
        brief["base_currency"] = match.base_currency
    return brief


def get_transaction(db: Session, user: User, transaction_id: int) -> dict[str, Any]:
    tx = db.execute(
        select(Transaction)
        .where(
            Transaction.id == transaction_id,
            Transaction.user_id == user.id,
        )
        .options(
            selectinload(Transaction.primary_item).selectinload(Item.counterparty),
            selectinload(Transaction.counterparty_item).selectinload(Item.counterparty),
            selectinload(Transaction.related_item),
            selectinload(Transaction.counterparty),
            selectinload(Transaction.category),
        )
    ).scalar_one_or_none()
    if not tx:
        raise HTTPException(status_code=404, detail="Транзакция не найдена.")
    cat_names, cat_paths = _category_name_maps(db, user)
    primary = tx.primary_item
    counterparty_item = tx.counterparty_item
    cat_id = tx.category_id
    category = tx.category
    cp = tx.counterparty
    primary_cp = primary.counterparty if primary is not None else None
    dest_cp = counterparty_item.counterparty if counterparty_item is not None else None
    return {
        "id": tx.id,
        "transaction_date": tx.transaction_date.isoformat(),
        "direction": tx.direction,
        "transaction_type": tx.transaction_type,
        "status": tx.status,
        "amount_minor": tx.amount_primary_minor,
        "amount": tx.amount_primary_minor,
        "amount_counterparty_minor": tx.amount_counterparty,
        "currency_code": primary.currency_code if primary is not None else None,
        "counterparty_currency_code": (
            counterparty_item.currency_code if counterparty_item is not None else None
        ),
        "primary_item_id": tx.primary_item_id,
        "primary_item_name": primary.name if primary is not None else None,
        "primary_item_type_code": primary.type_code if primary is not None else None,
        "primary_item_card_kind": getattr(primary, "card_kind", None) if primary is not None else None,
        "primary_item_has_photo": bool(getattr(primary, "photo_data", None)) if primary else False,
        "primary_item_counterparty_id": primary.counterparty_id if primary is not None else None,
        "primary_item_counterparty_entity_type": (
            primary_cp.entity_type if primary_cp is not None else None
        ),
        "primary_item_counterparty_is_bank": (
            bool(primary_cp.is_bank) if primary_cp is not None else None
        ),
        "counterparty_item_id": tx.counterparty_item_id,
        "counterparty_item_name": (
            counterparty_item.name if counterparty_item is not None else None
        ),
        "counterparty_item_type_code": (
            counterparty_item.type_code if counterparty_item is not None else None
        ),
        "counterparty_item_card_kind": (
            getattr(counterparty_item, "card_kind", None) if counterparty_item is not None else None
        ),
        "counterparty_item_has_photo": (
            bool(getattr(counterparty_item, "photo_data", None)) if counterparty_item else False
        ),
        "counterparty_item_counterparty_id": (
            counterparty_item.counterparty_id if counterparty_item is not None else None
        ),
        "counterparty_item_counterparty_entity_type": (
            dest_cp.entity_type if dest_cp is not None else None
        ),
        "counterparty_item_counterparty_is_bank": (
            bool(dest_cp.is_bank) if dest_cp is not None else None
        ),
        "counterparty_id": tx.counterparty_id,
        "counterparty_name": cp.name if cp is not None else None,
        "counterparty_entity_type": cp.entity_type if cp is not None else None,
        "counterparty_is_bank": bool(cp.is_bank) if cp is not None else None,
        "counterparty_has_logo": bool(getattr(cp, "logo_data", None)) if cp else False,
        "counterparty_has_photo": bool(getattr(cp, "photo_data", None)) if cp else False,
        "category_id": cat_id,
        "category_name": cat_names.get(cat_id) if cat_id is not None else None,
        "category_path": cat_paths.get(cat_id) if cat_id is not None else None,
        "category_icon_name": getattr(category, "icon_name", None) if category else None,
        "comment": tx.comment,
        "related_item_id": tx.related_item_id,
        "related_item_name": tx.related_item.name if tx.related_item is not None else None,
        "asset_link_type": tx.asset_link_type,
        "source": tx.source,
        "plan_id": tx.plan_id,
        "realizes_planned_id": tx.realizes_planned_id,
        "realizing_actual_id": (
            _find_realizing_actual_id(db, user, tx.id)
            if tx.transaction_type == "PLANNED"
            else None
        ),
        "deleted_at": tx.deleted_at.isoformat() if tx.deleted_at else None,
        "has_photo": bool(getattr(category, "photo_data", None)) if category else False,
    }


def _thumb_data_url(data: bytes, mime: str, *, preserve_alpha: bool = False) -> str:
    """Compact data-URL thumbnail.

    For UI marks (category/account/counterparty) use preserve_alpha=True so
    transparent PNGs are not flattened onto a white square backdrop.
    """
    import base64
    from io import BytesIO

    from PIL import Image as PilImage

    image = PilImage.open(BytesIO(data))
    image.load()
    has_alpha = "A" in image.getbands() or image.mode == "P"
    w, h = image.size
    longest = max(w, h)
    max_dim = 96
    if longest > max_dim:
        scale = max_dim / float(longest)
        image = image.resize(
            (max(1, int(w * scale)), max(1, int(h * scale))),
            PilImage.Resampling.LANCZOS,
        )
    out = BytesIO()
    if preserve_alpha and has_alpha:
        image = image.convert("RGBA")
        image.save(out, format="PNG", optimize=True)
        b64 = base64.b64encode(out.getvalue()).decode("ascii")
        return f"data:image/png;base64,{b64}"
    if image.mode not in ("RGB", "L"):
        if "A" in image.getbands():
            bg = PilImage.new("RGB", image.size, (255, 255, 255))
            rgba = image.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[-1])
            image = bg
        else:
            image = image.convert("RGB")
    elif image.mode == "L":
        image = image.convert("RGB")
    image.save(out, format="JPEG", quality=70, optimize=True)
    b64 = base64.b64encode(out.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def _resolve_counterparty_icon_bytes(
    db: Session, user: User, counterparty_id: int | None
) -> tuple[bytes, str, str] | None:
    if not counterparty_id:
        return None
    try:
        return get_entity_image_bytes(
            db, user, entity_type="counterparty", entity_id=int(counterparty_id)
        )
    except HTTPException:
        return None


def _resolve_item_mark_bytes(
    db: Session,
    user: User,
    *,
    item_id: int | None,
    item_type_code: str | None,
    item_has_photo: bool,
    item_counterparty_id: int | None,
    item_card_kind: str | None = None,
) -> tuple[bytes, str, str] | None:
    from mcp_server.images import asset_type_static_image

    # Match AssetItemIcon priority: linked counterparty → item photo → type 3D icon.
    if item_counterparty_id:
        icon = _resolve_counterparty_icon_bytes(db, user, item_counterparty_id)
        if icon is not None:
            return icon
    if item_has_photo and item_id:
        try:
            return get_entity_image_bytes(db, user, entity_type="item", entity_id=int(item_id))
        except HTTPException:
            pass
    return asset_type_static_image(item_type_code, card_kind=item_card_kind)


def enrich_transaction_card_images(
    db: Session, user: User, card: dict[str, Any], *, include_image: bool
) -> dict[str, Any]:
    """Attach compact data-URL icons for the mobile-style MCP transaction widget."""
    from mcp_server.images import category_static_image

    out = dict(card)
    if not include_image:
        return out

    # Category mark
    cat_bytes = None
    if card.get("category_id") and card.get("has_photo"):
        try:
            cat_bytes, _fmt, _mime = get_entity_image_bytes(
                db, user, entity_type="category", entity_id=int(card["category_id"])
            )
        except HTTPException:
            cat_bytes = None
    if cat_bytes is None:
        static = category_static_image(
            card.get("category_icon_name"),
            category_path=card.get("category_path"),
        )
        if static is not None:
            cat_bytes = static[0]
    if cat_bytes:
        out["category_icon_data_url"] = _thumb_data_url(
            cat_bytes, "image/png", preserve_alpha=True
        )

    primary = _resolve_item_mark_bytes(
        db,
        user,
        item_id=card.get("primary_item_id"),
        item_type_code=card.get("primary_item_type_code"),
        item_has_photo=bool(card.get("primary_item_has_photo")),
        item_counterparty_id=card.get("primary_item_counterparty_id"),
        item_card_kind=card.get("primary_item_card_kind"),
    )
    if primary is not None:
        out["primary_item_icon_data_url"] = _thumb_data_url(
            primary[0], primary[2], preserve_alpha=True
        )

    dest = _resolve_item_mark_bytes(
        db,
        user,
        item_id=card.get("counterparty_item_id"),
        item_type_code=card.get("counterparty_item_type_code"),
        item_has_photo=bool(card.get("counterparty_item_has_photo")),
        item_counterparty_id=card.get("counterparty_item_counterparty_id"),
        item_card_kind=card.get("counterparty_item_card_kind"),
    )
    if dest is not None:
        out["counterparty_item_icon_data_url"] = _thumb_data_url(
            dest[0], dest[2], preserve_alpha=True
        )

    cp_icon = _resolve_counterparty_icon_bytes(db, user, card.get("counterparty_id"))
    if cp_icon is not None:
        out["counterparty_icon_data_url"] = _thumb_data_url(
            cp_icon[0], cp_icon[2], preserve_alpha=True
        )

    return out


def get_entity_image_bytes(
    db: Session, user: User, *, entity_type: str, entity_id: int
) -> tuple[bytes, str, str]:
    """Return (bytes, pillow_format, mime) for an entity image the user can access."""
    kind = (entity_type or "").strip().lower()
    if kind == "counterparty":
        from mcp_server.images import default_counterparty_static_image

        counterparty = db.get(Counterparty, entity_id)
        if not counterparty or counterparty.owner_user_id not in (None, user.id):
            raise HTTPException(status_code=404, detail="Контрагент не найден.")
        if counterparty.deleted_at is not None:
            raise HTTPException(status_code=404, detail="Контрагент не найден.")
        if counterparty.entity_type == "LEGAL":
            data = counterparty.logo_data
            mime = counterparty.logo_mime or "image/png"
            label = "logo"
        else:
            data = counterparty.photo_data
            mime = counterparty.photo_mime or "image/jpeg"
            label = "photo"
        if data:
            fmt = "JPEG" if "jpeg" in mime else "PNG" if "png" in mime else "WEBP"
            return bytes(data), fmt, mime
        # Default counterparties: logos are static PNGs in the frontend public folder.
        if counterparty.owner_user_id is None:
            static = default_counterparty_static_image(
                entity_type=counterparty.entity_type,
                synonyms=list(counterparty.synonyms or []),
                counterparty_id=counterparty.id,
                include_generic_fallback=True,
            )
            if static is not None:
                return static
        raise HTTPException(status_code=404, detail=f"У контрагента нет {label}.")

    if kind == "category":
        from categories import fetch_category

        category = fetch_category(db, user, entity_id)
        if not category.photo_data:
            raise HTTPException(status_code=404, detail="У категории нет фото.")
        mime = category.photo_mime or "image/png"
        fmt = "JPEG" if "jpeg" in mime else "PNG" if "png" in mime else "WEBP"
        return bytes(category.photo_data), fmt, mime

    if kind == "item":
        item = db.get(Item, entity_id)
        if not item or item.user_id != user.id:
            raise HTTPException(status_code=404, detail="Item not found.")
        if not item.photo_data:
            raise HTTPException(status_code=404, detail="У актива/счёта нет фото.")
        mime = item.photo_mime or "image/png"
        fmt = "JPEG" if "jpeg" in mime else "PNG" if "png" in mime else "WEBP"
        return bytes(item.photo_data), fmt, mime

    if kind == "plan":
        from plans import get_plan_or_404

        plan = get_plan_or_404(db, user, entity_id)
        if not plan.photo_data:
            raise HTTPException(status_code=404, detail="У плана нет фото.")
        mime = plan.photo_mime or "image/png"
        fmt = "JPEG" if "jpeg" in mime else "PNG" if "png" in mime else "WEBP"
        return bytes(plan.photo_data), fmt, mime

    raise HTTPException(
        status_code=400,
        detail="entity_type must be counterparty | category | item | plan",
    )


def _normalize_source_list(values: list[str] | None) -> list[str] | None:
    if not values:
        return None
    out: list[str] = []
    seen: set[str] = set()
    for raw in values:
        if raw is None:
            continue
        code = str(raw).strip().upper()
        if not code or code in seen:
            continue
        seen.add(code)
        out.append(code)
    return out or None


def _apply_transaction_filters(
    stmt,
    user: User,
    *,
    comment_query: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    item_ids: list[int] | None = None,
    category_ids: list[int] | None = None,
    counterparty_ids: list[int] | None = None,
    direction: list[str] | None = None,
    status: list[str] | None = None,
    transaction_type: list[str] | None = None,
    sources: list[str] | None = None,
    exclude_sources: list[str] | None = None,
    include_deleted: bool = False,
    deleted_only: bool = False,
):
    stmt = stmt.where(
        Transaction.user_id == user.id,
        Transaction.is_split_parent.is_(False),
    )
    if deleted_only:
        stmt = stmt.where(Transaction.deleted_at.isnot(None))
    elif not include_deleted:
        stmt = stmt.where(Transaction.deleted_at.is_(None))
    if date_from:
        stmt = stmt.where(Transaction.transaction_date >= datetime.combine(date_from, time.min))
    if date_to:
        stmt = stmt.where(Transaction.transaction_date <= datetime.combine(date_to, time.max))
    if status:
        stmt = stmt.where(Transaction.status.in_(status))
    if transaction_type:
        stmt = stmt.where(Transaction.transaction_type.in_(transaction_type))
    if direction:
        stmt = stmt.where(Transaction.direction.in_(direction))
    sources_norm = _normalize_source_list(sources)
    exclude_norm = _normalize_source_list(exclude_sources)
    if sources_norm:
        stmt = stmt.where(Transaction.source.in_(sources_norm))
    if exclude_norm:
        stmt = stmt.where(
            or_(Transaction.source.is_(None), Transaction.source.notin_(exclude_norm))
        )
    if category_ids:
        stmt = stmt.where(Transaction.category_id.in_(category_ids))
    if counterparty_ids:
        stmt = stmt.where(Transaction.counterparty_id.in_(counterparty_ids))
    if item_ids:
        stmt = stmt.where(
            or_(
                Transaction.primary_item_id.in_(item_ids),
                Transaction.counterparty_item_id.in_(item_ids),
            )
        )
    if comment_query and (trimmed := comment_query.strip()):
        stmt = stmt.where(Transaction.comment.ilike(f"%{trimmed}%"))
    return stmt


def search_transactions(
    db: Session,
    user: User,
    *,
    limit: int = 30,
    comment_query: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    item_ids: list[int] | None = None,
    category_ids: list[int] | None = None,
    counterparty_ids: list[int] | None = None,
    direction: list[str] | None = None,
    status: list[str] | None = None,
    transaction_type: list[str] | None = None,
    sources: list[str] | None = None,
    exclude_sources: list[str] | None = None,
    include_deleted: bool = False,
    deleted_only: bool = False,
) -> dict[str, Any]:
    limit = max(1, min(limit, 100))
    filter_kwargs = dict(
        comment_query=comment_query,
        date_from=date_from,
        date_to=date_to,
        item_ids=item_ids,
        category_ids=category_ids,
        counterparty_ids=counterparty_ids,
        direction=direction,
        status=status,
        transaction_type=transaction_type,
        sources=sources,
        exclude_sources=exclude_sources,
        include_deleted=include_deleted,
        deleted_only=deleted_only,
    )
    stmt = _apply_transaction_filters(select(Transaction), user, **filter_kwargs)
    stmt = (
        stmt.options(
            selectinload(Transaction.plan),
            selectinload(Transaction.primary_item),
            selectinload(Transaction.counterparty_item),
            selectinload(Transaction.related_item),
            selectinload(Transaction.counterparty),
            selectinload(Transaction.category),
        )
        .order_by(
            Transaction.transaction_date.desc(),
            Transaction.created_at.desc(),
            Transaction.id.desc(),
        )
        .limit(limit)
    )
    rows = list(db.execute(stmt).scalars())
    total_matching = int(
        db.execute(
            _apply_transaction_filters(
                select(func.count(Transaction.id)),
                user,
                **filter_kwargs,
            )
        ).scalar()
        or 0
    )
    cat_names, cat_paths = _category_name_maps(db, user)

    items_out: list[dict[str, Any]] = []
    for t in rows:
        primary = t.primary_item
        currency = primary.currency_code if primary is not None else None
        cat_id = t.category_id
        items_out.append(
            {
                "id": t.id,
                "transaction_date": t.transaction_date.isoformat(),
                "direction": t.direction,
                "transaction_type": t.transaction_type,
                "status": t.status,
                "amount_minor": t.amount_primary_minor,
                "amount": t.amount_primary_minor,  # alias for older clients
                "currency_code": currency,
                "primary_item_id": t.primary_item_id,
                "primary_item_name": primary.name if primary is not None else None,
                "counterparty_item_id": t.counterparty_item_id,
                "counterparty_item_name": (
                    t.counterparty_item.name if t.counterparty_item is not None else None
                ),
                "counterparty_id": t.counterparty_id,
                "counterparty_name": t.counterparty.name if t.counterparty is not None else None,
                "category_id": cat_id,
                "category_name": cat_names.get(cat_id) if cat_id is not None else None,
                "category_path": cat_paths.get(cat_id) if cat_id is not None else None,
                "comment": t.comment,
                "related_item_id": t.related_item_id,
                "related_item_name": t.related_item.name if t.related_item is not None else None,
                "asset_link_type": t.asset_link_type,
                "source": t.source,
                "plan_id": t.plan_id,
                "realizes_planned_id": t.realizes_planned_id,
                "deleted_at": t.deleted_at.isoformat() if t.deleted_at else None,
            }
        )
    return {
        "items": items_out,
        "count": len(items_out),  # rows in this page
        "total_matching": total_matching,  # full DB match for current filters
        "limit": limit,
        "has_more": total_matching > len(items_out),
    }


def get_transaction_stats(
    db: Session,
    user: User,
    *,
    comment_query: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    item_ids: list[int] | None = None,
    category_ids: list[int] | None = None,
    counterparty_ids: list[int] | None = None,
    direction: list[str] | None = None,
    status: list[str] | None = None,
    transaction_type: list[str] | None = None,
    sources: list[str] | None = None,
    exclude_sources: list[str] | None = None,
    include_deleted: bool = False,
    deleted_only: bool = False,
) -> dict[str, Any]:
    """Aggregate transaction counts/sums in DB — use instead of paging search for totals."""
    filter_kwargs = dict(
        comment_query=comment_query,
        date_from=date_from,
        date_to=date_to,
        item_ids=item_ids,
        category_ids=category_ids,
        counterparty_ids=counterparty_ids,
        direction=direction,
        status=status,
        transaction_type=transaction_type,
        sources=sources,
        exclude_sources=exclude_sources,
        include_deleted=include_deleted,
        deleted_only=deleted_only,
    )

    total_stmt = _apply_transaction_filters(
        select(func.count(Transaction.id)), user, **filter_kwargs
    )
    total = int(db.execute(total_stmt).scalar() or 0)

    range_stmt = _apply_transaction_filters(
        select(
            func.min(Transaction.transaction_date),
            func.max(Transaction.transaction_date),
        ),
        user,
        **filter_kwargs,
    )
    min_dt, max_dt = db.execute(range_stmt).one()

    def _group_count(column) -> dict[str, int]:
        stmt = _apply_transaction_filters(
            select(column, func.count(Transaction.id)), user, **filter_kwargs
        ).group_by(column)
        out: dict[str, int] = {}
        for key, cnt in db.execute(stmt).all():
            if key is None:
                continue
            out[str(key)] = int(cnt)
        return out

    by_direction = _group_count(Transaction.direction)
    by_status = _group_count(Transaction.status)
    by_transaction_type = _group_count(Transaction.transaction_type)
    by_source = _group_count(Transaction.source)

    # Sums are per primary-item currency (do not mix currencies).
    currency_stmt = _apply_transaction_filters(
        select(
            Item.currency_code,
            Transaction.direction,
            func.count(Transaction.id),
            func.coalesce(func.sum(Transaction.amount_primary_minor), 0),
        ),
        user,
        **filter_kwargs,
    ).join(Item, Item.id == Transaction.primary_item_id).group_by(
        Item.currency_code, Transaction.direction
    )
    by_currency: dict[str, dict[str, Any]] = {}
    for cur, dir_val, cnt, amount_sum in db.execute(currency_stmt).all():
        code = (cur or "RUB").upper()
        bucket = by_currency.setdefault(
            code, {"count": 0, "sum_amount_minor": 0, "by_direction": {}}
        )
        bucket["count"] += int(cnt)
        bucket["sum_amount_minor"] += int(amount_sum or 0)
        directions = bucket["by_direction"]
        entry = directions.setdefault(str(dir_val), {"count": 0, "sum_amount_minor": 0})
        entry["count"] += int(cnt)
        entry["sum_amount_minor"] += int(amount_sum or 0)

    top_cat_stmt = (
        _apply_transaction_filters(
            select(
                Transaction.category_id,
                func.count(Transaction.id),
                func.coalesce(func.sum(Transaction.amount_primary_minor), 0),
            ),
            user,
            **filter_kwargs,
        )
        .where(Transaction.category_id.is_not(None))
        .group_by(Transaction.category_id)
        .order_by(func.count(Transaction.id).desc())
        .limit(15)
    )
    cat_names, cat_paths = _category_name_maps(db, user)
    top_categories = [
        {
            "category_id": int(cid),
            "category_name": cat_names.get(int(cid)),
            "category_path": cat_paths.get(int(cid)),
            "count": int(cnt),
            "sum_amount_minor": int(amount_sum or 0),
        }
        for cid, cnt, amount_sum in db.execute(top_cat_stmt).all()
    ]

    return {
        "total": total,
        "date_min": min_dt.isoformat() if min_dt else None,
        "date_max": max_dt.isoformat() if max_dt else None,
        "by_direction": by_direction,
        "by_status": by_status,
        "by_transaction_type": by_transaction_type,
        "by_source": by_source,
        "by_currency": by_currency,
        "top_categories": top_categories,
        "filters_applied": {
            "date_from": date_from.isoformat() if date_from else None,
            "date_to": date_to.isoformat() if date_to else None,
            "direction": direction,
            "status": status,
            "transaction_type": transaction_type,
            "item_ids": item_ids,
            "category_ids": category_ids,
            "counterparty_ids": counterparty_ids,
            "comment_query": comment_query,
            "sources": _normalize_source_list(sources),
            "exclude_sources": _normalize_source_list(exclude_sources),
        },
        "notes": [
            "sum_amount_minor is never mixed across currencies — see by_currency.",
            "Use search_transactions for samples (max 100 rows); use this tool for totals.",
            "AUTO_ITEM_OPENING / AUTO_ITEM_CLOSING / AUTO_ITEM_COMMISSION are system "
            "bookkeeping rows (opening balances etc.), not cash earned/spent. For P&L "
            "analytics prefer exclude_sources=['AUTO_ITEM_OPENING','AUTO_ITEM_CLOSING',"
            "'AUTO_ITEM_COMMISSION'].",
            "Known source values: MANUAL, TBANK_IMPORT, AI_MCP_IMPORT, AUTO_ITEM_OPENING, "
            "AUTO_ITEM_CLOSING, AUTO_ITEM_COMMISSION.",
        ],
    }


def get_user_context(db: Session, user: User) -> dict[str, Any]:
    """Compact context for LLM: full balance sheet, categories, recent examples."""
    items = get_items(db, user)
    categories = get_categories(db, user)

    # Habit examples: confirmed actuals only (planned future dates drown recent history).
    # Exclude auto opening/closing/commission so examples look like real cashflow.
    recent = search_transactions(
        db,
        user,
        limit=15,
        transaction_type=["ACTUAL"],
        status=["CONFIRMED"],
        exclude_sources=[
            "AUTO_ITEM_OPENING",
            "AUTO_ITEM_CLOSING",
            "AUTO_ITEM_COMMISSION",
        ],
    )
    examples = recent["items"]

    return {
        "user": {
            "id": user.id,
            "name": user.name or user.email,
            "timezone": user.timezone,
            "base_currency": (getattr(user, "base_currency", None) or "RUB").upper(),
            "accounting_start_date": (
                user.accounting_start_date.isoformat() if user.accounting_start_date else None
            ),
        },
        "items": items,
        "categories": categories,
        "recent_transaction_examples": examples,
        "rules": [
            "Amounts are non-negative integers in minor currency units (kopecks/cents): "
            "100 RUB = 10000, 2.12 USD = 212. Never send major units with decimals and "
            "never multiply an already-minor amount by 100.",
            "Direction is INCOME, EXPENSE or TRANSFER — never encode direction in the amount sign.",
            "transaction_type is ACTUAL (default) or PLANNED. MCP writes status=UNCONFIRMED "
            "(already saved, awaiting confirmation; not shown in recent_transaction_examples — "
            "use search_transactions without a status filter to find them).",
            "Optional parts=[{amount, category_id, comment?}] splits ACTUAL or PLANNED into "
            "category parts attached to the parent. Sum of parts must not exceed the parent amount. "
            "Parts keep the parent direction and cannot be a transfer.",
            "Mortgage/loan payment (fact or schedule): create_loan_repayment, not parts. "
            "PLANNED needs transaction_type=PLANNED and plan_id. Parent is the full payment, "
            "children are interest expense and principal transfer to the liability. "
            "Asset link works on ACTUAL and PLANNED: related_item_id + asset_link_type "
            "(ASSET_EXPENSE and the other ASSET_* values). "
            "For a loan payment about a car, pass expense_related_item_id to create_loan_repayment.",
            "category.scope must be INCOME/BOTH for income and EXPENSE/BOTH for expense.",
            "For TRANSFER set counterparty_item_id and leave category_id/counterparty_id/related_item_id null.",
            "Resolve item/category/counterparty IDs via tools before create_transactions.",
            "Prefer existing categories and counterparties; do not invent IDs.",
            "items is the full balance sheet — cash, property, other assets, loans, "
            "MOEX/crypto. Distinguish via role / is_instrument / type_code.",
            "create_transactions errors include error_code for machine retry (e.g. CATEGORY_SCOPE_MISMATCH).",
            "Creating an actual transaction earlier than user.accounting_start_date or the item open_date "
            "moves the accounting start back to that operation date and shifts the involved account open dates. "
            "Do not ask the user to change dates, and do not archive or recreate accounts to work around dates. "
            "set_accounting_start_date is only needed when the start must move without creating an operation. "
            "After importing earlier operations, set opening balances so that after those operations today's balances stay the same.",
        ],
    }


def set_base_currency_mcp(
    db: Session, user: User, currency_code: str
) -> dict[str, Any]:
    """Сменить базовую валюту пользователя по трёхбуквенному ISO-коду."""
    from main import _normalize_currency_code, _user_base_currency

    code = _normalize_currency_code(currency_code, "")
    if len(code) != 3:
        raise HTTPException(
            status_code=400,
            detail="currency_code must be a 3-letter ISO code, e.g. RUB, USD, EUR",
        )
    if code != "RUB":
        exists = db.execute(
            select(Currency.iso_char_code).where(Currency.iso_char_code == code)
        ).scalar_one_or_none()
        if exists is None:
            raise HTTPException(status_code=400, detail="Выбранная валюта недоступна.")
    previous = _user_base_currency(user)
    user.base_currency = code
    db.add(user)
    db.commit()
    db.refresh(user)
    return {
        "ok": True,
        "base_currency": code,
        "previous_base_currency": previous,
        "changed": previous != code,
    }


def set_accounting_start_date_mcp(
    db: Session, user: User, accounting_start_date: str
) -> dict[str, Any]:
    from datetime import date as date_type

    from accounting_start import apply_accounting_start_date

    raw = (accounting_start_date or "").strip()
    try:
        new_date = date_type.fromisoformat(raw[:10])
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail="accounting_start_date must be YYYY-MM-DD",
        ) from exc
    return apply_accounting_start_date(
        db, user, new_date, align_open_dates=True
    )


_ERROR_CODE_HINTS: list[tuple[str, str]] = [
    ("CATEGORY_SCOPE_MISMATCH", "CATEGORY_SCOPE_MISMATCH"),
    ("Category is disabled", "CATEGORY_DISABLED"),
    ("Category is archived", "CATEGORY_ARCHIVED"),
    ("Category is not available", "CATEGORY_FORBIDDEN"),
    ("Invalid category_id", "CATEGORY_NOT_FOUND"),
    ("counterparty_item_id is required for TRANSFER", "TRANSFER_TARGET_REQUIRED"),
    ("Transfer items must be different", "TRANSFER_SAME_ACCOUNT"),
    ("amount_counterparty is required", "CROSS_CURRENCY_AMOUNT_REQUIRED"),
    ("Invalid counterparty", "COUNTERPARTY_NOT_FOUND"),
    ("Invalid primary_item", "ACCOUNT_NOT_FOUND"),
    ("primary_item not found", "ACCOUNT_NOT_FOUND"),
    ("Item not found", "ACCOUNT_NOT_FOUND"),
    ("amount must", "INVALID_AMOUNT"),
    ("INVALID_AMOUNT", "INVALID_AMOUNT"),
]


def _normalize_mcp_error(detail: Any, fallback: str | None = None) -> dict[str, Any]:
    """Map FastAPI/Pydantic errors to machine-readable MCP codes."""
    if isinstance(detail, dict) and detail.get("code"):
        return {
            "error_code": str(detail["code"]),
            "error": str(detail.get("message") or detail["code"]),
            "error_detail": detail,
        }

    text = ""
    if isinstance(detail, str):
        text = detail
    elif isinstance(detail, list):
        # Pydantic v2 style errors — include field path so models can fix payloads
        parts = []
        for item in detail:
            if isinstance(item, dict):
                loc = item.get("loc") or ()
                path = ".".join(str(x) for x in loc if x != "body")
                msg = str(item.get("msg") or item)
                parts.append(f"{path}: {msg}" if path else msg)
            else:
                parts.append(str(item))
        text = "; ".join(parts)
    elif detail is not None:
        text = str(detail)
    elif fallback:
        text = fallback
    else:
        text = "Unknown error"

    code = "VALIDATION_ERROR"
    lowered = text.lower()
    for needle, mapped in _ERROR_CODE_HINTS:
        if needle.lower() in lowered or needle in text:
            code = mapped
            break
    if "ge=0" in lowered or "greater than or equal" in lowered:
        code = "INVALID_AMOUNT"
    return {"error_code": code, "error": text}


def coerce_amount_minor(value: Any) -> int:
    """Convert an LLM/client amount to integer minor units (kopecks/cents).

    The API contract is always minor units: 100 RUB = 10000, 2.12 USD = 212.
    Integer values are therefore already valid minor units and must never be
    multiplied by 100 — otherwise any amount below 10 currency units
    (e.g. 212 cents = $2.12) becomes 100x larger. Only fractional numbers or
    decimal strings (2.12, "2,12") are treated as major units and converted once.
    """
    if isinstance(value, bool):
        raise ValueError("amount must be a number")
    if isinstance(value, int):
        return value
    if isinstance(value, (float, Decimal)):
        number = float(value)
        if number.is_integer():
            return int(round(number))
        return int(round(number * 100))
    if isinstance(value, str):
        text = value.strip().replace("\u00a0", "").replace(" ", "").replace(",", ".")
        if not text:
            raise ValueError("amount is empty")
        number = float(text)
        if number.is_integer():
            return int(round(number))
        return int(round(number * 100))
    return int(value)


def _parse_parts(raw_parts: Any) -> list[TransactionSplitPartCreate] | None:
    if raw_parts is None:
        return None
    if not isinstance(raw_parts, list) or not raw_parts:
        raise HTTPException(status_code=400, detail="parts must be a non-empty list")
    normalized: list[Any] = []
    for raw_part in raw_parts:
        if isinstance(raw_part, dict):
            part = dict(raw_part)
            for key in ("amount", "amount_rub", "amount_minor", "amount_primary_minor"):
                if part.get(key) is not None:
                    part[key] = coerce_amount_minor(part[key])
            raw_part = part
        normalized.append(raw_part)
    return [TransactionSplitPartCreate.model_validate(p) for p in normalized]


def _coerce_ai_transaction_payload(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize common LLM / MCP client field aliases before TransactionCreate."""
    payload = dict(raw or {})
    if "primary_item_id" not in payload:
        for alias in ("item_id", "account_id", "primary_account_id"):
            if payload.get(alias) is not None:
                payload["primary_item_id"] = payload.pop(alias)
                break
    minor = payload.pop("amount_minor", None)
    primary_minor = payload.pop("amount_primary_minor", None)
    if minor is None:
        minor = primary_minor
    amount = payload.pop("amount", None)
    amount_rub = payload.pop("amount_rub", None)
    if minor is not None:
        payload["amount"] = coerce_amount_minor(minor)
    elif amount is not None:
        payload["amount"] = coerce_amount_minor(amount)
    elif amount_rub is not None:
        # amount_rub in Finatic API is historical alias for minor units (kopecks).
        payload["amount"] = coerce_amount_minor(amount_rub)

    if "transaction_date" not in payload:
        for alias in ("date", "occurred_at", "datetime"):
            if payload.get(alias) is not None:
                payload["transaction_date"] = payload.pop(alias)
                break

    raw_type = str(payload.get("transaction_type") or "").strip().upper()
    if raw_type in ("INCOME", "EXPENSE", "TRANSFER"):
        payload.setdefault("direction", raw_type)
        payload["transaction_type"] = "ACTUAL"
    elif raw_type not in ("ACTUAL", "PLANNED", ""):
        payload["transaction_type"] = "ACTUAL"
    elif not raw_type:
        payload["transaction_type"] = "ACTUAL"

    if "direction" not in payload and str(payload.get("type") or "").upper() in (
        "INCOME",
        "EXPENSE",
        "TRANSFER",
    ):
        payload["direction"] = str(payload.pop("type")).upper()

    for junk in ("currency_code", "currency", "account_id", "item_id", "type", "date"):
        payload.pop(junk, None)
    return payload


def create_plan_with_transactions_mcp(
    db: Session,
    user: User,
    plan: dict[str, Any],
    transactions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Создать Plan и пакет PLANNED-транзакций под ним (основной путь планирования через ИИ)."""
    from plans import create_plan_with_transactions
    from schemas import PlanWithTransactionsCreate, PlanCreate, TransactionCreate

    plan_body = dict(plan or {})
    plan_body.pop("related_item_id", None)  # план не привязан к одному активу
    plan_body.setdefault("source", "AI")
    tx_payloads: list[TransactionCreate] = []
    parts_by_index: list[list[TransactionSplitPartCreate] | None] = []
    income_count = 0
    expense_count = 0
    for raw in transactions or []:
        payload = _coerce_ai_transaction_payload(dict(raw or {}))
        parts_by_index.append(_parse_parts(payload.pop("parts", None)))
        payload["transaction_type"] = str(
            payload.get("transaction_type") or "PLANNED"
        ).strip().upper()
        if payload["transaction_type"] not in ("ACTUAL", "PLANNED"):
            raise HTTPException(
                status_code=400,
                detail="transaction_type must be ACTUAL or PLANNED",
            )
        # Плановые из ИИ подтверждены (не UNCONFIRMED import)
        if payload["transaction_type"] == "PLANNED":
            payload.setdefault("status", "CONFIRMED")
        else:
            payload.setdefault("status", "UNCONFIRMED")
        direction = str(payload.get("direction") or "").strip().upper()
        if direction == "INCOME":
            income_count += 1
        elif direction == "EXPENSE":
            expense_count += 1
        tx_payloads.append(TransactionCreate.model_validate(payload))

    if "direction" not in plan_body or not plan_body.get("direction"):
        plan_body["direction"] = (
            "INCOME" if income_count > expense_count else "EXPENSE"
        )

    data = PlanWithTransactionsCreate(
        plan=PlanCreate.model_validate(plan_body),
        transactions=tx_payloads,
    )
    out = create_plan_with_transactions(data, db, user)
    tx_rows: list[dict[str, Any]] = []
    for tx_model, parts in zip(out.transactions, parts_by_index):
        row = tx_model.model_dump(mode="json")
        if parts:
            parent_tx = (
                db.query(Transaction)
                .filter(Transaction.id == tx_model.id, Transaction.user_id == user.id)
                .with_for_update()
                .first()
            )
            if parent_tx is None:
                raise HTTPException(status_code=400, detail="Created transaction not found")
            split_out = _split_transaction_impl(
                db,
                user,
                parent_tx,
                TransactionSplitCreate(parts=parts),
                commit=True,
            )
            row["is_split_parent"] = True
            row["part_ids"] = [p.id for p in split_out.parts]
        tx_rows.append(row)
    return {
        "ok": True,
        "plan": out.plan.model_dump(mode="json"),
        "transactions": tx_rows,
        "created_transactions": len(tx_rows),
    }


def create_transactions_batch(
    db: Session,
    user: User,
    payloads: list[dict[str, Any]],
) -> dict[str, Any]:
    """Create transactions as UNCONFIRMED; optional transaction_type and parts split."""
    results: list[dict[str, Any]] = []
    for index, raw in enumerate(payloads):
        try:
            payload = _coerce_ai_transaction_payload(dict(raw or {}))
            parts_raw = payload.pop("parts", None)
            tx_type = str(payload.get("transaction_type") or "ACTUAL").strip().upper()
            if tx_type not in ("ACTUAL", "PLANNED"):
                raise HTTPException(
                    status_code=400,
                    detail="transaction_type must be ACTUAL or PLANNED",
                )
            parts = _parse_parts(parts_raw)
            data = TransactionCreate.model_validate(
                {
                    **payload,
                    "transaction_type": tx_type,
                    "status": "UNCONFIRMED",
                }
            )
            tx = _create_transaction_impl(db, user, data)
            tx.source = AI_MCP_IMPORT_SOURCE
            db.add(tx)
            db.flush()
            part_ids: list[int] = []
            if parts is not None:
                split_out = _split_transaction_impl(
                    db,
                    user,
                    tx,
                    TransactionSplitCreate(parts=parts),
                    commit=False,
                )
                part_ids = [p.id for p in split_out.parts]
            db.commit()
            db.refresh(tx)
            row: dict[str, Any] = {
                "index": index,
                "ok": True,
                "id": tx.id,
                "status": tx.status,
                "source": tx.source,
                "transaction_type": tx.transaction_type,
                "plan_id": tx.plan_id,
                "realizes_planned_id": tx.realizes_planned_id,
            }
            if part_ids:
                row["part_ids"] = part_ids
                row["is_split_parent"] = True
            results.append(row)
        except HTTPException as exc:
            db.rollback()
            err = _normalize_mcp_error(exc.detail)
            results.append(
                {
                    "index": index,
                    "ok": False,
                    "status_code": exc.status_code,
                    **err,
                }
            )
        except Exception as exc:  # noqa: BLE001 — surface validation errors to MCP client
            db.rollback()
            err = _normalize_mcp_error(getattr(exc, "errors", lambda: None)() or str(exc))
            results.append(
                {
                    "index": index,
                    "ok": False,
                    **err,
                }
            )
    created = sum(1 for r in results if r.get("ok"))
    note = (
        "Saved with status UNCONFIRMED (awaiting confirmation). "
        "They already exist in the DB: do not recreate them; use confirm_transactions with their ids."
        if created
        else "Nothing was saved: see results[].error and fix the payload before retrying."
    )
    return {
        "created": created,
        "failed": len(payloads) - created,
        "total": len(payloads),
        "all_succeeded": created == len(payloads),
        "note": note,
        "results": results,
    }


def split_transaction_mcp(
    db: Session,
    user: User,
    tx_id: int,
    parts: list[dict[str, Any]],
) -> dict[str, Any]:
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .with_for_update()
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Cannot split deleted transaction")
    parsed = _parse_parts(parts)
    assert parsed is not None
    out = _split_transaction_impl(db, user, tx, TransactionSplitCreate(parts=parsed), commit=True)
    return {
        "ok": True,
        "parent_id": out.parent.id,
        "part_ids": [p.id for p in out.parts],
        "parts": [
            {
                "id": p.id,
                "amount_minor": p.amount_primary_minor,
                "category_id": p.category_id,
                "comment": p.comment,
            }
            for p in out.parts
        ],
    }


def _mark_ai_source(db: Session, tx: Transaction) -> Transaction:
    tx.source = AI_MCP_IMPORT_SOURCE
    if tx.status is None or tx.status == "CONFIRMED":
        tx.status = "UNCONFIRMED"
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return tx


def _coerce_amount_fields(payload: dict[str, Any]) -> dict[str, Any]:
    out = dict(payload or {})
    for key in ("amount", "amount_rub", "amount_minor", "amount_primary_minor"):
        if out.get(key) is not None:
            out[key] = coerce_amount_minor(out[key])
    return out


def create_debt_transaction_mcp(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    data = TransactionDebtsCreate.model_validate(
        {**_coerce_amount_fields(payload), "status": "UNCONFIRMED"}
    )
    tx = create_debts_transaction(data, db, user)
    tx = _mark_ai_source(db, tx)
    return {"ok": True, "id": tx.id, "status": tx.status, "source": tx.source, "direction": tx.direction}


def create_they_paid_for_me_mcp(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    data = TransactionTheyPaidForMeCreate.model_validate(_coerce_amount_fields(payload))
    tx = create_they_paid_for_me_transaction(data, db, user)
    tx = _mark_ai_source(db, tx)
    return {"ok": True, "id": tx.id, "status": tx.status, "source": tx.source, "direction": tx.direction}


def create_loan_repayment_mcp(
    db: Session,
    user: User,
    *,
    pay_from_item_id: int,
    liability_item_id: int,
    total_amount: int,
    interest_amount: int,
    category_id: int | None,
    transaction_date: datetime,
    comment: str | None = None,
    timezone: str | None = None,
    transaction_type: str = "ACTUAL",
    plan_id: int | None = None,
    expense_related_item_id: int | None = None,
    expense_asset_link_type: str | None = None,
) -> dict[str, Any]:
    """Как кнопка «Погашение кредитов»: родитель + расход процентов + перевод основного долга.

    transaction_type=PLANNED — тот же состав для графика. plan_id вешается на родителя;
    расход процентов и перевод основного долга наследуют план.
    """
    tx_type = str(transaction_type or "ACTUAL").strip().upper()
    if tx_type not in ("ACTUAL", "PLANNED"):
        raise HTTPException(
            status_code=400,
            detail="transaction_type must be ACTUAL or PLANNED",
        )
    if total_amount <= 0 or interest_amount < 0:
        raise HTTPException(status_code=400, detail="Amounts must be non-negative and total_amount > 0")
    if interest_amount > total_amount:
        raise HTTPException(status_code=400, detail="interest_amount cannot exceed total_amount")
    pay_from = db.get(Item, pay_from_item_id)
    liability = db.get(Item, liability_item_id)
    if not pay_from or pay_from.user_id != user.id:
        raise HTTPException(status_code=400, detail="pay_from_item_id not found")
    if not liability or liability.user_id != user.id:
        raise HTTPException(status_code=400, detail="liability_item_id not found")
    if (pay_from.currency_code or "RUB").upper() != (liability.currency_code or "RUB").upper():
        raise HTTPException(status_code=400, detail="pay_from and liability must share the same currency")
    principal = total_amount - interest_amount
    expense_link_type = str(expense_asset_link_type or "ASSET_EXPENSE").strip().upper()
    if expense_link_type not in ("ASSET_PURCHASE", "ASSET_INVESTMENT", "ASSET_EXPENSE"):
        raise HTTPException(
            status_code=400,
            detail="expense_asset_link_type must be ASSET_EXPENSE, ASSET_PURCHASE or ASSET_INVESTMENT",
        )
    if expense_related_item_id is not None:
        linked_asset = db.get(Item, expense_related_item_id)
        if not linked_asset or linked_asset.user_id != user.id:
            raise HTTPException(status_code=400, detail="expense_related_item_id not found")
    # Факт из ИИ остаётся на подтверждении. Плановое совпадает с кнопкой в приложении: CONFIRMED.
    status = "CONFIRMED" if tx_type == "PLANNED" else "UNCONFIRMED"
    base = {
        "transaction_date": transaction_date,
        "timezone": timezone,
        "primary_item_id": pay_from_item_id,
        "transaction_type": tx_type,
        "status": status,
        "comment": comment,
    }
    parent_body: dict[str, Any] = {
        **base,
        "amount_primary_minor": total_amount,
        "direction": "EXPENSE",
        "category_id": category_id,
        "is_split_parent": True,
    }
    if expense_related_item_id is not None:
        parent_body["related_item_id"] = expense_related_item_id
        parent_body["asset_link_type"] = expense_link_type
    if plan_id is not None:
        parent_body["plan_id"] = plan_id
    parent = _create_transaction_impl(
        db,
        user,
        TransactionCreate.model_validate(parent_body),
    )
    parent.source = AI_MCP_IMPORT_SOURCE
    db.add(parent)
    db.flush()
    interest_tx = None
    if interest_amount > 0:
        interest_body: dict[str, Any] = {
            **base,
            "amount_primary_minor": interest_amount,
            "direction": "EXPENSE",
            "category_id": category_id,
            "related_item_id": expense_related_item_id or liability_item_id,
            "asset_link_type": expense_link_type if expense_related_item_id else "ASSET_EXPENSE",
            "parent_transaction_id": parent.id,
        }
        if plan_id is not None:
            interest_body["plan_id"] = plan_id
        interest_tx = _create_transaction_impl(
            db,
            user,
            TransactionCreate.model_validate(interest_body),
        )
        interest_tx.source = AI_MCP_IMPORT_SOURCE
        db.add(interest_tx)
        db.flush()
    principal_tx = None
    if principal > 0:
        principal_body: dict[str, Any] = {
            **base,
            "amount_primary_minor": principal,
            "direction": "TRANSFER",
            "counterparty_item_id": liability_item_id,
            "category_id": None,
            "parent_transaction_id": parent.id,
        }
        if plan_id is not None:
            principal_body["plan_id"] = plan_id
        principal_tx = _create_transaction_impl(
            db,
            user,
            TransactionCreate.model_validate(principal_body),
        )
        principal_tx.source = AI_MCP_IMPORT_SOURCE
        db.add(principal_tx)
        db.flush()
    db.commit()
    return {
        "ok": True,
        "parent_id": parent.id,
        "interest_id": interest_tx.id if interest_tx else None,
        "principal_id": principal_tx.id if principal_tx else None,
        "status": status,
        "transaction_type": tx_type,
        "plan_id": parent.plan_id,
    }


def _transaction_to_create_dict(tx: Transaction) -> dict[str, Any]:
    return {
        "transaction_date": tx.transaction_date,
        "primary_item_id": tx.primary_item_id,
        "counterparty_item_id": tx.counterparty_item_id,
        "counterparty_id": tx.counterparty_id,
        "amount_primary_minor": tx.amount_primary_minor,
        "amount_counterparty": tx.amount_counterparty,
        "primary_quantity_lots": tx.primary_quantity_lots,
        "counterparty_quantity_lots": tx.counterparty_quantity_lots,
        "primary_quantity_units": float(tx.primary_quantity_units)
        if tx.primary_quantity_units is not None
        else None,
        "counterparty_quantity_units": float(tx.counterparty_quantity_units)
        if tx.counterparty_quantity_units is not None
        else None,
        "direction": tx.direction,
        "transaction_type": tx.transaction_type,
        "category_id": tx.category_id,
        "comment": tx.comment,
        "related_item_id": tx.related_item_id,
        "asset_link_type": tx.asset_link_type,
        "status": tx.status,
        "parent_transaction_id": tx.parent_transaction_id,
        "is_split_parent": bool(tx.is_split_parent),
        "plan_id": tx.plan_id,
        "realizes_planned_id": tx.realizes_planned_id,
        "timezone": tx.timezone,
    }


def _tx_sample_row(tx: Transaction) -> dict[str, Any]:
    return {
        "id": tx.id,
        "transaction_date": tx.transaction_date.isoformat() if tx.transaction_date else None,
        "direction": tx.direction,
        "status": tx.status,
        "amount_minor": tx.amount_primary_minor,
        "comment": tx.comment,
        "category_id": tx.category_id,
        "source": tx.source,
        "deleted_at": tx.deleted_at.isoformat() if tx.deleted_at else None,
    }


def _select_transactions_for_bulk(
    db: Session,
    user: User,
    *,
    ids: list[int] | None,
    filters: dict[str, Any] | None,
    limit: int = BULK_MAX,
    include_deleted: bool = False,
    deleted_only: bool = False,
) -> list[Transaction]:
    if ids:
        cond = [
            Transaction.user_id == user.id,
            Transaction.id.in_(ids),
        ]
        if deleted_only:
            cond.append(Transaction.deleted_at.isnot(None))
        elif not include_deleted:
            cond.append(Transaction.deleted_at.is_(None))
        rows = list(db.execute(select(Transaction).where(*cond)).scalars())
        by_id = {t.id: t for t in rows}
        return [by_id[i] for i in ids if i in by_id]
    flt = filters or {}
    stmt = _apply_transaction_filters(
        select(Transaction),
        user,
        comment_query=flt.get("comment_query"),
        date_from=flt.get("date_from"),
        date_to=flt.get("date_to"),
        item_ids=flt.get("item_ids"),
        category_ids=flt.get("category_ids"),
        counterparty_ids=flt.get("counterparty_ids"),
        direction=flt.get("direction"),
        status=flt.get("status"),
        transaction_type=flt.get("transaction_type"),
        sources=flt.get("sources"),
        exclude_sources=flt.get("exclude_sources"),
        include_deleted=bool(flt.get("include_deleted", include_deleted)),
        deleted_only=bool(flt.get("deleted_only", deleted_only)),
    ).order_by(Transaction.id.asc()).limit(max(1, min(limit, BULK_MAX)))
    return list(db.execute(stmt).scalars())


def confirm_transactions_batch(
    db: Session,
    user: User,
    *,
    ids: list[int] | None = None,
    filters: dict[str, Any] | None = None,
    status: str = "CONFIRMED",
    apply: bool | None = None,
) -> dict[str, Any]:
    if status not in ("CONFIRMED", "UNCONFIRMED"):
        raise HTTPException(
            status_code=400,
            detail=(
                "confirm_transactions only supports CONFIRMED|UNCONFIRMED. "
                "For SKIPPED use skip_planned_transaction / unskip_planned_transaction; "
                "for REALIZED use link_actual_to_planned."
            ),
        )
    using_filters = bool(filters) and not ids
    do_apply = True if ids and apply is None else bool(apply)
    rows = _select_transactions_for_bulk(db, user, ids=ids, filters=filters)
    sample = [_tx_sample_row(t) for t in rows[:20]]
    if not do_apply:
        return {
            "apply": False,
            "matched": len(rows),
            "sample": sample,
            "target_status": status,
            "using_filters": using_filters,
        }
    if len(rows) > BULK_MAX:
        raise HTTPException(status_code=400, detail=f"Batch too large; max {BULK_MAX}")
    updated = 0
    results = []
    for tx in rows:
        before = tx.status
        if tx.status != status:
            tx.status = status
            db.add(tx)
            updated += 1
        results.append({"id": tx.id, "ok": True, "status": status, "changed": before != status})
    db.commit()
    return {"apply": True, "matched": len(rows), "updated": updated, "results": results}


def update_transaction_partial(
    db: Session,
    user: User,
    tx_id: int,
    patch: dict[str, Any],
) -> dict[str, Any]:
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == user.id)
        .first()
    )
    if not tx or tx.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Transaction not found")
    merged = _transaction_to_create_dict(tx)
    allowed = {
        "comment",
        "category_id",
        "counterparty_id",
        "primary_item_id",
        "counterparty_item_id",
        "amount",
        "amount_primary_minor",
        "amount_counterparty",
        "direction",
        "transaction_date",
        "transaction_type",
        "related_item_id",
        "asset_link_type",
        "status",
        "primary_quantity_lots",
        "counterparty_quantity_lots",
        "primary_quantity_units",
        "counterparty_quantity_units",
        "timezone",
        "plan_id",
        "realizes_planned_id",
    }
    unknown = [k for k in patch if k not in allowed]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unsupported patch fields: {unknown}")
    if "status" in patch:
        target = patch.get("status")
        if target == "SKIPPED":
            updated = skip_planned_transaction_impl(db, user, tx_id)
            return {
                "ok": True,
                "id": updated.id,
                "status": updated.status,
                "comment": updated.comment,
                "category_id": updated.category_id,
                "amount_minor": updated.amount_primary_minor,
                "plan_id": updated.plan_id,
                "realizes_planned_id": updated.realizes_planned_id,
                "realizing_actual_id": None,
            }
        if tx.status == "SKIPPED" and target in ("CONFIRMED", "UNCONFIRMED"):
            updated = unskip_planned_transaction_impl(db, user, tx_id)
            return {
                "ok": True,
                "id": updated.id,
                "status": updated.status,
                "comment": updated.comment,
                "category_id": updated.category_id,
                "amount_minor": updated.amount_primary_minor,
                "plan_id": updated.plan_id,
                "realizes_planned_id": updated.realizes_planned_id,
                "realizing_actual_id": None,
            }
        if target == "REALIZED":
            raise HTTPException(
                status_code=400,
                detail="Use link_actual_to_planned to mark planned as REALIZED",
            )
    for key, value in patch.items():
        if key in ("amount", "amount_primary_minor"):
            merged["amount_primary_minor"] = value
        else:
            merged[key] = value
    data = TransactionCreate.model_validate(merged)
    updated = _update_transaction_impl(db, user, tx_id, data)
    return {
        "ok": True,
        "id": updated.id,
        "status": updated.status,
        "comment": updated.comment,
        "category_id": updated.category_id,
        "amount_minor": updated.amount_primary_minor,
        "plan_id": updated.plan_id,
        "realizes_planned_id": updated.realizes_planned_id,
        "realizing_actual_id": (
            _find_realizing_actual_id(db, user, updated.id)
            if updated.transaction_type == "PLANNED"
            else None
        ),
    }


def link_actual_to_planned_mcp(
    db: Session,
    user: User,
    *,
    actual_id: int,
    planned_id: int,
) -> dict[str, Any]:
    """Связать ACTUAL → PLANNED (1:1). Плановая становится REALIZED."""
    actual = (
        db.query(Transaction)
        .filter(
            Transaction.id == actual_id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .first()
    )
    if not actual:
        raise HTTPException(status_code=404, detail="Actual transaction not found")
    if actual.transaction_type != "ACTUAL":
        raise HTTPException(
            status_code=400,
            detail="actual_id must be an ACTUAL transaction",
        )
    planned = (
        db.query(Transaction)
        .filter(
            Transaction.id == planned_id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .first()
    )
    if not planned or planned.transaction_type != "PLANNED":
        raise HTTPException(
            status_code=400,
            detail="planned_id must be an existing PLANNED transaction",
        )
    merged = _transaction_to_create_dict(actual)
    merged["realizes_planned_id"] = planned_id
    data = TransactionCreate.model_validate(merged)
    updated = _update_transaction_impl(db, user, actual_id, data)
    db.refresh(planned)
    return {
        "ok": True,
        "actual_id": updated.id,
        "planned_id": planned_id,
        "realizes_planned_id": updated.realizes_planned_id,
        "planned_status": planned.status,
        "plan_id": updated.plan_id,
    }


def unlink_actual_from_planned_mcp(
    db: Session,
    user: User,
    *,
    actual_id: int | None = None,
    planned_id: int | None = None,
) -> dict[str, Any]:
    """Снять связь план↔факт. Можно передать actual_id или planned_id."""
    if actual_id is None and planned_id is None:
        raise HTTPException(
            status_code=400,
            detail="Provide actual_id or planned_id",
        )
    actual: Transaction | None = None
    if actual_id is not None:
        actual = (
            db.query(Transaction)
            .filter(
                Transaction.id == actual_id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
            )
            .first()
        )
        if not actual:
            raise HTTPException(status_code=404, detail="Actual transaction not found")
        if actual.transaction_type != "ACTUAL":
            raise HTTPException(
                status_code=400,
                detail="actual_id must be an ACTUAL transaction",
            )
    else:
        assert planned_id is not None
        found_id = _find_realizing_actual_id(db, user, planned_id)
        if found_id is None:
            raise HTTPException(
                status_code=404,
                detail="No ACTUAL linked to this planned transaction",
            )
        actual = (
            db.query(Transaction)
            .filter(
                Transaction.id == found_id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
            )
            .first()
        )
        if not actual:
            raise HTTPException(status_code=404, detail="Actual transaction not found")

    previous_planned_id = actual.realizes_planned_id
    if previous_planned_id is None:
        return {
            "ok": True,
            "actual_id": actual.id,
            "planned_id": None,
            "changed": False,
            "message": "No realize link to remove",
        }

    merged = _transaction_to_create_dict(actual)
    merged["realizes_planned_id"] = None
    data = TransactionCreate.model_validate(merged)
    updated = _update_transaction_impl(db, user, actual.id, data)
    planned_status = None
    if previous_planned_id is not None:
        planned = (
            db.query(Transaction)
            .filter(Transaction.id == previous_planned_id, Transaction.user_id == user.id)
            .first()
        )
        planned_status = planned.status if planned else None
    return {
        "ok": True,
        "actual_id": updated.id,
        "planned_id": previous_planned_id,
        "realizes_planned_id": updated.realizes_planned_id,
        "planned_status": planned_status,
        "changed": True,
    }


def skip_planned_transaction_mcp(
    db: Session,
    user: User,
    *,
    planned_id: int,
) -> dict[str, Any]:
    """Закрыть PLANNED без ACTUAL (SKIPPED). План остаётся в отчётах, факт = 0."""
    planned = (
        db.query(Transaction)
        .filter(
            Transaction.id == planned_id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .first()
    )
    if not planned:
        raise HTTPException(status_code=404, detail="Planned transaction not found")
    if planned.transaction_type != "PLANNED":
        raise HTTPException(
            status_code=400,
            detail="planned_id must be a PLANNED transaction",
        )
    previous_status = planned.status
    updated = skip_planned_transaction_impl(db, user, planned_id)
    return {
        "ok": True,
        "planned_id": updated.id,
        "status": updated.status,
        "previous_status": previous_status,
        "changed": previous_status != updated.status,
    }


def unskip_planned_transaction_mcp(
    db: Session,
    user: User,
    *,
    planned_id: int,
) -> dict[str, Any]:
    """Вернуть SKIPPED PLANNED в открытый план (UNCONFIRMED)."""
    planned = (
        db.query(Transaction)
        .filter(
            Transaction.id == planned_id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .first()
    )
    if not planned:
        raise HTTPException(status_code=404, detail="Planned transaction not found")
    if planned.transaction_type != "PLANNED":
        raise HTTPException(
            status_code=400,
            detail="planned_id must be a PLANNED transaction",
        )
    previous_status = planned.status
    updated = unskip_planned_transaction_impl(db, user, planned_id)
    return {
        "ok": True,
        "planned_id": updated.id,
        "status": updated.status,
        "previous_status": previous_status,
        "changed": previous_status != updated.status,
    }


def update_transactions_batch(
    db: Session,
    user: User,
    *,
    ids: list[int] | None = None,
    filters: dict[str, Any] | None = None,
    patch: dict[str, Any],
    apply: bool | None = None,
) -> dict[str, Any]:
    unsafe = [k for k in patch if k not in BULK_SAFE_PATCH_FIELDS]
    if unsafe:
        return {
            "ok": False,
            "error_code": "BULK_UNSAFE_FIELDS",
            "error": (
                "Bulk update only allows comment/comment_find/comment_replace/"
                "category_id/counterparty_id/status. Use update_transaction for other fields."
            ),
            "fields": unsafe,
        }
    if "status" in patch and patch["status"] not in ("CONFIRMED", "UNCONFIRMED"):
        raise HTTPException(
            status_code=400,
            detail=(
                "Bulk status only supports CONFIRMED|UNCONFIRMED. "
                "Use skip_planned_transaction / link_actual_to_planned."
            ),
        )
    using_filters = bool(filters) and not ids
    do_apply = True if ids and apply is None else bool(apply)
    rows = _select_transactions_for_bulk(db, user, ids=ids, filters=filters)
    sample = [_tx_sample_row(t) for t in rows[:20]]
    if not do_apply:
        return {"apply": False, "matched": len(rows), "sample": sample, "using_filters": using_filters}
    if len(rows) > BULK_MAX:
        raise HTTPException(status_code=400, detail=f"Batch too large; max {BULK_MAX}")

    find = patch.get("comment_find")
    replace = patch.get("comment_replace")
    updated = 0
    results = []
    for tx in rows:
        try:
            if tx.direction == "TRANSFER" and (
                "category_id" in patch or "counterparty_id" in patch
            ):
                results.append(
                    {
                        "id": tx.id,
                        "ok": False,
                        "error_code": "TRANSFER_FIELD_FORBIDDEN",
                        "error": "category_id/counterparty_id not allowed for TRANSFER",
                    }
                )
                continue
            changed = False
            if "comment" in patch:
                tx.comment = patch.get("comment")
                changed = True
            if find is not None:
                current = tx.comment or ""
                if str(find) in current:
                    tx.comment = current.replace(str(find), "" if replace is None else str(replace))
                    changed = True
            if "category_id" in patch:
                tx.category_id = patch.get("category_id")
                changed = True
            if "counterparty_id" in patch:
                tx.counterparty_id = patch.get("counterparty_id")
                changed = True
            if "status" in patch:
                tx.status = patch["status"]
                changed = True
            if changed:
                db.add(tx)
                updated += 1
            results.append({"id": tx.id, "ok": True, "changed": changed})
        except Exception as exc:  # noqa: BLE001
            results.append({"id": tx.id, "ok": False, "error": str(exc)})
    db.commit()
    return {"apply": True, "matched": len(rows), "updated": updated, "results": results}


def delete_transactions_batch(
    db: Session,
    user: User,
    *,
    ids: list[int] | None = None,
    filters: dict[str, Any] | None = None,
    apply: bool | None = None,
) -> dict[str, Any]:
    using_filters = bool(filters) and not ids
    do_apply = True if ids and apply is None else bool(apply)
    rows = _select_transactions_for_bulk(db, user, ids=ids, filters=filters)
    sample = [_tx_sample_row(t) for t in rows[:20]]
    if not do_apply:
        return {"apply": False, "matched": len(rows), "sample": sample, "using_filters": using_filters}
    if len(rows) > BULK_MAX:
        raise HTTPException(status_code=400, detail=f"Batch too large; max {BULK_MAX}")

    deleted = 0
    skipped = 0
    results = []
    parent_ids_to_check: set[int] = set()
    for tx in rows:
        if tx.deleted_at is not None:
            skipped += 1
            results.append({"id": tx.id, "ok": True, "skipped": True})
            continue
        locked = (
            db.query(Transaction)
            .filter(Transaction.id == tx.id, Transaction.user_id == user.id)
            .with_for_update()
            .first()
        )
        if not locked or locked.deleted_at is not None:
            skipped += 1
            results.append({"id": tx.id, "ok": True, "skipped": True})
            continue
        if locked.is_split_parent:
            children = (
                db.query(Transaction)
                .filter(
                    Transaction.parent_transaction_id == locked.id,
                    Transaction.user_id == user.id,
                    Transaction.deleted_at.is_(None),
                )
                .with_for_update()
                .all()
            )
            for child in children:
                _apply_transaction_soft_delete(db, user, child)
            # Split-parent обходит полный soft-delete; связь план↔факт всё равно снять.
            _clear_actual_realize_link(db, user, locked)
            locked.deleted_at = datetime.now(timezone.utc)
            deleted += 1
        else:
            if locked.parent_transaction_id is not None:
                parent_ids_to_check.add(int(locked.parent_transaction_id))
            _apply_transaction_soft_delete(db, user, locked)
            deleted += 1
        results.append({"id": tx.id, "ok": True, "deleted": True})
    db.commit()

    for parent_id in parent_ids_to_check:
        remaining = (
            db.query(Transaction)
            .filter(
                Transaction.parent_transaction_id == parent_id,
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
            )
            .count()
        )
        if remaining == 0:
            parent = (
                db.query(Transaction)
                .filter(Transaction.id == parent_id, Transaction.user_id == user.id)
                .with_for_update()
                .first()
            )
            if parent and parent.is_split_parent:
                _do_unsplit(db, user, parent)
                db.commit()

    return {
        "apply": True,
        "matched": len(rows),
        "deleted": deleted,
        "skipped": skipped,
        "results": results,
    }


def restore_transaction_mcp(db: Session, user: User, tx_id: int) -> dict[str, Any]:
    from transactions import restore_transaction

    out = restore_transaction(tx_id, db, user)
    dumped = out.model_dump(mode="json") if hasattr(out, "model_dump") else dict(out)
    return {"ok": True, "transaction": dumped, "id": dumped.get("id", tx_id)}


def restore_transactions_batch(
    db: Session,
    user: User,
    *,
    ids: list[int] | None = None,
    filters: dict[str, Any] | None = None,
    apply: bool | None = None,
) -> dict[str, Any]:
    from transactions import _apply_transaction_restore

    using_filters = bool(filters) and not ids
    do_apply = True if ids and apply is None else bool(apply)
    flt = dict(filters or {})
    if using_filters and not flt.get("include_deleted"):
        flt["deleted_only"] = True
    rows = _select_transactions_for_bulk(
        db,
        user,
        ids=ids,
        filters=flt if using_filters else None,
        include_deleted=True,
        deleted_only=bool(ids) or bool(flt.get("deleted_only", using_filters)),
    )
    sample = [_tx_sample_row(t) for t in rows[:20]]
    if not do_apply:
        return {
            "apply": False,
            "matched": len(rows),
            "sample": sample,
            "using_filters": using_filters,
        }
    if len(rows) > BULK_MAX:
        raise HTTPException(status_code=400, detail=f"Batch too large; max {BULK_MAX}")

    restored = 0
    skipped = 0
    results: list[dict[str, Any]] = []
    for tx in rows:
        locked = (
            db.query(Transaction)
            .filter(Transaction.id == tx.id, Transaction.user_id == user.id)
            .with_for_update()
            .first()
        )
        if not locked:
            skipped += 1
            results.append({"id": tx.id, "ok": False, "skipped": True})
            continue
        if locked.deleted_at is None:
            skipped += 1
            results.append({"id": locked.id, "ok": True, "skipped": True, "already_active": True})
            continue
        try:
            _apply_transaction_restore(db, user, locked)
            restored += 1
            results.append({"id": locked.id, "ok": True, "restored": True})
        except Exception as exc:  # noqa: BLE001
            results.append({"id": locked.id, "ok": False, "error": str(exc)})
    db.commit()
    return {
        "apply": True,
        "matched": len(rows),
        "restored": restored,
        "skipped": skipped,
        "results": results,
    }


def _counterparty_brief(out: Any) -> dict[str, Any]:
    from counterparties import counterparty_to_out

    if hasattr(out, "model_dump"):
        body = out.model_dump()
    else:
        body = counterparty_to_out(out).model_dump()
    return {
        "id": body.get("id"),
        "entity_type": body.get("entity_type"),
        "name": body.get("name"),
        "first_name": body.get("first_name"),
        "last_name": body.get("last_name"),
        "is_bank": bool(body.get("is_bank")),
        "synonyms": body.get("synonyms") or [],
        "user_synonyms": body.get("user_synonyms") or [],
        "logo_url": body.get("logo_url"),
        "photo_url": body.get("photo_url"),
        "source": body.get("source") or "MANUAL",
    }


def _pop_image_fields(payload: dict[str, Any]) -> tuple[str | None, str | None]:
    """Extract optional image fields from create/update payloads."""
    data = dict(payload or {})
    logo = data.pop("logo_base64", None)
    photo = data.pop("photo_base64", None)
    # Mutate caller's dict so schema validation does not see unknown fields.
    payload.clear()
    payload.update(data)
    return (
        str(logo) if logo is not None else None,
        str(photo) if photo is not None else None,
    )


def _resolve_image_input(
    *,
    image_base64: str | None = None,
    file: Any = None,
    image_url: str | None = None,
    max_bytes: int,
    max_dim: int,
    label: str,
) -> tuple[bytes, str, str]:
    from mcp_server.images import (
        OpenAIFile,
        decode_image_base64,
        download_url_bytes,
        load_image_from_openai_file,
        process_image_bytes,
    )

    if file is not None:
        return load_image_from_openai_file(
            file, max_bytes=max_bytes, max_dim=max_dim, label=label
        )
    if image_url:
        data = download_url_bytes(image_url)
        return process_image_bytes(data, max_bytes=max_bytes, max_dim=max_dim, label=label)
    if image_base64:
        return decode_image_base64(
            image_base64, max_bytes=max_bytes, max_dim=max_dim, label=label
        )
    raise HTTPException(
        status_code=400,
        detail="Provide file (ChatGPT download_url), image_url, or image_base64.",
    )


def set_counterparty_logo_mcp(
    db: Session,
    user: User,
    counterparty_id: int,
    image_base64: str | None = None,
    *,
    file: Any = None,
    image_url: str | None = None,
) -> dict[str, Any]:
    from counterparties import MAX_LOGO_BYTES, MAX_LOGO_DIM, counterparty_to_out

    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Нельзя редактировать удаленного контрагента.")
    if counterparty.entity_type != "LEGAL":
        raise HTTPException(status_code=400, detail="Логотип доступен только для ЮЛ/ИП.")

    data, _fmt, mime = _resolve_image_input(
        image_base64=image_base64,
        file=file,
        image_url=image_url,
        max_bytes=MAX_LOGO_BYTES,
        max_dim=MAX_LOGO_DIM,
        label="логотипа",
    )
    counterparty.logo_mime = mime
    counterparty.logo_data = data
    db.commit()
    db.refresh(counterparty)
    return {"ok": True, **_counterparty_brief(counterparty_to_out(counterparty))}


def set_counterparty_photo_mcp(
    db: Session,
    user: User,
    counterparty_id: int,
    image_base64: str | None = None,
    *,
    file: Any = None,
    image_url: str | None = None,
) -> dict[str, Any]:
    from counterparties import MAX_LOGO_BYTES, MAX_LOGO_DIM, counterparty_to_out

    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Нельзя редактировать удаленного контрагента.")
    if counterparty.entity_type != "PERSON":
        raise HTTPException(status_code=400, detail="Фотография доступна только для физических лиц.")

    data, _fmt, mime = _resolve_image_input(
        image_base64=image_base64,
        file=file,
        image_url=image_url,
        max_bytes=MAX_LOGO_BYTES,
        max_dim=MAX_LOGO_DIM,
        label="фотографии",
    )
    counterparty.photo_mime = mime
    counterparty.photo_data = data
    db.commit()
    db.refresh(counterparty)
    return {"ok": True, **_counterparty_brief(counterparty_to_out(counterparty))}


def set_category_photo_mcp(
    db: Session,
    user: User,
    category_id: int,
    image_base64: str | None = None,
    *,
    file: Any = None,
    image_url: str | None = None,
) -> dict[str, Any]:
    from categories import (
        MAX_PHOTO_BYTES,
        MAX_PHOTO_DIM,
        build_category_out,
        fetch_category,
        invalidate_category_cache,
    )
    from sqlalchemy import func

    category = fetch_category(db, user, category_id)
    if category.owner_user_id != user.id:
        raise HTTPException(
            status_code=403,
            detail="Загрузить фото может только владелец категории.",
        )

    data, _fmt, mime = _resolve_image_input(
        image_base64=image_base64,
        file=file,
        image_url=image_url,
        max_bytes=MAX_PHOTO_BYTES,
        max_dim=MAX_PHOTO_DIM,
        label="изображения",
    )
    category.photo_mime = mime
    category.photo_data = data
    category.photo_updated_at = func.now()
    db.commit()
    db.refresh(category)
    invalidate_category_cache(user.id)
    state = db.execute(
        select(UserCategoryState).where(
            UserCategoryState.user_id == user.id,
            UserCategoryState.category_id == category_id,
        )
    ).scalar_one_or_none()
    return {"ok": True, **_category_brief(build_category_out(category, state))}


def set_item_photo_mcp(
    db: Session,
    user: User,
    item_id: int,
    image_base64: str | None = None,
    *,
    file: Any = None,
    image_url: str | None = None,
) -> dict[str, Any]:
    from main import (
        ALLOWED_ITEM_PHOTO_FORMATS,
        MAX_ITEM_PHOTO_BYTES,
        MAX_ITEM_PHOTO_DIM,
        _FORMAT_TO_MIME,
        _apply_item_photo_url,
    )
    from sqlalchemy import func

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found.")
    if item.archived_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit archived item.")

    data, fmt, mime = _resolve_image_input(
        image_base64=image_base64,
        file=file,
        image_url=image_url,
        max_bytes=MAX_ITEM_PHOTO_BYTES,
        max_dim=MAX_ITEM_PHOTO_DIM,
        label="фотографии",
    )
    if fmt not in ALLOWED_ITEM_PHOTO_FORMATS:
        raise HTTPException(status_code=400, detail="Недопустимый формат изображения.")
    item.photo_mime = _FORMAT_TO_MIME.get(fmt, mime)
    item.photo_data = data
    item.photo_updated_at = func.now()
    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    brief = _item_brief(item, db=db, as_of_date=date.today(), include_balance=True)
    brief["photo_url"] = getattr(item, "photo_url", None)
    return {"ok": True, **brief}


def upload_entity_image_mcp(
    db: Session,
    user: User,
    *,
    entity_type: str,
    entity_id: int,
    file: Any = None,
    image_base64: str | None = None,
    image_url: str | None = None,
) -> dict[str, Any]:
    """Upload/replace image for counterparty / category / item / plan (ChatGPT fileParams-friendly)."""
    kind = (entity_type or "").strip().lower()
    if kind not in {"counterparty", "category", "item", "plan"}:
        raise HTTPException(
            status_code=400,
            detail="entity_type must be counterparty | category | item | plan",
        )

    if kind == "counterparty":
        counterparty = db.get(Counterparty, entity_id)
        if not counterparty or counterparty.owner_user_id != user.id:
            raise HTTPException(status_code=404, detail="Контрагент не найден.")
        if counterparty.entity_type == "LEGAL":
            result = set_counterparty_logo_mcp(
                db, user, entity_id, image_base64, file=file, image_url=image_url
            )
            result["image_kind"] = "logo"
        else:
            result = set_counterparty_photo_mcp(
                db, user, entity_id, image_base64, file=file, image_url=image_url
            )
            result["image_kind"] = "photo"
        result["entity_type"] = "counterparty"
        return result

    if kind == "category":
        result = set_category_photo_mcp(
            db, user, entity_id, image_base64, file=file, image_url=image_url
        )
        result["entity_type"] = "category"
        result["image_kind"] = "photo"
        return result

    if kind == "plan":
        result = set_plan_photo_mcp(
            db, user, entity_id, image_base64, file=file, image_url=image_url
        )
        result["entity_type"] = "plan"
        result["image_kind"] = "photo"
        return result

    result = set_item_photo_mcp(
        db, user, entity_id, image_base64, file=file, image_url=image_url
    )
    result["entity_type"] = "item"
    result["image_kind"] = "photo"
    return result



def _category_brief(out: Any) -> dict[str, Any]:
    if hasattr(out, "model_dump"):
        body = out.model_dump()
    else:
        body = {
            "id": out.id,
            "name": out.name,
            "parent_id": out.parent_id,
            "scope": out.scope,
            "synonyms": getattr(out, "synonyms", None) or [],
            "icon_name": getattr(out, "icon_name", None),
            "enabled": getattr(out, "enabled", True),
            "photo_url": getattr(out, "photo_url", None),
        }
    return {
        "id": body.get("id"),
        "name": body.get("name"),
        "parent_id": body.get("parent_id"),
        "scope": body.get("scope"),
        "synonyms": body.get("synonyms") or [],
        "icon_name": body.get("icon_name"),
        "enabled": body.get("enabled", True),
        "photo_url": body.get("photo_url"),
        "source": body.get("source") or "MANUAL",
    }


def _goal_brief(goal: Any) -> dict[str, Any]:
    out = {
        "id": goal.id,
        "name": goal.name,
        "period": goal.period,
        "category_id": goal.category_id,
        "amount_rub": goal.amount_rub,
        "currency_code": getattr(goal, "currency_code", None) or "RUB",
        "custom_start_date": goal.custom_start_date.isoformat()
        if goal.custom_start_date
        else None,
        "custom_end_date": goal.custom_end_date.isoformat() if goal.custom_end_date else None,
        "deleted_at": goal.deleted_at.isoformat() if getattr(goal, "deleted_at", None) else None,
        "source": getattr(goal, "source", None) or "MANUAL",
    }
    if getattr(goal, "amount_base", None) is not None:
        out["amount_base"] = goal.amount_base
        out["base_currency"] = getattr(goal, "base_currency", None) or "RUB"
    return out


def _mark_row_ai_source(db: Session, row: Any) -> Any:
    """Пометить ORM-строку как созданную ИИ и закоммитить."""
    if row is None:
        return None
    row.source = AI_ENTITY_SOURCE
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _mark_ai_source_by_id(db: Session, model: type, entity_id: int) -> Any:
    row = db.get(model, int(entity_id))
    return _mark_row_ai_source(db, row)


def get_goals(db: Session, user: User, *, include_deleted: bool = False) -> list[dict[str, Any]]:
    from goals import list_goals

    goals = list_goals(include_deleted=include_deleted, deleted_only=False, db=db, user=user)
    return [_goal_brief(g) for g in goals]


def _plan_brief(plan: Plan, metrics: dict[str, int] | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": plan.id,
        "name": plan.name,
        "comment": plan.comment,
        "direction": getattr(plan, "direction", None) or "EXPENSE",
        "source": getattr(plan, "source", None) or "MANUAL",
        "deleted_at": plan.deleted_at.isoformat() if plan.deleted_at else None,
        "created_at": plan.created_at.isoformat() if plan.created_at else None,
    }
    if metrics:
        out.update(metrics)
    return out


def get_plans(
    db: Session,
    user: User,
    *,
    include_deleted: bool = False,
) -> list[dict[str, Any]]:
    from plans import _to_plan_out

    q = (
        db.query(Plan)
        .options(selectinload(Plan.transactions))
        .filter(Plan.user_id == user.id)
    )
    if not include_deleted:
        q = q.filter(Plan.deleted_at.is_(None))
    plans = q.order_by(Plan.created_at.desc()).all()
    return [_to_plan_out(plan, None, db, user).model_dump(mode="json") for plan in plans]


def get_plan(db: Session, user: User, plan_id: int) -> dict[str, Any]:
    from plans import get_plan_or_404, _to_plan_out

    plan = get_plan_or_404(db, user, plan_id)
    return _to_plan_out(plan, None, db, user).model_dump(mode="json")


def create_plan_mcp(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    """Создать пустой Plan (без транзакций). source по умолчанию AI."""
    from plans import create_plan
    from schemas import PlanCreate

    body = dict(payload or {})
    body.pop("related_item_id", None)
    body.setdefault("source", "AI")
    data = PlanCreate.model_validate(body)
    out = create_plan(data, db, user)
    return {"ok": True, "plan": out.model_dump(mode="json")}


def update_plan_mcp(
    db: Session, user: User, plan_id: int, payload: dict[str, Any]
) -> dict[str, Any]:
    """Обновить name / comment / direction плана."""
    from plans import update_plan
    from schemas import PlanUpdate

    body = dict(payload or {})
    body.pop("related_item_id", None)
    body.pop("source", None)  # source не меняется через update API
    data = PlanUpdate.model_validate(body)
    out = update_plan(plan_id, data, db, user)
    return {"ok": True, "plan": out.model_dump(mode="json")}


def delete_plan_mcp(
    db: Session,
    user: User,
    plan_id: int,
    *,
    soft_delete_planned: bool = True,
) -> dict[str, Any]:
    """Soft-delete плана; по умолчанию также soft-delete нереализованных PLANNED."""
    from plans import delete_plan

    delete_plan(plan_id, soft_delete_planned=soft_delete_planned, db=db, user=user)
    return {
        "ok": True,
        "id": plan_id,
        "soft_delete_planned": soft_delete_planned,
    }


def attach_transactions_to_plan_mcp(
    db: Session,
    user: User,
    plan_id: int,
    transaction_ids: list[int],
) -> dict[str, Any]:
    """Прикрепить существующие транзакции к плану (выставить plan_id)."""
    from plans import attach_transactions_to_plan
    from schemas import PlanAttachTransactions

    ids = [int(x) for x in (transaction_ids or [])]
    data = PlanAttachTransactions(transaction_ids=ids)
    out = attach_transactions_to_plan(plan_id, data, db, user)
    return {
        "ok": True,
        "plan": out.plan.model_dump(mode="json"),
        "attached": out.attached,
        "transaction_ids": out.transaction_ids,
    }


def set_plan_photo_mcp(
    db: Session,
    user: User,
    plan_id: int,
    image_base64: str | None = None,
    *,
    file: Any = None,
    image_url: str | None = None,
) -> dict[str, Any]:
    from plans import (
        ALLOWED_PHOTO_FORMATS,
        FORMAT_TO_MIME,
        MAX_PHOTO_BYTES,
        MAX_PHOTO_DIM,
        apply_plan_photo_url,
        get_plan_or_404,
        _to_plan_out,
    )
    from sqlalchemy import func

    plan = get_plan_or_404(db, user, plan_id)
    data, fmt, mime = _resolve_image_input(
        image_base64=image_base64,
        file=file,
        image_url=image_url,
        max_bytes=MAX_PHOTO_BYTES,
        max_dim=MAX_PHOTO_DIM,
        label="фотографии",
    )
    if fmt not in ALLOWED_PHOTO_FORMATS:
        raise HTTPException(status_code=400, detail="Недопустимый формат изображения.")
    plan.photo_mime = FORMAT_TO_MIME.get(fmt, mime)
    plan.photo_data = data
    plan.photo_updated_at = func.now()
    db.commit()
    db.refresh(plan)
    out = _to_plan_out(get_plan_or_404(db, user, plan.id), None, db, user)
    brief = out.model_dump(mode="json")
    brief["photo_url"] = apply_plan_photo_url(plan)
    return {"ok": True, "plan": brief}


def create_counterparty_mcp(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    from counterparties import create_counterparty, counterparty_to_out

    body = dict(payload or {})
    logo_b64, photo_b64 = _pop_image_fields(body)
    data = CounterpartyCreate.model_validate(body)
    out = create_counterparty(data, db, user)
    row = _mark_ai_source_by_id(db, Counterparty, int(out.id))
    if row is not None:
        out = counterparty_to_out(row, user_synonyms=[])
    result = {"ok": True, **_counterparty_brief(out)}
    cp_id = result["id"]
    if logo_b64:
        result = set_counterparty_logo_mcp(db, user, cp_id, logo_b64)
    if photo_b64:
        result = set_counterparty_photo_mcp(db, user, cp_id, photo_b64)
    return result


def update_counterparty_mcp(
    db: Session, user: User, counterparty_id: int, payload: dict[str, Any]
) -> dict[str, Any]:
    from counterparties import update_counterparty

    body = dict(payload or {})
    logo_b64, photo_b64 = _pop_image_fields(body)
    result: dict[str, Any] | None = None
    if body:
        data = CounterpartyUpdate.model_validate(body)
        out = update_counterparty(counterparty_id, data, db, user)
        result = {"ok": True, **_counterparty_brief(out)}
    if logo_b64:
        result = set_counterparty_logo_mcp(db, user, counterparty_id, logo_b64)
    if photo_b64:
        result = set_counterparty_photo_mcp(db, user, counterparty_id, photo_b64)
    if result is None:
        raise HTTPException(
            status_code=400,
            detail="Provide counterparty fields and/or logo_base64/photo_base64",
        )
    return result


def delete_counterparty_mcp(db: Session, user: User, counterparty_id: int) -> dict[str, Any]:
    from counterparties import delete_counterparty

    out = delete_counterparty(counterparty_id, db, user)
    return {"ok": True, "id": counterparty_id, **(out if isinstance(out, dict) else {})}


def create_category_mcp(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    from categories import build_category_out, create_category

    body = dict(payload or {})
    _logo, photo_b64 = _pop_image_fields(body)
    data = CategoryCreate.model_validate(body)
    out = create_category(data, db, user)
    row = _mark_ai_source_by_id(db, Category, int(out.id))
    if row is not None:
        out = build_category_out(row, None)
    result = {"ok": True, **_category_brief(out)}
    if photo_b64:
        result = set_category_photo_mcp(db, user, result["id"], photo_b64)
    return result


def update_category_mcp(
    db: Session,
    user: User,
    category_id: int,
    *,
    scope: str | None = None,
    enabled: bool | None = None,
    cascade_visibility: bool = True,
    icon_name: str | None = None,
    synonyms: list[str] | None = None,
    add_synonyms: list[str] | None = None,
    photo_base64: str | None = None,
) -> dict[str, Any]:
    """Patch category fields available in the app (no rename endpoint exists)."""
    from categories import (
        add_category_synonyms,
        update_category_icon,
        update_category_scope,
        update_category_synonyms,
        update_category_visibility,
    )

    if all(
        v is None
        for v in (scope, enabled, icon_name, synonyms, add_synonyms, photo_base64)
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                "Provide at least one of: scope, enabled, icon_name, synonyms, "
                "add_synonyms, photo_base64"
            ),
        )

    out: Any = None
    if scope is not None:
        out = update_category_scope(
            category_id, CategoryScopeUpdate.model_validate({"scope": scope}), db, user
        )
    if enabled is not None:
        out = update_category_visibility(
            category_id,
            CategoryVisibilityUpdate(enabled=enabled),
            cascade=cascade_visibility,
            db=db,
            user=user,
        )
    if icon_name is not None:
        # Explicit nulling: pass empty string to clear via normalize_icon if supported.
        out = update_category_icon(
            category_id, CategoryIconUpdate(icon_name=icon_name or None), db, user
        )
    if synonyms is not None:
        out = update_category_synonyms(
            category_id, CategorySynonymsUpdate(synonyms=synonyms), db, user
        )
    if add_synonyms:
        out = add_category_synonyms(
            category_id, CategorySynonymsAdd(add=add_synonyms), db, user
        )
    if photo_base64:
        return set_category_photo_mcp(db, user, category_id, photo_base64)
    assert out is not None
    return {"ok": True, **_category_brief(out)}


def delete_category_mcp(
    db: Session, user: User, category_id: int, *, cascade: bool = True
) -> dict[str, Any]:
    from categories import delete_category

    out = delete_category(category_id, cascade=cascade, db=db, user=user)
    return {"ok": True, "id": category_id, **(out if isinstance(out, dict) else {})}


def create_goal_mcp(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    from goals import create_goal
    from main import _user_base_currency

    data_payload = dict(payload)
    if not data_payload.get("currency_code"):
        data_payload["currency_code"] = _user_base_currency(user)
    data = GoalCreate.model_validate(data_payload)
    out = create_goal(data, db, user)
    row = db.get(Goal, out.id)
    if row is not None:
        _mark_row_ai_source(db, row)
    return {"ok": True, **_goal_brief(out)}


def update_goal_mcp(
    db: Session, user: User, goal_id: int, payload: dict[str, Any]
) -> dict[str, Any]:
    from goals import update_goal

    data_payload = dict(payload)
    if not data_payload.get("currency_code"):
        existing = db.get(Goal, goal_id)
        if existing is not None:
            data_payload["currency_code"] = (
                getattr(existing, "currency_code", None) or "RUB"
            )
    data = GoalCreate.model_validate(data_payload)
    goal = update_goal(goal_id, data, db, user)
    return {"ok": True, **_goal_brief(goal)}


def delete_goal_mcp(db: Session, user: User, goal_id: int) -> dict[str, Any]:
    from goals import delete_goal

    out = delete_goal(goal_id, db, user)
    return {"ok": True, "id": goal_id, **(out if isinstance(out, dict) else {})}


def get_plan_snapshots(
    db: Session,
    user: User,
    *,
    reason: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    from plan_snapshots import list_plan_snapshots

    rows = list_plan_snapshots(
        reason=reason,
        period_type=None,
        period_key=None,
        ensure_baselines=False,
        limit=limit,
        db=db,
        user=user,
    )
    return [
        {
            "id": row.id,
            "as_of": row.as_of.isoformat() if row.as_of else None,
            "reason": row.reason,
            "period_type": row.period_type,
            "period_key": row.period_key,
            "label": row.label,
            "comment": row.comment,
            "created_at": row.created_at.isoformat() if row.created_at else None,
            "plans_count": row.summary.plans_count,
            "planned_count": row.summary.planned_count,
            "budgets_count": row.summary.budgets_count,
        }
        for row in rows
    ]


def get_plan_snapshot_mcp(
    db: Session, user: User, snapshot_id: int
) -> dict[str, Any]:
    from plan_snapshots import get_plan_snapshot

    snap = get_plan_snapshot(snapshot_id, sections=None, db=db, user=user)
    return {
        "id": snap.id,
        "as_of": snap.as_of.isoformat() if snap.as_of else None,
        "reason": snap.reason,
        "period_type": snap.period_type,
        "period_key": snap.period_key,
        "label": snap.label,
        "comment": snap.comment,
        "created_at": snap.created_at.isoformat() if snap.created_at else None,
        "summary": snap.summary.model_dump(),
    }


def delete_plan_snapshot_mcp(
    db: Session, user: User, snapshot_id: int
) -> dict[str, Any]:
    from plan_snapshots import delete_plan_snapshot

    out = delete_plan_snapshot(snapshot_id, db, user)
    return {
        "ok": True,
        "id": snapshot_id,
        **(out if isinstance(out, dict) else {}),
    }


_AI_TYPE_ALIASES = {
    "card": "bank_card",
    "debit_card": "bank_card",
    "bank_card_debit": "bank_card",
    "credit_card": "bank_card",
    "bank_card_credit": "bank_card",
    "credit_card_debt": "bank_card",
    "account": "bank_account",
    "checking": "bank_account",
    "checking_account": "bank_account",
    "savings": "savings_account",
    "savings_account": "savings_account",
    "deposit": "deposit",
    "broker": "brokerage",
    "broker_account": "brokerage",
    "stock": "securities",
    "stocks": "securities",
    "share": "securities",
    "shares": "securities",
    "bond": "bonds",
    "fund": "pif",
    "auto": "car",
    "vehicle": "car",
    "air_transport": "air_transport",
    "aircraft": "air_transport",
    "airplane": "air_transport",
    "plane": "air_transport",
    "helicopter": "air_transport",
    "воздушный транспорт": "air_transport",
    "самолет": "air_transport",
    "самолёт": "air_transport",
    "вертолет": "air_transport",
    "вертолёт": "air_transport",
    "loan": "consumer_loan",
    "credit": "consumer_loan",
    "auto_loan": "car_loan",
    "mortgage_loan": "mortgage",
}

_AI_BANK_TYPES = {
    "bank_account",
    "bank_card",
    "deposit",
    "savings_account",
    "brokerage",
    "consumer_loan",
    "mortgage",
    "car_loan",
    "education_loan",
}


def _normalize_ai_item_payload(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    """Привести выдуманные моделью type_code к кодам, которые показывает вкладка «Активы»."""
    body = dict(payload or {})
    raw_type = str(body.get("type_code") or "").strip()
    alias_key = raw_type.lower()
    mapped = _AI_TYPE_ALIASES.get(alias_key, alias_key or raw_type)
    name = str(body.get("name") or "").lower().replace("ё", "е")
    if mapped == "consumer_loan" and ("авто" in name or "машин" in name):
        mapped = "car_loan"
    if mapped:
        body["type_code"] = mapped

    credit_hint = alias_key in {"credit_card", "bank_card_credit", "credit_card_debt"} or (
        "кредит" in name and mapped == "bank_card"
    )
    if mapped == "bank_card":
        body["kind"] = "ASSET"
        if credit_hint or str(body.get("card_kind") or "").upper() == "CREDIT":
            body["card_kind"] = "CREDIT"
            if body.get("credit_limit") is None and body.get("credit_limit_minor") is not None:
                body["credit_limit"] = body.get("credit_limit_minor")
            if body.get("credit_limit") is None:
                body["credit_limit"] = 0
        else:
            body.setdefault("card_kind", "DEBIT")
            body.pop("credit_limit", None)

    if mapped in _AI_BANK_TYPES and not body.get("counterparty_id"):
        bank_name = str(body.get("institution_name") or body.get("bank_name") or "").strip() or "Банк"
        body["counterparty_id"] = _ensure_ai_bank_counterparty(db, user, bank_name)
    body.pop("institution_name", None)
    body.pop("bank_name", None)
    body.pop("credit_limit_minor", None)
    body.pop("balance", None)
    return body


def _ensure_ai_bank_counterparty(db: Session, user: User, name: str) -> int:
    from counterparties import create_counterparty

    label = (name or "Банк").strip()[:300] or "Банк"
    existing = (
        db.query(Counterparty)
        .filter(
            Counterparty.is_bank.is_(True),
            or_(Counterparty.owner_user_id.is_(None), Counterparty.owner_user_id == user.id),
            func.lower(Counterparty.name) == label.lower(),
        )
        .first()
    )
    if existing:
        return existing.id
    created = create_counterparty(
        CounterpartyCreate(entity_type="LEGAL", name=label, is_bank=True),
        db,
        user,
    )
    _mark_ai_source_by_id(db, Counterparty, int(created.id))
    return int(created.id)


def _ensure_ai_opening_checkpoint(
    db: Session, user: User, item: Item, stated_balance_cents: int
) -> dict[str, Any] | None:
    """На счёте с известным остатком сразу ставим контрольную точку."""
    primary = (getattr(item, "primary_value_kind", None) or "BALANCE").upper()
    if primary != "BALANCE":
        return None
    existing = (
        db.query(ItemBalanceCheckpoint)
        .filter(
            ItemBalanceCheckpoint.item_id == item.id,
            ItemBalanceCheckpoint.user_id == user.id,
        )
        .first()
    )
    if existing:
        return None
    tz_name = (getattr(user, "timezone", None) or "Europe/Moscow").strip() or "Europe/Moscow"
    try:
        return create_balance_checkpoint_mcp(
            db,
            user,
            item.id,
            {
                "checkpoint_at": datetime.now(timezone.utc).isoformat(),
                "timezone": tz_name,
                "stated_balance_cents": int(stated_balance_cents),
            },
        )
    except HTTPException:
        return None


def create_item_mcp(db: Session, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    # Lazy import: main mounts mcp_server at import time.
    from main import create_item

    body = _normalize_ai_item_payload(db, user, dict(payload or {}))
    _logo, photo_b64 = _pop_image_fields(body)
    data = ItemCreate.model_validate(body)
    item = create_item(data, db, user)
    item = _mark_row_ai_source(db, item)
    checkpoint = _ensure_ai_opening_checkpoint(db, user, item, int(data.initial_balance_minor))
    if photo_b64:
        photo_result = set_item_photo_mcp(db, user, item.id, photo_b64)
        if checkpoint:
            photo_result["balance_checkpoint"] = checkpoint
            photo_result["checkpoint_note"] = "Контрольная точка остатка сохранена"
        return photo_result
    brief = _item_brief(item, db=db, as_of_date=date.today(), include_balance=True)
    brief["photo_url"] = getattr(item, "photo_url", None)
    if checkpoint:
        brief["balance_checkpoint"] = checkpoint
        brief["checkpoint_note"] = "Контрольная точка остатка сохранена"
    return {"ok": True, **brief}


def update_item_mcp(
    db: Session,
    user: User,
    item_id: int,
    payload: dict[str, Any],
    *,
    purge_card_transactions: bool = False,
) -> dict[str, Any]:
    from main import update_item

    body = dict(payload or {})
    if body.get("type_code") or body.get("name"):
        body = _normalize_ai_item_payload(db, user, body)
    _logo, photo_b64 = _pop_image_fields(body)
    result: dict[str, Any] | None = None
    if body:
        data = ItemCreate.model_validate(body)
        item = update_item(
            item_id,
            data,
            purge_card_transactions=purge_card_transactions,
            db=db,
            user=user,
        )
        brief = _item_brief(item, db=db, as_of_date=date.today(), include_balance=True)
        brief["photo_url"] = getattr(item, "photo_url", None)
        result = {"ok": True, **brief}
    if photo_b64:
        result = set_item_photo_mcp(db, user, item_id, photo_b64)
    if result is None:
        raise HTTPException(
            status_code=400,
            detail="Provide item fields and/or photo_base64",
        )
    return result


def set_item_actualization_frequency_mcp(
    db: Session, user: User, item_id: int, frequency: str
) -> dict[str, Any]:
    from main import update_item_actualization
    from schemas import ItemActualizationUpdate
    from actualization import normalize_frequency

    freq = normalize_frequency(frequency)
    item = update_item_actualization(
        item_id,
        ItemActualizationUpdate(actualization_frequency=freq),  # type: ignore[arg-type]
        db,
        user,
    )
    brief = _item_brief(item, db=db, as_of_date=date.today(), include_balance=True)
    return {"ok": True, **brief}


def archive_item_mcp(db: Session, user: User, item_id: int) -> dict[str, Any]:
    from main import archive_item

    item = archive_item(item_id, db, user)
    brief = _item_brief(item, db=db, as_of_date=date.today(), include_balance=True)
    return {"ok": True, **brief}


def close_item_mcp(
    db: Session, user: User, item_id: int, payload: dict[str, Any]
) -> dict[str, Any]:
    from main import close_item

    data = ItemCloseRequest.model_validate(payload)
    item = close_item(item_id, close_cards=bool(data.close_cards), payload=data, db=db, user=user)
    brief = _item_brief(item, db=db, as_of_date=date.today(), include_balance=True)
    return {"ok": True, **brief}


def add_item_synonyms_mcp(
    db: Session, user: User, item_id: int, add: list[str]
) -> dict[str, Any]:
    from main import add_item_synonyms

    item = add_item_synonyms(item_id, ItemSynonymsAdd(add=add), db, user)
    brief = _item_brief(item, db=db, as_of_date=date.today(), include_balance=True)
    return {"ok": True, **brief}


def add_counterparty_synonyms_mcp(
    db: Session, user: User, counterparty_id: int, add: list[str]
) -> dict[str, Any]:
    from counterparties import add_counterparty_synonyms
    from schemas import CounterpartySynonymsAdd

    out = add_counterparty_synonyms(
        counterparty_id, CounterpartySynonymsAdd(add=add), db, user
    )
    return {
        "ok": True,
        **_counterparty_brief(out),
        "is_default": out.owner_user_id is None,
    }


def _checkpoint_brief(
    out: Any,
    *,
    item_id: int,
    item_name: str | None = None,
    currency_code: str | None = None,
) -> dict[str, Any]:
    if hasattr(out, "model_dump"):
        body = out.model_dump(mode="json")
    else:
        body = dict(out)
    body["item_id"] = item_id
    if item_name is not None:
        body["item_name"] = item_name
    if currency_code:
        body["currency_code"] = currency_code
    return body


def list_item_balance_checkpoints_mcp(
    db: Session, user: User, item_id: int
) -> dict[str, Any]:
    from main import list_item_balance_checkpoints

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    rows = list_item_balance_checkpoints(item_id, db, user)
    currency = (item.currency_code or "RUB").upper()
    return {
        "ok": True,
        "item_id": item_id,
        "item_name": item.name,
        "currency_code": currency,
        "count": len(rows),
        "checkpoints": [
            _checkpoint_brief(r, item_id=item_id, item_name=item.name, currency_code=currency)
            for r in rows
        ],
    }


def create_balance_checkpoint_mcp(
    db: Session, user: User, item_id: int, payload: dict[str, Any]
) -> dict[str, Any]:
    from main import create_balance_checkpoint

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    body = dict(payload or {})
    # Любая КТ из AI/MCP помечается источником AI (не MANUAL/IMPORTED).
    body["source"] = AI_CHECKPOINT_SOURCE
    data = BalanceCheckpointCreate.model_validate(body)
    out = create_balance_checkpoint(item_id, data, db, user)
    currency = (item.currency_code or "RUB").upper()
    return {
        "ok": True,
        **_checkpoint_brief(
            out, item_id=item_id, item_name=item.name, currency_code=currency
        ),
    }


def update_balance_checkpoint_mcp(
    db: Session,
    user: User,
    item_id: int,
    checkpoint_id: int,
    payload: dict[str, Any],
) -> dict[str, Any]:
    from main import update_balance_checkpoint

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    data = BalanceCheckpointUpdate.model_validate(payload or {})
    out = update_balance_checkpoint(item_id, checkpoint_id, data, db, user)
    currency = (item.currency_code or "RUB").upper()
    return {
        "ok": True,
        **_checkpoint_brief(
            out, item_id=item_id, item_name=item.name, currency_code=currency
        ),
    }


def delete_balance_checkpoint_mcp(
    db: Session, user: User, item_id: int, checkpoint_id: int
) -> dict[str, Any]:
    from main import delete_balance_checkpoint

    delete_balance_checkpoint(item_id, checkpoint_id, db, user)
    return {"ok": True, "item_id": item_id, "checkpoint_id": checkpoint_id}


COST_HISTORY_MAX_POINTS = 90


def _downsample_points(points: list[dict[str, Any]], max_points: int) -> list[dict[str, Any]]:
    """Равномерно проредить ряд, сохранив первый и последний."""
    if max_points < 2 or len(points) <= max_points:
        return points
    last_idx = len(points) - 1
    idxs = {0, last_idx}
    for i in range(1, max_points - 1):
        idxs.add(round(i * last_idx / (max_points - 1)))
    return [points[i] for i in sorted(idxs)]


def _market_value_brief(
    out: Any,
    *,
    item_id: int,
    item_name: str | None = None,
    currency_code: str | None = None,
) -> dict[str, Any]:
    if hasattr(out, "model_dump"):
        body = out.model_dump(mode="json")
    else:
        body = dict(out)
    value_rub = int(body.get("value_rub") or 0)
    body["item_id"] = item_id
    body["value_rub"] = value_rub
    body["value_rub_major"] = value_rub / 100.0
    vc = body.get("value_currency_cents")
    if vc is not None:
        body["value_currency_cents"] = int(vc)
        body["value_currency_major"] = int(vc) / 100.0
    if item_name is not None:
        body["item_name"] = item_name
    if currency_code:
        body["currency_code"] = currency_code
    return body


def list_item_market_values_mcp(
    db: Session, user: User, item_id: int
) -> dict[str, Any]:
    """Разреженная история ручных оценок (item_market_values)."""
    from main import _item_market_value_to_out

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    rows = (
        db.query(ItemMarketValue)
        .filter(
            ItemMarketValue.item_id == item_id,
            ItemMarketValue.user_id == user.id,
        )
        .order_by(ItemMarketValue.value_date.asc())
        .all()
    )
    currency = (item.currency_code or "RUB").upper()
    points: list[dict[str, Any]] = []
    for row in rows:
        out = _item_market_value_to_out(row, item, db)
        points.append(
            _market_value_brief(
                out, item_id=item_id, item_name=item.name, currency_code=currency
            )
        )
    first = points[0] if points else None
    last = points[-1] if points else None
    delta = None
    if first is not None and last is not None:
        delta = int(last["value_rub"]) - int(first["value_rub"])
    return {
        "ok": True,
        "item_id": item_id,
        "item_name": item.name,
        "currency_code": currency,
        "primary_value_kind": getattr(item, "primary_value_kind", None) or "BALANCE",
        "count": len(points),
        "points": points,
        "first_value_rub": first["value_rub"] if first else None,
        "first_value_rub_major": (first["value_rub"] / 100.0) if first else None,
        "last_value_rub": last["value_rub"] if last else None,
        "last_value_rub_major": (last["value_rub"] / 100.0) if last else None,
        "change_rub": delta,
        "change_rub_major": (delta / 100.0) if delta is not None else None,
        "note": (
            "Ручные рыночные оценки. Для MOEX/crypto точек может не быть — "
            "тогда используй get_item_cost_history."
        ),
    }


def create_item_market_value_mcp(
    db: Session, user: User, item_id: int, payload: dict[str, Any]
) -> dict[str, Any]:
    """Добавить (или upsert по value_date) ручную рыночную оценку актива."""
    from main import create_item_market_value

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    data = ItemMarketValueCreate.model_validate(payload or {})
    out = create_item_market_value(item_id, data, db, user)
    currency = (item.currency_code or "RUB").upper()
    return {
        "ok": True,
        **_market_value_brief(
            out, item_id=item_id, item_name=item.name, currency_code=currency
        ),
    }


def update_item_market_value_mcp(
    db: Session,
    user: User,
    item_id: int,
    market_value_id: int,
    payload: dict[str, Any],
) -> dict[str, Any]:
    from main import update_item_market_value

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    data = ItemMarketValueCreate.model_validate(payload or {})
    out = update_item_market_value(item_id, market_value_id, data, db, user)
    currency = (item.currency_code or "RUB").upper()
    return {
        "ok": True,
        **_market_value_brief(
            out, item_id=item_id, item_name=item.name, currency_code=currency
        ),
    }


def delete_item_market_value_mcp(
    db: Session, user: User, item_id: int, market_value_id: int
) -> dict[str, Any]:
    from main import delete_item_market_value

    delete_item_market_value(item_id, market_value_id, db, user)
    return {"ok": True, "item_id": item_id, "market_value_id": market_value_id}


def get_item_cost_history_mcp(
    db: Session,
    user: User,
    item_id: int,
    *,
    date_from: str | None = None,
    date_to: str | None = None,
) -> dict[str, Any]:
    """Динамика стоимостей (баланс / приобретение / вложено / рынок) по дням."""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from main import _build_item_cost_history
    from timezones import effective_timezone

    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")

    zone_name = effective_timezone(user)
    today = datetime.now(ZoneInfo(zone_name)).date()
    start = item.open_date
    if date_from:
        try:
            start = date.fromisoformat(date_from)
        except ValueError as exc:
            raise HTTPException(
                status_code=400, detail="date_from must be YYYY-MM-DD"
            ) from exc
    start = max(start, item.open_date)
    end = today
    if date_to:
        try:
            end = date.fromisoformat(date_to)
        except ValueError as exc:
            raise HTTPException(
                status_code=400, detail="date_to must be YYYY-MM-DD"
            ) from exc
    if start > end:
        return {
            "ok": True,
            "item_id": item_id,
            "item_name": item.name,
            "currency_code": (item.currency_code or "RUB").upper(),
            "date_from": start.isoformat(),
            "date_to": end.isoformat(),
            "count": 0,
            "sampled": False,
            "points": [],
        }

    raw = _build_item_cost_history(db, user.id, item, start, end, zone_name)
    points = [
        {
            "date": p.date,
            "balance_rub": int(p.balance_rub),
            "acquisition_rub": int(p.acquisition_rub),
            "invested_rub": int(p.invested_rub),
            "market_rub": int(p.market_rub) if p.market_rub is not None else None,
            "market_quantity_units": p.market_quantity_units,
            "market_price_rub": (
                int(p.market_price_rub) if p.market_price_rub is not None else None
            ),
        }
        for p in raw
    ]
    sampled = len(points) > COST_HISTORY_MAX_POINTS
    points = _downsample_points(points, COST_HISTORY_MAX_POINTS)

    market_series = [p for p in points if p.get("market_rub") is not None]
    first_m = market_series[0]["market_rub"] if market_series else None
    last_m = market_series[-1]["market_rub"] if market_series else None
    change_m = (
        int(last_m) - int(first_m)
        if first_m is not None and last_m is not None
        else None
    )

    return {
        "ok": True,
        "item_id": item_id,
        "item_name": item.name,
        "currency_code": (item.currency_code or "RUB").upper(),
        "primary_value_kind": getattr(item, "primary_value_kind", None) or "BALANCE",
        "date_from": start.isoformat(),
        "date_to": end.isoformat(),
        "count": len(points),
        "sampled": sampled,
        "max_points": COST_HISTORY_MAX_POINTS,
        "points": points,
        "first_market_rub": first_m,
        "last_market_rub": last_m,
        "market_change_rub": change_m,
        "note": (
            "Суммы в копейках/минорных единицах. Для графика динамики рынка "
            "используй date + market_rub (*_major). Если sampled=true — ряд прорежен."
        ),
    }
