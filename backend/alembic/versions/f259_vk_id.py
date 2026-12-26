"""Add a stable VK ID identifier to users."""

import sqlalchemy as sa
from alembic import op

revision = "f259_vk_id"
down_revision = "9c4e7a1b2d3f"


def upgrade() -> None:
    op.add_column("users", sa.Column("vk_id", sa.String(64), nullable=True))
    op.create_unique_constraint("uq_users_vk_id", "users", ["vk_id"])


def downgrade() -> None:
    op.drop_constraint("uq_users_vk_id", "users", type_="unique")
    op.drop_column("users", "vk_id")
