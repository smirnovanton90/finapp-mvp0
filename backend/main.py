from contextlib import asynccontextmanager
import logging
import math

from fastapi import FastAPI, Depends, HTTPException, Request, UploadFile, File, Query
from fastapi.responses import Response, JSONResponse
from fastapi.staticfiles import StaticFiles
import xml.etree.ElementTree as ET
import bisect
from datetime import datetime, timedelta, date as date_type, time, timezone
from zoneinfo import ZoneInfo
import requests
from pathlib import Path
from io import BytesIO
from PIL import Image
from sqlalchemy.orm import Session, selectinload, aliased
from sqlalchemy import select, delete, func, or_, and_, text, union_all
from sqlalchemy.exc import SQLAlchemyError, ProgrammingError

from db import get_db
from models import (
    Item,
    ItemBalanceCheckpoint,
    ItemMarketValue,
    User,
    OnboardingState,
    Currency,
    FxRate,
    Counterparty,
    Category,
    UserCategoryState,
    UserCounterpartyState,
    Transaction,
    Plan,
    PlanSnapshot,
    Goal,
    BudgetReminderSend,
    DepositReminderSend,
    NetWorthSnapshot,
    MarketPrice,
    UserIntegration,
    BrokerImportedOperation,
    BrokerAccountLink,
    BrokerPositionLink,
    AiChatThread,
    AiChatMessage,
    AiChatAction,
    AiUserMemory,
)
from config import settings
from schemas import (
    ItemCreate,
    ItemOut,
    ItemActualizationUpdate,
    ItemSynonymsAdd,
    CurrencyOut,
    FxRateOut,
    BankOut,
    FxRatesBatchRequest,
    FeaturesOut,
    UserMeOut,
    UserProfileUpdate,
    AccountingStartDateUpdate,
    ItemCloseRequest,
    ItemClosedAtUpdate,
    ItemArchivedAtUpdate,
    ItemMarketValueCreate,
    ItemMarketValueOut,
    ItemCostsOut,
    ItemCostsBatchOut,
    ItemCostHistoryPoint,
    ItemCostHistoryOut,
    CapitalStructureItemOut,
    CapitalStructureGroupOut,
    CapitalStructureSideOut,
    CapitalStructureOut,
    CapitalChangeFactorsOut,
    BalanceCheckpointCreate,
    BalanceCheckpointUpdate,
    BalanceCheckpointOut,
    BalanceAtOut,
    BalanceCheckpointWithItemOut,
    DashboardCashflowOut,
    DashboardCashflowDirectionOut,
    DashboardCashflowCategoryOut,
    DashboardCashflowMonthOut,
)
from auth import get_current_user
from auth_router import router as auth_router

from item_balance_cache import ensure_user_balances_reconciled, signed_item_delta
from transactions import (
    acquisition_filter,
    router as transactions_router,
    purge_card_transactions as purge_card_transactions_fn,
    apply_due_transaction_balances,
)
from plans import router as plans_router
from plan_snapshots import router as plan_snapshots_router
from category_plan_fact import router as category_plan_fact_router
from categories import router as categories_router, invalidate_category_cache
from goals import router as goals_router
from counterparties import router as counterparties_router
from receipts import router as receipts_router
from coingecko import get_market_chart_range, get_simple_price
from market import router as market_router, resolve_coingecko_instrument, resolve_market_instrument, ensure_moex_history_prices
from onboarding import router as onboarding_router
from notifications_router import router as notifications_router
from integrations import router as integrations_router
from ai_chat.router import router as ai_chat_router
from mcp_server.router import router as mcp_tokens_router
from mcp_server.oauth_ui import router as mcp_oauth_ui_router
from mcp_server.server import get_mcp_app, get_mcp_oauth_starlette_routes
from scheduler import start_scheduler, stop_scheduler
from capital_flow import capital_position_event
from capital_change import build_capital_change_factors as build_capital_change_factors_impl
from item_lifecycle import item_closed_date, item_is_archived, item_is_closed_on_or_before
from market_utils import CRYPTO_BOARD_ID, is_crypto_item, is_crypto_type, is_moex_item, is_moex_type
from timezones import (
    effective_timezone,
    today_in_timezone,
    transaction_instant,
    validate_timezone,
)
from actualization import item_actualization_due
from cashflow_forecast import (
    OpenPlanBucket,
    classify_open_plan_for_period,
    plan_local_day,
)
from item_opening_service import (
    create_commission_transaction,
    create_opening_transactions,
    delete_commission_transactions,
    delete_opening_transactions,
    _create_transfer,
    _create_income_expense,
    AUTO_CLOSING_SOURCE,
    _build_item_comment,
)
from counterparty_settlements import (
    ensure_counterparty_settlements_item,
    create_counterparty_settlements_item,
)

@asynccontextmanager
async def lifespan(app: FastAPI):
    from mcp_server.server import mcp_lifespan
    from ai_chat.exchange_rate import start_rate_refresher, stop_rate_refresher

    # startup
    start_scheduler()
    start_rate_refresher()
    async with mcp_lifespan():
        yield
    # shutdown
    stop_rate_refresher()
    stop_scheduler()


# redirect_slashes=False: so /mcp (without trailing slash) reaches the MCP ASGI app
# instead of a 307 redirect that many MCP clients do not follow on POST.
app = FastAPI(
    title="Финатик API",
    version="0.1.0",
    lifespan=lifespan,
    redirect_slashes=False,
)

_FX_CACHE: dict[str, tuple[datetime, list[FxRateOut]]] = {}
_FX_CACHE_TTL = timedelta(hours=1)
_BANK_COUNTERPARTY_TYPE_CODES = {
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

_MANDATORY_COUNTERPARTY_TYPE_CODES = {
    "bank_account",
    "bank_card",
    "deposit",
    "savings_account",
    "brokerage",
    "consumer_loan",
    "mortgage",
    "car_loan",
    "education_loan",
    "loan_to_third_party",
    "third_party_receivables",
    "private_loan",
    "third_party_payables",
}

_OPTIONAL_COUNTERPARTY_TYPE_CODES = {
    "installment",
    "microloan",
    "e_wallet",
    "npf",
    "investment_life_insurance",
    "utilities_debt",
    "telecom_debt",
    "tax_debt",
    "fns_debt",
    "traffic_fines_debt",
    "enforcement_debt",
    "alimony_debt",
    "court_debt",
    "court_fine_debt",
    "personal_income_tax_debt",
    "property_tax_debt",
    "land_tax_debt",
    "transport_tax_debt",
}

app.include_router(auth_router)
app.include_router(transactions_router)
app.include_router(plans_router)
app.include_router(plan_snapshots_router)
app.include_router(category_plan_fact_router)
app.include_router(categories_router)
app.include_router(goals_router, prefix="/budgets")
app.include_router(goals_router, prefix="/goals", include_in_schema=False)  # alias
app.include_router(counterparties_router)
app.include_router(receipts_router)
app.include_router(market_router)
app.include_router(onboarding_router)
app.include_router(notifications_router)
app.include_router(integrations_router)
app.include_router(ai_chat_router)
app.include_router(mcp_tokens_router)
app.include_router(mcp_oauth_ui_router)

# Streamable HTTP MCP endpoint: https://<host>/mcp
# Register both /mcp and /mcp/ as ASGI routes (Mount would 307 /mcp → /mcp/).
from starlette.routing import Route

_mcp_asgi = get_mcp_app()
app.router.routes.insert(
    0, Route("/mcp", endpoint=_mcp_asgi, methods=["GET", "POST", "DELETE"])
)
app.router.routes.insert(
    0, Route("/mcp/", endpoint=_mcp_asgi, methods=["GET", "POST", "DELETE"])
)
# ChatGPT sometimes uses the connector base URL without /mcp and POSTs to "/".
# Accept Streamable HTTP there too (do not bind GET / — keep /docs etc.).
app.router.routes.insert(
    0, Route("/", endpoint=_mcp_asgi, methods=["POST", "DELETE"])
)
# OAuth AS discovery + /authorize /token /register (ChatGPT), mounted at API root.
for _oauth_route in reversed(get_mcp_oauth_starlette_routes()):
    app.router.routes.insert(0, _oauth_route)

UPLOADS_DIR = Path(__file__).resolve().parent / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")
# CodecPro for MCP OAuth HTML fallback (same font as frontend AuthShell).
_OAUTH_FONTS_DIR = Path(__file__).resolve().parent.parent / "frontend" / "public" / "fonts"
if _OAUTH_FONTS_DIR.is_dir():
    app.mount(
        "/oauth-static/fonts",
        StaticFiles(directory=str(_OAUTH_FONTS_DIR)),
        name="oauth-static-fonts",
    )

from fastapi.middleware.cors import CORSMiddleware

_CORS_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://localhost:3000",
    "https://127.0.0.1:3000",
    "http://100.102.227.0",
    "https://100.102.227.0",
    "http://100.102.227.0:3000",
    "https://100.102.227.0:3000",
    "http://100.120.67.109:3000",
    "https://100.120.67.109:3000",
    "http://100.120.67.109:8000",
    "https://100.120.67.109:8000",
    "http://157.22.230.201",
    "https://157.22.230.201",
    "https://finatik.ru",
    "https://www.finatik.ru",
    "http://finatik.ru",
    "http://www.finatik.ru",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _cors_headers(origin: str | None) -> dict:
    if origin and origin in _CORS_ORIGINS:
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Methods": "*",
            "Access-Control-Allow-Headers": "*",
        }
    return {}


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    origin = request.headers.get("origin")
    headers = {**_cors_headers(origin), **(exc.headers or {})}
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=headers,
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logging.exception("Unhandled exception: %s", exc)
    origin = request.headers.get("origin")
    return JSONResponse(
        status_code=500,
        content={"detail": str(exc)},
        headers=_cors_headers(origin),
    )


def _parse_date_req(date_req: str | None) -> date_type | None:
    if not date_req:
        return None
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d.%m.%Y"):
        try:
            return datetime.strptime(date_req, fmt).date()
        except ValueError:
            continue
    return None


def _fetch_cbr_rates(date_req: str | None) -> tuple[date_type, list[FxRateOut]]:
    params = {"date_req": date_req} if date_req else None
    response = requests.get("https://cbr.ru/scripts/XML_daily.asp", params=params, timeout=20)
    response.raise_for_status()

    root = ET.fromstring(response.content)
    response_date_text = (root.attrib.get("Date") or "").strip()
    response_date = None
    if response_date_text:
        try:
            response_date = datetime.strptime(response_date_text, "%d.%m.%Y").date()
        except ValueError:
            response_date = None

    rates: list[FxRateOut] = []

    for valute in root.findall("Valute"):
        char_code = (valute.findtext("CharCode") or "").strip()
        if not char_code:
            continue

        nominal_text = (valute.findtext("Nominal") or "").strip()
        value_text = (valute.findtext("Value") or "").strip()

        try:
            nominal = int(nominal_text)
        except ValueError:
            nominal = 1

        try:
            value = float(value_text.replace(",", "."))
        except ValueError:
            value = 0.0

        rate = value / nominal if nominal else 0.0
        rates.append(FxRateOut(char_code=char_code, nominal=nominal, value=value, rate=rate))

    rates.append(FxRateOut(char_code="RUB", nominal=1, value=1.0, rate=1.0))
    rates.sort(key=lambda r: r.char_code)
    fallback_date = _parse_date_req(date_req) or datetime.utcnow().date()
    return (response_date or fallback_date), rates


def _load_fx_rates(date_req: date_type, db: Session) -> list[FxRateOut] | None:
    rows = db.execute(
        select(FxRate)
        .where(FxRate.rate_date == date_req)
        .order_by(FxRate.char_code.asc())
    ).scalars().all()
    if not rows:
        return None
    return [
        FxRateOut(
            char_code=row.char_code,
            nominal=row.nominal,
            value=row.value,
            rate=row.rate,
        )
        for row in rows
    ]


def _store_fx_rates(date_req: date_type, rates: list[FxRateOut], db: Session) -> None:
    db.execute(delete(FxRate).where(FxRate.rate_date == date_req))
    for rate in rates:
        db.add(
            FxRate(
                rate_date=date_req,
                char_code=rate.char_code,
                nominal=rate.nominal,
                value=rate.value,
                rate=rate.rate,
            )
        )
    db.commit()


def _get_fx_rates(date_req: str | None, db: Session) -> list[FxRateOut]:
    cache_key = date_req or "latest"
    cached = _FX_CACHE.get(cache_key)
    now = datetime.utcnow()
    today = now.date()

    if cached and (now - cached[0]) < _FX_CACHE_TTL:
        return cached[1]

    parsed_date = _parse_date_req(date_req)
    requested_date = parsed_date if parsed_date and parsed_date <= today else None
    stored: list[FxRateOut] | None = None
    try:
        if requested_date:
            stored = _load_fx_rates(requested_date, db)
        else:
            latest_date = db.execute(
                select(func.max(FxRate.rate_date)).where(FxRate.rate_date <= today)
            ).scalar()
            if latest_date:
                stored = _load_fx_rates(latest_date, db)
        if stored:
            _FX_CACHE[cache_key] = (now, stored)
            return stored
    except SQLAlchemyError:
        stored = None

    try:
        fetched_date, rates = _fetch_cbr_rates(date_req if requested_date else None)
    except requests.RequestException:
        if cached:
            return cached[1]
        if stored:
            return stored
        # Fallback: ближайшая доступная дата в БД — сначала на/до запрошенной,
        # затем ближайшая после (например, если курс появился позже).
        if requested_date:
            try:
                fallback_date = db.execute(
                    select(func.max(FxRate.rate_date))
                    .where(FxRate.rate_date < requested_date)
                ).scalar()
                if fallback_date is None:
                    fallback_date = db.execute(
                        select(func.min(FxRate.rate_date))
                        .where(FxRate.rate_date > requested_date)
                    ).scalar()
                if fallback_date:
                    fallback_rates = _load_fx_rates(fallback_date, db)
                    if fallback_rates:
                        _FX_CACHE[cache_key] = (now, fallback_rates)
                        return fallback_rates
            except SQLAlchemyError:
                pass
        raise

    store_date = requested_date or fetched_date
    if store_date > today:
        store_date = today
    try:
        _store_fx_rates(store_date, rates, db)
    except SQLAlchemyError:
        db.rollback()
    _FX_CACHE[cache_key] = (now, rates)
    return rates


def _normalize_currency_code(value: str | None, default: str = "RUB") -> str:
    code = (value or default).strip().upper()
    return code if len(code) == 3 else default


def _user_base_currency(user: object | None) -> str:
    """Базовая валюта пользователя (по умолчанию RUB)."""
    return _normalize_currency_code(getattr(user, "base_currency", None), "RUB")


def _get_fx_rate_for_date(
    rate_date: date_type,
    currency_code: str,
    db: Session,
) -> float | None:
    """Курс валюты к рублю (RUB за 1 единицу) на дату или ближайшую доступную дату.

    Если точного курса на дату нет (выходной, праздник, старые данные), берётся
    ближайший доступный курс: сначала последний на/до даты, затем ближайший после,
    затем последний известный курс из ЦБ. Это позволяет не терять суммы и не
    считать валюту 1:1 при отсутствии курса на конкретный день.
    """
    code = _normalize_currency_code(currency_code)
    if code == "RUB":
        return 1.0
    date_req = rate_date.strftime("%d/%m/%Y")
    try:
        rates = _get_fx_rates(date_req, db)
    except Exception:
        rates = []
    for rate in rates:
        if rate.char_code == code and rate.rate > 0:
            return rate.rate
    # Fallback 1: most recent valid rate on or before this date
    row = db.execute(
        select(FxRate.rate)
        .where(
            FxRate.char_code == code,
            FxRate.rate_date <= rate_date,
            FxRate.rate > 0,
        )
        .order_by(FxRate.rate_date.desc())
        .limit(1)
    ).scalar()
    if row is not None:
        return float(row) if row > 0 else None
    # Fallback 2: nearest valid rate after this date
    row = db.execute(
        select(FxRate.rate)
        .where(
            FxRate.char_code == code,
            FxRate.rate_date > rate_date,
            FxRate.rate > 0,
        )
        .order_by(FxRate.rate_date.asc())
        .limit(1)
    ).scalar()
    if row is not None:
        return float(row)
    # Fallback 3: latest known CBR rate for historical dates before first stored rate
    try:
        latest_rates = _get_fx_rates(None, db)
        for rate in latest_rates:
            if rate.char_code == code and rate.rate > 0:
                return rate.rate
    except Exception:
        pass
    return None


def _get_fx_rate_to_currency_for_date(
    rate_date: date_type,
    currency_code: str | None,
    target_currency: str | None,
    db: Session,
) -> float | None:
    """Курс пересчёта из currency_code в target_currency (target за 1 единицу source)."""
    from_code = _normalize_currency_code(currency_code)
    target_code = _normalize_currency_code(target_currency)
    if from_code == target_code:
        return 1.0
    rate_from = _get_fx_rate_for_date(rate_date, from_code, db)
    if rate_from is None or rate_from <= 0:
        return None
    if target_code == "RUB":
        return float(rate_from)
    rate_target = _get_fx_rate_for_date(rate_date, target_code, db)
    if rate_target is None or rate_target <= 0:
        return None
    return float(rate_from) / float(rate_target)


def _convert_amount_strict(
    amount_minor: int,
    from_currency: str | None,
    to_currency: str | None,
    rate_date: date_type,
    db: Session,
) -> int | None:
    """Convert amount between currencies; None if no rate for either currency."""
    from_code = _normalize_currency_code(from_currency)
    to_code = _normalize_currency_code(to_currency)
    if amount_minor == 0 or from_code == to_code:
        return int(amount_minor)
    rate = _get_fx_rate_to_currency_for_date(rate_date, from_code, to_code, db)
    if rate is None or rate <= 0:
        return None
    return int(round(amount_minor * rate))


def _convert_amount_to_base(
    amount_minor: int,
    from_currency: str | None,
    rate_date: date_type,
    user_or_base: object | str | None,
    db: Session,
) -> int | None:
    base = (
        user_or_base
        if isinstance(user_or_base, str)
        else _user_base_currency(user_or_base)
    )
    return _convert_amount_strict(
        amount_minor, from_currency, base, rate_date, db
    )


def _convert_amount_between_currencies(
    amount_minor: int,
    from_currency: str | None,
    to_currency: str | None,
    rate_date: date_type,
    db: Session,
) -> int:
    """Convert amount between currencies via FX rates (both in minor units).

    from_currency/to_currency are ISO codes like 'RUB', 'USD'. Если курса нет,
    используется ближайшая доступная дата; в крайнем случае — исходная сумма.
    """
    converted = _convert_amount_strict(
        amount_minor, from_currency, to_currency, rate_date, db
    )
    return amount_minor if converted is None else converted


def _get_latest_market_price(
    db: Session,
    instrument_id: str,
    board_id: str | None,
) -> MarketPrice | None:
    if not board_id:
        return None
    return (
        db.execute(
            select(MarketPrice)
            .where(
                MarketPrice.instrument_id == instrument_id,
                MarketPrice.board_id == board_id,
            )
            .order_by(MarketPrice.price_date.desc())
        )
        .scalars()
        .first()
    )


def _get_market_price_on_or_before(
    db: Session,
    instrument_id: str,
    board_id: str | None,
    on_or_before: date_type,
) -> MarketPrice | None:
    """Return the latest market price for instrument/board with price_date <= on_or_before."""
    if not board_id:
        return None
    return (
        db.execute(
            select(MarketPrice)
            .where(
                MarketPrice.instrument_id == instrument_id,
                MarketPrice.board_id == board_id,
                MarketPrice.price_date <= on_or_before,
            )
            .order_by(MarketPrice.price_date.desc())
        )
        .scalars()
        .first()
    )


def _get_latest_item_market_value_values(
    db: Session,
    item_id: int,
    user_id: int,
    item: "Item | None" = None,
    target_currency: str = "RUB",
) -> tuple[int | None, int | None]:
    """Последняя ручная оценка: (в валюте актива, в target_currency)."""
    row = (
        db.query(ItemMarketValue)
        .filter(
            ItemMarketValue.item_id == item_id,
            ItemMarketValue.user_id == user_id,
            ItemMarketValue.value_date <= date_type.today(),
        )
        .order_by(ItemMarketValue.value_date.desc())
        .limit(1)
        .first()
    )
    if not row:
        return None, None
    it = item or db.get(Item, item_id)
    if not it:
        return getattr(row, "value_currency_cents", None), None
    currency = (it.currency_code or "RUB").upper()
    target = _normalize_currency_code(target_currency)
    vc = getattr(row, "value_currency_cents", None)
    if vc is not None:
        converted = _convert_amount_strict(
            vc, currency, target, row.value_date, db
        )
        return vc, converted
    # Legacy: value_rub хранится в рублях. Возвращаем стоимость в валюте актива и в target.
    base_converted = _convert_amount_strict(
        row.value_rub, "RUB", target, row.value_date, db
    )
    if currency == "RUB":
        return int(row.value_rub), base_converted
    asset_converted = _convert_amount_strict(
        row.value_rub, "RUB", currency, row.value_date, db
    )
    return asset_converted, base_converted


def _get_latest_item_market_value_rub(
    db: Session, item_id: int, user_id: int, item: "Item | None" = None
) -> int | None:
    """Последняя рыночная стоимость по item_market_values в рублях. Для не-MOEX активов."""
    _, value = _get_latest_item_market_value_values(db, item_id, user_id, item, "RUB")
    return value


def _item_market_value_storage_from_payload(
    payload: ItemMarketValueCreate, item: Item, db: Session
) -> tuple[int, int | None]:
    """Returns (value_rub, value_currency_cents) for DB storage from create/update payload."""
    if payload.value_currency_cents is not None:
        vc = payload.value_currency_cents
        currency = (item.currency_code or "RUB").upper()
        if currency == "RUB":
            return (vc, vc)
        rate = _get_fx_rate_for_date(payload.value_date, currency, db)
        vr = int(round((vc / 100) * rate * 100)) if rate else 0
        return (vr, vc)
    vr = payload.value_rub or 0
    if (item.currency_code or "RUB").upper() == "RUB":
        return (vr, vr)
    return (vr, None)


def _item_market_value_to_out(row: ItemMarketValue, item: Item, db: Session) -> ItemMarketValueOut:
    """Build ItemMarketValueOut; value_rub is RUB equivalent when value_currency_cents is set."""
    vc = getattr(row, "value_currency_cents", None)
    if vc is not None:
        currency = (item.currency_code or "RUB").upper()
        if currency == "RUB":
            value_rub_out = vc
        else:
            rate = _get_fx_rate_for_date(row.value_date, currency, db)
            value_rub_out = int(round((vc / 100) * rate * 100)) if rate else row.value_rub
        return ItemMarketValueOut(
            id=row.id,
            item_id=row.item_id,
            value_date=row.value_date,
            value_rub=value_rub_out,
            value_currency_cents=vc,
            created_at=row.created_at,
        )
    return ItemMarketValueOut(
        id=row.id,
        item_id=row.item_id,
        value_date=row.value_date,
        value_rub=row.value_rub,
        value_currency_cents=None,
        created_at=row.created_at,
    )


def _get_market_price_usd_cents(db: Session, price: MarketPrice) -> int | None:
    """Читает price_usd_cents из market_prices по id (колонка может отсутствовать до миграции).
    Используется savepoint, чтобы при ошибке (нет колонки) не прерывать основную транзакцию."""
    savepoint = db.begin_nested()
    try:
        row = db.execute(
            text("SELECT price_usd_cents FROM market_prices WHERE id = :id"),
            {"id": price.id},
        ).fetchone()
        savepoint.commit()
        return int(row[0]) if row and row[0] is not None else None
    except Exception:
        savepoint.rollback()
        return None


def _compute_market_value_rub(
    item: Item,
    price: MarketPrice | None,
    db: Session,
) -> int | None:
    if not price:
        return None
    if item.type_code == "crypto" and item.quantity_units is not None:
        # Для крипты возвращаем стоимость в центах USD (валюта актива), не в рублях
        price_usd_cents = _get_market_price_usd_cents(db, price)
        if price_usd_cents is not None:
            return int(round(float(item.quantity_units) * price_usd_cents))
        if price.price_cents is None:
            return None
        return int(round(float(item.quantity_units) * price.price_cents))
    if item.position_lots is None:
        return None
    lot_size = item.lot_size or 1
    units = item.position_lots * lot_size
    if units <= 0:
        return 0
    if item.type_code == "bonds":
        if price.price_cents is not None:
            dirty_price = price.price_cents + (price.accint_cents or 0)
            value_cents = int(round(dirty_price * units))
        elif item.face_value_cents is not None and price.price_percent_bp is not None:
            clean_price = item.face_value_cents * price.price_percent_bp / 10000
            dirty_price = clean_price + (price.accint_cents or 0)
            value_cents = int(round(dirty_price * units))
        else:
            return None
    else:
        if price.price_cents is None:
            return None
        value_cents = price.price_cents * units

    currency_code = price.currency_code or item.currency_code
    rate = _get_fx_rate_for_date(price.price_date, currency_code, db)
    if rate is None:
        return None
    rub_value = int(round((value_cents / 100) * rate * 100))
    return rub_value


def _default_primary_value_kind(type_code: str, kind: str) -> str:
    """Default primary_value_kind by asset/liability type (plan: п. 2.2)."""
    if kind == "LIABILITY":
        return "BALANCE"
    # ASSET
    cash = {"cash", "bank_account", "bank_card", "savings_account", "e_wallet", "brokerage"}
    investment = {"deposit", "securities", "bonds", "etf", "bpif", "pif", "iis", "precious_metals", "crypto"}
    third_party_debt = {"loan_to_third_party", "counterparty_settlements"}
    real_estate = {"real_estate", "townhouse", "land_plot", "garage", "commercial_real_estate", "real_estate_share"}
    transport = {"car", "motorcycle", "boat", "trailer", "special_vehicle", "air_transport"}
    valuables = {"jewelry", "electronics", "art", "collectibles", "other_valuables"}
    pension = {"npf", "investment_life_insurance"}
    other_asset = {"business_share", "sole_proprietor", "other_asset"}
    if type_code in cash or type_code in third_party_debt or type_code in pension or type_code in other_asset:
        return "BALANCE"
    if type_code in investment or type_code in real_estate or type_code in transport or type_code in valuables:
        return "MARKET"
    return "BALANCE"


def _apply_logo_url(counterparty: Counterparty) -> None:
    counterparty.logo_url = (
        f"{settings.public_base_url}/counterparties/{counterparty.id}/logo"
        if counterparty.logo_data
        else None
    )


MAX_ITEM_PHOTO_BYTES = 2 * 1024 * 1024
MAX_ITEM_PHOTO_DIM = 1024
ALLOWED_ITEM_PHOTO_FORMATS = {"PNG", "JPEG", "WEBP"}
_FORMAT_TO_MIME = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}


def _apply_item_photo_url(item: Item) -> None:
    url = (
        f"{settings.public_base_url}/items/{item.id}/photo"
        if item.photo_data
        else None
    )
    setattr(item, "photo_url", url)


def _enrich_items_linked_brokerage_accounts(db: Session, user_id: int, items: list[Item]) -> None:
    """Имя брокерского счёта и банк для позиции: broker_position_links и/или импорт T‑Invest (транзакции)."""
    for it in items:
        setattr(it, "linked_brokerage_accounts", [])
    ids = [i.id for i in items]
    if not ids:
        return
    by_item: dict[int, list[dict[str, str | int | None]]] = {}
    seen_keys: set[tuple[int, int]] = set()

    acct_item = aliased(Item)
    stmt_pl = (
        select(
            BrokerPositionLink.item_id.label("pos_item_id"),
            BrokerAccountLink.display_name,
            acct_item.id.label("acct_item_id"),
            acct_item.name.label("acct_item_name"),
            Counterparty.name.label("bank_name"),
            Counterparty.id.label("bank_counterparty_id"),
        )
        .select_from(BrokerPositionLink)
        .join(
            BrokerAccountLink,
            and_(
                BrokerAccountLink.integration_id == BrokerPositionLink.integration_id,
                BrokerAccountLink.external_account_id == BrokerPositionLink.external_account_id,
            ),
        )
        .join(acct_item, acct_item.id == BrokerAccountLink.item_id)
        .outerjoin(Counterparty, Counterparty.id == acct_item.counterparty_id)
        .where(
            BrokerPositionLink.item_id.in_(ids),
            acct_item.user_id == user_id,
            BrokerAccountLink.item_id.isnot(None),
        )
    )
    rows_pl = db.execute(stmt_pl).all()
    for row in rows_pl:
        iid = row.pos_item_id
        acct_id = row.acct_item_id
        dedupe = (iid, acct_id)
        if dedupe in seen_keys:
            continue
        seen_keys.add(dedupe)
        display = (row.display_name or "").strip()
        nm = (row.acct_item_name or "").strip()
        account_name = display or nm or "Брокерский счёт"
        bank = (row.bank_name or "").strip() or None
        bcp_id = int(row.bank_counterparty_id) if row.bank_counterparty_id is not None else None
        by_item.setdefault(iid, []).append(
            {
                "account_name": account_name,
                "bank_name": bank,
                "bank_counterparty_id": bcp_id,
            }
        )

    # Импорт операций без sync_positions: связь счёт→актив только в транзакциях (primary = брокерский Item).
    acct_b = aliased(Item)
    stmt_tx = (
        select(
            Transaction.related_item_id.label("rel_item_id"),
            BrokerAccountLink.display_name,
            acct_b.id.label("acct_item_id"),
            acct_b.name.label("acct_item_name"),
            Counterparty.name.label("bank_name"),
            Counterparty.id.label("bank_counterparty_id"),
        )
        .select_from(Transaction)
        .join(BrokerImportedOperation, BrokerImportedOperation.transaction_id == Transaction.id)
        .join(
            BrokerAccountLink,
            and_(
                BrokerAccountLink.integration_id == BrokerImportedOperation.integration_id,
                BrokerAccountLink.item_id == Transaction.primary_item_id,
            ),
        )
        .join(acct_b, acct_b.id == BrokerAccountLink.item_id)
        .outerjoin(Counterparty, Counterparty.id == acct_b.counterparty_id)
        .where(
            Transaction.related_item_id.in_(ids),
            Transaction.user_id == user_id,
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            Transaction.primary_item_id.isnot(None),
            BrokerAccountLink.item_id.isnot(None),
            acct_b.user_id == user_id,
        )
        .distinct()
    )
    rows_tx = db.execute(stmt_tx).all()
    for row in rows_tx:
        if row.rel_item_id is None:
            continue
        iid = row.rel_item_id
        acct_id = row.acct_item_id
        dedupe = (iid, acct_id)
        if dedupe in seen_keys:
            continue
        seen_keys.add(dedupe)
        display = (row.display_name or "").strip()
        nm = (row.acct_item_name or "").strip()
        account_name = display or nm or "Брокерский счёт"
        bank = (row.bank_name or "").strip() or None
        bcp_id = int(row.bank_counterparty_id) if row.bank_counterparty_id is not None else None
        by_item.setdefault(iid, []).append(
            {
                "account_name": account_name,
                "bank_name": bank,
                "bank_counterparty_id": bcp_id,
            }
        )

    for it in items:
        setattr(it, "linked_brokerage_accounts", by_item.get(it.id, []))


def _resolve_card_account_id(
    db: Session,
    user: User,
    payload: ItemCreate,
    counterparty_id: int | None,
) -> int | None:
    if payload.card_account_id is None:
        return None
    if payload.type_code != "bank_card":
        raise HTTPException(
            status_code=400,
            detail="card_account_id is only allowed for bank_card.",
        )
    linked = db.get(Item, payload.card_account_id)
    if (
        not linked
        or linked.user_id != user.id
        or linked.kind != "ASSET"
        or linked.type_code != "bank_account"
    ):
        raise HTTPException(status_code=400, detail="Invalid card_account_id")
    if counterparty_id is None or linked.counterparty_id != counterparty_id:
        raise HTTPException(
            status_code=400, detail="Card and account banks must match"
        )
    if linked.currency_code != payload.currency_code:
        raise HTTPException(
            status_code=400, detail="Card and account currencies must match"
        )
    return linked.id


def _resolve_card_kind_and_limit(
    payload: ItemCreate,
    existing_item: Item | None = None,
) -> tuple[str | None, int | None, str]:
    if payload.type_code != "bank_card":
        if payload.card_kind is not None:
            raise HTTPException(
                status_code=400, detail="card_kind is only allowed for bank_card."
            )
        if payload.credit_limit is not None:
            raise HTTPException(
                status_code=400, detail="credit_limit is only allowed for bank_card."
            )
        return None, None, payload.kind

    if payload.kind != "ASSET":
        raise HTTPException(status_code=400, detail="bank_card kind must be ASSET.")

    card_kind = payload.card_kind or "DEBIT"
    if existing_item and existing_item.type_code == "bank_card":
        existing_kind = existing_item.card_kind or "DEBIT"
        if card_kind != existing_kind:
            raise HTTPException(
                status_code=400, detail="card_kind cannot be changed for bank_card."
            )

    if card_kind == "CREDIT":
        credit_limit = (
            payload.credit_limit
            if payload.credit_limit is not None
            else existing_item.credit_limit if existing_item else None
        )
        if credit_limit is None:
            raise HTTPException(
                status_code=400, detail="credit_limit is required for credit bank_card."
            )
        return card_kind, credit_limit, "ASSET"

    if payload.credit_limit is not None:
        raise HTTPException(
            status_code=400, detail="credit_limit is only allowed for credit bank_card."
        )
    return card_kind, None, "ASSET"

def _ensure_accounting_start_date(user: User) -> date_type:
    if not user.accounting_start_date:
        raise HTTPException(
            status_code=400,
            detail="Accounting start date is not set.",
        )
    return user.accounting_start_date


def _resolve_history_status(open_date: date_type, accounting_start_date: date_type) -> str:
    from accounting_start import resolve_history_status

    return resolve_history_status(open_date, accounting_start_date)


def _resolve_opening_counterparty(
    db: Session,
    user: User,
    counterparty_item_id: int | None,
    currency_code: str,
) -> Item | None:
    if counterparty_item_id is None:
        return None
    counterparty = db.get(Item, counterparty_item_id)
    if (
        not counterparty
        or counterparty.user_id != user.id
        or counterparty.kind != "ASSET"
        or counterparty.archived_at is not None
        or counterparty.closed_at is not None
    ):
        raise HTTPException(status_code=400, detail="Invalid opening_counterparty_item_id")
    if counterparty.currency_code != currency_code:
        raise HTTPException(
            status_code=400,
            detail="Opening counterparty item currency must match the item currency.",
        )
    return counterparty


def _resolve_commission_payment_item(
    db: Session,
    user: User,
    payment_item_id: int | None,
) -> Item:
    if payment_item_id is None:
        raise HTTPException(status_code=400, detail="commission_payment_item_id is required")
    payment_item = db.get(Item, payment_item_id)
    if (
        not payment_item
        or payment_item.user_id != user.id
        or payment_item.archived_at is not None
        or payment_item.closed_at is not None
    ):
        raise HTTPException(status_code=400, detail="Invalid commission_payment_item_id")
    if is_moex_item(payment_item):
        raise HTTPException(
            status_code=400,
            detail="commission_payment_item_id must reference a non-MOEX item",
        )
    return payment_item

@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/features", response_model=FeaturesOut)
def get_features():
    """Публичные выключатели функций для клиента (FIN-198)."""
    return FeaturesOut(integrations_enabled=settings.integrations_enabled)


MAX_PHOTO_BYTES = 2 * 1024 * 1024
MAX_PHOTO_DIM = 1024
ALLOWED_PHOTO_FORMATS = {"PNG", "JPEG", "WEBP"}
FORMAT_TO_MIME = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}


def build_user_photo_url(user_id: int) -> str:
    return f"{settings.public_base_url}/users/me/photo"


def apply_user_photo_url(user: User) -> None:
    if user.photo_data:
        user.photo_url = build_user_photo_url(user.id)


@app.get("/users/me", response_model=UserMeOut)
def get_me(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    apply_user_photo_url(user)
    return user


def apply_accounting_start_date(
    db: Session,
    user: User,
    new_date: date_type,
    *,
    align_open_dates: bool = False,
    commit: bool = True,
) -> dict:
    from accounting_start import apply_accounting_start_date as _apply

    return _apply(
        db,
        user,
        new_date,
        align_open_dates=align_open_dates,
        commit=commit,
    )


@app.post("/users/me/accounting-start-date", response_model=UserMeOut)
def set_accounting_start_date(
    payload: AccountingStartDateUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    apply_accounting_start_date(
        db, user, payload.accounting_start_date, align_open_dates=True
    )
    db.refresh(user)
    return user


@app.patch("/users/me", response_model=UserMeOut)
def update_user_profile(
    payload: UserProfileUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    # Валидация обязательного first_name для всех способов входа
    if payload.first_name is not None:
        user.first_name = payload.first_name.strip() if payload.first_name else None
    if "birth_date" in payload.model_fields_set:
        if payload.birth_date is not None and payload.birth_date > date_type.today():
            raise HTTPException(
                status_code=400,
                detail="Дата рождения не может быть в будущем.",
            )
        user.birth_date = payload.birth_date
    if payload.timezone is not None:
        try:
            user.timezone = validate_timezone(payload.timezone)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    if payload.timezone_auto is not None:
        user.timezone_auto = payload.timezone_auto
    if "timezone_detected" in payload.model_fields_set:
        if payload.timezone_detected is None:
            user.timezone_detected = None
        else:
            try:
                user.timezone_detected = validate_timezone(payload.timezone_detected)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
    if payload.base_currency is not None:
        code = _normalize_currency_code(payload.base_currency, "")
        if len(code) != 3:
            raise HTTPException(status_code=400, detail="Некорректный код базовой валюты.")
        currency_exists = db.execute(
            select(Currency.iso_char_code).where(Currency.iso_char_code == code)
        ).scalar_one_or_none()
        if currency_exists is None:
            raise HTTPException(
                status_code=400,
                detail="Выбранная валюта недоступна.",
            )
        user.base_currency = code

    # Проверка обязательности first_name
    if not user.first_name:
        raise HTTPException(
            status_code=400,
            detail="Укажите, как к вам обращаться.",
        )

    db.commit()
    db.refresh(user)
    apply_user_photo_url(user)
    return user


@app.post("/users/me/photo", response_model=UserMeOut)
async def upload_user_photo(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Файл не загружен.")
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Размер фотографии не должен превышать {MAX_PHOTO_BYTES // (1024 * 1024)} МБ.",
        )

    try:
        image = Image.open(BytesIO(data))
        image.verify()
        image = Image.open(BytesIO(data))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Неверный формат изображения.") from exc

    if image.format not in ALLOWED_PHOTO_FORMATS:
        raise HTTPException(status_code=400, detail="Недопустимый формат изображения.")

    width, height = image.size
    if width > MAX_PHOTO_DIM or height > MAX_PHOTO_DIM:
        raise HTTPException(
            status_code=400,
            detail=f"Разрешение фотографии не должно превышать {MAX_PHOTO_DIM}px.",
        )

    user.photo_mime = FORMAT_TO_MIME[image.format]
    user.photo_data = data
    apply_user_photo_url(user)
    db.commit()
    db.refresh(user)
    apply_user_photo_url(user)
    return user


@app.get("/users/me/photo")
def get_user_photo(
    user: User = Depends(get_current_user),
):
    if not user.photo_data:
        raise HTTPException(status_code=404, detail="Photo not found.")
    media_type = user.photo_mime or "application/octet-stream"
    return Response(content=user.photo_data, media_type=media_type)


@app.post("/users/me/reset-all-data", response_model=UserMeOut)
def reset_all_user_data(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Delete all data for the current user and reset to initial state (onboarding)."""
    # 1. Transactions
    db.query(Transaction).filter(Transaction.user_id == user.id).delete(synchronize_session=False)
    # 1b. Integrations: явная очистка истории импорта, затем удаление интеграций.
    # Не полагаемся только на ON DELETE CASCADE, чтобы сброс работал одинаково во всех окружениях.
    integration_ids = [r[0] for r in db.query(UserIntegration.id).filter(UserIntegration.user_id == user.id).all()]
    if integration_ids:
        db.query(BrokerImportedOperation).filter(
            BrokerImportedOperation.integration_id.in_(integration_ids)
        ).delete(synchronize_session=False)
        db.query(BrokerAccountLink).filter(
            BrokerAccountLink.integration_id.in_(integration_ids)
        ).delete(synchronize_session=False)
        db.query(BrokerPositionLink).filter(
            BrokerPositionLink.integration_id.in_(integration_ids)
        ).delete(synchronize_session=False)
    db.query(UserIntegration).filter(UserIntegration.user_id == user.id).delete(synchronize_session=False)
    # 1c. Срезы планов, снимки капитала и напоминания (ссылаются на планы/бюджеты/активы/транзакции).
    db.query(PlanSnapshot).filter(PlanSnapshot.user_id == user.id).delete(synchronize_session=False)
    db.query(NetWorthSnapshot).filter(NetWorthSnapshot.user_id == user.id).delete(synchronize_session=False)
    db.query(BudgetReminderSend).filter(BudgetReminderSend.user_id == user.id).delete(synchronize_session=False)
    db.query(DepositReminderSend).filter(DepositReminderSend.user_id == user.id).delete(synchronize_session=False)
    # 2. Plans
    db.query(Plan).filter(Plan.user_id == user.id).delete(synchronize_session=False)
    # 3. Goals (limits)
    db.query(Goal).filter(Goal.user_id == user.id).delete(synchronize_session=False)
    # 4. User category / counterparty state
    db.query(UserCategoryState).filter(UserCategoryState.user_id == user.id).delete(synchronize_session=False)
    db.query(UserCounterpartyState).filter(UserCounterpartyState.user_id == user.id).delete(synchronize_session=False)
    # 5. Item market values and balance checkpoints
    db.query(ItemMarketValue).filter(ItemMarketValue.user_id == user.id).delete(synchronize_session=False)
    db.query(ItemBalanceCheckpoint).filter(ItemBalanceCheckpoint.user_id == user.id).delete(synchronize_session=False)
    # 6. Items
    db.query(Item).filter(Item.user_id == user.id).delete(synchronize_session=False)
    # 8. User's counterparties (owner_user_id = user.id)
    db.query(Counterparty).filter(Counterparty.owner_user_id == user.id).delete(synchronize_session=False)
    # 9. User's categories (owner_user_id = user.id): сначала обнуляем parent_id у пользовательских категорий,
    #    чтобы не нарушать FK при удалении (дочерние удаляются перед родителями)
    user_category_ids = [r[0] for r in db.query(Category.id).filter(Category.owner_user_id == user.id).all()]
    if user_category_ids:
        db.query(Category).filter(
            Category.owner_user_id == user.id,
            Category.parent_id.isnot(None),
            Category.parent_id.in_(user_category_ids),
        ).update({Category.parent_id: None}, synchronize_session=False)
    db.query(Category).filter(Category.owner_user_id == user.id).delete(synchronize_session=False)
    invalidate_category_cache(user.id)
    # 9b. Персональные надстройки над справочниками по умолчанию уже удалены выше
    # (UserCategoryState / UserCounterpartyState) — глобальные справочники не трогаем.
    # 10b. AI chat: после «Начать сначала» диалог тоже начинается заново.
    db.query(AiChatAction).filter(AiChatAction.user_id == user.id).delete(synchronize_session=False)
    db.query(AiUserMemory).filter(AiUserMemory.user_id == user.id).delete(synchronize_session=False)
    ai_thread_ids = [
        r[0] for r in db.query(AiChatThread.id).filter(AiChatThread.user_id == user.id).all()
    ]
    if ai_thread_ids:
        db.query(AiChatMessage).filter(
            AiChatMessage.thread_id.in_(ai_thread_ids)
        ).delete(synchronize_session=False)
    db.query(AiChatThread).filter(AiChatThread.user_id == user.id).delete(synchronize_session=False)
    # 11. Onboarding: set to PENDING so onboarding shows again
    stmt = select(OnboardingState).where(
        OnboardingState.user_id == user.id,
        OnboardingState.device_type == "WEB",
    )
    state = db.execute(stmt).scalar_one_or_none()
    if state:
        state.status = "PENDING"
        db.add(state)
    else:
        db.add(OnboardingState(user_id=user.id, device_type="WEB", status="PENDING"))
    # 12. User: clear photo, accounting start date
    user.photo_url = None
    user.photo_mime = None
    user.photo_data = None
    user.accounting_start_date = None
    user.chat_onboarding_step = None
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _populate_latest_market_value(
    db: Session,
    item: Item,
    user,
    base_currency: str,
    today: date_type,
) -> None:
    """Заполняет latest_market_value_currency_cents (валюта актива) и latest_market_value_rub (база)."""
    setattr(item, "latest_market_value_currency_cents", None)
    setattr(item, "latest_market_value_rub", None)
    if is_moex_item(item) or is_crypto_item(item):
        try:
            price = _get_latest_market_price(db, item.instrument_id, item.instrument_board_id)
            value = _compute_market_value_rub(item, price, db)
            if value is not None:
                if is_crypto_item(item) and (item.currency_code or "RUB").upper() != "RUB":
                    usd_cents = _get_market_price_usd_cents(db, price) if price else None
                    if usd_cents is not None:
                        setattr(item, "latest_market_value_currency_cents", value)
                        converted = _convert_amount_strict(
                            value,
                            (item.currency_code or "USD").upper(),
                            base_currency,
                            today,
                            db,
                        )
                        setattr(item, "latest_market_value_rub", converted)
                    else:
                        # value в рублях (legacy-ветка)
                        converted = _convert_amount_strict(
                            value, "RUB", base_currency, today, db
                        )
                        setattr(item, "latest_market_value_rub", converted)
                        rate = _get_fx_rate_for_date(today, (item.currency_code or "USD").upper(), db)
                        if rate is not None and rate > 0:
                            setattr(item, "latest_market_value_currency_cents", int(round(value / rate)))
                else:
                    # _compute_market_value_rub для MOEX возвращает рубли (валюта актива RUB)
                    setattr(item, "latest_market_value_currency_cents", value)
                    converted = _convert_amount_strict(
                        value, "RUB", base_currency, today, db
                    )
                    setattr(item, "latest_market_value_rub", converted)
        except Exception:
            pass
        return
    if getattr(item, "primary_value_kind", None) == "MARKET":
        vc, base_value = _get_latest_item_market_value_values(
            db, item.id, user.id, item, base_currency
        )
        setattr(item, "latest_market_value_currency_cents", vc)
        setattr(item, "latest_market_value_rub", base_value)


def _finalize_item_out(item: Item, base_currency: str, balance_base: int) -> ItemOut:
    """Сериализует Item в ItemOut, не меняя ORM-колонки (current_value_rub в БД остаётся RUB-кэшем)."""
    out = ItemOut.model_validate(item)
    out.base_currency = base_currency
    out.current_value_rub = int(balance_base)
    out.balance_rub_cents = int(balance_base)
    return out


def _item_out_for_user(
    db: Session,
    user: User,
    item: Item,
    *,
    base_currency: str | None = None,
    today: date_type | None = None,
) -> ItemOut:
    """Единый ответ ItemOut для всех эндпоинтов: агрегаты пересчитаны в базовую валюту."""
    base = base_currency or _user_base_currency(user)
    today = today or date_type.today()
    tz_name = effective_timezone(user)
    actualization_today = today_in_timezone(tz_name).date()
    _populate_latest_market_value(db, item, user, base, today)
    bc, br = _item_balance_currency_and_rub_consistent(db, user.id, item, today, base)
    setattr(item, "balance_currency_cents", bc)
    setattr(item, "balance_rub_cents", br)
    setattr(
        item,
        "actualization_due",
        item_actualization_due(item, tz_name, actualization_today),
    )
    _apply_item_photo_url(item)
    return _finalize_item_out(item, base, br)


@app.get("/items", response_model=list[ItemOut])
def list_items(
    include_archived: bool = False,
    include_closed: bool = False,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    apply_due_transaction_balances(db, user)
    ensure_user_balances_reconciled(db, user.id)
    base_currency = _user_base_currency(user)
    stmt = select(Item).where(Item.user_id == user.id)

    if not include_archived:
        stmt = stmt.where(Item.archived_at.is_(None))
    if not include_closed:
        stmt = stmt.where(Item.closed_at.is_(None))

    stmt = stmt.order_by(Item.created_at.desc())
    items = list(db.execute(stmt).scalars())
    today = date_type.today()
    for item in items:
        _populate_latest_market_value(db, item, user, base_currency, today)
    # Стоимость приобретения и вложений нужна только если она и есть основная стоимость.
    # Для обычного сальдо эти суммы на списке не показываются, а их расчёт читает
    # все связанные сделки по каждому активу и задерживает весь ответ.
    for item in items:
        kind = (getattr(item, "primary_value_kind", None) or "BALANCE").upper()
        if kind not in ("ACQUISITION", "INVESTED"):
            setattr(item, "acquisition_rub", 0)
            setattr(item, "invested_rub", 0)
            continue
        acq = _compute_acquisition_cost_basis(db, user.id, item.id, item)
        inv_sum = 0
        if kind == "INVESTED":
            inv_txs = (
                db.query(Transaction)
                .filter(
                    Transaction.user_id == user.id,
                    Transaction.related_item_id == item.id,
                    Transaction.asset_link_type == "ASSET_INVESTMENT",
                    Transaction.transaction_type == "ACTUAL",
                    Transaction.deleted_at.is_(None),
                    Transaction.is_split_parent.is_(False),
                )
                .all()
            )
            if inv_txs:
                primary_ids = {t.primary_item_id for t in inv_txs}
                primary_by_id: dict[int, str | None] = {}
                if primary_ids:
                    rows = db.query(Item.id, Item.currency_code).filter(Item.id.in_(primary_ids)).all()
                    primary_by_id = {row.id: row.currency_code for row in rows}
                item_currency = (item.currency_code or "RUB").upper()
                for tx in inv_txs:
                    rate_date = (
                        tx.transaction_date.date()
                        if hasattr(tx.transaction_date, "date")
                        else tx.transaction_date
                    )
                    from_currency = primary_by_id.get(tx.primary_item_id, item_currency)
                    inv_sum += _convert_amount_between_currencies(
                        tx.amount_primary_minor or 0,
                        from_currency,
                        item_currency,
                        rate_date,
                        db,
                    )
        setattr(item, "acquisition_rub", acq)
        setattr(item, "invested_rub", acq + inv_sum)
    balances_base: dict[int, int] = {}
    for item in items:
        bc, br = _item_balance_currency_and_rub_consistent(
            db, user.id, item, today, base_currency
        )
        setattr(item, "balance_currency_cents", bc)
        setattr(item, "balance_rub_cents", br)
        balances_base[item.id] = br
    # Снять ошибочную пометку «закрыт» у взаиморасчётов в валюте с ненулевым сальдо
    # (ранее закрытие определялось по current_value_rub, который для не-RUB не обновлялся)
    needs_commit = False
    for item in items:
        if (
            getattr(item, "type_code", None) == "counterparty_settlements"
            and getattr(item, "balance_currency_cents", 0) != 0
            and item.closed_at is not None
        ):
            item.closed_at = None
            needs_commit = True
    if needs_commit:
        db.commit()
    tz_name = effective_timezone(user)
    actualization_today = today_in_timezone(tz_name).date()
    for item in items:
        setattr(
            item,
            "actualization_due",
            item_actualization_due(item, tz_name, actualization_today),
        )
        _apply_item_photo_url(item)
    _enrich_items_linked_brokerage_accounts(db, user.id, items)
    return [
        _finalize_item_out(item, base_currency, balances_base.get(item.id, 0))
        for item in items
    ]


@app.get("/items/transaction-counts")
def item_transaction_counts(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[int, int]:
    """Сколько операций приходится на каждый актив, без выгрузки самих транзакций."""
    base = (
        Transaction.user_id == user.id,
        Transaction.deleted_at.is_(None),
    )
    parts = [
        select(column.label("item_id")).where(*base, column.isnot(None))
        for column in (
            Transaction.primary_item_id,
            Transaction.counterparty_item_id,
            Transaction.primary_card_item_id,
            Transaction.counterparty_card_item_id,
        )
    ]
    combined = union_all(*parts).subquery()
    rows = db.execute(
        select(combined.c.item_id, func.count()).group_by(combined.c.item_id)
    ).all()
    return {int(item_id): int(count) for item_id, count in rows}


@app.get("/items/{item_id}", response_model=ItemOut)
def get_item(
    item_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    apply_due_transaction_balances(db, user)
    ensure_user_balances_reconciled(db, user.id)
    stmt = (
        select(Item)
        .where(Item.id == item_id, Item.user_id == user.id)
    )
    item = db.execute(stmt).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    base_currency = _user_base_currency(user)
    today = date_type.today()
    _populate_latest_market_value(db, item, user, base_currency, today)
    acq = _compute_acquisition_cost_basis(db, user.id, item_id, item)
    inv_sum = (
        db.query(func.coalesce(func.sum(Transaction.amount_primary_minor), 0))
        .filter(
            Transaction.user_id == user.id,
            Transaction.related_item_id == item_id,
            Transaction.asset_link_type == "ASSET_INVESTMENT",
            Transaction.transaction_type == "ACTUAL",
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
        )
        .scalar()
        or 0
    )
    setattr(item, "acquisition_rub", int(acq))
    setattr(item, "invested_rub", int(acq) + int(inv_sum))
    bc, br = _item_balance_currency_and_rub_consistent(
        db, user.id, item, today, base_currency
    )
    setattr(item, "balance_currency_cents", bc)
    setattr(item, "balance_rub_cents", br)
    tz_name = effective_timezone(user)
    actualization_today = today_in_timezone(tz_name).date()
    setattr(
        item,
        "actualization_due",
        item_actualization_due(item, tz_name, actualization_today),
    )
    _apply_item_photo_url(item)
    _enrich_items_linked_brokerage_accounts(db, user.id, [item])
    return _finalize_item_out(item, base_currency, br)


@app.get("/currencies", response_model=list[CurrencyOut])
def list_currencies(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Currency).order_by(Currency.iso_char_code.asc())
    return list(db.execute(stmt).scalars())


@app.get("/banks", response_model=list[BankOut])
def list_banks(
    q: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Counterparty).where(
        Counterparty.is_bank.is_(True),
        Counterparty.entity_type == "LEGAL",
        Counterparty.deleted_at.is_(None),
        or_(
            Counterparty.owner_user_id.is_(None),
            Counterparty.owner_user_id == user.id,
        ),
    )
    if q:
        stmt = stmt.where(Counterparty.name.ilike(f"%{q}%"))
    stmt = stmt.order_by(Counterparty.name.asc())
    rows = list(db.execute(stmt).scalars())
    for row in rows:
        _apply_logo_url(row)
    return rows


@app.get("/fx-rates", response_model=list[FxRateOut])
def list_fx_rates(
    date_req: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    try:
        return _get_fx_rates(date_req, db)
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/fx-rates/batch", response_model=dict[str, list[FxRateOut]])
def list_fx_rates_batch(
    payload: FxRatesBatchRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    results: dict[str, list[FxRateOut]] = {}
    for raw in {value.strip() for value in payload.dates if value}:
        parsed = _parse_date_req(raw)
        if not parsed:
            continue
        date_key = parsed.isoformat()
        date_req = parsed.strftime("%d/%m/%Y")
        try:
            results[date_key] = _get_fx_rates(date_req, db)
        except requests.RequestException:
            continue
    return results


def _category_roots(db: Session) -> dict[int, tuple[int, str]]:
    """id категории → (id верхнего уровня, его название)."""
    rows = db.query(Category.id, Category.parent_id, Category.name).all()
    parents = {row.id: row.parent_id for row in rows}
    names = {row.id: row.name for row in rows}
    roots: dict[int, tuple[int, str]] = {}

    def resolve(category_id: int) -> tuple[int, str]:
        cached = roots.get(category_id)
        if cached:
            return cached
        seen: set[int] = set()
        current = category_id
        while parents.get(current) and current not in seen:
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


def _fx_rate_on_or_before(
    series: list[tuple[date_type, float]],
    day: date_type,
) -> float | None:
    best: float | None = None
    for rate_date, rate in series:
        if rate_date <= day:
            best = rate
        else:
            break
    return best


@app.get("/dashboard/cashflow", response_model=DashboardCashflowOut)
def dashboard_cashflow(
    date_from: date_type,
    date_to: date_type,
    include_months: bool = False,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Фактические доходы и расходы за период, уже переведённые в рубли.

    В факт входят только ACTUAL. Реализованные PLANNED не учитываются
    (факт уже в связанной ACTUAL). Открытые планы — отдельно ниже.
    Открытый план — ещё ожидаемое обязательство (FIN-242): он учитывается
    в периоде, содержащем сегодня, и в будущих периодах, один раз; в прошлые
    периоды не подмешивается. Сегодня и границы периода — по выбранному
    часовому поясу пользователя (сутки 00:00–24:00).
    Переводы и родительские сплиты не входят.
    Курс — последний сохранённый на дату операции или раньше.
    """
    if date_from > date_to:
        date_from, date_to = date_to, date_from
    zone_name = effective_timezone(user)
    zone = ZoneInfo(zone_name)
    start = datetime.combine(date_from, time.min) - timedelta(days=1)
    end = datetime.combine(date_to, time.max) + timedelta(days=1)
    today = today_in_timezone(zone_name).date()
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
        .filter(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            Transaction.direction.in_(("INCOME", "EXPENSE")),
            Transaction.transaction_type == "ACTUAL",
            Transaction.transaction_date >= start,
            Transaction.transaction_date <= end,
        )
        .all()
    )

    # Открытые планы: нижней границы по дате нет — просроченные из прошлых
    # периодов тоже нужны. Что именно попадёт в прогноз периода, решает
    # classify_open_plan_for_period; в прошлый период планы не подмешиваются.
    planned_entries: list[tuple[object, date_type, OpenPlanBucket]] = []
    if date_to >= today:
        planned_rows = (
            db.query(
                Transaction.direction,
                Transaction.category_id,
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
                Transaction.transaction_type == "PLANNED",
                Transaction.status.notin_(("REALIZED", "SKIPPED")),
                Transaction.direction.in_(("INCOME", "EXPENSE")),
                Transaction.transaction_date <= end,
            )
            .all()
        )
        for row in planned_rows:
            local_day = plan_local_day(row.transaction_date, row.timezone, zone)
            plan_bucket = classify_open_plan_for_period(
                local_day,
                period_start=date_from,
                period_end=date_to,
                today=today,
            )
            if plan_bucket is not None:
                planned_entries.append((row, local_day, plan_bucket))

    base_currency = _user_base_currency(user)
    currencies = {
        _normalize_currency_code(row.currency_code)
        for row in (*tx_rows, *(entry[0] for entry in planned_entries))
        if _normalize_currency_code(row.currency_code) != base_currency
    }
    if base_currency != "RUB":
        currencies.add(base_currency)
    # Просроченный план может быть очень старым: курс на его день должен
    # попасть в окно выборки, иначе строка молча выпадет из прогноза.
    rate_start = date_from - timedelta(days=60)
    if planned_entries:
        earliest_plan_day = min(entry[1] for entry in planned_entries)
        rate_start = min(rate_start, earliest_plan_day - timedelta(days=60))
    rate_series: dict[str, list[tuple[date_type, float]]] = {}
    if currencies:
        rate_end = max(date_to, today)
        rate_rows = (
            db.query(FxRate.rate_date, FxRate.char_code, FxRate.rate)
            .filter(
                FxRate.char_code.in_(currencies),
                FxRate.rate_date <= rate_end,
                FxRate.rate_date >= rate_start,
                FxRate.rate > 0,
            )
            .order_by(FxRate.rate_date.asc())
            .all()
        )
        for rate_date, code, rate in rate_rows:
            rate_series.setdefault(code, []).append((rate_date, float(rate)))
    rate_cache: dict[tuple[date_type, str], float | None] = {}

    def rate_from_series(series: list[tuple[date_type, float]], day: date_type) -> float | None:
        best: float | None = None
        for rate_date, rate in series:
            if rate_date <= day:
                best = rate
            else:
                break
        if best is not None:
            return best
        return series[0][1] if series else None

    def rate_on(day: date_type, code: str) -> float | None:
        norm = _normalize_currency_code(code)
        if norm == "RUB":
            return 1.0
        key = (day, norm)
        if key not in rate_cache:
            series = rate_series.get(norm) or []
            rate = rate_from_series(series, day)
            if rate is None:
                rate = _get_fx_rate_for_date(day, norm, db)
            rate_cache[key] = rate
        return rate_cache[key]

    def to_base_cents(amount_minor: int, code: str, day: date_type) -> int | None:
        norm = _normalize_currency_code(code)
        if norm == base_currency:
            return int(amount_minor)
        rate_from = rate_on(day, norm)
        rate_base = 1.0 if base_currency == "RUB" else rate_on(day, base_currency)
        if rate_from is None or rate_base is None or rate_from <= 0 or rate_base <= 0:
            return None
        return int(round(amount_minor * rate_from / rate_base))

    roots = _category_roots(db)
    totals: dict[tuple[str, int | None], dict] = {}
    for row in tx_rows:
        instant = transaction_instant(row.transaction_date, row.timezone)
        local_day = instant.astimezone(zone).date()
        if local_day < date_from or local_day > date_to:
            continue
        code = (row.currency_code or "RUB").upper()
        amount = row.amount_primary_minor or 0
        rub = to_base_cents(amount, code, local_day)
        if rub is None or rub == 0:
            continue
        if row.category_id and row.category_id in roots:
            top_id, top_name = roots[row.category_id]
        else:
            top_id, top_name = None, "Без категории"
        key = (row.direction, top_id)
        bucket = totals.get(key)
        if bucket is None:
            bucket = {"name": top_name, "total": 0, "months": {}}
            totals[key] = bucket
        bucket["total"] += rub
        if include_months:
            month_key = local_day.strftime("%Y-%m")
            bucket["months"][month_key] = bucket["months"].get(month_key, 0) + rub

    planned_income = 0
    planned_expense = 0
    overdue_income = 0
    overdue_expense = 0
    planned_by_category: dict[tuple[str, int | None], dict] = {}
    for row, local_day, plan_bucket in planned_entries:
        code = (row.currency_code or "RUB").upper()
        amount = row.amount_primary_minor or 0
        rub = to_base_cents(amount, code, local_day)
        if rub is None or rub == 0:
            continue
        if row.category_id and row.category_id in roots:
            top_id, top_name = roots[row.category_id]
        else:
            top_id, top_name = None, "Без категории"
        is_overdue = plan_bucket == "overdue"
        if row.direction == "INCOME":
            planned_income += rub
            if is_overdue:
                overdue_income += rub
        elif row.direction == "EXPENSE":
            planned_expense += rub
            if is_overdue:
                overdue_expense += rub
        else:
            continue
        key = (row.direction, top_id)
        bucket = planned_by_category.get(key)
        if bucket is None:
            bucket = {"name": top_name, "total": 0, "overdue": 0}
            planned_by_category[key] = bucket
        bucket["total"] += rub
        if is_overdue:
            bucket["overdue"] += rub

    def direction_out(direction: str) -> DashboardCashflowDirectionOut:
        categories = []
        total_rub = 0
        seen_keys: set[tuple[str, int | None]] = set()
        for (row_direction, category_id), bucket in totals.items():
            if row_direction != direction:
                continue
            total_rub += bucket["total"]
            months = [
                DashboardCashflowMonthOut(month=month, rub_cents=value)
                for month, value in sorted(bucket["months"].items())
            ]
            planned_bucket = planned_by_category.get((direction, category_id), {})
            seen_keys.add((direction, category_id))
            categories.append(
                DashboardCashflowCategoryOut(
                    category_id=category_id,
                    name=bucket["name"],
                    rub_cents=bucket["total"],
                    planned_rub_cents=planned_bucket.get("total", 0),
                    overdue_planned_rub_cents=planned_bucket.get("overdue", 0),
                    months=months,
                )
            )
        for (row_direction, category_id), bucket in planned_by_category.items():
            if row_direction != direction or (direction, category_id) in seen_keys:
                continue
            categories.append(
                DashboardCashflowCategoryOut(
                    category_id=category_id,
                    name=bucket["name"],
                    rub_cents=0,
                    planned_rub_cents=bucket["total"],
                    overdue_planned_rub_cents=bucket["overdue"],
                    months=[],
                )
            )
        categories.sort(
            key=lambda item: (item.rub_cents + item.planned_rub_cents),
            reverse=True,
        )
        return DashboardCashflowDirectionOut(
            total_rub_cents=total_rub,
            categories=categories,
        )

    income = direction_out("INCOME")
    expense = direction_out("EXPENSE")

    return DashboardCashflowOut(
        base_currency=base_currency,
        income=income,
        expense=expense,
        planned_income_rub_cents=planned_income,
        planned_expense_rub_cents=planned_expense,
        overdue_planned_income_rub_cents=overdue_income,
        overdue_planned_expense_rub_cents=overdue_expense,
        projected_income_rub_cents=income.total_rub_cents + planned_income,
        projected_expense_rub_cents=expense.total_rub_cents + planned_expense,
    )


COUNTERPARTY_SETTLEMENTS_TYPE = "counterparty_settlements"


@app.post("/items", response_model=ItemOut)
def create_item(
    payload: ItemCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if payload.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
        if payload.counterparty_id is None:
            raise HTTPException(
                status_code=400,
                detail="counterparty_id is required for Взаиморасчёты.",
            )
        accounting_start_date = _ensure_accounting_start_date(user)
        open_date = payload.open_date
        if hasattr(open_date, "date"):
            open_date = open_date.date()
        name = (payload.name or "").strip()
        if name:
            item = create_counterparty_settlements_item(
                db=db,
                user=user,
                counterparty_id=payload.counterparty_id,
                currency_code=payload.currency_code or "RUB",
                open_date=open_date,
                accounting_start_date=accounting_start_date,
                name=name,
            )
        else:
            item = ensure_counterparty_settlements_item(
                db=db,
                user=user,
                counterparty_id=payload.counterparty_id,
                currency_code=payload.currency_code or "RUB",
                open_date=open_date,
                accounting_start_date=accounting_start_date,
            )
        db.commit()
        db.refresh(item)
        _apply_item_photo_url(item)
        return _item_out_for_user(db, user, item)

    accounting_start_date = _ensure_accounting_start_date(user)
    is_moex = is_moex_type(payload.type_code)
    is_crypto = is_crypto_type(payload.type_code)
    instrument_id = None
    instrument_board_id = None
    position_lots = None
    lot_size = None
    face_value_cents = None
    quantity_units = None
    currency_code = payload.currency_code
    opening_deals_for_item = None

    if is_moex:
        if not payload.instrument_id:
            raise HTTPException(status_code=400, detail="instrument_id is required for MOEX items")
        has_deals = getattr(payload, "opening_deals", None) and len(payload.opening_deals) > 0
        if not has_deals and payload.position_lots is None:
            raise HTTPException(status_code=400, detail="position_lots or opening_deals is required for MOEX items")
        instrument, boards, details = resolve_market_instrument(db, payload.instrument_id)
        instrument_id = instrument.secid
        board_candidates = {board.board_id for board in boards if board.board_id}
        selected_board = payload.instrument_board_id or instrument.default_board_id
        if not selected_board:
            raise HTTPException(status_code=400, detail="instrument_board_id is required for MOEX items")
        if board_candidates and selected_board not in board_candidates:
            raise HTTPException(status_code=400, detail="Invalid instrument_board_id")
        instrument_board_id = selected_board
        lot_size = instrument.lot_size or details.get("lot_size") or 1
        face_value_cents = instrument.face_value_cents
        if instrument.currency_code and instrument.currency_code != payload.currency_code:
            raise HTTPException(status_code=400, detail="instrument currency must match item currency")
        currency_code = instrument.currency_code or payload.currency_code
        if has_deals:
            position_lots = sum(d.quantity_lots for d in payload.opening_deals)
            if position_lots <= 0:
                raise HTTPException(status_code=400, detail="opening_deals must have at least one deal with quantity_lots > 0")
            opening_deals_for_item = [{"quantity_lots": d.quantity_lots, "price_cents": d.price_cents} for d in payload.opening_deals]
        else:
            position_lots = payload.position_lots
    elif is_crypto:
        if not payload.instrument_id:
            raise HTTPException(status_code=400, detail="instrument_id is required for crypto items")
        if payload.quantity_units is None or payload.quantity_units < 0:
            raise HTTPException(status_code=400, detail="quantity_units is required for crypto items and must be >= 0")
        try:
            instrument, boards, details = resolve_coingecko_instrument(db, payload.instrument_id)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        instrument_id = instrument.secid
        instrument_board_id = CRYPTO_BOARD_ID
        quantity_units = payload.quantity_units
        if payload.position_lots is not None:
            raise HTTPException(status_code=400, detail="position_lots is only allowed for MOEX items")
    else:
        if payload.instrument_id is not None:
            raise HTTPException(status_code=400, detail="instrument_id is only allowed for MOEX or crypto items")
        if payload.instrument_board_id is not None:
            raise HTTPException(status_code=400, detail="instrument_board_id is only allowed for MOEX items")
        if payload.position_lots is not None:
            raise HTTPException(status_code=400, detail="position_lots is only allowed for MOEX items")
        if payload.quantity_units is not None:
            raise HTTPException(status_code=400, detail="quantity_units is only allowed for crypto items")
        if payload.opening_price_cents is not None:
            raise HTTPException(status_code=400, detail="opening_price_cents is only allowed for MOEX/crypto items")
        if (
            payload.commission_enabled is not None
            or payload.commission_amount_rub is not None
            or payload.commission_payment_item_id is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="commission fields are only allowed for MOEX items",
            )
    counterparty_id = None
    if payload.counterparty_id is not None:
        counterparty = db.get(Counterparty, payload.counterparty_id)
        if not counterparty:
            raise HTTPException(status_code=400, detail="Invalid counterparty_id")
        
        # Для банковских типов проверяем флаг is_bank
        if payload.type_code in _BANK_COUNTERPARTY_TYPE_CODES:
            if not counterparty.is_bank:
                raise HTTPException(
                    status_code=400,
                    detail="Counterparty must be a bank for bank-related item types.",
                )
        
        counterparty_id = counterparty.id
    elif payload.type_code in _MANDATORY_COUNTERPARTY_TYPE_CODES:
        raise HTTPException(
            status_code=400,
            detail="counterparty_id is required for this item type.",
        )

    card_account_id = _resolve_card_account_id(db, user, payload, counterparty_id)
    card_kind, credit_limit, item_kind = _resolve_card_kind_and_limit(payload)

    interest_payout_account_id = None
    if payload.interest_payout_account_id is not None:
        if payload.type_code not in {"deposit", "savings_account"}:
            raise HTTPException(
                status_code=400,
                detail="interest_payout_account_id is only allowed for deposit or savings_account.",
            )
        payout = db.get(Item, payload.interest_payout_account_id)
        if not payout or payout.user_id != user.id or payout.kind != "ASSET":
            raise HTTPException(status_code=400, detail="Invalid interest_payout_account_id")
        interest_payout_account_id = payout.id

    deposit_end_date = None
    if payload.type_code == "deposit" and payload.deposit_term_days:
        deposit_end_date = payload.open_date + timedelta(days=payload.deposit_term_days)

    history_status = _resolve_history_status(payload.open_date, accounting_start_date)
    # При opening_deals position_lots уже вычислен из сделок; иначе берём из payload
    opening_quantity_lots = position_lots if is_moex else None
    has_opening_value = (
        (opening_quantity_lots is not None and opening_quantity_lots > 0)
        if is_moex
        else (quantity_units is not None and quantity_units > 0)
        if is_crypto
        else payload.initial_balance_minor > 0
    )
    opening_price_cents = payload.opening_price_cents if (is_moex or is_crypto) else None
    if (
        payload.type_code == "bonds"
        and has_opening_value
        and getattr(payload, "opening_accint_minor", None) is None
    ):
        raise HTTPException(
            status_code=400,
            detail="opening_accint_minor is required for bonds (НКД при покупке)",
        )
    # У рыночных активов (MOEX, crypto, MARKET не-биржевые) баланс всегда 0 — отображается рыночная стоимость
    primary_value_kind_pre = getattr(payload, "primary_value_kind", None)
    # Начальный остаток в валюте актива (минорные единицы). API принимает в валюте актива.
    initial_balance_minor_for_item = (
        0
        if (is_moex or is_crypto or primary_value_kind_pre == "MARKET")
        else payload.initial_balance_minor
    )
    opening_amount_rub = payload.initial_balance_minor
    opening_accint_minor = getattr(payload, "opening_accint_minor", None) or 0
    if is_moex and opening_deals_for_item:
        # Сумма из сделок: сумма(лоты * цена_за_единицу * lot_size) в копейках
        opening_amount_rub = sum(
            d["quantity_lots"] * d["price_cents"] * (lot_size or 1) for d in opening_deals_for_item
        )
        if payload.type_code == "bonds":
            opening_amount_rub += opening_accint_minor
        # Средняя цена для комментария (копейки за единицу)
        _total_units = opening_quantity_lots * (lot_size or 1)
        opening_price_cents = (opening_amount_rub - opening_accint_minor) // _total_units if _total_units else None
    elif is_moex and opening_price_cents is not None and opening_quantity_lots is not None:
        opening_amount_rub = int(opening_price_cents * opening_quantity_lots * (lot_size or 1))
        if payload.type_code == "bonds":
            opening_amount_rub += opening_accint_minor
    elif is_crypto and opening_price_cents is not None and quantity_units is not None and quantity_units > 0:
        # Сумма расхода в USD (центы): Количество × Цена (USD). Транзакция не переводится в рубли.
        opening_amount_rub = int(quantity_units * opening_price_cents)
    commission_requested = (
        payload.commission_enabled is not None
        or payload.commission_amount_rub is not None
        or payload.commission_payment_item_id is not None
    )
    commission_enabled = bool(payload.commission_enabled)
    commission_amount_rub = payload.commission_amount_rub
    commission_payment_item = None
    if commission_requested:
        if not is_moex and not is_crypto:
            raise HTTPException(
                status_code=400,
                detail="commission fields are only allowed for MOEX or crypto items",
            )
        if commission_enabled:
            if history_status != "NEW":
                raise HTTPException(
                    status_code=400,
                    detail="commission is only allowed for NEW MOEX or crypto items",
                )
            if is_moex and (opening_quantity_lots is None or opening_quantity_lots <= 0):
                raise HTTPException(
                    status_code=400,
                    detail="commission requires position_lots > 0",
                )
            if is_crypto and (quantity_units is None or quantity_units <= 0):
                raise HTTPException(
                    status_code=400,
                    detail="commission requires quantity_units > 0",
                )
            if commission_amount_rub is None or commission_amount_rub <= 0:
                raise HTTPException(
                    status_code=400,
                    detail="commission_amount_rub is required",
                )
            commission_payment_item = _resolve_commission_payment_item(
                db,
                user,
                payload.commission_payment_item_id,
            )
        else:
            if commission_amount_rub is not None or payload.commission_payment_item_id is not None:
                raise HTTPException(
                    status_code=400,
                    detail="commission fields require commission_enabled",
                )
    opening_counterparty = None
    if history_status == "NEW" and has_opening_value:
        opening_counterparty = _resolve_opening_counterparty(
            db,
            user,
            payload.opening_counterparty_item_id,
            currency_code,
        )

    # Для кредитной карты — не ниже -credit_limit; для основной стоимости «Балансовая» — допускается любое отрицательное; иначе — не отрицательное.
    primary_for_balance = primary_value_kind_pre or "BALANCE"
    allow_negative_balance = primary_for_balance == "BALANCE"
    min_balance = (
        -credit_limit
        if card_kind == "CREDIT" and credit_limit is not None
        else (-(2**31) if allow_negative_balance else 0)
    )
    if initial_balance_minor_for_item < min_balance:
        detail = "Initial balance must be non-negative."
        if min_balance < 0 and card_kind == "CREDIT":
            detail = "Initial balance cannot be below credit limit."
        raise HTTPException(status_code=400, detail=detail)

    # Текущее сальдо в валюте актива: без opening-tx равно начальному; с opening-tx транзакция обновит.
    will_create_opening_tx = (
        history_status == "NEW"
        and has_opening_value
        and payload.open_date > accounting_start_date
    )
    initial_current_balance_minor = (
        0
        if (will_create_opening_tx or is_moex or primary_value_kind_pre == "MARKET")
        else initial_balance_minor_for_item
    )
    # Рублёвый кэш: для RUB = сальдо; для не-RUB = конвертация на дату открытия
    if (currency_code or "RUB").upper() == "RUB":
        initial_current_value_rub = initial_current_balance_minor
    else:
        initial_current_value_rub = (
            _convert_amount_between_currencies(
                initial_current_balance_minor,
                (currency_code or "RUB").upper(),
                "RUB",
                payload.open_date,
                db,
            )
            if initial_current_balance_minor
            else 0
        )

    synonyms_list = getattr(payload, "synonyms", None) or []
    primary_value_kind = (
        getattr(payload, "primary_value_kind", None)
        or _default_primary_value_kind(payload.type_code, item_kind)
    )
    item = Item(
        user_id=user.id,
        kind=item_kind,
        type_code=payload.type_code,
        name=payload.name,
        synonyms=synonyms_list,
        currency_code=currency_code,
        counterparty_id=counterparty_id,
        open_date=payload.open_date,
        source=getattr(payload, "source", None) or "MANUAL",
        account_last7=payload.account_last7,
        contract_number=payload.contract_number,
        card_last4=payload.card_last4,
        card_account_id=card_account_id,
        card_kind=card_kind,
        credit_limit=credit_limit,
        deposit_term_days=payload.deposit_term_days,
        deposit_end_date=deposit_end_date,
        interest_rate=payload.interest_rate,
        interest_payout_order=payload.interest_payout_order,
        interest_capitalization=payload.interest_capitalization,
        interest_payout_account_id=interest_payout_account_id,
        instrument_id=instrument_id,
        instrument_board_id=instrument_board_id,
        position_lots=0
        if is_moex and history_status == "NEW" and has_opening_value
        else position_lots,
        lot_size=lot_size,
        face_value_cents=face_value_cents,
        quantity_units=0
        if is_crypto and history_status == "NEW" and has_opening_value
        else quantity_units,
        initial_balance_minor=initial_balance_minor_for_item,
        current_balance_minor=initial_current_balance_minor,
        current_value_rub=initial_current_value_rub,
        start_date=accounting_start_date,
        history_status=history_status,
        opening_counterparty_item_id=opening_counterparty.id
        if opening_counterparty
        else None,
        primary_value_kind=primary_value_kind,
        initial_acquisition_rub=(
            getattr(payload, "acquisition_value_rub", None)
            if (
                history_status == "HISTORICAL"
                and (primary_value_kind == "MARKET" or is_moex or is_crypto)
            )
            else None
        ),
        opening_deals=opening_deals_for_item,
        actualization_frequency=(
            payload.actualization_frequency
            if payload.actualization_frequency in ("DAILY", "WEEKLY", "MONTHLY", "SEMIANNUAL", "YEARLY", "NEVER")
            else "MONTHLY"
        ),
        last_actualized_at=datetime.now(timezone.utc),
    )
    db.add(item)
    db.flush()

    bond_opening_comment = None
    if (
        history_status == "NEW"
        and has_opening_value
        and payload.type_code == "bonds"
        and opening_quantity_lots is not None
        and (lot_size or 0) > 0
        and opening_price_cents is not None
    ):
        qty = opening_quantity_lots * (lot_size or 1)
        _price_str = f"{opening_price_cents / 100:.2f}".replace(".", ",")
        _accint_str = f"{(opening_accint_minor or 0) / 100:.2f}".replace(".", ",")
        bond_opening_comment = (
            f'Покупка {qty} облигаций "{item.name}" по цене {_price_str}, НКД - {_accint_str}'
        )
    if history_status == "NEW" and has_opening_value:
        create_opening_transactions(
            db=db,
            user=user,
            item=item,
            counterparty=opening_counterparty,
            amount_rub=opening_amount_rub,
            quantity_lots=opening_quantity_lots,
            quantity_units=quantity_units,
            deposit_end_date=deposit_end_date,
            opening_comment_override=bond_opening_comment,
        )
        # position_lots/quantity_units обновляются в create_opening_transactions через _apply_position_delta/_apply_quantity_units_delta

    if commission_requested and commission_enabled and commission_payment_item:
        instrument_label = item.instrument_id or item.name
        if item.instrument_id and item.name and item.name != item.instrument_id:
            instrument_label = f"{item.instrument_id} - {item.name}"
        create_commission_transaction(
            db=db,
            user=user,
            item=item,
            payment_item_id=commission_payment_item.id,
            amount_rub=commission_amount_rub or 0,
            tx_date=item.open_date,
            instrument_label=instrument_label,
        )

    # Для рыночных активов (MOEX/crypto) подставляем latest_market_value_rub по текущей цене
    if (is_moex or is_crypto) and item.instrument_id:
        try:
            price = _get_latest_market_price(db, item.instrument_id, item.instrument_board_id)
            value = _compute_market_value_rub(item, price, db)
            if value is None and is_crypto and item.instrument_id:
                try:
                    prices = get_simple_price([item.instrument_id], vs_currencies="usd")
                    data = prices.get(item.instrument_id) if isinstance(prices.get(item.instrument_id), dict) else None
                    usd_val = data.get("usd") if data else None
                    if usd_val is not None and isinstance(usd_val, (int, float)):
                        value = int(round(float(item.quantity_units or 0) * float(usd_val) * 100))
                except Exception:
                    pass
            if value is not None:
                setattr(item, "latest_market_value_rub", value)
        except Exception:
            pass

    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)

@app.patch("/items/{item_id}/actualization", response_model=ItemOut)
def update_item_actualization(
    item_id: int,
    payload: ItemActualizationUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.archived_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit archived item")
    if item.closed_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit closed item")
    item.actualization_frequency = payload.actualization_frequency
    db.add(item)
    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


@app.patch("/items/{item_id}", response_model=ItemOut)
def update_item(
    item_id: int,
    payload: ItemCreate,
    purge_card_transactions: bool = False,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
        raise HTTPException(
            status_code=400,
            detail="Редактирование актива «Взаиморасчёты» недоступно.",
        )
    if item.archived_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit archived item")
    if item.closed_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit closed item")

    accounting_start_date = _ensure_accounting_start_date(user)
    is_moex = is_moex_type(payload.type_code)
    is_crypto = is_crypto_type(payload.type_code)
    instrument_id = None
    instrument_board_id = None
    position_lots = None
    lot_size = None
    face_value_cents = None
    quantity_units = None
    currency_code = payload.currency_code
    opening_deals_for_item_patch = None

    if is_moex:
        if not payload.instrument_id:
            raise HTTPException(status_code=400, detail="instrument_id is required for MOEX items")
        has_deals = getattr(payload, "opening_deals", None) and len(payload.opening_deals) > 0
        if not has_deals and payload.position_lots is None:
            raise HTTPException(status_code=400, detail="position_lots or opening_deals is required for MOEX items")
        instrument, boards, details = resolve_market_instrument(db, payload.instrument_id)
        instrument_id = instrument.secid
        board_candidates = {board.board_id for board in boards if board.board_id}
        selected_board = payload.instrument_board_id or instrument.default_board_id
        if not selected_board:
            raise HTTPException(status_code=400, detail="instrument_board_id is required for MOEX items")
        if board_candidates and selected_board not in board_candidates:
            raise HTTPException(status_code=400, detail="Invalid instrument_board_id")
        instrument_board_id = selected_board
        lot_size = instrument.lot_size or details.get("lot_size") or 1
        face_value_cents = instrument.face_value_cents
        if instrument.currency_code and instrument.currency_code != payload.currency_code:
            raise HTTPException(status_code=400, detail="instrument currency must match item currency")
        currency_code = instrument.currency_code or payload.currency_code
        if has_deals:
            position_lots = sum(d.quantity_lots for d in payload.opening_deals)
            if position_lots <= 0:
                raise HTTPException(status_code=400, detail="opening_deals must have at least one deal with quantity_lots > 0")
            opening_deals_for_item_patch = [{"quantity_lots": d.quantity_lots, "price_cents": d.price_cents} for d in payload.opening_deals]
        else:
            position_lots = payload.position_lots
    elif is_crypto:
        if not payload.instrument_id:
            raise HTTPException(status_code=400, detail="instrument_id is required for crypto items")
        if payload.quantity_units is None or payload.quantity_units < 0:
            raise HTTPException(status_code=400, detail="quantity_units is required for crypto items and must be >= 0")
        try:
            instrument, boards, details = resolve_coingecko_instrument(db, payload.instrument_id)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        instrument_id = instrument.secid
        instrument_board_id = CRYPTO_BOARD_ID
        quantity_units = payload.quantity_units
        if payload.position_lots is not None:
            raise HTTPException(status_code=400, detail="position_lots is only allowed for MOEX items")
    else:
        if payload.instrument_id is not None:
            raise HTTPException(status_code=400, detail="instrument_id is only allowed for MOEX or crypto items")
        if payload.instrument_board_id is not None:
            raise HTTPException(status_code=400, detail="instrument_board_id is only allowed for MOEX items")
        if payload.position_lots is not None:
            raise HTTPException(status_code=400, detail="position_lots is only allowed for MOEX items")
        if payload.quantity_units is not None:
            raise HTTPException(status_code=400, detail="quantity_units is only allowed for crypto items")

    counterparty_id = None
    if payload.counterparty_id is not None:
        counterparty = db.get(Counterparty, payload.counterparty_id)
        if not counterparty:
            raise HTTPException(status_code=400, detail="Invalid counterparty_id")
        
        # Для банковских типов проверяем флаг is_bank
        if payload.type_code in _BANK_COUNTERPARTY_TYPE_CODES:
            if not counterparty.is_bank:
                raise HTTPException(
                    status_code=400,
                    detail="Counterparty must be a bank for bank-related item types.",
                )
        
        counterparty_id = counterparty.id
    elif payload.type_code in _MANDATORY_COUNTERPARTY_TYPE_CODES:
        raise HTTPException(
            status_code=400,
            detail="counterparty_id is required for this item type.",
        )

    card_account_id = _resolve_card_account_id(db, user, payload, counterparty_id)
    if (
        item.type_code == "bank_card"
        and payload.card_account_id is not None
        and card_account_id != item.card_account_id
    ):
        tx_exists = (
            db.query(Transaction.id)
            .filter(
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
                or_(
                    Transaction.primary_item_id == item.id,
                    Transaction.counterparty_item_id == item.id,
                    Transaction.primary_card_item_id == item.id,
                    Transaction.counterparty_card_item_id == item.id,
                ),
            )
            .first()
        )
        if tx_exists and not purge_card_transactions:
            raise HTTPException(
                status_code=409,
                detail="Card has transactions. Confirm purge to change account link.",
            )
        if tx_exists:
            purge_card_transactions_fn(db, user, item.id)

    changing_instrument = instrument_id != item.instrument_id
    changing_position = position_lots is not None and position_lots != item.position_lots
    changing_quantity_units = quantity_units is not None and quantity_units != (item.quantity_units if item.quantity_units is not None else None)
    if changing_instrument or changing_position or (is_crypto and changing_quantity_units):
        tx_exists = (
            db.query(Transaction.id)
            .filter(
                Transaction.user_id == user.id,
                Transaction.deleted_at.is_(None),
                or_(
                    Transaction.primary_item_id == item.id,
                    Transaction.counterparty_item_id == item.id,
                    Transaction.primary_card_item_id == item.id,
                    Transaction.counterparty_card_item_id == item.id,
                ),
            )
            .first()
        )
        if tx_exists:
            raise HTTPException(
                status_code=409,
                detail="MOEX/crypto instrument or quantity can only be changed via transactions.",
            )

    card_kind, credit_limit, item_kind = _resolve_card_kind_and_limit(
        payload, existing_item=item
    )

    interest_payout_account_id = None
    if payload.interest_payout_account_id is not None:
        if payload.type_code not in {"deposit", "savings_account"}:
            raise HTTPException(
                status_code=400,
                detail="interest_payout_account_id is only allowed for deposit or savings_account.",
            )
        payout = db.get(Item, payload.interest_payout_account_id)
        if not payout or payout.user_id != user.id or payout.kind != "ASSET":
            raise HTTPException(status_code=400, detail="Invalid interest_payout_account_id")
        interest_payout_account_id = payout.id

    deposit_end_date = None
    if payload.type_code == "deposit" and payload.deposit_term_days:
        deposit_end_date = payload.open_date + timedelta(days=payload.deposit_term_days)

    new_history_status = _resolve_history_status(payload.open_date, accounting_start_date)
    # При opening_deals position_lots уже вычислен из сделок; иначе берём из payload
    opening_quantity_lots = position_lots if is_moex else None
    has_opening_value = (
        (opening_quantity_lots is not None and opening_quantity_lots > 0)
        if is_moex
        else (quantity_units is not None and quantity_units > 0)
        if is_crypto
        else payload.initial_balance_minor > 0
    )
    if (
        payload.type_code == "bonds"
        and has_opening_value
        and getattr(payload, "opening_accint_minor", None) is None
    ):
        raise HTTPException(
            status_code=400,
            detail="opening_accint_minor is required for bonds (НКД при покупке)",
        )
    opening_price_cents = payload.opening_price_cents if (is_moex or is_crypto) else None
    opening_accint_minor_patch = getattr(payload, "opening_accint_minor", None) or 0
    opening_amount_rub = payload.initial_balance_minor
    if is_moex and opening_deals_for_item_patch:
        opening_amount_rub = sum(
            d["quantity_lots"] * d["price_cents"] * (lot_size or 1) for d in opening_deals_for_item_patch
        )
        if payload.type_code == "bonds":
            opening_amount_rub += opening_accint_minor_patch
        _total_units_patch = opening_quantity_lots * (lot_size or 1)
        opening_price_cents = (opening_amount_rub - opening_accint_minor_patch) // _total_units_patch if _total_units_patch else None
    elif is_moex and opening_price_cents is not None and opening_quantity_lots is not None:
        opening_amount_rub = int(opening_price_cents * opening_quantity_lots * (lot_size or 1))
        if payload.type_code == "bonds":
            opening_amount_rub += opening_accint_minor_patch
    elif is_crypto and opening_price_cents is not None and quantity_units is not None and quantity_units > 0:
        opening_amount_rub = int(quantity_units * opening_price_cents)
    commission_requested = (
        payload.commission_enabled is not None
        or payload.commission_amount_rub is not None
        or payload.commission_payment_item_id is not None
    )
    commission_enabled = bool(payload.commission_enabled)
    commission_amount_rub = payload.commission_amount_rub
    commission_payment_item = None
    if commission_requested:
        if not is_moex and not is_crypto:
            raise HTTPException(
                status_code=400,
                detail="commission fields are only allowed for MOEX or crypto items",
            )
        if commission_enabled:
            if new_history_status != "NEW":
                raise HTTPException(
                    status_code=400,
                    detail="commission is only allowed for NEW MOEX or crypto items",
                )
            if is_moex and (opening_quantity_lots is None or opening_quantity_lots <= 0):
                raise HTTPException(
                    status_code=400,
                    detail="commission requires position_lots > 0",
                )
            if is_crypto and (quantity_units is None or quantity_units <= 0):
                raise HTTPException(
                    status_code=400,
                    detail="commission requires quantity_units > 0",
                )
            if commission_amount_rub is None or commission_amount_rub <= 0:
                raise HTTPException(
                    status_code=400,
                    detail="commission_amount_rub is required",
                )
            commission_payment_item = _resolve_commission_payment_item(
                db,
                user,
                payload.commission_payment_item_id,
            )
        else:
            if commission_amount_rub is not None or payload.commission_payment_item_id is not None:
                raise HTTPException(
                    status_code=400,
                    detail="commission fields require commission_enabled",
                )
    opening_counterparty = None
    if new_history_status == "NEW" and has_opening_value:
        opening_counterparty = _resolve_opening_counterparty(
            db,
            user,
            payload.opening_counterparty_item_id,
            currency_code,
        )

    open_date_changed = payload.open_date != item.open_date
    amount_changed = (
        (opening_quantity_lots != item.position_lots)
        if is_moex
        else (quantity_units != (item.quantity_units if item.quantity_units is not None else None))
        if is_crypto
        else payload.initial_balance_minor != item.initial_balance_minor
    )
    opening_counterparty_changed = (
        payload.opening_counterparty_item_id != item.opening_counterparty_item_id
    )
    history_changed = new_history_status != item.history_status
    should_rebuild_opening = (
        (item.history_status == "NEW" or new_history_status == "NEW")
        and (open_date_changed or amount_changed or opening_counterparty_changed or history_changed)
    )
    if is_moex and new_history_status == "NEW" and payload.opening_price_cents is not None:
        should_rebuild_opening = True
    if should_rebuild_opening:
        delete_opening_transactions(db, user, item.id)
    if commission_requested:
        delete_commission_transactions(db, user, item.id)

    # Базовое значение — начальный остаток в валюте актива; дельта — изменение текущего сальдо (тоже в валюте).
    patch_primary_value_kind = getattr(payload, "primary_value_kind", None)
    old_will_have_opening_tx = (
        item.history_status == "NEW"
        and item.open_date > accounting_start_date
    )
    old_base = 0 if old_will_have_opening_tx else item.initial_balance_minor
    delta = item.current_balance_minor - old_base
    new_will_have_opening_tx = (
        new_history_status == "NEW"
        and payload.open_date > accounting_start_date
    )
    # Выбор основной стоимости (например, MARKET вместо BALANCE) не меняет саму балансовую
    # оценку: начальный остаток и текущее сальдо должны сохраняться, чтобы при возврате
    # к BALANCE стоимость не обнулялась.
    new_base = 0 if new_will_have_opening_tx else payload.initial_balance_minor
    next_current_balance_minor = new_base + delta
    if is_moex:
        next_current_balance_minor = item.current_balance_minor
    # Для кредитной карты — не ниже -credit_limit; для основной стоимости «Балансовая» — допускается отрицательное; иначе — не отрицательное.
    patch_primary = patch_primary_value_kind if patch_primary_value_kind is not None else getattr(item, "primary_value_kind", None)
    balance_unchanged = (
        payload.initial_balance_minor == item.initial_balance_minor
        and next_current_balance_minor == item.current_balance_minor
    )
    allow_negative = (patch_primary or "BALANCE") == "BALANCE" or balance_unchanged
    min_balance = (
        -credit_limit
        if card_kind == "CREDIT" and credit_limit is not None
        else (-(2**31) if allow_negative else 0)
    )
    if not is_moex and next_current_balance_minor < min_balance:
        detail = "New initial value would make current balance negative."
        if min_balance < 0 and card_kind == "CREDIT":
            detail = "New initial value would exceed the credit limit."
        raise HTTPException(status_code=400, detail=detail)

    item.kind = item_kind
    item.type_code = payload.type_code
    item.name = payload.name
    item.currency_code = currency_code
    item.counterparty_id = counterparty_id
    item.open_date = payload.open_date
    item.account_last7 = payload.account_last7
    item.contract_number = payload.contract_number
    item.card_last4 = payload.card_last4
    item.card_account_id = card_account_id
    item.card_kind = card_kind
    item.credit_limit = credit_limit
    item.deposit_term_days = payload.deposit_term_days
    item.deposit_end_date = deposit_end_date
    item.interest_rate = payload.interest_rate
    item.interest_payout_order = payload.interest_payout_order
    item.interest_capitalization = payload.interest_capitalization
    item.interest_payout_account_id = interest_payout_account_id
    item.instrument_id = instrument_id
    item.instrument_board_id = instrument_board_id
    # Всегда обновляем position_lots/quantity_units/lot_size до вызова rebuild_item_chains,
    # чтобы план купонов/дивидендов видел актуальные значения.
    if position_lots is not None:
        item.position_lots = position_lots
    if quantity_units is not None:
        item.quantity_units = quantity_units
    item.lot_size = lot_size
    item.face_value_cents = face_value_cents
    if opening_deals_for_item_patch is not None:
        item.opening_deals = opening_deals_for_item_patch
    item.initial_balance_minor = (
        0
        if (is_moex or is_crypto)
        else payload.initial_balance_minor
    )
    item.current_balance_minor = next_current_balance_minor
    if (currency_code or "RUB").upper() == "RUB":
        item.current_value_rub = next_current_balance_minor
    else:
        item.current_value_rub = _convert_amount_between_currencies(
            next_current_balance_minor,
            (currency_code or "RUB").upper(),
            "RUB",
            date_type.today(),
            db,
        )
    item.start_date = accounting_start_date
    item.history_status = new_history_status
    item.opening_counterparty_item_id = (
        opening_counterparty.id if opening_counterparty else None
    )
    item.synonyms = getattr(payload, "synonyms", None) or []
    if getattr(payload, "source", None):
        item.source = payload.source
    if getattr(payload, "primary_value_kind", None) is not None:
        item.primary_value_kind = payload.primary_value_kind
    if getattr(payload, "actualization_frequency", None) in ("DAILY", "WEEKLY", "MONTHLY", "SEMIANNUAL", "YEARLY", "NEVER"):
        item.actualization_frequency = payload.actualization_frequency
    acq_val = getattr(payload, "acquisition_value_rub", None)
    if (
        new_history_status == "HISTORICAL"
        and (patch_primary_value_kind == "MARKET" or is_moex or is_crypto)
        and acq_val is not None
    ):
        item.initial_acquisition_rub = acq_val

    if should_rebuild_opening and new_history_status == "NEW" and has_opening_value:
        bond_opening_comment_patch = None
        if (
            payload.type_code == "bonds"
            and opening_quantity_lots is not None
            and (lot_size or 0) > 0
            and opening_price_cents is not None
        ):
            qty = opening_quantity_lots * (lot_size or 1)
            _p_str = f"{opening_price_cents / 100:.2f}".replace(".", ",")
            _a_str = f"{(opening_accint_minor_patch or 0) / 100:.2f}".replace(".", ",")
            bond_opening_comment_patch = (
                f'Покупка {qty} облигаций "{item.name}" по цене {_p_str}, НКД - {_a_str}'
            )
        # Обнуляем лоты/единицы, чтобы create_opening_transactions применил дельту один раз
        if is_moex:
            item.position_lots = 0
        if is_crypto:
            item.quantity_units = 0
        create_opening_transactions(
            db=db,
            user=user,
            item=item,
            counterparty=opening_counterparty,
            amount_rub=opening_amount_rub,
            quantity_lots=opening_quantity_lots,
            quantity_units=quantity_units,
            deposit_end_date=deposit_end_date,
            opening_comment_override=bond_opening_comment_patch,
        )

    if commission_requested and commission_enabled and commission_payment_item:
        instrument_label = item.instrument_id or item.name
        if item.instrument_id and item.name and item.name != item.instrument_id:
            instrument_label = f"{item.instrument_id} - {item.name}"
        create_commission_transaction(
            db=db,
            user=user,
            item=item,
            payment_item_id=commission_payment_item.id,
            amount_rub=commission_amount_rub or 0,
            tx_date=item.open_date,
            instrument_label=instrument_label,
        )

    # Для рыночных активов (MOEX/crypto) подставляем latest_market_value_rub
    if (is_moex or is_crypto) and item.instrument_id:
        try:
            price = _get_latest_market_price(db, item.instrument_id, item.instrument_board_id)
            value = _compute_market_value_rub(item, price, db)
            if value is None and is_crypto and item.instrument_id:
                try:
                    prices = get_simple_price([item.instrument_id], vs_currencies="usd")
                    data = prices.get(item.instrument_id) if isinstance(prices.get(item.instrument_id), dict) else None
                    usd_val = data.get("usd") if data else None
                    if usd_val is not None and isinstance(usd_val, (int, float)):
                        value = int(round(float(item.quantity_units or 0) * float(usd_val) * 100))
                except Exception:
                    pass
            if value is not None:
                setattr(item, "latest_market_value_rub", value)
        except Exception:
            pass
    elif (
        not is_moex
        and not is_crypto
        and getattr(item, "primary_value_kind", None) == "MARKET"
    ):
        latest = _get_latest_item_market_value_rub(db, item.id, user.id, item)
        if latest is not None:
            setattr(item, "latest_market_value_rub", latest)

    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


@app.post("/items/{item_id}/synonyms", response_model=ItemOut)
def add_item_synonyms(
    item_id: int,
    payload: ItemSynonymsAdd,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.archived_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit archived item")
    current = getattr(item, "synonyms", None) or []
    if not isinstance(current, list):
        current = []
    key_seen = {str(s).strip().lower() for s in current if isinstance(s, str) and str(s).strip()}
    to_add = []
    for s in payload.add:
        t = s.strip()
        key = t.lower()
        if key and key not in key_seen:
            to_add.append(t)
            key_seen.add(key)
    if to_add:
        new_list = current + to_add
        if len(new_list) > 50:
            raise HTTPException(
                status_code=400,
                detail="Не более 50 синонимов у актива/обязательства.",
            )
        item.synonyms = new_list
        db.commit()
        db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


@app.patch("/items/{item_id}/archive", response_model=ItemOut)
def archive_item(
    item_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
        raise HTTPException(
            status_code=400,
            detail="Архивация актива «Взаиморасчёты» недоступна.",
        )

    if item.archived_at is None:
        item.archived_at = func.now()

    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


@app.patch("/items/{item_id}/archived_at", response_model=ItemOut)
def update_item_archived_at(
    item_id: int,
    payload: ItemArchivedAtUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Установить или обновить дату архивации актива/обязательства (в т.ч. при восстановлении из бэкапа)."""
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
        raise HTTPException(
            status_code=400,
            detail="Архивация актива «Взаиморасчёты» недоступна.",
        )
    archived_dt = datetime.combine(payload.archived_date, time.min, tzinfo=timezone.utc)
    item.archived_at = archived_dt
    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


@app.patch("/items/{item_id}/close", response_model=ItemOut)
def close_item(
    item_id: int,
    close_cards: bool = False,
    payload: ItemCloseRequest | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.type_code == COUNTERPARTY_SETTLEMENTS_TYPE:
        raise HTTPException(
            status_code=400,
            detail="Закрытие актива «Взаиморасчёты» недоступно; статус меняется автоматически при нулевом балансе.",
        )
    if item.archived_at is not None:
        raise HTTPException(status_code=400, detail="Cannot close deleted item")
    if not payload or payload.closing_date is None:
        raise HTTPException(
            status_code=400,
            detail="При закрытии необходимо указать дату закрытия (closing_date).",
        )

    # Merge close_cards from query param and body
    if payload:
        close_cards = payload.close_cards or close_cards

    closing_date = payload.closing_date

    # Check balance
    is_moex = is_moex_item(item)
    has_balance = False
    balance_amount = 0
    balance_lots = None
    
    if is_moex:
        balance_lots = item.position_lots or 0
        has_balance = balance_lots != 0
        if has_balance and item.instrument_board_id:
            price = _get_latest_market_price(db, item.instrument_id, item.instrument_board_id)
            if price:
                value = _compute_market_value_rub(item, price, db)
                if value is not None:
                    balance_amount = value
    else:
        balance_amount = item.current_balance_minor
        has_balance = item.type_code != "bank_card" and balance_amount != 0
    
    # If balance is non-zero, require closing options
    if has_balance and not (payload.transfer_to_item_id or payload.write_off):
        raise HTTPException(
            status_code=400,
            detail="Item balance is non-zero. Closing options are required.",
        )

    # Handle closing with non-zero balance
    if has_balance and payload:
        
        if payload.transfer_to_item_id:
            # Create transfer transaction
            target_item = db.get(Item, payload.transfer_to_item_id)
            if not target_item or target_item.user_id != user.id:
                raise HTTPException(status_code=400, detail="Invalid transfer_to_item_id")
            if target_item.id == item.id:
                raise HTTPException(status_code=400, detail="Cannot transfer to the same item")
            if target_item.archived_at is not None or target_item.closed_at is not None:
                raise HTTPException(status_code=400, detail="Target item is archived or closed")
            
            comment = f"Перевод с {item.name} при закрытии"
            
            if is_moex:
                # For MOEX items, transfer position_lots
                if item.kind == "ASSET":
                    primary_id = item.id
                    counter_id = target_item.id
                    primary_lots = balance_lots
                    counter_lots = balance_lots
                else:
                    primary_id = target_item.id
                    counter_id = item.id
                    primary_lots = balance_lots
                    counter_lots = balance_lots
                
                _create_transfer(
                    db=db,
                    user=user,
                    primary_item_id=primary_id,
                    counterparty_item_id=counter_id,
                    amount_primary_minor=balance_amount,
                    tx_date=closing_date,
                    related_item_id=item.id,
                    source=AUTO_CLOSING_SOURCE,
                    comment=comment,
                    transaction_type="ACTUAL",
                    primary_quantity_lots=primary_lots,
                    counterparty_quantity_lots=counter_lots,
                    counterparty_id=item.counterparty_id,
                )
            else:
                # For non-MOEX items, transfer balance_amount
                if item.kind == "ASSET":
                    primary_id = item.id
                    counter_id = target_item.id
                else:
                    primary_id = target_item.id
                    counter_id = item.id
                
                _create_transfer(
                    db=db,
                    user=user,
                    primary_item_id=primary_id,
                    counterparty_item_id=counter_id,
                    amount_primary_minor=balance_amount,
                    tx_date=closing_date,
                    related_item_id=item.id,
                    source=AUTO_CLOSING_SOURCE,
                    comment=comment,
                    transaction_type="ACTUAL",
                    counterparty_id=item.counterparty_id,
                )
        elif payload.write_off:
            # Create income/expense transaction
            if item.kind == "ASSET":
                direction = "EXPENSE"
                category_name = "Прочие расходы"
            else:
                direction = "INCOME"
                category_name = "Прочие доходы"
            
            comment = f"Списание остатка с {item.name} при закрытии"
            
            _create_income_expense(
                db=db,
                user=user,
                item_id=item.id,
                amount_rub=balance_amount,
                tx_date=closing_date,
                direction=direction,
                category_name=category_name,
                related_item_id=item.id,
                comment=comment,
                primary_quantity_lots=balance_lots if is_moex else None,
                source=AUTO_CLOSING_SOURCE,
                counterparty_id=item.counterparty_id,
            )
        else:
            raise HTTPException(
                status_code=400,
                detail="Either transfer_to_item_id or write_off must be specified.",
            )

    if item.type_code == "bank_account":
        linked_cards = (
            db.query(Item)
            .filter(
                Item.user_id == user.id,
                Item.card_account_id == item.id,
                Item.closed_at.is_(None),
                Item.archived_at.is_(None),
            )
            .all()
        )
        if linked_cards and not close_cards:
            raise HTTPException(
                status_code=409,
                detail="Account has active cards. Close cards first.",
            )
        if linked_cards and close_cards:
            closed_dt = datetime.combine(closing_date, time.min, tzinfo=timezone.utc)
            for card in linked_cards:
                card.closed_at = closed_dt

    # Храним дату закрытия как полночь UTC, чтобы календарная дата не сдвигалась при отображении в любом часовом поясе
    closed_dt = datetime.combine(closing_date, time.min, tzinfo=timezone.utc)
    if item.closed_at is None:
        item.closed_at = closed_dt

    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


@app.patch("/items/{item_id}/closed_at", response_model=ItemOut)
def update_item_closed_at(
    item_id: int,
    payload: ItemClosedAtUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Обновить дату закрытия у уже закрытого актива/обязательства. При закрытом активе — только дата. При открытом — установить дату закрытия (для восстановления из бэкапа)."""
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    closed_dt = datetime.combine(payload.closing_date, time.min, tzinfo=timezone.utc)
    if item.closed_at is None:
        # Восстановление из бэкапа: просто выставляем дату закрытия без проверки баланса
        item.closed_at = closed_dt
    else:
        item.closed_at = closed_dt
    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


def _compute_acquisition_cost_basis(
    db: Session,
    user_id: int,
    item_id: int,
    item: Item,
    up_to_date: date_type | None = None,
) -> int:
    """Стоимость приобретения.
    Для НОВОГО актива — сумма всех транзакций ASSET_PURCHASE (в т.ч. комиссии).
    Для ИСТОРИЧЕСКОГО: прочие активы — сумма покупок + initial_acquisition_rub;
    MOEX/crypto — средневзвешенная база по quantity + initial_acquisition_rub.
    Если up_to_date задана, в цепочку входят только сделки с календарной датой <= up_to_date (как в истории лотов);
    начальное количество под initial_acquisition_rub считается по всем сделкам, иначе база на дату
    не совпадала бы с «количество на дату × средняя цена приобретения».
    """
    history_status = getattr(item, "history_status", None) or "NEW"
    if history_status == "NEW":
        # Новый актив: стоимость приобретения = сумма всех транзакций «Приобретение актива».
        tx_q = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "ACTUAL",
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
                acquisition_filter(item),
            )
        )
        if up_to_date is not None:
            tx_q = tx_q.filter(Transaction.transaction_date <= up_to_date)
        txs = tx_q.all()
        total = 0
        if txs:
            primary_ids = {t.primary_item_id for t in txs}
            primary_by_id: dict[int, str | None] = {}
            if primary_ids:
                rows = db.query(Item.id, Item.currency_code).filter(Item.id.in_(primary_ids)).all()
                primary_by_id = {row.id: row.currency_code for row in rows}
            item_currency = (item.currency_code or "RUB").upper()
            for tx in txs:
                rate_date = (
                    tx.transaction_date.date()
                    if hasattr(tx.transaction_date, "date")
                    else tx.transaction_date
                )
                from_currency = primary_by_id.get(tx.primary_item_id, item_currency)
                total += _convert_amount_between_currencies(
                    tx.amount_primary_minor or 0,
                    from_currency,
                    item_currency,
                    rate_date,
                    db,
                )
        return total

    if not (is_moex_item(item) or is_crypto_item(item)):
        # Для прочих активов — сумма покупок, приведённая к валюте актива через FX + начальная стоимость приобретения (исторические MARKET).
        tx_q = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "ACTUAL",
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
                acquisition_filter(item),
            )
        )
        if up_to_date is not None:
            tx_q = tx_q.filter(Transaction.transaction_date <= up_to_date)
        txs = tx_q.all()

        total = 0
        if txs:
            primary_ids = {t.primary_item_id for t in txs}
            primary_by_id: dict[int, str | None] = {}
            if primary_ids:
                rows = db.query(Item.id, Item.currency_code).filter(Item.id.in_(primary_ids)).all()
                primary_by_id = {row.id: row.currency_code for row in rows}

            item_currency = (item.currency_code or "RUB").upper()
            for tx in txs:
                rate_date = (
                    tx.transaction_date.date()
                    if hasattr(tx.transaction_date, "date")
                    else tx.transaction_date
                )
                from_currency = primary_by_id.get(tx.primary_item_id, item_currency)
                total += _convert_amount_between_currencies(
                    tx.amount_primary_minor or 0,
                    from_currency,
                    item_currency,
                    rate_date,
                    db,
                )

        initial_acq = getattr(item, "initial_acquisition_rub", None) or 0
        return total + initial_acq

    moex = is_moex_item(item)
    tx_q = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_type == "ACTUAL",
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            or_(
                and_(
                    Transaction.related_item_id == item_id,
                    Transaction.asset_link_type.in_(["ASSET_PURCHASE", "ASSET_SALE"]),
                ),
                and_(
                    Transaction.direction == "TRANSFER",
                    or_(
                        Transaction.primary_item_id == item_id,
                        Transaction.counterparty_item_id == item_id,
                    ),
                ),
            ),
        )
    )
    all_txs_ordered = tx_q.order_by(Transaction.transaction_date.asc(), Transaction.id.asc()).all()
    events_all: list[tuple[Transaction, tuple[str, float, int]]] = []
    for tx in all_txs_ordered:
        event = capital_position_event(tx, item_id, moex=moex)
        if event is not None:
            events_all.append((tx, event))

    def _tx_cal_day(tx: Transaction) -> date_type:
        td = tx.transaction_date
        return td.date() if hasattr(td, "date") else td  # type: ignore[return-value]

    if up_to_date is not None:
        events = [(tx, event) for tx, event in events_all if _tx_cal_day(tx) <= up_to_date]
    else:
        events = events_all

    cost_basis: int = 0
    running_qty: int | float = 0

    initial_acq = getattr(item, "initial_acquisition_rub", None) or 0
    if initial_acq > 0:
        cost_basis += initial_acq
        total_buy_all = sum(event[1] for _, event in events_all if event[0] == "buy")
        total_sell_all = sum(event[1] for _, event in events_all if event[0] == "sell")
        current_qty = (item.position_lots or 0) if moex else float(item.quantity_units or 0)
        running_qty = current_qty - total_buy_all + total_sell_all

    for _tx, (side, qty, amount) in events:
        if side == "buy":
            cost_basis += amount
            running_qty += qty
        elif running_qty > 0 and qty > 0:
            avg_price = cost_basis / running_qty
            cost_basis = int(round(cost_basis - qty * avg_price))
            running_qty -= qty
        elif qty > 0:
            running_qty -= qty

    return max(0, cost_basis)


def _compute_item_costs_out(
    db: Session,
    user_id: int,
    item: Item,
    base_currency: str = "RUB",
) -> ItemCostsOut:
    """Costs for one item. Caller must already reconcile balances if needed."""
    item_id = item.id
    base_currency = _normalize_currency_code(base_currency)
    today = date_type.today()
    balance_currency_cents, balance_rub_cents = _item_balance_currency_and_rub_consistent(
        db, user_id, item, today, base_currency
    )
    acquisition_rub = _compute_acquisition_cost_basis(db, user_id, item_id, item)
    inv_q = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.related_item_id == item_id,
            Transaction.asset_link_type == "ASSET_INVESTMENT",
            Transaction.transaction_type == "ACTUAL",
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
        )
    )
    inv_txs = inv_q.all()
    investment_sum = 0
    if inv_txs:
        primary_ids = {t.primary_item_id for t in inv_txs}
        primary_by_id: dict[int, str | None] = {}
        if primary_ids:
            rows = db.query(Item.id, Item.currency_code).filter(Item.id.in_(primary_ids)).all()
            primary_by_id = {row.id: row.currency_code for row in rows}
        item_currency = (item.currency_code or "RUB").upper()
        for tx in inv_txs:
            rate_date = (
                tx.transaction_date.date()
                if hasattr(tx.transaction_date, "date")
                else tx.transaction_date
            )
            from_currency = primary_by_id.get(tx.primary_item_id, item_currency)
            investment_sum += _convert_amount_between_currencies(
                tx.amount_primary_minor or 0,
                from_currency,
                item_currency,
                rate_date,
                db,
            )
    invested_rub = acquisition_rub + investment_sum
    market_rub = None
    if (is_moex_item(item) or is_crypto_item(item)) and item.instrument_id and item.instrument_board_id:
        try:
            price = _get_latest_market_price(db, item.instrument_id, item.instrument_board_id)
            if price:
                if is_crypto_item(item) and _get_market_price_usd_cents(db, price) is None:
                    try:
                        prices = get_simple_price([item.instrument_id], vs_currencies="usd")
                        data = prices.get(item.instrument_id) if isinstance(prices.get(item.instrument_id), dict) else None
                        usd_val = data.get("usd") if data else None
                        if usd_val is not None and isinstance(usd_val, (int, float)):
                            price_usd_cents = int(round(float(usd_val) * 100))
                            market_rub = int(round(float(item.quantity_units or 0) * price_usd_cents))
                    except Exception:
                        market_rub = _compute_market_value_rub(item, price, db)
                else:
                    market_rub = _compute_market_value_rub(item, price, db)
            elif is_crypto_item(item):
                try:
                    prices = get_simple_price([item.instrument_id], vs_currencies="usd")
                    data = prices.get(item.instrument_id) if isinstance(prices.get(item.instrument_id), dict) else None
                    usd_val = data.get("usd") if data else None
                    if usd_val is not None and isinstance(usd_val, (int, float)):
                        price_usd_cents = int(round(float(usd_val) * 100))
                        market_rub = int(round(float(item.quantity_units or 0) * price_usd_cents))
                except Exception:
                    pass
        except Exception:
            pass
    if market_rub is None:
        latest = (
            db.query(ItemMarketValue)
            .filter(
                ItemMarketValue.item_id == item_id,
                ItemMarketValue.user_id == user_id,
                ItemMarketValue.value_date <= date_type.today(),
            )
            .order_by(ItemMarketValue.value_date.desc())
            .limit(1)
            .first()
        )
        if latest:
            if getattr(latest, "value_currency_cents", None) is not None:
                market_rub = latest.value_currency_cents
            else:
                item_currency = (item.currency_code or "RUB").upper()
                if item_currency == "RUB":
                    market_rub = latest.value_rub
                else:
                    rate = _get_fx_rate_for_date(date_type.today(), item_currency, db)
                    if rate is not None and rate > 0:
                        market_rub = int(round(latest.value_rub / rate * 100))
                    else:
                        market_rub = latest.value_rub
    market_value_rub: int | None = None
    if market_rub is not None:
        item_currency = (item.currency_code or "RUB").upper()
        market_value_rub = _convert_amount_strict(
            market_rub, item_currency, base_currency, today, db
        )
        if market_value_rub is None:
            market_value_rub = _convert_amount_between_currencies(
                market_rub, item_currency, base_currency, today, db
            )

    def _sum_asset_link(asset_link_type: str) -> int:
        q = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.related_item_id == item_id,
                Transaction.asset_link_type == asset_link_type,
                Transaction.transaction_type == "ACTUAL",
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
            )
        )
        txs = q.all()
        if not txs:
            return 0
        primary_ids = {t.primary_item_id for t in txs}
        primary_by_id: dict[int, str | None] = {}
        if primary_ids:
            rows = db.query(Item.id, Item.currency_code).filter(Item.id.in_(primary_ids)).all()
            primary_by_id = {row.id: row.currency_code for row in rows}
        total = 0
        for tx in txs:
            rate_date = (
                tx.transaction_date.date()
                if hasattr(tx.transaction_date, "date")
                else tx.transaction_date
            )
            from_currency = primary_by_id.get(tx.primary_item_id, "RUB")
            total += _convert_amount_between_currencies(
                tx.amount_primary_minor or 0,
                from_currency,
                base_currency,
                rate_date,
                db,
            )
        return total

    income_rub = _sum_asset_link("ASSET_INCOME")
    expense_rub = _sum_asset_link("ASSET_EXPENSE")
    return ItemCostsOut(
        balance_currency_cents=balance_currency_cents,
        balance_rub_cents=balance_rub_cents,
        balance_rub=balance_rub_cents,
        base_currency=base_currency,
        acquisition_rub=acquisition_rub,
        invested_rub=invested_rub,
        market_rub=market_rub,
        market_value_rub=market_value_rub,
        income_rub=income_rub,
        expense_rub=expense_rub,
    )


@app.get("/items/costs", response_model=ItemCostsBatchOut)
def get_items_costs_batch(
    ids: list[int] = Query(default=[]),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Пакетный costs: один reconcile на все ids (вместо N× /items/{id}/costs)."""
    unique_ids = sorted({int(i) for i in ids if i is not None})[:200]
    if not unique_ids:
        return ItemCostsBatchOut(items={})
    apply_due_transaction_balances(db, user)
    ensure_user_balances_reconciled(db, user.id)
    rows = (
        db.query(Item)
        .filter(Item.user_id == user.id, Item.id.in_(unique_ids))
        .all()
    )
    out: dict[str, ItemCostsOut] = {}
    base_currency = _user_base_currency(user)
    for item in rows:
        out[str(item.id)] = _compute_item_costs_out(
            db, user.id, item, base_currency
        )
    return ItemCostsBatchOut(items=out)


@app.get("/items/{item_id}/costs", response_model=ItemCostsOut)
def get_item_costs(
    item_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    apply_due_transaction_balances(db, user)
    ensure_user_balances_reconciled(db, user.id)
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    return _compute_item_costs_out(
        db, user.id, item, _user_base_currency(user)
    )


def _item_balance_currency_and_rub(
    db: Session,
    item: Item,
    as_of_date: date_type,
    base_currency: str = "RUB",
) -> tuple[int, int]:
    """Текущее сальдо в валюте актива и в базовой валюте (минорные единицы). Единый источник для API."""
    balance_currency = getattr(item, "current_balance_minor", None)
    if balance_currency is None:
        balance_currency = item.current_value_rub  # fallback до миграции
    item_currency = _normalize_currency_code(getattr(item, "currency_code", None))
    target = _normalize_currency_code(base_currency)
    if item_currency == target:
        return balance_currency, balance_currency
    balance_base = _convert_amount_strict(
        balance_currency, item_currency, target, as_of_date, db
    )
    if balance_base is None:
        # Последний резерв: историческое значение в RUB, пересчитанное в базовую валюту.
        balance_base = _convert_amount_between_currencies(
            balance_currency, item_currency, target, as_of_date, db
        )
    return balance_currency, balance_base


# Все даты/время транзакций и контрольных точек считаются в поясе Москвы.
_MOSCOW_TZ = ZoneInfo("Europe/Moscow")


def _as_utc(dt: datetime) -> datetime:
    """Наивный момент считаем московским — так приходили старые запросы без пояса."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=_MOSCOW_TZ).astimezone(timezone.utc)
    return dt.astimezone(timezone.utc)


def _tx_instant(tx: Transaction) -> datetime:
    return transaction_instant(tx.transaction_date, getattr(tx, "timezone", None))


def _compute_balance_in_item_currency_cents(
    db: Session,
    user_id: int,
    item: Item,
    at: datetime,
) -> int:
    """Баланс по активу в валюте счёта (минорные единицы) на момент at. Считается по цепочке транзакций без учёта курсов; курс применяется только при переводе в рубли для отображения."""
    at_utc = _as_utc(at)
    item_id = item.id
    balance_txs = [
        tx
        for tx in (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "ACTUAL",
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
                or_(
                    Transaction.primary_item_id == item_id,
                    Transaction.counterparty_item_id == item_id,
                ),
            )
            .all()
        )
        if _tx_instant(tx) <= at_utc
    ]
    balance_txs.sort(key=_tx_instant)
    items_by_id: dict[int, Item] = {}
    if balance_txs:
        all_ids = {t.primary_item_id for t in balance_txs} | {
            t.counterparty_item_id for t in balance_txs if t.counterparty_item_id is not None
        }
        items_by_id = {r.id: r for r in db.query(Item).filter(Item.id.in_(all_ids)).all()}

    def delta_in_item_currency(tx: Transaction) -> int:
        return signed_item_delta(tx, item_id, items_by_id)

    # Начальный остаток всегда в валюте актива (RUB — копейки, не-RUB — центы).
    if item.opening_counterparty_item_id is not None:
        balance_cumul = 0
    else:
        balance_cumul = item.initial_balance_minor
    for tx in balance_txs:
        balance_cumul += delta_in_item_currency(tx)
    return balance_cumul


def _compute_balance_cents_at(
    db: Session,
    user_id: int,
    item: Item,
    at: datetime,
) -> int:
    """Баланс по активу в валюте актива (центы/копейки) на момент at. Логика только в валюте счёта, без промежуточной конвертации в рубли."""
    return _compute_balance_in_item_currency_cents(db, user_id, item, at)


def _compute_balance_rub_at(
    db: Session,
    user_id: int,
    item: Item,
    at: datetime,
) -> int:
    """Баланс по активу в рублях (копейки) на момент at. Сначала сальдо в валюте счёта, затем пересчёт в рубли по курсу на дату at."""
    balance_cents = _compute_balance_in_item_currency_cents(db, user_id, item, at)
    item_currency = (item.currency_code or "RUB").upper()
    if item_currency == "RUB":
        return balance_cents
    at_date = _as_utc(at).astimezone(_MOSCOW_TZ).date()
    return _convert_amount_between_currencies(
        balance_cents, item_currency, "RUB", at_date, db
    )


def _item_balance_currency_and_rub_consistent(
    db: Session,
    _user_id: int,
    item: Item,
    as_of_date: date_type,
    base_currency: str = "RUB",
) -> tuple[int, int]:
    """Текущее сальдо для API: сохранённое current_balance_minor и пересчёт в базовую валюту.

    Цепочка транзакций здесь не проигрывается. Перед чтением счетов кэш один раз
    сверяется с проигрышем (ensure_user_balances_reconciled). Сальдо на прошлую
    дату по-прежнему считает _compute_balance_cents_at.
    """
    return _item_balance_currency_and_rub(db, item, as_of_date, base_currency)


def _checkpoint_zone_and_instant(value: datetime, timezone_name: str | None, user: User) -> tuple[str, datetime]:
    """Цифры без пояса читаются в указанном поясе. Момент с поясом сохраняется как есть."""
    if timezone_name and timezone_name.strip():
        tz_name = validate_timezone(timezone_name)
    else:
        tz_name = effective_timezone(user)
    if value.tzinfo is not None:
        return tz_name, value.astimezone(timezone.utc)
    return tz_name, transaction_instant(value, tz_name)


def _checkpoint_to_out(
    row: "ItemBalanceCheckpoint",
    item: Item,
    db: Session,
) -> BalanceCheckpointOut:
    computed = _compute_balance_cents_at(db, row.user_id, item, row.checkpoint_at)
    status: str = "OK" if computed == row.stated_balance_cents else "MISMATCH"
    source = (row.source or "MANUAL").upper()
    if source not in ("MANUAL", "IMPORTED", "AI"):
        source = "MANUAL"
    return BalanceCheckpointOut(
        id=row.id,
        checkpoint_at=row.checkpoint_at,
        timezone=row.timezone or "Europe/Moscow",
        stated_balance_cents=row.stated_balance_cents,
        computed_balance_cents=computed,
        status=status,
        source=source,
    )


def _build_item_cost_history(
    db: Session,
    user_id: int,
    item: Item,
    date_from: date_type,
    date_to: date_type,
    zone_name: str = "Europe/Moscow",
) -> list[ItemCostHistoryPoint]:
    """Build daily cost history for one item from date_from to date_to (inclusive)."""
    item_id = item.id
    open_date = item.open_date
    if open_date > date_to:
        return []
    start = max(date_from, open_date)
    dates = []
    current = start
    while current <= date_to:
        dates.append(current.isoformat())
        current += timedelta(days=1)
    closed_date = item_closed_date(item)

    # Balance: replay all transactions where item is primary or counterparty
    balance_txs = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_type == "ACTUAL",
            Transaction.deleted_at.is_(None),
            Transaction.is_split_parent.is_(False),
            or_(
                Transaction.primary_item_id == item_id,
                Transaction.counterparty_item_id == item_id,
            ),
        )
        .all()
    )
    balance_txs.sort(key=_tx_instant)
    primary_ids = {t.primary_item_id for t in balance_txs}
    counter_ids = {t.counterparty_item_id for t in balance_txs if t.counterparty_item_id is not None}
    all_ids = primary_ids | counter_ids
    items_by_id = {}
    if all_ids:
        item_rows = db.query(Item).filter(Item.id.in_(all_ids)).all()
        items_by_id = {r.id: r for r in item_rows}

    def delta_in_item_currency(tx: Transaction) -> int:
        return signed_item_delta(tx, item_id, items_by_id)

    # Market: for non-MOEX use manual ItemMarketValue; for MOEX use lots × price from API
    market_rows = (
        db.query(ItemMarketValue.value_date, ItemMarketValue.value_rub, ItemMarketValue.value_currency_cents)
        .filter(
            ItemMarketValue.item_id == item_id,
            ItemMarketValue.user_id == user_id,
            ItemMarketValue.value_date <= date_to,
        )
        .order_by(ItemMarketValue.value_date.asc())
        .all()
    )
    market_by_date = {}
    for row in market_rows:
        vc = getattr(row, "value_currency_cents", None)
        market_by_date[row.value_date.isoformat()] = (vc, row.value_rub)
    market_sorted_dates = sorted(market_by_date.keys())

    # For MOEX: ensure historical prices are loaded from MOEX ISS, then preload into dict
    moex_prices_by_date: dict[str, "MarketPrice"] = {}
    if is_moex_item(item) and item.instrument_id and item.instrument_board_id:
        try:
            ensure_moex_history_prices(db, item.instrument_id, item.instrument_board_id, start, date_to)
        except Exception as e:
            logging.warning(
                "ensure_moex_history_prices failed for item %s instrument_id=%s board_id=%s: %s",
                item.id, item.instrument_id, item.instrument_board_id, e,
            )
        all_prices = (
            db.query(MarketPrice)
            .filter(
                MarketPrice.instrument_id == item.instrument_id,
                MarketPrice.board_id == item.instrument_board_id,
                MarketPrice.price_date <= date_to,
            )
            .order_by(MarketPrice.price_date.asc())
            .all()
        )
        for p in all_prices:
            moex_prices_by_date[p.price_date.isoformat()] = p
    moex_sorted_keys = sorted(moex_prices_by_date.keys())

    # For MOEX: replay lot deltas to get position_lots per date
    lot_txs = []
    lot_initial = 0
    if is_moex_item(item) and item.instrument_id and item.instrument_board_id:
        lot_txs = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "ACTUAL",
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
                or_(
                    and_(
                        Transaction.related_item_id == item_id,
                        Transaction.asset_link_type.in_(["ASSET_PURCHASE", "ASSET_SALE"]),
                    ),
                    and_(
                        Transaction.direction == "TRANSFER",
                        or_(
                            Transaction.primary_item_id == item_id,
                            Transaction.counterparty_item_id == item_id,
                        ),
                    ),
                ),
            )
            .order_by(Transaction.transaction_date.asc())
            .all()
        )
        lot_txs = [tx for tx in lot_txs if capital_position_event(tx, item_id, moex=True) is not None]
        current_lots = item.position_lots or 0

        def _lot_delta(tx: Transaction) -> float:
            event = capital_position_event(tx, item_id, moex=True)
            if event is None:
                return 0
            side, qty, _amount = event
            return qty if side == "buy" else -qty

        total_delta = sum(_lot_delta(tx) for tx in lot_txs)
        lot_initial = current_lots - total_delta

    # For crypto: replay primary_quantity_units to get quantity_units per date
    crypto_units_txs = []
    units_initial: float = 0.0
    crypto_chart_prices: dict[str, float] = {}
    if is_crypto_item(item) and item.instrument_id:
        crypto_units_txs = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "ACTUAL",
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
                or_(
                    and_(
                        Transaction.related_item_id == item_id,
                        Transaction.asset_link_type.in_(["ASSET_PURCHASE", "ASSET_SALE"]),
                    ),
                    and_(
                        Transaction.direction == "TRANSFER",
                        or_(
                            Transaction.primary_item_id == item_id,
                            Transaction.counterparty_item_id == item_id,
                        ),
                    ),
                ),
            )
            .order_by(Transaction.transaction_date.asc())
            .all()
        )
        crypto_units_txs = [
            tx for tx in crypto_units_txs if capital_position_event(tx, item_id, moex=False) is not None
        ]
        current_units = float(item.quantity_units or 0)

        def _units_delta(tx: Transaction) -> float:
            event = capital_position_event(tx, item_id, moex=False)
            if event is None:
                return 0
            side, qty, _amount = event
            return qty if side == "buy" else -qty

        total_units_delta = sum(_units_delta(tx) for tx in crypto_units_txs)
        units_initial = current_units - total_units_delta
        try:
            # Для крипты берём цены в USD, чтобы рыночная стоимость в истории была в валюте актива
            chart_data = get_market_chart_range(
                item.instrument_id, start, date_to, vs_currency="usd" if is_crypto_item(item) else "rub"
            )
            crypto_chart_prices = {d.isoformat(): p for d, p in chart_data}
        except Exception:
            pass

    result = []
    item_currency_hist = (item.currency_code or "RUB").upper()
    if item.opening_counterparty_item_id is not None:
        balance_cumul = 0
    else:
        # Начальный остаток в валюте актива (уже хранится в валюте).
        balance_cumul = item.initial_balance_minor
    balance_tx_index = 0
    lot_balance = lot_initial
    lot_tx_index = 0
    units_balance = units_initial
    units_tx_index = 0
    history_zone = ZoneInfo(zone_name or "Europe/Moscow")
    today_in_zone = datetime.now(history_zone).date()
    now_utc = datetime.now(timezone.utc)
    for d_str in dates:
        d = date_type.fromisoformat(d_str)
        if closed_date is not None and d >= closed_date:
            # Закрытый объект на дату закрытия и позже в капитале не участвует.
            result.append(
                ItemCostHistoryPoint(
                    date=d_str,
                    balance_rub=0,
                    acquisition_rub=0,
                    invested_rub=0,
                    market_rub=0,
                    market_quantity_units=0,
                    market_price_rub=None,
                )
            )
            continue
        # Сегодня — сальдо на текущий момент, чтобы шапка и последняя точка графика совпали.
        # Прошлый день — конец этого дня в поясе пользователя.
        cutoff = now_utc if d == today_in_zone else datetime.combine(d, time.max, tzinfo=history_zone)
        while balance_tx_index < len(balance_txs):
            tx = balance_txs[balance_tx_index]
            if _tx_instant(tx) > cutoff:
                break
            balance_cumul += delta_in_item_currency(tx)
            balance_tx_index += 1

        while lot_tx_index < len(lot_txs):
            tx = lot_txs[lot_tx_index]
            tx_d = tx.transaction_date.date() if hasattr(tx.transaction_date, "date") else tx.transaction_date
            if tx_d > d:
                break
            delta = _lot_delta(tx)
            lot_balance += delta
            lot_tx_index += 1

        while units_tx_index < len(crypto_units_txs):
            tx = crypto_units_txs[units_tx_index]
            tx_d = tx.transaction_date.date() if hasattr(tx.transaction_date, "date") else tx.transaction_date
            if tx_d > d:
                break
            delta = _units_delta(tx)
            units_balance += delta
            units_tx_index += 1

        # Acquisition/Investment на дату d — через cost basis и ASSET_INVESTMENT, приведённые к валюте актива.
        acq_rub = _compute_acquisition_cost_basis(
            db, user_id, item_id, item, up_to_date=d
        )
        inv_txs = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.related_item_id == item_id,
                Transaction.asset_link_type == "ASSET_INVESTMENT",
                Transaction.transaction_type == "ACTUAL",
                Transaction.deleted_at.is_(None),
                Transaction.is_split_parent.is_(False),
            )
        )
        inv_txs = inv_txs.filter(Transaction.transaction_date <= d).all()
        inv_extra = 0
        if inv_txs:
            primary_ids = {t.primary_item_id for t in inv_txs}
            primary_by_id: dict[int, str | None] = {}
            if primary_ids:
                rows = db.query(Item.id, Item.currency_code).filter(Item.id.in_(primary_ids)).all()
                primary_by_id = {row.id: row.currency_code for row in rows}
            item_currency = (item.currency_code or "RUB").upper()
            for tx in inv_txs:
                rate_date = (
                    tx.transaction_date.date()
                    if hasattr(tx.transaction_date, "date")
                    else tx.transaction_date
                )
                from_currency = primary_by_id.get(tx.primary_item_id, item_currency)
                inv_extra += _convert_amount_between_currencies(
                    tx.amount_primary_minor or 0,
                    from_currency,
                    item_currency,
                    rate_date,
                    db,
                )
        invested_rub = acq_rub + inv_extra

        market_rub = None
        market_quantity_units = None
        market_price_rub = None
        if is_moex_item(item) and item.instrument_id and item.instrument_board_id:
            price = moex_prices_by_date.get(d_str)
            if price is None and moex_sorted_keys:
                idx = bisect.bisect_right(moex_sorted_keys, d_str) - 1
                if idx >= 0:
                    price = moex_prices_by_date[moex_sorted_keys[idx]]
                elif moex_sorted_keys:
                    price = moex_prices_by_date[moex_sorted_keys[0]]
            if price is not None and lot_balance is not None and lot_balance >= 0:
                class _ItemLike:
                    pass
                item_like = _ItemLike()
                item_like.position_lots = lot_balance
                item_like.lot_size = item.lot_size
                item_like.type_code = item.type_code
                item_like.face_value_cents = item.face_value_cents
                item_like.currency_code = item.currency_code or "RUB"
                market_rub = _compute_market_value_rub(item_like, price, db)
                lot_size = item.lot_size or 1
                units = lot_balance * lot_size
                if units > 0 and market_rub is not None:
                    market_quantity_units = units
                    market_price_rub = market_rub // units
            elif lot_balance is not None and lot_balance >= 0:
                # Количество на дату — даже без цены MOEX, чтобы «На начальную дату» отображалось верно
                lot_size = item.lot_size or 1
                units = int(lot_balance * lot_size)
                if units >= 0:
                    market_quantity_units = units
        elif is_crypto_item(item) and item.instrument_id and units_balance >= 0:
            # Для крипты crypto_chart_prices в USD (см. vs_currency выше); считаем в центах USD
            price_in_currency = crypto_chart_prices.get(d_str)
            if price_in_currency is None and crypto_chart_prices:
                sorted_dates = sorted(crypto_chart_prices.keys())
                for m_date in reversed(sorted_dates):
                    if m_date <= d_str:
                        price_in_currency = crypto_chart_prices[m_date]
                        break
                if price_in_currency is None and sorted_dates:
                    price_in_currency = crypto_chart_prices[sorted_dates[0]]
            if price_in_currency is not None and price_in_currency > 0:
                market_rub = int(round(units_balance * price_in_currency * 100))
                market_quantity_units = int(round(units_balance))
                market_price_rub = int(round(price_in_currency * 100))
            elif units_balance >= 0:
                # Количество на дату — даже без цены, чтобы «На начальную дату» отображалось верно
                market_quantity_units = int(round(units_balance))
        if market_rub is None:
            for m_date in reversed(market_sorted_dates):
                if m_date <= d_str:
                    vc, vr = market_by_date[m_date]
                    if vc is not None:
                        market_rub = vc
                    else:
                        item_currency = (item.currency_code or "RUB").upper()
                        if item_currency == "RUB":
                            market_rub = vr
                        else:
                            rate = _get_fx_rate_for_date(d, item_currency, db)
                            if rate is not None and rate > 0:
                                market_rub = int(round(vr / rate * 100))
                            else:
                                market_rub = vr
                    break

        # balance_cumul уже в валюте счёта (накапливали без конвертации в рубли). acquisition/invested — в рублях, для инвалютного переводим в валюту актива по курсу на дату.
        item_currency = (item.currency_code or "RUB").upper()
        balance_out = balance_cumul
        if item_currency == "RUB":
            acquisition_out = acq_rub
            invested_out = invested_rub
        else:
            acquisition_out = _convert_amount_between_currencies(
                acq_rub, "RUB", item_currency, d, db
            )
            invested_out = _convert_amount_between_currencies(
                invested_rub, "RUB", item_currency, d, db
            )

        result.append(
            ItemCostHistoryPoint(
                date=d_str,
                balance_rub=balance_out,
                acquisition_rub=acquisition_out,
                invested_rub=invested_out,
                market_rub=market_rub,
                market_quantity_units=market_quantity_units,
                market_price_rub=market_price_rub,
            )
        )
    return result


def _downsample_cost_history_points(
    points: list[ItemCostHistoryPoint], max_points: int
) -> list[ItemCostHistoryPoint]:
    """Равномерно прореживает дневной ряд (первая/последняя точки сохраняются)."""
    if max_points < 2 or len(points) <= max_points:
        return points
    last = len(points) - 1
    picked = {0, last}
    inner = max_points - 2
    for i in range(1, inner + 1):
        idx = int(round(i * last / (inner + 1)))
        picked.add(min(last, max(0, idx)))
    return [points[i] for i in sorted(picked)]


@app.get("/items/{item_id}/cost-history", response_model=ItemCostHistoryOut)
def get_item_cost_history(
    item_id: int,
    date_from: str | None = None,
    date_to: str | None = None,
    max_points: int = Query(200, ge=2, le=5000),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    open_date = item.open_date
    zone_name = effective_timezone(user)
    today = datetime.now(ZoneInfo(zone_name)).date()
    start = open_date
    if date_from:
        try:
            start = date_type.fromisoformat(date_from)
        except ValueError:
            pass
    start = max(start, open_date)
    end = today
    if date_to:
        try:
            end = date_type.fromisoformat(date_to)
        except ValueError:
            pass
    if start > end:
        return ItemCostHistoryOut(points=[])
    points = _build_item_cost_history(db, user.id, item, start, end, zone_name)
    points = _downsample_cost_history_points(points, max_points)
    return ItemCostHistoryOut(points=points)


@app.get("/items/{item_id}/balance-at", response_model=BalanceAtOut)
def get_item_balance_at(
    item_id: int,
    at: datetime,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Расчётное сальдо на произвольную дату и время (в валюте актива, центы)."""
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    primary = (item.primary_value_kind or "BALANCE").upper()
    if primary != "BALANCE":
        raise HTTPException(status_code=400, detail="Balance checkpoints only for balance-type items")
    cents = _compute_balance_cents_at(db, user.id, item, at)
    return BalanceAtOut(computed_balance_cents=cents)


def _js_round(value: float) -> int:
    """Округление как Math.round в JS: половина — вверх, в том числе для отрицательных."""
    return int(math.floor(value + 0.5))


def _capital_structure_type_code(item: Item) -> str:
    """Код вида для группировки: карта делится на дебетовую и кредитную."""
    type_code = getattr(item, "type_code", "") or ""
    if type_code == "bank_card":
        card_kind = (getattr(item, "card_kind", None) or "DEBIT").upper()
        return "bank_card_credit" if card_kind == "CREDIT" else "bank_card_debit"
    return type_code


def _capital_structure_unvalued_item(
    item: Item,
    *,
    value_currency_cents: int | None = None,
) -> CapitalStructureItemOut:
    declared_kind = "LIABILITY" if (item.kind or "ASSET").upper() == "LIABILITY" else "ASSET"
    return CapitalStructureItemOut(
        id=item.id,
        name=item.name,
        kind=declared_kind,
        type_code=getattr(item, "type_code", "") or "",
        card_kind=getattr(item, "card_kind", None),
        counterparty_id=getattr(item, "counterparty_id", None),
        currency_code=(getattr(item, "currency_code", None) or "RUB").upper(),
        value_rub_cents=None,
        value_currency_cents=value_currency_cents,
    )


def _capital_structure_budget_net_delta(
    db: Session,
    user: User,
    report_date: date_type,
    today: date_type,
    zone: ZoneInfo,
    base_currency: str,
    items_by_id: dict[int, Item],
    planned_txs: list[Transaction],
    *,
    include_fact: bool,
    include_planned: bool,
    include_overdue: bool,
) -> int:
    """Нетто-эффект слоя «Бюджеты» на капитал на дату (доходы − расходы).

    Считаем остатки периодических бюджетов (месяц/неделя/год) за все вхождения,
    пересекающие интервал [сегодня, выбранная дата]. Факт и планы вычитаются
    только для включённых слоёв — та же семантика, что у дашборда.
    """
    if report_date < today:
        return 0
    goals = list(
        db.query(Goal)
        .filter(Goal.user_id == user.id, Goal.deleted_at.is_(None))
        .all()
    )
    if not goals:
        return 0

    category_rows = db.query(Category.id, Category.parent_id, Category.scope).all()
    parent_of: dict[int, int | None] = {}
    scope_by_id: dict[int, str] = {}
    children: dict[int, list[int]] = {}
    for row in category_rows:
        category_id = int(row.id)
        parent_of[category_id] = row.parent_id
        scope_by_id[category_id] = (row.scope or "").upper()
        if row.parent_id is not None:
            children.setdefault(int(row.parent_id), []).append(category_id)

    descendants_cache: dict[int, set[int]] = {}

    def descendants_of(category_id: int) -> set[int]:
        cached = descendants_cache.get(category_id)
        if cached is not None:
            return cached
        found = {category_id}
        for child_id in children.get(category_id, []):
            found |= descendants_of(child_id)
        descendants_cache[category_id] = found
        return found

    def goal_created_day(goal: Goal) -> date_type:
        created = getattr(goal, "created_at", None)
        if created is None:
            return today
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        return created.astimezone(zone).date()

    def month_end(day: date_type) -> date_type:
        if day.month == 12:
            return date_type(day.year, 12, 31)
        return date_type(day.year, day.month + 1, 1) - timedelta(days=1)

    def occurrence_ranges(
        goal: Goal,
    ) -> list[tuple[date_type, date_type]]:
        period = (goal.period or "").upper()
        if period == "CUSTOM":
            start = getattr(goal, "custom_start_date", None)
            end = getattr(goal, "custom_end_date", None)
            if start is None or end is None:
                return []
            if start <= report_date and end >= today:
                return [(start, end)]
            return []
        created = goal_created_day(goal)
        ranges: list[tuple[date_type, date_type]] = []
        if period == "MONTHLY":
            year, month = today.year, today.month
            if (year, month) < (created.year, created.month):
                year, month = created.year, created.month
            while (year, month) <= (report_date.year, report_date.month):
                start = date_type(year, month, 1)
                end = month_end(start)
                if end >= today and start <= report_date and end >= created:
                    ranges.append((start, end))
                month += 1
                if month == 13:
                    month = 1
                    year += 1
        elif period == "WEEKLY":
            start = today - timedelta(days=today.weekday())
            created_week = created - timedelta(days=created.weekday())
            if start < created_week:
                start = created_week
            while start <= report_date:
                end = start + timedelta(days=6)
                if end >= today and end >= created:
                    ranges.append((start, end))
                start += timedelta(days=7)
        elif period == "YEARLY":
            year = max(today.year, created.year)
            while year <= report_date.year:
                start = date_type(year, 1, 1)
                end = date_type(year, 12, 31)
                if end >= today and start <= report_date and end >= created:
                    ranges.append((start, end))
                year += 1
        return ranges

    goal_occurrences: list[tuple[Goal, date_type, date_type]] = []
    for goal in goals:
        for start, end in occurrence_ranges(goal):
            goal_occurrences.append((goal, start, end))

    if not goal_occurrences:
        return 0

    earliest_start = min(start for _goal, start, _end in goal_occurrences)
    latest_fact_end = min(max(end for _goal, _start, end in goal_occurrences), today)

    actual_txs: list[Transaction] = []
    if include_fact and earliest_start <= latest_fact_end:
        try:
            actual_txs = (
                db.query(Transaction)
                .filter(
                    Transaction.user_id == user.id,
                    Transaction.transaction_type == "ACTUAL",
                    Transaction.deleted_at.is_(None),
                    Transaction.is_split_parent.is_(False),
                    Transaction.direction.in_(("INCOME", "EXPENSE")),
                    Transaction.category_id.isnot(None),
                    Transaction.transaction_date
                    >= datetime.combine(earliest_start, time.min) - timedelta(days=2),
                    Transaction.transaction_date
                    <= datetime.combine(latest_fact_end, time.max) + timedelta(days=2),
                )
                .all()
            )
        except Exception as exc:
            logging.warning("capital structure budget actuals failed: %s", exc)
            actual_txs = []

    def tx_local_day(tx: Transaction) -> date_type:
        return transaction_instant(
            tx.transaction_date, getattr(tx, "timezone", None)
        ).astimezone(zone).date()

    def tx_base_cents(tx: Transaction, day: date_type) -> int:
        item = items_by_id.get(int(tx.primary_item_id))
        currency = ((getattr(item, "currency_code", None) or "RUB")).upper()
        amount = int(getattr(tx, "amount_primary_minor", 0) or 0)
        if amount <= 0:
            return 0
        try:
            converted = _convert_amount_between_currencies(
                amount, currency, base_currency, day, db
            )
        except Exception:
            converted = amount
        return max(0, int(converted))

    planned_by_id: list[tuple[Transaction, date_type, date_type]] = []
    for tx in planned_txs:
        raw_day = tx_local_day(tx)
        is_overdue = raw_day < today
        if is_overdue and not include_overdue:
            continue
        if not is_overdue and not include_planned:
            continue
        if (getattr(tx, "direction", "") or "") not in ("INCOME", "EXPENSE"):
            continue
        if getattr(tx, "category_id", None) is None:
            continue
        effective_day = today if is_overdue else raw_day
        if effective_day <= report_date:
            planned_by_id.append((tx, raw_day, effective_day))

    income_gap_total = 0
    expense_gap_total = 0
    for goal, start, end in goal_occurrences:
        scope = scope_by_id.get(int(goal.category_id))
        direction = "INCOME" if scope == "INCOME" else "EXPENSE"
        category_ids = descendants_of(int(goal.category_id))
        currency = (getattr(goal, "currency_code", None) or "RUB").upper()
        try:
            budget_amount = _convert_amount_between_currencies(
                int(goal.amount_rub or 0), currency, base_currency, today, db
            )
        except Exception:
            budget_amount = int(goal.amount_rub or 0)
        fact_cents = 0
        if include_fact:
            for tx in actual_txs:
                if getattr(tx, "direction", None) != direction:
                    continue
                if int(tx.category_id) not in category_ids:
                    continue
                day = tx_local_day(tx)
                if day < start or day > end or day > today:
                    continue
                fact_cents += tx_base_cents(tx, day)
        planned_cents = 0
        overdue_cents = 0
        for tx, raw_day, effective_day in planned_by_id:
            if getattr(tx, "direction", None) != direction:
                continue
            if int(tx.category_id) not in category_ids:
                continue
            if effective_day < start or effective_day > end:
                continue
            cents = tx_base_cents(tx, raw_day)
            if raw_day < today:
                overdue_cents += cents
            else:
                planned_cents += cents
        if not include_fact and not include_planned and not include_overdue:
            gap = max(0, budget_amount)
        else:
            subtract = (
                (max(0, fact_cents) if include_fact else 0)
                + (max(0, planned_cents) if include_planned else 0)
                + (max(0, overdue_cents) if include_overdue else 0)
            )
            gap = max(0, budget_amount - subtract)
        if gap <= 0:
            continue
        if direction == "INCOME":
            income_gap_total += gap
        else:
            expense_gap_total += gap
    return income_gap_total - expense_gap_total


def build_capital_structure(
    db: Session,
    user: User,
    report_date: date_type,
    *,
    include_fact: bool = True,
    include_planned: bool = False,
    include_overdue: bool = False,
    include_budgets: bool = False,
) -> CapitalStructureOut:
    """Снимок структуры капитала на дату по правилам оценки «Динамики капитала».

    Берём значения на дату: для рыночных активов — последнюю оценку/цену
    на дату или раньше, для остальных — рыночную стоимость при наличии, иначе баланс.
    Стоимость в валюте пересчитываем в базовую валюту по курсу на дату.
    Привязанные к счёту карты не дублируем: их показывает счёт.
    Слои «План», «Просрочка» и «Бюджеты» для будущих дат проецируют капитал:
    плановые операции меняют остатки счетов, а остатки бюджетов добавляются
    отдельной группой «Бюджеты» (доходы увеличивают активы, расходы — обязательства).
    """
    zone_name = effective_timezone(user)
    zone = ZoneInfo(zone_name)
    today = today_in_timezone(zone_name).date()
    accounting_start = getattr(user, "accounting_start_date", None)
    base_currency = _user_base_currency(user)

    def empty() -> CapitalStructureOut:
        return CapitalStructureOut(
            date=report_date,
            assets=CapitalStructureSideOut(total_rub_cents=0),
            liabilities=CapitalStructureSideOut(total_rub_cents=0),
            net_rub_cents=0,
            base_currency=base_currency,
            unvalued_items=[],
        )

    if accounting_start is not None and report_date < accounting_start:
        return empty()

    # Будущая дата: фактических операций и котировок на неё ещё нет —
    # показываем текущее состояние (как «Динамика капитала» на прогнозе).
    valuation_date = min(report_date, today)

    items = (
        db.query(Item)
        .filter(Item.user_id == user.id)
        .all()
    )
    items = sorted(items, key=lambda it: it.id)
    items_by_id = {item.id: item for item in items}

    # Открытые плановые операции для будущей/текущей даты.
    active_planned_txs: list[Transaction] = []
    if report_date >= today and (include_planned or include_overdue or include_budgets):
        try:
            active_planned_txs = (
                db.query(Transaction)
                .filter(
                    Transaction.user_id == user.id,
                    Transaction.transaction_type == "PLANNED",
                    Transaction.deleted_at.is_(None),
                    Transaction.is_split_parent.is_(False),
                    Transaction.status.notin_(("REALIZED", "SKIPPED")),
                )
                .all()
            )
        except Exception as exc:
            logging.warning("capital structure planned transactions failed: %s", exc)
            active_planned_txs = []
    planned_deltas_by_item: dict[int, int] = {}
    if report_date >= today and (include_planned or include_overdue):
        for tx in active_planned_txs:
            raw_day = transaction_instant(
                tx.transaction_date, getattr(tx, "timezone", None)
            ).astimezone(zone).date()
            is_overdue = raw_day < today
            if is_overdue and not include_overdue:
                continue
            if not is_overdue and not include_planned:
                continue
            effective_day = today if is_overdue else raw_day
            if effective_day > report_date:
                continue
            primary_id = getattr(tx, "primary_item_id", None)
            if primary_id is not None:
                delta = signed_item_delta(tx, int(primary_id), items_by_id)
                if delta:
                    planned_deltas_by_item[int(primary_id)] = (
                        planned_deltas_by_item.get(int(primary_id), 0) + delta
                    )
            counter_id = getattr(tx, "counterparty_item_id", None)
            if (
                getattr(tx, "direction", None) == "TRANSFER"
                and counter_id is not None
            ):
                delta = signed_item_delta(tx, int(counter_id), items_by_id)
                if delta:
                    planned_deltas_by_item[int(counter_id)] = (
                        planned_deltas_by_item.get(int(counter_id), 0) + delta
                    )

    budget_net_delta = 0
    if report_date >= today and include_budgets:
        try:
            budget_net_delta = _capital_structure_budget_net_delta(
                db,
                user,
                report_date,
                today,
                zone,
                base_currency,
                items_by_id,
                active_planned_txs,
                include_fact=include_fact,
                include_planned=include_planned,
                include_overdue=include_overdue,
            )
        except Exception as exc:
            logging.warning("capital structure budgets layer failed: %s", exc)
            budget_net_delta = 0

    grouped: dict[tuple[str, str], list[CapitalStructureItemOut]] = {}
    unvalued: list[CapitalStructureItemOut] = []

    for item in items:
        if item_is_archived(item):
            continue
        if item_is_closed_on_or_before(item, valuation_date):
            continue
        if item.type_code == "bank_card" and getattr(item, "card_account_id", None):
            continue
        open_date = getattr(item, "open_date", None)
        if open_date is None:
            continue
        start = max(open_date, accounting_start) if accounting_start is not None else open_date
        if valuation_date < start or open_date > valuation_date:
            continue

        group_code = _capital_structure_type_code(item)
        currency_code = (getattr(item, "currency_code", None) or "RUB").upper()
        try:
            points = _build_item_cost_history(
                db, user.id, item, valuation_date, valuation_date, zone_name
            )
        except Exception as exc:  # одна ошибка оценки не должна ронять весь отчёт
            logging.warning(
                "capital structure cost history failed item=%s: %s", item.id, exc
            )
            points = []
        point = points[0] if points else None
        if point is None:
            unvalued.append(_capital_structure_unvalued_item(item))
            continue

        raw_value_currency_cents = (
            point.market_rub if point.market_rub is not None else point.balance_rub
        )
        if not include_fact:
            raw_value_currency_cents = 0
        value_currency_cents = raw_value_currency_cents + planned_deltas_by_item.get(
            item.id, 0
        )
        if value_currency_cents == 0:
            continue

        if currency_code == base_currency:
            rate: float | None = 1.0
        else:
            try:
                rate = _get_fx_rate_to_currency_for_date(
                    valuation_date, currency_code, base_currency, db
                )
            except Exception as exc:
                logging.warning(
                    "capital structure fx rate failed item=%s currency=%s: %s",
                    item.id,
                    currency_code,
                    exc,
                )
                rate = None
        if rate is None or rate <= 0:
            unvalued.append(
                _capital_structure_unvalued_item(
                    item, value_currency_cents=value_currency_cents
                )
            )
            continue

        value_rub_cents = _js_round(value_currency_cents * rate)
        if value_rub_cents == 0:
            continue

        declared_kind = (getattr(item, "kind", None) or "ASSET").upper()
        signed = value_rub_cents if declared_kind != "LIABILITY" else -value_rub_cents
        if signed > 0:
            effective_kind = "ASSET"
            magnitude = signed
        else:
            effective_kind = "LIABILITY"
            magnitude = -signed

        out_item = CapitalStructureItemOut(
            id=item.id,
            name=item.name,
            kind=effective_kind,
            type_code=getattr(item, "type_code", "") or "",
            card_kind=getattr(item, "card_kind", None),
            counterparty_id=getattr(item, "counterparty_id", None),
            currency_code=currency_code,
            value_rub_cents=magnitude,
            value_currency_cents=abs(value_currency_cents),
        )
        grouped.setdefault((effective_kind, group_code), []).append(out_item)

    if budget_net_delta != 0:
        budget_kind = "ASSET" if budget_net_delta > 0 else "LIABILITY"
        budget_magnitude = abs(int(budget_net_delta))
        grouped.setdefault((budget_kind, "budget_gap"), []).append(
            CapitalStructureItemOut(
                id=-1,
                name="Остатки бюджетов",
                kind=budget_kind,
                type_code="budget_gap",
                card_kind=None,
                counterparty_id=None,
                currency_code=base_currency,
                value_rub_cents=budget_magnitude,
                value_currency_cents=budget_magnitude,
            )
        )

    def build_side(kind: str) -> CapitalStructureSideOut:
        groups: list[CapitalStructureGroupOut] = []
        for (group_kind, group_code), group_items in grouped.items():
            if group_kind != kind:
                continue
            sorted_items = sorted(
                group_items,
                key=lambda it: (-(it.value_rub_cents or 0), it.name.casefold(), it.id),
            )
            total = sum(it.value_rub_cents or 0 for it in sorted_items)
            if total <= 0:
                continue
            groups.append(
                CapitalStructureGroupOut(
                    type_code=group_code,
                    kind=kind,
                    total_rub_cents=total,
                    items=sorted_items,
                )
            )
        groups.sort(key=lambda g: (-g.total_rub_cents, g.type_code))
        return CapitalStructureSideOut(
            total_rub_cents=sum(g.total_rub_cents for g in groups),
            groups=groups,
        )

    assets = build_side("ASSET")
    liabilities = build_side("LIABILITY")
    unvalued.sort(key=lambda it: (it.kind, it.name.casefold(), it.id))
    return CapitalStructureOut(
        date=report_date,
        assets=assets,
        liabilities=liabilities,
        net_rub_cents=assets.total_rub_cents - liabilities.total_rub_cents,
        base_currency=base_currency,
        unvalued_items=unvalued,
    )


@app.get("/reports/capital-structure", response_model=CapitalStructureOut)
def get_capital_structure_report(
    on_date: date_type | None = Query(default=None, alias="date"),
    include_fact: bool = Query(default=True, alias="fact"),
    include_planned: bool = Query(default=False, alias="planned"),
    include_overdue: bool = Query(default=False, alias="overdue"),
    include_budgets: bool = Query(default=False, alias="budgets"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Графический отчёт «Структура капитала — круговые диаграммы» на дату."""
    report_date = on_date or today_in_timezone(effective_timezone(user)).date()
    return build_capital_structure(
        db,
        user,
        report_date,
        include_fact=include_fact,
        include_planned=include_planned,
        include_overdue=include_overdue,
        include_budgets=include_budgets,
    )


def build_capital_change_factors(
    db: Session,
    user: User,
    date_from: date_type,
    date_to: date_type,
    selected_item_ids: set[int] | list[int] | None = None,
):
    """Отчёт «Факторы изменения капитала» между двумя датами."""
    if date_from > date_to:
        raise HTTPException(
            status_code=400,
            detail="Дата начала не может быть позже даты окончания.",
        )
    zone_name = effective_timezone(user)
    today = today_in_timezone(zone_name).date()
    base_currency = _user_base_currency(user)

    def base_rate_fn(rate_date: date_type, currency_code: str, session: Session) -> float | None:
        return _get_fx_rate_to_currency_for_date(
            rate_date, currency_code, base_currency, session
        )

    return build_capital_change_factors_impl(
        db,
        user,
        date_from,
        date_to,
        cost_history_fn=_build_item_cost_history,
        fx_rate_fn=base_rate_fn,
        today=today,
        selected_item_ids=selected_item_ids,
    )


@app.get(
    "/reports/capital-change-factors",
    response_model=CapitalChangeFactorsOut,
)
def get_capital_change_factors_report(
    date_from: date_type | None = Query(default=None),
    date_to: date_type | None = Query(default=None),
    item_ids: list[int] | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Отчёт «Факторы изменения капитала» — каскадная диаграмма Waterfall."""
    today = today_in_timezone(effective_timezone(user)).date()
    end_date = date_to or today
    start_date = date_from or end_date.replace(day=1)
    return build_capital_change_factors(
        db,
        user,
        start_date,
        end_date,
        selected_item_ids=item_ids,
    )


@app.get("/items/{item_id}/balance-checkpoints", response_model=list[BalanceCheckpointOut])
def list_item_balance_checkpoints(
    item_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    rows = (
        db.query(ItemBalanceCheckpoint)
        .filter(
            ItemBalanceCheckpoint.item_id == item_id,
            ItemBalanceCheckpoint.user_id == user.id,
        )
        .order_by(ItemBalanceCheckpoint.checkpoint_at.desc())
        .all()
    )
    return [_checkpoint_to_out(r, item, db) for r in rows]


@app.post("/items/{item_id}/balance-checkpoints", response_model=BalanceCheckpointOut)
def create_balance_checkpoint(
    item_id: int,
    payload: BalanceCheckpointCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    primary = (item.primary_value_kind or "BALANCE").upper()
    if primary != "BALANCE":
        raise HTTPException(status_code=400, detail="Balance checkpoints only for balance-type items")
    source = (payload.source or "MANUAL").upper()
    if source not in ("MANUAL", "IMPORTED", "AI"):
        source = "MANUAL"
    tz_name, moment = _checkpoint_zone_and_instant(payload.checkpoint_at, payload.timezone, user)
    row = ItemBalanceCheckpoint(
        user_id=user.id,
        item_id=item_id,
        checkpoint_at=moment,
        timezone=tz_name,
        stated_balance_cents=payload.stated_balance_cents,
        source=source,
    )
    db.add(row)
    from actualization import mark_item_actualized

    mark_item_actualized(item, moment)
    db.add(item)
    db.commit()
    db.refresh(row)
    return _checkpoint_to_out(row, item, db)


@app.patch("/items/{item_id}/balance-checkpoints/{checkpoint_id}", response_model=BalanceCheckpointOut)
def update_balance_checkpoint(
    item_id: int,
    checkpoint_id: int,
    payload: BalanceCheckpointUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    row = db.get(ItemBalanceCheckpoint, checkpoint_id)
    if not row or row.item_id != item_id or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Checkpoint not found")
    if payload.checkpoint_at is not None or payload.timezone is not None:
        tz_name, moment = _checkpoint_zone_and_instant(
            payload.checkpoint_at or row.checkpoint_at,
            payload.timezone or row.timezone,
            user,
        )
        row.checkpoint_at = moment
        row.timezone = tz_name
    if payload.stated_balance_cents is not None:
        row.stated_balance_cents = payload.stated_balance_cents
    if payload.source is not None:
        src = payload.source.upper()
        if src not in ("MANUAL", "IMPORTED", "AI"):
            src = "MANUAL"
        row.source = src
    from actualization import mark_item_actualized

    mark_item_actualized(item, row.checkpoint_at)
    db.add(item)
    db.commit()
    db.refresh(row)
    return _checkpoint_to_out(row, item, db)


@app.delete("/items/{item_id}/balance-checkpoints/{checkpoint_id}", status_code=204)
def delete_balance_checkpoint(
    item_id: int,
    checkpoint_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = (
        db.query(ItemBalanceCheckpoint)
        .filter(
            ItemBalanceCheckpoint.id == checkpoint_id,
            ItemBalanceCheckpoint.item_id == item_id,
            ItemBalanceCheckpoint.user_id == user.id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Checkpoint not found")
    db.delete(row)
    db.commit()
    return None


@app.get("/balance-checkpoints", response_model=list[BalanceCheckpointWithItemOut])
def list_balance_checkpoints_for_items(
    item_ids: str | None = None,
    include_closed: bool = False,
    include_archived: bool = False,
    date_from: date_type | None = None,
    date_to: date_type | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Список КТ по выбранным активам (для страницы транзакций). item_ids — comma-separated; пусто = все BALANCE-активы пользователя. date_from/date_to — фильтр по дате КТ (YYYY-MM-DD). include_closed/include_archived — для экспорта в бэкап."""
    if item_ids:
        id_list = [int(x.strip()) for x in item_ids.split(",") if x.strip()]
        if not id_list:
            return []
        items = db.query(Item).filter(Item.id.in_(id_list), Item.user_id == user.id).all()
        allowed_ids = {i.id for i in items}
    else:
        stmt = (
            db.query(Item)
            .filter(Item.user_id == user.id)
            .filter(or_(Item.primary_value_kind.is_(None), Item.primary_value_kind == "BALANCE"))
        )
        if not include_archived:
            stmt = stmt.where(Item.archived_at.is_(None))
        if not include_closed:
            stmt = stmt.where(Item.closed_at.is_(None))
        items = stmt.all()
        allowed_ids = {i.id for i in items}
    if not allowed_ids:
        return []
    q = (
        db.query(ItemBalanceCheckpoint)
        .filter(
            ItemBalanceCheckpoint.user_id == user.id,
            ItemBalanceCheckpoint.item_id.in_(allowed_ids),
        )
    )
    if date_from is not None:
        q = q.where(
            ItemBalanceCheckpoint.checkpoint_at >= datetime.combine(date_from, time.min, tzinfo=timezone.utc)
        )
    if date_to is not None:
        q = q.where(
            ItemBalanceCheckpoint.checkpoint_at <= datetime.combine(date_to, time.max, tzinfo=timezone.utc)
        )
    rows = q.order_by(ItemBalanceCheckpoint.checkpoint_at.asc()).all()
    items_by_id = {i.id: i for i in items}
    result = []
    for r in rows:
        item = items_by_id.get(r.item_id)
        if not item:
            continue
        out = _checkpoint_to_out(r, item, db)
        result.append(
            BalanceCheckpointWithItemOut(
                **out.model_dump(),
                item_id=item.id,
                item_name=item.name,
            )
        )
    return result


@app.get("/items/{item_id}/market-values", response_model=list[ItemMarketValueOut])
def list_item_market_values(
    item_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    rows = (
        db.query(ItemMarketValue)
        .filter(ItemMarketValue.item_id == item_id, ItemMarketValue.user_id == user.id)
        .order_by(ItemMarketValue.value_date.asc())
        .all()
    )
    return [_item_market_value_to_out(r, item, db) for r in rows]


@app.post("/items/{item_id}/market-values", response_model=ItemMarketValueOut)
def create_item_market_value(
    item_id: int,
    payload: ItemMarketValueCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    value_rub, value_currency_cents = _item_market_value_storage_from_payload(payload, item, db)
    existing = (
        db.query(ItemMarketValue)
        .filter(
            ItemMarketValue.item_id == item_id,
            ItemMarketValue.user_id == user.id,
            ItemMarketValue.value_date == payload.value_date,
        )
        .first()
    )
    if existing:
        existing.value_rub = value_rub
        existing.value_currency_cents = value_currency_cents
        from actualization import mark_item_actualized

        mark_item_actualized(item)
        db.add(item)
        db.commit()
        db.refresh(existing)
        return _item_market_value_to_out(existing, item, db)
    row = ItemMarketValue(
        user_id=user.id,
        item_id=item_id,
        value_date=payload.value_date,
        value_rub=value_rub,
        value_currency_cents=value_currency_cents,
    )
    db.add(row)
    from actualization import mark_item_actualized

    mark_item_actualized(item)
    db.add(item)
    db.commit()
    db.refresh(row)
    return _item_market_value_to_out(row, item, db)


@app.patch("/items/{item_id}/market-values/{mv_id}", response_model=ItemMarketValueOut)
def update_item_market_value(
    item_id: int,
    mv_id: int,
    payload: ItemMarketValueCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    value_rub, value_currency_cents = _item_market_value_storage_from_payload(payload, item, db)
    row = (
        db.query(ItemMarketValue)
        .filter(
            ItemMarketValue.id == mv_id,
            ItemMarketValue.item_id == item_id,
            ItemMarketValue.user_id == user.id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Market value record not found")
    row.value_date = payload.value_date
    row.value_rub = value_rub
    row.value_currency_cents = value_currency_cents
    from actualization import mark_item_actualized

    mark_item_actualized(item)
    db.add(item)
    db.commit()
    db.refresh(row)
    return _item_market_value_to_out(row, item, db)


@app.delete("/items/{item_id}/market-values/{mv_id}", status_code=204)
def delete_item_market_value(
    item_id: int,
    mv_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found")
    row = (
        db.query(ItemMarketValue)
        .filter(
            ItemMarketValue.id == mv_id,
            ItemMarketValue.item_id == item_id,
            ItemMarketValue.user_id == user.id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Market value record not found")
    db.delete(row)
    db.commit()
    return None


@app.get("/items/{item_id}/photo")
def get_item_photo(
    item_id: int,
    db: Session = Depends(get_db),
):
    item = db.get(Item, item_id)
    if not item or not item.photo_data:
        raise HTTPException(status_code=404, detail="Photo not found.")
    media_type = item.photo_mime or "application/octet-stream"
    # Браузерный HTTP-кэш; обновление фото идёт через ?t=photo_updated_at.
    return Response(
        content=item.photo_data,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"},
    )


@app.post("/items/{item_id}/photo", response_model=ItemOut)
async def upload_item_photo(
    item_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Item, item_id)
    if not item or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Item not found.")
    if item.archived_at is not None:
        raise HTTPException(status_code=400, detail="Cannot edit archived item.")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Файл не загружен.")
    if len(data) > MAX_ITEM_PHOTO_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Размер фотографии не должен превышать {MAX_ITEM_PHOTO_BYTES // (1024 * 1024)} МБ.",
        )

    try:
        image = Image.open(BytesIO(data))
        image.verify()
        image = Image.open(BytesIO(data))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Неверный формат изображения.") from exc

    if image.format not in ALLOWED_ITEM_PHOTO_FORMATS:
        raise HTTPException(status_code=400, detail="Недопустимый формат изображения.")

    width, height = image.size
    if width > MAX_ITEM_PHOTO_DIM or height > MAX_ITEM_PHOTO_DIM:
        raise HTTPException(
            status_code=400,
            detail=f"Разрешение фотографии не должно превышать {MAX_ITEM_PHOTO_DIM}px.",
        )

    item.photo_mime = _FORMAT_TO_MIME[image.format]
    item.photo_data = data
    item.photo_updated_at = func.now()
    db.commit()
    db.refresh(item)
    _apply_item_photo_url(item)
    return _item_out_for_user(db, user, item)


@app.get("/items/archived", response_model=list[ItemOut])
def list_archived_items(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):

    stmt = select(Item).where(
        Item.user_id == user.id,
        Item.archived_at.is_(None),
    )
    return db.scalars(stmt).all()
