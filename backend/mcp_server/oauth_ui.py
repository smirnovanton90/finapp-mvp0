"""MCP OAuth browser UI APIs + HTML fallback (login/consent).

Preferred path: frontend AuthShell pages at FRONTEND_PUBLIC_URL/oauth/mcp
reuse NextAuth session so already-logged-in users skip login.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from html import escape
from fastapi import APIRouter, Depends, Form, HTTPException, Query
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from auth import (
    YandexAuthError,
    get_current_user,
    is_valid_email,
    normalize_email,
    resolve_yandex_user,
    verify_password,
)
from config import settings
from db import SessionLocal
from models import McpOAuthClient, User
from mcp_server.oauth_provider import FinaticOAuthProvider, get_login_session

router = APIRouter(tags=["mcp-oauth"])

_provider = FinaticOAuthProvider()

YANDEX_AUTHORIZE_URL = "https://oauth.yandex.ru/authorize"
YANDEX_TOKEN_URL = "https://oauth.yandex.ru/token"
YANDEX_SCOPES = "login:info login:email login:birthday"

SCOPE_COPY: dict[str, tuple[str, str]] = {
    "mcp:read": (
        "Просмотр ваших данных",
        "Активы и обязательства, категории, контрагенты и транзакции. "
        "Эти данные позволят нейросети строить аналитику и точнее вносить новые операции.",
    ),
    "mcp:write": (
        "Создание и изменение операций",
        "Нейросеть сможет создавать фактические и плановые транзакции "
        "(в том числе с разделением по категориям, например по позициям чека), "
        "оформлять долговые операции и погашения кредитов, редактировать и "
        "подтверждать операции (в том числе массово) и удалять транзакции. "
        "Новые операции создаются в неподтверждённом статусе.",
    ),
}


class McpOAuthPermissionOut(BaseModel):
    id: str
    title: str
    description: str


class McpOAuthUserOut(BaseModel):
    id: int
    name: str | None = None
    email: str | None = None


class McpOAuthContextOut(BaseModel):
    session: str
    client_name: str
    scopes: list[str]
    permissions: list[McpOAuthPermissionOut]
    user: McpOAuthUserOut | None = None


class McpOAuthAttachIn(BaseModel):
    session: str


class McpOAuthConsentIn(BaseModel):
    session: str
    decision: str = Field(pattern="^(approve|deny)$")


class McpOAuthRedirectOut(BaseModel):
    redirect_url: str


def _looks_like_id(value: str) -> bool:
    v = value.strip()
    return len(v) >= 32 and all(c in "0123456789abcdefABCDEF-" for c in v)


def _client_label(params: dict | None, db=None, client_id: str | None = None) -> str:
    name = ((params or {}).get("client_name") or "").strip()
    if name and not _looks_like_id(name):
        return name
    cid = client_id or (params or {}).get("client_id")
    if db is not None and cid:
        row = db.get(McpOAuthClient, cid)
        if row and row.client_name and not _looks_like_id(row.client_name):
            return row.client_name.strip()
    return "нейросети"


def _permissions(scopes: list[str]) -> list[McpOAuthPermissionOut]:
    ordered = [s for s in ("mcp:read", "mcp:write") if s in scopes]
    for s in scopes:
        if s not in ordered:
            ordered.append(s)
    if not ordered:
        ordered = ["mcp:read"]
    out: list[McpOAuthPermissionOut] = []
    for scope in ordered:
        title, desc = SCOPE_COPY.get(
            scope,
            ("Дополнительный доступ", "Дополнительное разрешение для работы с вашими данными."),
        )
        out.append(McpOAuthPermissionOut(id=scope, title=title, description=desc))
    return out


def _user_out(user: User) -> McpOAuthUserOut:
    return McpOAuthUserOut(
        id=user.id,
        name=user.name or user.first_name or user.email,
        email=user.email,
    )


def _frontend_login_url(session: str) -> str | None:
    front = (settings.frontend_public_url or "").rstrip("/")
    if not front:
        return None
    return f"{front}/oauth/mcp?{urllib.parse.urlencode({'session': session})}"


def _frontend_consent_url(session: str) -> str | None:
    front = (settings.frontend_public_url or "").rstrip("/")
    if not front:
        return None
    return f"{front}/oauth/mcp/consent?{urllib.parse.urlencode({'session': session})}"


# --- JSON API for frontend AuthShell pages ---------------------------------


@router.get("/oauth/mcp/context", response_model=McpOAuthContextOut)
def oauth_mcp_context(session: str = Query(...)):
    db = SessionLocal()
    try:
        row = get_login_session(db, session)
        if not row:
            raise HTTPException(status_code=400, detail="Сессия недействительна или истекла")
        params = dict(row.params or {})
        scopes = list(params.get("scopes") or [])
        user_out = None
        if row.user_id is not None:
            user = db.get(User, int(row.user_id))
            if user:
                user_out = _user_out(user)
        return McpOAuthContextOut(
            session=session,
            client_name=_client_label(params, db=db, client_id=row.client_id),
            scopes=scopes,
            permissions=_permissions(scopes),
            user=user_out,
        )
    finally:
        db.close()


@router.post("/oauth/mcp/attach", response_model=McpOAuthContextOut)
def oauth_mcp_attach(
    body: McpOAuthAttachIn,
    user: User = Depends(get_current_user),
):
    db = SessionLocal()
    try:
        row = get_login_session(db, body.session)
        if not row:
            raise HTTPException(status_code=400, detail="Сессия недействительна или истекла")
        row.user_id = user.id
        db.add(row)
        db.commit()
        params = dict(row.params or {})
        scopes = list(params.get("scopes") or [])
        return McpOAuthContextOut(
            session=body.session,
            client_name=_client_label(params, db=db, client_id=row.client_id),
            scopes=scopes,
            permissions=_permissions(scopes),
            user=_user_out(user),
        )
    finally:
        db.close()


@router.post("/oauth/mcp/detach", response_model=McpOAuthContextOut)
def oauth_mcp_detach(body: McpOAuthAttachIn):
    """Clear bound Finatic user so consent can switch account."""
    db = SessionLocal()
    try:
        row = get_login_session(db, body.session)
        if not row:
            raise HTTPException(status_code=400, detail="Сессия недействительна или истекла")
        row.user_id = None
        db.add(row)
        db.commit()
        params = dict(row.params or {})
        scopes = list(params.get("scopes") or [])
        return McpOAuthContextOut(
            session=body.session,
            client_name=_client_label(params, db=db, client_id=row.client_id),
            scopes=scopes,
            permissions=_permissions(scopes),
            user=None,
        )
    finally:
        db.close()


@router.post("/oauth/mcp/consent", response_model=McpOAuthRedirectOut)
def oauth_mcp_consent_api(body: McpOAuthConsentIn):
    db = SessionLocal()
    try:
        row = get_login_session(db, body.session)
        if not row or row.user_id is None:
            raise HTTPException(status_code=400, detail="Сначала войдите в аккаунт")
        params = dict(row.params or {})
        redirect_uri = params.get("redirect_uri")
        state = params.get("state")
        if body.decision != "approve":
            from mcp.server.auth.provider import construct_redirect_uri

            db.delete(row)
            db.commit()
            if not redirect_uri:
                raise HTTPException(status_code=400, detail="Нет redirect_uri")
            url = construct_redirect_uri(
                redirect_uri,
                error="access_denied",
                error_description="user_denied",
                state=state,
            )
            return McpOAuthRedirectOut(redirect_url=url)

        url = _provider.create_authorization_code_for_user(
            session_id=body.session,
            user_id=int(row.user_id),
        )
        return McpOAuthRedirectOut(redirect_url=url)
    finally:
        db.close()


# --- HTML fallback (used when FRONTEND_PUBLIC_URL is empty) -----------------

_PAGE_CSS = """
@font-face {
  font-family: "CodecProVariable";
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url("/oauth-static/fonts/3_CodecProVariable-Regular.ttf") format("truetype");
}
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100dvh;
  font-family: "CodecProVariable", ui-sans-serif, system-ui, sans-serif;
  background: #040308;
  color: rgba(255,255,255,.85);
  line-height: 1.125;
}
.main {
  min-height: 100dvh;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
@media (min-width: 768px) {
  .main {
    flex-direction: row;
    align-items: stretch;
    gap: 28px;
    padding: 28px;
    height: 100dvh;
  }
}
.hero {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 12px;
  border-radius: 28px;
  padding: 24px 24px 28px;
  min-height: 220px;
  background: linear-gradient(180deg, #AB7AFF 0%, #5C29C7 32%, #1A0A33 68%, #08050D 100%);
}
@media (min-width: 768px) {
  .hero {
    flex: 1;
    min-height: 0;
    padding: 0 56px 72px;
    gap: 20px;
  }
}
.hero h1 {
  margin: 0;
  font-size: 40px;
  font-weight: 700;
  line-height: 1;
  color: #fff;
}
@media (min-width: 768px) {
  .hero h1 { font-size: 76px; }
}
.hero p {
  margin: 0;
  font-size: 16px;
  line-height: 1.125;
  color: rgba(181,174,230,.7);
}
@media (min-width: 768px) {
  .hero p { font-size: 20px; }
}
.panel {
  width: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 18px;
}
@media (min-width: 768px) {
  .panel {
    width: 520px;
    flex-shrink: 0;
    padding: 0 48px 0 36px;
    gap: 16px;
  }
}
.panel h2 {
  margin: 0;
  text-align: center;
  font-size: 24px;
  font-weight: 600;
  color: #fff;
  line-height: 1;
}
@media (min-width: 768px) {
  .panel h2 { font-size: 36px; font-weight: 700; }
}
.lead {
  margin: 0;
  text-align: center;
  font-size: 14px;
  line-height: 1.35;
  color: rgba(181,174,230,.7);
}
.lead strong { color: rgba(255,255,255,.92); font-weight: 600; }
.err {
  width: 100%;
  border-radius: 8px;
  padding: 12px 16px;
  text-align: center;
  font-size: 14px;
  color: #FB4C4F;
  background: rgba(93,95,215,.22);
}
.field-wrap {
  width: 100%;
  border-radius: 8px;
  background: rgba(93,95,215,.22);
  box-shadow: inset 0 -2px 0 0 rgba(93,95,215,.40);
}
.field-wrap:focus-within {
  background: rgba(93,95,215,.40);
  box-shadow: inset 0 -2px 0 0 #5544D1, 0 8px 25px -8px #5544D1;
}
.field {
  width: 100%;
  height: 50px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: rgba(255,255,255,.85);
  padding: 0 16px;
  font-size: 16px;
  font-family: inherit;
  outline: none;
}
.field::placeholder { color: rgba(197,191,241,.6); }
@media (min-width: 768px) {
  .field { height: 40px; }
}
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  height: 50px;
  border: 0;
  border-radius: 10px;
  font-size: 16px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  text-decoration: none;
  color: #fff;
}
@media (min-width: 768px) {
  .btn { height: 48px; font-weight: 700; }
}
.btn-primary {
  background: linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%);
}
.btn-primary:hover {
  background: linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%);
}
.btn-yandex {
  background: linear-gradient(135deg, rgba(72,59,166,.72) 0%, rgba(108,93,215,.5) 57%,
    rgba(108,93,215,.5) 79%, rgba(148,135,243,.62) 100%);
}
.btn-ghost {
  background: rgba(37,36,63,.95);
  color: rgba(255,255,255,.85);
  border: 1px solid rgba(181,174,230,.25);
  font-weight: 500;
}
.ya-dot {
  width: 20px; height: 20px; border-radius: 999px;
  background: #FC3F1D; display: inline-flex; align-items: center; justify-content: center;
  font-size: 12px; font-weight: 800; color: #fff; flex-shrink: 0;
}
.perms { display: flex; flex-direction: column; gap: 12px; }
.perm {
  border-radius: 14px;
  padding: 14px 16px;
  background: rgba(93,95,215,.22);
  border: 1px solid rgba(181,174,230,.16);
}
.perm h3 { margin: 0 0 6px; font-size: 15px; font-weight: 600; color: #fff; }
.perm p { margin: 0; font-size: 13px; line-height: 1.35; color: rgba(181,174,230,.8); }
.note {
  margin: 0;
  font-size: 13px;
  line-height: 1.35;
  text-align: center;
  color: rgba(181,174,230,.7);
}
.account {
  border-radius: 14px;
  padding: 14px 16px;
  background: rgba(93,95,215,.22);
  text-align: center;
}
.account .label { margin: 0 0 4px; font-size: 12px; color: rgba(181,174,230,.7); }
.account .name { margin: 0; font-size: 16px; font-weight: 600; color: #fff; }
.account .login { margin: 4px 0 0; font-size: 13px; color: rgba(181,174,230,.85); }
.actions { display: flex; flex-direction: column; gap: 8px; }
"""


def _shell(title: str, panel_inner: str) -> HTMLResponse:
    html = f"""<!DOCTYPE html>
<html lang="ru"><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>{escape(title)}</title>
<style>{_PAGE_CSS}</style>
</head>
<body>
  <div class="main">
    <section class="hero">
      <h1>ФИНАТИК</h1>
      <p>Полная картина Ваших финансов</p>
    </section>
    <section class="panel">{panel_inner}</section>
  </div>
</body></html>"""
    return HTMLResponse(html)


def _yandex_redirect_uri() -> str:
    return f"{settings.public_base_url.rstrip('/')}/oauth/yandex/callback"


def _yandex_enabled() -> bool:
    return bool(settings.yandex_client_id and settings.yandex_client_secret)


def _permission_cards_html(scopes: list[str]) -> str:
    cards = []
    for perm in _permissions(scopes):
        cards.append(
            f'<div class="perm"><h3>{escape(perm.title)}</h3>'
            f"<p>{escape(perm.description)}</p></div>"
        )
    return '<div class="perms">' + "".join(cards) + "</div>"


def _login_panel(
    session: str,
    *,
    client_label: str = "нейросети",
    error: str | None = None,
    email_value: str = "",
) -> str:
    err = f'<div class="err">{escape(error)}</div>' if error else ""
    yandex = ""
    if _yandex_enabled():
        yandex = f"""
        <a class="btn btn-yandex" href="/oauth/yandex/start?session={escape(session)}">
          <span class="ya-dot" aria-hidden="true">Я</span>
          Войти через Яндекс
        </a>
        """
    client = escape(client_label)
    return f"""
    <h2>Подключение к нейросети</h2>
    <p class="lead">
      Вы подключаете сервис <strong>ФИНАТИК</strong> в&nbsp;<strong>{client}</strong>.
      Авторизуйтесь, чтобы дать разрешение на предоставление ваших данных.
    </p>
    {err}
    <form method="post" action="/oauth/login" style="display:flex;flex-direction:column;gap:16px;">
      <input type="hidden" name="session" value="{escape(session)}"/>
      <div class="field-wrap">
        <input class="field" type="email" name="email" value="{escape(email_value)}"
               autocomplete="email" placeholder="Электронная почта"/>
      </div>
      <div class="field-wrap">
        <input class="field" type="password" name="password"
               autocomplete="current-password" placeholder="Пароль"/>
      </div>
      <button class="btn btn-primary" type="submit">Войти</button>
    </form>
    {yandex}
    <p class="note">После входа вы подтвердите, какие действия разрешены {client}.</p>
    """


@router.get("/oauth/login", response_class=HTMLResponse)
def oauth_login_get(session: str, error: str | None = None):
    front = _frontend_login_url(session)
    if front and not error:
        return RedirectResponse(url=front, status_code=303)
    db = SessionLocal()
    try:
        row = get_login_session(db, session)
        if not row:
            return _shell(
                "Ошибка",
                "<h2>Ссылка недействительна</h2>"
                "<p class='lead'>Запросите доступ из нейросети ещё раз.</p>",
            )
        if row.user_id is not None:
            consent = _frontend_consent_url(session) or f"/oauth/consent?session={session}"
            return RedirectResponse(url=consent, status_code=303)
        label = _client_label(row.params, db=db, client_id=row.client_id)
        return _shell(
            "Вход в ФИНАТИК",
            _login_panel(session, client_label=label, error=error),
        )
    finally:
        db.close()


@router.post("/oauth/login", response_class=HTMLResponse)
def oauth_login_post(
    session: str = Form(...),
    email: str = Form(""),
    password: str = Form(""),
):
    db = SessionLocal()
    try:
        row = get_login_session(db, session)
        if not row:
            return _shell(
                "Ошибка",
                "<h2>Ссылка недействительна</h2>"
                "<p class='lead'>Запросите доступ из нейросети ещё раз.</p>",
            )
        label = _client_label(row.params, db=db, client_id=row.client_id)

        normalized_email = normalize_email(email)
        user = (
            db.execute(
                select(User).where(func.lower(User.email) == normalized_email)
            ).scalar_one_or_none()
            if is_valid_email(normalized_email)
            else None
        )
        if (
            not user
            or user.email_verified_at is None
            or not user.password_hash
            or not verify_password(password, user.password_hash)
        ):
            return _shell(
                "Вход в ФИНАТИК",
                _login_panel(
                    session,
                    client_label=label,
                    error="Неверный email или пароль",
                    email_value=email,
                ),
            )

        row.user_id = user.id
        db.add(row)
        db.commit()
        consent = _frontend_consent_url(session) or f"/oauth/consent?session={session}"
        return RedirectResponse(url=consent, status_code=303)
    finally:
        db.close()


@router.get("/oauth/yandex/start")
def oauth_yandex_start(session: str = Query(...)):
    if not _yandex_enabled():
        return _shell(
            "Яндекс недоступен",
            "<h2>Вход через Яндекс не настроен</h2>"
            "<p class='lead'>Войдите логином и паролем или обратитесь к администратору.</p>",
        )
    db = SessionLocal()
    try:
        row = get_login_session(db, session)
        if not row:
            return _shell(
                "Ошибка",
                "<h2>Ссылка недействительна</h2>"
                "<p class='lead'>Запросите доступ из нейросети ещё раз.</p>",
            )
    finally:
        db.close()

    params = {
        "response_type": "code",
        "client_id": settings.yandex_client_id,
        "redirect_uri": _yandex_redirect_uri(),
        "scope": YANDEX_SCOPES,
        "state": session,
        "force_confirm": "yes",
    }
    url = f"{YANDEX_AUTHORIZE_URL}?{urllib.parse.urlencode(params)}"
    return RedirectResponse(url=url, status_code=302)


@router.get("/oauth/yandex/callback", response_class=HTMLResponse)
def oauth_yandex_callback(
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
):
    if error:
        msg = error_description or error
        if state:
            front = _frontend_login_url(state)
            if front:
                return RedirectResponse(
                    url=f"{front}&error={urllib.parse.quote(msg)}",
                    status_code=303,
                )
            return RedirectResponse(
                url=f"/oauth/login?session={urllib.parse.quote(state)}"
                f"&error={urllib.parse.quote(msg)}",
                status_code=303,
            )
        return _shell("Ошибка Яндекс", f"<h2>Вход отклонён</h2><p class='lead'>{escape(msg)}</p>")

    if not code or not state:
        return _shell("Ошибка", "<h2>Некорректный ответ Яндекса</h2>")

    if not _yandex_enabled():
        return _shell("Ошибка", "<h2>Вход через Яндекс не настроен</h2>")

    db = SessionLocal()
    try:
        row = get_login_session(db, state)
        if not row:
            return _shell(
                "Ошибка",
                "<h2>Сессия истекла</h2>"
                "<p class='lead'>Запросите доступ из нейросети ещё раз.</p>",
            )

        token = _exchange_yandex_code(code)
        if not token:
            front = _frontend_login_url(state)
            msg = "Не удалось получить токен Яндекса"
            if front:
                return RedirectResponse(
                    url=f"{front}&error={urllib.parse.quote(msg)}",
                    status_code=303,
                )
            return RedirectResponse(
                url=f"/oauth/login?session={urllib.parse.quote(state)}"
                f"&error={urllib.parse.quote(msg)}",
                status_code=303,
            )

        try:
            user = resolve_yandex_user(token, db)
        except YandexAuthError as exc:
            user = None
            yandex_error_message = exc.message
        else:
            yandex_error_message = "Не удалось определить пользователя Яндекса"
        if user is None:
            front = _frontend_login_url(state)
            msg = yandex_error_message
            if front:
                return RedirectResponse(
                    url=f"{front}&error={urllib.parse.quote(msg)}",
                    status_code=303,
                )
            return RedirectResponse(
                url=f"/oauth/login?session={urllib.parse.quote(state)}"
                f"&error={urllib.parse.quote(msg)}",
                status_code=303,
            )

        row.user_id = user.id
        db.add(row)
        db.commit()
        consent = _frontend_consent_url(state) or f"/oauth/consent?session={state}"
        return RedirectResponse(url=consent, status_code=303)
    finally:
        db.close()


def _exchange_yandex_code(code: str) -> str | None:
    data = urllib.parse.urlencode(
        {
            "grant_type": "authorization_code",
            "code": code,
            "client_id": settings.yandex_client_id or "",
            "client_secret": settings.yandex_client_secret or "",
            "redirect_uri": _yandex_redirect_uri(),
        }
    ).encode()
    req = urllib.request.Request(
        YANDEX_TOKEN_URL,
        data=data,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            payload = json.loads(resp.read().decode())
    except (urllib.error.URLError, urllib.error.HTTPError, json.JSONDecodeError, TimeoutError):
        return None
    token = payload.get("access_token")
    return str(token) if token else None


@router.get("/oauth/consent", response_class=HTMLResponse)
def oauth_consent_get(session: str):
    front = _frontend_consent_url(session)
    if front:
        return RedirectResponse(url=front, status_code=303)
    db = SessionLocal()
    try:
        row = get_login_session(db, session)
        if not row or row.user_id is None:
            return RedirectResponse(url=f"/oauth/login?session={session}", status_code=303)
        scopes = list((row.params or {}).get("scopes") or [])
        client = escape(_client_label(row.params, db=db, client_id=row.client_id))
        user = db.get(User, int(row.user_id))
        account = ""
        if user:
            display = escape(user.name or user.first_name or user.email or "аккаунт")
            account_email = escape(user.email or "")
            account = f"""
            <div class="account">
              <p class="label">Вы вошли как</p>
              <p class="name">{display}</p>
              {f'<p class="login">{account_email}</p>' if account_email else ''}
            </div>
            """
        body = f"""
        <h2>Что разрешить?</h2>
        <p class="lead">
          <strong>{client}</strong> получит доступ к вашему аккаунту <strong>ФИНАТИК</strong>
          только в рамках прав ниже.
        </p>
        {account}
        {_permission_cards_html(scopes)}
        <p class="note">Доступ можно отозвать позже, отключив приложение в {client}.</p>
        <div class="actions">
          <form method="post" action="/oauth/consent">
            <input type="hidden" name="session" value="{escape(session)}"/>
            <input type="hidden" name="decision" value="approve"/>
            <button class="btn btn-primary" type="submit">Разрешить доступ</button>
          </form>
          <form method="post" action="/oauth/consent">
            <input type="hidden" name="session" value="{escape(session)}"/>
            <input type="hidden" name="decision" value="deny"/>
            <button class="btn btn-ghost" type="submit">Отклонить</button>
          </form>
        </div>
        """
        return _shell("Разрешение доступа", body)
    finally:
        db.close()


@router.post("/oauth/consent")
def oauth_consent_post(
    session: str = Form(...),
    decision: str = Form(...),
):
    result = oauth_mcp_consent_api(McpOAuthConsentIn(session=session, decision=decision))
    return RedirectResponse(url=result.redirect_url, status_code=303)
