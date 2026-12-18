"""Resolve LLM credentials: user BYOK first, then platform keys from env."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from sqlalchemy.orm import Session

from config import settings
from integration_token_crypto import decrypt_token
from models import AiProviderConnection, User

PROVIDER_DEEPSEEK = "deepseek"
PROVIDER_YANDEX = "yandex"
BillingSource = Literal["byok", "platform"]


@dataclass(frozen=True)
class ResolvedAiCredentials:
    provider: str
    api_key: str
    base_url: str | None
    folder_id: str | None
    default_model: str | None
    source: BillingSource


def platform_available(provider: str) -> bool:
    if provider == PROVIDER_DEEPSEEK:
        return bool((settings.deepseek_api_key or "").strip())
    if provider == PROVIDER_YANDEX:
        return bool(
            (settings.yandex_ai_api_key or "").strip()
            and (settings.yandex_ai_folder_id or "").strip()
        )
    return False


def connection_for(
    db: Session, user: User, provider: str
) -> AiProviderConnection | None:
    return (
        db.query(AiProviderConnection)
        .filter(
            AiProviderConnection.user_id == user.id,
            AiProviderConnection.provider == provider,
        )
        .first()
    )


def folder_id_from_conn(conn: AiProviderConnection | None) -> str:
    if not conn:
        return ""
    raw = conn.settings_json if isinstance(conn.settings_json, dict) else {}
    return str(raw.get("folder_id") or "").strip()


def _byok_credentials(
    conn: AiProviderConnection | None, provider: str
) -> ResolvedAiCredentials | None:
    if not conn or not conn.api_key_ciphertext:
        return None
    try:
        api_key = decrypt_token(conn.api_key_ciphertext)
    except Exception:
        return None
    if not (api_key or "").strip():
        return None
    folder_id = folder_id_from_conn(conn) or None
    if provider == PROVIDER_YANDEX and not folder_id:
        return None
    return ResolvedAiCredentials(
        provider=provider,
        api_key=api_key.strip(),
        base_url=(conn.base_url or "").strip() or None,
        folder_id=folder_id,
        default_model=(conn.default_model or "").strip() or None,
        source="byok",
    )


def _platform_credentials(provider: str) -> ResolvedAiCredentials | None:
    if provider == PROVIDER_DEEPSEEK:
        key = (settings.deepseek_api_key or "").strip()
        if not key:
            return None
        return ResolvedAiCredentials(
            provider=provider,
            api_key=key,
            base_url=None,
            folder_id=None,
            default_model="deepseek-chat",
            source="platform",
        )
    if provider == PROVIDER_YANDEX:
        key = (settings.yandex_ai_api_key or "").strip()
        folder_id = (settings.yandex_ai_folder_id or "").strip()
        if not key or not folder_id:
            return None
        return ResolvedAiCredentials(
            provider=provider,
            api_key=key,
            base_url=None,
            folder_id=folder_id,
            default_model="yandexgpt/latest",
            source="platform",
        )
    return None


def resolve_credentials(
    db: Session, user: User, provider: str
) -> ResolvedAiCredentials | None:
    conn = connection_for(db, user, provider)
    return _byok_credentials(conn, provider) or _platform_credentials(provider)


def require_credentials(
    db: Session, user: User, provider: str
) -> ResolvedAiCredentials:
    creds = resolve_credentials(db, user, provider)
    if creds:
        return creds
    if provider == PROVIDER_YANDEX:
        raise RuntimeError(
            "Yandex AI Studio сейчас недоступен: нет ключа приложения и нет вашего ключа в кабинете"
        )
    raise RuntimeError(
        "DeepSeek сейчас недоступен: нет ключа приложения и нет вашего ключа в кабинете"
    )
