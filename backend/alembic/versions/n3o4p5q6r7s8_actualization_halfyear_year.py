"""allow half-year and yearly actualization frequency

Revision ID: n3o4p5q6r7s8
Revises: m1n2o3p4q5r6
Create Date: 2026-12-19
"""

from __future__ import annotations

from alembic import op

revision = "n3o4p5q6r7s8"
down_revision = "m1n2o3p4q5r6"
branch_labels = None
depends_on = None

_NEW = "actualization_frequency in ('DAILY','WEEKLY','MONTHLY','SEMIANNUAL','YEARLY','NEVER')"
_OLD = "actualization_frequency in ('DAILY','WEEKLY','MONTHLY','NEVER')"


def upgrade() -> None:
    op.drop_constraint("ck_items_actualization_frequency", "items", type_="check")
    op.create_check_constraint(
        "ck_items_actualization_frequency",
        "items",
        _NEW,
    )


def downgrade() -> None:
    op.execute(
        "UPDATE items SET actualization_frequency = 'MONTHLY' "
        "WHERE actualization_frequency in ('SEMIANNUAL', 'YEARLY')"
    )
    op.drop_constraint("ck_items_actualization_frequency", "items", type_="check")
    op.create_check_constraint(
        "ck_items_actualization_frequency",
        "items",
        _OLD,
    )
