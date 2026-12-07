"""Personal access tokens for Finatic MCP (local/dev MVP)."""

from __future__ import annotations

import hashlib
import secrets
import time
from datetime import datetime, timezone
from typing import Any

from mcp.server.auth.provider import AccessToken
from sqlalchemy import select
from sqlalchemy.orm import Session

from models import McpPersonalAccessToken, User

PAT_PREFIX = "finatic_pat_"
DEFAULT_SCOPES = ("mcp:read", "mcp:write")
DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 365  # 1 year default for personal access tokens


def hash_pat(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_raw_pat() -> str:
    return f"{PAT_PREFIX}{secrets.token_urlsafe(32)}"


def create_pat(
    db: Session,
    user: User,
    *,
    name: str = "local-mcp",
    scopes: list[str] | None = None,
    ttl_seconds: int = DEFAULT_TTL_SECONDS,
) -> tuple[McpPersonalAccessToken, str]:
    raw = generate_raw_pat()
    now = datetime.now(timezone.utc)
    row = McpPersonalAccessToken(
        user_id=user.id,
        name=(name or "local-mcp").strip() or "local-mcp",
        token_prefix=raw[:20],
        token_hash=hash_pat(raw),
        scopes=list(scopes or DEFAULT_SCOPES),
        expires_at=datetime.fromtimestamp(time.time() + ttl_seconds, tz=timezone.utc),
        created_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row, raw


def revoke_pat(db: Session, user: User, token_id: int) -> bool:
    row = db.execute(
        select(McpPersonalAccessToken).where(
            McpPersonalAccessToken.id == token_id,
            McpPersonalAccessToken.user_id == user.id,
        )
    ).scalar_one_or_none()
    if not row:
        return False
    if row.revoked_at is None:
        row.revoked_at = datetime.now(timezone.utc)
        db.add(row)
        db.commit()
    return True


def list_pats(db: Session, user: User) -> list[McpPersonalAccessToken]:
    return list(
        db.execute(
            select(McpPersonalAccessToken)
            .where(McpPersonalAccessToken.user_id == user.id)
            .order_by(McpPersonalAccessToken.created_at.desc())
        ).scalars()
    )


def verify_pat(db: Session, raw_token: str) -> AccessToken | None:
    if not raw_token or not raw_token.startswith(PAT_PREFIX):
        return None
    digest = hash_pat(raw_token)
    row = db.execute(
        select(McpPersonalAccessToken).where(McpPersonalAccessToken.token_hash == digest)
    ).scalar_one_or_none()
    if not row:
        return None
    if row.revoked_at is not None:
        return None
    now = datetime.now(timezone.utc)
    expires_at = row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < now:
        return None

    row.last_used_at = now
    db.add(row)
    db.commit()

    exp_ts = int(expires_at.timestamp())
    from mcp_server.oauth_provider import mcp_resource_url

    return AccessToken(
        token=raw_token,
        client_id=f"pat:{row.id}",
        scopes=list(row.scopes or DEFAULT_SCOPES),
        expires_at=exp_ts,
        subject=str(row.user_id),
        resource=mcp_resource_url(),
        claims={"pat_id": row.id, "name": row.name},
    )


class PatTokenVerifier:
    """MCP TokenVerifier backed by Finatic PATs in PostgreSQL."""

    async def verify_token(self, token: str) -> AccessToken | None:
        from db import SessionLocal

        db = SessionLocal()
        try:
            return verify_pat(db, token)
        finally:
            db.close()


class CompositeTokenVerifier:
    """Accept OAuth access tokens first, then personal access tokens."""

    def __init__(self, oauth_provider: Any | None = None):
        self._oauth = oauth_provider
        self._pat = PatTokenVerifier()

    async def verify_token(self, token: str) -> AccessToken | None:
        if self._oauth is not None and token.startswith("finatic_at_"):
            access = await self._oauth.load_access_token(token)
            if access is not None:
                return access
        if token.startswith(PAT_PREFIX):
            return await self._pat.verify_token(token)
        # Fallback: try OAuth then PAT for unknown prefixes
        if self._oauth is not None:
            access = await self._oauth.load_access_token(token)
            if access is not None:
                return access
        return await self._pat.verify_token(token)


def require_scope(access: AccessToken, scope: str) -> None:
    scopes = set(access.scopes or [])
    if scope not in scopes and "mcp" not in scopes:
        # mcp:write implies read for convenience
        if scope == "mcp:read" and "mcp:write" in scopes:
            return
        raise PermissionError(f"Missing required scope: {scope}")
