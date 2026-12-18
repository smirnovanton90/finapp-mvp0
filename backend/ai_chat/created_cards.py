"""Карточки созданных сущностей для ответа ассистента.

В ленте чата показываем не больше пяти карточек. Если за ход создано больше,
карточки не прикладываем: в сообщении остаётся только текст.
Контрольная точка и рыночная оценка показываются карточкой актива из общего списка.
"""

from __future__ import annotations

from typing import Any

CARD_LIMIT = 5

_ITEM_TOOLS = frozenset({"create_item", "create_balance_checkpoint", "create_item_market_value"})
_TX_TOOLS = frozenset(
    {
        "create_transactions",
        "create_debt_transaction",
        "create_they_paid_for_me",
        "create_loan_repayment",
    }
)


def _as_int(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return None
    return parsed if parsed > 0 else None


def _add(refs: list[dict[str, Any]], kind: str, entity_id: Any) -> None:
    parsed = _as_int(entity_id)
    if parsed is None:
        return
    refs.append({"kind": kind, "id": parsed})


def created_card_refs(tool_name: str, result: Any) -> list[dict[str, Any]]:
    """Ссылки на сущности, которые этот успешный create-вызов добавил."""
    if not isinstance(result, dict) or result.get("ok") is False:
        return []

    refs: list[dict[str, Any]] = []
    if tool_name in _ITEM_TOOLS:
        if tool_name == "create_item":
            _add(refs, "item", result.get("id"))
        else:
            _add(refs, "item", result.get("item_id"))
        return refs

    if tool_name == "create_plan":
        plan = result.get("plan")
        if isinstance(plan, dict):
            _add(refs, "plan", plan.get("id"))
        return refs

    if tool_name == "create_plan_with_transactions":
        plan = result.get("plan")
        if isinstance(plan, dict):
            _add(refs, "plan", plan.get("id"))
        for row in result.get("transactions") or []:
            if isinstance(row, dict):
                _add(refs, "transaction", row.get("id"))
        return refs

    if tool_name == "create_transactions":
        if int(result.get("created") or 0) <= 0:
            return []
        for row in result.get("results") or []:
            if not isinstance(row, dict) or row.get("ok") is False:
                continue
            _add(refs, "transaction", row.get("id"))
            for part_id in row.get("part_ids") or []:
                _add(refs, "transaction", part_id)
        return refs

    if tool_name in {"create_debt_transaction", "create_they_paid_for_me"}:
        _add(refs, "transaction", result.get("id"))
        return refs

    if tool_name == "create_loan_repayment":
        _add(refs, "transaction", result.get("parent_id"))
        _add(refs, "transaction", result.get("interest_id"))
        _add(refs, "transaction", result.get("principal_id"))
        return refs

    if tool_name == "create_goal":
        _add(refs, "goal", result.get("id"))
        return refs

    if tool_name == "create_category":
        _add(refs, "category", result.get("id"))
        return refs

    if tool_name == "create_counterparty":
        _add(refs, "counterparty", result.get("id"))
        return refs

    return refs


def visible_created_cards(refs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Уникальные карточки, если их от одной до пяти. Иначе пустой список."""
    unique: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    for ref in refs:
        kind = str(ref.get("kind") or "")
        entity_id = _as_int(ref.get("id"))
        if not kind or entity_id is None:
            continue
        key = (kind, entity_id)
        if key in seen:
            continue
        seen.add(key)
        unique.append({"kind": kind, "payload": {"id": entity_id}})
    if not unique or len(unique) > CARD_LIMIT:
        return []
    return unique
