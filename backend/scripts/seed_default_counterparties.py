"""
Сид контрагентов по умолчанию (доступны всем пользователям).
Данные из counterparty_seed_data.DEFAULT_COUNTERPARTIES.
Upsert по name (owner_user_id IS NULL). Бывший ИНН / full_name — в synonyms.
Логотипы: если есть static counterparty-{inn}.png и inn в synonyms — грузим в logo_data.
"""
from __future__ import annotations

import argparse
import mimetypes
import sys
from pathlib import Path

from sqlalchemy import func, select

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from counterparty_seed_data import DEFAULT_COUNTERPARTIES
from db import SessionLocal
from models import Counterparty

PROJECT_ROOT = Path(__file__).resolve().parents[2]
STATIC_LOGOS = PROJECT_ROOT / "frontend" / "public" / "images" / "counterparties"
MAX_LOGO_BYTES = 2 * 1024 * 1024


def _safe_synonyms(value: object) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(x).strip() for x in value if isinstance(x, str) and str(x).strip()]


def _merge_synonyms(existing: list[str], incoming: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for syn in list(existing) + list(incoming):
        key = syn.strip().lower()
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(syn.strip())
    return out


def _inn_from_synonyms(synonyms: list[str]) -> str | None:
    for syn in synonyms:
        s = syn.strip()
        if s.isdigit() and len(s) in (10, 12):
            return s
    return None


def _load_static_logo(inn: str) -> tuple[bytes | None, str | None]:
    path = STATIC_LOGOS / f"counterparty-{inn}.png"
    if not path.exists():
        return None, None
    data = path.read_bytes()
    if len(data) > MAX_LOGO_BYTES:
        return None, None
    mime = mimetypes.guess_type(path.name)[0] or "image/png"
    return data, mime


def upsert_default_counterparties(dry_run: bool) -> int:
    session = SessionLocal()
    try:
        created = 0
        updated = 0
        for data in DEFAULT_COUNTERPARTIES:
            name = data["name"].strip()
            synonyms = _safe_synonyms(data.get("synonyms"))
            is_bank = bool(data.get("is_bank"))

            existing = session.execute(
                select(Counterparty).where(
                    Counterparty.owner_user_id.is_(None),
                    func.lower(Counterparty.name) == name.casefold(),
                )
            ).scalars().first()

            if existing:
                existing.entity_type = "LEGAL"
                existing.name = name
                existing.is_bank = is_bank
                existing.synonyms = _merge_synonyms(
                    _safe_synonyms(existing.synonyms), synonyms
                )
                existing.first_name = None
                existing.last_name = None
                if not existing.logo_data:
                    inn = _inn_from_synonyms(existing.synonyms)
                    if inn:
                        logo_data, logo_mime = _load_static_logo(inn)
                        if logo_data:
                            existing.logo_data = logo_data
                            existing.logo_mime = logo_mime
                updated += 1
            else:
                logo_data = None
                logo_mime = None
                inn = _inn_from_synonyms(synonyms)
                if inn:
                    logo_data, logo_mime = _load_static_logo(inn)
                session.add(
                    Counterparty(
                        entity_type="LEGAL",
                        name=name,
                        synonyms=synonyms,
                        is_bank=is_bank,
                        owner_user_id=None,
                        logo_data=logo_data,
                        logo_mime=logo_mime,
                    )
                )
                created += 1

        if dry_run:
            session.rollback()
            print(f"[dry-run] Будет создано: {created}, обновлено: {updated}")
        else:
            session.commit()
            print(f"Создано: {created}, обновлено: {updated}")

        return created + updated
    finally:
        session.close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Добавить/обновить контрагентов по умолчанию (доступны всем пользователям)."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Проверить данные без записи в БД",
    )
    args = parser.parse_args()

    if not DEFAULT_COUNTERPARTIES:
        print("Нет данных в DEFAULT_COUNTERPARTIES.")
        sys.exit(1)

    count = upsert_default_counterparties(dry_run=args.dry_run)
    print(f"Обработано записей: {count}")


if __name__ == "__main__":
    main()
