"""Token usage accounting and platform quota enforcement."""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy.orm import Session

from config import settings
from models import AiTokenUsageEvent, AiUserTokenBalance, User

logger = logging.getLogger(__name__)

SOURCE_CHAT = "chat"
SOURCE_DASHBOARD_BRIEF = "dashboard_brief"
BILLED_PLATFORM = "platform"
BILLED_BYOK = "byok"


def platform_quota() -> int:
    try:
        return max(0, int(settings.ai_platform_token_quota or 0))
    except (TypeError, ValueError):
        return 0


def _as_int(value: Any) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return 0
    return n if n > 0 else 0


def extract_usage(raw: dict[str, Any] | None) -> tuple[int, int, int]:
    """Return (prompt, completion, total) from an OpenAI-style completion payload."""
    usage = raw.get("usage") if isinstance(raw, dict) else None
    if not isinstance(usage, dict):
        return 0, 0, 0
    prompt = _as_int(
        usage.get("prompt_tokens")
        or usage.get("input_tokens")
        or usage.get("inputTextTokens")
    )
    completion = _as_int(
        usage.get("completion_tokens")
        or usage.get("output_tokens")
        or usage.get("completionTokens")
    )
    total = _as_int(usage.get("total_tokens") or usage.get("totalTokens"))
    if total <= 0:
        total = prompt + completion
    if total <= 0:
        return 0, 0, 0
    if prompt + completion <= 0:
        prompt = total
    return prompt, completion, total


def estimate_usage_from_messages(messages: list[dict[str, Any]] | None) -> tuple[int, int, int]:
    chars = 0
    for msg in messages or []:
        if not isinstance(msg, dict):
            continue
        content = msg.get("content")
        if isinstance(content, str):
            chars += len(content)
        elif content is not None:
            chars += len(str(content))
    total = max(1, chars // 4) if chars else 1
    return total, 0, total


def get_or_create_balance(
    db: Session, user_id: int, *, for_update: bool = False
) -> AiUserTokenBalance:
    q = db.query(AiUserTokenBalance).filter(AiUserTokenBalance.user_id == user_id)
    if for_update:
        q = q.with_for_update()
    row = q.first()
    if row:
        return row
    row = AiUserTokenBalance(
        user_id=user_id,
        used_tokens=0,
        platform_used_tokens=0,
        prompt_tokens=0,
        completion_tokens=0,
    )
    db.add(row)
    db.flush()
    if for_update:
        locked = (
            db.query(AiUserTokenBalance)
            .filter(AiUserTokenBalance.user_id == user_id)
            .with_for_update()
            .first()
        )
        if locked:
            return locked
    return row


def assert_platform_quota(db: Session, user: User, *, billed_to: str) -> None:
    if billed_to != BILLED_PLATFORM:
        return
    quota = platform_quota()
    if quota <= 0:
        return
    balance = get_or_create_balance(db, user.id, for_update=False)
    used = int(balance.platform_used_tokens or 0)
    if used >= quota:
        raise RuntimeError(
            f"Лимит токенов исчерпан: потрачено {used} из {quota}. "
            "Можно сохранить свой API-ключ в личном кабинете."
        )


def record_usage(
    db: Session,
    user: User,
    *,
    raw: dict[str, Any] | None,
    provider: str,
    model: str | None,
    billed_to: str,
    source: str,
    messages: list[dict[str, Any]] | None = None,
) -> int:
    prompt, completion, total = extract_usage(raw)
    if total <= 0:
        prompt, completion, total = estimate_usage_from_messages(messages)
        logger.info(
            "ai usage estimated user=%s provider=%s source=%s total=%s",
            user.id,
            provider,
            source,
            total,
        )
    event = AiTokenUsageEvent(
        user_id=user.id,
        provider=provider,
        model=(model or "")[:120] or None,
        source=source,
        billed_to=billed_to if billed_to in (BILLED_PLATFORM, BILLED_BYOK) else BILLED_PLATFORM,
        prompt_tokens=prompt,
        completion_tokens=completion,
        total_tokens=total,
    )
    db.add(event)
    balance = get_or_create_balance(db, user.id, for_update=True)
    balance.used_tokens = int(balance.used_tokens or 0) + total
    balance.prompt_tokens = int(balance.prompt_tokens or 0) + prompt
    balance.completion_tokens = int(balance.completion_tokens or 0) + completion
    if event.billed_to == BILLED_PLATFORM:
        balance.platform_used_tokens = int(balance.platform_used_tokens or 0) + total
    db.add(balance)
    db.commit()
    return total


def usage_summary(db: Session, user: User) -> dict[str, Any]:
    balance = (
        db.query(AiUserTokenBalance)
        .filter(AiUserTokenBalance.user_id == user.id)
        .first()
    )
    used = int(balance.used_tokens or 0) if balance else 0
    platform_used = int(balance.platform_used_tokens or 0) if balance else 0
    prompt = int(balance.prompt_tokens or 0) if balance else 0
    completion = int(balance.completion_tokens or 0) if balance else 0
    quota = platform_quota()
    remaining = None if quota <= 0 else max(0, quota - platform_used)
    return {
        "used_tokens": used,
        "platform_used_tokens": platform_used,
        "byok_used_tokens": max(0, used - platform_used),
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "quota_tokens": quota,
        "remaining_tokens": remaining,
        "quota_exhausted": bool(quota > 0 and platform_used >= quota),
    }
