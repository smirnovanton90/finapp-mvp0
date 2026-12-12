"""add plan direction INCOME/EXPENSE

Revision ID: n4o5p6q7r8s9
Revises: m3n4o5p6q7r8
Create Date: 2026-12-12

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "n4o5p6q7r8s9"
down_revision: Union[str, Sequence[str], None] = "m3n4o5p6q7r8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "plans",
        sa.Column(
            "direction",
            sa.String(length=20),
            server_default="EXPENSE",
            nullable=False,
        ),
    )
    # Infer from linked transactions when possible (majority of INCOME/EXPENSE).
    op.execute(
        """
        UPDATE plans p
        SET direction = sub.inferred
        FROM (
            SELECT
                t.plan_id,
                CASE
                    WHEN SUM(CASE WHEN t.direction = 'INCOME' THEN 1 ELSE 0 END)
                         >= SUM(CASE WHEN t.direction = 'EXPENSE' THEN 1 ELSE 0 END)
                    THEN 'INCOME'
                    ELSE 'EXPENSE'
                END AS inferred
            FROM transactions t
            WHERE t.plan_id IS NOT NULL
              AND t.deleted_at IS NULL
              AND t.direction IN ('INCOME', 'EXPENSE')
            GROUP BY t.plan_id
        ) sub
        WHERE p.id = sub.plan_id
        """
    )
    op.create_check_constraint(
        "ck_plans_direction",
        "plans",
        "direction in ('INCOME','EXPENSE')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_plans_direction", "plans", type_="check")
    op.drop_column("plans", "direction")
