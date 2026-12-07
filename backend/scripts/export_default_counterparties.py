"""Выгрузить общий и пользовательские справочники контрагентов в JSON."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import selectinload


BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_DIR = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from db import SessionLocal
from models import Counterparty


def serialize_counterparty(counterparty: Counterparty) -> dict:
    """Вернуть поля справочника без двоичных фото и логотипов."""
    return {
        "id": counterparty.id,
        "entity_type": counterparty.entity_type,
        "name": counterparty.name,
        "full_name": counterparty.full_name,
        "legal_form": counterparty.legal_form,
        "inn": counterparty.inn,
        "first_name": counterparty.first_name,
        "last_name": counterparty.last_name,
        "middle_name": counterparty.middle_name,
        "license_status": counterparty.license_status,
        "industry": counterparty.industry.name if counterparty.industry else None,
        "synonyms": counterparty.synonyms or [],
        "owner_user_id": counterparty.owner_user_id,
        "created_at": counterparty.created_at.isoformat(),
    }


def main() -> None:
    output_path = PROJECT_DIR / "exports" / "default-counterparties.json"
    output_path.parent.mkdir(exist_ok=True)
    with SessionLocal() as session:
        counterparties = session.execute(
            select(Counterparty)
            .options(selectinload(Counterparty.industry))
            .where(Counterparty.deleted_at.is_(None))
            .order_by(Counterparty.owner_user_id.nullsfirst(), Counterparty.id)
        ).scalars().all()

    output_path.write_text(
        json.dumps(
            [serialize_counterparty(counterparty) for counterparty in counterparties],
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Выгружено {len(counterparties)} контрагентов: {output_path}")


if __name__ == "__main__":
    main()
