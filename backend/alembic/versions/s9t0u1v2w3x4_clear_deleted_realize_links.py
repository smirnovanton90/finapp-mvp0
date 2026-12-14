"""Clear realize links on soft-deleted ACTUALs.

Unique index uq_transactions_realizes_planned_id covers all non-null
realizes_planned_id rows, including soft-deleted. Soft-delete used to leave
the FK set, so linking a new ACTUAL to the same PLANNED hit UniqueViolation
while app-level checks (deleted_at IS NULL) passed.

Revision ID: s9t0u1v2w3x4
Revises: r8s9t0u1v2w3
Create Date: 2026-12-14
"""

from __future__ import annotations

from alembic import op

revision = "s9t0u1v2w3x4"
down_revision = "r8s9t0u1v2w3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Освободить unique-слот, занятый soft-deleted ACTUAL.
    op.execute(
        """
        UPDATE transactions
        SET realizes_planned_id = NULL
        WHERE deleted_at IS NOT NULL
          AND realizes_planned_id IS NOT NULL
        """
    )

    # Снять «осиротевший» REALIZED: статус без живой ACTUAL-связи.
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


def downgrade() -> None:
    # Данные уже очищены; откат не восстанавливает прежние связи.
    pass
