from __future__ import annotations

import html
import logging
import smtplib
import ssl
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from email.message import EmailMessage as MimeMessage
from email.utils import formataddr, formatdate, make_msgid
from pathlib import Path

from fastapi import BackgroundTasks
from sqlalchemy import update

from config import settings

logger = logging.getLogger(__name__)

BRAND_LOGO_CID = "finatik-brand@finatik.ru"
_BRAND_LOGO_PATH = Path(__file__).resolve().parent / "assets" / "email" / "finatik-brand.png"


class EmailDeliveryError(Exception):
    pass


@dataclass
class OutboundEmail:
    to: str
    subject: str
    text: str
    html: str
    template: str
    # Если письмо со ссылкой сброса не доставлено — отзываем токен.
    revoke_reset_token_id: int | None = None


def _frontend_url(path: str) -> str:
    return f"{(settings.frontend_public_url or 'http://localhost:3000').rstrip('/')}{path}"


def _layout(title: str, body_html: str) -> str:
    return f"""<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;color:#1c1b22;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px;">
    <img src="cid:{BRAND_LOGO_CID}" width="250" height="50" alt="ФИНАТИК"
         style="display:block;width:250px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;margin:0 0 24px;">
    {body_html}
    <p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#8b8a96;">
      Это автоматическое письмо. Не отвечайте на него.
    </p>
  </div>
</body>
</html>"""


def _code_html(code: str, ttl_minutes: int) -> str:
    return f"""
    <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">Подтверждение почты</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">Введите этот код на странице регистрации:</p>
    <div style="font-size:34px;letter-spacing:8px;font-weight:700;text-align:center;padding:16px 8px;border-radius:12px;background:#f0edff;color:#241b6b;">{html.escape(code)}</div>
    <p style="margin:20px 0 0;font-size:14px;line-height:1.5;">Код действует {ttl_minutes} мин. Если вы не регистрировались в ФИНАТИК, просто удалите письмо.</p>
    """


def build_verification_email(to: str, code: str) -> OutboundEmail:
    ttl_minutes = max(1, settings.email_verification_ttl_seconds // 60)
    text = (
        "Подтверждение почты в ФИНАТИК\n\n"
        f"Код подтверждения: {code}\n\n"
        f"Код действует {ttl_minutes} мин. Если вы не регистрировались, удалите это письмо."
    )
    return OutboundEmail(
        to=to,
        subject="Код подтверждения ФИНАТИК",
        text=text,
        html=_layout("Подтверждение почты", _code_html(code, ttl_minutes)),
        template="verify_email",
    )


def build_email_change_code_email(to: str, code: str) -> OutboundEmail:
    ttl_minutes = max(1, settings.email_verification_ttl_seconds // 60)
    text = (
        "Смена почты в ФИНАТИК\n\n"
        f"Код для подтверждения нового адреса: {code}\n\n"
        f"Код действует {ttl_minutes} мин. Если вы не запрашивали смену, удалите это письмо."
    )
    return OutboundEmail(
        to=to,
        subject="Подтверждение новой почты ФИНАТИК",
        text=text,
        html=_layout("Подтверждение новой почты", _code_html(code, ttl_minutes)),
        template="email_change_code",
    )


def build_password_reset_email(
    to: str, token: str, reset_token_id: int | None = None
) -> OutboundEmail:
    ttl_minutes = max(1, settings.password_reset_ttl_seconds // 60)
    # Токен в fragment: не попадает в серверные логи, Referer и аналитику.
    link = _frontend_url(f"/reset-password#token={token}")
    text = (
        "Восстановление пароля в ФИНАТИК\n\n"
        f"Установить новый пароль: {link}\n\n"
        f"Ссылка действует {ttl_minutes} мин и сработает один раз. "
        "Если вы не запрашивали восстановление, ничего не делайте — пароль останется прежним."
    )
    body = f"""
    <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">Восстановление пароля</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">Нажмите на кнопку, чтобы задать новый пароль. Ссылка действует {ttl_minutes} мин и сработает один раз.</p>
    <p style="margin:0 0 20px;"><a href="{html.escape(link)}" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#6c5dd7;color:#ffffff;text-decoration:none;font-weight:700;">Установить новый пароль</a></p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#6f6e7a;word-break:break-all;">Если кнопка не открывается, скопируйте ссылку в браузер:<br>{html.escape(link)}</p>
    <p style="margin:18px 0 0;font-size:14px;line-height:1.5;">Если вы не запрашивали восстановление, ничего не делайте — пароль останется прежним.</p>
    """
    return OutboundEmail(
        to=to,
        subject="Восстановление пароля ФИНАТИК",
        text=text,
        html=_layout("Восстановление пароля", body),
        template="password_reset",
        revoke_reset_token_id=reset_token_id,
    )


def build_password_changed_email(to: str) -> OutboundEmail:
    login_url = _frontend_url("/login")
    forgot_url = _frontend_url("/forgot-password")
    text = (
        "Пароль в ФИНАТИК изменён\n\n"
        "Если это были вы, просто войдите с новым паролем. Все прежние сессии завершены.\n\n"
        f"Вход: {login_url}\n"
        "Если вы не меняли пароль, немедленно восстановите доступ: "
        f"{forgot_url} и обратитесь в поддержку."
    )
    body = f"""
    <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">Пароль изменён</h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">Если это были вы, просто войдите с новым паролем. Все прежние сессии завершены.</p>
    <p style="margin:0 0 16px;"><a href="{html.escape(login_url)}" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#6c5dd7;color:#ffffff;text-decoration:none;font-weight:700;">Войти в ФИНАТИК</a></p>
    <p style="margin:0;font-size:14px;line-height:1.5;">Если вы не меняли пароль, срочно запросите восстановление: <a href="{html.escape(forgot_url)}">{html.escape(forgot_url)}</a>, и обратитесь в поддержку.</p>
    """
    return OutboundEmail(
        to=to,
        subject="Пароль ФИНАТИК изменён",
        text=text,
        html=_layout("Пароль изменён", body),
        template="password_changed",
    )


def build_email_changed_email(to: str, new_email: str, *, is_new_address: bool) -> OutboundEmail:
    if is_new_address:
        title = "Новая почта подтверждена"
        intro = f"Адрес {new_email} теперь используется для входа и восстановления пароля в ФИНАТИК."
    else:
        title = "Почта аккаунта изменена"
        intro = f"Почта вашего аккаунта ФИНАТИК изменена на {new_email}. Если это были не вы, обратитесь в поддержку."
    text = f"{title}\n\n{intro}\n\nЭто автоматическое письмо."
    return OutboundEmail(
        to=to,
        subject=f"{title} — ФИНАТИК",
        text=text,
        html=_layout(title, f'<h1 style="margin:0 0 12px;font-size:24px;">{html.escape(title)}</h1><p style="margin:0;font-size:15px;line-height:1.5;">{html.escape(intro)}</p>'),
        template="email_changed_new" if is_new_address else "email_changed_old",
    )


def build_account_exists_email(to: str) -> OutboundEmail:
    login_url = _frontend_url("/login")
    forgot_url = _frontend_url("/forgot-password")
    text = (
        "Аккаунт ФИНАТИК уже существует\n\n"
        "Кто-то пытался зарегистрироваться с этим адресом. Если это были вы, войдите или восстановите пароль:\n"
        f"Вход: {login_url}\nВосстановление пароля: {forgot_url}\n\n"
        "Если это были не вы, просто удалите письмо."
    )
    body = f"""
    <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">Аккаунт уже существует</h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">Кто-то пытался зарегистрироваться с этим адресом. Если это были вы, войдите или восстановите пароль.</p>
    <p style="margin:0 0 12px;"><a href="{html.escape(login_url)}" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#6c5dd7;color:#ffffff;text-decoration:none;font-weight:700;">Войти</a></p>
    <p style="margin:0;font-size:14px;line-height:1.5;">Забыли пароль? <a href="{html.escape(forgot_url)}">Восстановить доступ</a></p>
    <p style="margin:16px 0 0;font-size:14px;line-height:1.5;">Если это были не вы, просто удалите письмо.</p>
    """
    return OutboundEmail(
        to=to,
        subject="Аккаунт ФИНАТИК уже существует",
        text=text,
        html=_layout("Аккаунт уже существует", body),
        template="account_exists",
    )


def send_email_now(message: OutboundEmail) -> None:
    host = settings.smtp_host
    from_email = settings.smtp_from_email or settings.smtp_username
    if not host or not from_email:
        raise EmailDeliveryError("SMTP is not configured")

    mime = MimeMessage()
    mime["From"] = formataddr((settings.smtp_from_name or "", from_email))
    mime["To"] = message.to
    mime["Subject"] = message.subject
    mime["Date"] = formatdate(localtime=True)
    sender_domain = from_email.rsplit("@", 1)[-1] if "@" in from_email else None
    mime["Message-ID"] = make_msgid(domain=sender_domain)
    if settings.smtp_reply_to:
        mime["Reply-To"] = settings.smtp_reply_to
    mime.set_content(message.text)
    mime.add_alternative(message.html, subtype="html")
    html_part = mime.get_body(preferencelist=("html",))
    if html_part is not None and _BRAND_LOGO_PATH.is_file():
        html_part.add_related(
            _BRAND_LOGO_PATH.read_bytes(),
            maintype="image",
            subtype="png",
            cid=f"<{BRAND_LOGO_CID}>",
            filename="finatik-brand.png",
            disposition="inline",
        )

    try:
        if settings.smtp_ssl:
            with smtplib.SMTP_SSL(
                host,
                settings.smtp_port,
                timeout=settings.smtp_timeout_seconds,
                context=ssl.create_default_context(),
            ) as server:
                _smtp_send(server, mime)
        else:
            with smtplib.SMTP(
                host,
                settings.smtp_port,
                timeout=settings.smtp_timeout_seconds,
            ) as server:
                server.ehlo()
                if settings.smtp_use_tls:
                    server.starttls(context=ssl.create_default_context())
                    server.ehlo()
                _smtp_send(server, mime)
    except Exception as exc:
        raise EmailDeliveryError(f"SMTP delivery failed: {type(exc).__name__}") from exc


def _smtp_send(server: smtplib.SMTP, mime: MimeMessage) -> None:
    if settings.smtp_username:
        server.login(settings.smtp_username, settings.smtp_password or "")
    server.send_message(mime)


def _revoke_undelivered_reset_token(token_id: int | None) -> None:
    if token_id is None:
        return
    from db import SessionLocal
    from models import PasswordResetToken

    db = SessionLocal()
    try:
        db.execute(
            update(PasswordResetToken)
            .where(
                PasswordResetToken.id == token_id,
                PasswordResetToken.used_at.is_(None),
            )
            .values(revoked_at=datetime.now(timezone.utc))
        )
        db.commit()
    finally:
        db.close()


def deliver_email(message: OutboundEmail) -> bool:
    """Доставляет письмо синхронно (используется фоновой задачей и тестами)."""
    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            send_email_now(message)
            return True
        except EmailDeliveryError as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(0.5)
    logger.error(
        "Email delivery failed template=%s error=%s",
        message.template,
        type(last_exc).__name__ if last_exc else "unknown",
    )
    _revoke_undelivered_reset_token(message.revoke_reset_token_id)
    return False


def _deliver_in_background(message: OutboundEmail) -> None:
    deliver_email(message)


def queue_email(background_tasks: BackgroundTasks | None, message: OutboundEmail) -> None:
    if background_tasks is None:
        # Удобно для тестов/CLI: доставка происходит сразу, но ошибки не пробрасываются.
        deliver_email(message)
        return
    background_tasks.add_task(_deliver_in_background, message)
