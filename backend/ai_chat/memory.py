"""User memory + rolling conversation summary for the unified AI chat."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import or_, text
from sqlalchemy.orm import Session

from models import AiChatMessage, AiChatThread, AiUserMemory, User


def _public_role_filter():
    """User + final assistant; JSONB may hold JSON null ≠ SQL NULL."""
    return (
        AiChatMessage.role.in_(("user", "assistant")),
        or_(
            AiChatMessage.tool_calls_json.is_(None),
            text(
                "jsonb_typeof(ai_chat_messages.tool_calls_json) IS DISTINCT FROM 'array'"
            ),
        ),
    )

logger = logging.getLogger(__name__)

# Keep this many newest messages (all roles) in the live model context.
RECENT_MESSAGE_LIMIT = 48
# When public (user+final assistant) count above this, compress older into summary.
SUMMARY_TRIGGER_PUBLIC = 60
# Max chars of extracted older dialogue to feed into a local summary refresh.
SUMMARY_SOURCE_CHARS = 12_000
SUMMARY_MAX_CHARS = 6_000
MEMORY_BLOCK_MAX_CHARS = 4_000


def get_or_create_primary_thread(
    db: Session,
    user: User,
    *,
    provider: str = "deepseek",
    model: str = "deepseek-chat",
) -> AiChatThread:
    row = (
        db.query(AiChatThread)
        .filter(AiChatThread.user_id == user.id, AiChatThread.is_primary.is_(True))
        .first()
    )
    if row:
        return row
    # Fallback: any thread (post-merge should be one); else create.
    row = (
        db.query(AiChatThread)
        .filter(AiChatThread.user_id == user.id)
        .order_by(AiChatThread.created_at.asc(), AiChatThread.id.asc())
        .first()
    )
    if row:
        row.is_primary = True
        if not row.title or row.title == "Новый чат":
            row.title = "Финатик"
        db.add(row)
        db.commit()
        db.refresh(row)
        return row
    row = AiChatThread(
        user_id=user.id,
        title="Финатик",
        provider=provider,
        model=model,
        is_primary=True,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def memory_preamble(db: Session, user: User) -> str:
    rows = (
        db.query(AiUserMemory)
        .filter(AiUserMemory.user_id == user.id)
        .order_by(AiUserMemory.key.asc())
        .all()
    )
    if not rows:
        return ""
    lines = ["Память о пользователе (паттерны и предпочтения):"]
    for row in rows:
        payload = row.value
        if payload is None:
            continue
        try:
            rendered = json.dumps(payload, ensure_ascii=False)
        except (TypeError, ValueError):
            rendered = str(payload)
        if len(rendered) > 800:
            rendered = rendered[:797] + "…"
        lines.append(f"- {row.key}: {rendered}")
    text = "\n".join(lines)
    return text[:MEMORY_BLOCK_MAX_CHARS]


def get_user_memory(db: Session, user: User, key: str | None = None) -> dict[str, Any]:
    q = db.query(AiUserMemory).filter(AiUserMemory.user_id == user.id)
    if key:
        row = q.filter(AiUserMemory.key == key.strip()[:80]).first()
        if not row:
            return {"ok": True, "items": []}
        return {
            "ok": True,
            "items": [{"key": row.key, "value": row.value, "updated_at": _fmt(row.updated_at)}],
        }
    rows = q.order_by(AiUserMemory.key.asc()).all()
    return {
        "ok": True,
        "items": [
            {"key": r.key, "value": r.value, "updated_at": _fmt(r.updated_at)} for r in rows
        ],
    }


def update_user_memory(
    db: Session,
    user: User,
    key: str,
    value: Any,
    *,
    merge: bool = True,
) -> dict[str, Any]:
    k = (key or "").strip()[:80]
    if not k:
        return {"ok": False, "error": "Нужен ключ памяти"}
    row = (
        db.query(AiUserMemory)
        .filter(AiUserMemory.user_id == user.id, AiUserMemory.key == k)
        .first()
    )
    if row and merge and isinstance(row.value, dict) and isinstance(value, dict):
        merged = dict(row.value)
        merged.update(value)
        row.value = merged
    elif row:
        row.value = value
    else:
        row = AiUserMemory(user_id=user.id, key=k, value=value)
        db.add(row)
    row.updated_at = datetime.now(timezone.utc)
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"ok": True, "key": row.key, "value": row.value}


def get_conversation_summary(db: Session, user: User, thread: AiChatThread) -> dict[str, Any]:
    _ = user
    return {
        "ok": True,
        "summary": thread.summary_text or "",
        "until_message_id": thread.summary_until_message_id,
    }


def summary_preamble(thread: AiChatThread) -> str:
    text = (thread.summary_text or "").strip()
    if not text:
        return ""
    return (
        "Краткое содержание более ранней части этого диалога "
        f"(до сообщения #{thread.summary_until_message_id or '?'}):\n{text}"
    )[:SUMMARY_MAX_CHARS + 200]


def load_recent_messages(
    db: Session,
    thread: AiChatThread,
    *,
    limit: int = RECENT_MESSAGE_LIMIT,
) -> list[AiChatMessage]:
    """Newest `limit` public messages (user + final assistant), oldest→newest.

    Tool calls, tool results and replayed reasoning from completed turns are
    not sent to the model again. Inside the current turn the full tool
    transcript stays in memory and is used normally.
    """
    rows = (
        db.query(AiChatMessage)
        .filter(AiChatMessage.thread_id == thread.id, *_public_role_filter())
        .order_by(AiChatMessage.created_at.desc(), AiChatMessage.id.desc())
        .limit(limit)
        .all()
    )
    return list(reversed(rows))


def maybe_refresh_summary(
    db: Session,
    thread: AiChatThread,
    *,
    recent: list[AiChatMessage],
) -> None:
    """Compress messages older than the recent window into summary_text (local extractive)."""
    if not recent:
        return
    oldest_kept = recent[0]
    public_count = (
        db.query(AiChatMessage)
        .filter(AiChatMessage.thread_id == thread.id, *_public_role_filter())
        .count()
    )
    if public_count < SUMMARY_TRIGGER_PUBLIC:
        return

    until_id = thread.summary_until_message_id or 0
    older = (
        db.query(AiChatMessage)
        .filter(
            AiChatMessage.thread_id == thread.id,
            *_public_role_filter(),
            AiChatMessage.id > until_id,
            # strictly older than the live window (by created_at/id)
            (
                (AiChatMessage.created_at < oldest_kept.created_at)
                | (
                    (AiChatMessage.created_at == oldest_kept.created_at)
                    & (AiChatMessage.id < oldest_kept.id)
                )
            ),
        )
        .order_by(AiChatMessage.created_at.asc(), AiChatMessage.id.asc())
        .limit(80)
        .all()
    )
    if not older:
        return

    chunks: list[str] = []
    total = 0
    last_id = until_id
    for m in older:
        role = "Пользователь" if m.role == "user" else "Ассистент"
        body = (m.content or "").strip().replace("\n", " ")
        if not body:
            continue
        if len(body) > 240:
            body = body[:237] + "…"
        line = f"- {role}: {body}"
        if total + len(line) + 1 > SUMMARY_SOURCE_CHARS:
            break
        chunks.append(line)
        total += len(line) + 1
        last_id = m.id

    if not chunks:
        return

    addition = "\n".join(chunks)
    prev = (thread.summary_text or "").strip()
    if prev:
        combined = f"{prev}\n{addition}"
    else:
        combined = addition
    if len(combined) > SUMMARY_MAX_CHARS:
        combined = combined[-SUMMARY_MAX_CHARS:]
        # Prefer cutting at line boundary
        nl = combined.find("\n")
        if 0 < nl < 200:
            combined = combined[nl + 1 :]

    thread.summary_text = combined
    thread.summary_until_message_id = last_id
    db.add(thread)
    try:
        db.commit()
        db.refresh(thread)
    except Exception:
        logger.exception("ai_chat summary refresh failed thread=%s", thread.id)
        db.rollback()


def maybe_learn_category_patterns(
    db: Session,
    user: User,
    *,
    tool_name: str,
    args: dict[str, Any],
    result: dict[str, Any],
) -> None:
    """Extract simple category assignment hints from create/update transaction tools."""
    if tool_name not in (
        "create_transactions",
        "update_transaction",
        "update_transactions",
        "confirm_transactions",
    ):
        return
    if isinstance(result, dict) and result.get("ok") is False:
        return

    hints: dict[str, Any] = {}
    # create_transactions: list of drafts with category + comment/counterparty
    items = args.get("transactions") or args.get("items") or []
    if isinstance(items, list):
        for item in items:
            if not isinstance(item, dict):
                continue
            cat = item.get("category_id") or item.get("category_name")
            label = (
                item.get("comment")
                or item.get("counterparty_name")
                or item.get("merchant")
            )
            if cat and label:
                key = str(label).strip().lower()[:80]
                if key:
                    hints[key] = cat
    # single update
    if args.get("category_id") and (args.get("comment") or args.get("id")):
        label = str(args.get("comment") or f"tx:{args.get('id')}").strip().lower()[:80]
        if label:
            hints[label] = args.get("category_id")

    if not hints:
        return
    try:
        update_user_memory(db, user, "category_patterns", hints, merge=True)
    except Exception:
        logger.exception("ai_chat category memory failed user=%s", user.id)
        db.rollback()


def _fmt(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.isoformat()
