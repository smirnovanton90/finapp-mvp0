"""Web Push: подписки браузера и уведомление о сообщении Финатика."""

from __future__ import annotations

import json
import logging

from sqlalchemy.orm import Session

from config import settings
from models import PushSubscription, User

logger = logging.getLogger(__name__)


def vapid_configured() -> bool:
    return bool(settings.vapid_public_key and settings.vapid_private_key)


def _notification_body(message: str | None) -> str:
    text = (message or "").strip()
    if not text:
        return "Новое сообщение в чате"
    encoded = text.encode("utf-8")
    if len(encoded) <= 3000:
        return text
    clipped = encoded[:2997].decode("utf-8", errors="ignore").rstrip()
    return f"{clipped}..."


def send_chat_push(
    db: Session,
    user: User,
    message: str | None = None,
    url: str = "/assistant",
) -> None:
    if not vapid_configured():
        return
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        logger.warning("pywebpush is not installed, skip web push")
        return

    rows = db.query(PushSubscription).filter(PushSubscription.user_id == user.id).all()
    if not rows:
        return
    payload = json.dumps(
        {
            "title": "Финатик",
            "body": _notification_body(message),
            "url": url or "/assistant",
        },
        ensure_ascii=False,
    )
    subject = settings.vapid_subject or "mailto:noreply@localhost"
    stale: list[PushSubscription] = []
    for row in rows:
        try:
            webpush(
                subscription_info={
                    "endpoint": row.endpoint,
                    "keys": {"p256dh": row.p256dh, "auth": row.auth},
                },
                data=payload,
                vapid_private_key=settings.vapid_private_key,
                vapid_claims={"sub": subject},
            )
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in {404, 410}:
                stale.append(row)
            else:
                logger.exception("Web push failed for user %s", user.id)
        except Exception:
            logger.exception("Web push failed for user %s", user.id)
    if stale:
        for row in stale:
            db.delete(row)
        db.commit()
