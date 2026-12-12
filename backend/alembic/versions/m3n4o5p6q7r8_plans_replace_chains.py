"""plans replace transaction_chains; drop item_plan_settings

Revision ID: m3n4o5p6q7r8
Revises: l2m3n4o5p6q7
Create Date: 2026-12-12

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "m3n4o5p6q7r8"
down_revision: Union[str, Sequence[str], None] = "l2m3n4o5p6q7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "plans",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("related_item_id", sa.BigInteger(), nullable=True),
        sa.Column("source", sa.String(length=20), server_default="MANUAL", nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("source in ('AI','MANUAL')", name="ck_plans_source"),
        sa.ForeignKeyConstraint(["related_item_id"], ["items.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_plans_user_id", "plans", ["user_id"])
    op.create_index("ix_plans_related_item_id", "plans", ["related_item_id"])

    op.add_column("transactions", sa.Column("plan_id", sa.BigInteger(), nullable=True))
    op.add_column(
        "transactions", sa.Column("realizes_planned_id", sa.BigInteger(), nullable=True)
    )
    op.create_foreign_key(
        "fk_transactions_plan_id", "transactions", "plans", ["plan_id"], ["id"]
    )
    op.create_foreign_key(
        "fk_transactions_realizes_planned_id",
        "transactions",
        "transactions",
        ["realizes_planned_id"],
        ["id"],
    )
    op.create_index("ix_transactions_plan_id", "transactions", ["plan_id"])
    op.create_index(
        "ix_transactions_realizes_planned_id", "transactions", ["realizes_planned_id"]
    )

    # Migrate chains → plans; map chain_id → plan_id
    op.execute(
        """
        INSERT INTO plans (id, user_id, name, comment, related_item_id, source, deleted_at, created_at)
        SELECT
            c.id,
            c.user_id,
            c.name,
            c.comment,
            c.related_item_id,
            CASE WHEN c.source = 'AUTO_ITEM' THEN 'MANUAL' ELSE COALESCE(c.source, 'MANUAL') END,
            c.deleted_at,
            c.created_at
        FROM transaction_chains c
        """
    )
    op.execute(
        """
        SELECT setval(
            pg_get_serial_sequence('plans', 'id'),
            GREATEST(COALESCE((SELECT MAX(id) FROM plans), 1), 1)
        )
        """
    )
    op.execute(
        """
        UPDATE transactions
        SET plan_id = chain_id
        WHERE chain_id IS NOT NULL
        """
    )

    # Drop chain FK and column
    op.drop_constraint("fk_transactions_chain_id", "transactions", type_="foreignkey")
    op.drop_column("transactions", "chain_id")

    op.drop_table("transaction_chains")
    op.drop_table("item_plan_settings")


def downgrade() -> None:
    raise NotImplementedError("Downgrade from plans back to chains is not supported")
