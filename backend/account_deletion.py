"""Delete a user profile and all data it owns within the caller's transaction."""

from sqlalchemy import delete, inspect, or_, select, text, update
from sqlalchemy.orm import Session

from models import User


def delete_user_account(db: Session, user: User) -> None:
    tables = User.metadata.tables
    existing = set(inspect(db.connection()).get_table_names())
    user_id = user.id

    def get(name: str):
        return tables.get(name) if name in existing else None

    def delete_owned(name: str, owner_column: str = "user_id") -> None:
        table = get(name)
        if table is not None:
            db.execute(
                delete(table)
                .where(table.c[owner_column] == user_id)
                .execution_options(synchronize_session=False)
            )

    transactions = get("transactions")
    items = get("items")
    categories = get("categories")
    integrations = get("user_integrations")

    # Legacy optional table that is not part of the SQLAlchemy metadata.
    if "item_market_value_history" in existing and items is not None:
        db.execute(
            text(
                "DELETE FROM item_market_value_history WHERE item_id IN "
                "(SELECT id FROM items WHERE user_id = :user_id)"
            ),
            {"user_id": user_id},
        )

    # Break self-references inside rows owned by the profile before deleting them.
    if transactions is not None:
        db.execute(
            update(transactions)
            .where(transactions.c.user_id == user_id)
            .values(parent_transaction_id=None, realizes_planned_id=None)
            .execution_options(synchronize_session=False)
        )
    if items is not None:
        db.execute(
            update(items)
            .where(items.c.user_id == user_id)
            .values(
                card_account_id=None,
                interest_payout_account_id=None,
                opening_counterparty_item_id=None,
            )
            .execution_options(synchronize_session=False)
        )
    if categories is not None:
        db.execute(
            update(categories)
            .where(categories.c.owner_user_id == user_id)
            .values(parent_id=None)
            .execution_options(synchronize_session=False)
        )

    # Rows referencing integrations, items and transactions go before those tables.
    delete_owned("budget_reminder_sends")
    delete_owned("deposit_reminder_sends")

    integration_ids = (
        select(integrations.c.id).where(integrations.c.user_id == user_id)
        if integrations is not None
        else None
    )
    item_ids = (
        select(items.c.id).where(items.c.user_id == user_id)
        if items is not None
        else None
    )
    transaction_ids = (
        select(transactions.c.id).where(transactions.c.user_id == user_id)
        if transactions is not None
        else None
    )

    imported_operations = get("broker_imported_operations")
    if imported_operations is not None:
        conditions = []
        if integration_ids is not None and "integration_id" in imported_operations.c:
            conditions.append(imported_operations.c.integration_id.in_(integration_ids))
        if transaction_ids is not None and "transaction_id" in imported_operations.c:
            conditions.append(imported_operations.c.transaction_id.in_(transaction_ids))
        if conditions:
            db.execute(
                delete(imported_operations)
                .where(or_(*conditions))
                .execution_options(synchronize_session=False)
            )

    for name in ("broker_account_links", "broker_position_links"):
        table = get(name)
        if table is None:
            continue
        conditions = []
        if integration_ids is not None and "integration_id" in table.c:
            conditions.append(table.c.integration_id.in_(integration_ids))
        if item_ids is not None and "item_id" in table.c:
            conditions.append(table.c.item_id.in_(item_ids))
        if conditions:
            db.execute(
                delete(table)
                .where(or_(*conditions))
                .execution_options(synchronize_session=False)
            )

    for name in ("item_market_values", "item_balance_checkpoints"):
        table = get(name)
        if table is None:
            continue
        conditions = [table.c.user_id == user_id]
        if item_ids is not None and "item_id" in table.c:
            conditions.append(table.c.item_id.in_(item_ids))
        db.execute(
            delete(table)
            .where(or_(*conditions))
            .execution_options(synchronize_session=False)
        )

    delete_owned("ai_chat_actions")
    threads = get("ai_chat_threads")
    messages = get("ai_chat_messages")
    if threads is not None and messages is not None:
        thread_ids = select(threads.c.id).where(threads.c.user_id == user_id)
        db.execute(
            delete(messages)
            .where(messages.c.thread_id.in_(thread_ids))
            .execution_options(synchronize_session=False)
        )
    for name in (
        "ai_chat_threads",
        "ai_provider_connections",
        "ai_user_memories",
        "ai_token_usage_events",
        "ai_user_token_balances",
        "mcp_personal_access_tokens",
        "mcp_oauth_auth_codes",
        "mcp_oauth_tokens",
        "mcp_oauth_login_sessions",
        "plan_snapshots",
        "push_subscriptions",
        "provider_profile_reviews",
        "email_change_requests",
        "password_reset_tokens",
    ):
        delete_owned(name)

    # Profile-owned accounting data. Order avoids foreign-key references between tables.
    delete_owned("transactions")
    delete_owned("user_category_state")
    delete_owned("user_counterparty_state")
    delete_owned("plans")
    delete_owned("limits")
    delete_owned("items")
    delete_owned("categories", owner_column="owner_user_id")
    delete_owned("counterparties", owner_column="owner_user_id")
    delete_owned("user_integrations")
    delete_owned("onboarding_states")
    delete_owned("net_worth_snapshots")

    db.execute(
        delete(User.__table__)
        .where(User.__table__.c.id == user_id)
        .execution_options(synchronize_session=False)
    )
