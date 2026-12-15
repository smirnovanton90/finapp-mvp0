"""Add plan_snapshots table for immutable plan/budget baselines.

Revision ID: x5y6z7a8b9c0
Revises: v2w3x4y5z6a7
Create Date: 2026-12-15
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "x5y6z7a8b9c0"
down_revision = "v2w3x4y5z6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "plan_snapshots",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("as_of", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reason", sa.String(length=20), nullable=False),
        sa.Column("period_type", sa.String(length=20), nullable=True),
        sa.Column("period_key", sa.String(length=16), nullable=True),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column("label", sa.String(length=200), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "reason in ('period_start', 'on_change', 'manual')",
            name="ck_plan_snapshots_reason",
        ),
        sa.CheckConstraint(
            "(period_type is null) or (period_type in ('WEEKLY', 'MONTHLY', 'YEARLY'))",
            name="ck_plan_snapshots_period_type",
        ),
        sa.CheckConstraint(
            "(reason = 'period_start' and period_type is not null and period_key is not null) "
            "or (reason <> 'period_start' and period_type is null and period_key is null)",
            name="ck_plan_snapshots_period_fields",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_plan_snapshots_user_as_of",
        "plan_snapshots",
        ["user_id", "as_of"],
        unique=False,
    )
    op.create_index(
        "ix_plan_snapshots_user_created",
        "plan_snapshots",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ux_plan_snapshots_period_baseline",
        "plan_snapshots",
        ["user_id", "period_type", "period_key"],
        unique=True,
        postgresql_where=sa.text("reason = 'period_start'"),
    )


def downgrade() -> None:
    op.drop_index(
        "ux_plan_snapshots_period_baseline",
        table_name="plan_snapshots",
        postgresql_where=sa.text("reason = 'period_start'"),
    )
    op.drop_index("ix_plan_snapshots_user_created", table_name="plan_snapshots")
    op.drop_index("ix_plan_snapshots_user_as_of", table_name="plan_snapshots")
    op.drop_table("plan_snapshots")
