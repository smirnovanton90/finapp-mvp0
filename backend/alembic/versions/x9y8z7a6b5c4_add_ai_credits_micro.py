"""add credits_micro to AI token usage events

Revision ID: x9y8z7a6b5c4
Revises: v9w8x7y6z5a4
Create Date: 2026-12-24
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "x9y8z7a6b5c4"
down_revision = "v9w8x7y6z5a4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "ai_token_usage_events",
        sa.Column("credits_micro", sa.BigInteger(), server_default="0", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("ai_token_usage_events", "credits_micro")
