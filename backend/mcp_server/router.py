"""HTTP routes to manage MCP personal access tokens (authenticated via normal login)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from auth import get_current_user
from db import get_db
from mcp_server.auth import create_pat, list_pats, revoke_pat
from models import User

router = APIRouter(prefix="/users/me/mcp-tokens", tags=["mcp"])


class McpTokenCreateIn(BaseModel):
    name: str = Field(default="local-mcp", max_length=120)
    scopes: list[str] | None = None
    ttl_seconds: int = Field(default=60 * 60 * 24 * 365, ge=60, le=60 * 60 * 24 * 365 * 5)


class McpTokenOut(BaseModel):
    id: int
    name: str
    token_prefix: str
    scopes: list[str]
    expires_at: str
    revoked_at: str | None
    last_used_at: str | None
    created_at: str


class McpTokenCreateOut(McpTokenOut):
    token: str


def _to_out(row) -> McpTokenOut:
    return McpTokenOut(
        id=row.id,
        name=row.name,
        token_prefix=row.token_prefix,
        scopes=list(row.scopes or []),
        expires_at=row.expires_at.isoformat(),
        revoked_at=row.revoked_at.isoformat() if row.revoked_at else None,
        last_used_at=row.last_used_at.isoformat() if row.last_used_at else None,
        created_at=row.created_at.isoformat(),
    )


@router.get("", response_model=list[McpTokenOut])
def list_mcp_tokens(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return [_to_out(row) for row in list_pats(db, user)]


@router.post("", response_model=McpTokenCreateOut)
def create_mcp_token(
    body: McpTokenCreateIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row, raw = create_pat(
        db,
        user,
        name=body.name,
        scopes=body.scopes,
        ttl_seconds=body.ttl_seconds,
    )
    base = _to_out(row)
    return McpTokenCreateOut(**base.model_dump(), token=raw)


@router.delete("/{token_id}", status_code=204)
def delete_mcp_token(
    token_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ok = revoke_pat(db, user, token_id)
    if not ok:
        raise HTTPException(status_code=404, detail="MCP token not found")
    return None
