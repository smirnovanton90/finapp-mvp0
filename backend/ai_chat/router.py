"""FastAPI routes for in-app AI chat (DeepSeek / Yandex AI Studio BYOK)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import and_, or_, text
from sqlalchemy.orm import Session

from fastapi.responses import HTMLResponse

from ai_chat import memory as ai_memory
from ai_chat.credits import credits_micro_for_usage
from ai_chat.credentials import platform_available, resolve_credentials
from ai_chat.chat_onboarding import start_chat_onboarding
from ai_chat.orchestrator import infer_provider, run_chat_turn
from ai_chat.personas import list_personas_public
from ai_chat.providers import deepseek as deepseek_provider
from ai_chat.providers import yandex as yandex_provider
from ai_chat.schemas import (
    AiAttachmentOut,
    AiConnectionOut,
    AiConnectionPut,
    AiConversationOut,
    AiDashboardBriefIn,
    AiDashboardBriefOut,
    AiMessageCreate,
    AiMessageOut,
    AiMessageSendResponse,
    AiMessageUsageOut,
    AiMessagesPageOut,
    AiPersonaOut,
    AiThreadCreate,
    AiThreadOut,
    AiThreadPatch,
    AiTokenUsageOut,
)
from ai_chat.usage import (
    SOURCE_DASHBOARD_BRIEF,
    assert_platform_quota,
    record_usage,
    usage_summary,
)
from ai_chat.widgets import read_widget_html, widget_kinds
from auth import get_current_user
from db import get_db
from integration_token_crypto import encrypt_token
from models import AiChatMessage, AiChatThread, AiProviderConnection, User

router = APIRouter(prefix="/users/me/ai", tags=["ai-chat"])

PROVIDER_DEEPSEEK = "deepseek"
PROVIDER_YANDEX = "yandex"


def _thread_out(t: AiChatThread) -> AiThreadOut:
    return AiThreadOut(
        id=t.id,
        title=t.title,
        provider=t.provider,
        model=t.model,
        is_primary=bool(t.is_primary),
        has_summary=bool((t.summary_text or "").strip()),
        created_at=t.created_at,
        updated_at=t.updated_at,
    )


def _unread_count(db: Session, thread: AiChatThread) -> int:
    q = db.query(AiChatMessage).filter(
        AiChatMessage.thread_id == thread.id,
        AiChatMessage.role == "assistant",
    )
    if thread.last_read_message_id is not None:
        q = q.filter(AiChatMessage.id > thread.last_read_message_id)
    return int(q.count())


def _conversation_out(t: AiChatThread, db: Session | None = None) -> AiConversationOut:
    unread = _unread_count(db, t) if db is not None else 0
    return AiConversationOut(
        id=t.id,
        title=t.title,
        provider=t.provider,
        model=t.model,
        has_summary=bool((t.summary_text or "").strip()),
        created_at=t.created_at,
        updated_at=t.updated_at,
        unread_count=unread,
    )


def _folder_id_from_settings(settings_json: Any) -> str | None:
    if not isinstance(settings_json, dict):
        return None
    folder = str(settings_json.get("folder_id") or "").strip()
    return folder or None


def _connection_out(row: AiProviderConnection | None, provider: str) -> AiConnectionOut:
    platform = platform_available(provider)
    if not row:
        return AiConnectionOut(
            provider=provider,
            has_key=False,
            platform_available=platform,
            chat_available=platform,
        )
    has_key = bool(row.api_key_ciphertext)
    return AiConnectionOut(
        provider=row.provider,
        has_key=has_key,
        platform_available=platform,
        chat_available=has_key or platform,
        default_model=row.default_model,
        base_url=row.base_url,
        folder_id=_folder_id_from_settings(row.settings_json),
        updated_at=row.updated_at,
    )


def _get_connection(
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


def _attachments_out(raw) -> list[AiAttachmentOut]:
    if not isinstance(raw, list):
        return []
    out: list[AiAttachmentOut] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        filename = str(item.get("filename") or "file").strip() or "file"
        mime = item.get("mime")
        mime_s = str(mime).strip() if mime else None
        kind_raw = str(item.get("kind") or "").strip().lower()
        text = item.get("text")
        data_raw = item.get("data_base64")
        data_b64 = str(data_raw).strip() if data_raw else ""
        if data_b64.startswith("data:"):
            comma = data_b64.find(",")
            data_b64 = data_b64[comma + 1 :].strip() if comma >= 0 else ""
        data_b64 = "".join(data_b64.split()) if data_b64 else ""
        has_image = bool(data_b64) or kind_raw == "image"
        kind = "image" if has_image else "text"
        char_count = item.get("char_count")
        try:
            count = int(char_count) if char_count is not None else (
                0 if kind == "image" else (len(str(text)) if text is not None else 0)
            )
        except (TypeError, ValueError):
            count = 0 if kind == "image" else (len(str(text)) if text is not None else 0)
        mime_out = mime_s
        if kind == "image" and (not mime_out or not mime_out.startswith("image/")):
            mime_out = "image/jpeg"
        out.append(
            AiAttachmentOut(
                filename=filename[:260],
                mime=mime_out,
                kind=kind,  # type: ignore[arg-type]
                char_count=count,
                data_base64=(data_b64 if kind == "image" and data_b64 else None),
            )
        )
    return out


def _quick_replies_out(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for item in raw:
        text = str(item or "").strip()
        if text:
            out.append(text[:80])
    return out[:6]


def _usage_out(raw: Any) -> AiMessageUsageOut | None:
    if not isinstance(raw, dict):
        return None
    try:
        cache_hit = max(0, int(raw.get("input_cache_tokens") or 0))
        cache_miss = max(0, int(raw.get("input_cache_miss_tokens") or 0))
        output = max(0, int(raw.get("output_tokens") or 0))
        credits_micro = max(0, int(raw.get("credits_micro") or 0))
        if credits_micro == 0 and (cache_hit or cache_miss or output):
            # Legacy messages saved before credits_micro existed: estimate with
            # the current Flash tariff so the chat still shows a credit cost.
            credits_micro = credits_micro_for_usage(
                "deepseek",
                "deepseek-flash",
                cache_hit_tokens=cache_hit,
                cache_miss_tokens=cache_miss,
                output_tokens=output,
            )
        return AiMessageUsageOut(
            input_cache_tokens=cache_hit,
            input_cache_miss_tokens=cache_miss,
            output_tokens=output,
            total_tokens=max(0, int(raw.get("total_tokens") or 0)),
            credits_micro=credits_micro,
            calls=max(0, int(raw.get("calls") or 0)),
        )
    except (TypeError, ValueError):
        return None


def _message_out(m: AiChatMessage) -> AiMessageOut:
    cards = m.ui_cards_json if isinstance(m.ui_cards_json, list) else []
    return AiMessageOut(
        id=m.id,
        role=m.role,
        content=m.content,
        tool_call_id=m.tool_call_id,
        name=m.name,
        tool_calls_json=m.tool_calls_json,
        ui_cards=cards,
        quick_replies=_quick_replies_out(m.quick_replies_json),
        attachments=_attachments_out(m.attachments_json),
        persona_id=m.persona_id,
        usage=_usage_out(getattr(m, "usage_json", None)),
        created_at=m.created_at,
    )


def _public_messages_query(db: Session, thread_id: int):
    """User + final assistant messages (hide tool / tool-call rows).

    Postgres may store JSON null in JSONB (`'null'::jsonb`) which is NOT SQL NULL,
    so `IS NULL` alone hides the whole history. Treat non-array tool_calls as absent.
    """
    return (
        db.query(AiChatMessage)
        .filter(
            AiChatMessage.thread_id == thread_id,
            AiChatMessage.role.in_(("user", "assistant")),
            or_(
                AiChatMessage.tool_calls_json.is_(None),
                text(
                    "jsonb_typeof(ai_chat_messages.tool_calls_json) IS DISTINCT FROM 'array'"
                ),
            ),
        )
    )


@router.get("/widgets/{kind}", response_class=HTMLResponse)
def get_ai_widget_html(
    kind: str,
    user: User = Depends(get_current_user),
):
    _ = user
    html = read_widget_html(kind)
    if not html:
        raise HTTPException(
            status_code=404,
            detail=f"Виджет не найден. Доступны: {', '.join(widget_kinds())}",
        )
    return HTMLResponse(content=html, media_type="text/html; charset=utf-8")


def _get_thread(db: Session, user: User, thread_id: int) -> AiChatThread:
    row = (
        db.query(AiChatThread)
        .filter(AiChatThread.id == thread_id, AiChatThread.user_id == user.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Чат не найден")
    return row


@router.get("/connections/deepseek", response_model=AiConnectionOut)
def get_deepseek_connection(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return _connection_out(_get_connection(db, user, PROVIDER_DEEPSEEK), PROVIDER_DEEPSEEK)


@router.put("/connections/deepseek", response_model=AiConnectionOut)
def put_deepseek_connection(
    payload: AiConnectionPut,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    key = payload.api_key.strip()
    try:
        deepseek_provider.probe_key(key, base_url=payload.base_url)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=400,
            detail=f"Не удалось проверить ключ DeepSeek: {exc}",
        ) from exc

    row = _get_connection(db, user, PROVIDER_DEEPSEEK)
    if not row:
        row = AiProviderConnection(user_id=user.id, provider=PROVIDER_DEEPSEEK)
        db.add(row)
    row.api_key_ciphertext = encrypt_token(key)
    row.default_model = payload.default_model or "deepseek-chat"
    row.base_url = (payload.base_url or "").strip() or None
    db.commit()
    db.refresh(row)
    return _connection_out(row, PROVIDER_DEEPSEEK)


@router.delete("/connections/deepseek", response_model=AiConnectionOut)
def delete_deepseek_connection(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = _get_connection(db, user, PROVIDER_DEEPSEEK)
    if row:
        row.api_key_ciphertext = None
        db.add(row)
        db.commit()
        db.refresh(row)
        return _connection_out(row, PROVIDER_DEEPSEEK)
    return _connection_out(None, PROVIDER_DEEPSEEK)


@router.get("/connections/yandex", response_model=AiConnectionOut)
def get_yandex_connection(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return _connection_out(_get_connection(db, user, PROVIDER_YANDEX), PROVIDER_YANDEX)


@router.put("/connections/yandex", response_model=AiConnectionOut)
def put_yandex_connection(
    payload: AiConnectionPut,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    key = payload.api_key.strip()
    folder_id = (payload.folder_id or "").strip()
    if not folder_id:
        raise HTTPException(
            status_code=400,
            detail="Укажите Folder ID каталога Yandex Cloud (из URL AI Studio)",
        )
    default_model = payload.default_model or yandex_provider.DEFAULT_MODELS[0]
    try:
        yandex_provider.probe_key(
            key,
            folder_id=folder_id,
            base_url=payload.base_url,
            model=default_model,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=400,
            detail=f"Не удалось проверить ключ Yandex AI Studio: {exc}",
        ) from exc

    row = _get_connection(db, user, PROVIDER_YANDEX)
    if not row:
        row = AiProviderConnection(user_id=user.id, provider=PROVIDER_YANDEX)
        db.add(row)
    row.api_key_ciphertext = encrypt_token(key)
    row.default_model = default_model
    row.base_url = (payload.base_url or "").strip() or None
    row.settings_json = {"folder_id": folder_id}
    db.commit()
    db.refresh(row)
    return _connection_out(row, PROVIDER_YANDEX)


@router.delete("/connections/yandex", response_model=AiConnectionOut)
def delete_yandex_connection(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = _get_connection(db, user, PROVIDER_YANDEX)
    if row:
        row.api_key_ciphertext = None
        # folder_id оставляем — удобно при повторном вводе ключа
        db.add(row)
        db.commit()
        return _connection_out(row, PROVIDER_YANDEX)
    return _connection_out(None, PROVIDER_YANDEX)


@router.get("/usage", response_model=AiTokenUsageOut)
def get_ai_token_usage(
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    response.headers["Cache-Control"] = "no-store, max-age=0"
    return AiTokenUsageOut(**usage_summary(db, user))


@router.get("/personas", response_model=list[AiPersonaOut])
def list_personas(
    user: User = Depends(get_current_user),
):
    _ = user
    return [AiPersonaOut(**p) for p in list_personas_public()]


@router.get("/conversation", response_model=AiConversationOut)
def get_conversation(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    thread = ai_memory.get_or_create_primary_thread(db, user)
    return _conversation_out(thread, db)


@router.post("/chat-onboarding/start")
def start_conversation_onboarding(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    step = start_chat_onboarding(db, user)
    return {"step": step}


@router.get("/chat-onboarding")
def get_conversation_onboarding(
    user: User = Depends(get_current_user),
):
    return {"step": user.chat_onboarding_step}


@router.post("/chat-onboarding/greet", response_model=AiMessageOut)
def greet_conversation_onboarding(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    from ai_chat.chat_onboarding import (
        GREETING_QUICK_REPLIES,
        GREETING_TEXT,
        is_active,
    )

    start_chat_onboarding(db, user)
    db.refresh(user)
    thread = ai_memory.get_or_create_primary_thread(db, user)
    existing = (
        _public_messages_query(db, thread.id)
        .order_by(AiChatMessage.created_at.asc(), AiChatMessage.id.asc())
        .first()
    )
    if existing is not None:
        last = (
            _public_messages_query(db, thread.id)
            .order_by(AiChatMessage.created_at.desc(), AiChatMessage.id.desc())
            .first()
        )
        if last is not None and last.role == "assistant":
            return _message_out(last)
        raise HTTPException(status_code=409, detail="Диалог уже начат")
    if not is_active(user.chat_onboarding_step):
        raise HTTPException(status_code=409, detail="Онбординг в чате уже завершён")
    row = AiChatMessage(
        thread_id=thread.id,
        role="assistant",
        content=GREETING_TEXT,
        quick_replies_json=GREETING_QUICK_REPLIES,
        persona_id="finatik",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _message_out(row)


@router.post("/conversation/read", response_model=AiConversationOut)
def mark_conversation_read(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    thread = ai_memory.get_or_create_primary_thread(db, user)
    last = (
        _public_messages_query(db, thread.id)
        .order_by(AiChatMessage.id.desc())
        .first()
    )
    if last is not None:
        thread.last_read_message_id = last.id
        db.add(thread)
        db.commit()
        db.refresh(thread)
    return _conversation_out(thread, db)


@router.get("/conversation/messages", response_model=AiMessagesPageOut)
def list_conversation_messages(
    before_id: int | None = Query(default=None),
    after_id: int | None = Query(default=None),
    limit: int = Query(default=40, ge=1, le=80),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    thread = ai_memory.get_or_create_primary_thread(db, user)
    q = _public_messages_query(db, thread.id)
    if after_id is not None:
        q = q.filter(AiChatMessage.id > after_id)
        rows = (
            q.order_by(AiChatMessage.created_at.asc(), AiChatMessage.id.asc())
            .limit(limit)
            .all()
        )
        items = [_message_out(m) for m in rows]
        return AiMessagesPageOut(items=items, has_more=False)
    if before_id is not None:
        anchor = (
            db.query(AiChatMessage)
            .filter(
                AiChatMessage.id == before_id,
                AiChatMessage.thread_id == thread.id,
            )
            .first()
        )
        if anchor:
            q = q.filter(
                or_(
                    AiChatMessage.created_at < anchor.created_at,
                    and_(
                        AiChatMessage.created_at == anchor.created_at,
                        AiChatMessage.id < anchor.id,
                    ),
                )
            )
    rows = (
        q.order_by(AiChatMessage.created_at.desc(), AiChatMessage.id.desc())
        .limit(limit + 1)
        .all()
    )
    has_more = len(rows) > limit
    page = list(reversed(rows[:limit]))
    items: list[AiMessageOut] = []
    for m in page:
        item = _message_out(m)
        if m.role == "tool" and m.content and len(m.content) > 500:
            item.content = m.content[:500] + "…"
        items.append(item)
    return AiMessagesPageOut(items=items, has_more=has_more)


@router.post("/conversation/messages", response_model=AiMessageSendResponse)
def send_conversation_message(
    payload: AiMessageCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    thread = ai_memory.get_or_create_primary_thread(db, user)
    if "соберем, что у меня есть сейчас" in (payload.content or "").lower().replace("ё", "е"):
        start_chat_onboarding(db, user)
    attachments_payload = [
        {
            "filename": a.filename,
            "mime": a.mime,
            "kind": a.kind,
            "text": a.text or "",
            "data_base64": a.data_base64,
            "char_count": (
                a.char_count
                if a.char_count is not None
                else (0 if a.kind == "image" else len(a.text or ""))
            ),
        }
        for a in payload.attachments
    ]
    try:
        user_msg, assistant_msg, tool_trace, entity_cards = run_chat_turn(
            db,
            user,
            thread,
            payload.content.strip(),
            model=payload.model,
            provider=payload.provider,
            attachments=attachments_payload or None,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Ошибка модели: {exc}") from exc

    db.refresh(thread)
    return AiMessageSendResponse(
        user_message=_message_out(user_msg),
        assistant_message=_message_out(assistant_msg),
        tool_trace=tool_trace,
        entity_cards=entity_cards,
        thread=_thread_out(thread),
        conversation=_conversation_out(thread, db),
    )


@router.get("/threads", response_model=list[AiThreadOut])
def list_threads(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Legacy: returns primary conversation only (unified chat)."""
    thread = ai_memory.get_or_create_primary_thread(db, user)
    return [_thread_out(thread)]


@router.post("/threads", response_model=AiThreadOut)
def create_thread(
    payload: AiThreadCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Legacy: returns existing primary conversation (no new threads)."""
    model = (payload.model or "deepseek-chat").strip() or "deepseek-chat"
    provider = infer_provider(model, payload.provider)
    row = ai_memory.get_or_create_primary_thread(
        db, user, provider=provider, model=model
    )
    dirty = False
    if payload.model and payload.model.strip() and payload.model.strip() != row.model:
        row.model = payload.model.strip()
        dirty = True
    if provider != row.provider:
        row.provider = provider
        dirty = True
    if dirty:
        db.add(row)
        db.commit()
        db.refresh(row)
    return _thread_out(row)


@router.get("/threads/{thread_id}", response_model=AiThreadOut)
def get_thread(
    thread_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return _thread_out(_get_thread(db, user, thread_id))


@router.patch("/threads/{thread_id}", response_model=AiThreadOut)
def patch_thread(
    thread_id: int,
    payload: AiThreadPatch,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = _get_thread(db, user, thread_id)
    if payload.title is not None:
        row.title = payload.title.strip()[:200] or row.title
    if payload.model is not None:
        row.model = payload.model.strip() or row.model
    if payload.provider is not None or payload.model is not None:
        row.provider = infer_provider(
            payload.model if payload.model is not None else row.model,
            payload.provider,
        )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _thread_out(row)


@router.delete("/threads/{thread_id}")
def delete_thread(
    thread_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Unified chat cannot be deleted; no-op success for legacy clients."""
    row = _get_thread(db, user, thread_id)
    if row.is_primary:
        return {"ok": True, "kept": True}
    db.delete(row)
    db.commit()
    return {"ok": True}


@router.get("/threads/{thread_id}/messages", response_model=list[AiMessageOut])
def list_messages(
    thread_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _get_thread(db, user, thread_id)
    rows = (
        db.query(AiChatMessage)
        .filter(AiChatMessage.thread_id == thread_id)
        .order_by(AiChatMessage.created_at.asc(), AiChatMessage.id.asc())
        .all()
    )
    out: list[AiMessageOut] = []
    for m in rows:
        item = _message_out(m)
        if m.role == "tool" and m.content and len(m.content) > 500:
            item.content = m.content[:500] + "…"
        out.append(item)
    return out


@router.post("/threads/{thread_id}/messages", response_model=AiMessageSendResponse)
def send_message(
    thread_id: int,
    payload: AiMessageCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    thread = _get_thread(db, user, thread_id)
    attachments_payload = [
        {
            "filename": a.filename,
            "mime": a.mime,
            "kind": a.kind,
            "text": a.text or "",
            "data_base64": a.data_base64,
            "char_count": (
                a.char_count
                if a.char_count is not None
                else (0 if a.kind == "image" else len(a.text or ""))
            ),
        }
        for a in payload.attachments
    ]
    try:
        user_msg, assistant_msg, tool_trace, entity_cards = run_chat_turn(
            db,
            user,
            thread,
            payload.content.strip(),
            model=payload.model,
            provider=payload.provider,
            attachments=attachments_payload or None,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Ошибка модели: {exc}") from exc

    db.refresh(thread)
    return AiMessageSendResponse(
        user_message=_message_out(user_msg),
        assistant_message=_message_out(assistant_msg),
        tool_trace=tool_trace,
        entity_cards=entity_cards,
        thread=_thread_out(thread),
        conversation=_conversation_out(thread, db) if thread.is_primary else None,
    )


def _format_rub(value: float | None) -> str:
    if value is None:
        return "н/д"
    sign = "−" if value < 0 else ""
    return f"{sign}{abs(value):,.0f}".replace(",", " ") + " ₽"


def _minor_to_rub(value: Any) -> float:
    try:
        return float(int(value or 0)) / 100.0
    except (TypeError, ValueError):
        return 0.0


def _item_rub(item: dict[str, Any]) -> float:
    if item.get("current_value_rub") is not None:
        return abs(_minor_to_rub(item.get("current_value_rub")))
    return abs(_minor_to_rub(item.get("current_balance_minor")))


def _build_advisor_user_digest(db: Session, user: User) -> tuple[str, list[str]]:
    """Компактный срез всех данных пользователя для совета + доп. фолбэк-фразы."""
    from datetime import date, timedelta

    from mcp_server import services

    lines: list[str] = []
    extra_tips: list[str] = []

    try:
        items = services.get_items(db, user)
    except Exception:
        items = []

    assets = [
        i
        for i in items
        if str(i.get("kind") or "").upper() == "ASSET" and not i.get("closed_at")
    ]
    liabilities = [
        i
        for i in items
        if str(i.get("kind") or "").upper() == "LIABILITY" and not i.get("closed_at")
    ]
    assets.sort(key=_item_rub, reverse=True)
    liabilities.sort(key=_item_rub, reverse=True)

    cash = [i for i in assets if i.get("role") == "cash_account"]
    instruments = [i for i in assets if i.get("role") == "instrument" or i.get("is_instrument")]
    other_assets = [
        i for i in assets if i.get("role") not in ("cash_account",) and not i.get("is_instrument")
    ]

    total_assets = sum(_item_rub(i) for i in assets)
    total_liabilities = sum(_item_rub(i) for i in liabilities)
    lines.append(
        f"Баланс из учёта: активы {_format_rub(total_assets)}, "
        f"обязательства {_format_rub(total_liabilities)}, "
        f"чистые {_format_rub(total_assets - total_liabilities)}."
    )
    lines.append(
        f"Состав: счетов {len(cash)}, инвестиций {len(instruments)}, "
        f"прочих активов {len(other_assets)}, обязательств {len(liabilities)}."
    )

    if assets:
        lines.append("Крупные активы:")
        for item in assets[:8]:
            role = item.get("role") or item.get("type_code") or "asset"
            inst = item.get("institution_name")
            label = f"{item.get('name') or '—'} ({role}"
            if inst:
                label += f", {inst}"
            label += ")"
            lines.append(f"- {label}: {_format_rub(_item_rub(item))}")
    if liabilities:
        lines.append("Обязательства:")
        for item in liabilities[:8]:
            role = item.get("role") or item.get("type_code") or "liability"
            lines.append(
                f"- {item.get('name') or '—'} ({role}): {_format_rub(_item_rub(item))}"
            )
        top_liability = liabilities[0]
        if _item_rub(top_liability) > 0:
            extra_tips.append(
                f"Крупнейшее обязательство — «{top_liability.get('name') or 'долг'}»; "
                "проверьте ближайший платёж и ставку."
            )

    if cash:
        top_cash = cash[0]
        if _item_rub(top_cash) > 0:
            extra_tips.append(
                f"На «{top_cash.get('name') or 'счёте'}» заметный остаток — "
                "часть можно направить в цель или подушку."
            )
    if instruments:
        extra_tips.append(
            "Есть инвестиционные позиции — сверьте доли и не забывайте про ребалансировку."
        )
    if len(assets) == 0 and len(liabilities) == 0:
        extra_tips.append(
            "Пока мало данных в учёте — добавьте счета и пару операций, советы станут точнее."
        )

    try:
        goals = services.get_goals(db, user)
    except Exception:
        goals = []
    if goals:
        lines.append("Цели / лимиты:")
        for goal in goals[:6]:
            period = goal.get("period") or "—"
            lines.append(
                f"- {goal.get('name') or 'Цель'}: "
                f"{_format_rub(_minor_to_rub(goal.get('amount_rub')))}, период {period}"
            )
        extra_tips.append(
            f"У вас есть цель «{goals[0].get('name') or 'без названия'}» — "
            "сверьте прогресс с текущими тратами."
        )
    else:
        extra_tips.append(
            "Целей пока нет — задайте лимит по категории, чтобы ИИ опирался на план."
        )

    today = date.today()
    try:
        recent = services.search_transactions(
            db,
            user,
            limit=12,
            date_from=today - timedelta(days=45),
            date_to=today,
            transaction_type=["ACTUAL"],
            status=["CONFIRMED"],
            exclude_sources=[
                "AUTO_ITEM_OPENING",
                "AUTO_ITEM_CLOSING",
                "AUTO_ITEM_COMMISSION",
            ],
        )
        recent_items = list(recent.get("items") or [])
    except Exception:
        recent_items = []

    if recent_items:
        lines.append("Недавние операции:")
        expense_by_cat: dict[str, float] = {}
        for tx in recent_items[:10]:
            direction = str(tx.get("direction") or "").upper()
            amount = _minor_to_rub(tx.get("amount_minor") if tx.get("amount_minor") is not None else tx.get("amount"))
            cat = tx.get("category_name") or tx.get("category_path") or "без категории"
            account = tx.get("primary_item_name") or "счёт"
            when = tx.get("transaction_date") or ""
            lines.append(
                f"- {when} {direction} {_format_rub(amount)} · {cat} · {account}"
            )
            if direction == "EXPENSE" and amount > 0:
                expense_by_cat[str(cat)] = expense_by_cat.get(str(cat), 0.0) + amount
        if expense_by_cat:
            top_cat, top_sum = max(expense_by_cat.items(), key=lambda kv: kv[1])
            lines.append(
                f"Топ расходов за последние операции: «{top_cat}» — {_format_rub(top_sum)}."
            )
            extra_tips.append(
                f"Чаще всего траты идут в «{top_cat}» — посмотрите, что можно урезать без боли."
            )
    else:
        extra_tips.append(
            "Недавних операций мало — подтвердите транзакции, чтобы советы были по факту."
        )

    digest = "\n".join(lines)
    # Держим промпт компактным.
    if len(digest) > 3500:
        digest = digest[:3497].rstrip() + "…"
    return digest, extra_tips


_FALLBACK_TIPS = (
    "Загляните в доходы и расходы — там самое важное на сегодня.",
    "Кратко: сверьте крупные траты с планом и отложите лишнее.",
    "Проверьте обязательства: платежи по кредитам не должны съедать весь запас.",
    "Если есть свободный остаток — направьте часть на цель или подушку.",
    "Сравните этот период с прошлым: где расходы выросли без причины?",
    "Отметьте 1–2 категории, которые можно сократить на этой неделе.",
)


def _fallback_dashboard_brief(
    payload: AiDashboardBriefIn,
    *,
    extra_tips: list[str] | None = None,
) -> str:
    income = payload.income_rub
    expense = payload.expense_rub
    net = payload.net_worth_rub
    previous = {t.strip() for t in payload.previous_tips if t and t.strip()}
    candidates: list[str] = []
    if income is not None and expense is not None and expense > income * 1.05:
        candidates.append(
            f"За {payload.period_label or 'период'} расходы выше доходов — "
            "стоит посмотреть крупные категории трат."
        )
    if income is not None and expense is not None and income > 0 and expense < income * 0.7:
        candidates.append(
            "Доходы заметно выше расходов — хорошая подушка для целей и накоплений."
        )
    if net is not None and net < 0:
        candidates.append(
            "Чистые активы отрицательные — обратите внимание на обязательства."
        )
    if expense is not None and expense > 0:
        candidates.append("Кратко: следите за расходами в периоде и сверяйте их с планом.")
    if extra_tips:
        candidates.extend(extra_tips)
    candidates.extend(_FALLBACK_TIPS)
    fresh = [t for t in candidates if t not in previous]
    pool = fresh or list(_FALLBACK_TIPS)
    # Меняем совет от ракурса / числа уже показанных.
    idx = (len(previous) + hash(payload.focus_hint or "")) % len(pool)
    return pool[idx]


@router.post("/dashboard-brief", response_model=AiDashboardBriefOut)
def dashboard_brief(
    payload: AiDashboardBriefIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Короткий совет на дашборде с опорой на все данные пользователя."""
    try:
        user_digest, digest_tips = _build_advisor_user_digest(db, user)
    except Exception:
        user_digest, digest_tips = "", []

    deepseek_creds = resolve_credentials(db, user, PROVIDER_DEEPSEEK)
    yandex_creds = resolve_credentials(db, user, PROVIDER_YANDEX)
    creds = deepseek_creds or yandex_creds
    if not creds:
        return AiDashboardBriefOut(
            text=_fallback_dashboard_brief(payload, extra_tips=digest_tips),
            source="fallback",
        )

    use_provider = creds.provider
    api_key = creds.api_key
    try:
        assert_platform_quota(db, user, billed_to=creds.source)
    except RuntimeError:
        return AiDashboardBriefOut(
            text=_fallback_dashboard_brief(payload, extra_tips=digest_tips),
            source="fallback",
        )

    period = (payload.period_label or "текущий период").strip()
    focus = (payload.focus_hint or "cashflow").strip() or "cashflow"
    previous = [t.strip() for t in payload.previous_tips if t and t.strip()][:8]
    avoid_block = ""
    if previous:
        avoid_block = (
            "\nНе повторяй эти уже показанные советы (дай другой ракурс):\n"
            + "\n".join(f"- {t}" for t in previous)
            + "\n"
        )
    digest_block = (
        f"Полный срез учёта пользователя:\n{user_digest}\n"
        if user_digest
        else "Полный срез учёта сейчас недоступен — опирайся на сводку дашборда.\n"
    )
    user_prompt = (
        "Сводка с дашборда (текущий экран):\n"
        f"- Чистые активы: {_format_rub(payload.net_worth_rub)}\n"
        f"- Активы: {_format_rub(payload.assets_rub)}\n"
        f"- Обязательства: {_format_rub(payload.liabilities_rub)}\n"
        f"- Доходы ({period}): {_format_rub(payload.income_rub)}\n"
        f"- Расходы ({period}): {_format_rub(payload.expense_rub)}\n"
        f"- Ракурс совета: {focus}\n"
        f"\n{digest_block}"
        f"{avoid_block}\n"
        "Напиши одно короткое предложение (макс. 140 символов) на русском: "
        "практичный совет на основе любых данных пользователя "
        "(счета, активы, долги, цели, категории, недавние операции), "
        "не ограничивайся только цифрами дашборда. "
        "Без списков, без кавычек, без эмодзи, без повторов."
    )
    messages = [
        {
            "role": "system",
            "content": (
                "Ты финансовый ассистент Finatik. Отвечай только одной короткой фразой "
                "для виджета ИИ-помощника. Опирайся на весь учёт пользователя, "
                "а не только на агрегаты дашборда. Без приветствий и без воды."
            ),
        },
        {"role": "user", "content": user_prompt},
    ]

    try:
        if use_provider == PROVIDER_YANDEX:
            folder_id = creds.folder_id
            if not folder_id:
                return AiDashboardBriefOut(
                    text=_fallback_dashboard_brief(payload, extra_tips=digest_tips),
                    source="fallback",
                )
            model = (creds.default_model or "yandexgpt-lite/latest").strip()
            raw = yandex_provider.chat_completions(
                api_key=api_key,
                folder_id=folder_id,
                model=model,
                messages=messages,
                tools=None,
                base_url=creds.base_url,
                timeout_s=25.0,
            )
        else:
            model = (creds.default_model or "deepseek-chat").strip() or "deepseek-chat"
            raw = deepseek_provider.chat_completions(
                api_key=api_key,
                model=model,
                messages=messages,
                tools=None,
                base_url=creds.base_url,
                timeout_s=25.0,
            )
        try:
            record_usage(
                db,
                user,
                raw=raw,
                provider=use_provider,
                model=model,
                billed_to=creds.source,
                source=SOURCE_DASHBOARD_BRIEF,
                messages=messages,
            )
        except Exception:
            pass
        choice = (raw.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        text = str(msg.get("content") or "").strip().strip('"').strip("'")
        # Одна строка, без переносов.
        text = " ".join(text.split())
        if len(text) > 180:
            text = text[:177].rstrip() + "…"
        if not text:
            return AiDashboardBriefOut(
                text=_fallback_dashboard_brief(payload, extra_tips=digest_tips),
                source="fallback",
            )
        return AiDashboardBriefOut(text=text, source="ai")
    except Exception:
        return AiDashboardBriefOut(
            text=_fallback_dashboard_brief(payload, extra_tips=digest_tips),
            source="fallback",
        )
