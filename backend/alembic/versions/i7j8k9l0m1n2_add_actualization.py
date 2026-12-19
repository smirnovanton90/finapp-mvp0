"""add asset actualization frequency, notifications and web push

Revision ID: i7j8k9l0m1n2
Revises: h6i7j8k9l0m1
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "i7j8k9l0m1n2"
down_revision = "h6i7j8k9l0m1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "items",
        sa.Column(
            "actualization_frequency",
            sa.String(length=16),
            nullable=False,
            server_default="MONTHLY",
        ),
    )
    op.add_column(
        "items",
        sa.Column("last_actualized_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        "ck_items_actualization_frequency",
        "items",
        "actualization_frequency in ('DAILY','WEEKLY','MONTHLY')",
    )
    op.execute(
        """
        UPDATE items AS i
        SET last_actualized_at = COALESCE(
            (
                SELECT MAX(c.checkpoint_at)
                FROM item_balance_checkpoints AS c
                WHERE c.item_id = i.id
            ),
            (
                SELECT MAX(m.created_at)
                FROM item_market_values AS m
                WHERE m.item_id = i.id
            ),
            i.created_at
        )
        """
    )
    op.alter_column("items", "last_actualized_at", nullable=False)

    op.add_column(
        "users",
        sa.Column(
            "actualization_reminders_enabled",
            sa.Boolean(),
            nullable=False,
            server_default="true",
        ),
    )
    op.add_column(
        "users",
        sa.Column("actualization_reminder_sent_on", sa.Date(), nullable=True),
    )
    op.add_column(
        "ai_chat_threads",
        sa.Column("last_read_message_id", sa.BigInteger(), nullable=True),
    )
    op.create_table(
        "push_subscriptions",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("p256dh", sa.Text(), nullable=False),
        sa.Column("auth", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("endpoint", name="ux_push_subscriptions_endpoint"),
    )
    op.create_index("ix_push_subscriptions_user_id", "push_subscriptions", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_push_subscriptions_user_id", table_name="push_subscriptions")
    op.drop_table("push_subscriptions")
    op.drop_column("ai_chat_threads", "last_read_message_id")
    op.drop_column("users", "actualization_reminder_sent_on")
    op.drop_column("users", "actualization_reminders_enabled")
    op.drop_constraint("ck_items_actualization_frequency", "items", type_="check")
    op.drop_column("items", "last_actualized_at")
    op.drop_column("items", "actualization_frequency")
