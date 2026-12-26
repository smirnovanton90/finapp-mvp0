from fastapi import Header, HTTPException, Depends
from sqlalchemy.orm import Session
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
import base64
import hashlib
import hmac
import json
import re
import secrets
import time
import urllib.request
from datetime import datetime, timezone

from config import settings
from db import get_db
from models import OnboardingState, User
from provider_profile import PHOTO_MIME, profile_birthday, profile_name, provider_avatar, stage_profile_review

AUTH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7

_LOCAL_PART_RE = re.compile(r"^[A-Za-z0-9._%+-]{1,64}$")
_DOMAIN_LABEL_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$")


def normalize_email(value: str | None) -> str:
    return str(value or "").strip().lower()


def is_valid_email(value: str | None) -> bool:
    email = normalize_email(value)
    if not email or len(email) > 254:
        return False
    if email.count("@") != 1:
        return False
    local, domain = email.split("@", 1)
    labels = domain.split(".")
    if len(labels) < 2:
        return False
    if any(len(label) > 63 for label in labels):
        return False
    return bool(
        _LOCAL_PART_RE.fullmatch(local)
        and all(_DOMAIN_LABEL_RE.fullmatch(label) for label in labels)
        and len(labels[-1]) >= 2
    )


def _auth_pepper() -> bytes:
    return (settings.email_token_secret or settings.auth_secret).encode("utf-8")


def hash_auth_secret(value: str, purpose: str) -> str:
    """Необратимый ключевой хеш для OTP и одноразовых ссылок."""
    return hmac.new(
        _auth_pepper(), f"{purpose}:{value}".encode("utf-8"), hashlib.sha256
    ).hexdigest()


def generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def generate_reset_token() -> str:
    return secrets.token_urlsafe(32)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padded = data + "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(padded)


def _sign(payload: bytes) -> str:
    secret = settings.auth_secret.encode("utf-8")
    signature = hmac.new(secret, payload, hashlib.sha256).digest()
    return _b64url_encode(signature)


def create_access_token(user_id: int, token_version: int = 0) -> str:
    payload = {
        "sub": user_id,
        "exp": int(time.time()) + AUTH_TOKEN_TTL_SECONDS,
        "ver": int(token_version),
    }
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    encoded = _b64url_encode(raw)
    signature = _sign(encoded.encode("ascii"))
    return f"{encoded}.{signature}"


def verify_access_token(token: str) -> dict:
    parts = token.split(".")
    if len(parts) != 2:
        raise HTTPException(status_code=401, detail="Invalid token")
    encoded, signature = parts
    expected = _sign(encoded.encode("ascii"))
    if not hmac.compare_digest(signature, expected):
        raise HTTPException(status_code=401, detail="Invalid token")
    try:
        payload = json.loads(_b64url_decode(encoded))
    except (json.JSONDecodeError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid token")
    exp = payload.get("exp")
    if not isinstance(exp, int) or exp < int(time.time()):
        raise HTTPException(status_code=401, detail="Token expired")
    return payload


def hash_password(password: str) -> str:
    iterations = 120_000
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, iterations
    )
    return "pbkdf2_sha256${}${}${}".format(
        iterations, _b64url_encode(salt), _b64url_encode(digest)
    )


YANDEX_USERINFO_URL = "https://login.yandex.ru/info?format=json"


class YandexAuthError(Exception):
    def __init__(self, code: str, message: str, existing_user: User | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.existing_user = existing_user


def _fetch_yandex_profile(token: str) -> dict | None:
    try:
        req = urllib.request.Request(
            YANDEX_USERINFO_URL,
            headers={"Authorization": f"OAuth {token}"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode())
    except Exception:
        return None
    if not isinstance(data, dict) or not data.get("id"):
        return None
    return data


def resolve_yandex_user(token: str, db: Session) -> User:
    """Проверяет токен Яндекса и возвращает/создаёт пользователя.

    Почта Яндекса считается подтверждённой провайдером. Автоматически
    привязывать Яндекс к уже существующему аккаунту по совпадению email
    запрещено: при конфликте возвращаем ошибку.
    """
    data = _fetch_yandex_profile(token)
    if data is None:
        raise YandexAuthError("invalid_token", "Не удалось подтвердить вход через Яндекс.")
    if settings.yandex_client_id and data.get("client_id") != settings.yandex_client_id:
        raise YandexAuthError("invalid_token", "Не удалось подтвердить вход через Яндекс.")

    yandex_id_str = str(data.get("id"))
    display_name = data.get("display_name") or data.get("real_name")
    raw_email = data.get("default_email")
    email = normalize_email(raw_email) if raw_email else ""
    login = data.get("login")
    first_name = profile_name(data.get("first_name"))
    birth_date = profile_birthday(data.get("birthday"))
    avatar = provider_avatar("yandex", data)
    now = utcnow()

    user = db.execute(
        select(User).where(User.yandex_id == yandex_id_str)
    ).scalar_one_or_none()

    if email and user is None and not is_valid_email(email):
        raise YandexAuthError("email_required", "Яндекс передал некорректный адрес почты.")

    if user is None:
        if not email:
            raise YandexAuthError(
                "email_required",
                "Яндекс не передал электронную почту. Разрешите доступ к email и попробуйте снова.",
            )
        conflict = db.execute(
            select(User).where(func.lower(User.email) == email)
        ).scalar_one_or_none()
        if conflict is not None:
            raise YandexAuthError(
                "email_conflict",
                "Этот адрес уже используется другим аккаунтом. Войдите по email и паролю или обратитесь в поддержку.",
                conflict,
            )
        user = User(
            yandex_id=yandex_id_str,
            email=email,
            email_verified_at=now,
            email_source="YANDEX",
            name=display_name or login,
            first_name=first_name,
            birth_date=birth_date,
            photo_data=avatar,
            photo_mime=PHOTO_MIME if avatar else None,
        )
        db.add(user)
        try:
            db.flush()
            db.add(
                OnboardingState(
                    user_id=user.id,
                    device_type="WEB",
                    status="PENDING",
                )
            )
            db.commit()
        except IntegrityError:
            db.rollback()
            raise YandexAuthError(
                "email_conflict",
                "Этот адрес уже используется другим аккаунтом. Обратитесь в поддержку.",
            )
        db.refresh(user)
        return user

    if not user.email and not user.vk_id:
        raise YandexAuthError(
            "email_required",
            "Яндекс не передал электронную почту. Разрешите доступ к email и попробуйте снова.",
        )

    stage_profile_review(db, user, "yandex", data, email if is_valid_email(email) else None, avatar=avatar)
    db.commit()
    db.refresh(user)
    return user


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        algorithm, iterations_raw, salt_b64, digest_b64 = stored.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        iterations = int(iterations_raw)
        salt = _b64url_decode(salt_b64)
        expected = _b64url_decode(digest_b64)
    except (ValueError, TypeError):
        return False
    candidate = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, iterations
    )
    return hmac.compare_digest(candidate, expected)


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")

    token = authorization.removeprefix("Bearer ").strip()
    # Принимаем только собственные access-токены приложения (payload.signature).
    # Сырые Яндекс-токены и JWT сторонних провайдеров больше не используются.
    if token.count(".") != 1:
        raise HTTPException(status_code=401, detail="Invalid token")

    payload = verify_access_token(token)
    user_id = payload.get("sub")
    if not isinstance(user_id, int):
        raise HTTPException(status_code=401, detail="Invalid token subject")
    ver = payload.get("ver")
    if not isinstance(ver, int):
        raise HTTPException(status_code=401, detail="Token revoked")
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if ver != int(user.token_version or 0):
        raise HTTPException(status_code=401, detail="Token revoked")
    if not user.vk_id and (not user.email or user.email_verified_at is None):
        raise HTTPException(status_code=401, detail="Email is not verified")
    return user
