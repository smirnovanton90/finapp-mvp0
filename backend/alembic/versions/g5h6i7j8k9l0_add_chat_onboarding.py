"""add chat onboarding step and message quick replies

Revision ID: g5h6i7j8k9l0
Revises: f4a5b6c7d8e0
Create Date: 2026-12-18
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "g5h6i7j8k9l0"
down_revision = "f4a5b6c7d8e0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("chat_onboarding_step", sa.String(length=40), nullable=True),
    )
    op.add_column(
        "ai_chat_messages",
        sa.Column(
            "quick_replies_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("ai_chat_messages", "quick_replies_json")
    op.drop_column("users", "chat_onboarding_step")
