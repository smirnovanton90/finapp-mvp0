"""Доставка напоминания: чат при наличии ИИ и push."""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from models import User

logger = logging.getLogger(__name__)


def deliver_user_reminder(
    db: Session,
    user: User,
    *,
    chat_content: str,
    push_text: str,
    fallback_url: str,
    ui_cards: list[dict] | None = None,
    push_url: str | None = None,
) -> None:
    from actualization import post_assistant_message
    from ai_chat.availability import user_has_ai_chat

    posted_to_chat = user_has_ai_chat(db, user)
    if posted_to_chat:
        post_assistant_message(db, user, chat_content, ui_cards)
    try:
        from push_notify import send_chat_push

        send_chat_push(
            db,
            user,
            push_text,
            url=push_url or ("/assistant" if posted_to_chat else fallback_url),
        )
    except Exception:
        logger.exception("Failed to send reminder push for user %s", user.id)
