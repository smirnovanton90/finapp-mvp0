"""Отчёт «Факторы изменения капитала» (FIN-263).

Объясняет разницу чистого капитала между двумя датами каскадной диаграммой:
начальный капитал + вклады факторов = конечный капитал. Для каждого фактора
сохраняются объекты и операции, чтобы отчёт можно было раскрыть в интерфейсе.

Расчёт намеренно повторяет фактические правила оценки «Динамики капитала»:
- остатки балансовых объектов переигрываются по фактическим операциям;
- рыночные и ручные оценки берутся из истории стоимости на дату;
- валюта пересчитывается по курсу на дату оценки;
- собственные переводы и обмен денег на актив равной стоимости не создают
  вклада, а разница между стоимостью покупки и рыночной оценкой попадает в
  рыночную переоценку.
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import date as date_type, datetime
from typing import Any, Callable
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from item_lifecycle import item_closed_date, item_is_archived
from market_utils import MOEX_TYPE_CODES
from models import Category, Item, Transaction, User
from schemas import (
    CapitalChangeFactorOut,
    CapitalChangeFactorsOut,
    CapitalChangeObjectOut,
    CapitalChangeOperationOut,
    CapitalChangeUnvaluedOut,
)
from timezones import effective_timezone, transaction_instant


FACTOR_ORDER: tuple[str, ...] = (
    "income",
    "expenses",
    "debt_interest",
    "coupons",
    "dividends",
    "market_revaluation",
    "currency_revaluation",
    "adjustments",
    "transfers",
    "accounting_composition",
    "unexplained",
)

FACTOR_META: dict[str, tuple[str, str]] = {
    "income": ("Доходы", "Доход за исключением пассивного дохода"),
    "expenses": (
        "Расходы",
        "Расходы за исключением расходов на обслуживание обязательств",
    ),
    "debt_interest": ("Проценты по долгам", "Проценты по кредитам и займам"),
    "coupons": ("Купоны", "Купонный доход по облигациям"),
    "dividends": ("Дивиденды", "Дивиденды по акциям"),
    "market_revaluation": (
        "Рыночная переоценка",
        "Изменение рыночной стоимости активов",
    ),
    "currency_revaluation": (
        "Валютная переоценка",
        "Изменение курсов валют",
    ),
    "adjustments": (
        "Корректировки",
        "Ручные корректировки, переоценка и актуализация счетов",
    ),
    "transfers": (
        "Переводы",
        "Переводы средств между объектами учёта",
    ),
    "accounting_composition": (
        "Изменение состава учёта",
        "Появление новых объектов учёта и их первичное признание",
    ),
    "unexplained": (
        "Необъяснённая разница",
        "Разница, которую не удалось объяснить имеющимися данными",
    ),
}

CAPITAL_PURCHASE_LINKS = frozenset({"ASSET_PURCHASE", "ASSET_SALE"})


def _js_round(value: float) -> int:
    """Округление как Math.round в JS: половина — вверх, а не к чётному."""
    return int(math.floor(value + 0.5))


def _is_moex_item(item: Any) -> bool:
    return (
        getattr(item, "type_code", None) in MOEX_TYPE_CODES
        and getattr(item, "instrument_id", None) is not None
    )


def _is_crypto_item(item: Any) -> bool:
    return getattr(item, "type_code", None) == "crypto"


def _is_market_price_item(item: Any) -> bool:
    if item is None:
        return False
    return _is_moex_item(item) or _is_crypto_item(item)


def _transfer_delta(kind: str, is_primary: bool, amount: int) -> int:
    if kind == "LIABILITY":
        return amount if is_primary else -amount
    return -amount if is_primary else amount


def _item_currency(item: Any) -> str:
    return (getattr(item, "currency_code", None) or "RUB").upper()


def _item_kind(item: Any) -> str:
    kind = (getattr(item, "kind", None) or "ASSET").upper()
    return "LIABILITY" if kind == "LIABILITY" else "ASSET"


def _tx_direction(tx: Any) -> str:
    return (getattr(tx, "direction", None) or "").upper()


def _tx_amount(tx: Any) -> int:
    value = getattr(tx, "amount_primary_minor", None)
    if value is None:
        value = getattr(tx, "amount_rub", 0)
    return int(value or 0)


def _tx_counterparty_amount(tx: Any, fallback: int) -> int:
    value = getattr(tx, "amount_counterparty", None)
    if value is None:
        value = fallback
    return int(value or 0)


def _category_has_keyword(text: str, *keywords: str) -> bool:
    return any(keyword in text for keyword in keywords)


def _is_debt_interest_category(text: str) -> bool:
    if "процент" not in text:
        return False
    if _category_has_keyword(text, "ндфл", "вклад", "накопит", "tax"):
        return False
    return True


def build_capital_change_factors(
    db: Session,
    user: User,
    date_from: date_type,
    date_to: date_type,
    *,
    cost_history_fn: Callable[..., list[Any]],
    fx_rate_fn: Callable[[date_type, str, Session], float | None],
    today: date_type | None = None,
    selected_item_ids: set[int] | list[int] | None = None,
) -> CapitalChangeFactorsOut:
    """Собирает отчёт «Факторы изменения капитала» за диапазон дат.

    `date_from` — дата начального капитала (значение на конец дня),
    `date_to` — дата конечного капитала. Вклад факторов считается по
    фактическим операциям в интервале (date_from, date_to].
    """
    if date_from > date_to:
        raise ValueError("date_from cannot be later than date_to")

    zone_name = effective_timezone(user)
    zone = ZoneInfo(zone_name)
    if today is None:
        today = datetime.now(zone).date()

    valuation_open_date = min(date_from, today)
    valuation_close_date = min(date_to, today)
    flow_start_date = date_from
    flow_end_date = min(date_to, today)

    accounting_start = getattr(user, "accounting_start_date", None)

    def item_start_date(item: Any) -> date_type | None:
        open_date = getattr(item, "open_date", None)
        if open_date is None:
            return None
        if accounting_start is not None and accounting_start > open_date:
            return accounting_start
        return open_date

    all_items = sorted(
        db.query(Item).filter(Item.user_id == user.id).all(),
        key=lambda row: int(getattr(row, "id", 0)),
    )
    items_by_id: dict[int, Any] = {
        int(item.id): item for item in all_items if getattr(item, "id", None) is not None
    }
    base_tracked_items: list[Any] = []
    for item in all_items:
        if getattr(item, "open_date", None) is None:
            continue
        if item_is_archived(item):
            continue
        closed = item_closed_date(item)
        # Закрытый до (или в день) начальной оценки объект уже не входит в капитал.
        if closed is not None and closed <= valuation_open_date:
            continue
        # Карта, привязанная к счёту, не является отдельным объектом капитала.
        if (
            getattr(item, "type_code", None) == "bank_card"
            and getattr(item, "card_account_id", None) is not None
        ):
            continue
        base_tracked_items.append(item)

    def effective_item_id(item_id: int | None) -> int | None:
        if item_id is None:
            return None
        seen: set[int] = set()
        current = int(item_id)
        while current not in seen:
            seen.add(current)
            item = items_by_id.get(current)
            if item is None:
                return current
            if (
                getattr(item, "type_code", None) == "bank_card"
                and getattr(item, "card_account_id", None) is not None
            ):
                current = int(item.card_account_id)
                continue
            return current
        return current

    selected_ids: set[int] = set()
    if selected_item_ids:
        for raw_id in selected_item_ids:
            if raw_id is None:
                continue
            resolved = effective_item_id(int(raw_id))
            if resolved is not None:
                selected_ids.add(resolved)
    if selected_ids:
        tracked_items = [
            item
            for item in base_tracked_items
            if int(item.id) in selected_ids
        ]
    else:
        tracked_items = base_tracked_items

    universe_ids = {int(item.id) for item in tracked_items}
    market_item_ids = {
        int(item.id) for item in tracked_items if _is_market_price_item(item)
    }

    # --- Категории и разбор названий -------------------------------------
    try:
        categories = db.query(Category).all()
    except Exception:
        categories = []
    category_by_id: dict[int, Any] = {}
    for category in categories or []:
        cat_id = getattr(category, "id", None)
        if cat_id is None or not hasattr(category, "name"):
            continue
        if not hasattr(category, "transaction_date"):
            category_by_id[int(cat_id)] = category

    trail_cache: dict[int, list[str]] = {}

    def category_names(category_id: int | None) -> list[str]:
        if category_id is None:
            return []
        cid = int(category_id)
        if cid in trail_cache:
            return trail_cache[cid]
        names: list[str] = []
        seen: set[int] = set()
        current: Any = category_by_id.get(cid)
        while current is not None and int(getattr(current, "id", 0)) not in seen:
            seen.add(int(current.id))
            name = getattr(current, "name", None)
            if name:
                names.append(str(name))
            parent_id = getattr(current, "parent_id", None)
            if parent_id is None:
                break
            current = category_by_id.get(int(parent_id))
        names.reverse()
        trail_cache[cid] = names
        return names

    def tx_category_trail(tx: Any) -> list[str]:
        names = category_names(getattr(tx, "category_id", None))
        if names:
            return names
        comment = (getattr(tx, "comment", None) or "").casefold()
        if comment:
            return [comment]
        return []

    def classify_tx(tx: Any, trail: list[str]) -> str:
        direction = _tx_direction(tx)
        source = (getattr(tx, "source", None) or "").upper()
        joined = " / ".join(part.casefold() for part in trail)
        if direction in ("INCOME", "EXPENSE") and source in (
            "AUTO_ITEM_OPENING",
            "AUTO_ITEM_CLOSING",
        ):
            return "accounting_composition"
        if _category_has_keyword(joined, "актуализац", "переоценк", "корректировк"):
            return "adjustments"
        if direction == "INCOME":
            if _category_has_keyword(joined, "купон", "coupon"):
                return "coupons"
            if _category_has_keyword(joined, "дивиденд", "dividend"):
                return "dividends"
            return "income"
        if direction == "EXPENSE":
            if _is_debt_interest_category(joined):
                return "debt_interest"
            return "expenses"
        return "unexplained"

    # --- Курсы валют с кэшем ---------------------------------------------
    fx_cache: dict[tuple[date_type, str], float | None] = {}

    base_currency = (getattr(user, "base_currency", None) or "RUB").strip().upper() or "RUB"

    def get_rate(rate_date: date_type, currency_code: str | None) -> float | None:
        code = (currency_code or "RUB").upper()
        key = (rate_date, code)
        if key not in fx_cache:
            try:
                rate = fx_rate_fn(rate_date, code, db)
            except Exception:
                rate = None
            if rate is not None and rate <= 0:
                rate = None
            fx_cache[key] = float(rate) if rate is not None else None
        return fx_cache[key]

    def to_rub(
        amount_minor: int, currency_code: str | None, rate_date: date_type
    ) -> tuple[int | None, float | None]:
        rate = get_rate(rate_date, currency_code)
        if rate is None:
            return None, None
        return _js_round(amount_minor * rate), rate

    # --- Транзакции и локальные даты -------------------------------------
    try:
        raw_transactions = db.query(Transaction).filter(Transaction.user_id == user.id).all()
    except Exception:
        raw_transactions = []
    transactions: list[Any] = []
    for tx in raw_transactions or []:
        if not hasattr(tx, "transaction_date") or not hasattr(tx, "direction"):
            continue
        if getattr(tx, "transaction_type", "ACTUAL") != "ACTUAL":
            continue
        if getattr(tx, "deleted_at", None) is not None:
            continue
        if getattr(tx, "is_split_parent", False):
            continue
        transactions.append(tx)

    def tx_local_date(tx: Any) -> date_type:
        raw = tx.transaction_date
        if isinstance(raw, datetime):
            if raw.tzinfo is not None:
                return raw.astimezone(zone).date()
            try:
                instant = transaction_instant(
                    raw, getattr(tx, "timezone", None) or zone_name
                )
                return instant.astimezone(zone).date()
            except Exception:
                return raw.date()
        if isinstance(raw, date_type):
            return raw
        return date_type.fromisoformat(str(raw)[:10])

    def tx_sort_key(tx: Any) -> tuple[str, int]:
        raw = getattr(tx, "transaction_date", None)
        try:
            if isinstance(raw, datetime):
                sort_value = raw.strftime("%Y-%m-%dT%H:%M:%S%f")
            else:
                sort_value = str(raw)
        except Exception:
            sort_value = ""
        return (sort_value, int(getattr(tx, "id", 0) or 0))

    transactions.sort(key=tx_sort_key)

    # --- Остатки балансовых объектов -------------------------------------
    def initial_balance(item: Any) -> int:
        if not hasattr(item, "initial_balance_minor"):
            return 0
        history_status = getattr(item, "history_status", None) or "HISTORICAL"
        start_base = accounting_start
        if start_base is None:
            start_base = getattr(item, "start_date", None)
        open_date = getattr(item, "open_date", None)
        if (
            history_status == "NEW"
            and start_base is not None
            and open_date is not None
            and open_date > start_base
        ):
            return 0
        return int(getattr(item, "initial_balance_minor", 0) or 0)

    def transfer_amounts(
        tx: Any, primary_item: Any, counter_item: Any
    ) -> tuple[int, int]:
        amt = _tx_amount(tx)
        counter_raw = _tx_counterparty_amount(tx, amt)
        primary_is_settlement = (
            getattr(primary_item, "type_code", None) == "counterparty_settlements"
        )
        counter_is_settlement = (
            counter_item is not None
            and getattr(counter_item, "type_code", None) == "counterparty_settlements"
        )
        if primary_is_settlement and not counter_is_settlement:
            return counter_raw, amt
        if counter_is_settlement and not primary_is_settlement:
            return amt, counter_raw
        return amt, counter_raw

    def balance_delta_for_item(
        tx: Any,
        item_id: int,
        item: Any,
        primary_id: int | None,
        counter_id: int | None,
        primary_item: Any,
        counter_item: Any,
    ) -> int:
        direction = _tx_direction(tx)
        kind = _item_kind(item)
        amt = _tx_amount(tx)
        if direction == "TRANSFER":
            if item_id not in (primary_id, counter_id):
                return 0
            primary_amt, counter_amt = transfer_amounts(tx, primary_item, counter_item)
            if item_id == primary_id:
                return _transfer_delta(kind, True, primary_amt)
            return _transfer_delta(kind, False, counter_amt)
        if direction == "INCOME":
            return amt if item_id == primary_id else 0
        if direction == "EXPENSE":
            if item_id != primary_id:
                return 0
            if (
                (getattr(tx, "source", None) or "").upper() == "AUTO_ITEM_OPENING"
                and kind == "LIABILITY"
            ):
                return amt
            return -amt
        return 0

    item_start_by_id: dict[int, date_type | None] = {
        int(item.id): item_start_date(item) for item in tracked_items
    }

    def compute_balances_at(target_date: date_type) -> dict[int, int]:
        balances: dict[int, int] = {}
        for item in tracked_items:
            if int(item.id) in market_item_ids:
                continue
            balances[int(item.id)] = initial_balance(item)
        for tx in transactions:
            tx_date = tx_local_date(tx)
            if tx_date > target_date:
                continue
            primary_raw = getattr(tx, "primary_item_id", None)
            counter_raw = getattr(tx, "counterparty_item_id", None)
            primary_id = effective_item_id(primary_raw)
            counter_id = effective_item_id(counter_raw) if counter_raw is not None else None
            primary_item = items_by_id.get(primary_id) if primary_id is not None else None
            counter_item = items_by_id.get(counter_id) if counter_id is not None else None
            affected: set[int] = set()
            if primary_id is not None:
                affected.add(primary_id)
            if _tx_direction(tx) == "TRANSFER" and counter_id is not None:
                affected.add(counter_id)
            for item_id in affected:
                if item_id not in balances:
                    continue
                item = items_by_id.get(item_id)
                if item is None:
                    continue
                start_date = item_start_by_id.get(item_id)
                if start_date is not None and tx_date < start_date:
                    continue
                delta = balance_delta_for_item(
                    tx,
                    item_id,
                    item,
                    primary_id,
                    counter_id,
                    primary_item,
                    counter_item,
                )
                if delta:
                    balances[item_id] = balances.get(item_id, 0) + delta
        return balances

    balances_open = compute_balances_at(valuation_open_date)
    balances_close = (
        balances_open
        if valuation_close_date == valuation_open_date
        else compute_balances_at(valuation_close_date)
    )

    # --- Оценка объектов на дату -----------------------------------------
    cost_point_cache: dict[tuple[int, date_type], Any] = {}
    unvalued_items: list[CapitalChangeUnvaluedOut] = []
    unvalued_keys: set[tuple[int, date_type]] = set()

    def add_unvalued(item: Any, on_date: date_type, reason: str) -> None:
        key = (int(item.id), on_date)
        if key in unvalued_keys:
            return
        unvalued_keys.add(key)
        unvalued_items.append(
            CapitalChangeUnvaluedOut(
                id=int(item.id),
                name=str(getattr(item, "name", "") or ""),
                kind=_item_kind(item),  # type: ignore[arg-type]
                date=on_date,
                currency_code=_item_currency(item),
                reason=reason,
            )
        )

    def get_cost_point(item: Any, on_date: date_type) -> Any:
        key = (int(item.id), on_date)
        if key in cost_point_cache:
            return cost_point_cache[key]
        point: Any = None
        try:
            points = cost_history_fn(
                db, user.id, item, on_date, on_date, zone_name
            )
            if points:
                point = points[0]
                iso = on_date.isoformat()
                for candidate in points:
                    if getattr(candidate, "date", None) == iso:
                        point = candidate
                        break
        except Exception:
            point = None
        cost_point_cache[key] = point
        return point

    def read_market_value_cents(point: Any) -> int | None:
        value = getattr(point, "market_rub", None)
        if value is None:
            value = getattr(point, "market", None)
        return None if value is None else int(value)

    def read_balance_cents(point: Any) -> int:
        value = getattr(point, "balance_rub", None)
        if value is None:
            value = getattr(point, "balance", 0)
        return int(value or 0)

    def value_item(
        item: Any, on_date: date_type, balances: dict[int, int]
    ) -> dict[str, Any] | None:
        start_date = item_start_by_id.get(int(item.id))
        if start_date is None or start_date > on_date:
            return None
        closed_date = item_closed_date(item)
        if closed_date is not None and closed_date <= on_date:
            currency = _item_currency(item)
            rate = get_rate(on_date, currency)
            return {
                "signed_rub": 0,
                "signed_currency": 0,
                "rate": float(rate) if rate is not None and rate > 0 else 1.0,
                "market_valued": False,
            }
        point = get_cost_point(item, on_date)
        if point is None:
            add_unvalued(item, on_date, "Нет данных истории стоимости")
            return None
        market_cents = read_market_value_cents(point)
        market_valued = market_cents is not None
        if market_cents is not None:
            base_value = market_cents
        elif _is_market_price_item(item):
            base_value = read_balance_cents(point)
            market_valued = False
        else:
            if hasattr(item, "initial_balance_minor") and hasattr(
                item, "history_status"
            ):
                base_value = int(balances.get(int(item.id), 0))
            else:
                # Синтетические/упрощённые объекты без данных баланса.
                base_value = read_balance_cents(point)
        currency = _item_currency(item)
        rate = get_rate(on_date, currency)
        if rate is None:
            add_unvalued(item, on_date, "Нет курса валюты")
            return None
        exposure_sign = 1 if _item_kind(item) == "ASSET" else -1
        signed_currency = base_value * exposure_sign
        signed_rub = _js_round(signed_currency * rate)
        return {
            "signed_rub": signed_rub,
            "signed_currency": signed_currency,
            "rate": rate,
            "market_valued": market_valued,
        }

    def value_all(on_date: date_type, balances: dict[int, int]) -> dict[int, dict[str, Any]]:
        result: dict[int, dict[str, Any]] = {}
        for item in tracked_items:
            valuation = value_item(item, on_date, balances)
            if valuation is not None:
                result[int(item.id)] = valuation
        return result

    opening_values = value_all(valuation_open_date, balances_open)
    closing_values = value_all(valuation_close_date, balances_close)

    def side_totals(values: dict[int, dict[str, Any]]) -> tuple[int, int, int]:
        assets = 0
        liabilities = 0
        net = 0
        for valuation in values.values():
            signed = int(valuation["signed_rub"])
            net += signed
            if signed >= 0:
                assets += signed
            else:
                liabilities += -signed
        return assets, liabilities, net

    opening_assets, opening_liabilities, opening_net = side_totals(opening_values)
    closing_assets, closing_liabilities, closing_net = side_totals(closing_values)

    # --- Операции и вклады факторов --------------------------------------
    fee_ops: dict[str, list[dict[str, Any]]] = {key: [] for key in FACTOR_ORDER}
    item_flows: dict[int, list[tuple[int, float]]] = defaultdict(list)

    def add_item_flow(item_id: int | None, flow_rub_cents: int, rate: float | None) -> None:
        if item_id is None or item_id not in universe_ids:
            return
        if not flow_rub_cents:
            return
        safe_rate = rate if rate is not None and rate > 0 else 1.0
        item_flows[int(item_id)].append((int(flow_rub_cents), float(safe_rate)))

    def item_meta(item: Any) -> dict[str, Any]:
        if item is None:
            return {
                "item_id": None,
                "name": "Прочие расхождения",
                "kind": None,
                "type_code": None,
                "currency_code": None,
            }
        return {
            "item_id": int(item.id),
            "name": str(getattr(item, "name", "") or ""),
            "kind": _item_kind(item),
            "type_code": getattr(item, "type_code", None),
            "currency_code": _item_currency(item),
        }

    def add_factor_op(
        factor_key: str,
        object_item: Any,
        *,
        amount_rub_cents: int,
        date_value: str,
        transaction_id: int | None = None,
        description: str | None = None,
        category_id: int | None = None,
        category_name: str | None = None,
        direction: str | None = None,
        primary_item: Any = None,
        related_item: Any = None,
        object_key: str | None = None,
    ) -> None:
        if not amount_rub_cents:
            return
        meta = item_meta(object_item)
        key = object_key or (
            f"item:{meta['item_id']}" if meta["item_id"] is not None else "other"
        )
        fee_ops[factor_key].append(
            {
                "object_key": key,
                "object": meta,
                "transaction_id": transaction_id,
                "date": date_value,
                "description": description,
                "category_id": category_id,
                "category_name": category_name,
                "amount_rub_cents": int(amount_rub_cents),
                "direction": direction,
                "primary_item_id": int(primary_item.id)
                if primary_item is not None and getattr(primary_item, "id", None) is not None
                else None,
                "primary_item_name": getattr(primary_item, "name", None)
                if primary_item is not None
                else None,
                "related_item_id": int(related_item.id)
                if related_item is not None and getattr(related_item, "id", None) is not None
                else None,
                "related_item_name": getattr(related_item, "name", None)
                if related_item is not None
                else None,
            }
        )

    def is_capital_exchange(tx: Any, related_item: Any) -> bool:
        direction = _tx_direction(tx)
        link = (getattr(tx, "asset_link_type", None) or "").upper()
        if direction not in ("INCOME", "EXPENSE"):
            return False
        if link not in CAPITAL_PURCHASE_LINKS:
            return False
        if related_item is None:
            return False
        return True

    def process_transaction(tx: Any) -> None:
        tx_date = tx_local_date(tx)
        if tx_date <= flow_start_date or tx_date > flow_end_date:
            return
        direction = _tx_direction(tx)
        primary_raw = getattr(tx, "primary_item_id", None)
        counter_raw = getattr(tx, "counterparty_item_id", None)
        primary_id = effective_item_id(primary_raw)
        counter_id = effective_item_id(counter_raw) if counter_raw is not None else None
        primary_item = items_by_id.get(primary_id) if primary_id is not None else None
        counter_item = items_by_id.get(counter_id) if counter_id is not None else None
        related_raw = getattr(tx, "related_item_id", None)
        related_id = effective_item_id(related_raw) if related_raw is not None else None
        related_item = items_by_id.get(related_id) if related_id is not None else None
        amt = _tx_amount(tx)
        if amt <= 0:
            return
        date_iso = tx_date.isoformat()
        tx_id = int(tx.id) if getattr(tx, "id", None) is not None else None
        primary_selected = primary_id in universe_ids
        counter_selected = (
            counter_id in universe_ids if counter_id is not None else False
        )

        if direction in ("INCOME", "EXPENSE"):
            primary_currency = _item_currency(primary_item) if primary_item else "RUB"
            rub_amount, primary_rate = to_rub(amt, primary_currency, tx_date)
            if rub_amount is None:
                return
            sign = 1 if direction == "INCOME" else -1
            trail = tx_category_trail(tx)

            if is_capital_exchange(tx, related_item):
                # Покупка/продажа капитального актива — не доход/расход.
                # Денежная сторона меняет капитал на стоимость обмена, а
                # разница с рыночной оценкой актива уйдёт в переоценку.
                related_selected = related_id in universe_ids if related_id is not None else False
                if not primary_selected and not related_selected:
                    return
                selected_flow = 0
                if primary_selected and primary_id is not None and primary_item is not None:
                    if _is_market_price_item(primary_item):
                        primary_flow = sign * rub_amount
                        add_item_flow(primary_id, primary_flow, primary_rate)
                        selected_flow += primary_flow
                    else:
                        exposure_sign = 1 if _item_kind(primary_item) == "ASSET" else -1
                        delta = balance_delta_for_item(
                            tx,
                            primary_id,
                            primary_item,
                            primary_id,
                            counter_id,
                            primary_item,
                            counter_item,
                        )
                        rate = get_rate(tx_date, primary_currency)
                        if rate is not None:
                            primary_flow = _js_round(delta * rate) * exposure_sign
                            add_item_flow(primary_id, primary_flow, rate)
                            selected_flow += primary_flow
                if (
                    related_selected
                    and related_id is not None
                    and related_item is not None
                ):
                    related_currency = _item_currency(related_item)
                    related_rate = get_rate(tx_date, related_currency)
                    if related_rate is None:
                        related_rate = primary_rate
                    related_flow = rub_amount if direction == "EXPENSE" else -rub_amount
                    add_item_flow(related_id, related_flow, related_rate)
                    selected_flow += related_flow
                if selected_flow and not (primary_selected and related_selected):
                    object_item = primary_item if primary_selected else related_item
                    boundary_note = (
                        "Второй объект вне выбранного набора"
                        if primary_selected
                        else "Первый объект вне выбранного набора"
                    )
                    add_factor_op(
                        "transfers",
                        object_item,
                        amount_rub_cents=selected_flow,
                        date_value=date_iso,
                        transaction_id=tx_id,
                        description=(getattr(tx, "comment", None) or None)
                        or boundary_note,
                        category_id=getattr(tx, "category_id", None),
                        category_name=trail[-1] if trail else "Покупка или продажа актива",
                        direction=direction,
                        primary_item=primary_item,
                        related_item=related_item,
                    )
                return

            # Обычные доходы/расходы относим к выбранному счёту-источнику.
            if not primary_selected:
                return

            factor_key = classify_tx(tx, trail)
            signed_amount = sign * rub_amount
            object_item = primary_item
            if factor_key in ("coupons", "dividends", "debt_interest"):
                if related_item is not None:
                    object_item = related_item
            add_factor_op(
                factor_key,
                object_item,
                amount_rub_cents=signed_amount,
                date_value=date_iso,
                transaction_id=tx_id,
                description=(getattr(tx, "comment", None) or None),
                category_id=getattr(tx, "category_id", None),
                category_name=trail[-1] if trail else None,
                direction=direction,
                primary_item=primary_item,
                related_item=related_item,
            )

            if primary_item is not None and primary_id is not None:
                if _is_market_price_item(primary_item):
                    add_item_flow(primary_id, signed_amount, primary_rate)
                else:
                    exposure_sign = 1 if _item_kind(primary_item) == "ASSET" else -1
                    delta = balance_delta_for_item(
                        tx,
                        primary_id,
                        primary_item,
                        primary_id,
                        counter_id,
                        primary_item,
                        counter_item,
                    )
                    rate = get_rate(tx_date, primary_currency)
                    if rate is not None:
                        add_item_flow(
                            primary_id,
                            _js_round(delta * rate) * exposure_sign,
                            rate,
                        )
            return

        if direction == "TRANSFER":
            if counter_id is None or counter_item is None:
                return
            if not primary_selected and not counter_selected:
                return
            selected_flow = 0
            # Денежная/балансовая сторона primary.
            primary_currency = _item_currency(primary_item) if primary_item else "RUB"
            primary_rate = get_rate(tx_date, primary_currency)
            if _is_market_price_item(primary_item):
                rub_amount, primary_rate = to_rub(amt, primary_currency, tx_date)
                if rub_amount is not None and primary_selected:
                    primary_flow = -rub_amount
                    add_item_flow(primary_id, primary_flow, primary_rate)
                    selected_flow += primary_flow
            elif primary_item is not None and primary_id is not None:
                delta = balance_delta_for_item(
                    tx,
                    primary_id,
                    primary_item,
                    primary_id,
                    counter_id,
                    primary_item,
                    counter_item,
                )
                if primary_rate is not None:
                    exposure_sign = 1 if _item_kind(primary_item) == "ASSET" else -1
                    primary_flow = _js_round(delta * primary_rate) * exposure_sign
                    if primary_selected:
                        add_item_flow(primary_id, primary_flow, primary_rate)
                        selected_flow += primary_flow

            # Сторона counterparty.
            counter_currency = _item_currency(counter_item)
            counter_rate = get_rate(tx_date, counter_currency)
            if _is_market_price_item(counter_item):
                raw_counter_amount = getattr(tx, "amount_counterparty", None)
                if raw_counter_amount is not None:
                    rub_counter, counter_rate = to_rub(
                        int(raw_counter_amount or 0), counter_currency, tx_date
                    )
                else:
                    rub_counter, primary_rate_for_counter = to_rub(
                        amt, primary_currency, tx_date
                    )
                    if counter_rate is None:
                        counter_rate = primary_rate_for_counter
                if rub_counter is not None and counter_selected:
                    add_item_flow(counter_id, rub_counter, counter_rate)
                    selected_flow += rub_counter
            else:
                delta = balance_delta_for_item(
                    tx,
                    counter_id,
                    counter_item,
                    primary_id,
                    counter_id,
                    primary_item,
                    counter_item,
                )
                if counter_rate is not None:
                    exposure_sign = 1 if _item_kind(counter_item) == "ASSET" else -1
                    counter_flow = _js_round(delta * counter_rate) * exposure_sign
                    if counter_selected:
                        add_item_flow(counter_id, counter_flow, counter_rate)
                        selected_flow += counter_flow

            if selected_flow and not (primary_selected and counter_selected):
                object_item = primary_item if primary_selected else counter_item
                boundary_note = (
                    "Второй объект вне выбранного набора"
                    if primary_selected
                    else "Первый объект вне выбранного набора"
                )
                add_factor_op(
                    "transfers",
                    object_item,
                    amount_rub_cents=selected_flow,
                    date_value=date_iso,
                    transaction_id=tx_id,
                    description=boundary_note,
                    category_name="Перевод между объектами",
                    direction="TRANSFER",
                    primary_item=primary_item,
                    related_item=counter_item,
                )

    for tx in transactions:
        process_transaction(tx)

    # --- Переоценка по объектам ------------------------------------------
    def item_rate_on_date(item: Any, on_date: date_type) -> float:
        rate = get_rate(on_date, _item_currency(item))
        return float(rate) if rate is not None else 1.0

    all_item_ids = set(opening_values) | set(closing_values) | set(item_flows)
    for item_id in sorted(all_item_ids):
        item = items_by_id.get(item_id)
        if item is None:
            continue
        start_date = item_start_by_id.get(item_id)
        if start_date is None:
            continue
        val_open = opening_values.get(item_id)
        val_close = closing_values.get(item_id)
        active_open = start_date <= valuation_open_date
        active_close = start_date <= valuation_close_date
        flows = item_flows.get(item_id, [])
        if not active_open and not active_close and not flows:
            continue

        v_open = int(val_open["signed_rub"]) if val_open else 0
        v_close = int(val_close["signed_rub"]) if val_close else 0
        total_flow = sum(flow for flow, _rate in flows)
        residual = (v_close - v_open) - total_flow

        missing_open = active_open and val_open is None
        missing_close = active_close and val_close is None
        if missing_open or missing_close:
            add_factor_op(
                "unexplained",
                item,
                amount_rub_cents=residual,
                date_value=valuation_close_date.isoformat(),
                description="Недостаточно данных для оценки объекта на выбранную дату",
            )
            continue

        currency = _item_currency(item)
        fx_open = (
            float(val_open["rate"])
            if val_open
            else item_rate_on_date(item, valuation_open_date)
        )
        fx_close = (
            float(val_close["rate"])
            if val_close
            else item_rate_on_date(item, valuation_close_date)
        )
        m_open = int(val_open["signed_currency"]) if val_open else 0
        m_close = int(val_close["signed_currency"]) if val_close else 0
        market_valued = bool(
            (val_open and val_open["market_valued"])
            or (val_close and val_close["market_valued"])
        )

        flows_asset = 0.0
        currency_effect = m_open * (fx_close - fx_open)
        for flow_rub, flow_rate in flows:
            safe_rate = flow_rate if flow_rate > 0 else 1.0
            flow_asset = flow_rub / safe_rate
            flows_asset += flow_asset
            currency_effect += flow_asset * (fx_close - safe_rate)

        # Объект появился в периоде и не имеет входящего потока (стоимости
        # приобретения/перевода) — его первая оценка является первичным
        # признанием, а не рыночной переоценкой.
        if not active_open and not flows and v_close:
            add_factor_op(
                "accounting_composition",
                item,
                amount_rub_cents=v_close,
                date_value=valuation_close_date.isoformat(),
                description="Первичное признание объекта учёта",
            )
            continue

        if market_valued:
            market_effect = (m_close - m_open - flows_asset) * fx_close
            market_cents = _js_round(market_effect)
            currency_cents = residual - market_cents
            if market_cents:
                add_factor_op(
                    "market_revaluation",
                    item,
                    amount_rub_cents=market_cents,
                    date_value=valuation_close_date.isoformat(),
                    description="Рыночная переоценка стоимости объекта за период",
                )
            if currency_cents:
                add_factor_op(
                    "currency_revaluation",
                    item,
                    amount_rub_cents=currency_cents,
                    date_value=valuation_close_date.isoformat(),
                    description="Валютная переоценка стоимости объекта за период",
                )
        else:
            currency_cents = _js_round(currency_effect)
            unexplained_cents = residual - currency_cents
            # Копеечные расхождения от округления курса не показываем как
            # необъяснённую разницу — относим их к валютной переоценке.
            if abs(unexplained_cents) <= 50:
                currency_cents += unexplained_cents
                unexplained_cents = 0
            if currency_cents:
                add_factor_op(
                    "currency_revaluation",
                    item,
                    amount_rub_cents=currency_cents,
                    date_value=valuation_close_date.isoformat(),
                    description="Валютная переоценка остатка за период",
                )
            if unexplained_cents:
                description = "Расхождение между изменением остатка и операциями"
                if currency == base_currency:
                    description = "Изменение стоимости объекта без операции"
                add_factor_op(
                    "unexplained",
                    item,
                    amount_rub_cents=unexplained_cents,
                    date_value=valuation_close_date.isoformat(),
                    description=description,
                )

    # --- Сборка факторов и гарантия сходимости ---------------------------
    change_rub_cents = closing_net - opening_net

    def factor_sum_before_adjust() -> int:
        return sum(
            op["amount_rub_cents"]
            for entries in fee_ops.values()
            for op in entries
        )

    adjustment = change_rub_cents - factor_sum_before_adjust()
    if adjustment and abs(adjustment) <= 100:
        # Округление на уровне копеек/рубля не должно создавать отдельную
        # «необъяснённую разницу» — прибавляем к самому крупному фактору.
        candidates = [
            key
            for key in FACTOR_ORDER
            if key != "unexplained"
            and abs(
                sum(op["amount_rub_cents"] for op in fee_ops[key])
            )
            > 0
        ]
        if candidates:
            target_key = max(
                candidates,
                key=lambda key: abs(
                    sum(op["amount_rub_cents"] for op in fee_ops[key])
                ),
            )
            add_factor_op(
                target_key,
                None,
                amount_rub_cents=adjustment,
                date_value=valuation_close_date.isoformat(),
                description="Округление расчёта",
                object_key="rounding",
            )
            adjustment = 0
    if adjustment:
        add_factor_op(
            "unexplained",
            None,
            amount_rub_cents=adjustment,
            date_value=valuation_close_date.isoformat(),
            description="Нераспределённое изменение капитала между датами",
            object_key="other",
        )

    factors_out: list[CapitalChangeFactorOut] = []
    for key in FACTOR_ORDER:
        label, description = FACTOR_META[key]
        grouped: dict[str, dict[str, Any]] = {}
        for op in fee_ops[key]:
            object_key = op["object_key"]
            bucket = grouped.get(object_key)
            if bucket is None:
                bucket = {
                    "object": op["object"],
                    "operations": [],
                    "amount_rub_cents": 0,
                }
                grouped[object_key] = bucket
            operation = CapitalChangeOperationOut(
                transaction_id=op["transaction_id"],
                date=op["date"],
                description=op["description"],
                category_id=op["category_id"],
                category_name=op["category_name"],
                amount_rub_cents=op["amount_rub_cents"],
                direction=op["direction"],
                primary_item_id=op["primary_item_id"],
                primary_item_name=op["primary_item_name"],
                related_item_id=op["related_item_id"],
                related_item_name=op["related_item_name"],
            )
            bucket["operations"].append(operation)
            bucket["amount_rub_cents"] += op["amount_rub_cents"]

        objects_out: list[CapitalChangeObjectOut] = []
        for bucket in grouped.values():
            meta = bucket["object"]
            operations = sorted(
                bucket["operations"],
                key=lambda operation: (
                    operation.date,
                    operation.transaction_id or 0,
                ),
                reverse=True,
            )
            objects_out.append(
                CapitalChangeObjectOut(
                    item_id=meta["item_id"],
                    name=meta["name"] or "Без названия",
                    kind=meta["kind"],
                    type_code=meta["type_code"],
                    currency_code=meta["currency_code"],
                    amount_rub_cents=int(bucket["amount_rub_cents"]),
                    operations=operations,
                )
            )
        objects_out.sort(
            key=lambda obj: (
                -abs(obj.amount_rub_cents),
                (obj.name or "").casefold(),
                obj.item_id or 0,
            )
        )
        amount = sum(obj.amount_rub_cents for obj in objects_out)
        factors_out.append(
            CapitalChangeFactorOut(
                key=key,
                label=label,
                description=description,
                amount_rub_cents=amount,
                objects=objects_out,
            )
        )

    reconciled = (
        opening_net + sum(factor.amount_rub_cents for factor in factors_out)
        == closing_net
    )
    has_data = bool(
        opening_values
        or closing_values
        or any(factor.objects for factor in factors_out)
    )

    return CapitalChangeFactorsOut(
        date_from=date_from,
        date_to=date_to,
        opening_rub_cents=opening_net,
        closing_rub_cents=closing_net,
        change_rub_cents=change_rub_cents,
        opening_assets_rub_cents=opening_assets,
        opening_liabilities_rub_cents=opening_liabilities,
        closing_assets_rub_cents=closing_assets,
        closing_liabilities_rub_cents=closing_liabilities,
        factors=factors_out,
        unvalued_items=unvalued_items,
        base_currency=(getattr(user, "base_currency", None) or "RUB").upper(),
        has_data=has_data,
        reconciled=reconciled,
    )
