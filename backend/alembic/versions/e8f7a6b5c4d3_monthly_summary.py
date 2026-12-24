"""monthly summary report: reminders and viewed month

Revision ID: e8f7a6b5c4d3
Revises: x9y8z7a6b5c4
Create Date: 2026-12-24
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "e8f7a6b5c4d3"
down_revision = "x9y8z7a6b5c4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "monthly_summary_reminders_enabled",
            sa.Boolean(),
            server_default="true",
            nullable=False,
        ),
    )
    op.add_column(
        "users",
        sa.Column("monthly_summary_reminder_sent_on", sa.Date(), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "monthly_summary_reminder_hour",
            sa.Integer(),
            server_default="8",
            nullable=False,
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "monthly_summary_reminder_time",
            sa.String(length=5),
            server_default="08:00",
            nullable=False,
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "monthly_summary_reminder_timezone",
            sa.String(length=64),
            server_default="Europe/Moscow",
            nullable=False,
        ),
    )
    op.add_column(
        "users",
        sa.Column("monthly_summary_last_viewed_month", sa.String(length=7), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "monthly_summary_last_viewed_month")
    op.drop_column("users", "monthly_summary_reminder_timezone")
    op.drop_column("users", "monthly_summary_reminder_time")
    op.drop_column("users", "monthly_summary_reminder_hour")
    op.drop_column("users", "monthly_summary_reminder_sent_on")
    op.drop_column("users", "monthly_summary_reminders_enabled")
