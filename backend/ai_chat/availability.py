"""Есть ли у пользователя доступ к ИИ-чату."""

from __future__ import annotations

from sqlalchemy.orm import Session

from ai_chat.credentials import PROVIDER_DEEPSEEK, PROVIDER_YANDEX, resolve_credentials
from models import User


def user_has_ai_chat(db: Session, user: User) -> bool:
    return (
        resolve_credentials(db, user, PROVIDER_DEEPSEEK) is not None
        or resolve_credentials(db, user, PROVIDER_YANDEX) is not None
    )
