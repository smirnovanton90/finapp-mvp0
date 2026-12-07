"""Finatic OAuth 2.1 Authorization Server provider for MCP (ChatGPT connectors)."""

from __future__ import annotations

import hashlib
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

from mcp.server.auth.provider import (
    AccessToken,
    AuthorizationCode,
    AuthorizationParams,
    OAuthAuthorizationServerProvider,
    RefreshToken,
    RegistrationError,
    TokenError,
)
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken
from pydantic import AnyUrl
from sqlalchemy import select
from sqlalchemy.orm import Session

from config import settings
from db import SessionLocal
from models import (
    McpOAuthAuthCode,
    McpOAuthClient,
    McpOAuthLoginSession,
    McpOAuthToken,
)

DEFAULT_SCOPES = ("mcp:read", "mcp:write")
ACCESS_TOKEN_TTL_SECONDS = 60 * 60  # 1 hour
REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days
AUTH_CODE_TTL_SECONDS = 60 * 10
LOGIN_SESSION_TTL_SECONDS = 60 * 15

ACCESS_PREFIX = "finatic_at_"
REFRESH_PREFIX = "finatic_rt_"
CODE_PREFIX = "finatic_ac_"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _public_base() -> str:
    return settings.public_base_url.rstrip("/")


def mcp_resource_url() -> str:
    return f"{_public_base()}/mcp"


def _client_to_info(row: McpOAuthClient) -> OAuthClientInformationFull:
    return OAuthClientInformationFull(
        client_id=row.client_id,
        client_secret=None,  # never return stored hash as secret
        client_id_issued_at=row.client_id_issued_at,
        client_secret_expires_at=row.client_secret_expires_at,
        redirect_uris=[AnyUrl(u) for u in (row.redirect_uris or [])],
        grant_types=list(row.grant_types or ["authorization_code", "refresh_token"]),
        response_types=list(row.response_types or ["code"]),
        token_endpoint_auth_method=row.token_endpoint_auth_method or "none",
        scope=row.scope,
        client_name=row.client_name,
        client_uri=AnyUrl(row.client_uri) if row.client_uri else None,
    )


def _store_client_secret_plaintext(row: McpOAuthClient, plaintext: str | None) -> None:
    """Keep plaintext secret only in memory for DCR response; DB stores hash."""
    row._plaintext_secret = plaintext  # type: ignore[attr-defined]


def _load_client_with_secret(db: Session, client_id: str) -> OAuthClientInformationFull | None:
    row = db.get(McpOAuthClient, client_id)
    if not row:
        return None
    info = _client_to_info(row)
    # ClientAuthenticator compares against client.client_secret; for hashed storage
    # we authenticate in a custom way via get_client returning None for secret and
    # verifying in authenticate by hash. Simpler: store HMAC of secret and put
    # the hash into client_secret field so compare_digest works when request sends
    # the same... NO that won't work — client sends plaintext.
    #
    # Fix: store plaintext encrypted? Or store hash and override ClientAuthenticator.
    # Easiest MVP: store client_secret as reversible Fernet or as plaintext in JSONB
    # for confidential clients. For ChatGPT public clients secret is None.
    #
    # We'll store optional secret_hash and verify in a wrapper; but SDK ClientAuthenticator
    # needs client.client_secret == request secret. So for confidential clients store
    # the secret in metadata_extra encrypted OR as plaintext in a separate column.
    # For MVP ChatGPT uses public clients (none) — secret stays None.
    plaintext = None
    if row.metadata_extra and isinstance(row.metadata_extra, dict):
        plaintext = row.metadata_extra.get("client_secret_plain")
    if plaintext:
        info.client_secret = str(plaintext)
    return info


class FinaticOAuthProvider(OAuthAuthorizationServerProvider[AuthorizationCode, RefreshToken, AccessToken]):
    """Postgres-backed OAuth AS: DCR + PKCE + opaque tokens bound to Finatic user_id."""

    async def get_client(self, client_id: str) -> OAuthClientInformationFull | None:
        db = SessionLocal()
        try:
            return _load_client_with_secret(db, client_id)
        finally:
            db.close()

    async def register_client(self, client_info: OAuthClientInformationFull) -> None:
        db = SessionLocal()
        try:
            client_id = client_info.client_id or secrets.token_urlsafe(24)
            client_info.client_id = client_id
            issued_at = int(time.time())
            client_info.client_id_issued_at = issued_at

            secret_plain = client_info.client_secret
            auth_method = client_info.token_endpoint_auth_method or "none"
            if auth_method == "none":
                secret_plain = None
                client_info.client_secret = None
            elif not secret_plain:
                secret_plain = secrets.token_urlsafe(32)
                client_info.client_secret = secret_plain

            # Public/confidential expiry: none for public; 0 = never for confidential MVP
            if secret_plain:
                client_info.client_secret_expires_at = 0
            else:
                client_info.client_secret_expires_at = None

            scopes = client_info.scope or " ".join(DEFAULT_SCOPES)
            # Restrict to known scopes
            requested = [s for s in scopes.split() if s in DEFAULT_SCOPES]
            if not requested:
                requested = list(DEFAULT_SCOPES)
            client_info.scope = " ".join(requested)

            redirect_uris = [str(u) for u in (client_info.redirect_uris or [])]
            if not redirect_uris:
                raise RegistrationError(
                    error="invalid_redirect_uri",
                    error_description="redirect_uris required",
                )

            row = McpOAuthClient(
                client_id=client_id,
                client_secret_hash=_hash(secret_plain) if secret_plain else None,
                client_id_issued_at=issued_at,
                client_secret_expires_at=client_info.client_secret_expires_at,
                redirect_uris=redirect_uris,
                grant_types=list(client_info.grant_types or ["authorization_code", "refresh_token"]),
                response_types=list(client_info.response_types or ["code"]),
                token_endpoint_auth_method=auth_method,
                scope=client_info.scope,
                client_name=client_info.client_name,
                client_uri=str(client_info.client_uri) if client_info.client_uri else None,
                metadata_extra={"client_secret_plain": secret_plain} if secret_plain else None,
            )
            db.merge(row)
            db.commit()
        finally:
            db.close()

    async def authorize(self, client: OAuthClientInformationFull, params: AuthorizationParams) -> str:
        """Redirect browser to Finatic login, carrying authorize state in a short-lived session."""
        db = SessionLocal()
        try:
            session_id = secrets.token_urlsafe(24)
            payload = {
                "state": params.state,
                "scopes": params.scopes or list(DEFAULT_SCOPES),
                "code_challenge": params.code_challenge,
                "redirect_uri": str(params.redirect_uri),
                "redirect_uri_provided_explicitly": params.redirect_uri_provided_explicitly,
                "resource": params.resource or mcp_resource_url(),
                "client_id": client.client_id,
                # Friendly label for consent UI — never show raw client_id/UUID.
                "client_name": (client.client_name or "").strip() or None,
            }
            row = McpOAuthLoginSession(
                id=session_id,
                client_id=client.client_id or "",
                params=payload,
                user_id=None,
                expires_at=_utcnow() + timedelta(seconds=LOGIN_SESSION_TTL_SECONDS),
            )
            db.add(row)
            db.commit()
            # Browser UI lives on the web app (CodecPro / AuthShell / NextAuth).
            front = (settings.frontend_public_url or "").rstrip("/")
            if front:
                return f"{front}/oauth/mcp?{urlencode({'session': session_id})}"
            # Fallback: backend HTML pages on the same host as /authorize.
            return f"/oauth/login?{urlencode({'session': session_id})}"
        finally:
            db.close()

    async def load_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: str
    ) -> AuthorizationCode | None:
        db = SessionLocal()
        try:
            row = db.get(McpOAuthAuthCode, _hash(authorization_code))
            if not row or row.client_id != client.client_id:
                return None
            if row.used_at is not None:
                return None
            exp = row.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp < _utcnow():
                return None
            return AuthorizationCode(
                code=authorization_code,
                scopes=list(row.scopes or []),
                expires_at=exp.timestamp(),
                client_id=row.client_id,
                code_challenge=row.code_challenge,
                redirect_uri=AnyUrl(row.redirect_uri),
                redirect_uri_provided_explicitly=bool(row.redirect_uri_provided_explicitly),
                resource=row.resource,
                subject=str(row.user_id),
            )
        finally:
            db.close()

    async def exchange_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: AuthorizationCode
    ) -> OAuthToken:
        db = SessionLocal()
        try:
            row = db.get(McpOAuthAuthCode, _hash(authorization_code.code))
            if not row or row.used_at is not None:
                raise TokenError("invalid_grant", "Authorization code invalid or used")
            row.used_at = _utcnow()
            db.add(row)

            user_id = int(authorization_code.subject or row.user_id)
            scopes = list(authorization_code.scopes or DEFAULT_SCOPES)
            resource = authorization_code.resource or mcp_resource_url()
            tokens = self._issue_token_pair(
                db,
                client_id=client.client_id or row.client_id,
                user_id=user_id,
                scopes=scopes,
                resource=resource,
            )
            db.commit()
            return tokens
        finally:
            db.close()

    async def load_refresh_token(
        self, client: OAuthClientInformationFull, refresh_token: str
    ) -> RefreshToken | None:
        db = SessionLocal()
        try:
            row = self._load_token_row(db, refresh_token, expect_type="refresh")
            if not row or row.client_id != client.client_id:
                return None
            exp_ts = int(row.expires_at.timestamp()) if row.expires_at else None
            return RefreshToken(
                token=refresh_token,
                client_id=row.client_id,
                scopes=list(row.scopes or []),
                expires_at=exp_ts,
                resource=row.resource,
                subject=str(row.user_id),
            )
        finally:
            db.close()

    async def exchange_refresh_token(
        self,
        client: OAuthClientInformationFull,
        refresh_token: RefreshToken,
        scopes: list[str],
    ) -> OAuthToken:
        db = SessionLocal()
        try:
            row = self._load_token_row(db, refresh_token.token, expect_type="refresh")
            if not row or row.client_id != client.client_id:
                raise TokenError("invalid_grant", "Invalid refresh token")
            # Rotate: revoke old pair
            self._revoke_row(db, row)
            allowed = set(row.scopes or DEFAULT_SCOPES)
            new_scopes = [s for s in (scopes or list(allowed)) if s in allowed] or list(allowed)
            tokens = self._issue_token_pair(
                db,
                client_id=row.client_id,
                user_id=row.user_id,
                scopes=new_scopes,
                resource=refresh_token.resource or row.resource or mcp_resource_url(),
            )
            db.commit()
            return tokens
        finally:
            db.close()

    async def load_access_token(self, token: str) -> AccessToken | None:
        db = SessionLocal()
        try:
            row = self._load_token_row(db, token, expect_type="access")
            if not row:
                return None
            exp_ts = int(row.expires_at.timestamp()) if row.expires_at else None
            return AccessToken(
                token=token,
                client_id=row.client_id,
                scopes=list(row.scopes or []),
                expires_at=exp_ts,
                resource=row.resource or mcp_resource_url(),
                subject=str(row.user_id),
                claims={"user_id": row.user_id},
            )
        finally:
            db.close()

    async def revoke_token(self, token: AccessToken | RefreshToken) -> None:
        db = SessionLocal()
        try:
            raw = token.token
            row = db.get(McpOAuthToken, _hash(raw))
            if not row:
                return
            self._revoke_row(db, row)
            db.commit()
        finally:
            db.close()

    # --- helpers used by login/consent UI ---

    def create_authorization_code_for_user(
        self,
        *,
        session_id: str,
        user_id: int,
    ) -> str:
        """Complete consent: issue auth code and return redirect URL with code(+state)."""
        from mcp.server.auth.provider import construct_redirect_uri

        db = SessionLocal()
        try:
            session = db.get(McpOAuthLoginSession, session_id)
            if not session:
                raise ValueError("Сессия авторизации не найдена")
            exp = session.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp < _utcnow():
                raise ValueError("Сессия авторизации истекла")
            params = dict(session.params or {})
            code = f"{CODE_PREFIX}{secrets.token_urlsafe(32)}"
            code_row = McpOAuthAuthCode(
                code_hash=_hash(code),
                client_id=session.client_id,
                user_id=user_id,
                redirect_uri=params["redirect_uri"],
                redirect_uri_provided_explicitly=bool(
                    params.get("redirect_uri_provided_explicitly", True)
                ),
                scopes=list(params.get("scopes") or DEFAULT_SCOPES),
                code_challenge=params["code_challenge"],
                resource=params.get("resource") or mcp_resource_url(),
                expires_at=_utcnow() + timedelta(seconds=AUTH_CODE_TTL_SECONDS),
            )
            db.add(code_row)
            db.delete(session)
            db.commit()
            return construct_redirect_uri(
                params["redirect_uri"],
                code=code,
                state=params.get("state"),
            )
        finally:
            db.close()

    def _issue_token_pair(
        self,
        db: Session,
        *,
        client_id: str,
        user_id: int,
        scopes: list[str],
        resource: str | None,
    ) -> OAuthToken:
        access_raw = f"{ACCESS_PREFIX}{secrets.token_urlsafe(32)}"
        refresh_raw = f"{REFRESH_PREFIX}{secrets.token_urlsafe(32)}"
        access_hash = _hash(access_raw)
        refresh_hash = _hash(refresh_raw)
        now = _utcnow()
        access_row = McpOAuthToken(
            token_hash=access_hash,
            token_type="access",
            client_id=client_id,
            user_id=user_id,
            scopes=scopes,
            resource=resource,
            expires_at=now + timedelta(seconds=ACCESS_TOKEN_TTL_SECONDS),
            sibling_token_hash=refresh_hash,
        )
        refresh_row = McpOAuthToken(
            token_hash=refresh_hash,
            token_type="refresh",
            client_id=client_id,
            user_id=user_id,
            scopes=scopes,
            resource=resource,
            expires_at=now + timedelta(seconds=REFRESH_TOKEN_TTL_SECONDS),
            sibling_token_hash=access_hash,
        )
        db.add(access_row)
        db.add(refresh_row)
        return OAuthToken(
            access_token=access_raw,
            token_type="Bearer",
            expires_in=ACCESS_TOKEN_TTL_SECONDS,
            scope=" ".join(scopes),
            refresh_token=refresh_raw,
        )

    def _load_token_row(
        self, db: Session, raw: str, *, expect_type: str
    ) -> McpOAuthToken | None:
        row = db.get(McpOAuthToken, _hash(raw))
        if not row or row.token_type != expect_type:
            return None
        if row.revoked_at is not None:
            return None
        if row.expires_at is not None:
            exp = row.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp < _utcnow():
                return None
        return row

    def _revoke_row(self, db: Session, row: McpOAuthToken) -> None:
        now = _utcnow()
        row.revoked_at = now
        db.add(row)
        if row.sibling_token_hash:
            sibling = db.get(McpOAuthToken, row.sibling_token_hash)
            if sibling and sibling.revoked_at is None:
                sibling.revoked_at = now
                db.add(sibling)


def get_login_session(db: Session, session_id: str) -> McpOAuthLoginSession | None:
    row = db.get(McpOAuthLoginSession, session_id)
    if not row:
        return None
    exp = row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < _utcnow():
        return None
    return row
