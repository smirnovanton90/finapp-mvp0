"""FastAPI routes for in-app AI chat (DeepSeek / Yandex AI Studio BYOK)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from fastapi.responses import HTMLResponse

from ai_chat.orchestrator import infer_provider, run_chat_turn
from ai_chat.providers import deepseek as deepseek_provider
from ai_chat.providers import yandex as yandex_provider
from ai_chat.schemas import (
    AiAttachmentOut,
    AiConnectionOut,
    AiConnectionPut,
    AiMessageCreate,
    AiMessageOut,
    AiMessageSendResponse,
    AiThreadCreate,
    AiThreadOut,
    AiThreadPatch,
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
        created_at=t.created_at,
        updated_at=t.updated_at,
    )


def _folder_id_from_settings(settings_json: Any) -> str | None:
    if not isinstance(settings_json, dict):
        return None
    folder = str(settings_json.get("folder_id") or "").strip()
    return folder or None


def _connection_out(row: AiProviderConnection | None, provider: str) -> AiConnectionOut:
    if not row:
        return AiConnectionOut(provider=provider, has_key=False)
    return AiConnectionOut(
        provider=row.provider,
        has_key=bool(row.api_key_ciphertext),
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
        attachments=_attachments_out(m.attachments_json),
        created_at=m.created_at,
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
    return AiConnectionOut(provider=PROVIDER_DEEPSEEK, has_key=False)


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
    return AiConnectionOut(provider=PROVIDER_YANDEX, has_key=False)


@router.get("/threads", response_model=list[AiThreadOut])
def list_threads(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    rows = (
        db.query(AiChatThread)
        .filter(AiChatThread.user_id == user.id)
        .order_by(AiChatThread.updated_at.desc(), AiChatThread.id.desc())
        .limit(100)
        .all()
    )
    return [_thread_out(r) for r in rows]


@router.post("/threads", response_model=AiThreadOut)
def create_thread(
    payload: AiThreadCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    model = (payload.model or "deepseek-chat").strip() or "deepseek-chat"
    provider = infer_provider(model, payload.provider)
    row = AiChatThread(
        user_id=user.id,
        title=(payload.title or "Новый чат").strip()[:200] or "Новый чат",
        provider=provider,
        model=model,
    )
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
    row = _get_thread(db, user, thread_id)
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
        .order_by(AiChatMessage.id.asc())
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
    )
