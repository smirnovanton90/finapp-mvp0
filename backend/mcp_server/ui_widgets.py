"""MCP Apps / ChatGPT skybridge UI resources."""

from __future__ import annotations

from pathlib import Path

from mcp.server.fastmcp import FastMCP

UI_DIR = Path(__file__).resolve().parent / "ui"
# Bump URI version when HTML/MIME contract changes so ChatGPT does not keep a stale cache.
UI_MIME_TYPE = "text/html+skybridge"

COUNTERPARTY_CARD_URI = "ui://finatic/counterparty-card.v4.html"
ITEM_CARD_URI = "ui://finatic/item-card.v1.html"
GOAL_CARD_URI = "ui://finatic/goal-card.v1.html"
CATEGORY_CARD_URI = "ui://finatic/category-card.v1.html"
TRANSACTION_CARD_URI = "ui://finatic/transaction-card.v3.html"


def _read_ui(name: str) -> str:
    return (UI_DIR / name).read_text(encoding="utf-8")


def widget_meta(
    uri: str,
    *,
    invoking: str = "Открываю карточку…",
    invoked: str = "Карточка готова",
) -> dict:
    return {
        "ui": {"resourceUri": uri, "prefersBorder": True},
        "openai/outputTemplate": uri,
        "openai/widgetAccessible": True,
        "openai/toolInvocation/invoking": invoking,
        "openai/toolInvocation/invoked": invoked,
    }


def counterparty_widget_meta() -> dict:
    return widget_meta(COUNTERPARTY_CARD_URI)


def item_widget_meta() -> dict:
    return widget_meta(ITEM_CARD_URI)


def goal_widget_meta() -> dict:
    return widget_meta(GOAL_CARD_URI)


def category_widget_meta() -> dict:
    return widget_meta(CATEGORY_CARD_URI)


def transaction_widget_meta() -> dict:
    return widget_meta(TRANSACTION_CARD_URI)


def register_ui_widgets(mcp: FastMCP) -> None:
    specs = [
        (
            COUNTERPARTY_CARD_URI,
            "Finatic counterparty card",
            "Карточка контрагента",
            "ChatGPT widget: counterparty details with photo/logo thumbnail.",
            "counterparty-card.html",
            counterparty_widget_meta(),
        ),
        (
            ITEM_CARD_URI,
            "Finatic item card",
            "Карточка актива / счёта",
            "ChatGPT widget: asset, account or liability card.",
            "item-card.html",
            item_widget_meta(),
        ),
        (
            GOAL_CARD_URI,
            "Finatic budget card",
            "Карточка бюджета",
            "ChatGPT widget: budget progress card.",
            "goal-card.html",
            goal_widget_meta(),
        ),
        (
            CATEGORY_CARD_URI,
            "Finatic category card",
            "Карточка категории",
            "ChatGPT widget: category card with icon and synonyms.",
            "category-card.html",
            category_widget_meta(),
        ),
        (
            TRANSACTION_CARD_URI,
            "Finatic transaction card",
            "Карточка транзакции",
            "ChatGPT widget: transaction card (mobile layout).",
            "transaction-card.html",
            transaction_widget_meta(),
        ),
    ]

    for uri, name, title, description, filename, meta in specs:

        def _make(
            resource_uri: str,
            resource_name: str,
            resource_title: str,
            resource_description: str,
            file_name: str,
            resource_meta: dict,
        ):
            @mcp.resource(
                resource_uri,
                name=resource_name,
                title=resource_title,
                description=resource_description,
                mime_type=UI_MIME_TYPE,
                meta=resource_meta,
            )
            def _resource() -> str:
                return _read_ui(file_name)

            return _resource

        _make(uri, name, title, description, filename, meta)
