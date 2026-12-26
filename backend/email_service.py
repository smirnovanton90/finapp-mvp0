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

from fastapi import BackgroundTasks
from sqlalchemy import update

from config import settings

logger = logging.getLogger(__name__)

# Иконка письма лежит в public-ассетах frontend и подключается по HTTPS.
# Внешний URL не создаёт MIME-вложение, поэтому Gmail не показывает её как файл.
_BRAND_ICON_URL_PATH = "/images/email/finatik-icon.png"

# Палитра письма. Внешний фон прозрачный (без заливки), чтобы письмо
# выглядело как отдельная тёмная карточка на фоне почтового клиента.
CARD_BG = "#17132B"
CARD_BORDER = "#3D3175"
HEADING = "#FFFFFF"
TEXT = "#DAD6EA"
MUTED = "#A9A3C2"
FOOTER = "#918AB0"
LINK = "#C4B5FF"
BUTTON_BG = "#6C5DD7"
BUTTON_BORDER = "#8474EE"
CODE_BG = "#2B2354"
CODE_BORDER = "#4B3B91"
CODE_TEXT = "#FFFFFF"

# Стандартные радиусы приложения: крупная карточка 24px, кнопка 10px.
CARD_RADIUS = "24px"
BUTTON_RADIUS = "10px"
CODE_RADIUS = "12px"

_BRAND_FONT_STACK = "'CodecProVariable', 'Segoe UI', Arial, Helvetica, sans-serif"
_BODY_FONT_STACK = "Arial, Helvetica, sans-serif"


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


def _email_icon_url() -> str:
    # Для локальной отправки писем на реальные ящики можно задать публичный
    # URL иконки через EMAIL_ICON_URL, иначе берём её с frontend.
    return (settings.email_icon_url or _frontend_url(_BRAND_ICON_URL_PATH)).strip()


def _brand_header_html() -> str:
    icon_url = html.escape(_email_icon_url(), quote=True)
    return f"""
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
      <tr>
        <td valign="middle" style="padding:0 14px 0 0;">
          <img src="{icon_url}" width="42" height="42" alt=""
               style="display:block;width:42px;height:42px;border:0;outline:none;text-decoration:none;">
        </td>
        <td valign="middle" style="font-family:{_BRAND_FONT_STACK};font-size:30px;line-height:34px;font-weight:700;letter-spacing:0.01em;color:{HEADING};mso-line-height-rule:exactly;">
          ФИНАТИК
        </td>
      </tr>
    </table>
    """


def _button_html(url: str, label: str) -> str:
    safe_url = html.escape(url, quote=True)
    return f"""
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;margin:0 0 20px;">
      <tr>
        <td align="center" bgcolor="{BUTTON_BG}"
            style="width:100%;background-color:{BUTTON_BG};border:1px solid {BUTTON_BORDER};border-radius:{BUTTON_RADIUS};mso-padding-alt:14px 22px;">
          <a href="{safe_url}" target="_blank" rel="noopener"
             style="display:block;width:100%;box-sizing:border-box;padding:14px 22px;border-radius:{BUTTON_RADIUS};background-color:{BUTTON_BG};color:#FFFFFF;font-family:{_BODY_FONT_STACK};font-size:15px;line-height:20px;font-weight:700;text-align:center;text-decoration:none;">
            {html.escape(label)}
          </a>
        </td>
      </tr>
    </table>
    """


def _layout(title: str, body_html: str) -> str:
    font_url = html.escape(
        _frontend_url("/fonts/3_CodecProVariable-Regular.ttf"), quote=True
    )
    return f"""<!doctype html>
<html lang="ru" class="email-root">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <!-- Gmail iOS/Android не должен принудительно инвертировать письмо:
       meta "light only" отключает инверсию; CSS color-scheme сообщает
       Apple Mail и другим клиентам, что можно использовать их тёмную тему.
       Внешний фон по умолчанию прозрачный — остаётся только карточка. -->
  <meta name="color-scheme" content="light only">
  <title>{html.escape(title)}</title>
  <style>
    :root {{
      color-scheme: light dark;
    }}
    @font-face {{
      font-family: 'CodecProVariable';
      src: url('{font_url}') format('truetype');
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }}
    /* Клиенты с поддержкой prefers-color-scheme (Apple Mail, Thunderbird):
       в тёмной теме заливаем внешний фон системным тёмным цветом, чтобы
       он сливался с фоном клиента и вокруг оставалась только карточка. */
    @media (prefers-color-scheme: dark) {{
      html.email-root,
      body.email-body,
      center.email-outer,
      table.email-outer-table,
      td.email-outer-cell {{
        background-color: #1C1C1E !important;
      }}
    }}
    /* Gmail iOS/Android удаляет prefers-color-scheme и при meta "light only"
       рисует белый холст. На мобильной ширине заливаем внешний фон цветом
       тёмного интерфейса Gmail — на тёмной теме он сливается с ним. */
    @media (max-width: 600px) {{
      html.email-root,
      body.email-body,
      center.email-outer,
      table.email-outer-table,
      td.email-outer-cell {{
        background-color: #1C1C1E !important;
      }}
    }}
    /* В мобильной светлой теме клиентов, поддерживающих color-scheme,
       оставляем фон прозрачным (Gmail эти media-запросы не применяет). */
    @media (max-width: 600px) and (prefers-color-scheme: light) {{
      html.email-root,
      body.email-body,
      center.email-outer,
      table.email-outer-table,
      td.email-outer-cell {{
        background-color: transparent !important;
      }}
    }}
  </style>
</head>
<body class="email-body" style="margin:0;padding:0;background-color:transparent;font-family:{_BODY_FONT_STACK};color:{TEXT};">
  <center class="email-outer" style="width:100%;background-color:transparent;">
    <table class="email-outer-table" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="width:100%;background-color:transparent;border-collapse:collapse;">
      <tr>
        <td class="email-outer-cell" align="center" style="padding:24px 12px;">
          <!-- Заливка, рамка и скругление — на одном внешнем блоке.
               Внутренние ячейки без фона, иначе Gmail рисует квадратные углы. -->
          <div class="email-card" style="width:100%;max-width:600px;margin:0 auto;background-color:{CARD_BG};border:1px solid {CARD_BORDER};border-radius:{CARD_RADIUS};box-sizing:border-box;overflow:hidden;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="padding:32px 32px 0 32px;">
                  {_brand_header_html()}
                </td>
              </tr>
              <tr>
                <td style="padding:24px 32px 0 32px;color:{TEXT};font-family:{_BODY_FONT_STACK};font-size:15px;line-height:1.55;">
                  {body_html}
                </td>
              </tr>
              <tr>
                <td style="padding:24px 32px 32px 32px;color:{FOOTER};font-family:{_BODY_FONT_STACK};font-size:12px;line-height:1.5;">
                  Это автоматическое письмо. Не отвечайте на него.
                </td>
              </tr>
            </table>
          </div>
        </td>
      </tr>
    </table>
  </center>
</body>
</html>"""


def _code_html(
    title: str,
    code: str,
    ttl_minutes: int,
    *,
    intro: str,
    footnote: str,
) -> str:
    return f"""
    <h1 style="margin:0 0 12px;font-family:{_BODY_FONT_STACK};font-size:24px;line-height:1.25;font-weight:700;color:{HEADING};">
      {html.escape(title)}
    </h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:{TEXT};">{html.escape(intro)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 20px;">
      <tr>
        <td align="center" bgcolor="{CODE_BG}"
            style="padding:16px 8px;background-color:{CODE_BG};border:1px solid {CODE_BORDER};border-radius:{CODE_RADIUS};font-family:{_BODY_FONT_STACK};font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;color:{CODE_TEXT};mso-line-height-rule:exactly;">
          {html.escape(code)}
        </td>
      </tr>
    </table>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.55;color:{TEXT};">
      Код действует {ttl_minutes} мин. {html.escape(footnote)}
    </p>
    """


def build_verification_email(to: str, code: str) -> OutboundEmail:
    ttl_minutes = max(1, settings.email_verification_ttl_seconds // 60)
    text = (
        "Подтверждение почты в ФИНАТИК\n\n"
        f"Код подтверждения: {code}\n\n"
        f"Код действует {ttl_minutes} мин. Если вы не регистрировались, удалите это письмо."
    )
    body = _code_html(
        "Подтверждение почты",
        code,
        ttl_minutes,
        intro="Введите этот код на странице регистрации:",
        footnote="Если вы не регистрировались в ФИНАТИК, просто удалите письмо.",
    )
    return OutboundEmail(
        to=to,
        subject="Код подтверждения ФИНАТИК",
        text=text,
        html=_layout("Подтверждение почты", body),
        template="verify_email",
    )


def build_email_change_code_email(to: str, code: str) -> OutboundEmail:
    ttl_minutes = max(1, settings.email_verification_ttl_seconds // 60)
    text = (
        "Смена почты в ФИНАТИК\n\n"
        f"Код для подтверждения нового адреса: {code}\n\n"
        f"Код действует {ttl_minutes} мин. Если вы не запрашивали смену, удалите это письмо."
    )
    body = _code_html(
        "Подтверждение новой почты",
        code,
        ttl_minutes,
        intro="Введите этот код в личном кабинете, чтобы подтвердить новый адрес:",
        footnote="Если вы не запрашивали смену почты, просто удалите письмо.",
    )
    return OutboundEmail(
        to=to,
        subject="Подтверждение новой почты ФИНАТИК",
        text=text,
        html=_layout("Подтверждение новой почты", body),
        template="email_change_code",
    )


def build_password_reset_email(
    to: str, token: str, reset_token_id: int | None = None
) -> OutboundEmail:
    ttl_minutes = max(1, settings.password_reset_ttl_seconds // 60)
    # Токен в fragment: не попадает в серверные логи, Referer и аналитику.
    link = _frontend_url(f"/reset-password#token={token}")
    safe_link = html.escape(link, quote=True)
    text = (
        "Восстановление пароля в ФИНАТИК\n\n"
        f"Установить новый пароль: {link}\n\n"
        f"Ссылка действует {ttl_minutes} мин и сработает один раз. "
        "Если вы не запрашивали восстановление, ничего не делайте — пароль останется прежним."
    )
    body = f"""
    <h1 style="margin:0 0 12px;font-family:{_BODY_FONT_STACK};font-size:24px;line-height:1.25;font-weight:700;color:{HEADING};">
      Восстановление пароля
    </h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:{TEXT};">
      Нажмите на кнопку, чтобы задать новый пароль. Ссылка действует {ttl_minutes} мин и сработает один раз.
    </p>
    {_button_html(link, "Установить новый пароль")}
    <p style="margin:0 0 18px;font-size:13px;line-height:1.55;color:{MUTED};word-break:break-all;">
      Если кнопка не открывается, скопируйте ссылку в браузер:<br>
      <a href="{safe_link}" target="_blank" rel="noopener" style="color:{LINK};text-decoration:underline;">{html.escape(link)}</a>
    </p>
    <p style="margin:0;font-size:14px;line-height:1.55;color:{TEXT};">
      Если вы не запрашивали восстановление, ничего не делайте — пароль останется прежним.
    </p>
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
    safe_forgot_url = html.escape(forgot_url, quote=True)
    text = (
        "Пароль в ФИНАТИК изменён\n\n"
        "Если это были вы, просто войдите с новым паролем. Все прежние сессии завершены.\n\n"
        f"Вход: {login_url}\n"
        "Если вы не меняли пароль, немедленно восстановите доступ: "
        f"{forgot_url} и обратитесь в поддержку."
    )
    body = f"""
    <h1 style="margin:0 0 12px;font-family:{_BODY_FONT_STACK};font-size:24px;line-height:1.25;font-weight:700;color:{HEADING};">
      Пароль изменён
    </h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:{TEXT};">
      Если это были вы, просто войдите с новым паролем. Все прежние сессии завершены.
    </p>
    {_button_html(login_url, "Войти в ФИНАТИК")}
    <p style="margin:0;font-size:14px;line-height:1.55;color:{TEXT};">
      Если вы не меняли пароль, срочно запросите восстановление:
      <a href="{safe_forgot_url}" target="_blank" rel="noopener" style="color:{LINK};text-decoration:underline;">{html.escape(forgot_url)}</a>,
      и обратитесь в поддержку.
    </p>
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
    body = f"""
    <h1 style="margin:0 0 12px;font-family:{_BODY_FONT_STACK};font-size:24px;line-height:1.25;font-weight:700;color:{HEADING};">
      {html.escape(title)}
    </h1>
    <p style="margin:0 0 8px;font-size:15px;line-height:1.55;color:{TEXT};">{html.escape(intro)}</p>
    """
    return OutboundEmail(
        to=to,
        subject=f"{title} — ФИНАТИК",
        text=text,
        html=_layout(title, body),
        template="email_changed_new" if is_new_address else "email_changed_old",
    )


def build_account_exists_email(to: str) -> OutboundEmail:
    login_url = _frontend_url("/login")
    forgot_url = _frontend_url("/forgot-password")
    safe_forgot_url = html.escape(forgot_url, quote=True)
    text = (
        "Аккаунт ФИНАТИК уже существует\n\n"
        "Кто-то пытался зарегистрироваться с этим адресом. Если это были вы, войдите или восстановите пароль:\n"
        f"Вход: {login_url}\nВосстановление пароля: {forgot_url}\n\n"
        "Если это были не вы, просто удалите письмо."
    )
    body = f"""
    <h1 style="margin:0 0 12px;font-family:{_BODY_FONT_STACK};font-size:24px;line-height:1.25;font-weight:700;color:{HEADING};">
      Аккаунт уже существует
    </h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:{TEXT};">
      Кто-то пытался зарегистрироваться с этим адресом. Если это были вы, войдите или восстановите пароль.
    </p>
    {_button_html(login_url, "Войти")}
    <p style="margin:0;font-size:14px;line-height:1.55;color:{TEXT};">
      Забыли пароль?
      <a href="{safe_forgot_url}" target="_blank" rel="noopener" style="color:{LINK};text-decoration:underline;">Восстановить доступ</a>
    </p>
    <p style="margin:16px 0 0;font-size:14px;line-height:1.55;color:{TEXT};">
      Если это были не вы, просто удалите письмо.
    </p>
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
