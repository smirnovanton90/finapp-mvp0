from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

from fastapi import Request
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from auth import hash_auth_secret
from config import settings
from models import AuthRateLimitEvent


class RateLimitExceeded(Exception):
    def __init__(self, retry_after: int):
        super().__init__("Too many requests")
        self.retry_after = max(1, int(retry_after))


def _plural_ru(value: int, one: str, few: str, many: str) -> str:
    if value % 10 == 1 and value % 100 != 11:
        return one
    if value % 10 in (2, 3, 4) and value % 100 not in (12, 13, 14):
        return few
    return many


def format_retry_after(seconds: int) -> str:
    """Человекочитаемое ожидание: до минуты — секунды, дальше — минуты."""
    total = max(1, int(seconds))
    if total < 60:
        return f"{total} {_plural_ru(total, 'секунду', 'секунды', 'секунд')}"
    minutes = math.ceil(total / 60)
    return f"{minutes} {_plural_ru(minutes, 'минуту', 'минуты', 'минут')}"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _key_hash(raw_key: str) -> str:
    return hash_auth_secret(str(raw_key or "unknown").strip().lower(), "rate-limit")


def client_ip(request: Request | None) -> str:
    if request is None:
        return "unknown"
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            first = forwarded.split(",", 1)[0].strip()
            if first:
                return first
        real_ip = request.headers.get("x-real-ip")
        if real_ip:
            return real_ip.strip()
    return request.client.host if request.client else "unknown"


def _lock_key(db: Session, action: str, key_hash: str) -> None:
    # Сериализует проверку и запись события для одного ключа в рамках транзакции.
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
        {"lock_key": f"auth-rl:{action}:{key_hash}"},
    )


def enforce_rate_limit(
    db: Session,
    *,
    action: str,
    raw_key: str,
    limit: int,
    window_seconds: int,
    cooldown_seconds: int = 0,
) -> None:
    """Проверяет лимит и фиксирует попытку. Бросает RateLimitExceeded без коммита."""
    now = _now()
    key_hash = _key_hash(raw_key)
    window_start = now - timedelta(seconds=window_seconds)
    _lock_key(db, action, key_hash)
    # Чистим старые события этого ключа, чтобы таблица не росла бесконечно.
    db.execute(
        delete(AuthRateLimitEvent).where(
            AuthRateLimitEvent.action == action,
            AuthRateLimitEvent.key_hash == key_hash,
            AuthRateLimitEvent.created_at < window_start,
        )
    )
    rows = db.execute(
        select(AuthRateLimitEvent.created_at)
        .where(
            AuthRateLimitEvent.action == action,
            AuthRateLimitEvent.key_hash == key_hash,
            AuthRateLimitEvent.created_at >= window_start,
        )
        .order_by(AuthRateLimitEvent.created_at.asc())
    ).scalars().all()
    if cooldown_seconds and rows:
        elapsed = (now - rows[-1]).total_seconds()
        if elapsed < cooldown_seconds:
            raise RateLimitExceeded(math.ceil(cooldown_seconds - elapsed))
    if len(rows) >= limit:
        oldest = rows[0]
        raise RateLimitExceeded(
            math.ceil(window_seconds - (now - oldest).total_seconds())
        )
    db.add(AuthRateLimitEvent(action=action, key_hash=key_hash, created_at=now))
    db.commit()


def check_rate_limit(
    db: Session,
    *,
    action: str,
    raw_key: str,
    limit: int,
    window_seconds: int,
) -> None:
    now = _now()
    key_hash = _key_hash(raw_key)
    window_start = now - timedelta(seconds=window_seconds)
    rows = db.execute(
        select(AuthRateLimitEvent.created_at)
        .where(
            AuthRateLimitEvent.action == action,
            AuthRateLimitEvent.key_hash == key_hash,
            AuthRateLimitEvent.created_at >= window_start,
        )
        .order_by(AuthRateLimitEvent.created_at.asc())
    ).scalars().all()
    if len(rows) >= limit:
        raise RateLimitExceeded(
            math.ceil(window_seconds - (now - rows[0]).total_seconds())
        )


def record_rate_limit_event(db: Session, *, action: str, raw_key: str) -> None:
    db.add(
        AuthRateLimitEvent(
            action=action,
            key_hash=_key_hash(raw_key),
            created_at=_now(),
        )
    )
    db.commit()


def clear_rate_limit(db: Session, *, action: str, raw_key: str) -> None:
    db.execute(
        delete(AuthRateLimitEvent).where(
            AuthRateLimitEvent.action == action,
            AuthRateLimitEvent.key_hash == _key_hash(raw_key),
        )
    )
    db.commit()


def cleanup_expired_auth_rows(db: Session) -> None:
    """Удаляет просроченные заявки, токены и старые события rate limit."""
    from models import EmailChangeRequest, PasswordResetToken, PendingRegistration

    now = _now()
    db.execute(
        delete(PendingRegistration).where(
            PendingRegistration.code_expires_at < now - timedelta(days=1)
        )
    )
    db.execute(
        delete(EmailChangeRequest).where(
            EmailChangeRequest.code_expires_at < now - timedelta(days=1)
        )
    )
    db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.expires_at < now - timedelta(days=1)
        )
    )
    db.execute(
        delete(AuthRateLimitEvent).where(
            AuthRateLimitEvent.created_at < now - timedelta(days=2)
        )
    )
    db.commit()
