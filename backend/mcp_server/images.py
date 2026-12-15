"""Image ingest for MCP: base64 / data-URL / remote download_url (ChatGPT fileParams)."""

from __future__ import annotations

import base64
import ipaddress
import re
import socket
from io import BytesIO
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, field_validator

# Static icons live in the Next.js public folder (same as the app UI).
_FRONTEND_IMAGES = Path(__file__).resolve().parents[2] / "frontend" / "public" / "images"
_FRONTEND_COUNTERPARTY_IMAGES = _FRONTEND_IMAGES / "counterparties"
_FRONTEND_CATEGORY_IMAGES = _FRONTEND_IMAGES / "categories"
_FRONTEND_ASSET_IMAGES = _FRONTEND_IMAGES / "assets"

_DATA_URL_RE = re.compile(
    r"^data:(?P<mime>[\w/+.-]+);base64,(?P<data>.+)$",
    re.IGNORECASE | re.DOTALL,
)

FORMAT_TO_MIME = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}
ALLOWED_FORMATS = set(FORMAT_TO_MIME)
DEFAULT_MAX_BYTES = 2 * 1024 * 1024
DEFAULT_MAX_DIM = 1024
# Allow larger source downloads; we re-encode down to DEFAULT_MAX_BYTES after resize.
DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024
DOWNLOAD_TIMEOUT_SEC = 15.0


class OpenAIFile(BaseModel):
    """ChatGPT MCP file object (`_meta.openai/fileParams`).

    Schema must declare all four properties; only download_url + file_id are required.
    """

    model_config = ConfigDict(extra="forbid")

    download_url: str
    file_id: str
    mime_type: str = Field(default="")
    file_name: str = Field(default="")

    @field_validator("mime_type", "file_name", mode="before")
    @classmethod
    def empty_if_none(cls, value: object) -> object:
        return "" if value is None else value


def _is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def assert_safe_download_url(url: str) -> str:
    """Reject non-HTTPS and URLs resolving to non-public addresses (SSRF)."""
    raw = (url or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="download_url is required.")
    parsed = urlparse(raw)
    if parsed.scheme.lower() != "https":
        raise HTTPException(status_code=400, detail="download_url must use https.")
    host = parsed.hostname
    if not host:
        raise HTTPException(status_code=400, detail="download_url host is invalid.")
    if host.lower() in {"localhost", "metadata.google.internal"}:
        raise HTTPException(status_code=400, detail="download_url host is not allowed.")

    try:
        infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise HTTPException(status_code=400, detail="download_url host could not be resolved.") from exc

    if not infos:
        raise HTTPException(status_code=400, detail="download_url host could not be resolved.")

    for info in infos:
        ip_str = info[4][0]
        try:
            ip = ipaddress.ip_address(ip_str)
        except ValueError:
            continue
        if not _is_public_ip(ip):
            raise HTTPException(status_code=400, detail="download_url resolves to a private address.")
    return raw


def download_url_bytes(url: str, *, max_bytes: int = DOWNLOAD_MAX_BYTES) -> bytes:
    """Fetch image bytes from a temporary client-provided HTTPS URL. Do not log the URL."""
    safe_url = assert_safe_download_url(url)
    try:
        with httpx.Client(
            timeout=DOWNLOAD_TIMEOUT_SEC,
            follow_redirects=False,
            trust_env=False,
        ) as client:
            with client.stream("GET", safe_url) as response:
                if response.status_code >= 400:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Не удалось скачать файл (HTTP {response.status_code}).",
                    )
                chunks: list[bytes] = []
                total = 0
                for chunk in response.iter_bytes():
                    if not chunk:
                        continue
                    total += len(chunk)
                    if total > max_bytes:
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                f"Размер файла не должен превышать "
                                f"{max_bytes // (1024 * 1024)} МБ."
                            ),
                        )
                    chunks.append(chunk)
    except HTTPException:
        raise
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=400, detail="Таймаут при скачивании файла.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=400, detail="Не удалось скачать файл.") from exc

    data = b"".join(chunks)
    if not data:
        raise HTTPException(status_code=400, detail="Файл не загружен.")
    return data


def process_image_bytes(
    data: bytes,
    *,
    max_bytes: int = DEFAULT_MAX_BYTES,
    max_dim: int = DEFAULT_MAX_DIM,
    label: str = "изображения",
) -> tuple[bytes, str, str]:
    """Validate, resize (max side), strip EXIF via re-encode. Return (bytes, format, mime)."""
    if not data:
        raise HTTPException(status_code=400, detail="Файл не загружен.")

    try:
        image = Image.open(BytesIO(data))
        image.load()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Неверный формат изображения.") from exc

    fmt = (image.format or "").upper()
    if fmt == "JPG":
        fmt = "JPEG"
    if not fmt:
        fmt = "PNG" if "A" in image.getbands() else "JPEG"
    if fmt not in ALLOWED_FORMATS:
        raise HTTPException(
            status_code=400,
            detail="Допустимые форматы: PNG, JPEG, WebP.",
        )

    # Normalize mode; drop EXIF by creating a fresh image without info.
    if image.mode not in ("RGB", "RGBA"):
        if "A" in image.getbands():
            image = image.convert("RGBA")
        else:
            image = image.convert("RGB")

    width, height = image.size
    longest = max(width, height)
    if longest > max_dim:
        scale = max_dim / float(longest)
        new_size = (max(1, int(width * scale)), max(1, int(height * scale)))
        image = image.resize(new_size, Image.Resampling.LANCZOS)

    # Prefer original format; force JPEG for photos without alpha to shrink size.
    out_fmt = fmt
    if image.mode == "RGBA" and out_fmt == "JPEG":
        background = Image.new("RGB", image.size, (255, 255, 255))
        background.paste(image, mask=image.split()[-1])
        image = background
    elif image.mode == "RGBA" and out_fmt not in ("PNG", "WEBP"):
        out_fmt = "PNG"
    elif image.mode == "RGB" and out_fmt not in ALLOWED_FORMATS:
        out_fmt = "JPEG"

    save_kwargs: dict[str, Any] = {}
    if out_fmt == "JPEG":
        if image.mode != "RGB":
            image = image.convert("RGB")
        save_kwargs.update({"quality": 85, "optimize": True})
    elif out_fmt == "PNG":
        save_kwargs.update({"optimize": True})
    elif out_fmt == "WEBP":
        save_kwargs.update({"quality": 85, "method": 4})

    out = BytesIO()
    # Do not pass image.info → strips EXIF/metadata.
    image.save(out, format=out_fmt, **save_kwargs)
    encoded = out.getvalue()
    if len(encoded) > max_bytes:
        # Last resort: stronger JPEG compression.
        if image.mode != "RGB":
            if image.mode == "RGBA":
                background = Image.new("RGB", image.size, (255, 255, 255))
                background.paste(image, mask=image.split()[-1])
                image = background
            else:
                image = image.convert("RGB")
        out = BytesIO()
        image.save(out, format="JPEG", quality=70, optimize=True)
        encoded = out.getvalue()
        out_fmt = "JPEG"
        if len(encoded) > max_bytes:
            raise HTTPException(
                status_code=400,
                detail=f"Размер {label} не должен превышать {max_bytes // (1024 * 1024)} МБ.",
            )

    return encoded, out_fmt, FORMAT_TO_MIME[out_fmt]


def decode_image_base64(
    image_base64: str,
    *,
    max_bytes: int = DEFAULT_MAX_BYTES,
    max_dim: int = DEFAULT_MAX_DIM,
    label: str = "изображения",
) -> tuple[bytes, str, str]:
    """Decode raw base64 or data URL, then process (resize / strip EXIF)."""
    if not image_base64 or not str(image_base64).strip():
        raise HTTPException(status_code=400, detail="Файл не загружен.")

    raw = str(image_base64).strip()
    match = _DATA_URL_RE.match(raw)
    if match:
        raw = match.group("data")

    try:
        data = base64.b64decode(raw, validate=False)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Неверный base64 изображения.") from exc

    # Allow oversized source; process_image_bytes compresses down.
    if len(data) > DOWNLOAD_MAX_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Размер {label} не должен превышать {DOWNLOAD_MAX_BYTES // (1024 * 1024)} МБ.",
        )
    return process_image_bytes(data, max_bytes=max_bytes, max_dim=max_dim, label=label)


def load_image_from_openai_file(
    file: OpenAIFile | dict[str, Any],
    *,
    max_bytes: int = DEFAULT_MAX_BYTES,
    max_dim: int = DEFAULT_MAX_DIM,
    label: str = "изображения",
) -> tuple[bytes, str, str]:
    if isinstance(file, dict):
        file = OpenAIFile.model_validate(file)
    data = download_url_bytes(file.download_url)
    return process_image_bytes(data, max_bytes=max_bytes, max_dim=max_dim, label=label)


def _read_png_if_exists(path: Path) -> tuple[bytes, str, str] | None:
    if not path.is_file():
        return None
    try:
        data = path.read_bytes()
    except OSError:
        return None
    if not data:
        return None
    return data, "PNG", "image/png"


def _inn_like_from_synonyms(synonyms: list[str] | None) -> str | None:
    for syn in synonyms or []:
        digits = re.sub(r"\D", "", str(syn or ""))
        if digits.isdigit() and len(digits) in (10, 12):
            return digits
    return None


def default_counterparty_static_image(
    *,
    entity_type: str | None,
    synonyms: list[str] | None = None,
    counterparty_id: int | None = None,
    include_generic_fallback: bool = True,
) -> tuple[bytes, str, str] | None:
    """Load default-CP icon from frontend public assets.

    Prefer id-based file, then former-INN synonym file, then person/legal.png.
    """
    et = (entity_type or "").strip().upper()
    candidates: list[Path] = []
    if et == "LEGAL" and counterparty_id is not None:
        candidates.append(
            _FRONTEND_COUNTERPARTY_IMAGES / f"counterparty-{counterparty_id}.png"
        )
    inn_digits = _inn_like_from_synonyms(synonyms)
    if et == "LEGAL" and inn_digits:
        candidates.append(
            _FRONTEND_COUNTERPARTY_IMAGES / f"counterparty-{inn_digits}.png"
        )
    if include_generic_fallback:
        fallback = "person.png" if et == "PERSON" else "legal.png"
        candidates.append(_FRONTEND_COUNTERPARTY_IMAGES / fallback)
    for path in candidates:
        loaded = _read_png_if_exists(path)
        if loaded is not None:
            return loaded
    return None


def default_counterparty_has_branded_static(
    *,
    synonyms: list[str] | None = None,
    entity_type: str | None = None,
    counterparty_id: int | None = None,
) -> bool:
    """True when a branded icon exists (id or former-INN synonym file)."""
    et = (entity_type or "").strip().upper()
    if et != "LEGAL":
        return False
    if counterparty_id is not None:
        if (_FRONTEND_COUNTERPARTY_IMAGES / f"counterparty-{counterparty_id}.png").is_file():
            return True
    inn_digits = _inn_like_from_synonyms(synonyms)
    if not inn_digits:
        return False
    path = _FRONTEND_COUNTERPARTY_IMAGES / f"counterparty-{inn_digits}.png"
    return path.is_file()


def category_static_image(
    icon_name: str | None = None,
    *,
    category_path: str | None = None,
) -> tuple[bytes, str, str] | None:
    """PNG иконки категории из public/images/categories.

    Сначала имя от листа к корню (`<имя категории>.png`), затем явный icon_name (3D).
    """
    candidates: list[str] = []
    if category_path:
        parts = [part.strip() for part in category_path.split(" / ") if part.strip()]
        candidates.extend(reversed(parts))
    legacy = (icon_name or "").strip()
    if legacy and legacy not in candidates:
        candidates.append(legacy)
    for name in candidates:
        loaded = _read_png_if_exists(_FRONTEND_CATEGORY_IMAGES / f"{name}.png")
        if loaded is not None:
            return loaded
    return None


def asset_type_static_image(
    type_code: str | None,
    *,
    card_kind: str | None = None,
) -> tuple[bytes, str, str] | None:
    code = (type_code or "").strip()
    if not code:
        return None
    if code == "bank_card":
        code = (
            "bank_card_credit"
            if (card_kind or "").strip().upper() == "CREDIT"
            else "bank_card_debit"
        )
    loaded = _read_png_if_exists(_FRONTEND_ASSET_IMAGES / f"{code}.png")
    if loaded is not None:
        return loaded
    # Legacy fallback for older bank_card.png
    if code in ("bank_card_debit", "bank_card_credit"):
        return _read_png_if_exists(_FRONTEND_ASSET_IMAGES / "bank_card.png")
    return None
