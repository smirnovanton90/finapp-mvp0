"""OpenAI-compatible tool schemas + dispatch into mcp_server.services."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any, Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ai_chat.providers import deepseek as deepseek_provider
from ai_chat.providers import yandex as yandex_provider
from ai_chat import journal
from mcp_server import services
from models import User

MAX_TOOL_RESULT_CHARS = 24_000
WEB_TOOL_NAMES = frozenset({"web_search", "web_fetch"})


_PAYLOAD_TOOLS = frozenset(
    {
        "create_plan",
        "create_counterparty",
        "create_category",
        "create_goal",
        "create_item",
        "create_debt_transaction",
        "create_they_paid_for_me",
    }
)


def _adapt_mcp_args(name: str, args: dict[str, Any]) -> dict[str, Any]:
    """Keep chat aliases, then call the registered MCP tool with its own argument names."""
    adapted = dict(args or {})
    if name in {"create_transactions", "create_plan_with_transactions"}:
        raw_txs = adapted.get("transactions") or []
        if isinstance(raw_txs, list):
            adapted["transactions"] = [_normalize_tx_payload(item) for item in raw_txs]
    if name in _PAYLOAD_TOOLS and "payload" not in adapted:
        adapted = {"payload": adapted}
    if name == "create_loan_repayment" and isinstance(adapted.get("payload"), dict):
        adapted = dict(adapted["payload"])
    if name == "update_plan" and "payload" not in adapted:
        plan_id = adapted.pop("plan_id", None)
        adapted = {"plan_id": plan_id, "payload": adapted}
    id_payload = {
        "update_counterparty": ("counterparty_id",),
        "update_goal": ("goal_id",),
        "update_item": ("item_id",),
        "close_item": ("item_id",),
        "create_item_market_value": ("item_id",),
        "update_item_market_value": ("item_id", "market_value_id"),
        "create_balance_checkpoint": ("item_id",),
        "update_balance_checkpoint": ("item_id", "checkpoint_id"),
    }
    keys = id_payload.get(name)
    if keys and "payload" not in adapted:
        payload = {k: v for k, v in adapted.items() if k not in keys}
        adapted = {k: adapted.get(k) for k in keys}
        adapted["payload"] = payload
    return adapted


def _normalize_tx_payload(raw: Any) -> dict[str, Any]:
    """Accept common LLM field aliases before TransactionCreate validation."""
    if not isinstance(raw, dict):
        return {}
    tx = dict(raw)

    if "primary_item_id" not in tx:
        for alias in ("item_id", "account_id", "primary_account_id"):
            if tx.get(alias) is not None:
                tx["primary_item_id"] = tx.pop(alias)
                break

    # Amounts are always minor units by contract (100 RUB = 10000, 2.12 USD = 212).
    # Integer values are already kopecks/cents and must never be multiplied by 100.
    minor = tx.pop("amount_minor", None)
    if minor is None:
        minor = tx.pop("amount_primary_minor", None)
    amount_rub = tx.pop("amount_rub", None)
    amount = tx.pop("amount", None)
    if minor is not None:
        tx["amount"] = services.coerce_amount_minor(minor)
    elif amount_rub is not None:
        # amount_rub in Finatic API is historical alias for minor units (kopecks).
        tx["amount"] = services.coerce_amount_minor(amount_rub)
    elif amount is not None:
        tx["amount"] = services.coerce_amount_minor(amount)

    if "transaction_date" not in tx:
        for alias in ("date", "occurred_at", "datetime"):
            if tx.get(alias) is not None:
                tx["transaction_date"] = tx.pop(alias)
                break

    if "direction" not in tx and tx.get("type") in ("INCOME", "EXPENSE", "TRANSFER"):
        tx["direction"] = tx.pop("type")
    elif "type" in tx:
        tx.pop("type", None)

    if not tx.get("transaction_type") or str(tx.get("transaction_type")).upper() not in (
        "ACTUAL",
        "PLANNED",
    ):
        # Models sometimes put EXPENSE into transaction_type
        if str(tx.get("transaction_type") or "").upper() in ("INCOME", "EXPENSE", "TRANSFER"):
            if "direction" not in tx:
                tx["direction"] = str(tx["transaction_type"]).upper()
        # plan_id implies PLANNED; otherwise default ACTUAL
        tx["transaction_type"] = "PLANNED" if tx.get("plan_id") is not None else "ACTUAL"

    for junk in (
        "currency_code",
        "currency",
        "account_id",
        "item_id",
        "status",
        "occurred_at",
        "date",
    ):
        tx.pop(junk, None)
    return tx


def _tool(name: str, description: str, properties: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    schema: dict[str, Any] = {
        "type": "object",
        "properties": properties,
        "additionalProperties": False,
    }
    if required:
        schema["required"] = required
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": schema,
        },
    }


CHAT_ONLY_TOOL_NAMES = frozenset(
    {
        "web_search",
        "web_fetch",
        "get_conversation_summary",
        "get_user_memory",
        "update_user_memory",
        "list_chat_actions",
        "rollback_chat_actions",
    }
)


def _mcp_openai_tools() -> list[dict[str, Any]]:
    """Finance tools come from the same MCP registry external agents call."""
    from mcp_server.invoke import registered_mcp_tools

    tools: list[dict[str, Any]] = []
    for tool in registered_mcp_tools():
        parameters = dict(tool.parameters or {"type": "object", "properties": {}})
        parameters.pop("title", None)
        tools.append(
            {
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description or tool.name,
                    "parameters": parameters,
                },
            }
        )
    return tools


def openai_tool_definitions(*, include_web: bool = False) -> list[dict[str, Any]]:
    """Chat-only tools plus the shared MCP finance tool catalog."""
    chat_tools = [
        tool
        for tool in _legacy_openai_tool_definitions(include_web=include_web)
        if tool["function"]["name"] in CHAT_ONLY_TOOL_NAMES
    ]
    return [*chat_tools, *_mcp_openai_tools()]


def _legacy_openai_tool_definitions(*, include_web: bool = False) -> list[dict[str, Any]]:
    """Subset schemas covering full MCP capability surface for DeepSeek/OpenAI tools."""
    filt = {
        "comment_query": {"type": "string"},
        "date_from": {"type": "string", "description": "YYYY-MM-DD"},
        "date_to": {"type": "string", "description": "YYYY-MM-DD"},
        "item_ids": {"type": "array", "items": {"type": "integer"}},
        "category_ids": {"type": "array", "items": {"type": "integer"}},
        "counterparty_ids": {"type": "array", "items": {"type": "integer"}},
        "direction": {"type": "array", "items": {"type": "string"}},
        "status": {"type": "array", "items": {"type": "string"}},
        "transaction_type": {"type": "array", "items": {"type": "string"}},
        "sources": {"type": "array", "items": {"type": "string"}},
        "exclude_sources": {"type": "array", "items": {"type": "string"}},
    }
    web_tools: list[dict[str, Any]] = []
    if include_web:
        web_tools = [
            _tool(
                "web_search",
                "REQUIRED for live web facts: FX rates, news, laws, bank conditions, "
                "market data, current events. Never claim you lack internet — call this. "
                "Backend: Yandex Search API or DeepSeek Search (by saved keys / chat provider). "
                "Prefer need_content=false; then web_fetch on best URLs (needs DeepSeek key). "
                "Cite sources with URL in the user answer.",
                {
                    "query": {
                        "type": "string",
                        "description": "Search query (Yandex up to 400 chars, DeepSeek 128)",
                    },
                    "count": {
                        "type": "integer",
                        "description": "Number of results, 1–20 (default 8)",
                    },
                    "need_content": {
                        "type": "boolean",
                        "description": "DeepSeek only: include page body snippets",
                    },
                    "ori_question": {
                        "type": "string",
                        "description": "DeepSeek only: original user question for ranking",
                    },
                },
                ["query"],
            ),
            _tool(
                "web_fetch",
                "Fetch one HTTP(S) page as Markdown via DeepSeek Fetch API. "
                "Use after web_search when you need the full page. "
                "Requires DeepSeek API key. Do not invent page content.",
                {
                    "url": {
                        "type": "string",
                        "description": "Absolute http(s) URL to fetch",
                    },
                },
                ["url"],
            ),
        ]

    tools = [
        *web_tools,
        _tool(
            "get_conversation_summary",
            "Get the rolling summary of older parts of this unified conversation "
            "(what was discussed before the recent message window).",
            {},
        ),
        _tool(
            "get_user_memory",
            "Read durable user memory: category patterns, preferences, habits. "
            "Optional key filter, e.g. category_patterns.",
            {
                "key": {
                    "type": "string",
                    "description": "Optional memory key (e.g. category_patterns)",
                },
            },
        ),
        _tool(
            "update_user_memory",
            "Write or merge durable user memory. Use for category assignment patterns "
            "(merchant/comment → category), preferred accounts, recurring habits. "
            "merge=true (default) deep-merges object values.",
            {
                "key": {
                    "type": "string",
                    "description": "Memory key, e.g. category_patterns or preferences",
                },
                "value": {
                    "type": "object",
                    "description": "JSON object to store or merge",
                },
                "merge": {
                    "type": "boolean",
                    "description": "Merge into existing object (default true)",
                },
            },
            ["key", "value"],
        ),
        _tool(
            "list_chat_actions",
            "Journal of data changes made from the AI chat: when, which tool, "
            "entity ids, and whether rollback is possible. Call this first when something "
            "disappeared or the user asks who changed data. Newest first. Then rollback_chat_actions.",
            {
                "thread_id": {"type": "integer"},
                "tool_name": {"type": "string"},
                "query": {"type": "string"},
                "date_from": {"type": "string", "description": "ISO date or datetime"},
                "date_to": {"type": "string", "description": "ISO date or datetime"},
                "include_rolled_back": {"type": "boolean"},
                "only_reversible": {"type": "boolean"},
                "limit": {"type": "integer"},
            },
        ),
        _tool(
            "rollback_chat_actions",
            "Undo journal rows by action_ids from list_chat_actions. "
            "Restores soft-deleted transactions and their balance effect, "
            "deletes transactions that chat created, or writes back the previous field values "
            "when a snapshot was stored. Pass ids newest-first if they overlap. "
            "Call only when the user explicitly asks to restore, undo, or roll back.",
            {
                "action_ids": {
                    "type": "array",
                    "items": {"type": "integer"},
                },
            },
            ["action_ids"],
        ),
        _tool(
            "get_items",
            "List assets and liabilities with full valuations "
            "(cash, cards, deposits, brokerage cash, property, cars, valuables, other_asset/"
            "business_share, loans, settlements, MOEX/crypto). "
            "Pass query to search by name/synonym/type. "
            "For search/overview answer in text or a markdown table — do NOT call get_item "
            "for every row. get_item is only for 1–3 specific UI cards. "
            "Fields: primary_value_rub + kind/flags, current_value_rub, market/acquisition/"
            "invested, type_code/type_label, role, is_instrument. "
            "Amounts are kopecks; use *_major for user text. "
            "For property/other assets use primary_value_rub, not only balance (often 0).",
            {
                "include_closed": {"type": "boolean"},
                "query": {"type": "string", "description": "Optional name/type search"},
            },
        ),
        _tool("get_categories", "List category tree.", {}),
        _tool(
            "get_counterparties",
            "Search counterparties by name/INN.",
            {"query": {"type": "string"}, "limit": {"type": "integer"}},
        ),
        _tool(
            "get_counterparty",
            "Get one counterparty by id.",
            {"counterparty_id": {"type": "integer"}, "include_image": {"type": "boolean"}},
            ["counterparty_id"],
        ),
        _tool(
            "get_item",
            "Get ONE account/asset/liability by id (shows a UI card). "
            "Only for the specific match to display — never loop over get_items. "
            "Valuations: balance, market, acquisition, invested, primary_value_rub. "
            "Amounts are kopecks; use *_major for display.",
            {"item_id": {"type": "integer"}, "include_image": {"type": "boolean"}},
            ["item_id"],
        ),
        _tool(
            "get_category",
            "Get one category by id.",
            {"category_id": {"type": "integer"}, "include_image": {"type": "boolean"}},
            ["category_id"],
        ),
        _tool("get_goals", "List goals.", {"include_deleted": {"type": "boolean"}}),
        _tool(
            "get_goal",
            "Get one goal by id.",
            {"goal_id": {"type": "integer"}, "include_image": {"type": "boolean"}},
            ["goal_id"],
        ),
        _tool(
            "get_plans",
            "List Plans (containers for PLANNED txs: rent, salary, mortgage). NOT goals. "
            "If message has plan_id — call get_plan(plan_id) first. Never use get_goals for plans.",
            {
                "include_deleted": {"type": "boolean"},
            },
        ),
        _tool(
            "get_plan_snapshots",
            "List plan snapshots (immutable slices of plans/PLANNED/budgets at a moment). "
            "NOT Plans — use get_plans for payment plans. Use before delete_plan_snapshot.",
            {
                "reason": {
                    "type": "string",
                    "description": "Optional: period_start | on_change | manual",
                },
                "limit": {"type": "integer"},
            },
        ),
        _tool(
            "get_plan_snapshot",
            "Get one plan snapshot by id (label, as_of, summary). Not a Plan.",
            {"snapshot_id": {"type": "integer"}},
            ["snapshot_id"],
        ),
        _tool(
            "delete_plan_snapshot",
            "Soft-delete a plan snapshot by id. Confirm with the user first; list via get_plan_snapshots.",
            {"snapshot_id": {"type": "integer"}},
            ["snapshot_id"],
        ),
        _tool(
            "get_plan",
            "Get one Plan by id (NOT a goal — do not call get_goal for plan_id). "
            "When message contains plan_id=N the plan already exists — use this tool, "
            "then create_transactions with plan_id=N and transaction_type=PLANNED. "
            "Do not create a duplicate plan.",
            {"plan_id": {"type": "integer"}},
            ["plan_id"],
        ),
        _tool(
            "create_plan_with_transactions",
            "Create a NEW Plan + PLANNED txs. Only for a brand-new plan. "
            "If plan_id is already known, use create_transactions with that plan_id instead. "
            "Each tx may include parts[] to split that PLANNED payment into category parts.",
            {
                "plan": {
                    "type": "object",
                    "additionalProperties": True,
                    "description": "name, direction (INCOME|EXPENSE), comment?, source?",
                },
                "transactions": {
                    "type": "array",
                    "items": {"type": "object", "additionalProperties": True},
                },
            },
            ["plan"],
        ),
        _tool(
            "create_plan",
            "Create an empty Plan without transactions. "
            "payload={name, direction?=INCOME|EXPENSE, comment?}. "
            "Prefer create_plan_with_transactions when also creating PLANNED rows.",
            {"payload": {"type": "object", "additionalProperties": True}},
            ["payload"],
        ),
        _tool(
            "update_plan",
            "Update Plan name/comment/direction. payload={name?, comment?, direction?}.",
            {
                "plan_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["plan_id", "payload"],
        ),
        _tool(
            "delete_plan",
            "Soft-delete a Plan. soft_delete_planned=true (default) also soft-deletes "
            "non-REALIZED PLANNED txs under the plan.",
            {
                "plan_id": {"type": "integer"},
                "soft_delete_planned": {"type": "boolean"},
            },
            ["plan_id"],
        ),
        _tool(
            "attach_transactions_to_plan",
            "Attach existing transactions to a Plan (set plan_id). "
            "transaction_ids required; INCOME/EXPENSE must match plan.direction; "
            "TRANSFER is allowed on any plan. Split children are attached with the parent.",
            {
                "plan_id": {"type": "integer"},
                "transaction_ids": {
                    "type": "array",
                    "items": {"type": "integer"},
                },
            },
            ["plan_id", "transaction_ids"],
        ),
        _tool(
            "get_transaction",
            "Get one transaction by id.",
            {"transaction_id": {"type": "integer"}, "include_image": {"type": "boolean"}},
            ["transaction_id"],
        ),
        _tool(
            "search_transactions",
            "Search transactions (max limit 100). total_matching is full count. "
            "amount/amount_minor are kopecks; use *_major in user answers. "
            "include_deleted / deleted_only for recycle bin.",
            {
                **filt,
                "limit": {"type": "integer"},
                "offset": {"type": "integer"},
                "include_deleted": {"type": "boolean"},
                "deleted_only": {"type": "boolean"},
            },
        ),
        _tool(
            "get_transaction_stats",
            "Aggregate transaction stats without downloading rows. "
            "sum_amount_minor is kopecks; use *_major for user text. "
            "include_deleted / deleted_only for recycle bin.",
            {
                **filt,
                "include_deleted": {"type": "boolean"},
                "deleted_only": {"type": "boolean"},
            },
        ),
        _tool(
            "get_user_context",
            "Compact context: items (full balance sheet), categories, rules. Call before imports.",
            {},
        ),
        _tool(
            "set_accounting_start_date",
            "Move the accounting start date earlier so statement operations before today can be saved. "
            "Pass accounting_start_date as YYYY-MM-DD, equal to the earliest operation being imported. "
            "The date cannot be later than today or later than the current start. "
            "Also moves open_date back for active accounts that were opened on the previous start day. "
            "Call this before create_transactions when the statement is earlier than the current start. "
            "Do not archive or recreate accounts to bypass the date limit. "
            "After the move, opening balances must be set so current balances stay unchanged.",
            {
                "accounting_start_date": {
                    "type": "string",
                    "description": "New accounting start date, YYYY-MM-DD",
                },
            },
            ["accounting_start_date"],
        ),
        _tool(
            "get_entity_image",
            "Return whether an entity has an image and a short metadata summary (no binary).",
            {
                "entity_type": {
                    "type": "string",
                    "enum": ["counterparty", "category", "item", "plan"],
                },
                "entity_id": {"type": "integer"},
            },
            ["entity_type", "entity_id"],
        ),
        _tool(
            "create_transactions",
            "Create UNCONFIRMED transactions (AI import). Max 200. "
            "Resolve primary_item_id and category_id via get_items / get_categories first. "
            "amount is ALWAYS integer minor units: 100 RUB = 10000, 2.12 USD = 212. "
            "Never send major units with decimals and never multiply a minor amount by 100. "
            "Required per item: primary_item_id, direction, amount, transaction_date. "
            "transaction_type defaults to ACTUAL (not EXPENSE). "
            "Optional parts=[{amount, category_id, comment?}] splits ACTUAL or PLANNED "
            "into category parts attached to the parent (sum must not exceed amount). "
            "Optional realizes_planned_id on ACTUAL links it 1:1 to a PLANNED id "
            "(prefer link_actual_to_planned for existing txs).",
            {
                "transactions": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "primary_item_id": {
                                "type": "integer",
                                "description": "Account/asset/liability item id from get_items",
                            },
                            "direction": {
                                "type": "string",
                                "enum": ["INCOME", "EXPENSE", "TRANSFER"],
                            },
                            "amount": {
                                "type": "integer",
                                "description": (
                                    "Integer minor units / kopecks/cents: "
                                    "100 RUB → 10000, 2.12 USD → 212"
                                ),
                            },
                            "transaction_date": {
                                "type": "string",
                                "description": "ISO date or datetime",
                            },
                            "transaction_type": {
                                "type": "string",
                                "enum": ["ACTUAL", "PLANNED"],
                                "description": "Default ACTUAL",
                            },
                            "category_id": {"type": "integer"},
                            "comment": {"type": "string"},
                            "counterparty_id": {"type": "integer"},
                            "counterparty_item_id": {"type": "integer"},
                            "plan_id": {
                                "type": "integer",
                                "description": "Attach to existing Plan (from get_plan / get_plans)",
                            },
                            "related_item_id": {
                                "type": "integer",
                                "description": (
                                    "Asset this INCOME/EXPENSE is about. Works for ACTUAL and PLANNED."
                                ),
                            },
                            "asset_link_type": {
                                "type": "string",
                                "enum": [
                                    "ASSET_PURCHASE",
                                    "ASSET_INVESTMENT",
                                    "ASSET_EXPENSE",
                                    "ASSET_SALE",
                                    "ASSET_INCOME",
                                ],
                                "description": (
                                    "How the tx relates to related_item_id. "
                                    "EXPENSE: ASSET_PURCHASE, ASSET_INVESTMENT, ASSET_EXPENSE. "
                                    "INCOME: ASSET_SALE, ASSET_INCOME. Same for ACTUAL and PLANNED."
                                ),
                            },
                            "parts": {
                                "type": "array",
                                "description": (
                                    "Category parts of this ACTUAL or PLANNED tx. "
                                    "Each: amount (minor units), category_id, comment?, "
                                    "optional related_item_id and asset_link_type (ACTUAL or PLANNED). "
                                    "Sum must not exceed amount. Parts are attached to the parent."
                                ),
                                "items": {"type": "object", "additionalProperties": True},
                            },
                        },
                        "required": [
                            "primary_item_id",
                            "direction",
                            "amount",
                            "transaction_date",
                        ],
                        "additionalProperties": True,
                    },
                }
            },
            ["transactions"],
        ),
        _tool(
            "split_transaction",
            "Split an existing ACTUAL or PLANNED tx into category parts attached to it. "
            "parts=[{amount, category_id, comment?}]. Sum must not exceed the parent amount.",
            {
                "tx_id": {"type": "integer"},
                "parts": {"type": "array", "items": {"type": "object", "additionalProperties": True}},
            },
            ["tx_id", "parts"],
        ),
        _tool(
            "create_debt_transaction",
            "Debt TRANSFER like Debts wizard.",
            {"payload": {"type": "object", "additionalProperties": True}},
            ["payload"],
        ),
        _tool(
            "create_they_paid_for_me",
            "Someone paid for me expense flow.",
            {"payload": {"type": "object", "additionalProperties": True}},
            ["payload"],
        ),
        _tool(
            "create_loan_repayment",
            "Loan/mortgage repayment like the app button «Погашение кредитов». "
            "Parent EXPENSE for the full payment, child EXPENSE for interest, "
            "child TRANSFER of principal onto the liability. "
            "Works for ACTUAL and PLANNED. Do not use parts[] for this: parts cannot be a transfer. "
            "Amounts are minor units (100 RUB = 10000). One call per installment.",
            {
                "pay_from_item_id": {
                    "type": "integer",
                    "description": "Cash account the payment leaves",
                },
                "liability_item_id": {
                    "type": "integer",
                    "description": "Loan or mortgage liability item",
                },
                "total_amount": {
                    "type": "integer",
                    "description": "Full payment in minor units",
                },
                "interest_amount": {
                    "type": "integer",
                    "description": "Interest part in minor units. Principal = total - interest",
                },
                "category_id": {"type": "integer"},
                "transaction_date": {"type": "string", "description": "ISO date or datetime"},
                "transaction_type": {
                    "type": "string",
                    "enum": ["ACTUAL", "PLANNED"],
                    "description": "Default ACTUAL. Use PLANNED for a schedule",
                },
                "plan_id": {
                    "type": "integer",
                    "description": "Plan to attach a PLANNED repayment to",
                },
                "comment": {"type": "string"},
                "timezone": {"type": "string"},
                "expense_related_item_id": {
                    "type": "integer",
                    "description": (
                        "Asset the payment is about, for example a car. "
                        "Sets the link on the parent and on the interest expense. "
                        "Works for ACTUAL and PLANNED. Principal transfer is not linked."
                    ),
                },
                "expense_asset_link_type": {
                    "type": "string",
                    "enum": ["ASSET_EXPENSE", "ASSET_PURCHASE", "ASSET_INVESTMENT"],
                    "description": "Default ASSET_EXPENSE (расход по активу)",
                },
            },
            [
                "pay_from_item_id",
                "liability_item_id",
                "total_amount",
                "interest_amount",
                "transaction_date",
            ],
        ),
        _tool(
            "confirm_transactions",
            "Confirm transactions by ids or filters. filters need apply=true to write.",
            {
                "ids": {"type": "array", "items": {"type": "integer"}},
                "status": {"type": "string"},
                "filters": {"type": "object", "additionalProperties": True},
                "apply": {"type": "boolean"},
            },
        ),
        _tool(
            "update_transaction",
            "Partial update one transaction (supports plan_id, realizes_planned_id). "
            "For plan↔fact prefer link_actual_to_planned / unlink_actual_from_planned.",
            {
                "tx_id": {"type": "integer"},
                "patch": {"type": "object", "additionalProperties": True},
            },
            ["tx_id", "patch"],
        ),
        _tool(
            "link_actual_to_planned",
            "Link ACTUAL to PLANNED (plan↔fact, 1:1). Marks planned REALIZED. "
            "Use when user asks to связать плановую с фактической.",
            {
                "actual_id": {"type": "integer"},
                "planned_id": {"type": "integer"},
            },
            ["actual_id", "planned_id"],
        ),
        _tool(
            "unlink_actual_from_planned",
            "Remove plan↔fact link. Pass actual_id and/or planned_id.",
            {
                "actual_id": {"type": "integer"},
                "planned_id": {"type": "integer"},
            },
        ),
        _tool(
            "skip_planned_transaction",
            "Close PLANNED without ACTUAL (SKIPPED): payment cancelled / not made. "
            "Plan stays in reports, fact=0. Do not soft-delete or create zero ACTUAL.",
            {"planned_id": {"type": "integer"}},
            ["planned_id"],
        ),
        _tool(
            "unskip_planned_transaction",
            "Re-open a SKIPPED planned payment back into the schedule (UNCONFIRMED).",
            {"planned_id": {"type": "integer"}},
            ["planned_id"],
        ),
        _tool(
            "update_transactions",
            "Bulk-safe update by ids/filters.",
            {
                "ids": {"type": "array", "items": {"type": "integer"}},
                "filters": {"type": "object", "additionalProperties": True},
                "patch": {"type": "object", "additionalProperties": True},
                "apply": {"type": "boolean"},
            },
        ),
        _tool(
            "delete_transaction",
            "Soft-delete one transaction.",
            {"tx_id": {"type": "integer"}},
            ["tx_id"],
        ),
        _tool(
            "delete_transactions",
            "Soft-delete many by ids/filters. filters need apply=true.",
            {
                "ids": {"type": "array", "items": {"type": "integer"}},
                "filters": {"type": "object", "additionalProperties": True},
                "apply": {"type": "boolean"},
            },
        ),
        _tool(
            "restore_transaction",
            "Restore one soft-deleted transaction by id (re-applies ACTUAL balances).",
            {"tx_id": {"type": "integer"}},
            ["tx_id"],
        ),
        _tool(
            "restore_transactions",
            "Restore many soft-deleted txs by ids/filters. filters need apply=true.",
            {
                "ids": {"type": "array", "items": {"type": "integer"}},
                "filters": {"type": "object", "additionalProperties": True},
                "apply": {"type": "boolean"},
            },
        ),
        _tool(
            "create_counterparty",
            "Create user-owned counterparty.",
            {"payload": {"type": "object", "additionalProperties": True}},
            ["payload"],
        ),
        _tool(
            "update_counterparty",
            "Update user-owned counterparty.",
            {
                "counterparty_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["counterparty_id", "payload"],
        ),
        _tool(
            "delete_counterparty",
            "Soft-delete user-owned counterparty.",
            {"counterparty_id": {"type": "integer"}},
            ["counterparty_id"],
        ),
        _tool(
            "add_counterparty_synonyms",
            "Append counterparty synonyms for current user.",
            {
                "counterparty_id": {"type": "integer"},
                "add": {"type": "array", "items": {"type": "string"}},
            },
            ["counterparty_id", "add"],
        ),
        _tool(
            "create_category",
            "Create user-owned category.",
            {"payload": {"type": "object", "additionalProperties": True}},
            ["payload"],
        ),
        _tool(
            "update_category",
            "Update category visibility/scope/icon/synonyms/photo.",
            {
                "category_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["category_id", "payload"],
        ),
        _tool(
            "delete_category",
            "Archive user-owned category.",
            {"category_id": {"type": "integer"}, "cascade": {"type": "boolean"}},
            ["category_id"],
        ),
        _tool(
            "create_goal",
            "Create a budget (лимит по категории), NOT a payment plan. "
            "payload: name, period=MONTHLY|WEEKLY|YEARLY|CUSTOM, category_id, "
            "amount_rub in kopecks (30000 RUB = 3000000). "
            "Do not use create_plan for budgets.",
            {"payload": {"type": "object", "additionalProperties": True}},
            ["payload"],
        ),
        _tool(
            "update_goal",
            "Update goal.",
            {
                "goal_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["goal_id", "payload"],
        ),
        _tool(
            "delete_goal",
            "Soft-delete goal.",
            {"goal_id": {"type": "integer"}},
            ["goal_id"],
        ),
        _tool(
            "create_item",
            "Create account/asset/liability. type_code must be a catalog code: "
            "bank_card, bank_account, savings_account, deposit, brokerage, cash, car, "
            "motorcycle, boat, trailer, special_vehicle, air_transport, "
            "real_estate, consumer_loan, car_loan, mortgage, securities, bonds, etf, bpif, pif, iis, crypto. "
            "MOEX items need instrument_id and position_lots. Crypto needs instrument_id and quantity_units. "
            "If the user only named a total value of stocks or bonds, record it on brokerage. "
            "bank_card kind is ASSET; credit card needs card_kind=CREDIT and credit_limit in kopecks. "
            "A debit card can set card_account_id to a bank_account of the same bank and currency. "
            "Several cards may share one account. Do not set card_account_id on a credit card. "
            "A known opening balance is saved as a balance checkpoint automatically. Tell the user about it. "
            "Ask the actualization frequency: DAILY, WEEKLY, MONTHLY, SEMIANNUAL, YEARLY or NEVER, and pass actualization_frequency.",
            {"payload": {"type": "object", "additionalProperties": True}},
            ["payload"],
        ),
        _tool(
            "set_item_actualization_frequency",
            "Set how often to actualize an account/asset/liability. "
            "frequency: DAILY (раз в день), WEEKLY (раз в неделю), MONTHLY (раз в месяц), "
            "SEMIANNUAL (раз в полгода), YEARLY (раз в год) "
            "or NEVER (не актуализировать). Not more often than once a day.",
            {
                "item_id": {"type": "integer"},
                "frequency": {"type": "string", "enum": ["DAILY", "WEEKLY", "MONTHLY", "SEMIANNUAL", "YEARLY", "NEVER"]},
            },
            ["item_id", "frequency"],
        ),
        _tool(
            "update_item",
            "Update account/asset/liability. "
            "To link a debit card to an account, set card_account_id. Several cards may share one account.",
            {
                "item_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["item_id", "payload"],
        ),
        _tool(
            "archive_item",
            "Archive item.",
            {"item_id": {"type": "integer"}},
            ["item_id"],
        ),
        _tool(
            "close_item",
            "Close item with closing_date; transfer or write_off if balance != 0.",
            {
                "item_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["item_id", "payload"],
        ),
        _tool(
            "add_item_synonyms",
            "Append item synonyms.",
            {
                "item_id": {"type": "integer"},
                "add": {"type": "array", "items": {"type": "string"}},
            },
            ["item_id", "add"],
        ),
        _tool(
            "list_item_market_values",
            "Manual market valuation history for one asset (property/car/etc). "
            "Points: value_date, value_rub kopecks. For MOEX/crypto prefer get_item_cost_history.",
            {"item_id": {"type": "integer"}},
            ["item_id"],
        ),
        _tool(
            "create_item_market_value",
            "Add manual market valuation: value_date YYYY-MM-DD + "
            "value_currency_cents (preferred) or value_rub (kopecks). Same date upserts.",
            {
                "item_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["item_id", "payload"],
        ),
        _tool(
            "update_item_market_value",
            "Update manual market valuation by id (list_item_market_values first).",
            {
                "item_id": {"type": "integer"},
                "market_value_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["item_id", "market_value_id", "payload"],
        ),
        _tool(
            "delete_item_market_value",
            "Delete manual market valuation by id (list_item_market_values first).",
            {
                "item_id": {"type": "integer"},
                "market_value_id": {"type": "integer"},
            },
            ["item_id", "market_value_id"],
        ),
        _tool(
            "get_item_cost_history",
            "Valuation dynamics for one item: balance/acquisition/invested/market over time. "
            "Use for «динамика стоимости». Optional date_from/date_to YYYY-MM-DD. "
            "Amounts kopecks; use *_major. May downsample long ranges.",
            {
                "item_id": {"type": "integer"},
                "date_from": {"type": "string"},
                "date_to": {"type": "string"},
            },
            ["item_id"],
        ),
        _tool(
            "list_balance_checkpoints",
            "List balance checkpoints (контрольные точки) for a BALANCE-type item.",
            {"item_id": {"type": "integer"}},
            ["item_id"],
        ),
        _tool(
            "create_balance_checkpoint",
            "Create balance checkpoint on an existing account: checkpoint_at ISO datetime "
            "and stated_balance_cents in minor units. Use when the user or a statement "
            "states the balance. Then tell the user the checkpoint was saved.",
            {
                "item_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["item_id", "payload"],
        ),
        _tool(
            "update_balance_checkpoint",
            "Update balance checkpoint by id (list_balance_checkpoints first).",
            {
                "item_id": {"type": "integer"},
                "checkpoint_id": {"type": "integer"},
                "payload": {"type": "object", "additionalProperties": True},
            },
            ["item_id", "checkpoint_id", "payload"],
        ),
        _tool(
            "delete_balance_checkpoint",
            "Delete balance checkpoint by id (list_balance_checkpoints first).",
            {
                "item_id": {"type": "integer"},
                "checkpoint_id": {"type": "integer"},
            },
            ["item_id", "checkpoint_id"],
        ),
        _tool(
            "set_counterparty_logo",
            "Set LEGAL counterparty logo via image_base64 or image_url.",
            {
                "counterparty_id": {"type": "integer"},
                "image_base64": {"type": "string"},
                "image_url": {"type": "string"},
            },
            ["counterparty_id"],
        ),
        _tool(
            "set_counterparty_photo",
            "Set PERSON counterparty photo via image_base64 or image_url.",
            {
                "counterparty_id": {"type": "integer"},
                "image_base64": {"type": "string"},
                "image_url": {"type": "string"},
            },
            ["counterparty_id"],
        ),
        _tool(
            "set_category_photo",
            "Set category photo via image_base64 or image_url.",
            {
                "category_id": {"type": "integer"},
                "image_base64": {"type": "string"},
                "image_url": {"type": "string"},
            },
            ["category_id"],
        ),
        _tool(
            "set_item_photo",
            "Set item photo via image_base64 or image_url.",
            {
                "item_id": {"type": "integer"},
                "image_base64": {"type": "string"},
                "image_url": {"type": "string"},
            },
            ["item_id"],
        ),
        _tool(
            "set_plan_photo",
            "Set Plan photo via image_base64 or image_url.",
            {
                "plan_id": {"type": "integer"},
                "image_base64": {"type": "string"},
                "image_url": {"type": "string"},
            },
            ["plan_id"],
        ),
    ]
    return tools


def _truncate(result: Any) -> Any:
    raw = json.dumps(result, ensure_ascii=False, default=str)
    if len(raw) <= MAX_TOOL_RESULT_CHARS:
        return result
    return {
        "ok": True,
        "truncated": True,
        "preview": raw[: MAX_TOOL_RESULT_CHARS - 80] + "…",
        "note": "Result truncated for model context; narrow filters or ask for a specific id.",
    }


def _err(exc: Exception) -> dict[str, Any]:
    if isinstance(exc, HTTPException):
        return {"ok": False, **services._normalize_mcp_error(exc.detail)}
    if isinstance(exc, PermissionError):
        return {"ok": False, "error": str(exc), "error_code": "PERMISSION"}
    return {"ok": False, **services._normalize_mcp_error(str(exc))}


def _pick_web_search_backend(
    preferred: str | None,
    *,
    deepseek_api_key: str | None,
    yandex_api_key: str | None,
    yandex_folder_id: str | None,
) -> str | None:
    """Return 'yandex' | 'deepseek' | None. Prefer chat provider, else fallback."""
    yandex_ok = bool(yandex_api_key and (yandex_folder_id or "").strip())
    deepseek_ok = bool(deepseek_api_key)
    pref = (preferred or "").strip().lower()

    if pref == "yandex":
        if yandex_ok:
            return "yandex"
        return "deepseek" if deepseek_ok else None
    if pref == "deepseek":
        if deepseek_ok:
            return "deepseek"
        return "yandex" if yandex_ok else None
    if deepseek_ok:
        return "deepseek"
    if yandex_ok:
        return "yandex"
    return None


def _dispatch_web_tool(
    name: str,
    args: dict[str, Any],
    *,
    preferred_search_provider: str | None,
    deepseek_api_key: str | None,
    deepseek_base_url: str | None,
    yandex_api_key: str | None,
    yandex_folder_id: str | None,
) -> dict[str, Any]:
    if name == "web_fetch":
        if not deepseek_api_key:
            return {
                "ok": False,
                "error": (
                    "Чтение страницы (web_fetch) доступно через DeepSeek Fetch. "
                    "Сохраните API-ключ DeepSeek или опирайтесь на сниппеты web_search."
                ),
                "error_code": "NO_DEEPSEEK_KEY",
            }
        return deepseek_provider.web_fetch(
            api_key=deepseek_api_key,
            page_url=str(args.get("url") or ""),
            base_url=deepseek_base_url,
        )

    if name != "web_search":
        return {"ok": False, "error": f"Unknown tool: {name}", "error_code": "UNKNOWN_TOOL"}

    backend = _pick_web_search_backend(
        preferred_search_provider,
        deepseek_api_key=deepseek_api_key,
        yandex_api_key=yandex_api_key,
        yandex_folder_id=yandex_folder_id,
    )
    if backend is None:
        return {
            "ok": False,
            "error": (
                "Веб-поиск недоступен: нет ключа DeepSeek и/или "
                "ключа + Folder ID Яндекса (с доступом к Search API)"
            ),
            "error_code": "NO_SEARCH_KEY",
        }

    query = str(args.get("query") or "")
    count = int(args.get("count") or 8)
    if backend == "yandex":
        return yandex_provider.web_search(
            api_key=yandex_api_key or "",
            folder_id=yandex_folder_id or "",
            query=query,
            count=count,
        )
    return deepseek_provider.web_search(
        api_key=deepseek_api_key or "",
        query=query,
        count=count,
        need_content=bool(args.get("need_content")),
        ori_question=(
            str(args.get("ori_question")).strip()
            if args.get("ori_question") is not None
            else None
        ),
        base_url=deepseek_base_url,
    )


def dispatch_tool(
    db: Session,
    user: User,
    name: str,
    arguments: dict[str, Any] | None,
    *,
    preferred_search_provider: str | None = None,
    deepseek_api_key: str | None = None,
    deepseek_base_url: str | None = None,
    yandex_api_key: str | None = None,
    yandex_folder_id: str | None = None,
    truncate_result: bool = True,
) -> dict[str, Any]:
    args = arguments or {}
    try:
        if name in WEB_TOOL_NAMES:
            result = _dispatch_web_tool(
                name,
                args,
                preferred_search_provider=preferred_search_provider,
                deepseek_api_key=deepseek_api_key,
                deepseek_base_url=deepseek_base_url,
                yandex_api_key=yandex_api_key,
                yandex_folder_id=yandex_folder_id,
            )
        elif name in CHAT_ONLY_TOOL_NAMES:
            result = _DISPATCH[name](db, user, args)
        else:
            from mcp_server.invoke import invoke_registered_tool, registered_mcp_tool_names

            if name not in registered_mcp_tool_names():
                raise KeyError(name)
            result = invoke_registered_tool(user.id, name, _adapt_mcp_args(name, args))
            db.expire_all()
        if isinstance(result, dict) and result.get("ok") is False:
            return result
        full = result if isinstance(result, dict) else {"result": result}
        if not truncate_result:
            return full
        return _truncate(full)
    except KeyError:
        return {"ok": False, "error": f"Unknown tool: {name}", "error_code": "UNKNOWN_TOOL"}
    except Exception as exc:  # noqa: BLE001
        return _err(exc)


def _DISPATCH_build() -> dict[str, Callable[[Session, User, dict[str, Any]], Any]]:
    def get_items(db: Session, user: User, a: dict[str, Any]) -> Any:
        return {
            "items": services.get_items(
                db,
                user,
                include_closed=bool(a.get("include_closed")),
                query=a.get("query"),
            )
        }

    def get_categories(db: Session, user: User, a: dict[str, Any]) -> Any:
        return {"categories": services.get_categories(db, user)}

    def get_counterparties(db: Session, user: User, a: dict[str, Any]) -> Any:
        return {
            "counterparties": services.get_counterparties(
                db, user, query=a.get("query"), limit=int(a.get("limit") or 50)
            )
        }

    def get_counterparty(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_counterparty(db, user, int(a["counterparty_id"]))

    def get_item(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_item(db, user, int(a["item_id"]))

    def get_category(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_category(db, user, int(a["category_id"]))

    def get_goals(db: Session, user: User, a: dict[str, Any]) -> Any:
        return {"goals": services.get_goals(db, user, include_deleted=bool(a.get("include_deleted")))}

    def get_goal(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_goal(db, user, int(a["goal_id"]))

    def get_plans(db: Session, user: User, a: dict[str, Any]) -> Any:
        return {
            "plans": services.get_plans(
                db,
                user,
                include_deleted=bool(a.get("include_deleted")),
            )
        }

    def get_plan_snapshots(db: Session, user: User, a: dict[str, Any]) -> Any:
        limit = a.get("limit")
        return {
            "snapshots": services.get_plan_snapshots(
                db,
                user,
                reason=a.get("reason"),
                limit=int(limit) if limit is not None else 50,
            )
        }

    def get_plan_snapshot(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_plan_snapshot_mcp(db, user, int(a["snapshot_id"]))

    def delete_plan_snapshot(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_plan_snapshot_mcp(db, user, int(a["snapshot_id"]))

    def get_plan(db: Session, user: User, a: dict[str, Any]) -> Any:
        return {"ok": True, "plan": services.get_plan(db, user, int(a["plan_id"]))}

    def create_plan_with_transactions(db: Session, user: User, a: dict[str, Any]) -> Any:
        txs = [_normalize_tx_payload(x) for x in (a.get("transactions") or [])]
        return services.create_plan_with_transactions_mcp(
            db,
            user,
            a.get("plan") or {},
            txs,
        )

    def create_plan(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_plan_mcp(db, user, a.get("payload") or a)

    def update_plan(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_plan_mcp(db, user, int(a["plan_id"]), a.get("payload") or {})

    def delete_plan(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_plan_mcp(
            db,
            user,
            int(a["plan_id"]),
            soft_delete_planned=bool(a.get("soft_delete_planned", True)),
        )

    def attach_transactions_to_plan(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.attach_transactions_to_plan_mcp(
            db,
            user,
            int(a["plan_id"]),
            list(a.get("transaction_ids") or []),
        )

    def get_conversation_summary(db: Session, user: User, a: dict[str, Any]) -> Any:
        from ai_chat import memory as ai_memory

        _ = a
        thread = ai_memory.get_or_create_primary_thread(db, user)
        return ai_memory.get_conversation_summary(db, user, thread)

    def get_user_memory(db: Session, user: User, a: dict[str, Any]) -> Any:
        from ai_chat import memory as ai_memory

        key = a.get("key")
        return ai_memory.get_user_memory(
            db, user, key=str(key).strip() if key else None
        )

    def update_user_memory(db: Session, user: User, a: dict[str, Any]) -> Any:
        from ai_chat import memory as ai_memory

        merge = a.get("merge")
        return ai_memory.update_user_memory(
            db,
            user,
            str(a.get("key") or ""),
            a.get("value"),
            merge=True if merge is None else bool(merge),
        )

    def list_chat_actions(db: Session, user: User, a: dict[str, Any]) -> Any:
        thread_id = a.get("thread_id")
        return journal.list_chat_actions(
            db,
            user,
            thread_id=int(thread_id) if thread_id is not None else None,
            tool_name=a.get("tool_name"),
            query=a.get("query"),
            date_from=a.get("date_from"),
            date_to=a.get("date_to"),
            include_rolled_back=bool(a.get("include_rolled_back")),
            only_reversible=bool(a.get("only_reversible")),
            limit=int(a.get("limit") or 30),
        )

    def rollback_chat_actions(db: Session, user: User, a: dict[str, Any]) -> Any:
        raw = a.get("action_ids") or []
        if not isinstance(raw, list):
            raw = [raw]
        return journal.rollback_chat_actions(db, user, raw)

    def set_plan_photo(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.set_plan_photo_mcp(
            db,
            user,
            int(a["plan_id"]),
            a.get("image_base64"),
            image_url=a.get("image_url"),
        )

    def get_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_transaction(db, user, int(a["transaction_id"]))

    def _parse_date(v: Any):
        if not v:
            return None
        from datetime import date

        if isinstance(v, date):
            return v
        return date.fromisoformat(str(v)[:10])

    def search_transactions(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.search_transactions(
            db,
            user,
            comment_query=a.get("comment_query"),
            date_from=_parse_date(a.get("date_from")),
            date_to=_parse_date(a.get("date_to")),
            item_ids=a.get("item_ids"),
            category_ids=a.get("category_ids"),
            counterparty_ids=a.get("counterparty_ids"),
            direction=a.get("direction"),
            status=a.get("status"),
            transaction_type=a.get("transaction_type"),
            sources=a.get("sources"),
            exclude_sources=a.get("exclude_sources"),
            include_deleted=bool(a.get("include_deleted")),
            deleted_only=bool(a.get("deleted_only")),
            limit=int(a.get("limit") or 30),
        )

    def get_transaction_stats(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_transaction_stats(
            db,
            user,
            comment_query=a.get("comment_query"),
            date_from=_parse_date(a.get("date_from")),
            date_to=_parse_date(a.get("date_to")),
            item_ids=a.get("item_ids"),
            category_ids=a.get("category_ids"),
            counterparty_ids=a.get("counterparty_ids"),
            direction=a.get("direction"),
            status=a.get("status"),
            transaction_type=a.get("transaction_type"),
            sources=a.get("sources"),
            exclude_sources=a.get("exclude_sources"),
            include_deleted=bool(a.get("include_deleted")),
            deleted_only=bool(a.get("deleted_only")),
        )

    def get_user_context(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_user_context(db, user)

    def set_accounting_start_date(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.set_accounting_start_date_mcp(
            db, user, str(a.get("accounting_start_date") or "")
        )

    def get_entity_image(db: Session, user: User, a: dict[str, Any]) -> Any:
        raw, _fmt, mime = services.get_entity_image_bytes(
            db, user, entity_type=str(a["entity_type"]), entity_id=int(a["entity_id"])
        )
        return {"ok": True, "has_image": True, "mime": mime, "size_bytes": len(raw)}

    def create_transactions(db: Session, user: User, a: dict[str, Any]) -> Any:
        txs = [_normalize_tx_payload(x) for x in (a.get("transactions") or [])]
        return services.create_transactions_batch(db, user, txs)

    def split_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.split_transaction_mcp(db, user, int(a["tx_id"]), a.get("parts") or [])

    def create_debt_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_debt_transaction_mcp(db, user, a.get("payload") or a)

    def create_they_paid_for_me(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_they_paid_for_me_mcp(db, user, a.get("payload") or a)

    def create_loan_repayment(db: Session, user: User, a: dict[str, Any]) -> Any:
        payload = a.get("payload") if isinstance(a.get("payload"), dict) else a
        raw_date = payload.get("transaction_date")
        if isinstance(raw_date, datetime):
            when = raw_date
        else:
            when = datetime.fromisoformat(str(raw_date))
        plan_raw = payload.get("plan_id")
        category_raw = payload.get("category_id")
        return services.create_loan_repayment_mcp(
            db,
            user,
            pay_from_item_id=int(payload["pay_from_item_id"]),
            liability_item_id=int(payload["liability_item_id"]),
            total_amount=int(payload["total_amount"]),
            interest_amount=int(payload["interest_amount"]),
            category_id=int(category_raw) if category_raw is not None else None,
            transaction_date=when,
            comment=payload.get("comment"),
            timezone=payload.get("timezone"),
            transaction_type=str(payload.get("transaction_type") or "ACTUAL"),
            plan_id=int(plan_raw) if plan_raw is not None else None,
            expense_related_item_id=(
                int(payload["expense_related_item_id"])
                if payload.get("expense_related_item_id") is not None
                else None
            ),
            expense_asset_link_type=payload.get("expense_asset_link_type"),
        )

    def confirm_transactions(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.confirm_transactions_batch(
            db,
            user,
            ids=a.get("ids"),
            status=a.get("status") or "CONFIRMED",
            filters=a.get("filters"),
            apply=bool(a.get("apply", True if a.get("ids") else False)),
        )

    def update_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_transaction_partial(db, user, int(a["tx_id"]), a.get("patch") or {})

    def link_actual_to_planned(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.link_actual_to_planned_mcp(
            db,
            user,
            actual_id=int(a["actual_id"]),
            planned_id=int(a["planned_id"]),
        )

    def unlink_actual_from_planned(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.unlink_actual_from_planned_mcp(
            db,
            user,
            actual_id=int(a["actual_id"]) if a.get("actual_id") is not None else None,
            planned_id=int(a["planned_id"]) if a.get("planned_id") is not None else None,
        )

    def skip_planned_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.skip_planned_transaction_mcp(
            db, user, planned_id=int(a["planned_id"])
        )

    def unskip_planned_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.unskip_planned_transaction_mcp(
            db, user, planned_id=int(a["planned_id"])
        )

    def update_transactions(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_transactions_batch(
            db,
            user,
            ids=a.get("ids"),
            filters=a.get("filters"),
            patch=a.get("patch") or {},
            apply=bool(a.get("apply", True if a.get("ids") else False)),
        )

    def delete_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_transactions_batch(db, user, ids=[int(a["tx_id"])], apply=True)

    def delete_transactions(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_transactions_batch(
            db,
            user,
            ids=a.get("ids"),
            filters=a.get("filters"),
            apply=bool(a.get("apply", True if a.get("ids") else False)),
        )

    def restore_transaction(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.restore_transaction_mcp(db, user, int(a["tx_id"]))

    def restore_transactions(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.restore_transactions_batch(
            db,
            user,
            ids=a.get("ids"),
            filters=a.get("filters"),
            apply=bool(a.get("apply", True if a.get("ids") else False)),
        )

    def create_counterparty(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_counterparty_mcp(db, user, a.get("payload") or a)

    def update_counterparty(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_counterparty_mcp(
            db, user, int(a["counterparty_id"]), a.get("payload") or {}
        )

    def delete_counterparty(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_counterparty_mcp(db, user, int(a["counterparty_id"]))

    def add_counterparty_synonyms(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.add_counterparty_synonyms_mcp(
            db, user, int(a["counterparty_id"]), a.get("add") or []
        )

    def create_category(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_category_mcp(db, user, a.get("payload") or a)

    def update_category(db: Session, user: User, a: dict[str, Any]) -> Any:
        payload = a.get("payload") or {}
        return services.update_category_mcp(
            db,
            user,
            int(a["category_id"]),
            scope=payload.get("scope", a.get("scope")),
            enabled=payload.get("enabled", a.get("enabled")),
            cascade_visibility=bool(
                payload.get("cascade_visibility", a.get("cascade_visibility", True))
            ),
            icon_name=payload.get("icon_name", a.get("icon_name")),
            synonyms=payload.get("synonyms", a.get("synonyms")),
            add_synonyms=payload.get("add_synonyms", a.get("add_synonyms")),
            photo_base64=payload.get("photo_base64", a.get("photo_base64")),
        )

    def delete_category(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_category_mcp(
            db, user, int(a["category_id"]), cascade=bool(a.get("cascade", True))
        )

    def create_goal(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_goal_mcp(db, user, a.get("payload") or a)

    def update_goal(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_goal_mcp(db, user, int(a["goal_id"]), a.get("payload") or {})

    def delete_goal(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_goal_mcp(db, user, int(a["goal_id"]))

    def create_item(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_item_mcp(db, user, a.get("payload") or a)

    def update_item(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_item_mcp(db, user, int(a["item_id"]), a.get("payload") or {})

    def set_item_actualization_frequency(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.set_item_actualization_frequency_mcp(
            db, user, int(a["item_id"]), str(a.get("frequency") or "")
        )

    def archive_item(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.archive_item_mcp(db, user, int(a["item_id"]))

    def close_item(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.close_item_mcp(db, user, int(a["item_id"]), a.get("payload") or {})

    def add_item_synonyms(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.add_item_synonyms_mcp(db, user, int(a["item_id"]), a.get("add") or [])

    def list_item_market_values(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.list_item_market_values_mcp(db, user, int(a["item_id"]))

    def create_item_market_value(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_item_market_value_mcp(
            db, user, int(a["item_id"]), a.get("payload") or a
        )

    def update_item_market_value(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_item_market_value_mcp(
            db,
            user,
            int(a["item_id"]),
            int(a["market_value_id"]),
            a.get("payload") or {},
        )

    def delete_item_market_value(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_item_market_value_mcp(
            db, user, int(a["item_id"]), int(a["market_value_id"])
        )

    def get_item_cost_history(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.get_item_cost_history_mcp(
            db,
            user,
            int(a["item_id"]),
            date_from=a.get("date_from"),
            date_to=a.get("date_to"),
        )

    def list_balance_checkpoints(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.list_item_balance_checkpoints_mcp(db, user, int(a["item_id"]))

    def create_balance_checkpoint(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.create_balance_checkpoint_mcp(
            db, user, int(a["item_id"]), a.get("payload") or a
        )

    def update_balance_checkpoint(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.update_balance_checkpoint_mcp(
            db,
            user,
            int(a["item_id"]),
            int(a["checkpoint_id"]),
            a.get("payload") or {},
        )

    def delete_balance_checkpoint(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.delete_balance_checkpoint_mcp(
            db, user, int(a["item_id"]), int(a["checkpoint_id"])
        )

    def set_counterparty_logo(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.set_counterparty_logo_mcp(
            db,
            user,
            int(a["counterparty_id"]),
            image_base64=a.get("image_base64"),
            image_url=a.get("image_url"),
        )

    def set_counterparty_photo(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.set_counterparty_photo_mcp(
            db,
            user,
            int(a["counterparty_id"]),
            image_base64=a.get("image_base64"),
            image_url=a.get("image_url"),
        )

    def set_category_photo(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.set_category_photo_mcp(
            db,
            user,
            int(a["category_id"]),
            image_base64=a.get("image_base64"),
            image_url=a.get("image_url"),
        )

    def set_item_photo(db: Session, user: User, a: dict[str, Any]) -> Any:
        return services.set_item_photo_mcp(
            db,
            user,
            int(a["item_id"]),
            image_base64=a.get("image_base64"),
            image_url=a.get("image_url"),
        )

    return {
        "get_items": get_items,
        "get_categories": get_categories,
        "get_counterparties": get_counterparties,
        "get_counterparty": get_counterparty,
        "get_item": get_item,
        "get_category": get_category,
        "get_goals": get_goals,
        "get_goal": get_goal,
        "get_plans": get_plans,
        "get_plan_snapshots": get_plan_snapshots,
        "get_plan_snapshot": get_plan_snapshot,
        "delete_plan_snapshot": delete_plan_snapshot,
        "get_plan": get_plan,
        "create_plan_with_transactions": create_plan_with_transactions,
        "create_plan": create_plan,
        "update_plan": update_plan,
        "delete_plan": delete_plan,
        "attach_transactions_to_plan": attach_transactions_to_plan,
        "get_transaction": get_transaction,
        "search_transactions": search_transactions,
        "get_transaction_stats": get_transaction_stats,
        "get_user_context": get_user_context,
        "set_accounting_start_date": set_accounting_start_date,
        "get_entity_image": get_entity_image,
        "create_transactions": create_transactions,
        "split_transaction": split_transaction,
        "create_debt_transaction": create_debt_transaction,
        "create_they_paid_for_me": create_they_paid_for_me,
        "create_loan_repayment": create_loan_repayment,
        "confirm_transactions": confirm_transactions,
        "update_transaction": update_transaction,
        "link_actual_to_planned": link_actual_to_planned,
        "unlink_actual_from_planned": unlink_actual_from_planned,
        "skip_planned_transaction": skip_planned_transaction,
        "unskip_planned_transaction": unskip_planned_transaction,
        "update_transactions": update_transactions,
        "delete_transaction": delete_transaction,
        "delete_transactions": delete_transactions,
        "restore_transaction": restore_transaction,
        "restore_transactions": restore_transactions,
        "create_counterparty": create_counterparty,
        "update_counterparty": update_counterparty,
        "delete_counterparty": delete_counterparty,
        "add_counterparty_synonyms": add_counterparty_synonyms,
        "create_category": create_category,
        "update_category": update_category,
        "delete_category": delete_category,
        "create_goal": create_goal,
        "update_goal": update_goal,
        "delete_goal": delete_goal,
        "create_item": create_item,
        "update_item": update_item,
        "set_item_actualization_frequency": set_item_actualization_frequency,
        "archive_item": archive_item,
        "close_item": close_item,
        "add_item_synonyms": add_item_synonyms,
        "list_item_market_values": list_item_market_values,
        "create_item_market_value": create_item_market_value,
        "update_item_market_value": update_item_market_value,
        "delete_item_market_value": delete_item_market_value,
        "get_item_cost_history": get_item_cost_history,
        "list_balance_checkpoints": list_balance_checkpoints,
        "create_balance_checkpoint": create_balance_checkpoint,
        "update_balance_checkpoint": update_balance_checkpoint,
        "delete_balance_checkpoint": delete_balance_checkpoint,
        "set_counterparty_logo": set_counterparty_logo,
        "set_counterparty_photo": set_counterparty_photo,
        "set_category_photo": set_category_photo,
        "set_item_photo": set_item_photo,
        "set_plan_photo": set_plan_photo,
        "get_conversation_summary": get_conversation_summary,
        "get_user_memory": get_user_memory,
        "update_user_memory": update_user_memory,
        "list_chat_actions": list_chat_actions,
        "rollback_chat_actions": rollback_chat_actions,
    }


_DISPATCH = _DISPATCH_build()
