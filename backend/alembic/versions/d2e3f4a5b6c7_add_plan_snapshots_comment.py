"""add comment to plan_snapshots

Revision ID: d2e3f4a5b6c7
Revises: b9c0d1e2f3a4
Create Date: 2026-12-17
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d2e3f4a5b6c7"
down_revision = "b9c0d1e2f3a4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("plan_snapshots", sa.Column("comment", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("plan_snapshots", "comment")
