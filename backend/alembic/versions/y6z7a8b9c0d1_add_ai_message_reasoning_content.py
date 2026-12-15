"""add reasoning_content to ai_chat_messages

DeepSeek thinking mode is on by default. When a request includes tools,
every previous assistant reasoning_content must be sent back. Without it
the API returns 400 on tool results.

Revision ID: y6z7a8b9c0d1
Revises: x5y6z7a8b9c0
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "y6z7a8b9c0d1"
down_revision = "x5y6z7a8b9c0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "ai_chat_messages",
        sa.Column("reasoning_content", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("ai_chat_messages", "reasoning_content")
