"""FastMCP app factory and FastAPI mount helpers."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from mcp.server.auth.middleware.auth_context import AuthContextMiddleware
from mcp.server.auth.middleware.bearer_auth import BearerAuthBackend, RequireAuthMiddleware
from mcp.server.auth.routes import (
    build_metadata,
    build_resource_metadata_url,
    create_auth_routes,
    create_protected_resource_routes,
)
from mcp.server.auth.settings import ClientRegistrationOptions, RevocationOptions
from mcp.server.fastmcp import FastMCP
from mcp.server.fastmcp.server import StreamableHTTPASGIApp
from mcp.server.transport_security import TransportSecuritySettings
from mcp.shared.auth import OAuthMetadata
from pydantic import AnyHttpUrl
from starlette.middleware.authentication import AuthenticationMiddleware
from starlette.routing import Route
from starlette.types import ASGIApp, Receive, Scope, Send

from config import settings
from mcp_server.auth import CompositeTokenVerifier, PatTokenVerifier
from mcp_server.oauth_provider import DEFAULT_SCOPES, FinaticOAuthProvider, mcp_resource_url
from mcp_server.tools import register_tools
from mcp_server.ui_widgets import register_ui_widgets

_mcp: FastMCP | None = None
_mcp_asgi: ASGIApp | None = None
_oauth_provider: FinaticOAuthProvider | None = None


class _AuthStack:
    """Bearer auth → RequireAuth → Streamable HTTP."""

    def __init__(
        self,
        inner: ASGIApp,
        verifier: PatTokenVerifier | CompositeTokenVerifier,
        *,
        resource_metadata_url: AnyHttpUrl | None = None,
        required_scopes: list[str] | None = None,
    ):
        self._require = RequireAuthMiddleware(
            inner,
            required_scopes=required_scopes or [],
            resource_metadata_url=resource_metadata_url,
        )
        self._auth_context = AuthContextMiddleware(self._require)
        self._authentication = AuthenticationMiddleware(
            self._auth_context,
            backend=BearerAuthBackend(
                verifier,
                resource_server_url=AnyHttpUrl(mcp_resource_url()),
            ),
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        await self._authentication(scope, receive, send)


def get_oauth_provider() -> FinaticOAuthProvider:
    global _oauth_provider
    if _oauth_provider is None:
        _oauth_provider = FinaticOAuthProvider()
    return _oauth_provider


def _issuer_url() -> AnyHttpUrl:
    return AnyHttpUrl(settings.public_base_url.rstrip("/") + "/")


def _resource_url() -> AnyHttpUrl:
    return AnyHttpUrl(mcp_resource_url())


def create_mcp() -> FastMCP:
    global _mcp
    if _mcp is not None:
        return _mcp

    transport_security = TransportSecuritySettings(
        enable_dns_rebinding_protection=False,
    )

    # OAuth AS + bearer enforcement live on the FastAPI app (see
    # get_mcp_oauth_starlette_routes / get_mcp_app). FastMCP forbids combining
    # auth_server_provider with a custom token_verifier, so the MCP app itself
    # stays auth-agnostic and we wrap StreamableHTTPASGIApp externally.

    base = (settings.public_base_url or "").rstrip("/")
    website_url = None
    if base and "localhost" not in base and "127.0.0.1" not in base:
        website_url = base

    mcp = FastMCP(
        name="Finatic Ledger",
        instructions=(
            "Finatic is a personal finance app. This MCP helps classify and import "
            "bank/broker statement operations into the user's ledger and manage them.\n"
            "To show Finatic UI cards in ChatGPT, call get_counterparty / get_item / "
            "get_category / get_goal / get_transaction (include_image=true embeds thumbnails). "
            "Workflow: call get_user_context (or get_items / get_categories / "
            "get_counterparties / search_transactions / get_transaction_stats), match "
            "statement rows to existing IDs, then create_transactions. After create, ask "
            "the user and call confirm_transactions with returned ids if they agree.\n"
            "create_transactions supports ACTUAL (default) or PLANNED; optional parts[] "
            "splits ACTUAL or PLANNED into category parts attached to the parent. "
            "The same parts[] works on create_plan_with_transactions. Use create_debt_transaction / "
            "create_they_paid_for_me / create_loan_repayment for debts and credit repayments. "
            "Mortgage/loan payment (fact or plan) is create_loan_repayment, not parts[]: "
            "parent expense + interest expense + principal TRANSFER to the liability. "
            "PLANNED needs transaction_type=PLANNED and plan_id. "
            "Accounts expose role=cash_account|settlement|credit_liability|…\n"
            "Balance checkpoints (контрольные точки) on BALANCE items: "
            "list_balance_checkpoints, create_balance_checkpoint, "
            "update_balance_checkpoint, delete_balance_checkpoint "
            "(stated_balance_cents in minor units; status OK|MISMATCH vs computed).\n"
            "Edit/delete: update_transaction, update_transactions (safe bulk + comment "
            "replace; filters need apply=true), delete_transaction(s). "
            "Soft-deleted txs: search_transactions(deleted_only=true or include_deleted=true), "
            "get_transaction works for deleted ids, restore_transaction / restore_transactions. "
            "For filter bulk ops preview with apply=false first.\n"
            "Plans: get_plans / get_plan; create_plan (empty) or create_plan_with_transactions; "
            "update_plan; delete_plan(soft_delete_planned=true by default); "
            "attach_transactions_to_plan; set_plan_photo / upload_entity_image(entity_type=plan).\n"
            "Plan snapshots (immutable slices of plans/PLANNED/budgets): "
            "get_plan_snapshots / get_plan_snapshot; delete_plan_snapshot.\n"
            "Plan↔fact link (1:1): link_actual_to_planned(actual_id, planned_id) marks "
            "the planned REALIZED; unlink_actual_from_planned to remove. "
            "On create_transactions an ACTUAL may set realizes_planned_id to a PLANNED id. "
            "get_transaction returns realizes_planned_id / realizing_actual_id.\n"
            "Tools include get_transaction_stats for DB aggregates without downloading rows; "
            "search_transactions.total_matching is the full filtered count (count is page size).\n"
            "For P&L analytics exclude system bookkeeping sources via "
            "exclude_sources=['AUTO_ITEM_OPENING','AUTO_ITEM_CLOSING','AUTO_ITEM_COMMISSION'] "
            "(opening balances are not earned cash).\n"
            "Rules: never invent account, category or counterparty IDs; amounts are "
            "non-negative integer minor units of the account currency (kopecks/cents): "
            "100 RUB = 10000, 2.12 USD = 212 — never send major units with decimals and "
            "never multiply an already-minor amount by 100; "
            "direction is INCOME, EXPENSE or TRANSFER (do not encode direction in "
            "the amount sign); category.scope must match direction (INCOME/BOTH or "
            "EXPENSE/BOTH); writes are UNCONFIRMED until confirm_transactions and already exist "
            "in the DB — check search_transactions without status filter before recreating, never "
            "claim a write succeeded when created=0/updated=0/error; for TRANSFER "
            "set counterparty_item_id and leave category_id/counterparty_id null; "
            "get_items returns the full balance sheet (cash, property, other assets, loans, "
            "MOEX/crypto) — distinguish via role / is_instrument / type_code; use query to "
            "search by name; answer lists in text/tables; call get_item only for 1–3 "
            "specific UI cards, never loop cards over the whole catalog; "
            "on failures read error_code and correct the payload; "
            "a transaction earlier than the accounting start moves that start back automatically."
        ),
        website_url=website_url,
        streamable_http_path="/",
        stateless_http=True,
        json_response=True,
        transport_security=transport_security,
    )
    register_tools(mcp)
    register_ui_widgets(mcp)
    _mcp = mcp
    return mcp


def _public_base_is_https() -> bool:
    return (settings.public_base_url or "").strip().lower().startswith("https://")


def get_mcp_oauth_starlette_routes() -> list[Route]:
    """OAuth AS + protected-resource discovery routes for mounting on FastAPI root."""
    if settings.mcp_auth_disabled:
        return []

    # MCP SDK rejects non-HTTPS issuers. Keep the rest of the API up on plain HTTP
    # (e.g. IP deploy); ChatGPT OAuth needs HTTPS via tunnel/domain later.
    if not _public_base_is_https():
        import logging

        logging.getLogger(__name__).warning(
            "MCP OAuth routes disabled: PUBLIC_BASE_URL must be HTTPS (got %r). "
            "API and /mcp still start; set an https PUBLIC_BASE_URL for ChatGPT OAuth.",
            settings.public_base_url,
        )
        return []

    provider = get_oauth_provider()
    issuer = _issuer_url()
    resource = _resource_url()
    client_opts = ClientRegistrationOptions(
        enabled=True,
        valid_scopes=list(DEFAULT_SCOPES),
        default_scopes=list(DEFAULT_SCOPES),
    )
    rev_opts = RevocationOptions(enabled=True)

    routes = list(
        create_auth_routes(
            provider=provider,
            issuer_url=issuer,
            client_registration_options=client_opts,
            revocation_options=rev_opts,
        )
    )

    # Replace stock metadata route with one that also advertises public clients ("none").
    from mcp.server.auth.handlers.metadata import MetadataHandler
    from mcp.server.auth.routes import cors_middleware

    meta = build_metadata(issuer, None, client_opts, rev_opts)
    meta_dict = meta.model_dump(mode="json")
    methods = list(meta_dict.get("token_endpoint_auth_methods_supported") or [])
    if "none" not in methods:
        methods = ["none", *methods]
    meta_dict["token_endpoint_auth_methods_supported"] = methods
    enriched = OAuthMetadata.model_validate(meta_dict)
    routes = [
        r for r in routes if getattr(r, "path", None) != "/.well-known/oauth-authorization-server"
    ]
    meta_endpoint = cors_middleware(MetadataHandler(enriched).handle, ["GET", "OPTIONS"])
    routes.insert(
        0,
        Route(
            "/.well-known/oauth-authorization-server",
            endpoint=meta_endpoint,
            methods=["GET", "OPTIONS"],
        ),
    )
    # Some clients (incl. ChatGPT) also probe OIDC discovery.
    routes.insert(
        0,
        Route(
            "/.well-known/openid-configuration",
            endpoint=meta_endpoint,
            methods=["GET", "OPTIONS"],
        ),
    )

    routes.extend(
        create_protected_resource_routes(
            resource_url=resource,
            authorization_servers=[issuer],
            scopes_supported=list(DEFAULT_SCOPES),
            resource_name="Finatic MCP",
        )
    )
    # Also expose root protected-resource metadata (some clients probe without /mcp suffix).
    from mcp.server.auth.handlers.metadata import ProtectedResourceMetadataHandler
    from mcp.shared.auth import ProtectedResourceMetadata

    root_meta = ProtectedResourceMetadata(
        resource=resource,
        authorization_servers=[issuer],
        scopes_supported=list(DEFAULT_SCOPES),
        resource_name="Finatic MCP",
    )
    routes.append(
        Route(
            "/.well-known/oauth-protected-resource",
            endpoint=cors_middleware(
                ProtectedResourceMetadataHandler(root_meta).handle, ["GET", "OPTIONS"]
            ),
            methods=["GET", "OPTIONS"],
        )
    )
    return routes


def get_mcp_app() -> ASGIApp:
    """ASGI app safe to mount at `/mcp` (works for `/mcp` and `/mcp/`)."""
    global _mcp_asgi
    if _mcp_asgi is None:
        mcp = create_mcp()
        _ = mcp.streamable_http_app()
        streamable = StreamableHTTPASGIApp(mcp.session_manager)
        if settings.mcp_auth_disabled:
            _mcp_asgi = streamable
        else:
            resource_metadata_url = build_resource_metadata_url(_resource_url())
            _mcp_asgi = _AuthStack(
                streamable,
                CompositeTokenVerifier(get_oauth_provider()),
                resource_metadata_url=resource_metadata_url,
                required_scopes=["mcp:read"],
            )
    return _mcp_asgi


@asynccontextmanager
async def mcp_lifespan() -> AsyncIterator[None]:
    mcp = create_mcp()
    _ = mcp.streamable_http_app()
    async with mcp.session_manager.run():
        yield
