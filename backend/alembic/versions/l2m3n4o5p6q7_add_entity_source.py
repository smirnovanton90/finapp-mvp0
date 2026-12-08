"""add source to items, counterparties, categories, limits

Revision ID: l2m3n4o5p6q7
Revises: k1l2m3n4o5p6
Create Date: 2026-12-08

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "l2m3n4o5p6q7"
down_revision: Union[str, Sequence[str], None] = "k1l2m3n4o5p6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "items",
        sa.Column("source", sa.String(length=20), nullable=False, server_default="MANUAL"),
    )
    op.add_column(
        "counterparties",
        sa.Column("source", sa.String(length=20), nullable=False, server_default="MANUAL"),
    )
    op.add_column(
        "categories",
        sa.Column("source", sa.String(length=20), nullable=False, server_default="MANUAL"),
    )
    op.add_column(
        "limits",
        sa.Column("source", sa.String(length=20), nullable=False, server_default="MANUAL"),
    )


def downgrade() -> None:
    op.drop_column("limits", "source")
    op.drop_column("categories", "source")
    op.drop_column("counterparties", "source")
    op.drop_column("items", "source")
