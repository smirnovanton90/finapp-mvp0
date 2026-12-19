"""allow never actualization frequency

Revision ID: j8k9l0m1n2o3
Revises: i7j8k9l0m1n2
Create Date: 2026-12-19
"""

from __future__ import annotations

from alembic import op

revision = "j8k9l0m1n2o3"
down_revision = "i7j8k9l0m1n2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_items_actualization_frequency", "items", type_="check")
    op.create_check_constraint(
        "ck_items_actualization_frequency",
        "items",
        "actualization_frequency in ('DAILY','WEEKLY','MONTHLY','NEVER')",
    )


def downgrade() -> None:
    op.execute(
        "UPDATE items SET actualization_frequency = 'MONTHLY' "
        "WHERE actualization_frequency = 'NEVER'"
    )
    op.drop_constraint("ck_items_actualization_frequency", "items", type_="check")
    op.create_check_constraint(
        "ck_items_actualization_frequency",
        "items",
        "actualization_frequency in ('DAILY','WEEKLY','MONTHLY')",
    )
