"""Unified AI conversation: primary thread, summary, persona, memories.

Revision ID: t0u1v2w3x4y5
Revises: s9t0u1v2w3x4
Create Date: 2026-03-15
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "t0u1v2w3x4y5"
down_revision = "s9t0u1v2w3x4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "ai_chat_threads",
        sa.Column(
            "is_primary",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "ai_chat_threads",
        sa.Column("summary_text", sa.Text(), nullable=True),
    )
    op.add_column(
        "ai_chat_threads",
        sa.Column("summary_until_message_id", sa.BigInteger(), nullable=True),
    )
    op.create_index(
        "ux_ai_chat_threads_user_primary",
        "ai_chat_threads",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("is_primary = true"),
    )

    op.add_column(
        "ai_chat_messages",
        sa.Column("persona_id", sa.String(length=40), nullable=True),
    )
    op.create_index(
        "ix_ai_chat_messages_thread_created",
        "ai_chat_messages",
        ["thread_id", "created_at", "id"],
        unique=False,
    )

    op.create_table(
        "ai_user_memories",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("key", sa.String(length=80), nullable=False),
        sa.Column("value", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "key", name="ux_ai_user_memories_user_key"),
    )
    op.create_index(
        "ix_ai_user_memories_user_id",
        "ai_user_memories",
        ["user_id"],
        unique=False,
    )

    # Merge all threads per user into the oldest one; mark it primary.
    op.execute(
        """
        WITH ranked AS (
            SELECT
                id,
                user_id,
                ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY created_at ASC, id ASC
                ) AS rn
            FROM ai_chat_threads
        ),
        targets AS (
            SELECT id AS target_id, user_id
            FROM ranked
            WHERE rn = 1
        )
        UPDATE ai_chat_messages AS m
        SET thread_id = t.target_id
        FROM ai_chat_threads AS src
        JOIN targets AS t ON t.user_id = src.user_id
        WHERE m.thread_id = src.id
          AND src.id <> t.target_id
        """
    )
    op.execute(
        """
        WITH ranked AS (
            SELECT
                id,
                user_id,
                title,
                ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY created_at ASC, id ASC
                ) AS rn
            FROM ai_chat_threads
        ),
        targets AS (
            SELECT id AS target_id, user_id, title
            FROM ranked
            WHERE rn = 1
        )
        UPDATE ai_chat_actions AS a
        SET thread_id = t.target_id,
            thread_title = COALESCE(NULLIF(t.title, ''), a.thread_title)
        FROM ai_chat_threads AS src
        JOIN targets AS t ON t.user_id = src.user_id
        WHERE a.thread_id = src.id
          AND src.id <> t.target_id
        """
    )
    op.execute(
        """
        WITH ranked AS (
            SELECT
                id,
                user_id,
                ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY created_at ASC, id ASC
                ) AS rn
            FROM ai_chat_threads
        )
        UPDATE ai_chat_threads AS th
        SET is_primary = true,
            title = CASE
                WHEN th.title IS NULL OR th.title = '' OR th.title = 'Новый чат'
                THEN 'Финатик'
                ELSE th.title
            END
        FROM ranked AS r
        WHERE th.id = r.id AND r.rn = 1
        """
    )
    op.execute(
        """
        WITH ranked AS (
            SELECT
                id,
                user_id,
                ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY created_at ASC, id ASC
                ) AS rn
            FROM ai_chat_threads
        )
        DELETE FROM ai_chat_threads AS th
        USING ranked AS r
        WHERE th.id = r.id AND r.rn > 1
        """
    )


def downgrade() -> None:
    op.drop_index("ix_ai_user_memories_user_id", table_name="ai_user_memories")
    op.drop_table("ai_user_memories")
    op.drop_index("ix_ai_chat_messages_thread_created", table_name="ai_chat_messages")
    op.drop_column("ai_chat_messages", "persona_id")
    op.drop_index("ux_ai_chat_threads_user_primary", table_name="ai_chat_threads")
    op.drop_column("ai_chat_threads", "summary_until_message_id")
    op.drop_column("ai_chat_threads", "summary_text")
    op.drop_column("ai_chat_threads", "is_primary")
