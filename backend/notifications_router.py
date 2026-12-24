"""Настройки уведомлений и подписка на web push."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from auth import get_current_user
from config import settings
from db import get_db
from models import PushSubscription, User
from notification_schedule import (
    normalize_advance_days,
    normalize_budget_mode,
    normalize_horizon,
    normalize_hour,
    normalize_repeat,
    normalize_summary_frequency,
    normalize_time,
    normalize_timezone,
    normalize_weekday,
)
from push_notify import vapid_configured

router = APIRouter(prefix="/users/me", tags=["notifications"])


class NotificationSettingsOut(BaseModel):
    actualization_reminders_enabled: bool
    planned_payment_reminders_enabled: bool
    budget_reminders_enabled: bool
    upcoming_payment_reminders_enabled: bool
    deposit_reminders_enabled: bool
    period_summary_reminders_enabled: bool
    monthly_summary_reminders_enabled: bool
    actualization_reminder_hour: int
    actualization_reminder_repeat: str
    planned_payment_reminder_hour: int
    planned_payment_reminder_repeat: str
    upcoming_payment_reminder_hour: int
    upcoming_payment_horizon_days: int
    budget_reminder_mode: str
    budget_reminder_hour: int
    deposit_reminder_hour: int
    deposit_reminder_advance_days: int
    period_summary_hour: int
    period_summary_frequency: str
    period_summary_weekday: int
    monthly_summary_reminder_hour: int
    monthly_summary_reminder_time: str
    monthly_summary_reminder_timezone: str
    actualization_reminder_time: str
    actualization_reminder_timezone: str
    planned_payment_reminder_time: str
    planned_payment_reminder_timezone: str
    upcoming_payment_reminder_time: str
    upcoming_payment_reminder_timezone: str
    budget_reminder_time: str
    budget_reminder_timezone: str
    deposit_reminder_time: str
    deposit_reminder_timezone: str
    period_summary_time: str
    period_summary_timezone: str
    push_subscribed: bool
    vapid_configured: bool


class NotificationSettingsUpdate(BaseModel):
    actualization_reminders_enabled: bool | None = None
    planned_payment_reminders_enabled: bool | None = None
    budget_reminders_enabled: bool | None = None
    upcoming_payment_reminders_enabled: bool | None = None
    deposit_reminders_enabled: bool | None = None
    period_summary_reminders_enabled: bool | None = None
    monthly_summary_reminders_enabled: bool | None = None
    actualization_reminder_hour: int | None = None
    actualization_reminder_repeat: str | None = None
    planned_payment_reminder_hour: int | None = None
    planned_payment_reminder_repeat: str | None = None
    upcoming_payment_reminder_hour: int | None = None
    upcoming_payment_horizon_days: int | None = None
    budget_reminder_mode: str | None = None
    budget_reminder_hour: int | None = None
    deposit_reminder_hour: int | None = None
    deposit_reminder_advance_days: int | None = None
    period_summary_hour: int | None = None
    period_summary_frequency: str | None = None
    period_summary_weekday: int | None = None
    monthly_summary_reminder_hour: int | None = None
    monthly_summary_reminder_time: str | None = None
    monthly_summary_reminder_timezone: str | None = None
    actualization_reminder_time: str | None = None
    actualization_reminder_timezone: str | None = None
    planned_payment_reminder_time: str | None = None
    planned_payment_reminder_timezone: str | None = None
    upcoming_payment_reminder_time: str | None = None
    upcoming_payment_reminder_timezone: str | None = None
    budget_reminder_time: str | None = None
    budget_reminder_timezone: str | None = None
    deposit_reminder_time: str | None = None
    deposit_reminder_timezone: str | None = None
    period_summary_time: str | None = None
    period_summary_timezone: str | None = None

    @field_validator(
        "actualization_reminder_time",
        "planned_payment_reminder_time",
        "upcoming_payment_reminder_time",
        "budget_reminder_time",
        "deposit_reminder_time",
        "period_summary_time",
        "monthly_summary_reminder_time",
    )
    @classmethod
    def _time(cls, value: str | None) -> str | None:
        return None if value is None else normalize_time(value)

    @field_validator(
        "actualization_reminder_timezone",
        "planned_payment_reminder_timezone",
        "upcoming_payment_reminder_timezone",
        "budget_reminder_timezone",
        "deposit_reminder_timezone",
        "period_summary_timezone",
        "monthly_summary_reminder_timezone",
    )
    @classmethod
    def _timezone(cls, value: str | None) -> str | None:
        return None if value is None else normalize_timezone(value)

    @field_validator(
        "actualization_reminder_hour",
        "planned_payment_reminder_hour",
        "upcoming_payment_reminder_hour",
        "budget_reminder_hour",
        "deposit_reminder_hour",
        "period_summary_hour",
        "monthly_summary_reminder_hour",
    )
    @classmethod
    def _hour(cls, value: int | None) -> int | None:
        return None if value is None else normalize_hour(value)

    @field_validator("actualization_reminder_repeat", "planned_payment_reminder_repeat")
    @classmethod
    def _repeat(cls, value: str | None) -> str | None:
        return None if value is None else normalize_repeat(value)

    @field_validator("budget_reminder_mode")
    @classmethod
    def _budget_mode(cls, value: str | None) -> str | None:
        return None if value is None else normalize_budget_mode(value)

    @field_validator("period_summary_frequency")
    @classmethod
    def _summary_frequency(cls, value: str | None) -> str | None:
        return None if value is None else normalize_summary_frequency(value)

    @field_validator("period_summary_weekday")
    @classmethod
    def _weekday(cls, value: int | None) -> int | None:
        return None if value is None else normalize_weekday(value)

    @field_validator("upcoming_payment_horizon_days")
    @classmethod
    def _horizon(cls, value: int | None) -> int | None:
        return None if value is None else normalize_horizon(value)

    @field_validator("deposit_reminder_advance_days")
    @classmethod
    def _advance(cls, value: int | None) -> int | None:
        return None if value is None else normalize_advance_days(value)


class PushSubscribeIn(BaseModel):
    endpoint: str = Field(min_length=8, max_length=2000)
    p256dh: str = Field(min_length=8, max_length=500)
    auth: str = Field(min_length=8, max_length=500)


class PushUnsubscribeIn(BaseModel):
    endpoint: str | None = Field(default=None, max_length=2000)


class VapidPublicKeyOut(BaseModel):
    public_key: str


def _settings_out(db: Session, user: User) -> NotificationSettingsOut:
    subscribed = (
        db.query(PushSubscription.id)
        .filter(PushSubscription.user_id == user.id)
        .first()
        is not None
    )
    return NotificationSettingsOut(
        actualization_reminders_enabled=bool(user.actualization_reminders_enabled),
        planned_payment_reminders_enabled=bool(user.planned_payment_reminders_enabled),
        budget_reminders_enabled=bool(user.budget_reminders_enabled),
        upcoming_payment_reminders_enabled=bool(user.upcoming_payment_reminders_enabled),
        deposit_reminders_enabled=bool(user.deposit_reminders_enabled),
        period_summary_reminders_enabled=bool(user.period_summary_reminders_enabled),
        monthly_summary_reminders_enabled=bool(
            getattr(user, "monthly_summary_reminders_enabled", True)
        ),
        actualization_reminder_hour=int(user.actualization_reminder_hour),
        actualization_reminder_repeat=user.actualization_reminder_repeat or "DAILY",
        planned_payment_reminder_hour=int(user.planned_payment_reminder_hour),
        planned_payment_reminder_repeat=user.planned_payment_reminder_repeat or "DAILY",
        upcoming_payment_reminder_hour=int(user.upcoming_payment_reminder_hour),
        upcoming_payment_horizon_days=int(user.upcoming_payment_horizon_days),
        budget_reminder_mode=user.budget_reminder_mode or "IMMEDIATE",
        budget_reminder_hour=int(user.budget_reminder_hour),
        deposit_reminder_hour=int(user.deposit_reminder_hour),
        deposit_reminder_advance_days=int(user.deposit_reminder_advance_days),
        period_summary_hour=int(user.period_summary_hour),
        period_summary_frequency=user.period_summary_frequency or "BOTH",
        period_summary_weekday=int(user.period_summary_weekday),
        monthly_summary_reminder_hour=int(
            getattr(user, "monthly_summary_reminder_hour", 8)
        ),
        monthly_summary_reminder_time=getattr(
            user, "monthly_summary_reminder_time", "08:00"
        )
        or "08:00",
        monthly_summary_reminder_timezone=getattr(
            user, "monthly_summary_reminder_timezone", user.timezone
        )
        or user.timezone,
        actualization_reminder_time=user.actualization_reminder_time or "08:00",
        actualization_reminder_timezone=user.actualization_reminder_timezone or user.timezone,
        planned_payment_reminder_time=user.planned_payment_reminder_time or "08:00",
        planned_payment_reminder_timezone=user.planned_payment_reminder_timezone or user.timezone,
        upcoming_payment_reminder_time=user.upcoming_payment_reminder_time or "20:00",
        upcoming_payment_reminder_timezone=user.upcoming_payment_reminder_timezone or user.timezone,
        budget_reminder_time=user.budget_reminder_time or "08:00",
        budget_reminder_timezone=user.budget_reminder_timezone or user.timezone,
        deposit_reminder_time=user.deposit_reminder_time or "08:00",
        deposit_reminder_timezone=user.deposit_reminder_timezone or user.timezone,
        period_summary_time=user.period_summary_time or "08:00",
        period_summary_timezone=user.period_summary_timezone or user.timezone,
        push_subscribed=subscribed,
        vapid_configured=vapid_configured(),
    )


@router.get("/notifications", response_model=NotificationSettingsOut)
def get_notification_settings(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return _settings_out(db, user)


@router.patch("/notifications", response_model=NotificationSettingsOut)
def update_notification_settings(
    payload: NotificationSettingsUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    updates = payload.model_dump(exclude_unset=True)
    hour_by_time = {
        "actualization_reminder_time": "actualization_reminder_hour",
        "planned_payment_reminder_time": "planned_payment_reminder_hour",
        "upcoming_payment_reminder_time": "upcoming_payment_reminder_hour",
        "budget_reminder_time": "budget_reminder_hour",
        "deposit_reminder_time": "deposit_reminder_hour",
        "period_summary_time": "period_summary_hour",
        "monthly_summary_reminder_time": "monthly_summary_reminder_hour",
    }
    for field, value in updates.items():
        if value is None:
            continue
        setattr(user, field, value)
        hour_field = hour_by_time.get(field)
        if hour_field:
            setattr(user, hour_field, int(str(value).split(":")[0]))
    if updates:
        db.add(user)
        db.commit()
        db.refresh(user)
    return _settings_out(db, user)


@router.get("/push/vapid-public-key", response_model=VapidPublicKeyOut)
def get_vapid_public_key(user: User = Depends(get_current_user)):
    _ = user
    if not settings.vapid_public_key:
        raise HTTPException(status_code=503, detail="Web push не настроен")
    return VapidPublicKeyOut(public_key=settings.vapid_public_key)


@router.post("/push/subscribe", response_model=NotificationSettingsOut)
def subscribe_push(
    payload: PushSubscribeIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = (
        db.query(PushSubscription)
        .filter(PushSubscription.endpoint == payload.endpoint)
        .first()
    )
    if row is None:
        row = PushSubscription(
            user_id=user.id,
            endpoint=payload.endpoint.strip(),
            p256dh=payload.p256dh.strip(),
            auth=payload.auth.strip(),
        )
        db.add(row)
    else:
        row.user_id = user.id
        row.p256dh = payload.p256dh.strip()
        row.auth = payload.auth.strip()
        db.add(row)
    db.commit()
    return _settings_out(db, user)


@router.delete("/push/subscribe", response_model=NotificationSettingsOut)
def unsubscribe_push(
    payload: PushUnsubscribeIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    q = db.query(PushSubscription).filter(PushSubscription.user_id == user.id)
    endpoint = (payload.endpoint.strip() if payload and payload.endpoint else "")
    if endpoint:
        q = q.filter(PushSubscription.endpoint == endpoint)
    q.delete(synchronize_session=False)
    db.commit()
    return _settings_out(db, user)
