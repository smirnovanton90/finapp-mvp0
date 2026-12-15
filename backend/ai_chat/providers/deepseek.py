"""DeepSeek OpenAI-compatible chat completions + Search/Fetch client."""

from __future__ import annotations

import json
import logging
from typing import Any

import httpx

from config import settings

logger = logging.getLogger(__name__)

DEFAULT_MODELS = ("deepseek-chat", "deepseek-reasoner", "deepseek-flash")

# Thinking mode is on by default. Requests with `tools` must replay
# reasoning_content on every earlier assistant message. Rows saved before
# that column existed have none; a short stand-in keeps the transcript valid.
LEGACY_REASONING_PLACEHOLDER = "Продолжаю по уже полученным данным."

# Server-side deepseek_web_search cannot be mixed with function tools yet.
# Agents use these standalone Search/Fetch endpoints instead.
MAX_FETCH_CONTENT_CHARS = 14_000


def resolve_base_url(base_url: str | None) -> str:
    raw = (base_url or settings.deepseek_default_base_url or "https://api.deepseek.com").rstrip("/")
    if raw.endswith("/v1"):
        return raw
    return f"{raw}/v1"


def _auth_headers(api_key: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }


def _raise_for_status(resp: httpx.Response, *, label: str) -> None:
    if resp.status_code < 400:
        return
    detail = (resp.text or "")[:800]
    raise RuntimeError(f"DeepSeek {label} {resp.status_code}: {detail}")


def _is_history_replay_error(detail: str) -> bool:
    text = (detail or "").lower()
    return (
        "tool_calls" in text
        or "reasoning_content" in text
        or "role 'tool'" in text
        or 'role "tool"' in text
    )


def _normalize_tool_calls(raw: Any) -> list[dict[str, Any]]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return []
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for i, tc in enumerate(raw):
        if not isinstance(tc, dict):
            continue
        fn = tc.get("function") if isinstance(tc.get("function"), dict) else {}
        name = fn.get("name")
        if not isinstance(name, str) or not name.strip():
            continue
        call_id = tc.get("id")
        if not isinstance(call_id, str) or not call_id.strip() or call_id in {item["id"] for item in out}:
            continue
        args = fn.get("arguments")
        if isinstance(args, str):
            args_text = args
        else:
            args_text = json.dumps(args if args is not None else {}, ensure_ascii=False)
        index = tc.get("index")
        out.append(
            {
                "id": call_id,
                "type": "function",
                "index": index if isinstance(index, int) else i,
                "function": {"name": name, "arguments": args_text},
            }
        )
    return out


def _reasoning_text(msg: dict[str, Any]) -> str:
    raw = msg.get("reasoning_content")
    if isinstance(raw, str) and raw.strip():
        return raw
    return LEGACY_REASONING_PLACEHOLDER


def _tool_content(msg: dict[str, Any]) -> str:
    content = msg.get("content")
    if isinstance(content, str):
        return content
    if content is None:
        return ""
    return json.dumps(content, ensure_ascii=False, default=str)


def _assistant_visible_text(msg: dict[str, Any]) -> str | None:
    content = msg.get("content")
    if isinstance(content, str) and content.strip():
        return content
    return None


def prepare_messages_for_tool_request(
    messages: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Make a DeepSeek tools request accept the transcript.

    Tool results must sit immediately after an assistant message whose
    tool_calls list the same ids. Thinking mode also requires
    reasoning_content on every assistant message in that request.
    """
    out: list[dict[str, Any]] = []
    dropped_tools = 0
    filled_reasoning = 0
    i = 0
    while i < len(messages):
        msg = messages[i]
        if not isinstance(msg, dict):
            i += 1
            continue
        role = msg.get("role")
        if role == "tool":
            dropped_tools += 1
            i += 1
            continue
        if role != "assistant":
            out.append(msg)
            i += 1
            continue

        calls = _normalize_tool_calls(msg.get("tool_calls"))
        reasoning = _reasoning_text(msg)
        if not (isinstance(msg.get("reasoning_content"), str) and msg["reasoning_content"].strip()):
            filled_reasoning += 1

        if not calls:
            text = msg.get("content")
            item: dict[str, Any] = {
                "role": "assistant",
                "content": text if isinstance(text, str) else (text or ""),
                "reasoning_content": reasoning,
            }
            out.append(item)
            i += 1
            continue

        j = i + 1
        tools: list[dict[str, Any]] = []
        while j < len(messages) and isinstance(messages[j], dict) and messages[j].get("role") == "tool":
            tools.append(messages[j])
            j += 1
        by_id: dict[str, dict[str, Any]] = {}
        for tool in tools:
            tool_id = tool.get("tool_call_id")
            if isinstance(tool_id, str) and tool_id and tool_id not in by_id:
                by_id[tool_id] = tool
        expected = [call["id"] for call in calls]
        if any(call_id not in by_id for call_id in expected):
            dropped_tools += len(tools)
            text = _assistant_visible_text(msg)
            if text:
                out.append(
                    {
                        "role": "assistant",
                        "content": text,
                        "reasoning_content": reasoning,
                    }
                )
            i = j
            continue

        content = msg.get("content")
        out.append(
            {
                "role": "assistant",
                "content": content if isinstance(content, str) else content,
                "reasoning_content": reasoning,
                "tool_calls": calls,
            }
        )
        for call_id in expected:
            out.append(
                {
                    "role": "tool",
                    "tool_call_id": call_id,
                    "content": _tool_content(by_id[call_id]),
                }
            )
        i = j

    if dropped_tools or filled_reasoning:
        logger.info(
            "deepseek history repaired dropped_tool_msgs=%s filled_reasoning=%s",
            dropped_tools,
            filled_reasoning,
        )
    return out


def _without_reasoning(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cleaned: list[dict[str, Any]] = []
    for msg in messages:
        if not isinstance(msg, dict) or "reasoning_content" not in msg:
            cleaned.append(msg)
            continue
        cleaned.append({k: v for k, v in msg.items() if k != "reasoning_content"})
    return cleaned


def drop_tool_transcript(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep user/assistant text and drop tool-call pairs that DeepSeek rejected."""
    out: list[dict[str, Any]] = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        role = msg.get("role")
        if role == "tool":
            continue
        if role == "assistant":
            text = _assistant_visible_text(msg)
            if text:
                out.append(
                    {
                        "role": "assistant",
                        "content": text,
                        "reasoning_content": _reasoning_text(msg),
                    }
                )
            continue
        item = {k: v for k, v in msg.items() if k != "reasoning_content"}
        out.append(item)
    return out


def _post_chat(
    client: httpx.Client,
    *,
    url: str,
    api_key: str,
    model: str,
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None,
    tool_choice: str | dict[str, Any] | None,
    thinking: dict[str, Any] | None,
) -> httpx.Response:
    body: dict[str, Any] = {
        "model": model or "deepseek-chat",
        "messages": messages,
        "temperature": 0.2,
    }
    if thinking:
        body["thinking"] = thinking
    if tools:
        body["tools"] = tools
        body["tool_choice"] = tool_choice if tool_choice is not None else "auto"
    return client.post(url, headers=_auth_headers(api_key), json=body)


def chat_completions(
    *,
    api_key: str,
    model: str,
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
    tool_choice: str | dict[str, Any] | None = None,
    base_url: str | None = None,
    timeout_s: float = 120.0,
) -> dict[str, Any]:
    url = f"{resolve_base_url(base_url)}/chat/completions"
    attempts: list[tuple[list[dict[str, Any]], dict[str, Any] | None]] = []
    if tools:
        attempts.append((prepare_messages_for_tool_request(messages), None))
        attempts.append((drop_tool_transcript(messages), None))
        attempts.append(
            (_without_reasoning(drop_tool_transcript(messages)), {"type": "disabled"})
        )
    else:
        attempts.append((messages, None))

    with httpx.Client(timeout=timeout_s) as client:
        last_detail = ""
        for index, (outbound, thinking) in enumerate(attempts):
            resp = _post_chat(
                client,
                url=url,
                api_key=api_key,
                model=model,
                messages=outbound,
                tools=tools,
                tool_choice=tool_choice,
                thinking=thinking,
            )
            if resp.status_code < 400:
                if index:
                    logger.warning(
                        "deepseek chat recovered on attempt %s thinking=%s",
                        index + 1,
                        thinking,
                    )
                return resp.json()
            last_detail = (resp.text or "")[:800]
            if not tools or not _is_history_replay_error(last_detail) or index == len(attempts) - 1:
                raise RuntimeError(f"DeepSeek API {resp.status_code}: {last_detail}")
            logger.warning(
                "deepseek rejected tool history (%s), retrying",
                resp.status_code,
            )
    raise RuntimeError(f"DeepSeek API 400: {last_detail}")


def web_search(
    *,
    api_key: str,
    query: str,
    count: int = 8,
    need_content: bool = False,
    ori_question: str | None = None,
    base_url: str | None = None,
    timeout_s: float = 45.0,
) -> dict[str, Any]:
    """POST /v1/tools/search — live web results for agent tools."""
    q = (query or "").strip()
    if not q:
        raise RuntimeError("Пустой поисковый запрос")
    if len(q) > 128:
        q = q[:128]
    n = max(1, min(int(count or 8), 20))
    body: dict[str, Any] = {
        "query": q,
        "count": n,
        "need_content": bool(need_content),
    }
    ori = (ori_question or "").strip()
    if ori:
        body["ori_question"] = ori[:128]

    url = f"{resolve_base_url(base_url)}/tools/search"
    with httpx.Client(timeout=timeout_s) as client:
        resp = client.post(url, headers=_auth_headers(api_key), json=body)
        _raise_for_status(resp, label="Search")
        data = resp.json()

    raw_results = data.get("results") if isinstance(data, dict) else None
    results: list[dict[str, Any]] = []
    for item in raw_results or []:
        if not isinstance(item, dict):
            continue
        content = str(item.get("content") or "")
        if len(content) > MAX_FETCH_CONTENT_CHARS:
            content = content[:MAX_FETCH_CONTENT_CHARS] + "\n…[обрезано]"
        results.append(
            {
                "title": item.get("title"),
                "url": item.get("url"),
                "snippet": item.get("snippet"),
                "summary": item.get("summary"),
                "content": content if need_content else "",
                "site_name": item.get("site_name"),
                "date": item.get("date"),
                "authority": item.get("authority"),
                "rerank_score": item.get("rerank_score"),
            }
        )
    return {
        "ok": True,
        "provider": "deepseek",
        "query": q,
        "count": len(results),
        "results": results,
    }


def web_fetch(
    *,
    api_key: str,
    page_url: str,
    base_url: str | None = None,
    timeout_s: float = 60.0,
) -> dict[str, Any]:
    """POST /v1/tools/fetch — page content as Markdown for agent tools."""
    target = (page_url or "").strip()
    if not target:
        raise RuntimeError("Пустой URL")
    if len(target) > 8192:
        raise RuntimeError("URL слишком длинный")
    lower = target.lower()
    if not (lower.startswith("http://") or lower.startswith("https://")):
        raise RuntimeError("URL должен начинаться с http:// или https://")

    url = f"{resolve_base_url(base_url)}/tools/fetch"
    with httpx.Client(timeout=timeout_s) as client:
        resp = client.post(
            url,
            headers=_auth_headers(api_key),
            json={"url": target},
        )
        _raise_for_status(resp, label="Fetch")
        data = resp.json()

    title = str((data or {}).get("title") or "")
    content = str((data or {}).get("content") or "")
    truncated = False
    if len(content) > MAX_FETCH_CONTENT_CHARS:
        content = content[:MAX_FETCH_CONTENT_CHARS] + "\n…[обрезано]"
        truncated = True
    return {
        "ok": True,
        "url": target,
        "title": title,
        "content": content,
        "truncated": truncated,
    }


def probe_key(api_key: str, *, base_url: str | None = None) -> None:
    """Lightweight validation: models list or tiny completion."""
    base = resolve_base_url(base_url)
    with httpx.Client(timeout=30.0) as client:
        resp = client.get(
            f"{base}/models",
            headers={"Authorization": f"Bearer {api_key}"},
        )
        if resp.status_code < 400:
            return
        # Some keys only allow chat; try a tiny completion.
        chat_completions(
            api_key=api_key,
            model="deepseek-chat",
            messages=[{"role": "user", "content": "ping"}],
            base_url=base_url,
            timeout_s=30.0,
        )
