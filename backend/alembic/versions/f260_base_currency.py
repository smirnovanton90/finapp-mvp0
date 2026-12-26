"""Add base currency to users and currency to budgets."""

import sqlalchemy as sa
from alembic import op

revision = "f260_base_currency"
down_revision = "f259_profile_review"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    user_columns = {col["name"] for col in inspector.get_columns("users")}
    if "base_currency" not in user_columns:
        op.add_column(
            "users",
            sa.Column(
                "base_currency",
                sa.String(3),
                nullable=False,
                server_default="RUB",
            ),
        )
        op.execute("update users set base_currency = 'RUB' where base_currency is null or base_currency = ''")

    budget_columns = {col["name"] for col in inspector.get_columns("limits")}
    if "currency_code" not in budget_columns:
        op.add_column(
            "limits",
            sa.Column(
                "currency_code",
                sa.String(3),
                nullable=False,
                server_default="RUB",
            ),
        )
        op.execute("update limits set currency_code = 'RUB' where currency_code is null or currency_code = ''")


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    budget_columns = {col["name"] for col in inspector.get_columns("limits")}
    if "currency_code" in budget_columns:
        op.drop_column("limits", "currency_code")

    user_columns = {col["name"] for col in inspector.get_columns("users")}
    if "base_currency" in user_columns:
        op.drop_column("users", "base_currency")
