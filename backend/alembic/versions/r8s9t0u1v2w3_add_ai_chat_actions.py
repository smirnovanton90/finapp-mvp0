"""journal of AI chat data changes, shared across threads

Revision ID: r8s9t0u1v2w3
Revises: q7r8s9t0u1v2
Create Date: 2026-12-13
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "r8s9t0u1v2w3"
down_revision = "q7r8s9t0u1v2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ai_chat_actions",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("thread_id", sa.BigInteger(), nullable=True),
        sa.Column("thread_title", sa.String(length=200), server_default="", nullable=False),
        sa.Column("tool_message_id", sa.BigInteger(), nullable=True),
        sa.Column("tool_name", sa.String(length=120), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("entity_type", sa.String(length=40), nullable=True),
        sa.Column("entity_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("args_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("effect_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("undo_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("reversible", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("ok", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("rolled_back_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rolled_back_by_action_id", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["thread_id"], ["ai_chat_threads.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["tool_message_id"], ["ai_chat_messages.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("tool_message_id", name="ux_ai_chat_actions_tool_message_id"),
    )
    op.create_index(
        "ix_ai_chat_actions_user_created",
        "ai_chat_actions",
        ["user_id", "created_at"],
    )
    op.create_index("ix_ai_chat_actions_thread_id", "ai_chat_actions", ["thread_id"])


def downgrade() -> None:
    op.drop_index("ix_ai_chat_actions_thread_id", table_name="ai_chat_actions")
    op.drop_index("ix_ai_chat_actions_user_created", table_name="ai_chat_actions")
    op.drop_table("ai_chat_actions")
