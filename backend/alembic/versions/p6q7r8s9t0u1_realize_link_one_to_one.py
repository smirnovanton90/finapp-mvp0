"""Enforce one-to-one plan↔fact realize link.

Revision ID: p6q7r8s9t0u1
Revises: o5p6q7r8s9t0
Create Date: 2026-12-12
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "p6q7r8s9t0u1"
down_revision = "o5p6q7r8s9t0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Снять «осиротевший» REALIZED: статус без фактической со связью.
    op.execute(
        """
        UPDATE transactions AS planned
        SET status = 'UNCONFIRMED'
        WHERE planned.transaction_type = 'PLANNED'
          AND planned.status = 'REALIZED'
          AND planned.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1
            FROM transactions AS actual
            WHERE actual.realizes_planned_id = planned.id
              AND actual.deleted_at IS NULL
          )
        """
    )

    # Если несколько ACTUAL указывают на одну PLANNED — оставить самую раннюю связь.
    op.execute(
        """
        WITH ranked AS (
          SELECT
            id,
            ROW_NUMBER() OVER (
              PARTITION BY realizes_planned_id
              ORDER BY created_at ASC NULLS LAST, id ASC
            ) AS rn
          FROM transactions
          WHERE realizes_planned_id IS NOT NULL
            AND deleted_at IS NULL
        )
        UPDATE transactions AS tx
        SET realizes_planned_id = NULL
        FROM ranked
        WHERE tx.id = ranked.id
          AND ranked.rn > 1
        """
    )

    op.create_index(
        "uq_transactions_realizes_planned_id",
        "transactions",
        ["realizes_planned_id"],
        unique=True,
        postgresql_where=sa.text("realizes_planned_id IS NOT NULL"),
        sqlite_where=sa.text("realizes_planned_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_transactions_realizes_planned_id",
        table_name="transactions",
    )
