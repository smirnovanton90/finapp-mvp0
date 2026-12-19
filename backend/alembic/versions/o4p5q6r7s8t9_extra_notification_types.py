"""add budget, upcoming payment, deposit and period summary reminders

Revision ID: o4p5q6r7s8t9
Revises: n3o4p5q6r7s8
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "o4p5q6r7s8t9"
down_revision = "n3o4p5q6r7s8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("budget_reminders_enabled", sa.Boolean(), nullable=False, server_default="true"),
    )
    op.add_column(
        "users",
        sa.Column(
            "upcoming_payment_reminders_enabled",
            sa.Boolean(),
            nullable=False,
            server_default="true",
        ),
    )
    op.add_column("users", sa.Column("upcoming_payment_reminder_sent_on", sa.Date(), nullable=True))
    op.add_column(
        "users",
        sa.Column("deposit_reminders_enabled", sa.Boolean(), nullable=False, server_default="true"),
    )
    op.add_column(
        "users",
        sa.Column(
            "period_summary_reminders_enabled",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )
    op.add_column("users", sa.Column("period_summary_weekly_sent_on", sa.Date(), nullable=True))
    op.add_column("users", sa.Column("period_summary_monthly_sent_on", sa.Date(), nullable=True))

    op.create_table(
        "budget_reminder_sends",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), sa.ForeignKey("limits.id"), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("threshold", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint(
            "user_id",
            "goal_id",
            "period_start",
            "threshold",
            name="ux_budget_reminder_sends_period_threshold",
        ),
    )
    op.create_table(
        "deposit_reminder_sends",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("item_id", sa.BigInteger(), sa.ForeignKey("items.id"), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint(
            "user_id",
            "item_id",
            "end_date",
            "kind",
            name="ux_deposit_reminder_sends_item_kind",
        ),
        sa.CheckConstraint("kind in ('ADVANCE','END')", name="ck_deposit_reminder_sends_kind"),
    )
    op.create_table(
        "net_worth_snapshots",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("as_of", sa.Date(), nullable=False),
        sa.Column("net_worth_rub", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("user_id", "as_of", name="ux_net_worth_snapshots_user_day"),
    )


def downgrade() -> None:
    op.drop_table("net_worth_snapshots")
    op.drop_table("deposit_reminder_sends")
    op.drop_table("budget_reminder_sends")
    op.drop_column("users", "period_summary_monthly_sent_on")
    op.drop_column("users", "period_summary_weekly_sent_on")
    op.drop_column("users", "period_summary_reminders_enabled")
    op.drop_column("users", "deposit_reminders_enabled")
    op.drop_column("users", "upcoming_payment_reminder_sent_on")
    op.drop_column("users", "upcoming_payment_reminders_enabled")
    op.drop_column("users", "budget_reminders_enabled")
