"""add per-notification time and frequency settings

Revision ID: p5q6r7s8t9u0
Revises: o4p5q6r7s8t9
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "p5q6r7s8t9u0"
down_revision = "o4p5q6r7s8t9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("actualization_reminder_hour", sa.Integer(), nullable=False, server_default="8"))
    op.add_column("users", sa.Column("actualization_reminder_repeat", sa.String(16), nullable=False, server_default="DAILY"))
    op.add_column("users", sa.Column("planned_payment_reminder_hour", sa.Integer(), nullable=False, server_default="8"))
    op.add_column("users", sa.Column("planned_payment_reminder_repeat", sa.String(16), nullable=False, server_default="DAILY"))
    op.add_column("users", sa.Column("upcoming_payment_reminder_hour", sa.Integer(), nullable=False, server_default="20"))
    op.add_column("users", sa.Column("upcoming_payment_horizon_days", sa.Integer(), nullable=False, server_default="3"))
    op.add_column("users", sa.Column("budget_reminder_mode", sa.String(16), nullable=False, server_default="IMMEDIATE"))
    op.add_column("users", sa.Column("budget_reminder_hour", sa.Integer(), nullable=False, server_default="8"))
    op.add_column("users", sa.Column("deposit_reminder_hour", sa.Integer(), nullable=False, server_default="8"))
    op.add_column("users", sa.Column("deposit_reminder_advance_days", sa.Integer(), nullable=False, server_default="3"))
    op.add_column("users", sa.Column("period_summary_hour", sa.Integer(), nullable=False, server_default="8"))
    op.add_column("users", sa.Column("period_summary_frequency", sa.String(16), nullable=False, server_default="BOTH"))
    op.add_column("users", sa.Column("period_summary_weekday", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("users", "period_summary_weekday")
    op.drop_column("users", "period_summary_frequency")
    op.drop_column("users", "period_summary_hour")
    op.drop_column("users", "deposit_reminder_advance_days")
    op.drop_column("users", "deposit_reminder_hour")
    op.drop_column("users", "budget_reminder_hour")
    op.drop_column("users", "budget_reminder_mode")
    op.drop_column("users", "upcoming_payment_horizon_days")
    op.drop_column("users", "upcoming_payment_reminder_hour")
    op.drop_column("users", "planned_payment_reminder_repeat")
    op.drop_column("users", "planned_payment_reminder_hour")
    op.drop_column("users", "actualization_reminder_repeat")
    op.drop_column("users", "actualization_reminder_hour")
