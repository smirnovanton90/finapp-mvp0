"""store notification time and timezone

Revision ID: r7s8t9u0v1w2
Revises: q6r7s8t9u0v1
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "r7s8t9u0v1w2"
down_revision = "q6r7s8t9u0v1"
branch_labels = None
depends_on = None

_TIME_COLUMNS = (
    ("actualization_reminder_time", "actualization_reminder_hour", "08:00"),
    ("planned_payment_reminder_time", "planned_payment_reminder_hour", "08:00"),
    ("upcoming_payment_reminder_time", "upcoming_payment_reminder_hour", "20:00"),
    ("budget_reminder_time", "budget_reminder_hour", "08:00"),
    ("deposit_reminder_time", "deposit_reminder_hour", "08:00"),
    ("period_summary_time", "period_summary_hour", "08:00"),
)

_TZ_COLUMNS = (
    "actualization_reminder_timezone",
    "planned_payment_reminder_timezone",
    "upcoming_payment_reminder_timezone",
    "budget_reminder_timezone",
    "deposit_reminder_timezone",
    "period_summary_timezone",
)


def upgrade() -> None:
    for time_col, hour_col, default in _TIME_COLUMNS:
        op.add_column(
            "users",
            sa.Column(time_col, sa.String(5), nullable=False, server_default=default),
        )
        op.execute(
            f"UPDATE users SET {time_col} = lpad({hour_col}::text, 2, '0') || chr(58) || '00'"
        )
    for tz_col in _TZ_COLUMNS:
        op.add_column(
            "users",
            sa.Column(tz_col, sa.String(64), nullable=False, server_default="Europe/Moscow"),
        )
        op.execute(f"UPDATE users SET {tz_col} = timezone")
    op.execute(
        "UPDATE users SET planned_payment_reminder_repeat = 'DAILY' "
        "WHERE planned_payment_reminder_repeat = 'EVERY_2_DAYS'"
    )


def downgrade() -> None:
    for tz_col in reversed(_TZ_COLUMNS):
        op.drop_column("users", tz_col)
    for time_col, _hour_col, _default in reversed(_TIME_COLUMNS):
        op.drop_column("users", time_col)
