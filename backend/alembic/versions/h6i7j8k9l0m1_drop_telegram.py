"""drop telegram bot tables and user fields

Revision ID: h6i7j8k9l0m1
Revises: g5h6i7j8k9l0
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "h6i7j8k9l0m1"
down_revision = "g5h6i7j8k9l0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index("ix_telegram_link_codes_user_id", table_name="telegram_link_codes")
    op.drop_index("ix_telegram_link_codes_code", table_name="telegram_link_codes")
    op.drop_table("telegram_link_codes")
    op.drop_constraint("ck_users_telegram_notify_minute", "users", type_="check")
    op.drop_constraint("ck_users_telegram_notify_hour", "users", type_="check")
    op.drop_column("users", "telegram_notify_enabled")
    op.drop_column("users", "telegram_notify_minute")
    op.drop_column("users", "telegram_notify_hour")
    op.drop_column("users", "telegram_chat_id")


def downgrade() -> None:
    op.add_column("users", sa.Column("telegram_chat_id", sa.BigInteger(), nullable=True))
    op.add_column("users", sa.Column("telegram_notify_hour", sa.Integer(), nullable=True))
    op.add_column("users", sa.Column("telegram_notify_minute", sa.Integer(), nullable=True))
    op.add_column(
        "users",
        sa.Column(
            "telegram_notify_enabled",
            sa.Boolean(),
            nullable=False,
            server_default="true",
        ),
    )
    op.create_check_constraint(
        "ck_users_telegram_notify_hour",
        "users",
        "(telegram_notify_hour is null) or (telegram_notify_hour >= 0 and telegram_notify_hour <= 23)",
    )
    op.create_check_constraint(
        "ck_users_telegram_notify_minute",
        "users",
        "(telegram_notify_minute is null) or (telegram_notify_minute >= 0 and telegram_notify_minute <= 59)",
    )
    op.create_table(
        "telegram_link_codes",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("code", sa.String(length=10), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_telegram_link_codes_code", "telegram_link_codes", ["code"], unique=True)
    op.create_index("ix_telegram_link_codes_user_id", "telegram_link_codes", ["user_id"])
