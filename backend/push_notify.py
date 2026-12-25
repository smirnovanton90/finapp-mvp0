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


def _vapid_subject() -> str:
    """Contact for VAPID JWT.

    Apple's push service (web.push.apple.com, used by Safari/iOS/macOS PWAs)
    rejects `mailto:...@localhost` with 403 BadJwtToken, so require a real
    e-mail address or https URL.
    """
    subject = (settings.vapid_subject or "").strip() or "mailto:noreply@example.com"
    if subject.startswith("mailto:"):
        email = subject[len("mailto:"):]
        domain = email.rsplit("@", 1)[-1].strip().lower() if "@" in email else ""
        if not domain or domain == "localhost" or domain.endswith(".localhost"):
            logger.error(
                "VAPID_SUBJECT=%r will be rejected by Apple push service; "
                "set a real mailto: address or https: URL",
                subject,
            )
    return subject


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
    subject = _vapid_subject()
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
                # pywebpush defaults to TTL=0 (drop if device is offline); reminders
                # should survive a short offline window on iOS/macOS.
                ttl=86400,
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
