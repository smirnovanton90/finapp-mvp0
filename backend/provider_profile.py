"""Normalize OAuth profile data and stage changes for explicit review."""

import hashlib
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from urllib.parse import urlsplit

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import ProviderProfileReview, User

PHOTO_MIME = "image/jpeg"
MAX_PHOTO_BYTES = 2 * 1024 * 1024


def profile_name(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    return value.strip()[:100] or None


def profile_birthday(value: object) -> date | None:
    if not isinstance(value, str):
        return None
    value = value.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        parts = value.split("-")
    elif re.fullmatch(r"\d{1,2}\.\d{1,2}\.\d{4}", value):
        parts = value.split(".")[::-1]
    else:
        return None
    try:
        birthday = date(*(int(part) for part in parts))
        return birthday if 1900 <= birthday.year and birthday <= date.today() else None
    except ValueError:
        return None


def _avatar_url(provider: str, data: dict) -> str | None:
    if provider == "yandex":
        avatar = data.get("default_avatar_id")
        if data.get("is_avatar_empty") or not isinstance(avatar, str) or not re.fullmatch(r"[a-zA-Z0-9_/-]{1,128}", avatar):
            return None
        return f"https://avatars.yandex.net/get-yapic/{avatar}/islands-200"
    url = data.get("avatar")
    if not isinstance(url, str) or len(url) > 2048:
        return None
    try:
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        if (parsed.scheme == "https" and parsed.port in (None, 443) and not parsed.username
                and not parsed.password and host.endswith((".userapi.com", ".vkuserphoto.ru"))):
            return url
    except ValueError:
        pass
    return None


def provider_avatar(provider: str, data: dict) -> bytes | None:
    url = _avatar_url(provider, data)
    if not url:
        return None
    try:
        with httpx.stream("GET", url, timeout=3.0, follow_redirects=False) as response:
            response.raise_for_status()
            payload = bytearray()
            for chunk in response.iter_bytes():
                if len(payload) + len(chunk) > MAX_PHOTO_BYTES:
                    return None
                payload.extend(chunk)
        with Image.open(BytesIO(payload), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height > 4_000_000:
                return None
            image = ImageOps.exif_transpose(image).convert("RGB")
            image.thumbnail((256, 256))
            output = BytesIO()
            image.save(output, format="JPEG", quality=88, optimize=True)
            return output.getvalue()
    except (httpx.HTTPError, UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None


def profile_values(user: User) -> dict[str, str | None]:
    return {
        "first_name": user.first_name,
        "birth_date": user.birth_date.isoformat() if user.birth_date else None,
        "email": user.email,
        "photo": hashlib.sha256(user.photo_data).hexdigest() if user.photo_data else user.photo_url,
    }


def stage_profile_review(
    db: Session, user: User, provider: str, data: dict, email: str | None,
    *, new_user: bool = False, avatar: bytes | None = None,
) -> None:
    # Serialize review generation and application for this profile.
    db.refresh(user, with_for_update=True)
    current = profile_values(user)
    birthday = profile_birthday(data.get("birthday"))
    review = db.get(ProviderProfileReview, (user.id, provider))
    subject = user.vk_id if provider == "vk" else user.yandex_id
    if not subject:
        return
    ignored = review.ignored if review and review.subject == subject else {}
    candidates = {
        "first_name": profile_name(data.get("first_name")),
        "birth_date": birthday.isoformat() if birthday else None,
        "email": email,
    }
    if email and db.scalar(select(User.id).where(User.id != user.id, func.lower(User.email) == email)) is not None:
        candidates["email"] = None

    if new_user:
        # Name, date and portrait were initialized when the row was created.
        candidates.pop("first_name")
        candidates.pop("birth_date")
    elif avatar:
        candidates["photo"] = hashlib.sha256(avatar).hexdigest()

    changes = {key: value for key, value in candidates.items() if value and value != current[key]
               and value != ignored.get(key)}
    if not review and not changes:
        return
    if not review:
        review = ProviderProfileReview(user_id=user.id, provider=provider)
        db.add(review)
    review.subject = subject
    review.version = secrets.token_urlsafe(24)
    review.expires_at = datetime.now(timezone.utc) + timedelta(minutes=20)
    review.ignored = ignored
    review.proposed = changes
    review.baseline = {key: current[key] for key in changes}
    review.photo_data = avatar if "photo" in changes else None
