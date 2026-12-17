"""API сущности Plan — контейнер плановых и фактических транзакций без recurrence."""

from __future__ import annotations

from datetime import datetime, timezone
from io import BytesIO

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response as FastAPIResponse
from PIL import Image
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from auth import get_current_user
from config import settings
from db import get_db
from models import Plan, Transaction, User
from schemas import (
    PlanAttachTransactions,
    PlanAttachTransactionsOut,
    PlanCreate,
    PlanOut,
    PlanUpdate,
    PlanWithTransactionsCreate,
    PlanWithTransactionsOut,
    TransactionOut,
)
from timezones import DEFAULT_TIMEZONE, as_wall_clock, today_in_timezone
from transactions import _create_transaction_impl, ensure_plan_direction_compatible

router = APIRouter(prefix="/plans", tags=["plans"])

MAX_PHOTO_BYTES = 2 * 1024 * 1024
MAX_PHOTO_DIM = 1024
ALLOWED_PHOTO_FORMATS = {"PNG", "JPEG", "WEBP"}
FORMAT_TO_MIME = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}


def build_plan_photo_url(plan_id: int) -> str:
    return f"{settings.public_base_url}/plans/{plan_id}/photo"


def apply_plan_photo_url(plan: Plan) -> str | None:
    return build_plan_photo_url(plan.id) if plan.photo_data else None


def _plan_metrics(txs: list[Transaction]) -> dict:
    today = today_in_timezone(DEFAULT_TIMEZONE).date()
    total = 0
    realized = 0
    skipped = 0
    overdue = 0
    upcoming = 0
    planned_amount = 0
    due_amount = 0  # плановые суммы реализованных + просроченных
    overdue_amount = 0
    upcoming_amount = 0
    realized_amount = 0
    skipped_amount = 0
    realized_via_actual = 0
    first_date = None
    last_date = None

    for tx in txs:
        if tx.deleted_at is not None:
            continue
        tx_date = as_wall_clock(tx.transaction_date).date()
        if tx.transaction_type == "PLANNED":
            # Часть разбиения не отдельный платёж: сумма графика сидит на материнской.
            if tx.parent_transaction_id is not None:
                continue
            # Период — min/max дат плановых, в т.ч. уже реализованных.
            if first_date is None or tx_date < first_date:
                first_date = tx_date
            if last_date is None or tx_date > last_date:
                last_date = tx_date
            total += 1
            amount = tx.amount_primary_minor or 0
            planned_amount += amount
            if tx.status == "REALIZED":
                realized += 1
                due_amount += amount
            elif tx.status == "SKIPPED":
                skipped += 1
                skipped_amount += amount
            else:
                if tx_date < today:
                    overdue += 1
                    overdue_amount += amount
                    due_amount += amount
                else:
                    upcoming += 1
                    upcoming_amount += amount
        elif tx.transaction_type == "ACTUAL":
            if tx.realizes_planned_id is not None:
                realized_via_actual += tx.amount_primary_minor or 0
            else:
                realized_amount += tx.amount_primary_minor or 0

    if realized_via_actual > 0:
        realized_amount = realized_via_actual
    elif realized > 0 and realized_amount == 0:
        for tx in txs:
            if (
                tx.deleted_at is None
                and tx.transaction_type == "PLANNED"
                and tx.status == "REALIZED"
            ):
                realized_amount += tx.amount_primary_minor or 0

    return {
        "total_count": total,
        "realized_count": realized,
        "skipped_count": skipped,
        "overdue_count": overdue,
        "upcoming_count": upcoming,
        "planned_amount_minor": planned_amount,
        "due_amount_minor": due_amount,
        "overdue_amount_minor": overdue_amount,
        "upcoming_amount_minor": upcoming_amount,
        "realized_amount_minor": realized_amount,
        "skipped_amount_minor": skipped_amount,
        "first_transaction_date": first_date,
        "last_transaction_date": last_date,
    }


def _to_plan_out(plan: Plan, txs: list[Transaction] | None = None) -> PlanOut:
    metrics = _plan_metrics(txs or list(plan.transactions or []))
    return PlanOut(
        id=plan.id,
        name=plan.name,
        comment=plan.comment,
        direction=plan.direction or "EXPENSE",  # type: ignore[arg-type]
        source=plan.source or "MANUAL",  # type: ignore[arg-type]
        photo_url=apply_plan_photo_url(plan),
        photo_updated_at=plan.photo_updated_at,
        closed_at=plan.closed_at,
        deleted_at=plan.deleted_at,
        created_at=plan.created_at,
        **metrics,
    )


def get_plan_or_404(db: Session, user: User, plan_id: int) -> Plan:
    plan = (
        db.query(Plan)
        .options(selectinload(Plan.transactions))
        .filter(Plan.id == plan_id, Plan.user_id == user.id)
        .first()
    )
    if not plan or plan.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Plan not found")
    return plan


def ensure_plan_is_open(plan: Plan) -> None:
    if plan.closed_at is not None:
        raise HTTPException(status_code=400, detail="Plan is closed")


@router.get("", response_model=list[PlanOut])
def list_plans(
    include_closed: bool = Query(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    q = (
        db.query(Plan)
        .options(selectinload(Plan.transactions))
        .filter(Plan.user_id == user.id, Plan.deleted_at.is_(None))
    )
    if not include_closed:
        q = q.filter(Plan.closed_at.is_(None))
    plans = q.order_by(Plan.created_at.desc()).all()
    return [_to_plan_out(p) for p in plans]


@router.get("/{plan_id}", response_model=PlanOut)
def get_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return _to_plan_out(get_plan_or_404(db, user, plan_id))


@router.post("", response_model=PlanOut, status_code=201)
def create_plan(
    data: PlanCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    plan = Plan(
        user_id=user.id,
        name=data.name.strip(),
        comment=data.comment,
        direction=data.direction,
        source=data.source,
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return _to_plan_out(plan, [])


@router.post("/with-transactions", response_model=PlanWithTransactionsOut, status_code=201)
def create_plan_with_transactions(
    data: PlanWithTransactionsCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Создать план и пакет транзакций (обычно PLANNED) под ним — основной путь для ИИ."""
    plan = Plan(
        user_id=user.id,
        name=data.plan.name.strip(),
        comment=data.plan.comment,
        direction=data.plan.direction,
        source=data.plan.source,
    )
    db.add(plan)
    db.flush()

    created: list[Transaction] = []
    for tx_data in data.transactions:
        payload = tx_data.model_copy(update={"plan_id": plan.id})
        tx = _create_transaction_impl(db, user, payload)
        created.append(tx)

    db.commit()
    plan = get_plan_or_404(db, user, plan.id)
    for tx in created:
        db.refresh(tx)
    return PlanWithTransactionsOut(
        plan=_to_plan_out(plan),
        transactions=[TransactionOut.model_validate(tx) for tx in created],
    )


@router.patch("/{plan_id}", response_model=PlanOut)
def update_plan(
    plan_id: int,
    data: PlanUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    plan = get_plan_or_404(db, user, plan_id)
    if data.name is not None:
        plan.name = data.name.strip()
    if data.comment is not None:
        plan.comment = data.comment
    if data.direction is not None:
        plan.direction = data.direction
    db.commit()
    db.refresh(plan)
    return _to_plan_out(get_plan_or_404(db, user, plan.id))


@router.patch("/{plan_id}/close", response_model=PlanOut)
def close_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    plan = get_plan_or_404(db, user, plan_id)
    if plan.closed_at is None:
        plan.closed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(plan)
    return _to_plan_out(get_plan_or_404(db, user, plan.id))


@router.patch("/{plan_id}/reopen", response_model=PlanOut)
def reopen_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    plan = get_plan_or_404(db, user, plan_id)
    if plan.closed_at is not None:
        plan.closed_at = None
        db.commit()
        db.refresh(plan)
    return _to_plan_out(get_plan_or_404(db, user, plan.id))


@router.delete("/{plan_id}", status_code=204)
def delete_plan(
    plan_id: int,
    soft_delete_planned: bool = Query(default=True),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    plan = get_plan_or_404(db, user, plan_id)
    now = datetime.now(timezone.utc)
    plan.deleted_at = now
    if soft_delete_planned:
        (
            db.query(Transaction)
            .filter(
                Transaction.plan_id == plan.id,
                Transaction.user_id == user.id,
                Transaction.transaction_type == "PLANNED",
                # Закрытые (с фактом или SKIPPED) оставляем в истории.
                Transaction.status.notin_(("REALIZED", "SKIPPED")),
                Transaction.deleted_at.is_(None),
            )
            .update({"deleted_at": now}, synchronize_session=False)
        )
    db.commit()
    return None


@router.get("/{plan_id}/summary", response_model=PlanOut)
def plan_summary(
    plan_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Сводка план vs факт по плану (те же метрики, что в списке)."""
    return _to_plan_out(get_plan_or_404(db, user, plan_id))


@router.post("/{plan_id}/attach-transactions", response_model=PlanAttachTransactionsOut)
def attach_transactions_to_plan(
    plan_id: int,
    data: PlanAttachTransactions,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Прикрепить существующие транзакции к плану (выставить plan_id)."""
    plan = get_plan_or_404(db, user, plan_id)
    ensure_plan_is_open(plan)
    ids = list(dict.fromkeys(int(x) for x in data.transaction_ids))
    if not ids:
        raise HTTPException(status_code=400, detail="transaction_ids required")

    txs = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user.id,
            Transaction.id.in_(ids),
            Transaction.deleted_at.is_(None),
        )
        .all()
    )
    found = {tx.id for tx in txs}
    missing = [i for i in ids if i not in found]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Transactions not found: {missing[:5]}",
        )

    attached_ids: list[int] = []
    parent_ids = [tx.id for tx in txs if tx.is_split_parent]
    children_by_parent: dict[int, list[Transaction]] = {}
    if parent_ids:
        child_rows = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user.id,
                Transaction.parent_transaction_id.in_(parent_ids),
                Transaction.deleted_at.is_(None),
            )
            .all()
        )
        for child in child_rows:
            parent_id = child.parent_transaction_id
            if parent_id is None:
                continue
            children_by_parent.setdefault(parent_id, []).append(child)

    seen: set[int] = set()
    for tx in txs:
        ensure_plan_direction_compatible(plan, tx.direction)
        tx.plan_id = plan.id
        if tx.id not in seen:
            attached_ids.append(tx.id)
            seen.add(tx.id)
        for child in children_by_parent.get(tx.id, []):
            ensure_plan_direction_compatible(plan, child.direction)
            child.plan_id = plan.id
            if child.id not in seen:
                attached_ids.append(child.id)
                seen.add(child.id)

    db.commit()
    plan = get_plan_or_404(db, user, plan.id)
    return PlanAttachTransactionsOut(
        plan=_to_plan_out(plan),
        attached=len(attached_ids),
        transaction_ids=attached_ids,
    )


@router.get("/{plan_id}/photo")
def get_plan_photo(
    plan_id: int,
    db: Session = Depends(get_db),
):
    """Отдача фото без авторизации (как у активов), чтобы <img src> мог загрузить картинку."""
    plan = db.get(Plan, plan_id)
    if not plan or not plan.photo_data:
        raise HTTPException(status_code=404, detail="Photo not found.")
    media_type = plan.photo_mime or "application/octet-stream"
    return FastAPIResponse(
        content=plan.photo_data,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"},
    )


@router.post("/{plan_id}/photo", response_model=PlanOut)
async def upload_plan_photo(
    plan_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    plan = get_plan_or_404(db, user, plan_id)

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Файл не загружен.")
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Размер фотографии не должен превышать {MAX_PHOTO_BYTES // (1024 * 1024)} МБ.",
        )

    try:
        image = Image.open(BytesIO(data))
        image.verify()
        image = Image.open(BytesIO(data))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Неверный формат изображения.") from exc

    if image.format not in ALLOWED_PHOTO_FORMATS:
        raise HTTPException(status_code=400, detail="Недопустимый формат изображения.")

    width, height = image.size
    if width > MAX_PHOTO_DIM or height > MAX_PHOTO_DIM:
        raise HTTPException(
            status_code=400,
            detail=f"Разрешение фотографии не должно превышать {MAX_PHOTO_DIM}px.",
        )

    plan.photo_mime = FORMAT_TO_MIME[image.format]
    plan.photo_data = data
    plan.photo_updated_at = func.now()
    db.commit()
    db.refresh(plan)
    return _to_plan_out(get_plan_or_404(db, user, plan.id))
