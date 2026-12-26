"""Покупка и продажа капитальных активов — перевод между счётом и активом.

Техника (electronics) остаётся расходом: это потребление, его видно в отчёте.
Комиссия брокера остаётся расходом, даже если привязана к бумаге.
"""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy.orm import Session

from market_utils import is_crypto_item, is_moex_item
from models import Category, Item, User

# Активы, у которых покупка и продажа — перемещение капитала, а не жизнь.
CAPITAL_POSITION_TYPE_CODES = frozenset(
    {
        "deposit",
        "savings_account",
        "brokerage",
        "securities",
        "bonds",
        "etf",
        "bpif",
        "pif",
        "iis",
        "precious_metals",
        "crypto",
        "loan_to_third_party",
        "counterparty_settlements",
        "real_estate",
        "townhouse",
        "land_plot",
        "garage",
        "commercial_real_estate",
        "real_estate_share",
        "car",
        "motorcycle",
        "boat",
        "trailer",
        "special_vehicle",
        "air_transport",
        "jewelry",
        "art",
        "collectibles",
        "other_valuables",
        "npf",
        "investment_life_insurance",
        "business_share",
        "sole_proprietor",
        "other_asset",
    }
)

CONSUMPTION_TYPE_CODES = frozenset({"electronics"})

COMMISSION_CATEGORY_NAME = "Комиссии от торговли на финансовом рынке"
ACQUISITION_CATEGORY_NAME = "Приобретение активов"
SALE_CATEGORY_NAME = "Продажа активов"
OTHER_EXPENSE_CATEGORY_NAME = "Прочие расходы"
OTHER_INCOME_CATEGORY_NAME = "Прочие доходы"


def is_capital_position_type(type_code: str | None) -> bool:
    return bool(type_code) and type_code in CAPITAL_POSITION_TYPE_CODES


def tracks_money_balance(item: Item | None) -> bool:
    """Сальдо в деньгах ведётся у балансовых счетов. Рынок, бумага и крипта живут отдельно."""
    if item is None:
        return False
    if is_moex_item(item) or is_crypto_item(item):
        return False
    kind = (getattr(item, "primary_value_kind", None) or "BALANCE").upper()
    return kind == "BALANCE"


def category_id_by_name(db: Session, user: User, name: str) -> int | None:
    row = (
        db.query(Category)
        .filter(
            Category.name == name,
            Category.owner_user_id.is_(None),
            Category.archived_at.is_(None),
        )
        .order_by(Category.id.asc())
        .first()
    )
    if row is None:
        row = (
            db.query(Category)
            .filter(
                Category.name == name,
                Category.owner_user_id == user.id,
                Category.archived_at.is_(None),
            )
            .order_by(Category.id.asc())
            .first()
        )
    return int(row.id) if row is not None else None


def _category_name(db: Session, category_id: int | None) -> str | None:
    if category_id is None:
        return None
    row = db.get(Category, category_id)
    return row.name if row is not None else None


def is_acquisition_inflow(tx, item_id: int) -> bool:
    """Деньги, которые увеличили вложенное в актив: старая покупка или перевод на актив."""
    if getattr(tx, "is_split_parent", False):
        return False
    if getattr(tx, "deleted_at", None) is not None:
        return False
    if (getattr(tx, "transaction_type", None) or "ACTUAL") != "ACTUAL":
        return False
    if tx.direction == "TRANSFER" and tx.counterparty_item_id == item_id:
        return True
    return (
        tx.related_item_id == item_id
        and tx.asset_link_type == "ASSET_PURCHASE"
        and tx.direction == "EXPENSE"
    )


def capital_position_event(tx, item_id: int, *, moex: bool) -> tuple[str, float, int] | None:
    """Событие количества: ('buy'|'sell', qty, сумма со счёта оплаты).

    Родитель разбиения не двигает позицию: количество сидит на частях.
    """
    if getattr(tx, "is_split_parent", False):
        return None
    if moex:
        def qty_of(primary: bool) -> float | None:
            raw = tx.primary_quantity_lots if primary else tx.counterparty_quantity_lots
            return None if raw is None else float(raw)
    else:
        def qty_of(primary: bool) -> float | None:
            raw = tx.primary_quantity_units if primary else tx.counterparty_quantity_units
            if raw is None and not primary and tx.counterparty_item_id == item_id:
                raw = tx.primary_quantity_units
            return None if raw is None else float(raw)

    amount = int(tx.amount_primary_minor or 0)
    if tx.direction == "TRANSFER":
        if tx.counterparty_item_id == item_id:
            qty = qty_of(False)
            if qty is None:
                return None
            return ("buy", qty, amount)
        if tx.primary_item_id == item_id:
            qty = qty_of(True)
            if qty is None:
                return None
            return ("sell", qty, amount)
        return None
    if tx.related_item_id != item_id:
        return None
    if tx.asset_link_type == "ASSET_PURCHASE":
        qty = qty_of(True)
        if qty is None:
            return None
        return ("buy", qty, amount)
    if tx.asset_link_type == "ASSET_SALE":
        qty = qty_of(True)
        if qty is None:
            return None
        return ("sell", qty, amount)
    return None


def prepare_capital_transaction(db: Session, user: User, data):
    """EXPENSE/INCOME покупки капитала → TRANSFER. Технику оставляем расходом, но видимым."""
    link = data.asset_link_type
    if link not in ("ASSET_PURCHASE", "ASSET_SALE"):
        return data
    if data.related_item_id is None:
        return data
    if getattr(data, "source", None) == "AUTO_ITEM_COMMISSION":
        return data

    related = db.get(Item, data.related_item_id)
    if related is None or related.user_id != user.id:
        return data
    if data.primary_item_id == related.id:
        return data

    cat_name = _category_name(db, data.category_id)
    if cat_name == COMMISSION_CATEGORY_NAME:
        return data

    if related.type_code in CONSUMPTION_TYPE_CODES:
        if link == "ASSET_PURCHASE" and cat_name == ACQUISITION_CATEGORY_NAME:
            replacement = category_id_by_name(db, user, OTHER_EXPENSE_CATEGORY_NAME)
            if replacement is not None:
                return data.model_copy(update={"category_id": replacement})
        if link == "ASSET_SALE" and cat_name == SALE_CATEGORY_NAME:
            replacement = category_id_by_name(db, user, OTHER_INCOME_CATEGORY_NAME)
            if replacement is not None:
                return data.model_copy(update={"category_id": replacement})
        return data

    if not is_capital_position_type(related.type_code):
        return data

    amount = data.amount_primary_minor
    if link == "ASSET_PURCHASE" and data.direction == "EXPENSE":
        return data.model_copy(
            update={
                "direction": "TRANSFER",
                "counterparty_item_id": related.id,
                "counterparty_quantity_lots": data.primary_quantity_lots if is_moex_item(related) else None,
                "counterparty_quantity_units": data.primary_quantity_units if is_crypto_item(related) else None,
                "primary_quantity_lots": None,
                "primary_quantity_units": None,
                "amount_counterparty": data.amount_counterparty if data.amount_counterparty is not None else amount,
                "category_id": None,
                "related_item_id": None,
                "asset_link_type": None,
                "counterparty_id": None,
            }
        )

    if link == "ASSET_SALE" and data.direction == "INCOME":
        return data.model_copy(
            update={
                "direction": "TRANSFER",
                "primary_item_id": related.id,
                "counterparty_item_id": data.primary_item_id,
                "primary_quantity_lots": data.primary_quantity_lots if is_moex_item(related) else None,
                "primary_quantity_units": data.primary_quantity_units if is_crypto_item(related) else None,
                "counterparty_quantity_lots": None,
                "counterparty_quantity_units": None,
                "amount_counterparty": amount,
                "category_id": None,
                "related_item_id": None,
                "asset_link_type": None,
                "counterparty_id": None,
            }
        )

    return data


def require_category(db: Session, user: User, name: str) -> int:
    found = category_id_by_name(db, user, name)
    if found is None:
        raise HTTPException(status_code=400, detail=f"Category '{name}' not found")
    return found
