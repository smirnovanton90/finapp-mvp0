"""Reuse MCP Apps HTML widgets inside in-app AI chat."""

from __future__ import annotations

import base64
import io
from typing import Any

from sqlalchemy.orm import Session

from mcp_server import services
from mcp_server.ui_widgets import UI_DIR, _read_ui
from models import User

TOOL_TO_WIDGET: dict[str, tuple[str, str]] = {
    # tool_name -> (kind, html filename)
    "get_counterparty": ("counterparty", "counterparty-card.html"),
    "get_item": ("item", "item-card.html"),
    "get_category": ("category", "category-card.html"),
    "get_goal": ("goal", "goal-card.html"),
    "get_transaction": ("transaction", "transaction-card.html"),
}

IMAGE_KEYS = (
    "photo_data_url",
    "logo_data_url",
    "category_icon_data_url",
    "primary_item_icon_data_url",
    "counterparty_item_icon_data_url",
    "counterparty_icon_data_url",
)


def widget_kinds() -> list[str]:
    return sorted({kind for kind, _ in TOOL_TO_WIDGET.values()})


def read_widget_html(kind: str) -> str | None:
    for widget_kind, filename in TOOL_TO_WIDGET.values():
        if widget_kind == kind:
            path = UI_DIR / filename
            if path.is_file():
                return _read_ui(filename)
    return None


def _thumb_data_url(data: bytes, mime: str = "image/jpeg") -> str:
    try:
        from PIL import Image

        img = Image.open(io.BytesIO(data))
        img.thumbnail((256, 256))
        if img.mode in ("RGBA", "P") and mime == "image/png":
            buf = io.BytesIO()
            img.convert("RGBA").save(buf, format="PNG", optimize=True)
            raw = buf.getvalue()
            mime = "image/png"
        else:
            buf = io.BytesIO()
            img.convert("RGB").save(buf, format="JPEG", quality=72, optimize=True)
            raw = buf.getvalue()
            mime = "image/jpeg"
    except Exception:  # noqa: BLE001
        raw = data
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:{mime};base64,{b64}"


def strip_images_for_model(result: Any) -> Any:
    """Drop heavy data-URLs from tool payloads sent back to the LLM."""
    if not isinstance(result, dict):
        return result
    out = dict(result)
    for key in IMAGE_KEYS:
        out.pop(key, None)
    return out


# Поля tool-ответов в минорных единицах (копейки/центы). Модель часто печатает их как рубли.
_MONEY_MINOR_KEYS = frozenset(
    {
        "amount",
        "amount_minor",
        "amount_primary_minor",
        "amount_counterparty_minor",
        "amount_counterparty",
        "amount_rub",
        "current_balance_minor",
        "current_value_rub",  # имя обманчивое: это копейки RUB
        "current_rub_cents",
        "sum_amount_minor",
        "credit_limit",
        "initial_balance_minor",
        "balance_currency_cents",
        "balance_rub_cents",
        "target_rub_cents",
        "opening_price_cents",
        "face_value_cents",
        "stated_balance_cents",
        "computed_balance_cents",
        "acquisition_rub",
        "invested_rub",
        "latest_market_value_rub",
        "latest_market_value_currency_cents",
        "primary_value_rub",
        "value_rub",
        "value_currency_cents",
        "balance_rub",
        "market_rub",
        "market_price_rub",
        "first_value_rub",
        "last_value_rub",
        "change_rub",
        "first_market_rub",
        "last_market_rub",
        "market_change_rub",
    }
)


def _minor_to_major(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return round(float(value) / 100.0, 2)
    return None


def _humanize_money_tree(result: Any) -> tuple[Any, bool]:
    if isinstance(result, list):
        items: list[Any] = []
        saw = False
        for item in result:
            processed, item_saw = _humanize_money_tree(item)
            items.append(processed)
            saw = saw or item_saw
        return items, saw
    if not isinstance(result, dict):
        return result, False

    out: dict[str, Any] = {}
    saw_money = False
    for key, value in result.items():
        if isinstance(value, (dict, list)):
            processed, nested_saw = _humanize_money_tree(value)
            out[key] = processed
            saw_money = saw_money or nested_saw
            continue
        out[key] = value
        if key in _MONEY_MINOR_KEYS:
            major = _minor_to_major(value)
            if major is not None:
                saw_money = True
                out[f"{key}_major"] = major
    return out, saw_money


def humanize_money_for_model(result: Any) -> Any:
    """Для LLM: рядом с копейками добавить *_major (уже /100) и явную пометку единиц.

    Пояснение единиц добавляется один раз в корень ответа, а не в каждый
    вложенный объект — данные те же, лишних повторов в контексте нет.
    """
    processed, saw_money = _humanize_money_tree(result)
    if saw_money and isinstance(processed, dict):
        processed["_money_units"] = (
            "kopecks_or_cents: поля без суффикса _major — минорные единицы; "
            "для текста пользователю бери *_major или дели на 100 "
            "(1500000 → 15000.0 = 15 000 RUB)"
        )
    return processed


def _looks_like_error(result: dict[str, Any]) -> bool:
    return result.get("ok") is False or bool(result.get("error"))


def build_entity_card(
    db: Session,
    user: User,
    tool_name: str,
    result: Any,
) -> dict[str, Any] | None:
    """Return {kind, payload} for UI iframe hydration, or None."""
    mapping = TOOL_TO_WIDGET.get(tool_name)
    if not mapping or not isinstance(result, dict) or _looks_like_error(result):
        return None
    kind, _filename = mapping

    if kind == "counterparty":
        payload = dict(result)
        payload.pop("photo_url", None)
        payload.pop("logo_url", None)
        if payload.get("has_photo") or payload.get("has_logo"):
            try:
                raw, _fmt, mime = services.get_entity_image_bytes(
                    db, user, entity_type="counterparty", entity_id=int(payload["id"])
                )
                data_url = _thumb_data_url(raw, mime)
                payload["photo_data_url"] = data_url
                if payload.get("entity_type") == "LEGAL":
                    payload["logo_data_url"] = data_url
            except Exception:  # noqa: BLE001
                pass
        return {"kind": kind, "payload": payload}

    if kind == "item":
        payload = dict(result)
        payload.pop("photo_url", None)
        if payload.get("has_photo"):
            try:
                raw, _fmt, mime = services.get_entity_image_bytes(
                    db, user, entity_type="item", entity_id=int(payload["id"])
                )
                payload["photo_data_url"] = _thumb_data_url(raw, mime)
            except Exception:  # noqa: BLE001
                pass
        return {"kind": kind, "payload": payload}

    if kind == "category":
        payload = dict(result)
        payload.pop("photo_url", None)
        if payload.get("has_photo"):
            try:
                raw, _fmt, mime = services.get_entity_image_bytes(
                    db, user, entity_type="category", entity_id=int(payload["id"])
                )
                payload["photo_data_url"] = _thumb_data_url(raw, mime)
            except Exception:  # noqa: BLE001
                pass
        return {"kind": kind, "payload": payload}

    if kind == "goal":
        return {"kind": kind, "payload": dict(result)}

    if kind == "transaction":
        payload = services.enrich_transaction_card_images(
            db, user, dict(result), include_image=True
        )
        return {"kind": kind, "payload": payload}

    return None
