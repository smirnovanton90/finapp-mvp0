"""DeepSeek OpenAI-compatible chat completions + Search/Fetch client."""

from __future__ import annotations

from typing import Any

import httpx

from config import settings

DEFAULT_MODELS = ("deepseek-chat", "deepseek-reasoner", "deepseek-flash")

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
    body: dict[str, Any] = {
        "model": model or "deepseek-chat",
        "messages": messages,
        "temperature": 0.2,
    }
    if tools:
        body["tools"] = tools
        body["tool_choice"] = tool_choice if tool_choice is not None else "auto"

    with httpx.Client(timeout=timeout_s) as client:
        resp = client.post(
            url,
            headers=_auth_headers(api_key),
            json=body,
        )
        _raise_for_status(resp, label="API")
        return resp.json()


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
