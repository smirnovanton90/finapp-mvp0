"""add actualization reminder sent timestamp and robot persona

Revision ID: l0m1n2o3p4q5
Revises: j8k9l0m1n2o3
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "l0m1n2o3p4q5"
down_revision = "j8k9l0m1n2o3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("actualization_reminder_sent_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        """
        UPDATE ai_chat_messages
        SET persona_id = 'robot'
        WHERE role = 'assistant'
          AND content LIKE 'Сегодня по плану нужно актуализировать%'
        """
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE ai_chat_messages
        SET persona_id = 'finatik'
        WHERE role = 'assistant'
          AND persona_id = 'robot'
          AND content LIKE 'Сегодня по плану нужно актуализировать%'
        """
    )
    op.drop_column("users", "actualization_reminder_sent_at")
