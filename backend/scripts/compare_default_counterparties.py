"""
Запрос к БД: контрагенты с owner_user_id IS NULL (дефолтные).
Сравнение со списком counterparty_seed_data.DEFAULT_COUNTERPARTIES по name.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select

from counterparty_seed_data import DEFAULT_COUNTERPARTIES
from db import SessionLocal
from models import Counterparty


def main() -> None:
    session = SessionLocal()
    try:
        rows = session.execute(
            select(Counterparty)
            .where(Counterparty.owner_user_id.is_(None))
            .where(Counterparty.deleted_at.is_(None))
            .order_by(Counterparty.name)
        ).scalars().all()
        db_counterparties = list(rows)

        seed_by_name = {c["name"].strip().casefold(): c for c in DEFAULT_COUNTERPARTIES}
        db_by_name = {c.name.strip().casefold(): c for c in db_counterparties if c.name}

        seed_names = set(seed_by_name.keys())
        db_names = set(db_by_name.keys())

        only_in_seed = seed_names - db_names
        only_in_db = db_names - seed_names
        in_both = seed_names & db_names

        lines = []
        lines.append("=" * 60)
        lines.append("ДЕФОЛТНЫЕ КОНТРАГЕНТЫ: сид vs БД")
        lines.append("=" * 60)
        lines.append(f"В сиде (DEFAULT_COUNTERPARTIES): {len(DEFAULT_COUNTERPARTIES)} записей")
        lines.append(f"В БД (owner_user_id IS NULL):    {len(db_counterparties)} записей")
        lines.append("")

        if only_in_seed:
            lines.append("--- Только в сиде (нет в БД) ---")
            for key in sorted(only_in_seed):
                s = seed_by_name[key]
                lines.append(f"  {s['name']!r}  is_bank={s.get('is_bank')}")
            lines.append("")

        if only_in_db:
            lines.append("--- Только в БД (нет в сиде DEFAULT_COUNTERPARTIES) ---")
            for key in sorted(only_in_db):
                c = db_by_name[key]
                lines.append(f"  {c.name!r}  is_bank={c.is_bank}")
            lines.append("")

        lines.append(f"Совпадений по name: {len(in_both)}")
        print("\n".join(lines))
    finally:
        session.close()


if __name__ == "__main__":
    main()
