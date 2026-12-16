"""add SKIPPED transaction status for closing planned without actual

Revision ID: z7a8b9c0d1e2
Revises: y6z7a8b9c0d1
Create Date: 2026-12-16
"""

from __future__ import annotations

from alembic import op

revision = "z7a8b9c0d1e2"
down_revision = "y6z7a8b9c0d1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_transactions_status", "transactions", type_="check")
    op.create_check_constraint(
        "ck_transactions_status",
        "transactions",
        "status in ('CONFIRMED','UNCONFIRMED','REALIZED','SKIPPED')",
    )


def downgrade() -> None:
    op.execute(
        "UPDATE transactions SET status = 'UNCONFIRMED' "
        "WHERE status = 'SKIPPED'"
    )
    op.drop_constraint("ck_transactions_status", "transactions", type_="check")
    op.create_check_constraint(
        "ck_transactions_status",
        "transactions",
        "status in ('CONFIRMED','UNCONFIRMED','REALIZED')",
    )
