"""Discard a confirmed duplicate profile within the caller's transaction."""

from sqlalchemy import delete, inspect, select, text
from sqlalchemy.orm import Session

from models import User


def discard_duplicate(db: Session, source: User) -> None:
    # Other directly owned rows and OAuth grants cascade from users.
    # Explicit cleanup is restricted to rows owned by the discarded profile.
    tables = User.metadata.tables
    for name in (
        "budget_reminder_sends",
        "deposit_reminder_sends",
        "item_market_values",
        "item_balance_checkpoints",
        "broker_imported_operations",
        "broker_position_links",
        "broker_account_links",
        "transactions",
        "limits",
        "user_category_state",
        "user_counterparty_state",
        "items",
        "categories",
        "counterparties",
        "plans",
        "onboarding_states",
        "net_worth_snapshots",
    ):
        table = tables[name]
        if name.startswith("broker_"):
            integrations = tables["user_integrations"]
            condition = table.c.integration_id.in_(
                select(integrations.c.id).where(integrations.c.user_id == source.id)
            )
        else:
            owner = table.c.owner_user_id if "owner_user_id" in table.c else table.c.user_id
            condition = owner == source.id
        if name == "items" and inspect(db.connection()).has_table("item_market_value_history"):
            db.execute(text(
                "DELETE FROM item_market_value_history WHERE item_id IN "
                "(SELECT id FROM items WHERE user_id = :user_id)"
            ), {"user_id": source.id})
        db.execute(delete(table).where(condition))
    db.execute(delete(User.__table__).where(User.__table__.c.id == source.id))
