"""Migrate user_counterparty_state synonyms to full per-user override lists.

Previously personal synonyms were merged with base catalog synonyms.
Now state.synonyms is the complete effective list for that user.

Revision ID: v2w3x4y5z6a7
Revises: u1v2w3x4y5z6
Create Date: 2026-12-15
"""

from __future__ import annotations

import json

import sqlalchemy as sa
from alembic import op

revision = "v2w3x4y5z6a7"
down_revision = "u1v2w3x4y5z6"
branch_labels = None
depends_on = None


def _safe_list(value: object) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except Exception:
            return []
    if not isinstance(value, list):
        return []
    return [str(x).strip() for x in value if isinstance(x, str) and x.strip()]


def _norm(s: str) -> str:
    return s.strip().casefold()


def _merge(base: list[str], personal: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for syn in list(base) + list(personal):
        key = _norm(syn)
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(syn.strip())
    return out


def upgrade() -> None:
    conn = op.get_bind()
    rows = conn.execute(
        sa.text(
            """
            SELECT ucs.user_id, ucs.counterparty_id, ucs.synonyms AS personal, c.synonyms AS base
            FROM user_counterparty_state AS ucs
            JOIN counterparties AS c ON c.id = ucs.counterparty_id
            """
        )
    ).mappings().all()

    for row in rows:
        merged = _merge(_safe_list(row["base"]), _safe_list(row["personal"]))
        conn.execute(
            sa.text(
                """
                UPDATE user_counterparty_state
                SET synonyms = CAST(:synonyms AS jsonb)
                WHERE user_id = :user_id AND counterparty_id = :counterparty_id
                """
            ),
            {
                "synonyms": json.dumps(merged, ensure_ascii=False),
                "user_id": row["user_id"],
                "counterparty_id": row["counterparty_id"],
            },
        )


def downgrade() -> None:
    # Irreversible without knowing which items were originally personal-only.
    pass
