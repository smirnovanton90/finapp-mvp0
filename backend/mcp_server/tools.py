"""MCP tool registrations for Finatic."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

from fastapi import HTTPException
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken
import base64

from mcp.server.fastmcp import FastMCP, Image
from mcp.types import ToolAnnotations

from config import settings
from db import SessionLocal
from mcp_server.auth import require_scope
from mcp_server import services
from mcp_server.images import OpenAIFile
from mcp_server.ui_widgets import (
    category_widget_meta,
    counterparty_widget_meta,
    goal_widget_meta,
    item_widget_meta,
    transaction_widget_meta,
)
from models import User


def _mcp_image(data: bytes, fmt: str) -> Image:
    f = (fmt or "png").lower()
    if f == "jpg":
        f = "jpeg"
    return Image(data=data, format=f)


def _image_data_url(data: bytes, mime: str) -> str:
    b64 = base64.b64encode(data).decode("ascii")
    return f"data:{mime};base64,{b64}"


def _thumbnail_jpeg(data: bytes, *, max_dim: int = 256, quality: int = 72) -> tuple[bytes, str]:
    """Compact thumbnail for widget structuredContent (avoids ChatGPT app timeouts)."""
    from io import BytesIO

    from PIL import Image as PilImage

    image = PilImage.open(BytesIO(data))
    image.load()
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
    w, h = image.size
    longest = max(w, h)
    if longest > max_dim:
        scale = max_dim / float(longest)
        image = image.resize(
            (max(1, int(w * scale)), max(1, int(h * scale))),
            PilImage.Resampling.LANCZOS,
        )
    out = BytesIO()
    image.save(out, format="JPEG", quality=quality, optimize=True)
    return out.getvalue(), "image/jpeg"


def _card_payload(
    card: dict[str, Any],
    *,
    include_image: bool,
    image_data: bytes | None = None,
) -> dict[str, Any]:
    """Plain dict → FastMCP structuredContent → window.openai.toolOutput in ChatGPT."""
    structured = dict(card)
    # Drop heavy URL fields from widget payload; thumbnail goes via data URL.
    structured.pop("photo_url", None)
    structured.pop("logo_url", None)
    if include_image and image_data:
        thumb, thumb_mime = _thumbnail_jpeg(image_data)
        data_url = _image_data_url(thumb, thumb_mime)
        structured["photo_data_url"] = data_url
        if card.get("entity_type") == "LEGAL":
            structured["logo_data_url"] = data_url
    return structured


def _counterparty_card_payload(
    card: dict[str, Any],
    *,
    include_image: bool,
    image_data: bytes | None = None,
) -> dict[str, Any]:
    return _card_payload(card, include_image=include_image, image_data=image_data)


def _parse_optional_date(value: str | None) -> date | None:
    if not value:
        return None
    return date.fromisoformat(value)


def _parse_optional_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value)


def _bulk_filters(
    *,
    comment_query: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    item_ids: list[int] | None = None,
    category_ids: list[int] | None = None,
    counterparty_ids: list[int] | None = None,
    direction: list[str] | None = None,
    status: list[str] | None = None,
    transaction_type: list[str] | None = None,
    sources: list[str] | None = None,
    exclude_sources: list[str] | None = None,
    include_deleted: bool | None = None,
    deleted_only: bool | None = None,
) -> dict[str, Any] | None:
    filters = {
        "comment_query": comment_query,
        "date_from": _parse_optional_date(date_from),
        "date_to": _parse_optional_date(date_to),
        "item_ids": item_ids,
        "category_ids": category_ids,
        "counterparty_ids": counterparty_ids,
        "direction": direction,
        "status": status,
        "transaction_type": transaction_type,
        "sources": sources,
        "exclude_sources": exclude_sources,
        "include_deleted": include_deleted,
        "deleted_only": deleted_only,
    }
    if not any(v is not None for v in filters.values()):
        return None
    return filters


def _mcp_error(exc: Exception) -> dict[str, Any]:
    if isinstance(exc, HTTPException):
        err = services._normalize_mcp_error(exc.detail)
        return {"ok": False, "status_code": exc.status_code, **err}
    return {"ok": False, **services._normalize_mcp_error(str(exc))}


def _access() -> AccessToken:
    from mcp_server.invoke import current_acting_user_id

    acting_user_id = current_acting_user_id()
    if acting_user_id is not None:
        return AccessToken(
            token="mcp-internal-chat",
            client_id="finatic-chat",
            scopes=["mcp:read", "mcp:write"],
            expires_at=None,
            subject=str(acting_user_id),
            claims={"internal_chat": True},
        )
    token = get_access_token()
    if token is not None and token.subject:
        return token
    # Optional no-auth mode (mcp_auth_disabled): act as configured MCP_DEV_USER_ID.
    if settings.mcp_auth_disabled:
        return AccessToken(
            token="mcp-no-auth",
            client_id="finatic-mcp",
            scopes=["mcp:read", "mcp:write"],
            expires_at=None,
            subject=str(settings.mcp_dev_user_id),
            claims={"mcp_auth_disabled": True},
        )
    raise PermissionError("Unauthorized: OAuth or PAT Bearer token required")


def register_tools(mcp: FastMCP) -> None:
    @mcp.tool(
        name="get_items",
        description=(
            "List user assets and liabilities with full valuation attributes — "
            "cash accounts, cards, deposits, brokerage cash, property, cars, valuables, "
            "other assets (other_asset/business_share/…), loans, settlements, MOEX/crypto. "
            "For search by name pass query (matches name, synonyms, type_label, institution). "
            "Answer search/overview in text or a markdown table — do NOT call get_item "
            "for every row. Call get_item only for 1–3 specific cards to show in UI. "
            "Use item id in create_transactions / get_item. Field units: "
            "current_balance_minor = balance in minor units of currency_code "
            "(kopecks for RUB, cents for USD/TRY/etc); "
            "current_value_rub = same balance converted to RUB kopecks via FX; "
            "latest_market_value_rub / acquisition_rub / invested_rub / "
            "primary_value_rub = valuation fields in RUB kopecks; "
            "primary_value_kind = BALANCE|MARKET|ACQUISITION|INVESTED "
            "(what the UI treats as main value); "
            "primary_value_known / market_value_known / acquisition_known flags; "
            "fx_rate_to_rub = RUB per 1 unit of currency_code; "
            "fx_rate_at = ISO date of that FX rate; "
            "institution_name = bank or broker when known; "
            "synonyms = alternate names for statement matching; "
            "type_code, type_label, kind (ASSET|LIABILITY); "
            "role = cash_account|settlement|credit_liability|liability|instrument|other; "
            "is_instrument = true for MOEX/crypto positions (also lots/units/face_value). "
            "For property/valuables/other assets use primary_value_rub / "
            "latest_market_value_rub, not only current_balance_minor (often 0). "
            "Use *_major fields (or /100) when speaking to the user."
        ),
    )
    def get_items(
        include_closed: bool = False, query: str | None = None
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            return {
                "items": services.get_items(
                    db, user, include_closed=include_closed, query=query
                )
            }
        except Exception as exc:  # noqa: BLE001
            return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_categories",
        description=(
            "List the user's category tree (id, name, scope, synonyms, children). "
            "Use category_id when creating income/expense. Disabled categories are omitted."
        ),
    )
    def get_categories() -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            return {"categories": services.get_categories(db, user)}
        except Exception as exc:  # noqa: BLE001
            return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_counterparties",
        description=(
            "Search counterparties by name/INN. Returns id, names, has_photo/has_logo, "
            "photo_url/logo_url. To show the picture in chat, call get_counterparty "
            "(include_image=true) or get_entity_image — do not rely on photo_url alone."
        ),
    )
    def get_counterparties(query: str | None = None, limit: int = 50) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            return {
                "counterparties": services.get_counterparties(
                    db, user, query=query, limit=limit
                )
            }
        except Exception as exc:  # noqa: BLE001
            return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_counterparty",
        description=(
            "Get one counterparty card by id and render the Finatic UI widget in ChatGPT. "
            "With include_image=true (default), includes a photo/logo thumbnail data URL "
            "for the widget (do not rely on external photo_url)."
        ),
        meta=counterparty_widget_meta(),
        annotations=ToolAnnotations(
            readOnlyHint=True,
            destructiveHint=False,
            openWorldHint=False,
        ),
    )
    def get_counterparty(
        counterparty_id: int, include_image: bool = True
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                card = services.get_counterparty(db, user, counterparty_id)
                image_data = None
                if include_image and (card.get("has_photo") or card.get("has_logo")):
                    image_data, _fmt, _mime = services.get_entity_image_bytes(
                        db, user, entity_type="counterparty", entity_id=counterparty_id
                    )
                return _counterparty_card_payload(
                    card,
                    include_image=bool(image_data),
                    image_data=image_data,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_entity_image",
        description=(
            "Return the stored image for counterparty | category | item | plan as an MCP image "
            "(inline in chat). Prefer this over opening photo_url."
        ),
        structured_output=False,
    )
    def get_entity_image(
        entity_type: Literal["counterparty", "category", "item", "plan"],
        entity_id: int,
    ) -> Any:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                data, fmt, mime = services.get_entity_image_bytes(
                    db, user, entity_type=entity_type, entity_id=entity_id
                )
                meta = {
                    "ok": True,
                    "entity_type": entity_type,
                    "entity_id": entity_id,
                    "mime_type": mime,
                    "bytes": len(data),
                }
                return [meta, _mcp_image(data, fmt)]
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_item",
        description=(
            "Get ONE asset/account/liability by id and render its Finatic UI card. "
            "Use only after you already know the id (from get_items) and want to show "
            "that specific card — typically one match, never a loop over the whole list. "
            "With include_image=true (default), embeds a photo thumbnail when available."
        ),
        meta=item_widget_meta(),
        annotations=ToolAnnotations(
            readOnlyHint=True,
            destructiveHint=False,
            openWorldHint=False,
        ),
    )
    def get_item(item_id: int, include_image: bool = True) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                card = services.get_item(db, user, item_id)
                image_data = None
                if include_image and card.get("has_photo"):
                    image_data, _fmt, _mime = services.get_entity_image_bytes(
                        db, user, entity_type="item", entity_id=item_id
                    )
                return _card_payload(
                    card, include_image=bool(image_data), image_data=image_data
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_category",
        description=(
            "Get one category card by id and render the Finatic UI widget in ChatGPT. "
            "With include_image=true (default), embeds category photo thumbnail when available."
        ),
        meta=category_widget_meta(),
        annotations=ToolAnnotations(
            readOnlyHint=True,
            destructiveHint=False,
            openWorldHint=False,
        ),
    )
    def get_category(category_id: int, include_image: bool = True) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                card = services.get_category(db, user, category_id)
                image_data = None
                if include_image and card.get("has_photo"):
                    image_data, _fmt, _mime = services.get_entity_image_bytes(
                        db, user, entity_type="category", entity_id=category_id
                    )
                return _card_payload(
                    card, include_image=bool(image_data), image_data=image_data
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_goals",
        description=(
            "List user budgets (id, name, period, category_id, amount_rub). "
            "Use before update_goal / delete_goal. For a UI card call get_goal."
        ),
    )
    def get_goals(include_deleted: bool = False) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            return {"goals": services.get_goals(db, user, include_deleted=include_deleted)}
        finally:
            db.close()

    @mcp.tool(
        name="get_plans",
        description=(
            "List user Plans (named containers for PLANNED/ACTUAL txs: rent, salary, mortgage). "
            "Returns id, name, direction (INCOME|EXPENSE), comment, counts and amounts. "
            "If the user/message mentions plan_id — call get_plan(plan_id) first; do NOT invent "
            "that the plan is missing without checking. To add txs to an existing plan use "
            "create_transactions with plan_id set (transaction_type=PLANNED). "
            "Only create_plan_with_transactions when the user wants a brand-new plan."
        ),
    )
    def get_plans(
        include_deleted: bool = False,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            return {
                "plans": services.get_plans(
                    db,
                    user,
                    include_deleted=include_deleted,
                )
            }
        finally:
            db.close()

    @mcp.tool(
        name="get_plan",
        description=(
            "Get one Plan by id (name, direction, metrics). "
            "Always use this when the user message contains plan_id=N — the plan already exists. "
            "Then add PLANNED rows via create_transactions with that plan_id. "
            "Do not create a duplicate plan."
        ),
    )
    def get_plan(plan_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return {"ok": True, "plan": services.get_plan(db, user, plan_id)}
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_goal",
        description=(
            "Get one budget card by id and render the Finatic UI widget (progress for current period). "
            "With include_image=true (default), embeds the linked category photo when available."
        ),
        meta=goal_widget_meta(),
        annotations=ToolAnnotations(
            readOnlyHint=True,
            destructiveHint=False,
            openWorldHint=False,
        ),
    )
    def get_goal(goal_id: int, include_image: bool = True) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                card = services.get_goal(db, user, goal_id)
                image_data = None
                if include_image and card.get("has_photo") and card.get("category_id"):
                    image_data, _fmt, _mime = services.get_entity_image_bytes(
                        db,
                        user,
                        entity_type="category",
                        entity_id=int(card["category_id"]),
                    )
                return _card_payload(
                    card, include_image=bool(image_data), image_data=image_data
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_transaction",
        description=(
            "Get one transaction card by id (including soft-deleted) and render the Finatic UI widget. "
            "deleted_at is set when the tx is in the recycle bin; restore with restore_transaction. "
            "With include_image=true (default), embeds category photo thumbnail when available."
        ),
        meta=transaction_widget_meta(),
        annotations=ToolAnnotations(
            readOnlyHint=True,
            destructiveHint=False,
            openWorldHint=False,
        ),
    )
    def get_transaction(
        transaction_id: int, include_image: bool = True
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                card = services.get_transaction(db, user, transaction_id)
                return services.enrich_transaction_card_images(
                    db, user, card, include_image=include_image
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="search_transactions",
        description=(
            "Search existing transactions (recent first by transaction_date). "
            "Hard max limit=100. Response.count is page size; response.total_matching is the "
            "full DB count for the filters (use this or get_transaction_stats for totals). "
            "Parameters: limit, date_from, date_to (YYYY-MM-DD), item_ids, "
            "category_ids, counterparty_ids, comment_query, direction (INCOME|EXPENSE|TRANSFER), "
            "status (CONFIRMED|UNCONFIRMED|REALIZED|SKIPPED), transaction_type (ACTUAL|PLANNED), "
            "sources (include only these source codes), exclude_sources (omit these). "
            "For income/expense analytics exclude system bookkeeping with "
            "exclude_sources=['AUTO_ITEM_OPENING','AUTO_ITEM_CLOSING','AUTO_ITEM_COMMISSION'] "
            "(AUTO_ITEM_OPENING is opening balance, not earned cash). "
            "Other sources: MANUAL, TBANK_IMPORT, AI_MCP_IMPORT. "
            "For habits use transaction_type=['ACTUAL'] and status=['CONFIRMED']. "
            "When checking whether AI/T-Bank rows were already saved, omit status or pass "
            "status=['UNCONFIRMED','CONFIRMED']: UNCONFIRMED rows already exist in the DB. "
            "include_deleted=true also returns soft-deleted txs (deleted_at set). "
            "deleted_only=true returns only the recycle bin. Default hides deleted. "
            "amount_minor is minor units of currency_code (kopecks/cents). "
            "Response includes ids plus *_name / category_path / currency_code / source / deleted_at."
        ),
    )
    def search_transactions(
        limit: int = 30,
        comment_query: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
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
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            parsed_from = date.fromisoformat(date_from) if date_from else None
            parsed_to = date.fromisoformat(date_to) if date_to else None
            return services.search_transactions(
                db,
                user,
                limit=limit,
                comment_query=comment_query,
                date_from=parsed_from,
                date_to=parsed_to,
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
        finally:
            db.close()

    @mcp.tool(
        name="get_transaction_stats",
        description=(
            "Aggregate transaction statistics in the database without downloading rows. "
            "Returns total count, by_direction / by_status / by_transaction_type / by_source, "
            "by_currency sums (amount_minor never mixed across currencies), top_categories, "
            "date_min/date_max. Same filters as search_transactions: date_from, date_to, "
            "item_ids, category_ids, counterparty_ids, comment_query, direction, status, "
            "transaction_type, sources, exclude_sources, include_deleted, deleted_only. "
            "For P&L without opening balances use "
            "exclude_sources=['AUTO_ITEM_OPENING','AUTO_ITEM_CLOSING','AUTO_ITEM_COMMISSION']. "
            "Prefer this over paging search when you only need counts."
        ),
    )
    def get_transaction_stats(
        comment_query: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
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
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            parsed_from = date.fromisoformat(date_from) if date_from else None
            parsed_to = date.fromisoformat(date_to) if date_to else None
            return services.get_transaction_stats(
                db,
                user,
                comment_query=comment_query,
                date_from=parsed_from,
                date_to=parsed_to,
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
        finally:
            db.close()

    @mcp.tool(
        name="get_user_context",
        description=(
            "Compact personal context for import: accounts, assets, categories, recent examples, "
            "and Finatic accounting rules. Call this before creating transactions from a statement."
        ),
    )
    def get_user_context() -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            return services.get_user_context(db, user)
        finally:
            db.close()

    @mcp.tool(
        name="set_base_currency",
        description=(
            "Set the user's base display currency. Pass currency_code as a 3-letter ISO code "
            "(RUB, USD, EUR, CNY, KZT, ...). Balances, capital, reports, plans and budgets are "
            "converted to this currency on the fly; source items and transactions keep their "
            "native currencies. Use when the user asks to change the display/base currency "
            "or chooses it during onboarding."
        ),
    )
    def set_base_currency(currency_code: str) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_base_currency_mcp(db, user, currency_code)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="set_accounting_start_date",
        description=(
            "Move the accounting start date earlier. "
            "Pass accounting_start_date as YYYY-MM-DD. "
            "The date cannot be later than today or later than the current start. "
            "Also moves open_date back for active accounts opened on the previous start day. "
            "Creating a transaction earlier than the current start already moves this date; "
            "call this tool only when you need the start moved without creating an operation."
        ),
    )
    def set_accounting_start_date(accounting_start_date: str) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_accounting_start_date_mcp(
                    db, user, accounting_start_date
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_transactions",
        description=(
            "Create one or more transactions with status UNCONFIRMED (import UX). "
            "transaction_type: ACTUAL (default, statement/fact) or PLANNED (future payment). "
            "Each item needs resolved IDs: primary_item_id, category_id (scope must match "
            "direction: INCOME/BOTH or EXPENSE/BOTH), counterparty_id or counterparty_item_id "
            "for TRANSFER, amount in minor units (integer kopecks/cents: 100 RUB = 10000, "
            "2.12 USD = 212 — never send major units with decimals and never multiply by 100), "
            "direction, transaction_date (ISO-8601). "
            "Optional parts=[{amount, category_id, comment?}] splits an ACTUAL or PLANNED parent "
            "by category and attaches the parts to it (receipt: parent.comment=store; "
            "part.comment=items; part amounts are also integer minor units). "
            "Sum of parts must not exceed the parent amount. "
            "related_item_id and asset_link_type work on both ACTUAL and PLANNED "
            "(ASSET_EXPENSE = расход по активу, also ASSET_PURCHASE, ASSET_INVESTMENT, "
            "ASSET_SALE, ASSET_INCOME). "
            "Also supports plan_id, is_split_parent, "
            "parent_transaction_id, realizes_planned_id (ACTUAL only: 1:1 link to a PLANNED id; "
            "marks that planned REALIZED). Prefer link_actual_to_planned for existing txs. "
            "For a new named plan with many PLANNED rows prefer create_plan_with_transactions. "
            "Created rows are already saved as UNCONFIRMED: never say they were not recorded, "
            "and do not recreate them — check search_transactions first and offer "
            "confirm_transactions with returned ids. "
            "If created=0 or ok:false, nothing was saved: never claim success; fix the payload and retry. "
            "Do not invent IDs — resolve via get_* / get_user_context first."
        ),
    )
    def create_transactions(transactions: list[dict[str, Any]]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        if not transactions:
            return {"created": 0, "total": 0, "results": [], "error": "transactions list is empty"}
        if len(transactions) > 200:
            return {
                "created": 0,
                "total": len(transactions),
                "results": [],
                "error": "Batch too large; max 200 transactions per call",
            }
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            return services.create_transactions_batch(db, user, transactions)
        finally:
            db.close()

    @mcp.tool(
        name="create_plan_with_transactions",
        description=(
            "Create a NEW Plan and attach transactions — only when the user wants a brand-new plan. "
            "If message already has plan_id=N, call get_plan(N) and add txs with create_transactions "
            "(plan_id=N, transaction_type=PLANNED) instead of creating another plan. "
            "plan={name, direction?, comment?, source?} "
            "(direction=INCOME|EXPENSE, defaults from tx majority or EXPENSE; source defaults to AI). "
            "transactions=[] of PLANNED (preferred) or ACTUAL rows with primary_item_id, "
            "amount (integer minor units: 100 RUB = 10000, 2.12 USD = 212; never multiply by 100), "
            "direction, transaction_date, category_id for INCOME/EXPENSE, etc. "
            "Optional parts=[{amount, category_id, comment?}] on a row splits that PLANNED or ACTUAL "
            "into category parts attached to the parent (sum must not exceed the row amount; "
            "part amounts are also integer minor units). "
            "Example: rent every 1st — one plan 'Аренда' direction=EXPENSE + N monthly PLANNED expenses. "
            "Salary — plan direction=INCOME + PLANNED incomes. "
            "Mortgage schedule photo — one plan + one PLANNED per installment. "
            "Resolve item/category IDs first via get_* tools."
        ),
    )
    def create_plan_with_transactions(
        plan: dict[str, Any],
        transactions: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_plan_with_transactions_mcp(
                    db, user, plan, transactions or []
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_plan",
        description=(
            "Create an empty Plan (named container for PLANNED/ACTUAL txs) without transactions. "
            "payload={name, direction?=INCOME|EXPENSE, comment?}. source defaults to AI. "
            "Prefer create_plan_with_transactions when creating a plan together with PLANNED rows. "
            "To add txs later: create_transactions with plan_id, or attach_transactions_to_plan."
        ),
    )
    def create_plan(payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_plan_mcp(db, user, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_plan",
        description=(
            "Update a Plan: name, comment, and/or direction (INCOME|EXPENSE). "
            "payload={name?, comment?, direction?}. Does not change transactions."
        ),
    )
    def update_plan(plan_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_plan_mcp(db, user, plan_id, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_plan",
        description=(
            "Soft-delete a Plan. soft_delete_planned=true (default) also soft-deletes "
            "open PLANNED transactions under the plan (keeps REALIZED and SKIPPED); "
            "set false to keep them. "
            "ACTUAL txs stay; their plan_id remains but the plan is marked deleted."
        ),
    )
    def delete_plan(
        plan_id: int,
        soft_delete_planned: bool = True,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_plan_mcp(
                    db,
                    user,
                    plan_id,
                    soft_delete_planned=soft_delete_planned,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="attach_transactions_to_plan",
        description=(
            "Attach existing transactions to a Plan (set plan_id). "
            "transaction_ids=[...]. INCOME/EXPENSE must match plan.direction; "
            "TRANSFER is allowed on any plan. Split children are attached with the parent. "
            "Prefer create_transactions with plan_id for brand-new PLANNED rows."
        ),
    )
    def attach_transactions_to_plan(
        plan_id: int,
        transaction_ids: list[int],
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.attach_transactions_to_plan_mcp(
                    db, user, plan_id, transaction_ids
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="split_transaction",
        description=(
            "Split an existing ACTUAL or PLANNED transaction into category parts attached to it. "
            "parts=[{amount|amount_rub, category_id, comment?}] with amounts in integer minor units "
            "(100 RUB = 10000, 2.12 USD = 212; never multiply by 100). "
            "Sum of parts must not exceed parent amount. "
            "PLANNED parts stay PLANNED and keep the parent's plan."
        ),
    )
    def split_transaction(tx_id: int, parts: list[dict[str, Any]]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.split_transaction_mcp(db, user, tx_id, parts)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_debt_transaction",
        description=(
            "Create a debt / взаиморасчёты TRANSFER like the app Debts wizard. "
            "debt_direction: I_PAID (you paid / lent) or THEY_PAID (they paid / you borrowed). "
            "Requires counterparty_id, primary_item_id (cash account), amount in integer minor units "
            "(100 RUB = 10000, 2.12 USD = 212; never multiply by 100), transaction_date, "
            "and xor counterparty_settlements_item_id | new_settlement_name. "
            "Creates UNCONFIRMED with source AI_MCP_IMPORT."
        ),
    )
    def create_debt_transaction(payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_debt_transaction_mcp(db, user, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_they_paid_for_me",
        description=(
            "Create «someone paid for me»: EXPENSE from взаиморасчёты of who_paid to where_paid. "
            "Requires who_paid_counterparty_id, where_paid_counterparty_id, amount in integer minor "
            "units (100 RUB = 10000, 2.12 USD = 212; never multiply by 100), and xor "
            "counterparty_settlements_item_id | new_settlement_name. Optional category_id, comment."
        ),
    )
    def create_they_paid_for_me(payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_they_paid_for_me_mcp(db, user, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_loan_repayment",
        description=(
            "Create a credit/loan/mortgage repayment like the app button «Погашение кредитов». "
            "One parent EXPENSE for the full payment, plus a child EXPENSE for interest "
            "(linked to the liability) and a child TRANSFER of principal onto the liability. "
            "Use this for ACTUAL and for PLANNED schedules. parts[] cannot do this: split parts "
            "keep the parent direction and cannot be a transfer. "
            "Args: pay_from_item_id (cash account), liability_item_id (loan/mortgage), "
            "total_amount and interest_amount in minor units, category_id, transaction_date (ISO). "
            "transaction_type=PLANNED (default ACTUAL) and optional plan_id attach the parent, "
            "interest expense and principal transfer to a plan. "
            "Optional expense_related_item_id links the payment and the interest to another asset "
            "(for example a car) with expense_asset_link_type=ASSET_EXPENSE (default), "
            "ASSET_PURCHASE or ASSET_INVESTMENT. Works for ACTUAL and PLANNED. "
            "Without it, interest stays an expense on the liability. "
            "Same currency required. Principal = total - interest. "
            "Returns parent_id, interest_id, principal_id."
        ),
    )
    def create_loan_repayment(
        pay_from_item_id: int,
        liability_item_id: int,
        total_amount: int,
        interest_amount: int,
        transaction_date: str,
        category_id: int | None = None,
        comment: str | None = None,
        timezone: str | None = None,
        transaction_type: str = "ACTUAL",
        plan_id: int | None = None,
        expense_related_item_id: int | None = None,
        expense_asset_link_type: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_loan_repayment_mcp(
                    db,
                    user,
                    pay_from_item_id=pay_from_item_id,
                    liability_item_id=liability_item_id,
                    total_amount=total_amount,
                    interest_amount=interest_amount,
                    category_id=category_id,
                    transaction_date=datetime.fromisoformat(transaction_date),
                    comment=comment,
                    timezone=timezone,
                    transaction_type=transaction_type,
                    plan_id=plan_id,
                    expense_related_item_id=expense_related_item_id,
                    expense_asset_link_type=expense_asset_link_type,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="confirm_transactions",
        description=(
            "Set transaction status (default CONFIRMED). Pass ids after create_transactions, "
            "or filters (same as search_transactions). With filters only, apply defaults to false "
            "(preview matched/sample); set apply=true to write. Max 200. "
            "Only say rows are confirmed when the result has updated>0; updated=0 means nothing changed."
        ),
    )
    def confirm_transactions(
        ids: list[int] | None = None,
        status: str = "CONFIRMED",
        apply: bool | None = None,
        comment_query: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        item_ids: list[int] | None = None,
        category_ids: list[int] | None = None,
        counterparty_ids: list[int] | None = None,
        direction: list[str] | None = None,
        status_filter: list[str] | None = None,
        transaction_type: list[str] | None = None,
        sources: list[str] | None = None,
        exclude_sources: list[str] | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.confirm_transactions_batch(
                    db,
                    user,
                    ids=ids,
                    filters=_bulk_filters(
                        comment_query=comment_query,
                        date_from=date_from,
                        date_to=date_to,
                        item_ids=item_ids,
                        category_ids=category_ids,
                        counterparty_ids=counterparty_ids,
                        direction=direction,
                        status=status_filter,
                        transaction_type=transaction_type,
                        sources=sources,
                        exclude_sources=exclude_sources,
                    ),
                    status=status,
                    apply=apply,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_transaction",
        description=(
            "Update one transaction by id with a partial patch "
            "(comment, category_id, amounts in integer minor units — same as create_transactions, "
            "never multiply by 100 — accounts, direction, dates, asset_link_type, status, "
            "plan_id, realizes_planned_id, …). "
            "To link plan↔fact prefer link_actual_to_planned / unlink_actual_from_planned. "
            "Uses the same validation as the app edit form."
        ),
    )
    def update_transaction(tx_id: int, patch: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_transaction_partial(db, user, tx_id, patch or {})
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="link_actual_to_planned",
        description=(
            "Link an existing ACTUAL transaction to an existing PLANNED one (plan↔fact, 1:1). "
            "Sets actual.realizes_planned_id=planned_id and marks the planned REALIZED. "
            "If the actual already linked another planned, that previous planned is un-realized. "
            "A planned can have only one realizing actual. "
            "Use when the user asks to связа/match/закрыть плановую фактической. "
            "Resolve ids via search_transactions / get_transaction first "
            "(filter transaction_type ACTUAL vs PLANNED)."
        ),
    )
    def link_actual_to_planned(actual_id: int, planned_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.link_actual_to_planned_mcp(
                    db, user, actual_id=actual_id, planned_id=planned_id
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="unlink_actual_from_planned",
        description=(
            "Remove the plan↔fact link (1:1). Pass actual_id and/or planned_id "
            "(if only planned_id, finds its realizing ACTUAL). "
            "Clears realizes_planned_id and sets the planned back to UNCONFIRMED."
        ),
    )
    def unlink_actual_from_planned(
        actual_id: int | None = None,
        planned_id: int | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.unlink_actual_from_planned_mcp(
                    db, user, actual_id=actual_id, planned_id=planned_id
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="skip_planned_transaction",
        description=(
            "Close a PLANNED transaction without creating/linking an ACTUAL (status=SKIPPED). "
            "Use when the user cancelled the payment / decided not to pay / close plan with zero fact. "
            "The planned amount stays in plan-fact reports; fact stays 0; it leaves open/overdue lists. "
            "Do NOT soft-delete and do NOT create a zero-amount ACTUAL. "
            "Resolve planned_id via search_transactions (transaction_type=PLANNED) / get_transaction."
        ),
    )
    def skip_planned_transaction(planned_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.skip_planned_transaction_mcp(
                    db, user, planned_id=planned_id
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="unskip_planned_transaction",
        description=(
            "Re-open a SKIPPED planned transaction (back to UNCONFIRMED). "
            "Use when the user wants to restore a cancelled/skipped planned payment into the open schedule."
        ),
    )
    def unskip_planned_transaction(planned_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.unskip_planned_transaction_mcp(
                    db, user, planned_id=planned_id
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_transactions",
        description=(
            "Bulk-safe update by ids or search filters. Allowed patch: comment, "
            "comment_find+comment_replace (substring), category_id, counterparty_id, status. "
            "For amount/account changes use update_transaction. "
            "Filters without ids: apply defaults false (preview); set apply=true to write. Max 200."
        ),
    )
    def update_transactions(
        patch: dict[str, Any],
        ids: list[int] | None = None,
        apply: bool | None = None,
        comment_query: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        item_ids: list[int] | None = None,
        category_ids: list[int] | None = None,
        counterparty_ids: list[int] | None = None,
        direction: list[str] | None = None,
        status: list[str] | None = None,
        transaction_type: list[str] | None = None,
        sources: list[str] | None = None,
        exclude_sources: list[str] | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_transactions_batch(
                    db,
                    user,
                    ids=ids,
                    filters=_bulk_filters(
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
                    ),
                    patch=patch or {},
                    apply=apply,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_transaction",
        description="Soft-delete one transaction by id (rolls back ACTUAL balances; handles split parents).",
    )
    def delete_transaction(tx_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_transactions_batch(db, user, ids=[tx_id], apply=True)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_transactions",
        description=(
            "Soft-delete many transactions by ids or search filters. "
            "Filters without ids: apply defaults false (preview); set apply=true to delete. Max 200."
        ),
    )
    def delete_transactions(
        ids: list[int] | None = None,
        apply: bool | None = None,
        comment_query: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        item_ids: list[int] | None = None,
        category_ids: list[int] | None = None,
        counterparty_ids: list[int] | None = None,
        direction: list[str] | None = None,
        status: list[str] | None = None,
        transaction_type: list[str] | None = None,
        sources: list[str] | None = None,
        exclude_sources: list[str] | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_transactions_batch(
                    db,
                    user,
                    ids=ids,
                    filters=_bulk_filters(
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
                    ),
                    apply=apply,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="restore_transaction",
        description=(
            "Restore one soft-deleted transaction by id (clears deleted_at, re-applies ACTUAL "
            "balances if the date has occurred). Split parents also restore their deleted parts. "
            "No-op if the transaction is already active."
        ),
    )
    def restore_transaction(tx_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.restore_transaction_mcp(db, user, tx_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="restore_transactions",
        description=(
            "Restore many soft-deleted transactions by ids or search filters. "
            "Filter search is recycle-bin only (deleted_only). "
            "Filters without ids: apply defaults false (preview); set apply=true to restore. Max 200."
        ),
    )
    def restore_transactions(
        ids: list[int] | None = None,
        apply: bool | None = None,
        comment_query: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        item_ids: list[int] | None = None,
        category_ids: list[int] | None = None,
        counterparty_ids: list[int] | None = None,
        direction: list[str] | None = None,
        status: list[str] | None = None,
        transaction_type: list[str] | None = None,
        sources: list[str] | None = None,
        exclude_sources: list[str] | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.restore_transactions_batch(
                    db,
                    user,
                    ids=ids,
                    filters=_bulk_filters(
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
                        deleted_only=True,
                    ),
                    apply=apply,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_counterparty",
        description=(
            "Create a user-owned counterparty. "
            "entity_type: LEGAL (organization: name required; optional is_bank, synonyms) "
            "or PERSON (person: first_name+last_name and/or name). "
            "Optional synonyms[] (may include former INN / alternate names). "
            "Optional logo_base64 (LEGAL) or photo_base64 (PERSON): "
            "PNG/JPEG/WebP base64 or data URL, max 2MB and 1024px. "
            "Use returned id in create_transactions / create_debt_transaction."
        ),
    )
    def create_counterparty(payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_counterparty_mcp(db, user, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_category",
        description=(
            "Create a user-owned category. Requires name and scope: INCOME | EXPENSE | BOTH. "
            "Optional parent_id (must be visible; scope must match parent unless parent is BOTH), "
            "icon_name, synonyms[], photo_base64 (PNG/JPEG/WebP base64 or data URL, max 2MB/1024px). "
            "Use returned id in create_transactions / create_goal."
        ),
    )
    def create_category(payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_category_mcp(db, user, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_goal",
        description=(
            "Create a budget (expense or income limit). Requires name, period (MONTHLY|WEEKLY|YEARLY|CUSTOM), "
            "category_id (EXPENSE, INCOME or BOTH), amount_rub in minor units (>=0), "
            "currency_code (3-letter ISO code; defaults to user's base currency). "
            "For CUSTOM also custom_start_date and custom_end_date (YYYY-MM-DD)."
        ),
    )
    def create_goal(payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_goal_mcp(db, user, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_item",
        description=(
            "Create an account, asset or liability (Item). "
            "Required: kind (ASSET|LIABILITY), type_code, name, open_date (YYYY-MM-DD), "
            "initial_balance_minor (minor units of currency_code; default currency RUB). "
            "Common type_code: bank_account, bank_card, deposit, cash, e_wallet, brokerage, "
            "consumer_loan, mortgage, car_loan, counterparty_settlements, car, air_transport, "
            "real_estate, etc. "
            "Optional: counterparty_id (bank/broker), account_last7, interest_rate, "
            "credit_limit, synonyms, instrument fields for MOEX/crypto. "
            "For counterparty_settlements: counterparty_id required. "
            "Optional photo_base64 (PNG/JPEG/WebP base64 or data URL, max 2MB/1024px). "
            "Optional actualization_frequency: DAILY, WEEKLY, MONTHLY, SEMIANNUAL, YEARLY or NEVER (default MONTHLY). "
            "Do not invent type_code or counterparty_id — resolve via get_items / get_counterparties."
        ),
    )
    def create_item(payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_item_mcp(db, user, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_counterparty",
        description=(
            "Update a user-owned counterparty (same fields as create_counterparty). "
            "Optional logo_base64 (LEGAL) / photo_base64 (PERSON) replaces the image. "
            "Default/global counterparties cannot be edited."
        ),
    )
    def update_counterparty(counterparty_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_counterparty_mcp(db, user, counterparty_id, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_counterparty",
        description="Soft-delete a user-owned counterparty.",
    )
    def delete_counterparty(counterparty_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_counterparty_mcp(db, user, counterparty_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_category",
        description=(
            "Update category fields available in the app: scope, enabled (visibility), "
            "icon_name, synonyms (replace), add_synonyms, and/or photo_base64. "
            "There is no rename API — create a new category if the name must change. "
            "Global categories: visibility/icon/synonyms only (not scope/delete/photo)."
        ),
    )
    def update_category(
        category_id: int,
        scope: str | None = None,
        enabled: bool | None = None,
        cascade_visibility: bool = True,
        icon_name: str | None = None,
        synonyms: list[str] | None = None,
        add_synonyms: list[str] | None = None,
        photo_base64: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_category_mcp(
                    db,
                    user,
                    category_id,
                    scope=scope,
                    enabled=enabled,
                    cascade_visibility=cascade_visibility,
                    icon_name=icon_name,
                    synonyms=synonyms,
                    add_synonyms=add_synonyms,
                    photo_base64=photo_base64,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_category",
        description=(
            "Archive (soft-delete) a user-owned category. "
            "cascade=true (default) archives descendants; cascade=false reparents children."
        ),
    )
    def delete_category(category_id: int, cascade: bool = True) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_category_mcp(db, user, category_id, cascade=cascade)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_goal",
        description=(
            "Update a budget. Payload same as create_goal: name, period, category_id, "
            "amount_rub, currency_code; CUSTOM needs custom_start_date/custom_end_date."
        ),
    )
    def update_goal(goal_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_goal_mcp(db, user, goal_id, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_goal",
        description="Soft-delete a budget.",
    )
    def delete_goal(goal_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_goal_mcp(db, user, goal_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_plan_snapshots",
        description=(
            "List plan snapshots (immutable slices of plans/PLANNED/budgets). "
            "Use before delete_plan_snapshot. Optional reason filter: "
            "period_start | on_change | manual."
        ),
    )
    def get_plan_snapshots(
        reason: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return {
                    "snapshots": services.get_plan_snapshots(
                        db, user, reason=reason, limit=limit
                    )
                }
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_plan_snapshot",
        description=(
            "Get one plan snapshot by id (label, comment, as_of, summary counts). "
            "Not a Plan — use get_plan for payment plans."
        ),
    )
    def get_plan_snapshot(snapshot_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.get_plan_snapshot_mcp(db, user, snapshot_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_plan_snapshot",
        description=(
            "Soft-delete a plan snapshot by id. "
            "List ids with get_plan_snapshots first. Irreversible from the app UI."
        ),
    )
    def delete_plan_snapshot(snapshot_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_plan_snapshot_mcp(db, user, snapshot_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_item",
        description=(
            "Update an account/asset/liability. Payload same shape as create_item "
            "(full ItemCreate). Optional photo_base64 replaces the photo. "
            "counterparty_settlements items cannot be edited. "
            "Optional purge_card_transactions for card re-link."
        ),
    )
    def update_item(
        item_id: int,
        payload: dict[str, Any],
        purge_card_transactions: bool = False,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_item_mcp(
                    db,
                    user,
                    item_id,
                    payload,
                    purge_card_transactions=purge_card_transactions,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="set_item_actualization_frequency",
        description=(
            "Set how often to actualize an account/asset/liability. "
            "frequency: DAILY, WEEKLY, MONTHLY, SEMIANNUAL, YEARLY or NEVER. Not more often than once a day."
        ),
    )
    def set_item_actualization_frequency(item_id: int, frequency: str) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_item_actualization_frequency_mcp(
                    db, user, item_id, frequency
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="archive_item",
        description="Archive (soft-delete) an account/asset/liability. Not for counterparty_settlements.",
    )
    def archive_item(item_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.archive_item_mcp(db, user, item_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="close_item",
        description=(
            "Close an account/asset/liability. Requires closing_date (YYYY-MM-DD). "
            "If balance != 0: set transfer_to_item_id or write_off=true. "
            "Optional close_cards for linked cards."
        ),
    )
    def close_item(item_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.close_item_mcp(db, user, item_id, payload)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="add_item_synonyms",
        description="Append synonyms to an account/asset/liability (max 50 total).",
    )
    def add_item_synonyms(item_id: int, add: list[str]) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.add_item_synonyms_mcp(db, user, item_id, add)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="list_item_market_values",
        description=(
            "History of manual market valuations for one asset (item_market_values). "
            "Best for property/car/electronics dynamics. "
            "Returns points: value_date, value_rub (RUB kopecks), value_currency_cents. "
            "Also first/last/change_rub. Empty points means no manual valuations — "
            "for MOEX/crypto use get_item_cost_history instead. "
            "Resolve item_id via get_items / get_item."
        ),
        annotations=ToolAnnotations(readOnlyHint=True),
    )
    def list_item_market_values(item_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.list_item_market_values_mcp(db, user, item_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_item_market_value",
        description=(
            "Add a manual market valuation for an asset (property/car/electronics/etc). "
            "Use when the user gives a market/appraisal price for an item. "
            "Not for MOEX/crypto exchange quotes — those come from the market feed. "
            "Required payload: value_date (YYYY-MM-DD), and either "
            "value_currency_cents (preferred: minor units of the item currency) or "
            "value_rub (RUB kopecks). Example: 5 000 000 RUB → value_rub=500000000 "
            "or value_currency_cents=500000000 for RUB assets. "
            "Same value_date upserts the existing row. "
            "Resolve item_id via get_items / get_item — do not invent ids. "
            "Response includes value_rub_major for user-facing amounts."
        ),
    )
    def create_item_market_value(
        item_id: int, payload: dict[str, Any]
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_item_market_value_mcp(
                    db, user, item_id, payload
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_item_market_value",
        description=(
            "Update an existing manual market valuation. "
            "Resolve market_value_id via list_item_market_values first. "
            "Payload: value_date (YYYY-MM-DD) and value_currency_cents or value_rub "
            "(same rules as create_item_market_value)."
        ),
    )
    def update_item_market_value(
        item_id: int,
        market_value_id: int,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_item_market_value_mcp(
                    db, user, item_id, market_value_id, payload
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_item_market_value",
        description=(
            "Delete a manual market valuation. "
            "Resolve market_value_id via list_item_market_values first."
        ),
    )
    def delete_item_market_value(
        item_id: int, market_value_id: int
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_item_market_value_mcp(
                    db, user, item_id, market_value_id
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="get_item_cost_history",
        description=(
            "Time series of valuations for one asset/account: balance, acquisition, "
            "invested, market (daily; may be downsampled to ~90 points). "
            "Use for dynamics / charts / «как менялась стоимость». "
            "Optional date_from / date_to as YYYY-MM-DD. "
            "For MOEX/crypto market series comes from exchange prices; "
            "for property — from manual market valuations. "
            "Amounts in kopecks; use *_major for user text. "
            "Resolve item_id via get_items / get_item."
        ),
        annotations=ToolAnnotations(readOnlyHint=True),
    )
    def get_item_cost_history(
        item_id: int,
        date_from: str | None = None,
        date_to: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.get_item_cost_history_mcp(
                    db,
                    user,
                    item_id,
                    date_from=date_from,
                    date_to=date_to,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="list_balance_checkpoints",
        description=(
            "List balance checkpoints (контрольные точки) for one account/asset/liability. "
            "Only for items with primary_value_kind=BALANCE (cash accounts, deposits, loans, etc.). "
            "Returns stated vs computed balance and status OK|MISMATCH. "
            "Use before update_balance_checkpoint / delete_balance_checkpoint "
            "to resolve checkpoint_id."
        ),
        annotations=ToolAnnotations(readOnlyHint=True),
    )
    def list_balance_checkpoints(item_id: int) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:read")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.list_item_balance_checkpoints_mcp(db, user, item_id)
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="create_balance_checkpoint",
        description=(
            "Create a balance checkpoint (контрольная точка) on an account/asset/liability. "
            "Only for BALANCE-type items (not MOEX/crypto market positions). "
            "Required payload: checkpoint_at (ISO datetime), stated_balance_cents "
            "(minor units of the item currency — kopecks/cents; 100 RUB = 10000). "
            "Optional: timezone (IANA, e.g. Europe/Moscow; defaults to user timezone). "
            "source is always set to AI by the server (do not send MANUAL/IMPORTED). "
            "Naive checkpoint_at is interpreted in timezone. "
            "Response includes computed_balance_cents and status OK|MISMATCH. "
            "Resolve item_id via get_items / get_item — do not invent ids."
        ),
    )
    def create_balance_checkpoint(
        item_id: int, payload: dict[str, Any]
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.create_balance_checkpoint_mcp(
                    db, user, item_id, payload
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="update_balance_checkpoint",
        description=(
            "Update an existing balance checkpoint on an account/asset/liability. "
            "Resolve checkpoint_id via list_balance_checkpoints first. "
            "Payload fields (all optional): checkpoint_at, timezone, "
            "stated_balance_cents (minor units). Prefer not to change source; "
            "AI-created checkpoints keep source=AI."
        ),
    )
    def update_balance_checkpoint(
        item_id: int,
        checkpoint_id: int,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.update_balance_checkpoint_mcp(
                    db, user, item_id, checkpoint_id, payload
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="delete_balance_checkpoint",
        description=(
            "Delete a balance checkpoint on an account/asset/liability. "
            "Resolve checkpoint_id via list_balance_checkpoints first."
        ),
    )
    def delete_balance_checkpoint(
        item_id: int, checkpoint_id: int
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.delete_balance_checkpoint_mcp(
                    db, user, item_id, checkpoint_id
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="add_counterparty_synonyms",
        description=(
            "Append synonyms to a counterparty for the current user (max 50). "
            "For default/system counterparties (owner_user_id=null) synonyms are stored "
            "per-user and do not change the global catalog; for user-owned counterparties "
            "they are appended to the shared synonyms list. "
            "Use to personalize bank-statement matching."
        ),
    )
    def add_counterparty_synonyms(
        counterparty_id: int, add: list[str]
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.add_counterparty_synonyms_mcp(
                    db, user, counterparty_id, add
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="upload_entity_image",
        description=(
            "Upload or replace an image on a Finatic entity from a ChatGPT-attached file. "
            "Prefer this over base64 tools when the user attaches a photo in chat. "
            "entity_type: counterparty | category | item | plan. "
            "For counterparties: LEGAL→logo, PERSON→photo. "
            "Server downloads file.download_url, resizes to max 1024px, strips EXIF, stores. "
            "On success returns JSON metadata plus the saved image as MCP image content "
            "so it can be shown inline in chat. "
            "For base64/URL without ChatGPT file object use set_*_photo / set_counterparty_logo."
        ),
        annotations=ToolAnnotations(
            readOnlyHint=False,
            destructiveHint=True,
            openWorldHint=True,
        ),
        meta={"openai/fileParams": ["file"]},
        structured_output=False,
    )
    def upload_entity_image(
        entity_type: Literal["counterparty", "category", "item", "plan"],
        entity_id: int,
        file: OpenAIFile,
    ) -> Any:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                result = services.upload_entity_image_mcp(
                    db,
                    user,
                    entity_type=entity_type,
                    entity_id=entity_id,
                    file=file,
                )
                try:
                    data, fmt, _mime = services.get_entity_image_bytes(
                        db, user, entity_type=entity_type, entity_id=entity_id
                    )
                    return [result, _mcp_image(data, fmt)]
                except Exception:  # noqa: BLE001 — metadata alone is enough if preview fails
                    return result
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="set_counterparty_logo",
        description=(
            "Upload/replace logo for a LEGAL user-owned counterparty. "
            "Prefer upload_entity_image when the user attaches a file in ChatGPT. "
            "Fallback: image_base64 or image_url (PNG/JPEG/WebP)."
        ),
    )
    def set_counterparty_logo(
        counterparty_id: int,
        image_base64: str | None = None,
        image_url: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_counterparty_logo_mcp(
                    db,
                    user,
                    counterparty_id,
                    image_base64,
                    image_url=image_url,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="set_counterparty_photo",
        description=(
            "Upload/replace photo for a PERSON user-owned counterparty. "
            "Prefer upload_entity_image when the user attaches a file in ChatGPT. "
            "Fallback: image_base64 or image_url (PNG/JPEG/WebP)."
        ),
    )
    def set_counterparty_photo(
        counterparty_id: int,
        image_base64: str | None = None,
        image_url: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_counterparty_photo_mcp(
                    db,
                    user,
                    counterparty_id,
                    image_base64,
                    image_url=image_url,
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="set_category_photo",
        description=(
            "Upload/replace photo for a user-owned category. "
            "Prefer upload_entity_image when the user attaches a file in ChatGPT. "
            "Fallback: image_base64 or image_url (PNG/JPEG/WebP)."
        ),
    )
    def set_category_photo(
        category_id: int,
        image_base64: str | None = None,
        image_url: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_category_photo_mcp(
                    db, user, category_id, image_base64, image_url=image_url
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="set_item_photo",
        description=(
            "Upload/replace photo for an account/asset/liability. "
            "Prefer upload_entity_image when the user attaches a file in ChatGPT. "
            "Fallback: image_base64 or image_url (PNG/JPEG/WebP)."
        ),
    )
    def set_item_photo(
        item_id: int,
        image_base64: str | None = None,
        image_url: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_item_photo_mcp(
                    db, user, item_id, image_base64, image_url=image_url
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()

    @mcp.tool(
        name="set_plan_photo",
        description=(
            "Upload/replace photo for a Plan. "
            "Prefer upload_entity_image(entity_type=plan) when the user attaches a file in ChatGPT. "
            "Fallback: image_base64 or image_url (PNG/JPEG/WebP)."
        ),
    )
    def set_plan_photo(
        plan_id: int,
        image_base64: str | None = None,
        image_url: str | None = None,
    ) -> dict[str, Any]:
        access = _access()
        require_scope(access, "mcp:write")
        db = SessionLocal()
        try:
            user = db.get(User, int(access.subject))
            if not user:
                raise PermissionError("Unauthorized: user not found")
            try:
                return services.set_plan_photo_mcp(
                    db, user, plan_id, image_base64, image_url=image_url
                )
            except Exception as exc:  # noqa: BLE001
                return _mcp_error(exc)
        finally:
            db.close()
