"""add mcp personal access tokens and AI_MCP_IMPORT source

Revision ID: f8a9b0c1d2e3
Revises: e7f8a9b0c1d2
Create Date: 2026-12-07

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision: str = "f8a9b0c1d2e3"
down_revision: Union[str, Sequence[str], None] = "e7f8a9b0c1d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "mcp_personal_access_tokens",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("token_prefix", sa.String(length=32), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "scopes",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default="[]",
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index(
        "ix_mcp_personal_access_tokens_user_id",
        "mcp_personal_access_tokens",
        ["user_id"],
    )

    op.drop_constraint("ck_transactions_source", "transactions", type_="check")
    op.create_check_constraint(
        "ck_transactions_source",
        "transactions",
        "(source IS NULL) OR (source IN ("
        "'AUTO_ITEM_OPENING','AUTO_ITEM_CLOSING','AUTO_ITEM_COMMISSION','MANUAL',"
        "'TBANK_IMPORT','AI_MCP_IMPORT'"
        "))",
    )


def downgrade() -> None:
    op.drop_constraint("ck_transactions_source", "transactions", type_="check")
    op.execute(
        """
        UPDATE transactions SET source = NULL
        WHERE source = 'AI_MCP_IMPORT';
        """
    )
    op.create_check_constraint(
        "ck_transactions_source",
        "transactions",
        "(source IS NULL) OR (source IN ("
        "'AUTO_ITEM_OPENING','AUTO_ITEM_CLOSING','AUTO_ITEM_COMMISSION','MANUAL','TBANK_IMPORT'"
        "))",
    )

    op.drop_index(
        "ix_mcp_personal_access_tokens_user_id",
        table_name="mcp_personal_access_tokens",
    )
    op.drop_table("mcp_personal_access_tokens")
