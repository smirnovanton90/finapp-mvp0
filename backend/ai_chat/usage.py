"""Token usage accounting and platform quota enforcement."""

from __future__ import annotations

import json
import logging
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

from config import settings
from ai_chat.credits import (
    credits_micro_for_usage,
    format_credits,
    monthly_credit_limit_micro,
)
from models import AiTokenUsageEvent, AiUserTokenBalance, User

logger = logging.getLogger(__name__)

SOURCE_CHAT = "chat"
SOURCE_DASHBOARD_BRIEF = "dashboard_brief"
BILLED_PLATFORM = "platform"
BILLED_BYOK = "byok"


@dataclass
class UsageBreakdown:
    """Per-call / per-turn token usage with cache and reasoning details."""

    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cache_hit_tokens: int = 0
    cache_miss_tokens: int = 0
    reasoning_tokens: int = 0
    credits_micro: int = 0
    calls: int = 0

    def add(self, other: "UsageBreakdown") -> None:
        self.prompt_tokens += other.prompt_tokens
        self.completion_tokens += other.completion_tokens
        self.total_tokens += other.total_tokens
        self.cache_hit_tokens += other.cache_hit_tokens
        self.cache_miss_tokens += other.cache_miss_tokens
        self.reasoning_tokens += other.reasoning_tokens
        self.credits_micro += int(other.credits_micro or 0)
        self.calls += int(other.calls or 0)

    def as_message_usage(self) -> dict[str, int]:
        return {
            "input_cache_tokens": int(self.cache_hit_tokens),
            "input_cache_miss_tokens": int(self.cache_miss_tokens),
            "output_tokens": int(self.completion_tokens),
            "total_tokens": int(self.total_tokens),
            "credits_micro": int(self.credits_micro),
            "calls": int(self.calls),
        }

    def as_dict(self) -> dict[str, int]:
        return asdict(self)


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


def _nested_int(usage: dict[str, Any], key: str, nested_key: str) -> int:
    nested = usage.get(key)
    if isinstance(nested, dict):
        return _as_int(nested.get(nested_key))
    return 0


def extract_usage_details(raw: dict[str, Any] | None) -> UsageBreakdown:
    """Return detailed token usage from an OpenAI-style completion payload.

    DeepSeek reports cache breakdown via ``prompt_cache_hit_tokens`` and
    ``prompt_cache_miss_tokens``; OpenAI-style providers may report
    ``prompt_tokens_details.cached_tokens``. We normalize both.
    """
    usage = raw.get("usage") if isinstance(raw, dict) else None
    if not isinstance(usage, dict):
        return UsageBreakdown()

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
        return UsageBreakdown()

    cache_hit = _as_int(
        usage.get("prompt_cache_hit_tokens")
        or usage.get("cache_read_input_tokens")
        or usage.get("cached_tokens")
        or _nested_int(usage, "prompt_tokens_details", "cached_tokens")
        or _nested_int(usage, "input_tokens_details", "cached_tokens")
    )
    cache_miss_raw = usage.get("prompt_cache_miss_tokens")
    if cache_miss_raw is None:
        cache_miss_raw = usage.get("cache_creation_input_tokens")
    if cache_miss_raw is not None:
        cache_miss = _as_int(cache_miss_raw)
    else:
        cache_miss = max(prompt - cache_hit, 0) if prompt > 0 else 0
    if cache_hit + cache_miss == 0 and prompt > 0:
        cache_miss = prompt
    reasoning = _as_int(
        usage.get("reasoning_tokens")
        or _nested_int(usage, "completion_tokens_details", "reasoning_tokens")
        or _nested_int(usage, "output_tokens_details", "reasoning_tokens")
    )
    if prompt + completion <= 0:
        prompt = total

    return UsageBreakdown(
        prompt_tokens=prompt,
        completion_tokens=completion,
        total_tokens=total,
        cache_hit_tokens=cache_hit,
        cache_miss_tokens=cache_miss,
        reasoning_tokens=reasoning,
        calls=1,
    )


def extract_usage(raw: dict[str, Any] | None) -> tuple[int, int, int]:
    """Return (prompt, completion, total) from an OpenAI-style completion payload."""
    details = extract_usage_details(raw)
    return details.prompt_tokens, details.completion_tokens, details.total_tokens


def estimate_usage_from_messages(messages: list[dict[str, Any]] | None) -> tuple[int, int, int]:
    chars = 0
    for msg in messages or []:
        if not isinstance(msg, dict):
            continue
        content = msg.get("content")
        if isinstance(content, str):
            chars += len(content)
        elif isinstance(content, list):
            for part in content:
                if not isinstance(part, dict):
                    chars += len(str(part))
                    continue
                if part.get("type") in ("image_url", "image", "file"):
                    # Approximate compressed screenshot cost instead of
                    # counting its base64 payload as text tokens.
                    chars += 6_000
                else:
                    chars += len(str(part.get("text") or part))
        elif content is not None:
            chars += len(str(content))
    total = max(1, chars // 4) if chars else 1
    return total, 0, total


def estimate_usage_details_from_messages(
    messages: list[dict[str, Any]] | None,
) -> UsageBreakdown:
    prompt, completion, total = estimate_usage_from_messages(messages)
    return UsageBreakdown(
        prompt_tokens=prompt,
        completion_tokens=completion,
        total_tokens=total,
        cache_hit_tokens=0,
        cache_miss_tokens=prompt,
        calls=1,
    )


def estimate_prompt_tokens(
    messages: list[dict[str, Any]] | None,
    tools: list[dict[str, Any]] | None = None,
) -> int:
    """Conservative prompt-size estimate used for budget/quota pre-checks."""
    chars = 0
    for msg in messages or []:
        if not isinstance(msg, dict):
            continue
        content = msg.get("content")
        if isinstance(content, str):
            chars += len(content)
        elif isinstance(content, list):
            for part in content:
                if not isinstance(part, dict):
                    chars += len(str(part))
                    continue
                if part.get("type") in ("image_url", "image", "file"):
                    # A compressed screenshot is roughly 1-2k vision tokens.
                    chars += 6_000
                else:
                    chars += len(str(part.get("text") or part))
        elif content is not None:
            chars += len(str(content))
        if msg.get("tool_calls"):
            chars += len(json.dumps(msg.get("tool_calls"), ensure_ascii=False, default=str))
    if tools:
        chars += len(json.dumps(tools, ensure_ascii=False, default=str))
    return max(1, chars // 3) if chars else 1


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


# Moscow is permanently UTC+3 (no DST); the monthly limit resets at 00:00 MSK
# on the 1st day of each month.
MSK = timezone(timedelta(hours=3), name="Europe/Moscow")


def month_bounds_msk(now: datetime | None = None) -> tuple[datetime, datetime]:
    """Return current MSK calendar month as [start_utc, end_utc)."""
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    current_msk = current.astimezone(MSK)
    start_msk = current_msk.replace(
        day=1, hour=0, minute=0, second=0, microsecond=0
    )
    if start_msk.month == 12:
        end_msk = start_msk.replace(year=start_msk.year + 1, month=1)
    else:
        end_msk = start_msk.replace(month=start_msk.month + 1)
    return start_msk.astimezone(timezone.utc), end_msk.astimezone(timezone.utc)


# Backward-compatible alias for any external imports.
month_bounds_utc = month_bounds_msk


def _event_credits_micro(event: AiTokenUsageEvent) -> int:
    stored = int(getattr(event, "credits_micro", 0) or 0)
    if stored > 0:
        return stored
    cache_hit = int(event.cache_hit_tokens or 0)
    cache_miss = int(event.cache_miss_tokens or 0)
    if cache_hit == 0 and cache_miss == 0:
        cache_miss = max(int(event.prompt_tokens or 0), int(event.total_tokens or 0) - int(event.completion_tokens or 0))
    return credits_micro_for_usage(
        event.provider,
        event.model,
        cache_hit_tokens=cache_hit,
        cache_miss_tokens=cache_miss,
        output_tokens=int(event.completion_tokens or 0),
        at=event.created_at,
    )


def monthly_credits_micro(
    db: Session,
    user: User,
    *,
    billed_to: str | None = None,
    now: datetime | None = None,
) -> int:
    start, end = month_bounds_msk(now)
    q = db.query(AiTokenUsageEvent).filter(
        AiTokenUsageEvent.user_id == user.id,
        AiTokenUsageEvent.created_at >= start,
        AiTokenUsageEvent.created_at < end,
    )
    if billed_to:
        q = q.filter(AiTokenUsageEvent.billed_to == billed_to)
    total = 0
    for event in q.all():
        total += _event_credits_micro(event)
    return total


def assert_platform_quota(
    db: Session,
    user: User,
    *,
    billed_to: str,
    projected_tokens: int = 0,
) -> None:
    if billed_to != BILLED_PLATFORM:
        return
    limit = monthly_credit_limit_micro()
    if limit <= 0:
        return
    used = monthly_credits_micro(db, user, billed_to=BILLED_PLATFORM)
    projected = 0
    if projected_tokens and projected_tokens > 0:
        projected = credits_micro_for_usage(
            "deepseek",
            "deepseek-flash",
            cache_miss_tokens=int(projected_tokens),
        )
    if used >= limit or (projected > 0 and used + projected > limit):
        raise RuntimeError(
            f"Месячный лимит кредитов исчерпан: потрачено {format_credits(used)} "
            f"из {format_credits(limit)} кредитов. Можно сохранить свой API-ключ "
            "в личном кабинете."
        )


def record_usage_detailed(
    db: Session,
    user: User,
    *,
    raw: dict[str, Any] | None,
    provider: str,
    model: str | None,
    billed_to: str,
    source: str,
    messages: list[dict[str, Any]] | None = None,
    thread_id: int | None = None,
    turn_id: str | None = None,
    round_index: int | None = None,
    stage: str | None = None,
) -> UsageBreakdown:
    details = extract_usage_details(raw)
    if details.total_tokens <= 0:
        details = estimate_usage_details_from_messages(messages)
        logger.info(
            "ai usage estimated user=%s provider=%s source=%s total=%s",
            user.id,
            provider,
            source,
            details.total_tokens,
        )
    details.calls = 1
    details.credits_micro = credits_micro_for_usage(
        provider,
        model,
        cache_hit_tokens=details.cache_hit_tokens,
        cache_miss_tokens=details.cache_miss_tokens,
        output_tokens=details.completion_tokens,
    )
    event = AiTokenUsageEvent(
        user_id=user.id,
        provider=provider,
        model=(model or "")[:120] or None,
        source=source,
        billed_to=billed_to if billed_to in (BILLED_PLATFORM, BILLED_BYOK) else BILLED_PLATFORM,
        prompt_tokens=details.prompt_tokens,
        completion_tokens=details.completion_tokens,
        total_tokens=details.total_tokens,
        cache_hit_tokens=details.cache_hit_tokens,
        cache_miss_tokens=details.cache_miss_tokens,
        reasoning_tokens=details.reasoning_tokens,
        credits_micro=details.credits_micro,
        thread_id=thread_id,
        turn_id=turn_id,
        round_index=round_index,
        stage=stage,
    )
    db.add(event)
    balance = get_or_create_balance(db, user.id, for_update=True)
    balance.used_tokens = int(balance.used_tokens or 0) + details.total_tokens
    balance.prompt_tokens = int(balance.prompt_tokens or 0) + details.prompt_tokens
    balance.completion_tokens = int(balance.completion_tokens or 0) + details.completion_tokens
    if event.billed_to == BILLED_PLATFORM:
        balance.platform_used_tokens = int(balance.platform_used_tokens or 0) + details.total_tokens
    db.add(balance)
    db.commit()
    return details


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
    thread_id: int | None = None,
    turn_id: str | None = None,
    round_index: int | None = None,
    stage: str | None = None,
) -> int:
    details = record_usage_detailed(
        db,
        user,
        raw=raw,
        provider=provider,
        model=model,
        billed_to=billed_to,
        source=source,
        messages=messages,
        thread_id=thread_id,
        turn_id=turn_id,
        round_index=round_index,
        stage=stage,
    )
    return details.total_tokens


def monthly_byok_usage_by_provider(
    db: Session,
    user: User,
    *,
    now: datetime | None = None,
) -> dict[str, dict[str, Any]]:
    """Monthly token/credit usage of the user's own keys, grouped by provider."""
    start, end = month_bounds_msk(now)
    events = (
        db.query(AiTokenUsageEvent)
        .filter(
            AiTokenUsageEvent.user_id == user.id,
            AiTokenUsageEvent.created_at >= start,
            AiTokenUsageEvent.created_at < end,
            AiTokenUsageEvent.billed_to == BILLED_BYOK,
        )
        .all()
    )
    result: dict[str, dict[str, Any]] = {}
    for event in events:
        provider = (event.provider or "").strip().lower() or "unknown"
        item = result.setdefault(
            provider,
            {
                "provider": provider,
                "used_tokens": 0,
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "credits_micro": 0,
            },
        )
        item["used_tokens"] += int(event.total_tokens or 0)
        item["prompt_tokens"] += int(event.prompt_tokens or 0)
        item["completion_tokens"] += int(event.completion_tokens or 0)
        item["credits_micro"] += _event_credits_micro(event)
    return result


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
    period_start, period_end = month_bounds_msk()
    platform_credits = monthly_credits_micro(
        db, user, billed_to=BILLED_PLATFORM, now=period_start
    )
    byok_credits = monthly_credits_micro(db, user, billed_to=BILLED_BYOK, now=period_start)
    limit_credits = monthly_credit_limit_micro()
    remaining_credits = (
        None if limit_credits <= 0 else max(0, limit_credits - platform_credits)
    )
    return {
        # Legacy lifetime token counters (kept for compatibility).
        "used_tokens": used,
        "platform_used_tokens": platform_used,
        "byok_used_tokens": max(0, used - platform_used),
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "quota_tokens": quota,
        "remaining_tokens": remaining,
        # Monthly credits (current billing month).
        "used_credits_micro": platform_credits + byok_credits,
        "platform_used_credits_micro": platform_credits,
        "byok_used_credits_micro": byok_credits,
        "monthly_limit_credits_micro": limit_credits,
        "remaining_credits_micro": remaining_credits,
        "period_start": period_start,
        "period_end": period_end,
        "period_timezone": "Europe/Moscow",
        "quota_exhausted": bool(limit_credits > 0 and platform_credits >= limit_credits),
        "byok_by_provider": monthly_byok_usage_by_provider(
            db, user, now=period_start
        ),
    }
