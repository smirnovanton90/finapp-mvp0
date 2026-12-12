"""add photo fields to plans

Revision ID: o5p6q7r8s9t0
Revises: n4o5p6q7r8s9
Create Date: 2026-12-12

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "o5p6q7r8s9t0"
down_revision: Union[str, Sequence[str], None] = "n4o5p6q7r8s9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "plans", sa.Column("photo_mime", sa.String(length=50), nullable=True)
    )
    op.add_column(
        "plans", sa.Column("photo_data", sa.LargeBinary(), nullable=True)
    )
    op.add_column(
        "plans",
        sa.Column("photo_updated_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("plans", "photo_updated_at")
    op.drop_column("plans", "photo_data")
    op.drop_column("plans", "photo_mime")
