"""add deleted_at to plan_snapshots

Revision ID: e3f4a5b6c7d8
Revises: d2e3f4a5b6c7
Create Date: 2026-12-18
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "e3f4a5b6c7d8"
down_revision = "d2e3f4a5b6c7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "plan_snapshots",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    # Soft-deleted period baselines must free the unique slot.
    op.drop_index(
        "ux_plan_snapshots_period_baseline",
        table_name="plan_snapshots",
    )
    op.create_index(
        "ux_plan_snapshots_period_baseline",
        "plan_snapshots",
        ["user_id", "period_type", "period_key"],
        unique=True,
        postgresql_where=sa.text(
            "reason = 'period_start' AND deleted_at IS NULL"
        ),
    )


def downgrade() -> None:
    op.drop_index(
        "ux_plan_snapshots_period_baseline",
        table_name="plan_snapshots",
    )
    op.create_index(
        "ux_plan_snapshots_period_baseline",
        "plan_snapshots",
        ["user_id", "period_type", "period_key"],
        unique=True,
        postgresql_where=sa.text("reason = 'period_start'"),
    )
    op.drop_column("plan_snapshots", "deleted_at")
