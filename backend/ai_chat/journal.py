"""Журнал действий ИИ по всем чатам пользователя и откат этих действий.

В промпт каждого хода не вклеивается вся переписка: она доступна инструментами,
а сами изменения данных лежат здесь отдельными записями с undo.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from fastapi import HTTPException
from sqlalchemy import exists, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from mcp_server import services
from models import AiChatAction, AiChatMessage, AiChatThread, Transaction, User

logger = logging.getLogger(__name__)

BATCH = 300
BULK_CHUNK = 200
_PREVIEW_DELETED_RE = re.compile(
    r'"id"\s*:\s*(\d+)\s*,\s*"ok"\s*:\s*true\s*,\s*"deleted"\s*:\s*true',
    re.IGNORECASE,
)
_PREVIEW_RESTORED_RE = re.compile(
    r'"id"\s*:\s*(\d+)\s*,\s*"ok"\s*:\s*true\s*,\s*"restored"\s*:\s*true',
    re.IGNORECASE,
)
_PREVIEW_CREATED_RE = re.compile(
    r'"ok"\s*:\s*true\s*,\s*"id"\s*:\s*(\d+)',
    re.IGNORECASE,
)

# Инструменты, которые меняют данные. Чтение и веб-поиск сюда не входят.
WRITE_TOOLS = frozenset(
    {
        "create_plan_with_transactions",
        "create_plan",
        "update_plan",
        "delete_plan",
        "delete_plan_snapshot",
        "attach_transactions_to_plan",
        "create_transactions",
        "split_transaction",
        "create_debt_transaction",
        "create_they_paid_for_me",
        "create_loan_repayment",
        "confirm_transactions",
        "update_transaction",
        "link_actual_to_planned",
        "unlink_actual_from_planned",
        "skip_planned_transaction",
        "unskip_planned_transaction",
        "update_transactions",
        "delete_transaction",
        "delete_transactions",
        "restore_transaction",
        "restore_transactions",
        "create_counterparty",
        "update_counterparty",
        "delete_counterparty",
        "add_counterparty_synonyms",
        "create_category",
        "update_category",
        "delete_category",
        "create_goal",
        "update_goal",
        "delete_goal",
        "create_item",
        "update_item",
        "set_item_actualization_frequency",
        "archive_item",
        "close_item",
        "set_base_currency",
        "set_accounting_start_date",
        "add_item_synonyms",
        "create_item_market_value",
        "update_item_market_value",
        "delete_item_market_value",
        "create_balance_checkpoint",
        "update_balance_checkpoint",
        "delete_balance_checkpoint",
        "set_counterparty_logo",
        "set_counterparty_photo",
        "set_category_photo",
        "set_item_photo",
        "set_plan_photo",
        "rollback_chat_actions",
    }
)

TOOL_LABELS: dict[str, str] = {
    "create_plan_with_transactions": "Создание плана с операциями",
    "create_plan": "Создание плана",
    "update_plan": "Правка плана",
    "delete_plan": "Удаление плана",
    "delete_plan_snapshot": "Удаление среза плана",
    "attach_transactions_to_plan": "Привязка операций к плану",
    "create_transactions": "Создание операций",
    "split_transaction": "Разделение операции",
    "create_debt_transaction": "Создание долговой операции",
    "create_they_paid_for_me": "Создание операции «за меня заплатили»",
    "create_loan_repayment": "Создание погашения кредита",
    "confirm_transactions": "Смена статуса операций",
    "update_transaction": "Правка операции",
    "link_actual_to_planned": "Связь факта с планом",
    "unlink_actual_from_planned": "Снятие связи факта с планом",
    "skip_planned_transaction": "Закрытие плановой без платежа",
    "unskip_planned_transaction": "Возврат плановой в план",
    "update_transactions": "Правка операций",
    "delete_transaction": "Удаление операции",
    "delete_transactions": "Удаление операций",
    "restore_transaction": "Восстановление операции",
    "restore_transactions": "Восстановление операций",
    "create_counterparty": "Создание контрагента",
    "update_counterparty": "Правка контрагента",
    "delete_counterparty": "Удаление контрагента",
    "add_counterparty_synonyms": "Синонимы контрагента",
    "create_category": "Создание категории",
    "update_category": "Правка категории",
    "delete_category": "Удаление категории",
    "create_goal": "Создание бюджета",
    "update_goal": "Правка бюджета",
    "delete_goal": "Удаление бюджета",
    "create_item": "Создание счёта или актива",
    "update_item": "Правка счёта или актива",
    "set_item_actualization_frequency": "Частота актуализации",
    "archive_item": "Архивация счёта или актива",
    "set_base_currency": "Смена базовой валюты",
    "set_accounting_start_date": "Сдвиг даты начала учёта",
    "close_item": "Закрытие счёта или актива",
    "add_item_synonyms": "Синонимы счёта или актива",
    "create_item_market_value": "Новая рыночная оценка",
    "update_item_market_value": "Правка рыночной оценки",
    "delete_item_market_value": "Удаление рыночной оценки",
    "create_balance_checkpoint": "Новая контрольная точка",
    "update_balance_checkpoint": "Правка контрольной точки",
    "delete_balance_checkpoint": "Удаление контрольной точки",
    "set_counterparty_logo": "Логотип контрагента",
    "set_counterparty_photo": "Фото контрагента",
    "set_category_photo": "Фото категории",
    "set_item_photo": "Фото счёта или актива",
    "set_plan_photo": "Фото плана",
    "rollback_chat_actions": "Откат записей журнала",
}

_TX_CREATE_TOOLS = frozenset(
    {
        "create_transactions",
        "create_debt_transaction",
        "create_they_paid_for_me",
        "create_loan_repayment",
        "create_plan_with_transactions",
    }
)
_TX_DELETE_TOOLS = frozenset({"delete_transaction", "delete_transactions"})
_TX_RESTORE_TOOLS = frozenset({"restore_transaction", "restore_transactions"})
_EXECUTABLE_KINDS = frozenset(
    {
        "restore_transactions",
        "delete_transactions",
        "patch_transactions",
        "set_statuses",
        "link_actual",
        "unlink_actual",
        "skip_planned",
        "unskip_planned",
        "composite",
    }
)
_TX_PATCH_KEYS = frozenset(
    {
        "comment",
        "category_id",
        "counterparty_id",
        "primary_item_id",
        "counterparty_item_id",
        "amount",
        "amount_primary_minor",
        "amount_counterparty",
        "direction",
        "transaction_date",
        "transaction_type",
        "related_item_id",
        "asset_link_type",
        "status",
        "primary_quantity_lots",
        "counterparty_quantity_lots",
        "primary_quantity_units",
        "counterparty_quantity_units",
        "timezone",
        "plan_id",
        "realizes_planned_id",
    }
)


def prepare_undo(db: Session, user: User, name: str, args: dict[str, Any]) -> dict[str, Any] | None:
    """Снимок состояния до записи, чтобы правку можно было вернуть."""
    if name == "update_transaction":
        tx_id = _as_int(args.get("tx_id"))
        patch = args.get("patch") if isinstance(args.get("patch"), dict) else {}
        if tx_id is None or not patch:
            return None
        tx = _load_tx(db, user, tx_id)
        if tx is None:
            return None
        snap = _snapshot_patch(tx, patch)
        if not snap:
            return None
        return {"patches": [{"id": tx.id, "patch": snap}]}

    if name == "update_transactions" and _will_apply(args):
        patch = args.get("patch") if isinstance(args.get("patch"), dict) else {}
        keys = [k for k in ("comment", "category_id", "counterparty_id", "status") if k in patch]
        if patch.get("comment_find") is not None and "comment" not in keys:
            keys.append("comment")
        if not keys:
            return None
        rows = services._select_transactions_for_bulk(
            db, user, ids=args.get("ids"), filters=args.get("filters")
        )
        return {
            "patches": [
                {"id": tx.id, "patch": {key: _field_value(tx, key) for key in keys}} for tx in rows
            ]
        }

    if name == "confirm_transactions" and _will_apply(args):
        rows = services._select_transactions_for_bulk(
            db, user, ids=args.get("ids"), filters=args.get("filters")
        )
        return {"statuses": [{"id": tx.id, "status": tx.status} for tx in rows]}

    if name == "link_actual_to_planned":
        actual_id = _as_int(args.get("actual_id"))
        if actual_id is None:
            return None
        tx = _load_tx(db, user, actual_id)
        if tx is None:
            return None
        return {"previous_planned_id": tx.realizes_planned_id, "actual_id": tx.id}

    if name == "unlink_actual_from_planned":
        actual_id = _as_int(args.get("actual_id"))
        if actual_id is None and args.get("planned_id") is not None:
            from transactions import _find_realizing_actual_id

            actual_id = _find_realizing_actual_id(db, user, int(args["planned_id"]))
        if actual_id is None:
            return None
        tx = _load_tx(db, user, actual_id)
        if tx is None:
            return None
        return {"previous_planned_id": tx.realizes_planned_id, "actual_id": tx.id}

    if name in ("skip_planned_transaction", "unskip_planned_transaction"):
        planned_id = _as_int(args.get("planned_id"))
        if planned_id is None:
            return None
        tx = _load_tx(db, user, planned_id)
        if tx is None:
            return None
        return {"planned_id": tx.id, "previous_status": tx.status}

    if name == "attach_transactions_to_plan":
        raw_ids = args.get("transaction_ids") or []
        ids = [i for i in (_as_int(x) for x in raw_ids) if i is not None]
        if not ids:
            return None
        rows = (
            db.query(Transaction)
            .filter(Transaction.user_id == user.id, Transaction.id.in_(ids))
            .all()
        )
        return {
            "patches": [{"id": tx.id, "patch": {"plan_id": tx.plan_id}} for tx in rows],
            "new_plan_id": _as_int(args.get("plan_id")),
        }
    return None


def build_action_draft(
    name: str,
    args: dict[str, Any] | None,
    result: dict[str, Any] | None,
    undo_prep: dict[str, Any] | None,
) -> dict[str, Any] | None:
    """Описание записи журнала. None, если инструмент ничего не записал."""
    args = args or {}
    result = _coerce_result(result)
    if name not in WRITE_TOOLS or name == "rollback_chat_actions":
        return None
    if _is_noop(result):
        return None

    label = TOOL_LABELS.get(name, name)
    hint = _filter_hint(args)

    if name in _TX_DELETE_TOOLS:
        if result.get("truncated") and _arg_tx_ids(name, args):
            ids = _arg_tx_ids(name, args)
        else:
            ids = _flag_ids(result, "deleted") or _arg_tx_ids(name, args)
        return _tx_draft(
            label,
            ids,
            hint,
            effect_kind="delete_transactions",
            undo_kind="restore_transactions",
            verb="Удалено операций",
        ) or _note(name, label, [], hint)

    if name in _TX_RESTORE_TOOLS:
        ids = _flag_ids(result, "restored") or _arg_tx_ids(name, args)
        return _tx_draft(
            label,
            ids,
            hint,
            effect_kind="restore_transactions",
            undo_kind="delete_transactions",
            verb="Восстановлено операций",
        ) or _note(name, label, [], hint)

    if name in _TX_CREATE_TOOLS:
        ids = _created_ids(result)
        plan = result.get("plan") if isinstance(result.get("plan"), dict) else None
        plan_id = _as_int(plan.get("id")) if isinstance(plan, dict) else None
        if not ids:
            return _note(name, label, _entity_ids_generic(result, args), hint)
        extra = f", план id {plan_id}" if plan_id else ""
        return {
            "summary": _count_summary("Создано операций", ids, hint) + extra,
            "entity_type": "transaction",
            "entity_ids": _uniq([plan_id, *ids]) if plan_id is not None else ids,
            "effect": {"kind": "note", "tool": name, "ids": ids},
            "undo": {"kind": "delete_transactions", "ids": ids},
            "reversible": True,
        }

    if name in ("update_transaction", "update_transactions", "attach_transactions_to_plan"):
        patches = (undo_prep or {}).get("patches") or []
        entity_ids = [int(p["id"]) for p in patches if p.get("id") is not None]
        if not entity_ids:
            entity_ids = _arg_tx_ids(name, args) or _result_row_ids(result)
        summary = _count_summary("Изменено операций", entity_ids, hint) if entity_ids else label
        if name == "attach_transactions_to_plan":
            summary = _count_summary("Привязано операций к плану", entity_ids, hint)
        undo = {"kind": "patch_transactions", "patches": patches} if patches else None
        forward = _forward_patches(name, args, patches, undo_prep)
        return {
            "summary": summary,
            "entity_type": "transaction",
            "entity_ids": entity_ids,
            "effect": {"kind": "patch_transactions", "patches": forward} if forward else {"kind": "note", "tool": name},
            "undo": undo,
            "reversible": bool(patches),
        }

    if name == "confirm_transactions":
        items = (undo_prep or {}).get("statuses") or []
        ids = [int(item["id"]) for item in items if item.get("id") is not None]
        if not ids:
            ids = _arg_tx_ids(name, args) or _result_row_ids(result)
        target = str(args.get("status") or "CONFIRMED")
        return {
            "summary": _count_summary(f"Статус операций -> {target}", ids, hint) if ids else label,
            "entity_type": "transaction",
            "entity_ids": ids,
            "effect": {
                "kind": "set_statuses",
                "items": [{"id": i, "status": target} for i in ids],
            }
            if ids
            else {"kind": "note", "tool": name},
            "undo": {"kind": "set_statuses", "items": items} if items else None,
            "reversible": bool(items),
        }

    if name == "link_actual_to_planned":
        actual_id = _as_int(result.get("actual_id")) or _as_int(args.get("actual_id"))
        planned_id = _as_int(result.get("planned_id")) or _as_int(args.get("planned_id"))
        if actual_id is None:
            return _note(name, label, [], hint)
        prev = (undo_prep or {}).get("previous_planned_id") if undo_prep else None
        if undo_prep and undo_prep.get("previous_planned_id"):
            undo = {
                "kind": "link_actual",
                "actual_id": actual_id,
                "planned_id": int(prev),
            }
        else:
            undo = {"kind": "unlink_actual", "actual_id": actual_id}
        return {
            "summary": f"Связана фактическая операция {actual_id} с плановой {planned_id}",
            "entity_type": "transaction",
            "entity_ids": _uniq([actual_id, planned_id]),
            "effect": {
                "kind": "link_actual",
                "actual_id": actual_id,
                "planned_id": planned_id,
            },
            "undo": undo,
            "reversible": True,
        }

    if name == "unlink_actual_from_planned":
        if result.get("changed") is False:
            return None
        actual_id = _as_int(result.get("actual_id")) or _as_int((undo_prep or {}).get("actual_id"))
        planned_id = _as_int(result.get("planned_id")) or _as_int(
            (undo_prep or {}).get("previous_planned_id")
        )
        if actual_id is None or planned_id is None:
            return _note(name, label, _uniq([actual_id, planned_id]), hint)
        return {
            "summary": f"Снята связь фактической операции {actual_id} с плановой {planned_id}",
            "entity_type": "transaction",
            "entity_ids": _uniq([actual_id, planned_id]),
            "effect": {"kind": "unlink_actual", "actual_id": actual_id},
            "undo": {
                "kind": "link_actual",
                "actual_id": actual_id,
                "planned_id": planned_id,
            },
            "reversible": True,
        }

    if name == "skip_planned_transaction":
        if result.get("changed") is False:
            return None
        planned_id = _as_int(result.get("planned_id")) or _as_int(args.get("planned_id"))
        if planned_id is None:
            return _note(name, label, [], hint)
        return {
            "summary": f"Плановая операция {planned_id} закрыта без платежа",
            "entity_type": "transaction",
            "entity_ids": [planned_id],
            "effect": {"kind": "skip_planned", "planned_id": planned_id},
            "undo": {"kind": "unskip_planned", "planned_id": planned_id},
            "reversible": True,
        }

    if name == "unskip_planned_transaction":
        if result.get("changed") is False:
            return None
        planned_id = _as_int(result.get("planned_id")) or _as_int(args.get("planned_id"))
        if planned_id is None:
            return _note(name, label, [], hint)
        return {
            "summary": f"Плановая операция {planned_id} возвращена в план",
            "entity_type": "transaction",
            "entity_ids": [planned_id],
            "effect": {"kind": "unskip_planned", "planned_id": planned_id},
            "undo": {"kind": "skip_planned", "planned_id": planned_id},
            "reversible": True,
        }

    if name == "split_transaction":
        parent_id = _as_int(result.get("parent_id")) or _as_int(args.get("tx_id"))
        part_ids = [_as_int(x) for x in (result.get("part_ids") or [])]
        part_ids = [i for i in part_ids if i is not None]
        return {
            "summary": f"Операция {parent_id} разделена на части: {len(part_ids)}",
            "entity_type": "transaction",
            "entity_ids": _uniq([parent_id, *part_ids]),
            "effect": {"kind": "note", "tool": name},
            "undo": None,
            "reversible": False,
        }

    return _note(name, label, _entity_ids_generic(result, args), hint)


def record_tool_action(
    db: Session,
    user: User,
    thread: AiChatThread,
    *,
    tool_message: AiChatMessage,
    name: str,
    args: dict[str, Any] | None,
    result: dict[str, Any] | None,
    undo_prep: dict[str, Any] | None,
) -> AiChatAction | None:
    if name == "rollback_chat_actions":
        return _record_rollback_action(db, user, thread, tool_message, result)
    draft = build_action_draft(name, args, result, undo_prep)
    if draft is None:
        return None
    row = _insert_action(
        db,
        user_id=user.id,
        thread_id=thread.id,
        thread_title=(thread.title or "")[:200],
        tool_message_id=tool_message.id,
        tool_name=name,
        summary=draft["summary"],
        entity_type=draft.get("entity_type"),
        entity_ids=draft.get("entity_ids") or [],
        args_json=_sanitize_args(args),
        effect_json=draft.get("effect"),
        undo_json=draft.get("undo"),
        reversible=bool(draft.get("reversible")),
        created_at=tool_message.created_at or datetime.now(timezone.utc),
    )
    db.commit()
    return row


def ensure_backfill(db: Session, user: User, *, max_batches: int = 8) -> bool:
    """Подтянуть в журнал уже сохранённые tool-сообщения старых чатов. True, если хвоста не осталось."""
    for _ in range(max_batches):
        scanned = _backfill_batch(db, user)
        if scanned < BATCH:
            return True
    return False


def conversation_preamble(db: Session, user: User, thread: AiChatThread) -> str:
    """Short action-journal pointer for the unified conversation (no multi-chat list)."""
    caught_up = ensure_backfill(db, user, max_batches=4)
    actions = (
        db.query(AiChatAction)
        .filter(AiChatAction.user_id == user.id, AiChatAction.rolled_back_at.is_(None))
        .order_by(AiChatAction.created_at.desc(), AiChatAction.id.desc())
        .limit(15)
        .all()
    )
    lines = [
        "Единый диалог с пользователем. Отдельных чатов больше нет.",
        "Последние изменения данных (новые сверху):",
    ]
    if actions:
        for action in actions:
            tail = (
                " Можно откатить."
                if action.reversible
                else " Автооткат недоступен, запись только для поиска."
            )
            lines.append(
                f"- журнал #{action.id} {_fmt_dt(action.created_at)}: {action.summary}.{tail}"
            )
    else:
        lines.append("- журнал пока пуст")
    lines.append(
        "Полный журнал с id операций: list_chat_actions. Откат: rollback_chat_actions. "
        "Память паттернов: get_user_memory / update_user_memory. "
        "Сжатое прошлое диалога: get_conversation_summary."
    )
    if not caught_up:
        lines.append(
            "Старая история ещё дочитывается. Вызови list_chat_actions, чтобы добрать журнал."
        )
    _ = thread
    text = "\n".join(lines)
    return text[:8000]


# Backward-compatible alias for any leftover imports.
cross_chat_preamble = conversation_preamble


def list_chats(db: Session, user: User, *, limit: int = 40) -> dict[str, Any]:
    cap = _clamp(limit, 40, 1, 100)
    rows = (
        db.query(AiChatThread)
        .filter(AiChatThread.user_id == user.id)
        .order_by(AiChatThread.updated_at.desc())
        .limit(cap)
        .all()
    )
    return {
        "ok": True,
        "chats": [
            {
                "thread_id": row.id,
                "title": row.title,
                "updated_at": _fmt_dt(row.updated_at),
                "created_at": _fmt_dt(row.created_at),
            }
            for row in rows
        ],
    }


def read_chat(
    db: Session,
    user: User,
    thread_id: int,
    *,
    limit: int = 40,
    before_message_id: int | None = None,
) -> dict[str, Any]:
    thread = _own_thread(db, user, thread_id)
    if thread is None:
        return {"ok": False, "error": "Чат не найден"}
    cap = _clamp(limit, 40, 1, 80)
    q = db.query(AiChatMessage).filter(AiChatMessage.thread_id == thread.id)
    if before_message_id:
        q = q.filter(AiChatMessage.id < int(before_message_id))
    rows = q.order_by(AiChatMessage.id.desc()).limit(cap + 1).all()
    has_more = len(rows) > cap
    page = list(reversed(rows[:cap]))
    ensure_backfill(db, user, max_batches=2)
    actions = (
        db.query(AiChatAction)
        .filter(AiChatAction.user_id == user.id, AiChatAction.thread_id == thread.id)
        .order_by(AiChatAction.created_at.desc())
        .limit(15)
        .all()
    )
    return {
        "ok": True,
        "thread_id": thread.id,
        "title": thread.title,
        "has_more_older": has_more,
        "messages": [_message_public(m) for m in page],
        "actions": [_action_public(a) for a in actions],
        "note": "Обрезанный JSON инструментов не источник id. Список id и откат: list_chat_actions.",
    }


def search_chats(
    db: Session,
    user: User,
    query: str,
    *,
    thread_id: int | None = None,
    limit: int = 20,
) -> dict[str, Any]:
    text = (query or "").strip()
    if len(text) < 2:
        return {"ok": False, "error": "Нужен запрос хотя бы из 2 символов"}
    cap = _clamp(limit, 20, 1, 40)
    pattern = _like_pattern(text)
    msg_q = (
        db.query(AiChatMessage, AiChatThread)
        .join(AiChatThread, AiChatMessage.thread_id == AiChatThread.id)
        .filter(AiChatThread.user_id == user.id)
        .filter(AiChatMessage.role.in_(("user", "assistant")))
        .filter(AiChatMessage.content.ilike(pattern, escape="\\"))
    )
    if thread_id:
        msg_q = msg_q.filter(AiChatThread.id == int(thread_id))
    msg_rows = msg_q.order_by(AiChatMessage.id.desc()).limit(cap).all()
    act_q = db.query(AiChatAction).filter(
        AiChatAction.user_id == user.id,
        AiChatAction.summary.ilike(pattern, escape="\\"),
    )
    if thread_id:
        act_q = act_q.filter(AiChatAction.thread_id == int(thread_id))
    act_rows = act_q.order_by(AiChatAction.id.desc()).limit(cap).all()
    hits: list[dict[str, Any]] = []
    for message, chat in msg_rows:
        hits.append(
            {
                "kind": "message",
                "thread_id": chat.id,
                "title": chat.title,
                "message_id": message.id,
                "role": message.role,
                "at": _fmt_dt(message.created_at),
                "snippet": _snippet(message.content or "", text),
            }
        )
    for action in act_rows:
        hits.append(
            {
                "kind": "action",
                "action_id": action.id,
                "thread_id": action.thread_id,
                "title": action.thread_title,
                "tool_name": action.tool_name,
                "at": _fmt_dt(action.created_at),
                "snippet": action.summary,
                "reversible": bool(action.reversible) and action.rolled_back_at is None,
                "rolled_back": action.rolled_back_at is not None,
            }
        )
    return {"ok": True, "query": text, "hits": hits[:cap]}


def list_chat_actions(
    db: Session,
    user: User,
    *,
    thread_id: int | None = None,
    tool_name: str | None = None,
    query: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    include_rolled_back: bool = False,
    only_reversible: bool = False,
    limit: int = 30,
) -> dict[str, Any]:
    caught_up = ensure_backfill(db, user, max_batches=40)
    cap = _clamp(limit, 30, 1, 100)
    q = db.query(AiChatAction).filter(AiChatAction.user_id == user.id)
    if thread_id:
        q = q.filter(AiChatAction.thread_id == int(thread_id))
    if tool_name:
        q = q.filter(AiChatAction.tool_name == str(tool_name).strip())
    if query and str(query).strip():
        q = q.filter(AiChatAction.summary.ilike(_like_pattern(str(query).strip()), escape="\\"))
    start = _parse_dt(date_from)
    end = _parse_dt(date_to)
    if start:
        q = q.filter(AiChatAction.created_at >= start)
    if end:
        q = q.filter(AiChatAction.created_at <= end)
    if not include_rolled_back:
        q = q.filter(AiChatAction.rolled_back_at.is_(None))
    if only_reversible:
        q = q.filter(AiChatAction.reversible.is_(True))
    rows = q.order_by(AiChatAction.created_at.desc(), AiChatAction.id.desc()).limit(cap).all()
    return {
        "ok": True,
        "caught_up": caught_up,
        "actions": [_action_public(row, with_ids=True) for row in rows],
        "note": "Откат: rollback_chat_actions с action_ids, от более новых к более старым.",
    }


def rollback_chat_actions(db: Session, user: User, action_ids: list[int]) -> dict[str, Any]:
    results: list[dict[str, Any]] = []
    seen: set[int] = set()
    for raw in action_ids:
        action_id = _as_int(raw)
        if action_id is None or action_id in seen:
            continue
        seen.add(action_id)
        action = (
            db.query(AiChatAction)
            .filter(AiChatAction.id == action_id, AiChatAction.user_id == user.id)
            .with_for_update()
            .first()
        )
        if action is None:
            results.append({"action_id": action_id, "ok": False, "error": "Запись не найдена"})
            continue
        if action.rolled_back_at is not None:
            results.append(
                {
                    "action_id": action.id,
                    "ok": False,
                    "error": "Уже откатили",
                    "summary": action.summary,
                }
            )
            continue
        if not action.reversible or not isinstance(action.undo_json, dict):
            results.append(
                {
                    "action_id": action.id,
                    "ok": False,
                    "error": "Автооткат недоступен. Запись можно только прочитать.",
                    "summary": action.summary,
                }
            )
            continue
        undo = action.undo_json
        effect = action.effect_json if isinstance(action.effect_json, dict) else None
        summary = action.summary
        entity_ids = list(action.entity_ids or [])
        entity_type = action.entity_type
        thread_title = action.thread_title
        try:
            outcome = execute_undo(db, user, undo)
        except Exception as exc:  # noqa: BLE001
            logger.exception("ai_chat rollback failed action=%s", action.id)
            db.rollback()
            results.append(
                {"action_id": action_id, "ok": False, "error": _exc_text(exc), "summary": summary}
            )
            continue
        if not _undo_ok(undo, outcome):
            results.append(
                {
                    "action_id": action.id,
                    "ok": False,
                    "error": _undo_error(outcome),
                    "summary": summary,
                }
            )
            continue
        action.rolled_back_at = datetime.now(timezone.utc)
        db.add(action)
        db.commit()
        results.append(
            {
                "action_id": action.id,
                "ok": True,
                "summary": summary,
                "performed": undo,
                "revert_performed": effect,
                "entity_ids": entity_ids,
                "entity_type": entity_type,
                "thread_title": thread_title,
            }
        )
    ok_n = sum(1 for row in results if row.get("ok"))
    return {
        "ok": ok_n > 0,
        "rolled_back": ok_n,
        "failed": len(results) - ok_n,
        "results": results,
    }


def execute_undo(db: Session, user: User, undo: dict[str, Any]) -> dict[str, Any]:
    kind = str(undo.get("kind") or "")
    if kind == "composite":
        steps = undo.get("steps") or []
        outs = []
        for step in steps:
            if not isinstance(step, dict):
                outs.append({"ok": False, "error": "Битый шаг отката"})
                break
            outs.append(execute_undo(db, user, step))
            if outs[-1].get("ok") is False:
                break
        return {"ok": all(item.get("ok") is not False for item in outs), "steps": outs}
    if kind == "restore_transactions":
        return _run_id_batches(undo.get("ids"), lambda ids: services.restore_transactions_batch(db, user, ids=ids, apply=True))
    if kind == "delete_transactions":
        return _run_id_batches(undo.get("ids"), lambda ids: services.delete_transactions_batch(db, user, ids=ids, apply=True))
    if kind == "patch_transactions":
        errors = []
        patched = 0
        for item in undo.get("patches") or []:
            if not isinstance(item, dict) or item.get("id") is None:
                continue
            try:
                services.update_transaction_partial(
                    db, user, int(item["id"]), dict(item.get("patch") or {})
                )
                patched += 1
            except HTTPException as exc:
                db.rollback()
                errors.append({"id": item.get("id"), "ok": False, "error": _exc_text(exc)})
            except Exception as exc:  # noqa: BLE001
                db.rollback()
                errors.append({"id": item.get("id"), "ok": False, "error": _exc_text(exc)})
        return {"ok": not errors and patched > 0, "patched": patched, "errors": errors}
    if kind == "set_statuses":
        groups: dict[str, list[int]] = {}
        for item in undo.get("items") or []:
            if not isinstance(item, dict) or item.get("id") is None or not item.get("status"):
                continue
            groups.setdefault(str(item["status"]), []).append(int(item["id"]))
        if not groups:
            return {"ok": False, "error": "Нет статусов для отката"}
        merged: list[dict[str, Any]] = []
        for status, ids in groups.items():
            part = _run_id_batches(
                ids,
                lambda chunk, status=status: services.confirm_transactions_batch(
                    db, user, ids=chunk, status=status, apply=True
                ),
            )
            merged.append(part)
            if part.get("ok") is False:
                return {"ok": False, "results": merged, "error": _undo_error(part)}
        return {"ok": True, "results": merged}
    if kind == "link_actual":
        return services.link_actual_to_planned_mcp(
            db,
            user,
            actual_id=int(undo["actual_id"]),
            planned_id=int(undo["planned_id"]),
        )
    if kind == "unlink_actual":
        return services.unlink_actual_from_planned_mcp(
            db, user, actual_id=int(undo["actual_id"]), planned_id=None
        )
    if kind == "skip_planned":
        return services.skip_planned_transaction_mcp(
            db, user, planned_id=int(undo["planned_id"])
        )
    if kind == "unskip_planned":
        return services.unskip_planned_transaction_mcp(
            db, user, planned_id=int(undo["planned_id"])
        )
    return {"ok": False, "error": "Для этого действия автооткат не записан"}


def _record_rollback_action(
    db: Session,
    user: User,
    thread: AiChatThread,
    tool_message: AiChatMessage,
    result: dict[str, Any] | None,
) -> AiChatAction | None:
    payload = result if isinstance(result, dict) else {}
    done = [row for row in (payload.get("results") or []) if isinstance(row, dict) and row.get("ok")]
    if not done:
        return None
    steps_effect = []
    steps_undo = []
    entity_ids: list[int] = []
    bits = []
    for row in done:
        performed = row.get("performed")
        revert = row.get("revert_performed")
        if isinstance(performed, dict):
            steps_effect.append(performed)
        if isinstance(revert, dict):
            steps_undo.append(revert)
        for eid in row.get("entity_ids") or []:
            parsed = _as_int(eid)
            if parsed is not None:
                entity_ids.append(parsed)
        bits.append(f"#{row.get('action_id')}: {row.get('summary')}")
    effect: dict[str, Any] | None
    undo: dict[str, Any] | None
    if len(steps_effect) == 1:
        effect = steps_effect[0]
    elif steps_effect:
        effect = {"kind": "composite", "steps": steps_effect}
    else:
        effect = None
    if len(steps_undo) == 1:
        undo = _executable_undo(steps_undo[0])
    elif steps_undo:
        undo = _executable_undo({"kind": "composite", "steps": steps_undo})
    else:
        undo = None
    summary = "Откат: " + "; ".join(bits)
    if len(summary) > 500:
        summary = summary[:497] + "…"
    row = _insert_action(
        db,
        user_id=user.id,
        thread_id=thread.id,
        thread_title=(thread.title or "")[:200],
        tool_message_id=tool_message.id,
        tool_name="rollback_chat_actions",
        summary=summary,
        entity_type="transaction" if entity_ids else None,
        entity_ids=_uniq(entity_ids),
        args_json=None,
        effect_json=effect,
        undo_json=undo,
        reversible=undo is not None,
        created_at=tool_message.created_at or datetime.now(timezone.utc),
    )
    if row is not None:
        ids = [int(item["action_id"]) for item in done if item.get("action_id") is not None]
        if ids:
            (
                db.query(AiChatAction)
                .filter(AiChatAction.user_id == user.id, AiChatAction.id.in_(ids))
                .update({AiChatAction.rolled_back_by_action_id: row.id}, synchronize_session=False)
            )
    db.commit()
    return row


def _backfill_batch(db: Session, user: User) -> int:
    already = exists(
        select(AiChatAction.id).where(AiChatAction.tool_message_id == AiChatMessage.id)
    )
    rows = (
        db.query(AiChatMessage, AiChatThread)
        .join(AiChatThread, AiChatMessage.thread_id == AiChatThread.id)
        .filter(AiChatThread.user_id == user.id)
        .filter(AiChatMessage.role == "tool")
        .filter(AiChatMessage.name.in_(tuple(WRITE_TOOLS - {"rollback_chat_actions"})))
        .filter(~already)
        .order_by(AiChatMessage.id.asc())
        .limit(BATCH)
        .all()
    )
    if not rows:
        return 0
    thread_ids = {chat.id for _, chat in rows}
    assistants = (
        db.query(AiChatMessage)
        .filter(AiChatMessage.thread_id.in_(thread_ids))
        .filter(AiChatMessage.role == "assistant")
        .filter(AiChatMessage.tool_calls_json.isnot(None))
        .all()
    )
    args_by_call = _index_tool_args(assistants)
    for message, chat in rows:
        args = args_by_call.get(str(message.tool_call_id or ""), {})
        parsed = _parse_stored_result(message.content)
        draft = build_action_draft(message.name or "", args, parsed, None)
        if draft is None:
            continue
        _insert_action(
            db,
            user_id=user.id,
            thread_id=chat.id,
            thread_title=(chat.title or "")[:200],
            tool_message_id=message.id,
            tool_name=message.name or "",
            summary=draft["summary"],
            entity_type=draft.get("entity_type"),
            entity_ids=draft.get("entity_ids") or [],
            args_json=_sanitize_args(args),
            effect_json=draft.get("effect"),
            undo_json=draft.get("undo"),
            reversible=bool(draft.get("reversible")),
            created_at=message.created_at or datetime.now(timezone.utc),
        )
    db.commit()
    return len(rows)


def _insert_action(db: Session, **fields: Any) -> AiChatAction | None:
    row = AiChatAction(**fields)
    nested = db.begin_nested()
    try:
        db.add(row)
        db.flush()
        nested.commit()
    except IntegrityError:
        nested.rollback()
        return None
    return row


def _index_tool_args(messages: list[AiChatMessage]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for message in messages:
        calls = message.tool_calls_json
        if isinstance(calls, dict):
            calls = [calls]
        if not isinstance(calls, list):
            continue
        for call in calls:
            if not isinstance(call, dict):
                continue
            fn = call.get("function") or {}
            raw = fn.get("arguments") or "{}"
            try:
                args = json.loads(raw) if isinstance(raw, str) else raw
            except json.JSONDecodeError:
                args = {}
            if isinstance(args, dict) and call.get("id"):
                out[str(call["id"])] = args
    return out


def _parse_stored_result(content: str | None) -> dict[str, Any]:
    if not content:
        return {}
    try:
        data = json.loads(content)
    except json.JSONDecodeError:
        return {"ok": True, "truncated": True, "preview": content[:4000]}
    if not isinstance(data, dict):
        return {}
    if data.get("truncated") and isinstance(data.get("preview"), str):
        data = {"ok": True, "truncated": True, "preview": data["preview"]}
    return data


def _tx_draft(
    label: str,
    ids: list[int],
    hint: str,
    *,
    effect_kind: str,
    undo_kind: str,
    verb: str,
) -> dict[str, Any] | None:
    if not ids:
        return None
    return {
        "summary": _count_summary(verb, ids, hint) if verb else label,
        "entity_type": "transaction",
        "entity_ids": ids,
        "effect": {"kind": effect_kind, "ids": ids},
        "undo": {"kind": undo_kind, "ids": ids},
        "reversible": True,
    }


def _note(name: str, label: str, ids: list[int], hint: str) -> dict[str, Any]:
    tail = f", id {', '.join(str(i) for i in ids[:8])}" if ids else ""
    if hint:
        tail = f"{tail} ({hint})"
    return {
        "summary": f"{label}{tail}",
        "entity_type": _entity_type(name),
        "entity_ids": ids,
        "effect": {"kind": "note", "tool": name},
        "undo": None,
        "reversible": False,
    }


def _count_summary(verb: str, ids: list[int], hint: str) -> str:
    shown = ", ".join(str(i) for i in ids[:8])
    more = f"{shown}" if len(ids) <= 8 else f"{len(ids)} шт."
    text = f"{verb}: {len(ids)}"
    if len(ids) <= 8:
        text = f"{verb}: {len(ids)} ({more})"
    if hint:
        text = f"{text}. {hint}"
    return text


def _filter_hint(args: dict[str, Any]) -> str:
    filters = args.get("filters") if isinstance(args.get("filters"), dict) else {}
    if args.get("ids"):
        return f"запрос по id, {len(args['ids'])} шт."
    if args.get("tx_id"):
        return f"id {args['tx_id']}"
    bits = []
    for key in ("date_from", "date_to", "comment_query"):
        if filters.get(key):
            bits.append(f"{key}={filters[key]}")
    if bits:
        return "фильтр " + ", ".join(bits)
    if filters:
        return "по фильтру"
    return ""


def _forward_patches(
    name: str,
    args: dict[str, Any],
    patches: list[dict[str, Any]],
    undo_prep: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    if not patches:
        return []
    if name == "attach_transactions_to_plan":
        plan_id = (undo_prep or {}).get("new_plan_id")
        return [{"id": item["id"], "patch": {"plan_id": plan_id}} for item in patches]
    if name == "update_transaction":
        patch = args.get("patch") if isinstance(args.get("patch"), dict) else {}
        if not patch:
            return []
        return [{"id": patches[0]["id"], "patch": patch}]
    patch = args.get("patch") if isinstance(args.get("patch"), dict) else {}
    direct = {
        key: patch[key]
        for key in ("comment", "category_id", "counterparty_id", "status")
        if key in patch
    }
    if not direct:
        return []
    return [{"id": item["id"], "patch": dict(direct)} for item in patches]


def _is_noop(result: dict[str, Any]) -> bool:
    if result.get("ok") is False:
        return True
    if result.get("apply") is False:
        return True
    if result.get("changed") is False:
        return True
    if "deleted" in result and int(result.get("deleted") or 0) == 0 and result.get("apply") is True:
        return True
    if "restored" in result and int(result.get("restored") or 0) == 0 and result.get("apply") is True:
        return True
    if "created" in result and "results" in result and int(result.get("created") or 0) == 0:
        return True
    if result.get("apply") is True and "updated" in result and int(result.get("updated") or 0) == 0:
        return True
    return False


def _flag_ids(result: dict[str, Any], flag: str) -> list[int]:
    ids: list[int] = []
    for row in result.get("results") or []:
        if isinstance(row, dict) and row.get(flag) and row.get("id") is not None:
            parsed = _as_int(row.get("id"))
            if parsed is not None:
                ids.append(parsed)
    if ids:
        return _uniq(ids)
    preview = result.get("preview") if result.get("truncated") else None
    if isinstance(preview, str):
        pattern = _PREVIEW_DELETED_RE if flag == "deleted" else _PREVIEW_RESTORED_RE
        return _uniq(int(match) for match in pattern.findall(preview))
    return []


def _created_ids(result: dict[str, Any]) -> list[int]:
    ids: list[int] = []
    for key in ("id", "parent_id", "interest_id", "principal_id"):
        parsed = _as_int(result.get(key))
        if parsed is not None:
            ids.append(parsed)
    for row in result.get("results") or []:
        if not isinstance(row, dict) or row.get("ok") is False:
            continue
        parsed = _as_int(row.get("id"))
        if parsed is not None:
            ids.append(parsed)
        for part in row.get("part_ids") or []:
            part_id = _as_int(part)
            if part_id is not None:
                ids.append(part_id)
    txs = result.get("transactions")
    if isinstance(txs, list):
        for row in txs:
            if isinstance(row, dict):
                parsed = _as_int(row.get("id"))
                if parsed is not None:
                    ids.append(parsed)
    if ids:
        return _uniq(ids)
    preview = result.get("preview") if result.get("truncated") else None
    if isinstance(preview, str):
        return _uniq(int(match) for match in _PREVIEW_CREATED_RE.findall(preview))
    return []


def _result_row_ids(result: dict[str, Any]) -> list[int]:
    ids: list[int] = []
    for row in result.get("results") or []:
        if isinstance(row, dict) and row.get("ok") is not False:
            parsed = _as_int(row.get("id"))
            if parsed is not None:
                ids.append(parsed)
    return _uniq(ids)


def _arg_tx_ids(name: str, args: dict[str, Any]) -> list[int]:
    if name == "delete_transaction":
        parsed = _as_int(args.get("tx_id"))
        return [parsed] if parsed is not None else []
    if name == "restore_transaction":
        parsed = _as_int(args.get("tx_id"))
        return [parsed] if parsed is not None else []
    if name == "update_transaction":
        parsed = _as_int(args.get("tx_id"))
        return [parsed] if parsed is not None else []
    raw = args.get("ids") or args.get("transaction_ids") or []
    if not isinstance(raw, list):
        return []
    return _uniq(i for i in (_as_int(x) for x in raw) if i is not None)


def _entity_ids_generic(result: dict[str, Any], args: dict[str, Any]) -> list[int]:
    ids: list[int] = []
    for key in (
        "id",
        "tx_id",
        "plan_id",
        "snapshot_id",
        "goal_id",
        "item_id",
        "category_id",
        "counterparty_id",
        "parent_id",
    ):
        parsed = _as_int(result.get(key))
        if parsed is None:
            parsed = _as_int(args.get(key))
        if parsed is not None:
            ids.append(parsed)
    plan = result.get("plan")
    if isinstance(plan, dict):
        parsed = _as_int(plan.get("id"))
        if parsed is not None:
            ids.append(parsed)
    return _uniq(ids)


def _entity_type(name: str) -> str | None:
    if "transaction" in name or name in _TX_CREATE_TOOLS or name.startswith("link_") or name.startswith("unlink_"):
        return "transaction"
    if "snapshot" in name:
        return "plan_snapshot"
    if "plan" in name:
        return "plan"
    if "categor" in name:
        return "category"
    if "counterparty" in name:
        return "counterparty"
    if "goal" in name:
        return "goal"
    if "item" in name or "balance_checkpoint" in name or name in ("archive_item", "close_item"):
        return "item"
    return None


def _run_id_batches(raw_ids: Any, runner: Any) -> dict[str, Any]:
    ids = _uniq(i for i in (_as_int(x) for x in (raw_ids or [])) if i is not None)
    if not ids:
        return {"ok": False, "error": "Нет id для отката"}
    merged_results: list[Any] = []
    ok = True
    totals = {"deleted": 0, "restored": 0, "updated": 0}
    for start in range(0, len(ids), BULK_CHUNK):
        part = runner(ids[start : start + BULK_CHUNK])
        if not isinstance(part, dict) or part.get("ok") is False:
            ok = False
            merged_results.append(part)
            break
        for key in totals:
            totals[key] += int(part.get(key) or 0)
        merged_results.extend(part.get("results") or [])
        if any(isinstance(row, dict) and row.get("ok") is False for row in (part.get("results") or [])):
            ok = False
            break
    return {"ok": ok, **totals, "results": merged_results}


def _undo_ok(undo: dict[str, Any], outcome: dict[str, Any]) -> bool:
    if not isinstance(outcome, dict) or outcome.get("ok") is False:
        return False
    if str(undo.get("kind") or "") == "composite":
        steps = [step for step in (undo.get("steps") or []) if isinstance(step, dict)]
        outs = outcome.get("steps") or []
        if len(outs) != len(steps):
            return False
        return all(_undo_ok(step, part) for step, part in zip(steps, outs))
    if outcome.get("errors"):
        return False
    for row in outcome.get("results") or []:
        if isinstance(row, dict) and row.get("ok") is False:
            return False
    return True


def _undo_error(outcome: dict[str, Any]) -> str:
    if outcome.get("error"):
        return str(outcome["error"])[:400]
    for row in outcome.get("results") or []:
        if isinstance(row, dict) and row.get("error"):
            return str(row["error"])[:400]
    for row in outcome.get("errors") or []:
        if isinstance(row, dict) and row.get("error"):
            return str(row["error"])[:400]
        if isinstance(row, dict) and isinstance(row.get("results"), list):
            nested = _undo_error(row)
            if nested != "Не получилось откатить":
                return nested
    return "Не получилось откатить"


def _action_public(action: AiChatAction, *, with_ids: bool = False) -> dict[str, Any]:
    ids = [int(i) for i in (action.entity_ids or []) if _as_int(i) is not None]
    body: dict[str, Any] = {
        "action_id": action.id,
        "at": _fmt_dt(action.created_at),
        "thread_id": action.thread_id,
        "thread_title": action.thread_title,
        "tool_name": action.tool_name,
        "summary": action.summary,
        "entity_type": action.entity_type,
        "entity_count": len(ids),
        "reversible": bool(action.reversible) and action.rolled_back_at is None,
        "rolled_back": action.rolled_back_at is not None,
    }
    if with_ids:
        body["entity_ids"] = ids[:80]
        if len(ids) > 80:
            body["entity_ids_truncated"] = True
    return body


def _message_public(message: AiChatMessage) -> dict[str, Any]:
    text = message.content or ""
    limit = 1500 if message.role == "tool" else 6000
    truncated = len(text) > limit
    tools: list[str] = []
    calls = message.tool_calls_json
    if isinstance(calls, dict):
        calls = [calls]
    if isinstance(calls, list):
        for call in calls:
            if isinstance(call, dict):
                fn = call.get("function") or {}
                if fn.get("name"):
                    tools.append(str(fn["name"]))
    body: dict[str, Any] = {
        "message_id": message.id,
        "role": message.role,
        "at": _fmt_dt(message.created_at),
        "text": text[:limit],
    }
    if message.name:
        body["name"] = message.name
    if tools:
        body["tools"] = tools
    if truncated:
        body["truncated"] = True
    return body


def _own_thread(db: Session, user: User, thread_id: int) -> AiChatThread | None:
    return (
        db.query(AiChatThread)
        .filter(AiChatThread.id == int(thread_id), AiChatThread.user_id == user.id)
        .first()
    )


def _load_tx(db: Session, user: User, tx_id: int) -> Transaction | None:
    return (
        db.query(Transaction)
        .filter(
            Transaction.id == tx_id,
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
        )
        .first()
    )


def _snapshot_patch(tx: Transaction, patch: dict[str, Any]) -> dict[str, Any]:
    snap: dict[str, Any] = {}
    for key in patch:
        if key in _TX_PATCH_KEYS:
            snap[key] = _field_value(tx, key)
    return snap


def _executable_undo(payload: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(payload, dict):
        return None
    kind = str(payload.get("kind") or "")
    if kind == "composite":
        steps = [_executable_undo(step) for step in (payload.get("steps") or [])]
        steps = [step for step in steps if step]
        if not steps:
            return None
        if len(steps) == 1:
            return steps[0]
        return {"kind": "composite", "steps": steps}
    if kind in _EXECUTABLE_KINDS:
        return payload
    return None


def _field_value(tx: Transaction, key: str) -> Any:
    attr = "amount_primary_minor" if key in ("amount", "amount_primary_minor") else key
    value = getattr(tx, attr, None)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    return value


def _will_apply(args: dict[str, Any]) -> bool:
    if args.get("ids"):
        return bool(args.get("apply", True))
    if args.get("filters"):
        return bool(args.get("apply"))
    return False


def _coerce_result(result: dict[str, Any] | None) -> dict[str, Any]:
    return result if isinstance(result, dict) else {}


def _sanitize_args(args: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(args, dict) or not args:
        return None
    clean = _sanitize_value(args, 0)
    if not isinstance(clean, dict):
        return None
    raw = json.dumps(clean, ensure_ascii=False, default=str)
    if len(raw) <= 8000:
        return clean
    return {"truncated": True, "preview": raw[:4000]}


def _sanitize_value(value: Any, depth: int) -> Any:
    if depth > 6:
        return None
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if "base64" in str(key).lower():
                continue
            out[str(key)] = _sanitize_value(item, depth + 1)
        return out
    if isinstance(value, list):
        return [_sanitize_value(item, depth + 1) for item in value[:200]]
    if isinstance(value, str):
        return value if len(value) <= 500 else value[:500] + "…"
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    return value


def _as_int(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _uniq(values: Any) -> list[int]:
    out: list[int] = []
    seen: set[int] = set()
    for value in values:
        if value is None or value in seen:
            continue
        seen.add(value)
        out.append(int(value))
    return out


def _clamp(value: Any, default: int, lo: int, hi: int) -> int:
    parsed = _as_int(value)
    if parsed is None:
        return default
    return max(lo, min(hi, parsed))


def _fmt_dt(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def _parse_dt(value: str | None) -> datetime | None:
    if not value or not str(value).strip():
        return None
    try:
        parsed = datetime.fromisoformat(str(value).strip())
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed


def _like_pattern(query: str) -> str:
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _snippet(text: str, query: str, radius: int = 80) -> str:
    compact = " ".join(text.split())
    idx = compact.lower().find(query.lower())
    if idx < 0:
        return compact[:160]
    start = max(0, idx - radius)
    end = min(len(compact), idx + len(query) + radius)
    piece = compact[start:end]
    if start > 0:
        piece = "…" + piece
    if end < len(compact):
        piece = piece + "…"
    return piece


def _exc_text(exc: Exception) -> str:
    if isinstance(exc, HTTPException):
        detail = exc.detail
        if isinstance(detail, dict):
            return str(detail.get("error") or detail.get("detail") or detail)[:400]
        return str(detail)[:400]
    return str(exc)[:400]
