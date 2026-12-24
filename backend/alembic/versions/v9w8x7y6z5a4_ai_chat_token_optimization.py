"""add AI chat token usage breakdown and message usage

Revision ID: v9w8x7y6z5a4
Revises: t9u0v1w2x3y4
Create Date: 2026-12-24
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "v9w8x7y6z5a4"
down_revision = "t9u0v1w2x3y4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "ai_chat_messages",
        sa.Column("usage_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "ai_token_usage_events",
        sa.Column("cache_hit_tokens", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "ai_token_usage_events",
        sa.Column("cache_miss_tokens", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "ai_token_usage_events",
        sa.Column("reasoning_tokens", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "ai_token_usage_events",
        sa.Column("thread_id", sa.BigInteger(), nullable=True),
    )
    op.add_column(
        "ai_token_usage_events",
        sa.Column("turn_id", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "ai_token_usage_events",
        sa.Column("round_index", sa.Integer(), nullable=True),
    )
    op.add_column(
        "ai_token_usage_events",
        sa.Column("stage", sa.String(length=30), nullable=True),
    )
    op.create_index(
        "ix_ai_token_usage_events_thread_created",
        "ai_token_usage_events",
        ["thread_id", "created_at", "id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_ai_token_usage_events_thread_created",
        table_name="ai_token_usage_events",
    )
    for column in (
        "stage",
        "round_index",
        "turn_id",
        "thread_id",
        "reasoning_tokens",
        "cache_miss_tokens",
        "cache_hit_tokens",
    ):
        op.drop_column("ai_token_usage_events", column)
    op.drop_column("ai_chat_messages", "usage_json")
