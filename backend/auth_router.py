from __future__ import annotations

import hmac
import secrets
from datetime import date, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, Response
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from account_deletion import delete_user_account
from auth import (
    AUTH_TOKEN_TTL_SECONDS,
    YandexAuthError,
    _fetch_yandex_profile,
    create_access_token,
    generate_otp,
    generate_reset_token,
    get_current_user,
    hash_auth_secret,
    hash_password,
    is_valid_email,
    normalize_email,
    resolve_yandex_user,
    utcnow,
    verify_password,
    verify_access_token,
)
from auth_service import (
    RateLimitExceeded,
    check_rate_limit,
    clear_rate_limit,
    client_ip,
    enforce_rate_limit,
    format_retry_after,
    record_rate_limit_event,
)
from config import settings
from db import get_db
from email_service import (
    build_account_exists_email,
    build_email_change_code_email,
    build_email_changed_email,
    build_password_changed_email,
    build_password_reset_email,
    build_verification_email,
    queue_email,
)
from models import (
    EmailChangeRequest,
    OnboardingState,
    PasswordResetToken,
    PendingRegistration,
    ProviderProfileReview,
    User,
)
from provider_profile import PHOTO_MIME, profile_birthday, profile_name, profile_values, provider_avatar, stage_profile_review
from schemas import (
    AuthEmailRequest,
    AuthLogin,
    AuthMessageOut,
    AuthRegisterRequestCode,
    AuthRegisterVerifyCode,
    AuthResponse,
    AuthUserOut,
    CurrentPasswordIn,
    DeleteAccountIn,
    EmailChangeConfirmIn,
    EmailChangeRequestIn,
    PasswordResetConfirmIn,
    PasswordResetValidateIn,
    PasswordResetValidateOut,
    PrepareProviderLinkIn,
    ProviderProfileApplyIn,
    UnlinkProviderIn,
    YandexExchangeIn,
    YandexLinkIn,
    VkExchangeIn,
    VkLinkIn,
)
from vk_id import VkIdError, get_vk_profile

router = APIRouter(tags=["auth"])

# Фиктивная проверка для несуществующего email, чтобы не раскрывать аккаунт по времени.
_DUMMY_PASSWORD_HASH = hash_password(secrets.token_urlsafe(24))

REGISTER_GENERIC_MESSAGE = (
    "Если адрес доступен для регистрации, мы отправили на него код подтверждения."
)
RESET_GENERIC_MESSAGE = (
    "Если аккаунт с такой почтой существует, на неё придёт письмо со ссылкой "
    "для восстановления пароля."
)
INVALID_CODE_MESSAGE = "Неверный или просроченный код. Запросите новый."
INVALID_RESET_LINK_MESSAGE = (
    "Ссылка недействительна, уже использована или истекла. Запросите новую."
)


def _auth_error(
    status_code: int,
    code: str,
    message: str,
    *,
    retry_after: int | None = None,
) -> HTTPException:
    headers = {"Retry-After": str(retry_after)} if retry_after is not None else None
    return HTTPException(
        status_code=status_code,
        detail={"code": code, "message": message},
        headers=headers,
    )


def _enforce_limit(
    db: Session,
    *,
    action: str,
    raw_key: str,
    limit: int,
    window_seconds: int,
    cooldown_seconds: int = 0,
) -> None:
    try:
        enforce_rate_limit(
            db,
            action=action,
            raw_key=raw_key,
            limit=limit,
            window_seconds=window_seconds,
            cooldown_seconds=cooldown_seconds,
        )
    except RateLimitExceeded as exc:
        db.rollback()
        raise _auth_error(
            429,
            "RATE_LIMITED",
            f"Слишком много запросов. Попробуйте через {format_retry_after(exc.retry_after)}.",
            retry_after=exc.retry_after,
        )


def _find_user_by_email(db: Session, email: str) -> User | None:
    return db.execute(
        select(User).where(func.lower(User.email) == email)
    ).scalar_one_or_none()


def _user_out(user: User) -> AuthUserOut:
    return AuthUserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        email_verified=user.email_verified,
        email_source=user.email_source,
        login=user.login,
    )


def _token_response(user: User) -> AuthResponse:
    return AuthResponse(
        access_token=create_access_token(user.id, int(user.token_version or 0)),
        user=_user_out(user),
    )


def _code_hash(code: str) -> str:
    return hash_auth_secret(code.strip(), "email-verify")


def _vk_profile(payload: VkExchangeIn, *, linking: bool = False) -> dict:
    if not settings.vk_id_client_id:
        raise _auth_error(503, "VK_DISABLED", "Вход через VK ID недоступен.")
    provider = "vk-link" if linking else "vk"
    redirect_uri = f"{settings.frontend_public_url.rstrip('/')}/api/auth/callback/{provider}"
    try:
        return get_vk_profile(
            client_id=settings.vk_id_client_id,
            redirect_uri=redirect_uri,
            code=payload.code,
            device_id=payload.device_id,
            state=payload.state,
            code_verifier=payload.code_verifier,
        )
    except VkIdError:
        raise _auth_error(401, "VK_FAILED", "Не удалось подтвердить вход через VK ID.") from None


_PROVIDER_COLUMNS = {"vk": User.vk_id, "yandex": User.yandex_id}


def _existing_method(user: User) -> str:
    if user.yandex_id and user.vk_id:
        return "both"
    if user.yandex_id:
        return "yandex"
    return "vk" if user.vk_id else "password"


def _provider_conflict(user: User, code: str) -> HTTPException:
    return HTTPException(409, detail={
        "code": code,
        "sign_in": _existing_method(user),
        "message": "На эту почту уже зарегистрирован профиль. Войдите в него и привяжите новый способ входа.",
    })


@router.post("/auth/vk/exchange", response_model=AuthResponse)
def vk_exchange(payload: VkExchangeIn, db: Session = Depends(get_db)):
    profile = _vk_profile(payload)
    subject = str(profile["user_id"])
    raw_email = profile.get("email")
    email = normalize_email(raw_email) if isinstance(raw_email, str) and is_valid_email(raw_email) else None
    avatar = provider_avatar("vk", profile)
    stmt = select(User).where(User.vk_id == subject)
    user = db.scalar(stmt)
    if user is not None:
        stage_profile_review(db, user, "vk", profile, email, avatar=avatar)
        db.commit()
        return _token_response(user)

    # VK's email can signal a possible existing account. Finatic verifies
    # mailbox ownership separately before enabling password recovery.
    if email:
        conflict = _find_user_by_email(db, email)
        if conflict is not None:
            raise _provider_conflict(conflict, "VK_EMAIL_CONFLICT")

    name = profile_name(profile.get("first_name"))
    user = User(vk_id=subject, name=name, first_name=name, birth_date=profile_birthday(profile.get("birthday")),
                photo_data=avatar, photo_mime=PHOTO_MIME if avatar else None)
    db.add(user)
    try:
        db.flush()
        db.add(OnboardingState(user_id=user.id, device_type="WEB", status="PENDING"))
        stage_profile_review(db, user, "vk", profile, email, new_user=True, avatar=avatar)
        db.commit()
    except IntegrityError:
        db.rollback()
        user = db.scalar(stmt)
        if user is None:
            raise
        stage_profile_review(db, user, "vk", profile, email, avatar=avatar)
        db.commit()
    return _token_response(user)


def _require_current_password(
    db: Session, user: User, password: str, *, status_code: int = 401,
) -> None:
    _enforce_limit(db, action="vk_reauth", raw_key=str(user.id), limit=10, window_seconds=900)
    if not user.password_hash or not user.email_verified or not verify_password(password, user.password_hash):
        raise _auth_error(status_code, "INVALID_PASSWORD", "Неверный текущий пароль.")


def _link_signature(user: User, provider: str, expires: int) -> str:
    return hash_auth_secret(f"{user.id}:{user.token_version}:{provider}:{expires}", "provider-link")


@router.post("/users/me/{provider}/prepare")
def prepare_provider_link(
    provider: str,
    payload: PrepareProviderLinkIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    authorization: str = Header(),
):
    if provider not in _PROVIDER_COLUMNS:
        raise HTTPException(status_code=404)
    if not (settings.vk_id_client_id if provider == "vk" else settings.yandex_client_id):
        raise _auth_error(503, "PROVIDER_DISABLED", "Привязка этого способа входа недоступна.")
    if user.password_hash:
        _require_current_password(db, user, payload.password or "")
    else:
        if user.yandex_id and not settings.yandex_client_id:
            raise _auth_error(503, "PROVIDER_DISABLED", "Подтверждение профиля Яндекса недоступно.")
        token = verify_access_token(authorization.removeprefix("Bearer ").strip())
        issued_at = token["exp"] - AUTH_TOKEN_TTL_SECONDS
        if utcnow().timestamp() - issued_at > 600:
            raise _auth_error(428, "LINK_REAUTH_REQUIRED", "Выйдите и снова войдите в текущий профиль перед привязкой.")
    expires = int(utcnow().timestamp()) + 600
    return {"grant": f"{expires}.{_link_signature(user, provider, expires)}"}


def _check_link_grant(grant: str, user: User, provider: str) -> None:
    expiration, _, signature = grant.partition(".")
    if not expiration.isascii() or not expiration.isdecimal():
        raise _auth_error(401, "LINK_EXPIRED", "Начните привязку ещё раз.")
    expires = int(expiration)
    if expires <= utcnow().timestamp() or not hmac.compare_digest(
        _link_signature(user, provider, expires).encode(), signature.encode()
    ):
        raise _auth_error(401, "LINK_EXPIRED", "Начните привязку ещё раз.")


def _link_provider(db: Session, user: User, provider: str, subject: str, grant: str) -> AuthResponse:
    db.refresh(user, with_for_update=True)
    _check_link_grant(grant, user, provider)
    column = _PROVIDER_COLUMNS[provider]
    current = getattr(user, column.key)
    if current and current != subject:
        raise _auth_error(409, "PROVIDER_ALREADY_LINKED", "В профиле уже привязан другой аккаунт этого провайдера.")
    source = db.scalar(select(User).where(column == subject, User.id != user.id))
    if source is not None:
        label = "VK ID" if provider == "vk" else "Яндекс ID"
        raise _auth_error(
            409,
            "PROVIDER_ACCOUNT_IN_USE",
            f"Этот аккаунт {label} уже привязан к другому профилю ФИНАТИК. "
            "Войдите в тот профиль, удалите аккаунт и повторите подключение.",
        )
    setattr(user, column.key, subject)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _auth_error(409, "PROVIDER_LINK_CHANGED", "Профиль изменился. Начните привязку ещё раз.") from None
    return _token_response(user)


@router.post("/users/me/vk/link", response_model=AuthResponse)
def link_vk(
    payload: VkLinkIn, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    _check_link_grant(payload.grant, user, "vk")
    subject = str(_vk_profile(payload, linking=True)["user_id"])
    return _link_provider(db, user, "vk", subject, payload.grant)


@router.post("/users/me/yandex/link", response_model=AuthResponse)
def link_yandex(
    payload: YandexLinkIn, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    _check_link_grant(payload.grant, user, "yandex")
    profile = _fetch_yandex_profile(payload.access_token) if settings.yandex_client_id else None
    if not profile or profile.get("client_id") != settings.yandex_client_id:
        raise _auth_error(401, "YANDEX_INVALID_TOKEN", "Не удалось подтвердить вход через Яндекс.")
    subject = str(profile["id"])
    if not subject or len(subject) > 64:
        raise _auth_error(401, "YANDEX_INVALID_TOKEN", "Не удалось подтвердить вход через Яндекс.")
    return _link_provider(db, user, "yandex", subject, payload.grant)


_PROVIDER_LABELS = {"vk": "VK ID", "yandex": "Яндекс ID"}


def _unlink_provider(
    db: Session, user: User, provider: str, password: str | None,
) -> AuthMessageOut:
    label = _PROVIDER_LABELS[provider]
    column = _PROVIDER_COLUMNS[provider]
    other_provider = "yandex" if provider == "vk" else "vk"
    other_column = _PROVIDER_COLUMNS[other_provider]
    if not getattr(user, column.key):
        return AuthMessageOut(message=f"{label} не привязан.")

    if not getattr(user, other_column.key):
        if not user.password_hash and not user.email_verified:
            raise _auth_error(
                409,
                "PASSWORD_REQUIRED",
                f"Сначала подтвердите почту и добавьте пароль, чтобы отвязать {label}.",
            )
        if not user.password_hash:
            raise _auth_error(
                409,
                "PASSWORD_REQUIRED",
                f"Сначала добавьте пароль, чтобы отвязать {label}.",
            )
        if not user.email_verified:
            raise _auth_error(
                409,
                "EMAIL_REQUIRED",
                f"Сначала подтвердите почту, чтобы отвязать {label}.",
            )
        _require_current_password(db, user, password or "", status_code=400)

    db.refresh(user, with_for_update=True)
    if not getattr(user, column.key):
        return AuthMessageOut(message=f"{label} не привязан.")
    if not getattr(user, other_column.key):
        if not user.password_hash and not user.email_verified:
            raise _auth_error(
                409,
                "PASSWORD_REQUIRED",
                f"Сначала подтвердите почту и добавьте пароль, чтобы отвязать {label}.",
            )
        if not user.password_hash:
            raise _auth_error(
                409,
                "PASSWORD_REQUIRED",
                f"Сначала добавьте пароль, чтобы отвязать {label}.",
            )
        if not user.email_verified:
            raise _auth_error(
                409,
                "EMAIL_REQUIRED",
                f"Сначала подтвердите почту, чтобы отвязать {label}.",
            )
        if not password or not verify_password(password, user.password_hash):
            raise _auth_error(400, "INVALID_PASSWORD", "Неверный текущий пароль.")
    setattr(user, column.key, None)
    db.commit()
    return AuthMessageOut(message=f"{label} отвязан.")


@router.post("/users/me/vk/unlink", response_model=AuthMessageOut)
def unlink_vk(
    payload: UnlinkProviderIn | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _unlink_provider(db, user, "vk", payload.password if payload else None)


@router.post("/users/me/yandex/unlink", response_model=AuthMessageOut)
def unlink_yandex(
    payload: UnlinkProviderIn | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _unlink_provider(db, user, "yandex", payload.password if payload else None)


@router.post("/users/me/delete", response_model=AuthMessageOut)
def delete_account(
    payload: DeleteAccountIn | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.refresh(user, with_for_update=True)
    if user.password_hash and not (
        payload and payload.password and verify_password(payload.password, user.password_hash)
    ):
        raise _auth_error(400, "INVALID_PASSWORD", "Неверный текущий пароль.")
    try:
        delete_user_account(db, user)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _auth_error(
            409,
            "ACCOUNT_DELETE_FAILED",
            "Не удалось удалить аккаунт. Данные сохранены. Попробуйте ещё раз или обратитесь в поддержку.",
        ) from None
    return AuthMessageOut(message="Аккаунт удалён.")


def _reset_hash(token: str) -> str:
    return hash_auth_secret(token, "password-reset")


# ---------------------------------------------------------------------------
# Регистрация по email с одноразовым кодом
# ---------------------------------------------------------------------------


@router.post(
    "/auth/register/request-code",
    status_code=202,
    response_model=AuthMessageOut,
)
def register_request_code(
    payload: AuthRegisterRequestCode,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_db),
):
    email = normalize_email(payload.email)
    if not is_valid_email(email):
        raise _auth_error(400, "INVALID_EMAIL", "Введите корректный адрес электронной почты.")
    ip = client_ip(request)
    _enforce_limit(
        db,
        action="register_email",
        raw_key=email,
        limit=settings.auth_code_requests_per_hour,
        window_seconds=3600,
        cooldown_seconds=settings.auth_resend_cooldown_seconds,
    )
    _enforce_limit(
        db,
        action="register_ip",
        raw_key=ip,
        limit=settings.auth_ip_requests_per_hour,
        window_seconds=3600,
    )

    existing = _find_user_by_email(db, email)
    if existing is not None:
        queue_email(background_tasks, build_account_exists_email(email, _existing_method(existing)))
        return AuthMessageOut(
            message=REGISTER_GENERIC_MESSAGE,
            retry_after_seconds=settings.auth_resend_cooldown_seconds,
        )

    now = utcnow()
    code = generate_otp()
    code_hash = _code_hash(code)
    expires_at = now + timedelta(seconds=settings.email_verification_ttl_seconds)
    password_hash = hash_password(payload.password)
    pending = db.execute(
        select(PendingRegistration)
        .where(PendingRegistration.email == email)
        .with_for_update()
    ).scalar_one_or_none()
    if pending is None:
        pending = PendingRegistration(
            email=email,
            password_hash=password_hash,
            name=payload.name,
            code_hash=code_hash,
            code_expires_at=expires_at,
            attempts=0,
            last_sent_at=now,
        )
        db.add(pending)
    else:
        pending.password_hash = password_hash
        pending.name = payload.name
        pending.code_hash = code_hash
        pending.code_expires_at = expires_at
        pending.attempts = 0
        pending.last_sent_at = now
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        # Параллельный запрос уже создал заявку — обновляем её код.
        pending = db.execute(
            select(PendingRegistration)
            .where(PendingRegistration.email == email)
            .with_for_update()
        ).scalar_one_or_none()
        if pending is not None:
            pending.password_hash = password_hash
            pending.name = payload.name
            pending.code_hash = code_hash
            pending.code_expires_at = expires_at
            pending.attempts = 0
            pending.last_sent_at = now
            db.commit()
    queue_email(background_tasks, build_verification_email(email, code))
    return AuthMessageOut(
        message=REGISTER_GENERIC_MESSAGE,
        retry_after_seconds=settings.auth_resend_cooldown_seconds,
    )


@router.post("/auth/register/resend-code", status_code=202, response_model=AuthMessageOut)
def register_resend_code(
    payload: AuthEmailRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_db),
):
    email = normalize_email(payload.email)
    if not is_valid_email(email):
        raise _auth_error(400, "INVALID_EMAIL", "Введите корректный адрес электронной почты.")
    _enforce_limit(
        db,
        action="register_email",
        raw_key=email,
        limit=settings.auth_code_requests_per_hour,
        window_seconds=3600,
        cooldown_seconds=settings.auth_resend_cooldown_seconds,
    )
    _enforce_limit(
        db,
        action="register_ip",
        raw_key=client_ip(request),
        limit=settings.auth_ip_requests_per_hour,
        window_seconds=3600,
    )

    if _find_user_by_email(db, email) is not None:
        queue_email(background_tasks, build_account_exists_email(email))
    else:
        pending = db.execute(
            select(PendingRegistration)
            .where(PendingRegistration.email == email)
            .with_for_update()
        ).scalar_one_or_none()
        if pending is not None:
            now = utcnow()
            code = generate_otp()
            pending.code_hash = _code_hash(code)
            pending.code_expires_at = now + timedelta(
                seconds=settings.email_verification_ttl_seconds
            )
            pending.attempts = 0
            pending.last_sent_at = now
            db.commit()
            queue_email(background_tasks, build_verification_email(email, code))
    return AuthMessageOut(
        message=REGISTER_GENERIC_MESSAGE,
        retry_after_seconds=settings.auth_resend_cooldown_seconds,
    )


@router.post("/auth/register/verify-code", response_model=AuthMessageOut)
def register_verify_code(
    payload: AuthRegisterVerifyCode,
    db: Session = Depends(get_db),
):
    email = normalize_email(payload.email)
    if not is_valid_email(email):
        raise _auth_error(400, "INVALID_CODE", INVALID_CODE_MESSAGE)
    pending = db.execute(
        select(PendingRegistration)
        .where(PendingRegistration.email == email)
        .with_for_update()
    ).scalar_one_or_none()
    now = utcnow()
    if pending is None:
        raise _auth_error(400, "INVALID_CODE", INVALID_CODE_MESSAGE)
    if pending.attempts >= settings.email_code_max_attempts:
        raise _auth_error(400, "CODE_ATTEMPTS_EXCEEDED", INVALID_CODE_MESSAGE)
    if pending.code_expires_at <= now:
        raise _auth_error(400, "CODE_EXPIRED", INVALID_CODE_MESSAGE)
    if not hmac.compare_digest(pending.code_hash, _code_hash(payload.code)):
        pending.attempts += 1
        db.commit()
        raise _auth_error(400, "INVALID_CODE", INVALID_CODE_MESSAGE)

    if _find_user_by_email(db, email) is not None:
        db.delete(pending)
        db.commit()
        raise _auth_error(
            409,
            "EMAIL_TAKEN",
            "Этот адрес уже зарегистрирован. Войдите или восстановите пароль.",
        )

    user = User(
        email=email,
        password_hash=pending.password_hash,
        name=pending.name,
        email_verified_at=now,
        email_source="LOCAL",
    )
    db.delete(pending)
    db.add(user)
    try:
        db.flush()
        db.add(OnboardingState(user_id=user.id, device_type="WEB", status="PENDING"))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _auth_error(
            400,
            "REGISTRATION_FAILED",
            "Не удалось завершить регистрацию. Начните заново.",
        )
    return AuthMessageOut(message="Почта подтверждена. Теперь можно войти.")


# ---------------------------------------------------------------------------
# Вход по email и обмен Яндекс-токена
# ---------------------------------------------------------------------------


@router.post("/auth/login", response_model=AuthResponse)
def login(
    payload: AuthLogin,
    request: Request,
    db: Session = Depends(get_db),
):
    email = normalize_email(payload.email)
    ip = client_ip(request)
    limit_key = f"{email}|{ip}"
    try:
        check_rate_limit(
            db,
            action="login_fail",
            raw_key=limit_key,
            limit=settings.auth_login_failures_per_window,
            window_seconds=settings.auth_login_failure_window_seconds,
        )
    except RateLimitExceeded as exc:
        raise _auth_error(
            429,
            "RATE_LIMITED",
            f"Слишком много попыток входа. Попробуйте через {format_retry_after(exc.retry_after)}.",
            retry_after=exc.retry_after,
        )

    user = _find_user_by_email(db, email) if is_valid_email(email) else None
    if user is None:
        verify_password(payload.password, _DUMMY_PASSWORD_HASH)
        ok = False
    else:
        ok = bool(
            user.email
            and user.email_verified_at is not None
            and user.password_hash
            and verify_password(payload.password, user.password_hash)
        )
    if not ok:
        record_rate_limit_event(db, action="login_fail", raw_key=limit_key)
        raise _auth_error(401, "INVALID_CREDENTIALS", "Неверный email или пароль")
    clear_rate_limit(db, action="login_fail", raw_key=limit_key)
    return _token_response(user)


@router.post("/auth/yandex/exchange", response_model=AuthResponse)
def yandex_exchange(
    payload: YandexExchangeIn,
    db: Session = Depends(get_db),
):
    try:
        user = resolve_yandex_user(payload.access_token, db)
    except YandexAuthError as exc:
        if exc.existing_user is not None:
            raise _provider_conflict(exc.existing_user, "EMAIL_CONFLICT") from None
        status_code = {
            "invalid_token": 401,
            "email_required": 400,
            "email_conflict": 409,
        }.get(exc.code, 401)
        raise _auth_error(status_code, exc.code.upper(), exc.message)
    return _token_response(user)


# ---------------------------------------------------------------------------
# Восстановление пароля
# ---------------------------------------------------------------------------


@router.post(
    "/auth/password-reset/request",
    status_code=202,
    response_model=AuthMessageOut,
)
def password_reset_request(
    payload: AuthEmailRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_db),
):
    email = normalize_email(payload.email)
    ip = client_ip(request)
    _enforce_limit(
        db,
        action="reset_ip",
        raw_key=ip,
        limit=settings.auth_ip_requests_per_hour,
        window_seconds=3600,
    )
    if is_valid_email(email):
        _enforce_limit(
            db,
            action="reset_email",
            raw_key=email,
            limit=settings.auth_reset_requests_per_hour,
            window_seconds=3600,
            cooldown_seconds=settings.auth_resend_cooldown_seconds,
        )
        user = _find_user_by_email(db, email)
        if user is not None and user.email and user.email_verified_at is not None:
            now = utcnow()
            db.execute(
                update(PasswordResetToken)
                .where(
                    PasswordResetToken.user_id == user.id,
                    PasswordResetToken.used_at.is_(None),
                    PasswordResetToken.revoked_at.is_(None),
                )
                .values(revoked_at=now)
            )
            raw_token = generate_reset_token()
            token = PasswordResetToken(
                user_id=user.id,
                token_hash=_reset_hash(raw_token),
                expires_at=now
                + timedelta(seconds=settings.password_reset_ttl_seconds),
            )
            db.add(token)
            db.flush()
            token_id = token.id
            target_email = user.email
            db.commit()
            queue_email(
                background_tasks,
                build_password_reset_email(target_email, raw_token, token_id),
            )
    return AuthMessageOut(
        message=RESET_GENERIC_MESSAGE,
        retry_after_seconds=settings.auth_resend_cooldown_seconds,
    )


@router.post(
    "/auth/password-reset/validate",
    response_model=PasswordResetValidateOut,
)
def password_reset_validate(
    payload: PasswordResetValidateIn,
    db: Session = Depends(get_db),
):
    now = utcnow()
    token = db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == _reset_hash(payload.token)
        )
    ).scalar_one_or_none()
    if (
        token is None
        or token.used_at is not None
        or token.revoked_at is not None
        or token.expires_at <= now
    ):
        raise _auth_error(410, "RESET_LINK_INVALID", INVALID_RESET_LINK_MESSAGE)
    user = db.get(User, token.user_id)
    if user is None or not user.email or user.email_verified_at is None:
        raise _auth_error(410, "RESET_LINK_INVALID", INVALID_RESET_LINK_MESSAGE)
    return PasswordResetValidateOut(valid=True)


@router.post("/auth/password-reset/confirm", status_code=204)
def password_reset_confirm(
    payload: PasswordResetConfirmIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> Response:
    now = utcnow()
    token = db.execute(
        select(PasswordResetToken)
        .where(PasswordResetToken.token_hash == _reset_hash(payload.token))
        .with_for_update()
    ).scalar_one_or_none()
    if (
        token is None
        or token.used_at is not None
        or token.revoked_at is not None
        or token.expires_at <= now
    ):
        db.rollback()
        raise _auth_error(410, "RESET_LINK_INVALID", INVALID_RESET_LINK_MESSAGE)
    user = db.get(User, token.user_id)
    if user is None or not user.email or user.email_verified_at is None:
        db.rollback()
        raise _auth_error(410, "RESET_LINK_INVALID", INVALID_RESET_LINK_MESSAGE)

    # Хэшируем пароль только после проверки токена и под блокировкой строки:
    # из двух одновременных запросов успевает только первый.
    new_hash = hash_password(payload.new_password)
    user.password_hash = new_hash
    user.token_version = int(user.token_version or 0) + 1
    token.used_at = now
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.id != token.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    target_email = user.email
    db.commit()
    queue_email(background_tasks, build_password_changed_email(target_email))
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Смена / привязка почты в личном кабинете
# ---------------------------------------------------------------------------


@router.post(
    "/users/me/email/request-code",
    status_code=202,
    response_model=AuthMessageOut,
)
def email_change_request_code(
    payload: EmailChangeRequestIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.email_source == "YANDEX":
        raise _auth_error(
            400,
            "YANDEX_EMAIL_MANAGED",
            "Почта аккаунта управляется в Яндексе. Измените её в настройках Яндекс ID.",
        )
    new_email = normalize_email(payload.new_email)
    if not is_valid_email(new_email):
        raise _auth_error(400, "INVALID_EMAIL", "Введите корректный адрес электронной почты.")
    if normalize_email(user.email) == new_email:
        raise _auth_error(400, "SAME_EMAIL", "Этот адрес уже указан в профиле.")
    initial_vk_email = bool(user.vk_id and not user.email and not user.password_hash)
    if not initial_vk_email and (not payload.current_password or not verify_password(
        payload.current_password, user.password_hash
    )):
        raise _auth_error(400, "INVALID_PASSWORD", "Неверный текущий пароль.")
    conflict = _find_user_by_email(db, new_email)
    if conflict is not None and conflict.id != user.id:
        raise _auth_error(409, "EMAIL_TAKEN", "Этот адрес уже используется другим аккаунтом.")

    _enforce_limit(
        db,
        action="email_change",
        raw_key=str(user.id),
        limit=5,
        window_seconds=3600,
        cooldown_seconds=settings.auth_resend_cooldown_seconds,
    )
    return _queue_email_change(db, user, new_email, background_tasks)


def _queue_email_change(
    db: Session, user: User, new_email: str, background_tasks: BackgroundTasks,
) -> AuthMessageOut:
    now = utcnow()
    code = generate_otp()
    request_row = db.execute(
        select(EmailChangeRequest)
        .where(EmailChangeRequest.user_id == user.id)
        .with_for_update()
    ).scalar_one_or_none()
    expires_at = now + timedelta(seconds=settings.email_verification_ttl_seconds)
    if request_row is None:
        request_row = EmailChangeRequest(
            user_id=user.id,
            new_email=new_email,
            code_hash=_code_hash(code),
            code_expires_at=expires_at,
            attempts=0,
            last_sent_at=now,
        )
        db.add(request_row)
    else:
        request_row.new_email = new_email
        request_row.code_hash = _code_hash(code)
        request_row.code_expires_at = expires_at
        request_row.attempts = 0
        request_row.last_sent_at = now
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _auth_error(409, "EMAIL_CHANGE_IN_PROGRESS", "Попробуйте запросить код ещё раз.")
    queue_email(background_tasks, build_email_change_code_email(new_email, code))
    return AuthMessageOut(
        message="Мы отправили код подтверждения на новый адрес.",
        retry_after_seconds=settings.auth_resend_cooldown_seconds,
    )


@router.post("/users/me/email/confirm", response_model=AuthMessageOut)
def email_change_confirm(
    payload: EmailChangeConfirmIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.refresh(user, with_for_update=True)
    request_row = db.execute(
        select(EmailChangeRequest)
        .where(EmailChangeRequest.user_id == user.id)
        .with_for_update()
    ).scalar_one_or_none()
    now = utcnow()
    if request_row is None:
        raise _auth_error(400, "INVALID_CODE", INVALID_CODE_MESSAGE)
    if payload.expected_email and normalize_email(payload.expected_email) != request_row.new_email:
        raise _auth_error(409, "EMAIL_REQUEST_CHANGED", "Запрос смены почты изменился. Запросите новый код.")
    if request_row.attempts >= settings.email_code_max_attempts:
        raise _auth_error(400, "CODE_ATTEMPTS_EXCEEDED", INVALID_CODE_MESSAGE)
    if request_row.code_expires_at <= now:
        raise _auth_error(400, "CODE_EXPIRED", INVALID_CODE_MESSAGE)
    if not hmac.compare_digest(request_row.code_hash, _code_hash(payload.code)):
        request_row.attempts += 1
        db.commit()
        raise _auth_error(400, "INVALID_CODE", INVALID_CODE_MESSAGE)

    new_email = request_row.new_email
    conflict = _find_user_by_email(db, new_email)
    if conflict is not None and conflict.id != user.id:
        raise _auth_error(409, "EMAIL_TAKEN", "Этот адрес уже используется другим аккаунтом.")
    old_email = user.email
    user.email = new_email
    user.email_verified_at = now
    user.email_source = "LOCAL"
    db.delete(request_row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _auth_error(409, "EMAIL_TAKEN", "Этот адрес уже используется другим аккаунтом.")
    queue_email(background_tasks, build_email_changed_email(new_email, new_email, is_new_address=True))
    if old_email:
        queue_email(
            background_tasks,
            build_email_changed_email(old_email, new_email, is_new_address=False),
        )
    return AuthMessageOut(message="Почта изменена.")


def _review_changes(review: ProviderProfileReview, user: User) -> dict:
    if getattr(user, _PROVIDER_COLUMNS[review.provider].key) != review.subject or review.expires_at <= utcnow():
        return {}
    current = profile_values(user)
    return {
        key: {"before": current[key], "after": value}
        for key, value in review.proposed.items()
        if review.baseline.get(key) == current[key] and value != current[key]
    }


@router.get("/users/me/provider-profile")
def get_provider_profile_review(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    reviews = db.scalars(select(ProviderProfileReview).where(
        ProviderProfileReview.user_id == user.id,
        ProviderProfileReview.expires_at > utcnow(),
    ).order_by(ProviderProfileReview.expires_at.desc()))
    for review in reviews:
        changes = _review_changes(review, user)
        if changes:
            if "photo" in changes:
                # Only expose availability. The portraits are fetched separately via authenticated routes.
                changes["photo"] = {"before": "present" if changes["photo"]["before"] else None, "after": "present"}
            return {"provider": review.provider, "version": review.version, "changes": changes,
                    "password_required": bool(user.password_hash)}
    return None


@router.get("/users/me/provider-profile/{provider}/photo")
def get_proposed_photo(
    provider: str, version: str, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    review = db.get(ProviderProfileReview, (user.id, provider))
    if not review or review.version != version or not review.photo_data or "photo" not in _review_changes(review, user):
        raise HTTPException(status_code=404)
    return Response(review.photo_data, media_type=PHOTO_MIME, headers={"Cache-Control": "private, no-store"})


@router.post("/users/me/provider-profile/apply")
def apply_provider_profile(
    payload: ProviderProfileApplyIn, background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    if "email" in payload.fields:
        _enforce_limit(db, action="email_change", raw_key=str(user.id), limit=5, window_seconds=3600,
                       cooldown_seconds=settings.auth_resend_cooldown_seconds)
    db.refresh(user, with_for_update=True)
    review = db.get(ProviderProfileReview, (user.id, payload.provider))
    if not review or review.version != payload.version:
        raise _auth_error(409, "PROFILE_REVIEW_CHANGED", "Предложение изменилось. Откройте его заново.")
    changes = _review_changes(review, user)
    if (not changes and payload.fields) or not payload.fields.issubset(changes):
        raise _auth_error(409, "PROFILE_REVIEW_CHANGED", "Данные профиля изменились. Войдите заново, чтобы сравнить их.")
    pending_email = changes["email"]["after"] if "email" in payload.fields else None
    if pending_email:
        if user.password_hash and not verify_password(payload.current_password or "", user.password_hash):
            raise _auth_error(400, "INVALID_PASSWORD", "Введите текущий пароль ФИНАТИК.")
        if _find_user_by_email(db, pending_email) is not None:
            raise _auth_error(409, "EMAIL_TAKEN", "Этот адрес уже используется другим аккаунтом.")

    if "first_name" in payload.fields:
        user.first_name = changes["first_name"]["after"]
    if "birth_date" in payload.fields:
        user.birth_date = date.fromisoformat(changes["birth_date"]["after"])
    if "photo" in payload.fields:
        user.photo_data = review.photo_data
        user.photo_mime = PHOTO_MIME
        user.photo_url = None
    review.ignored = {**review.ignored, **{
        key: field["after"] for key, field in changes.items() if not (key == "email" and pending_email)
    }}
    review.proposed = {"email": pending_email} if pending_email else {}
    review.baseline = {"email": user.email} if pending_email else {}
    review.photo_data = None
    if pending_email:
        result = _queue_email_change(db, user, pending_email, background_tasks)
        return {"pending_email": pending_email, "retry_after_seconds": result.retry_after_seconds}
    db.commit()
    return {"pending_email": None}
