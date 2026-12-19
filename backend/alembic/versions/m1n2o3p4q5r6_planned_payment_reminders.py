"""add planned payment reminder settings

Revision ID: m1n2o3p4q5r6
Revises: l0m1n2o3p4q5
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "m1n2o3p4q5r6"
down_revision = "l0m1n2o3p4q5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "planned_payment_reminders_enabled",
            sa.Boolean(),
            nullable=False,
            server_default="true",
        ),
    )
    op.add_column(
        "users",
        sa.Column("planned_payment_reminder_sent_on", sa.Date(), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "planned_payment_reminder_sent_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "planned_payment_reminder_sent_at")
    op.drop_column("users", "planned_payment_reminder_sent_on")
    op.drop_column("users", "planned_payment_reminders_enabled")
