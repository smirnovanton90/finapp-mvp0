"""email auth: purge legacy local users, verification and reset tokens

Revision ID: 9c4e7a1b2d3f
Revises: f4e5d6c7b8a9
Create Date: 2026-12-25
"""

from __future__ import annotations

import logging

import sqlalchemy as sa
from alembic import op
from sqlalchemy.exc import ProgrammingError

revision = "9c4e7a1b2d3f"
down_revision = "f4e5d6c7b8a9"
branch_labels = None
depends_on = None

logger = logging.getLogger("alembic.runtime.migration")


def _execute_cleanup_statement(bind, statement: str) -> None:
    """Выполняет cleanup-запрос, пропуская отсутствующие в БД таблицы/колонки.

    Продовая база может отличаться от локальной набором вспомогательных таблиц
    (например, item_market_value_history). Savepoint не даёт ошибке отменить
    всю транзакцию миграции.
    """
    savepoint = bind.begin_nested()
    try:
        bind.execute(sa.text(statement))
        savepoint.commit()
    except ProgrammingError as exc:
        pgcode = getattr(exc.orig, "pgcode", None)
        savepoint.rollback()
        if pgcode in ("42P01", "42703"):  # undefined_table / undefined_column
            logger.warning(
                "Skipping legacy cleanup statement (missing relation/column): %s",
                statement.split(" WHERE ", 1)[0],
            )
            return
        raise


def _purge_legacy_local_accounts(bind) -> None:
    """Удаляет только старые локальные аккаунты (yandex_id IS NULL).

    Аккаунты Яндекса и все их данные остаются нетронутыми. Данные локальных
    пользователей удаляются в порядке, безопасном для существующих FK.
    """
    bind.execute(
        sa.text(
            """
            CREATE TEMP TABLE _legacy_local_users (id bigint primary key) ON COMMIT DROP;
            INSERT INTO _legacy_local_users (id)
            SELECT id FROM users WHERE yandex_id IS NULL;
            """
        )
    )

    statements = [
        # self-references / перекрёстные ссылки внутри удаляемых данных
        "UPDATE transactions SET parent_transaction_id = NULL "
        "WHERE parent_transaction_id IN (SELECT id FROM transactions WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "UPDATE transactions SET realizes_planned_id = NULL "
        "WHERE realizes_planned_id IN (SELECT id FROM transactions WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "UPDATE items SET card_account_id = NULL WHERE card_account_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "UPDATE items SET interest_payout_account_id = NULL WHERE interest_payout_account_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "UPDATE items SET opening_counterparty_item_id = NULL WHERE opening_counterparty_item_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "UPDATE categories SET parent_id = NULL WHERE parent_id IN (SELECT id FROM categories WHERE owner_user_id IN (SELECT id FROM _legacy_local_users))",
        # дети активов/планов/интеграций
        "DELETE FROM broker_imported_operations WHERE transaction_id IN (SELECT id FROM transactions WHERE user_id IN (SELECT id FROM _legacy_local_users)) "
        "OR integration_id IN (SELECT id FROM user_integrations WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM broker_account_links WHERE item_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users)) "
        "OR integration_id IN (SELECT id FROM user_integrations WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM broker_position_links WHERE item_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users)) "
        "OR integration_id IN (SELECT id FROM user_integrations WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM deposit_reminder_sends WHERE user_id IN (SELECT id FROM _legacy_local_users) "
        "OR item_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM budget_reminder_sends WHERE user_id IN (SELECT id FROM _legacy_local_users) "
        "OR goal_id IN (SELECT id FROM limits WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM item_market_value_history WHERE item_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM item_market_values WHERE user_id IN (SELECT id FROM _legacy_local_users) "
        "OR item_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM item_balance_checkpoints WHERE user_id IN (SELECT id FROM _legacy_local_users) "
        "OR item_id IN (SELECT id FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM user_integrations WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        # AI-чат
        "DELETE FROM ai_chat_actions WHERE user_id IN (SELECT id FROM _legacy_local_users) "
        "OR thread_id IN (SELECT id FROM ai_chat_threads WHERE user_id IN (SELECT id FROM _legacy_local_users)) "
        "OR tool_message_id IN (SELECT m.id FROM ai_chat_messages m JOIN ai_chat_threads t ON t.id = m.thread_id WHERE t.user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM ai_chat_messages WHERE thread_id IN (SELECT id FROM ai_chat_threads WHERE user_id IN (SELECT id FROM _legacy_local_users))",
        "DELETE FROM ai_chat_threads WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM ai_provider_connections WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM ai_user_memories WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM ai_token_usage_events WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM ai_user_token_balances WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        # основные сущности пользователя
        "DELETE FROM transactions WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM user_category_state WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM limits WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM categories WHERE owner_user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM items WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM user_counterparty_state WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM counterparties WHERE owner_user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM plans WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM plan_snapshots WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM onboarding_states WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM net_worth_snapshots WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM push_subscriptions WHERE user_id IN (SELECT id FROM _legacy_local_users)",
        "DELETE FROM users WHERE id IN (SELECT id FROM _legacy_local_users)",
    ]
    for statement in statements:
        _execute_cleanup_statement(bind, statement)


def upgrade() -> None:
    bind = op.get_bind()
    _purge_legacy_local_accounts(bind)

    op.add_column("users", sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("email_source", sa.String(length=16), nullable=True))
    op.add_column(
        "users",
        sa.Column("token_version", sa.Integer(), server_default="0", nullable=False),
    )

    # Яндекс-почта считается подтверждённой провайдером; локальные email не доверяем.
    bind.execute(
        sa.text(
            """
            UPDATE users
            SET email = NULLIF(lower(btrim(email)), '')
            WHERE email IS NOT NULL;
            UPDATE users
            SET email_verified_at = COALESCE(email_verified_at, now()),
                email_source = 'YANDEX'
            WHERE yandex_id IS NOT NULL AND email IS NOT NULL;
            """
        )
    )
    duplicates = bind.execute(
        sa.text(
            """
            SELECT lower(email) AS email, count(*) AS cnt
            FROM users
            WHERE email IS NOT NULL
            GROUP BY lower(email)
            HAVING count(*) > 1
            """
        )
    ).all()
    if duplicates:
        # Не выводим сами адреса в текст ошибки.
        raise RuntimeError(
            "Нельзя создать уникальный индекс по email: найдены дублирующиеся адреса "
            f"({len(duplicates)} групп). Устраните дубли и повторите миграцию."
        )
    bind.execute(
        sa.text(
            "CREATE UNIQUE INDEX ux_users_email_lower_unique "
            "ON users (lower(email)) WHERE email IS NOT NULL"
        )
    )

    op.create_table(
        "pending_registrations",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("email", sa.String(length=254), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(length=256), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=True),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("code_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_table(
        "email_change_requests",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("new_email", sa.String(length=254), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("code_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_table(
        "password_reset_tokens",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_password_reset_tokens_user_id", "password_reset_tokens", ["user_id"])
    op.create_table(
        "auth_rate_limit_events",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("action", sa.String(length=48), nullable=False),
        sa.Column("key_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index(
        "ix_auth_rate_limit_events_lookup",
        "auth_rate_limit_events",
        ["action", "key_hash", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_auth_rate_limit_events_lookup", table_name="auth_rate_limit_events")
    op.drop_table("auth_rate_limit_events")
    op.drop_index("ix_password_reset_tokens_user_id", table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")
    op.drop_table("email_change_requests")
    op.drop_table("pending_registrations")
    op.execute("DROP INDEX IF EXISTS ux_users_email_lower_unique")
    op.drop_column("users", "token_version")
    op.drop_column("users", "email_source")
    op.drop_column("users", "email_verified_at")
