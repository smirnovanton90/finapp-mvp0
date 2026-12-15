"""Simplify counterparties: synonyms for inn/full_name, is_bank, drop legacy fields.

Revision ID: u1v2w3x4y5z6
Revises: t0u1v2w3x4y5
Create Date: 2026-03-15
"""

from __future__ import annotations

import json

import sqlalchemy as sa
from alembic import op

revision = "u1v2w3x4y5z6"
down_revision = "t0u1v2w3x4y5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "counterparties",
        sa.Column(
            "is_bank",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )

    conn = op.get_bind()

    # Mark banks from industry "Банки"
    conn.execute(
        sa.text(
            """
            UPDATE counterparties AS c
            SET is_bank = true
            FROM counterparty_industries AS i
            WHERE c.industry_id = i.id
              AND i.name = 'Банки'
            """
        )
    )

    rows = conn.execute(
        sa.text(
            """
            SELECT id, entity_type, name, inn, full_name, first_name, last_name,
                   middle_name, synonyms
            FROM counterparties
            """
        )
    ).mappings().all()

    for row in rows:
        synonyms_raw = row["synonyms"]
        if isinstance(synonyms_raw, str):
            try:
                synonyms = json.loads(synonyms_raw)
            except Exception:
                synonyms = []
        elif isinstance(synonyms_raw, list):
            synonyms = list(synonyms_raw)
        else:
            synonyms = []

        seen = {
            str(s).strip().lower()
            for s in synonyms
            if isinstance(s, str) and s.strip()
        }
        new_synonyms = [
            str(s).strip()
            for s in synonyms
            if isinstance(s, str) and s.strip()
        ]

        for candidate in (row["inn"], row["full_name"]):
            if not candidate:
                continue
            value = str(candidate).strip()
            if not value:
                continue
            key = value.lower()
            if key in seen:
                continue
            seen.add(key)
            new_synonyms.append(value)

        name = row["name"] or ""
        if row["entity_type"] == "PERSON":
            parts = [
                (row["last_name"] or "").strip(),
                (row["first_name"] or "").strip(),
            ]
            rebuilt = " ".join(p for p in parts if p)
            if rebuilt:
                name = rebuilt

        conn.execute(
            sa.text(
                """
                UPDATE counterparties
                SET synonyms = CAST(:synonyms AS jsonb),
                    name = :name
                WHERE id = :id
                """
            ),
            {
                "id": row["id"],
                "name": name,
                "synonyms": json.dumps(new_synonyms, ensure_ascii=False),
            },
        )

    op.drop_index("ux_counterparties_owner_inn", table_name="counterparties")

    op.drop_constraint(
        "fk_counterparties_industry_id",
        "counterparties",
        type_="foreignkey",
    )
    op.drop_column("counterparties", "inn")
    op.drop_column("counterparties", "full_name")
    op.drop_column("counterparties", "legal_form")
    op.drop_column("counterparties", "middle_name")
    op.drop_column("counterparties", "industry_id")
    op.drop_column("counterparties", "license_status")

    op.drop_table("counterparty_industries")


def downgrade() -> None:
    op.create_table(
        "counterparty_industries",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("name"),
    )

    op.add_column(
        "counterparties",
        sa.Column("license_status", sa.String(length=40), nullable=True),
    )
    op.add_column(
        "counterparties",
        sa.Column("industry_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "counterparties",
        sa.Column("middle_name", sa.String(length=100), nullable=True),
    )
    op.add_column(
        "counterparties",
        sa.Column("legal_form", sa.String(length=200), nullable=True),
    )
    op.add_column(
        "counterparties",
        sa.Column("full_name", sa.String(length=300), nullable=True),
    )
    op.add_column(
        "counterparties",
        sa.Column("inn", sa.String(length=12), nullable=True),
    )
    op.create_foreign_key(
        "fk_counterparties_industry_id",
        "counterparties",
        "counterparty_industries",
        ["industry_id"],
        ["id"],
    )
    op.create_index(
        "ux_counterparties_owner_inn",
        "counterparties",
        ["owner_user_id", "inn"],
        unique=True,
        postgresql_where=sa.text("inn IS NOT NULL"),
    )
    op.drop_column("counterparties", "is_bank")
