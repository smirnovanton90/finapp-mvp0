"""Store profile changes proposed by OAuth providers."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "f259_profile_review"
down_revision = "f259_vk_id"


def upgrade() -> None:
    op.create_table(
        "provider_profile_reviews",
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("provider", sa.String(16), primary_key=True),
        sa.Column("subject", sa.String(64), nullable=False),
        sa.Column("version", sa.String(40), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ignored", postgresql.JSONB(), nullable=False),
        sa.Column("proposed", postgresql.JSONB(), nullable=False),
        sa.Column("baseline", postgresql.JSONB(), nullable=False),
        sa.Column("photo_data", sa.LargeBinary(), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("provider_profile_reviews")
