"""Drop plans.related_item_id — plan is not tied to a single asset.

Revision ID: q7r8s9t0u1v2
Revises: p6q7r8s9t0u1
Create Date: 2026-12-12
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "q7r8s9t0u1v2"
down_revision = "p6q7r8s9t0u1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index("ix_plans_related_item_id", table_name="plans")
    op.drop_constraint("plans_related_item_id_fkey", "plans", type_="foreignkey")
    op.drop_column("plans", "related_item_id")


def downgrade() -> None:
    op.add_column(
        "plans",
        sa.Column("related_item_id", sa.BigInteger(), nullable=True),
    )
    op.create_foreign_key(
        "plans_related_item_id_fkey",
        "plans",
        "items",
        ["related_item_id"],
        ["id"],
    )
    op.create_index("ix_plans_related_item_id", "plans", ["related_item_id"])
