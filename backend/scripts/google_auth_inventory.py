"""Инвентаризация Google-профилей перед удалением google_sub (FIN-197).

Выводит только агрегаты: количество профилей и строк связанных данных.
Ни логины, ни email, ни идентификаторы не печатаются.

Запуск:
    cd backend
    .venv/Scripts/python scripts/google_auth_inventory.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import sqlalchemy as sa
from dotenv import load_dotenv

load_dotenv()

from db import engine  # noqa: E402

GOOGLE_ONLY_SQL = """
    SELECT count(*)
    FROM users
    WHERE google_sub IS NOT NULL
      AND yandex_id IS NULL
      AND (password_hash IS NULL OR password_hash = '' OR login IS NULL)
"""

GOOGLE_WITH_ALT_SQL = """
    SELECT count(*)
    FROM users
    WHERE google_sub IS NOT NULL
      AND yandex_id IS NULL
      AND password_hash IS NOT NULL
      AND password_hash <> ''
      AND login IS NOT NULL
"""


def _user_id_tables(conn) -> list[str]:
    rows = conn.execute(
        sa.text(
            """
            SELECT table_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND column_name IN ('user_id', 'owner_user_id')
              AND table_name <> 'users'
            ORDER BY table_name
            """
        )
    ).scalars().all()
    return sorted(set(rows))


def main() -> None:
    with engine.connect() as conn:
        has_google_sub = conn.execute(
            sa.text(
                """
                SELECT count(*)
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = 'users'
                  AND column_name = 'google_sub'
                """
            )
        ).scalar_one()
        if not has_google_sub:
            print("Колонка users.google_sub уже удалена — Google-профилей не осталось.")
            return
        totals = conn.execute(
            sa.text(
                """
                SELECT
                    count(*) AS total_users,
                    count(google_sub) AS google_linked,
                    count(*) FILTER (
                        WHERE google_sub IS NOT NULL
                          AND yandex_id IS NOT NULL
                    ) AS google_with_yandex,
                    count(*) FILTER (
                        WHERE google_sub IS NOT NULL
                          AND login IS NOT NULL
                          AND password_hash IS NOT NULL
                          AND password_hash <> ''
                    ) AS google_with_password,
                    count(*) FILTER (
                        WHERE google_sub IS NOT NULL
                          AND photo_url ILIKE '%googleusercontent.com%'
                    ) AS google_photo_urls
                FROM users
                """
            )
        ).mappings().one()
        google_only = conn.execute(sa.text(GOOGLE_ONLY_SQL)).scalar_one()
        google_with_alt = conn.execute(sa.text(GOOGLE_WITH_ALT_SQL)).scalar_one()

        print("Инвентаризация Google-авторизации (только агрегаты)")
        print(f"  всего пользователей: {totals['total_users']}")
        print(f"  с google_sub: {totals['google_linked']}")
        print(f"  с Яндекс-входом: {totals['google_with_yandex']}")
        print(f"  с парольным входом: {totals['google_with_password']}")
        print(f"  с внешним фото (googleusercontent): {totals['google_photo_urls']}")
        print(f"  без другого рабочего входа: {google_only}")
        print(f"  с другим рабочим входом: {google_with_alt}")

        print("Данные google-профилей по таблицам (суммарно по всем google-профилям):")
        for table in _user_id_tables(conn):
            column = conn.execute(
                sa.text(
                    """
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = :table
                      AND column_name IN ('user_id', 'owner_user_id')
                    ORDER BY CASE column_name WHEN 'user_id' THEN 0 ELSE 1 END
                    LIMIT 1
                    """
                ),
                {"table": table},
            ).scalar_one()
            quoted_table = '"' + table.replace('"', '""') + '"'
            quoted_column = '"' + column.replace('"', '""') + '"'
            count = conn.execute(
                sa.text(
                    f"""
                    SELECT count(*)
                    FROM {quoted_table} t
                    JOIN users u ON u.id = t.{quoted_column}
                    WHERE u.google_sub IS NOT NULL
                    """
                )
            ).scalar_one()
            if count:
                print(f"  {table}: {count}")


if __name__ == "__main__":
    main()
