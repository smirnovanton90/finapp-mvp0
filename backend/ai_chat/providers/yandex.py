"""Yandex AI Studio OpenAI-compatible chat completions client."""

from __future__ import annotations

import json
from typing import Any

import httpx

from config import settings

DEFAULT_BASE_URL = "https://ai.api.cloud.yandex.net"
FALLBACK_BASE_URLS = (
    "https://ai.api.cloud.yandex.net",
    "https://llm.api.cloud.yandex.net",
)

# Короткие id моделей Model Gallery; URI собирается как gpt://{folder_id}/{id}
DEFAULT_MODELS = (
    "yandexgpt/latest",
    "yandexgpt-lite/latest",
    "qwen3-235b-a22b-fp8/latest",
    "gpt-oss-120b/latest",
    "gpt-oss-20b/latest",
    "qwen3.5-35b/latest",
    "deepseek-v4.1-flash/latest",
)

VISION_MODELS = (
    "qwen3.5-35b/latest",
    "qwen3.6-35b-a3b/latest",
    "deepseek-v4.1-flash/latest",
)

DEFAULT_VISION_MODEL = "qwen3.5-35b/latest"


def resolve_base_url(base_url: str | None) -> str:
    raw = (
        base_url
        or settings.yandex_ai_default_base_url
        or DEFAULT_BASE_URL
    ).rstrip("/")
    if raw.endswith("/v1"):
        return raw
    return f"{raw}/v1"


def _candidate_bases(base_url: str | None) -> list[str]:
    primary = resolve_base_url(base_url)
    out = [primary]
    for raw in FALLBACK_BASE_URLS:
        alt = resolve_base_url(raw)
        if alt not in out:
            out.append(alt)
    return out


def resolve_model_uri(model: str, folder_id: str) -> str:
    m = (model or "").strip()
    folder = (folder_id or "").strip()
    if not m:
        m = "yandexgpt/latest"
    if m.startswith("gpt://") or m.startswith("ds://"):
        return m
    if not folder:
        raise RuntimeError("Для Yandex AI Studio нужен Folder ID")
    m = m.lstrip("/")
    return f"gpt://{folder}/{m}"


def _model_uri_candidates(model: str, folder_id: str) -> list[str]:
    """Несколько форм model id — у AI Studio встречаются оба варианта."""
    primary = resolve_model_uri(model, folder_id)
    out = [primary]
    # gpt://folder/yandexgpt/latest → gpt://folder/yandexgpt
    if primary.endswith("/latest"):
        trimmed = primary[: -len("/latest")]
        if trimmed not in out:
            out.append(trimmed)
    # короткий id без gpt:// (если x-folder-id уже передан)
    short = (model or "").strip().lstrip("/")
    if short and not short.startswith(("gpt://", "ds://")) and short not in out:
        out.append(short)
        if short.endswith("/latest"):
            short2 = short[: -len("/latest")]
            if short2 and short2 not in out:
                out.append(short2)
    return out


def is_vision_model(model: str) -> bool:
    m = (model or "").strip().lower()
    if m.startswith("gpt://"):
        parts = m.split("/", 3)
        m = parts[3] if len(parts) > 3 else m
    return any(m == v or m.startswith(v.rstrip("/latest")) for v in VISION_MODELS)


def _auth_headers(api_key: str, folder_id: str, *, scheme: str) -> dict[str, str]:
    key = api_key.strip()
    folder = folder_id.strip()
    if scheme == "api-key":
        auth = f"Api-Key {key}"
    else:
        auth = f"Bearer {key}"
    return {
        "Authorization": auth,
        "Content-Type": "application/json",
        "x-folder-id": folder,
    }


def _format_api_error(status: int, body: str) -> str:
    text = (body or "").strip()
    message = text
    try:
        data = json.loads(text)
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict) and err.get("message"):
                message = str(err["message"])
            elif data.get("message"):
                message = str(data["message"])
            elif data.get("detail"):
                message = str(data["detail"])
    except Exception:  # noqa: BLE001
        pass
    message = message[:400] or "без текста ответа"
    if status == 401 or status == 403:
        return (
            f"Ошибка авторизации ({status}): {message}. "
            "Проверьте API-ключ AI Studio и область yc.ai.foundationModels.execute."
        )
    if status == 404:
        return (
            f"Модель или эндпоинт не найдены (404): {message}. "
            "Проверьте Folder ID и имя модели (например yandexgpt/latest)."
        )
    return f"HTTP {status}: {message}"


def chat_completions(
    *,
    api_key: str,
    folder_id: str,
    model: str,
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
    base_url: str | None = None,
    timeout_s: float = 180.0,
) -> dict[str, Any]:
    folder = folder_id.strip()
    if not folder:
        raise RuntimeError("Для Yandex AI Studio нужен Folder ID")

    last_error = "неизвестная ошибка"
    with httpx.Client(timeout=timeout_s) as client:
        for base in _candidate_bases(base_url):
            url = f"{base}/chat/completions"
            for model_uri in _model_uri_candidates(model, folder):
                body: dict[str, Any] = {
                    "model": model_uri,
                    "messages": messages,
                    "temperature": 0.2,
                }
                if tools:
                    body["tools"] = tools
                    body["tool_choice"] = "auto"

                # Канонично для Yandex Cloud — Api-Key; Bearer тоже встречается в OpenAI SDK.
                for scheme in ("api-key", "bearer"):
                    resp = client.post(
                        url,
                        headers=_auth_headers(api_key, folder, scheme=scheme),
                        json=body,
                    )
                    if resp.status_code < 400:
                        return resp.json()
                    last_error = _format_api_error(resp.status_code, resp.text)
                    # При 401/403 нет смысла крутить варианты model на том же ключе/схеме.
                    if resp.status_code in (401, 403):
                        break
                if "авторизации" in last_error:
                    # смена host ещё может помочь, model — нет
                    continue

    raise RuntimeError(f"Yandex AI Studio: {last_error}")


def probe_key(
    api_key: str,
    *,
    folder_id: str,
    base_url: str | None = None,
    model: str | None = None,
) -> None:
    """Проверка ключа и folder_id через короткий chat (не /models — нужен отдельный scope)."""
    folder = (folder_id or "").strip()
    if not folder:
        raise RuntimeError("Укажите Folder ID каталога Yandex Cloud")
    if len(folder) < 6:
        raise RuntimeError("Folder ID выглядит некорректно")
    key = (api_key or "").strip()
    if len(key) < 8:
        raise RuntimeError("API-ключ слишком короткий")

    try:
        chat_completions(
            api_key=key,
            folder_id=folder,
            model=model or "yandexgpt-lite/latest",
            messages=[{"role": "user", "content": "ping"}],
            base_url=base_url,
            timeout_s=45.0,
        )
    except RuntimeError as exc:
        raise RuntimeError(str(exc)) from exc
