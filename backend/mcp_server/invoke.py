"""In-process вызов тех же MCP-инструментов, что видят внешние агенты."""

from __future__ import annotations

import asyncio
import inspect
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Iterator

_acting_user_id: ContextVar[int | None] = ContextVar("mcp_acting_user_id", default=None)

# Карточки с картинками по умолчанию нужны внешнему MCP. Внутренний чат просит их явно.
_CARD_TOOLS = frozenset(
    {"get_counterparty", "get_item", "get_category", "get_goal", "get_transaction"}
)


def current_acting_user_id() -> int | None:
    return _acting_user_id.get()


@contextmanager
def acting_as(user_id: int) -> Iterator[None]:
    token = _acting_user_id.set(int(user_id))
    try:
        yield
    finally:
        _acting_user_id.reset(token)


def _run_awaitable(value: Any) -> Any:
    if not inspect.isawaitable(value):
        return value
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(value)

    result: dict[str, Any] = {}

    def _runner() -> None:
        result["value"] = asyncio.run(value)

    import threading

    thread = threading.Thread(target=_runner, daemon=True)
    thread.start()
    thread.join()
    if "value" not in result:
        raise RuntimeError("MCP tool call did not return a result")
    return result["value"]


def registered_mcp_tools() -> list[Any]:
    from mcp_server.server import create_mcp

    return create_mcp()._tool_manager.list_tools()


def registered_mcp_tool_names() -> set[str]:
    return {tool.name for tool in registered_mcp_tools()}


def invoke_registered_tool(user_id: int, name: str, arguments: dict[str, Any] | None) -> Any:
    """Вызвать зарегистрированный MCP-инструмент от имени пользователя."""
    from mcp_server.server import create_mcp

    mcp = create_mcp()
    tool = mcp._tool_manager.get_tool(name)
    if tool is None:
        raise KeyError(name)

    args = dict(arguments or {})
    if name in _CARD_TOOLS and "include_image" not in args:
        args["include_image"] = False

    with acting_as(user_id):
        result = tool.fn_metadata.call_fn_with_arg_validation(
            tool.fn,
            tool.is_async,
            args,
            None,
        )
        result = _run_awaitable(result)

    if isinstance(result, list):
        for item in result:
            if isinstance(item, dict):
                return item
        return {"ok": True, "result": result}
    return result
