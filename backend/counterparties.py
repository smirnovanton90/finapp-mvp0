from datetime import datetime, time, timezone
from io import BytesIO
import re
from urllib.parse import urljoin, urlparse

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from fastapi.responses import Response
from PIL import Image
import httpx
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError, OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from auth import get_current_user
from config import settings
from db import get_db
from models import Counterparty, User, UserCounterpartyState
from schemas import (
    CounterpartyCreate,
    CounterpartyDeletedAtUpdate,
    CounterpartyOut,
    CounterpartyPageOut,
    CounterpartySynonymsAdd,
    CounterpartySynonymsUpdate,
    CounterpartyUpdate,
)

router = APIRouter(prefix="/counterparties", tags=["counterparties"])

MAX_LOGO_BYTES = 2 * 1024 * 1024
MAX_LOGO_DIM = 1024
ALLOWED_LOGO_FORMATS = {"PNG", "JPEG", "WEBP"}
FORMAT_TO_MIME = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}
IMAGE_URL_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg")


def build_logo_url(counterparty_id: int) -> str:
    return f"{settings.public_base_url}/counterparties/{counterparty_id}/logo"


def apply_logo_url(counterparty: Counterparty) -> None:
    counterparty.logo_url = (
        build_logo_url(counterparty.id) if counterparty.logo_data else None
    )


def build_photo_url(counterparty_id: int) -> str:
    return f"{settings.public_base_url}/counterparties/{counterparty_id}/photo"


def apply_photo_url(counterparty: Counterparty) -> None:
    counterparty.photo_url = (
        build_photo_url(counterparty.id) if counterparty.photo_data else None
    )


def _safe_synonyms(value: object) -> list:
    """Привести synonyms к списку строк (на случай отсутствия колонки или неверного типа из БД)."""
    if value is None:
        return []
    if isinstance(value, list):
        return [str(x).strip() for x in value if isinstance(x, str) and x.strip()]
    return []


def load_user_counterparty_synonyms_map(
    db: Session, user_id: int
) -> dict[int, list[str]]:
    """Map counterparty_id → override list. Missing key means no per-user state."""
    rows = list(
        db.execute(
            select(UserCounterpartyState).where(UserCounterpartyState.user_id == user_id)
        ).scalars()
    )
    return {row.counterparty_id: _safe_synonyms(row.synonyms) for row in rows}


def get_or_create_user_counterparty_state(
    db: Session, user_id: int, counterparty_id: int
) -> UserCounterpartyState:
    state = db.get(UserCounterpartyState, (user_id, counterparty_id))
    if state is None:
        state = UserCounterpartyState(
            user_id=user_id,
            counterparty_id=counterparty_id,
            synonyms=[],
        )
        db.add(state)
        db.flush()
    return state


def counterparty_to_out(
    cp: Counterparty,
    *,
    user_synonyms: list[str] | None = None,
) -> CounterpartyOut:
    """Собрать CounterpartyOut из ORM-объекта, гарантируя корректное поле synonyms.

    Для системных контрагентов: если передан user_synonyms (есть user state) —
    это полный override списка синонимов для пользователя; иначе — базовые.
    """
    apply_logo_url(cp)
    apply_photo_url(cp)
    base_synonyms = _safe_synonyms(getattr(cp, "synonyms", None))
    src = (getattr(cp, "source", None) or "MANUAL").upper()
    if src not in ("MANUAL", "AI", "IMPORTED"):
        src = "MANUAL"
    is_bank = bool(getattr(cp, "is_bank", False))
    if cp.owner_user_id is not None:
        return CounterpartyOut(
            id=cp.id,
            entity_type=cp.entity_type,
            name=cp.name or "",
            first_name=cp.first_name,
            last_name=cp.last_name,
            is_bank=is_bank,
            synonyms=base_synonyms,
            user_synonyms=[],
            has_user_synonyms_override=False,
            logo_url=cp.logo_url,
            photo_url=cp.photo_url,
            owner_user_id=cp.owner_user_id,
            created_at=cp.created_at,
            deleted_at=cp.deleted_at,
            source=src,  # type: ignore[arg-type]
        )
    # None = нет user state → базовые; list (в т.ч. []) = полный override пользователя
    if user_synonyms is not None:
        override = _safe_synonyms(user_synonyms)
        return CounterpartyOut(
            id=cp.id,
            entity_type=cp.entity_type,
            name=cp.name or "",
            first_name=cp.first_name,
            last_name=cp.last_name,
            is_bank=is_bank,
            synonyms=override,
            user_synonyms=override,
            has_user_synonyms_override=True,
            logo_url=cp.logo_url,
            photo_url=cp.photo_url,
            owner_user_id=cp.owner_user_id,
            created_at=cp.created_at,
            deleted_at=cp.deleted_at,
            source=src,  # type: ignore[arg-type]
        )
    return CounterpartyOut(
        id=cp.id,
        entity_type=cp.entity_type,
        name=cp.name or "",
        first_name=cp.first_name,
        last_name=cp.last_name,
        is_bank=is_bank,
        synonyms=base_synonyms,
        user_synonyms=[],
        has_user_synonyms_override=False,
        logo_url=cp.logo_url,
        photo_url=cp.photo_url,
        owner_user_id=cp.owner_user_id,
        created_at=cp.created_at,
        deleted_at=cp.deleted_at,
        source=src,  # type: ignore[arg-type]
    )


def _counterparties_to_out(
    db: Session, user: User, rows: list[Counterparty]
) -> list[CounterpartyOut]:
    syn_map = load_user_counterparty_synonyms_map(db, user.id)
    return [
        counterparty_to_out(row, user_synonyms=syn_map.get(row.id)) for row in rows
    ]


def normalize_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = " ".join(value.strip().split())
    return cleaned or None


def build_person_name(last_name: str, first_name: str) -> str:
    return " ".join([last_name, first_name])


def _counterparty_display_name(cp: Counterparty) -> str:
    if cp.entity_type == "LEGAL":
        return (cp.name or "").strip()
    parts = [cp.last_name, cp.first_name]
    return " ".join((p or "").strip() for p in parts).strip()


def _normalize_synonym_key(s: str) -> str:
    return s.strip().lower()


def ensure_synonyms_unique(
    db: Session,
    user: User,
    synonyms: list[str],
    exclude_id: int | None = None,
) -> None:
    """Проверяет, что ни один нормализованный синоним не занят другим контрагентом."""
    if not synonyms:
        return
    override_map = load_user_counterparty_synonyms_map(db, user.id)
    stmt = select(Counterparty).where(
        or_(Counterparty.owner_user_id.is_(None), Counterparty.owner_user_id == user.id),
        Counterparty.deleted_at.is_(None),
    )
    if exclude_id is not None:
        stmt = stmt.where(Counterparty.id != exclude_id)
    occupied = set()
    for cp in db.execute(stmt).scalars().all():
        name_key = _normalize_synonym_key(_counterparty_display_name(cp))
        if name_key:
            occupied.add(name_key)
        # Для системных с user override эффективный список — в state, не base
        if cp.owner_user_id is None and cp.id in override_map:
            continue
        for syn in cp.synonyms or []:
            key = _normalize_synonym_key(syn)
            if key:
                occupied.add(key)
    for cp_id, override in override_map.items():
        if exclude_id is not None and cp_id == exclude_id:
            continue
        for syn in override or []:
            key = _normalize_synonym_key(syn)
            if key:
                occupied.add(key)
    for syn in synonyms:
        key = _normalize_synonym_key(syn)
        if key and key in occupied:
            raise HTTPException(
                status_code=400,
                detail="Один из синонимов уже используется другим контрагентом.",
            )


def ensure_unique_counterparty(
    db: Session,
    user: User,
    name: str,
    exclude_id: int | None = None,
) -> None:
    """Уникальность только по отображаемому названию (в области дефолтов + своих)."""
    base = select(Counterparty).where(
        or_(Counterparty.owner_user_id.is_(None), Counterparty.owner_user_id == user.id),
        or_(Counterparty.deleted_at.is_(None), Counterparty.owner_user_id.is_(None)),
        func.lower(Counterparty.name) == name.casefold(),
    )
    if exclude_id:
        base = base.where(Counterparty.id != exclude_id)
    if db.execute(base).scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="Контрагент с таким названием уже существует.",
        )


def normalize_payload(data: CounterpartyCreate | CounterpartyUpdate) -> dict:
    entity_type = data.entity_type
    name = normalize_text(data.name)
    first_name = normalize_text(data.first_name)
    last_name = normalize_text(data.last_name)
    synonyms = data.synonyms if data.synonyms is not None else []
    is_bank = bool(data.is_bank)

    if entity_type == "LEGAL":
        if not name:
            raise HTTPException(status_code=400, detail="Укажите название контрагента.")
        return {
            "entity_type": entity_type,
            "name": name,
            "first_name": None,
            "last_name": None,
            "is_bank": is_bank,
            "synonyms": synonyms,
        }

    if not first_name or not last_name:
        raise HTTPException(status_code=400, detail="Укажите имя и фамилию.")
    return {
        "entity_type": entity_type,
        "name": build_person_name(last_name, first_name),
        "first_name": first_name,
        "last_name": last_name,
        "is_bank": False,
        "synonyms": synonyms,
    }


@router.get("", response_model=list[CounterpartyOut])
def list_counterparties(
    include_deleted: bool = Query(default=False),
    deleted_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Counterparty).where(
        or_(Counterparty.owner_user_id.is_(None), Counterparty.owner_user_id == user.id)
    )
    if deleted_only:
        stmt = stmt.where(
            Counterparty.owner_user_id == user.id, Counterparty.deleted_at.isnot(None)
        )
    elif not include_deleted:
        stmt = stmt.where(Counterparty.deleted_at.is_(None))
    stmt = stmt.order_by(Counterparty.name.asc(), Counterparty.id.asc())
    try:
        rows = list(db.execute(stmt).scalars().all())
    except (OperationalError, ProgrammingError) as e:
        if "synonyms" in str(e).lower() or "column" in str(e).lower():
            raise HTTPException(
                status_code=500,
                detail="Схема counterparties устарела. Выполните миграцию: cd backend && .venv\\Scripts\\python -m alembic upgrade head",
            ) from e
        raise
    return _counterparties_to_out(db, user, rows)


@router.get("/page", response_model=CounterpartyPageOut)
def list_counterparties_page(
    limit: int = Query(50, ge=1, le=200),
    cursor: str | None = None,
    include_deleted: bool = Query(default=False),
    deleted_only: bool = Query(default=False),
    source: list[str] | None = Query(default=None),
    entity_type: list[str] | None = Query(default=None),
    status_active: bool = Query(default=True),
    status_deleted: bool = Query(default=False),
    is_bank: bool | None = Query(default=None),
    name_query: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Counterparty).where(
        or_(Counterparty.owner_user_id.is_(None), Counterparty.owner_user_id == user.id)
    )
    if deleted_only:
        stmt = stmt.where(
            Counterparty.owner_user_id == user.id, Counterparty.deleted_at.isnot(None)
        )
    elif not include_deleted:
        stmt = stmt.where(Counterparty.deleted_at.is_(None))
    if source:
        source_set = set(s.upper() for s in source)
        clauses = []
        if "ADDED" in source_set:
            clauses.append(
                and_(
                    Counterparty.owner_user_id == user.id,
                    or_(Counterparty.source.is_(None), Counterparty.source != "AI"),
                )
            )
        if "FINATIK" in source_set:
            clauses.append(
                and_(
                    Counterparty.owner_user_id == user.id,
                    Counterparty.source == "AI",
                )
            )
        if "DEFAULT" in source_set:
            clauses.append(Counterparty.owner_user_id.is_(None))
        if clauses:
            stmt = stmt.where(or_(*clauses))
    if status_active and not status_deleted:
        stmt = stmt.where(Counterparty.deleted_at.is_(None))
    elif status_deleted and not status_active:
        stmt = stmt.where(Counterparty.deleted_at.isnot(None))
    if entity_type:
        types = [t.upper() for t in entity_type]
        stmt = stmt.where(Counterparty.entity_type.in_(types))
    if is_bank is not None:
        stmt = stmt.where(Counterparty.is_bank.is_(is_bank))
    if name_query and (q := normalize_text(name_query)):
        q_pattern = f"%{q}%"
        stmt = stmt.where(
            or_(
                Counterparty.name.ilike(q_pattern),
                func.coalesce(Counterparty.first_name, "").ilike(q_pattern),
                func.coalesce(Counterparty.last_name, "").ilike(q_pattern),
            )
        )
    if cursor:
        try:
            cursor_id = int(cursor)
            stmt = stmt.where(Counterparty.id < cursor_id)
        except ValueError:
            pass
    stmt = stmt.order_by(Counterparty.id.desc()).limit(limit + 1)
    try:
        rows = list(db.execute(stmt).scalars().all())
    except (OperationalError, ProgrammingError) as e:
        if "synonyms" in str(e).lower() or "column" in str(e).lower():
            raise HTTPException(
                status_code=500,
                detail="Схема counterparties устарела. Выполните миграцию: cd backend && .venv\\Scripts\\python -m alembic upgrade head",
            ) from e
        raise
    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]
    next_cursor = str(rows[-1].id) if rows else None
    try:
        items = _counterparties_to_out(db, user, rows)
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Ошибка сериализации контрагентов: {type(e).__name__}: {e}",
        ) from e
    return CounterpartyPageOut(
        items=items,
        next_cursor=next_cursor,
        has_more=has_more,
    )


@router.get("/{counterparty_id}", response_model=CounterpartyOut)
def get_counterparty(
    counterparty_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id not in (None, user.id):
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    return _out_for_user(db, user, counterparty)


@router.post("", response_model=CounterpartyOut)
def create_counterparty(
    data: CounterpartyCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    normalized = normalize_payload(data)
    ensure_unique_counterparty(
        db=db,
        user=user,
        name=normalized["name"],
    )
    ensure_synonyms_unique(db=db, user=user, synonyms=normalized["synonyms"], exclude_id=None)

    counterparty = Counterparty(
        owner_user_id=user.id,
        logo_url=None,
        photo_url=None,
        source=getattr(data, "source", None) or "MANUAL",
        **normalized,
    )
    db.add(counterparty)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=400, detail="Контрагент с таким названием уже существует."
        )
    db.refresh(counterparty)
    return counterparty_to_out(counterparty, user_synonyms=[])


@router.patch("/{counterparty_id}", response_model=CounterpartyOut)
def update_counterparty(
    counterparty_id: int,
    data: CounterpartyUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Нельзя редактировать удаленного контрагента.")

    normalized = normalize_payload(data)
    ensure_unique_counterparty(
        db=db,
        user=user,
        name=normalized["name"],
        exclude_id=counterparty.id,
    )
    ensure_synonyms_unique(
        db=db, user=user, synonyms=normalized["synonyms"], exclude_id=counterparty.id
    )

    counterparty.entity_type = normalized["entity_type"]
    counterparty.name = normalized["name"]
    counterparty.first_name = normalized["first_name"]
    counterparty.last_name = normalized["last_name"]
    counterparty.is_bank = normalized["is_bank"]
    counterparty.synonyms = normalized["synonyms"]

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=400, detail="Контрагент с таким названием уже существует."
        )
    db.refresh(counterparty)
    return counterparty_to_out(counterparty, user_synonyms=[])


def _fetch_visible_counterparty(
    db: Session, user: User, counterparty_id: int
) -> Counterparty:
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id not in (None, user.id):
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None and counterparty.owner_user_id is not None:
        raise HTTPException(status_code=400, detail="Нельзя редактировать удаленного контрагента.")
    return counterparty


def _out_for_user(db: Session, user: User, counterparty: Counterparty) -> CounterpartyOut:
    if counterparty.owner_user_id is not None:
        return counterparty_to_out(counterparty, user_synonyms=[])
    state = db.get(UserCounterpartyState, (user.id, counterparty.id))
    if state is None:
        return counterparty_to_out(counterparty, user_synonyms=None)
    return counterparty_to_out(
        counterparty,
        user_synonyms=_safe_synonyms(state.synonyms),
    )


@router.patch("/{counterparty_id}/synonyms", response_model=CounterpartyOut)
def update_counterparty_synonyms(
    counterparty_id: int,
    payload: CounterpartySynonymsUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Replace synonyms. For default CPs stores full per-user override in user_counterparty_state."""
    counterparty = _fetch_visible_counterparty(db, user, counterparty_id)
    ensure_synonyms_unique(
        db=db, user=user, synonyms=payload.synonyms, exclude_id=counterparty.id
    )
    if counterparty.owner_user_id is None:
        state = get_or_create_user_counterparty_state(db, user.id, counterparty.id)
        state.synonyms = _safe_synonyms(payload.synonyms)
    else:
        if counterparty.owner_user_id != user.id:
            raise HTTPException(status_code=404, detail="Контрагент не найден.")
        counterparty.synonyms = payload.synonyms
    db.commit()
    db.refresh(counterparty)
    return _out_for_user(db, user, counterparty)


@router.post("/{counterparty_id}/synonyms", response_model=CounterpartyOut)
def add_counterparty_synonyms(
    counterparty_id: int,
    payload: CounterpartySynonymsAdd,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Append synonyms. For default CPs appends to the user's effective (override) list."""
    counterparty = _fetch_visible_counterparty(db, user, counterparty_id)
    if counterparty.owner_user_id is None:
        existing = db.get(UserCounterpartyState, (user.id, counterparty.id))
        current = (
            _safe_synonyms(existing.synonyms)
            if existing is not None
            else _safe_synonyms(counterparty.synonyms)
        )
        key_seen = {_normalize_synonym_key(s) for s in current}
        to_add: list[str] = []
        for s in payload.add:
            key = _normalize_synonym_key(s)
            if key and key not in key_seen:
                to_add.append(s.strip())
                key_seen.add(key)
        if not to_add:
            return _out_for_user(db, user, counterparty)
        ensure_synonyms_unique(
            db=db, user=user, synonyms=to_add, exclude_id=counterparty.id
        )
        new_list = current + to_add
        if len(new_list) > 50:
            raise HTTPException(
                status_code=400,
                detail="Не более 50 синонимов у контрагента.",
            )
        state = existing or get_or_create_user_counterparty_state(
            db, user.id, counterparty.id
        )
        state.synonyms = new_list
        db.commit()
        db.refresh(counterparty)
        return _out_for_user(db, user, counterparty)

    if counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    current = _safe_synonyms(counterparty.synonyms)
    key_seen = {_normalize_synonym_key(s) for s in current}
    to_add = []
    for s in payload.add:
        key = _normalize_synonym_key(s)
        if key and key not in key_seen:
            to_add.append(s.strip())
            key_seen.add(key)
    if not to_add:
        return counterparty_to_out(counterparty, user_synonyms=[])
    ensure_synonyms_unique(
        db=db, user=user, synonyms=to_add, exclude_id=counterparty.id
    )
    new_list = current + to_add
    if len(new_list) > 50:
        raise HTTPException(
            status_code=400,
            detail="Не более 50 синонимов у контрагента.",
        )
    counterparty.synonyms = new_list
    db.commit()
    db.refresh(counterparty)
    return counterparty_to_out(counterparty, user_synonyms=[])


@router.delete("/{counterparty_id}")
def delete_counterparty(
    counterparty_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        return {"ok": True}

    counterparty.deleted_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.patch("/{counterparty_id}/deleted_at", response_model=CounterpartyOut)
def update_counterparty_deleted_at(
    counterparty_id: int,
    payload: CounterpartyDeletedAtUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Установить или обновить дату удаления контрагента (при восстановлении из бэкапа)."""
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    deleted_dt = datetime.combine(payload.deleted_date, time.min, tzinfo=timezone.utc)
    counterparty.deleted_at = deleted_dt
    db.commit()
    db.refresh(counterparty)
    return _out_for_user(db, user, counterparty)


@router.get("/{counterparty_id}/logo")
def get_counterparty_logo(
    counterparty_id: int,
    db: Session = Depends(get_db),
):
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or not counterparty.logo_data:
        raise HTTPException(status_code=404, detail="Logo not found.")
    media_type = counterparty.logo_mime or "application/octet-stream"
    return Response(
        content=counterparty.logo_data,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"},
    )


def _validate_and_store_image(data: bytes) -> tuple[bytes, str]:
    if not data:
        raise HTTPException(status_code=400, detail="Файл не загружен.")
    if len(data) > MAX_LOGO_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Размер изображения не должен превышать {MAX_LOGO_BYTES // (1024 * 1024)} МБ.",
        )
    try:
        image = Image.open(BytesIO(data))
        image.verify()
        image = Image.open(BytesIO(data))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Неверный формат изображения.") from exc
    if image.format not in ALLOWED_LOGO_FORMATS:
        raise HTTPException(status_code=400, detail="Недопустимый формат изображения.")
    width, height = image.size
    if width > MAX_LOGO_DIM or height > MAX_LOGO_DIM:
        # Downscale large logos found via search rather than rejecting.
        image.thumbnail((MAX_LOGO_DIM, MAX_LOGO_DIM))
        buf = BytesIO()
        fmt = image.format if image.format in ALLOWED_LOGO_FORMATS else "PNG"
        image.save(buf, format=fmt)
        data = buf.getvalue()
        return data, FORMAT_TO_MIME[fmt]
    return data, FORMAT_TO_MIME[image.format]


@router.post("/{counterparty_id}/logo", response_model=CounterpartyOut)
async def upload_counterparty_logo(
    counterparty_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Нельзя редактировать удаленного контрагента.")
    if counterparty.entity_type != "LEGAL":
        raise HTTPException(status_code=400, detail="Логотип доступен только для организаций.")

    data = await file.read()
    stored, mime = _validate_and_store_image(data)
    counterparty.logo_mime = mime
    counterparty.logo_data = stored
    db.commit()
    db.refresh(counterparty)
    return counterparty_to_out(counterparty, user_synonyms=[])


@router.get("/{counterparty_id}/photo")
def get_counterparty_photo(
    counterparty_id: int,
    db: Session = Depends(get_db),
):
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or not counterparty.photo_data:
        raise HTTPException(status_code=404, detail="Photo not found.")
    media_type = counterparty.photo_mime or "application/octet-stream"
    return Response(
        content=counterparty.photo_data,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"},
    )


@router.post("/{counterparty_id}/photo", response_model=CounterpartyOut)
async def upload_counterparty_photo(
    counterparty_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Нельзя редактировать удаленного контрагента.")
    if counterparty.entity_type != "PERSON":
        raise HTTPException(status_code=400, detail="Фотография доступна только для частных лиц.")

    data = await file.read()
    stored, mime = _validate_and_store_image(data)
    counterparty.photo_mime = mime
    counterparty.photo_data = stored
    db.commit()
    db.refresh(counterparty)
    return counterparty_to_out(counterparty, user_synonyms=[])


def _looks_like_image_url(url: str) -> bool:
    path = urlparse(url).path.lower()
    return any(path.endswith(suf) for suf in IMAGE_URL_SUFFIXES)


def _extract_og_image(html: str, base_url: str) -> str | None:
    patterns = [
        r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']',
        r'<link[^>]+rel=["\']apple-touch-icon[^"\']*["\'][^>]+href=["\']([^"\']+)["\']',
        r'<link[^>]+href=["\']([^"\']+)["\'][^>]+rel=["\']apple-touch-icon[^"\']*["\']',
        r'<link[^>]+rel=["\']icon["\'][^>]+href=["\']([^"\']+)["\']',
    ]
    for pattern in patterns:
        match = re.search(pattern, html, flags=re.IGNORECASE)
        if match:
            return urljoin(base_url, match.group(1).strip())
    return None


def _download_image(url: str) -> bytes | None:
    try:
        with httpx.Client(timeout=20.0, follow_redirects=True) as client:
            resp = client.get(
                url,
                headers={"User-Agent": "FinappLogoFinder/1.0"},
            )
            if resp.status_code >= 400:
                return None
            content_type = (resp.headers.get("content-type") or "").lower()
            if "image" not in content_type and not _looks_like_image_url(url):
                return None
            data = resp.content
            if not data or len(data) > MAX_LOGO_BYTES * 2:
                return None
            return data
    except Exception:
        return None


def _resolve_logo_from_search_results(results: list[dict]) -> bytes | None:
    candidates: list[str] = []
    page_urls: list[str] = []
    for item in results:
        url = str(item.get("url") or "").strip()
        if not url:
            continue
        if _looks_like_image_url(url):
            candidates.append(url)
        else:
            page_urls.append(url)

    for url in candidates[:5]:
        data = _download_image(url)
        if data:
            return data

    for page_url in page_urls[:5]:
        try:
            with httpx.Client(timeout=20.0, follow_redirects=True) as client:
                resp = client.get(
                    page_url,
                    headers={"User-Agent": "FinappLogoFinder/1.0"},
                )
                if resp.status_code >= 400:
                    continue
                html = resp.text[:200_000]
                image_url = _extract_og_image(html, str(resp.url))
                if not image_url:
                    continue
                data = _download_image(image_url)
                if data:
                    return data
                # Domain fallback via Google favicon service (stable, no key).
                host = urlparse(str(resp.url)).hostname
                if host:
                    fav = _download_image(
                        f"https://www.google.com/s2/favicons?domain={host}&sz=128"
                    )
                    if fav and len(fav) > 200:
                        return fav
        except Exception:
            continue
    return None


@router.post("/{counterparty_id}/find-logo", response_model=CounterpartyOut)
def find_counterparty_logo(
    counterparty_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Find a logo via existing web_search (BYOK or platform keys)."""
    from ai_chat.credentials import resolve_credentials
    from ai_chat.tool_bridge import _dispatch_web_tool, _pick_web_search_backend

    counterparty = db.get(Counterparty, counterparty_id)
    if not counterparty or counterparty.owner_user_id != user.id:
        raise HTTPException(status_code=404, detail="Контрагент не найден.")
    if counterparty.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Нельзя редактировать удаленного контрагента.")
    if counterparty.entity_type != "LEGAL":
        raise HTTPException(status_code=400, detail="Поиск логотипа доступен только для организаций.")

    ds_creds = resolve_credentials(db, user, "deepseek")
    ya_creds = resolve_credentials(db, user, "yandex")
    deepseek_key = ds_creds.api_key if ds_creds else None
    deepseek_base = ds_creds.base_url if ds_creds else None
    yandex_key = ya_creds.api_key if ya_creds else None
    yandex_folder = ya_creds.folder_id if ya_creds else None

    backend = _pick_web_search_backend(
        None,
        deepseek_api_key=deepseek_key,
        yandex_api_key=yandex_key,
        yandex_folder_id=yandex_folder,
    )
    if backend is None:
        raise HTTPException(
            status_code=400,
            detail="Поиск недоступен: подключите DeepSeek или Яндекс Search в настройках ассистента.",
        )

    query = f"{counterparty.name} логотип"
    search = _dispatch_web_tool(
        "web_search",
        {"query": query, "count": 8},
        preferred_search_provider=None,
        deepseek_api_key=deepseek_key,
        deepseek_base_url=deepseek_base,
        yandex_api_key=yandex_key,
        yandex_folder_id=yandex_folder,
    )
    if not search.get("ok"):
        raise HTTPException(
            status_code=400,
            detail=str(search.get("error") or "Не удалось выполнить поиск."),
        )
    results = search.get("results") if isinstance(search.get("results"), list) else []
    raw = _resolve_logo_from_search_results(results)
    if not raw:
        raise HTTPException(
            status_code=404,
            detail="Подходящее изображение не найдено. Попробуйте другое название или загрузите файл вручную.",
        )
    try:
        stored, mime = _validate_and_store_image(raw)
    except HTTPException:
        raise HTTPException(
            status_code=404,
            detail="Найденный файл не является подходящим изображением.",
        )
    counterparty.logo_data = stored
    counterparty.logo_mime = mime
    db.commit()
    db.refresh(counterparty)
    return _out_for_user(db, user, counterparty)
