"""DeepSeek OpenAI-compatible chat completions client."""

from __future__ import annotations

from typing import Any

import httpx

from config import settings

DEFAULT_MODELS = ("deepseek-chat", "deepseek-reasoner", "deepseek-flash")


def resolve_base_url(base_url: str | None) -> str:
    raw = (base_url or settings.deepseek_default_base_url or "https://api.deepseek.com").rstrip("/")
    if raw.endswith("/v1"):
        return raw
    return f"{raw}/v1"


def chat_completions(
    *,
    api_key: str,
    model: str,
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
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
        body["tool_choice"] = "auto"

    with httpx.Client(timeout=timeout_s) as client:
        resp = client.post(
            url,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=body,
        )
        if resp.status_code >= 400:
            detail = resp.text[:800]
            raise RuntimeError(f"DeepSeek API {resp.status_code}: {detail}")
        return resp.json()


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
