"""drop google_sub and its unique constraint

Revision ID: t9u0v1w2x3y4
Revises: s8t9u0v1w2x3
Create Date: 2026-12-21

Перед удалением поля проверяет, что среди профилей с google_sub не осталось
пользователей без другого рабочего входа (пароль или Яндекс). Если такие есть,
миграция останавливается: сначала нужно подтвердить переход по FIN-11.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "t9u0v1w2x3y4"
down_revision = "s8t9u0v1w2x3"
branch_labels = None
depends_on = None


def _assert_google_profiles_transitioned(bind) -> None:
    row = bind.execute(
        sa.text(
            """
            SELECT
                count(*) FILTER (WHERE google_sub IS NOT NULL) AS google_linked,
                count(*) FILTER (
                    WHERE google_sub IS NOT NULL
                      AND yandex_id IS NULL
                      AND (password_hash IS NULL OR password_hash = '' OR login IS NULL)
                ) AS google_only
            FROM users
            """
        )
    ).mappings().one()
    if row["google_only"]:
        # Только агрегаты, без идентификаторов и персональных данных.
        raise RuntimeError(
            "Удаление google_sub остановлено: "
            f"google-профилей {row['google_linked']}, "
            f"без другого рабочего входа {row['google_only']}. "
            "Подтвердите переход существующих аккаунтов по FIN-11 и повторите миграцию."
        )


def _drop_google_sub_constraints(bind) -> None:
    names = bind.execute(
        sa.text(
            """
            SELECT conname
            FROM pg_constraint
            WHERE conrelid = 'users'::regclass
              AND contype = 'u'
              AND pg_get_constraintdef(oid) ILIKE '%google_sub%'
            """
        )
    ).scalars().all()
    for name in names:
        quoted = name.replace('"', '""')
        bind.execute(sa.text(f'ALTER TABLE users DROP CONSTRAINT IF EXISTS "{quoted}"'))


def upgrade() -> None:
    bind = op.get_bind()
    _assert_google_profiles_transitioned(bind)
    _drop_google_sub_constraints(bind)
    op.drop_column("users", "google_sub")


def downgrade() -> None:
    op.add_column("users", sa.Column("google_sub", sa.String(length=64), nullable=True))
    op.create_unique_constraint("users_google_sub_key", "users", ["google_sub"])
