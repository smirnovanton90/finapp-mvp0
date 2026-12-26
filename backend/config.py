from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Docker Compose публикует PostgreSQL на порту 5432 (см. docker-compose.yml)
DEFAULT_DATABASE_URL = "postgresql://finapp:finapp@localhost:5432/finapp"

_BACKEND_DIR = Path(__file__).resolve().parent
_ENV_FILE = _BACKEND_DIR / ".env"


def _parse_env_bool(v: object) -> bool:
    """Надёжный разбор bool из .env (строки 'false', '0', пробелы)."""
    if isinstance(v, bool):
        return v
    if v is None:
        return False
    s = str(v).strip().lower()
    if s in ("", "0", "false", "no", "off", "n"):
        return False
    if s in ("1", "true", "yes", "on", "y"):
        return True
    return bool(v)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )
    database_url: str = DEFAULT_DATABASE_URL

    auth_secret: str = "dev-secret-change-me"
    # Optional Fernet key (44-char urlsafe base64) for encrypting integration tokens; if unset, derived from auth_secret.
    integration_token_fernet_key: str | None = None
    # Единый выключатель внешних интеграций (T-Invest API и др.).
    # В MVP-1 / Friends & Family по умолчанию выключен (FIN-198).
    integrations_enabled: bool = False
    tbank_invest_base_url: str = "https://invest-public-api.tbank.ru"
    tbank_invest_sandbox_base_url: str = "https://sandbox-invest-public-api.tbank.ru"
    # SSL: при корпоративном MITM укажите путь к PEM с цепочкой доверенных CA (предпочтительно).
    # Если True (по умолчанию) — стандартная проверка; False — отключить проверку (только отладка, небезопасно).
    tbank_invest_verify_ssl: bool = True
    tbank_invest_ca_bundle: str | None = None

    @field_validator("integrations_enabled", mode="before")
    @classmethod
    def _coerce_integrations_enabled(cls, v: object) -> bool:
        if v is None:
            return False
        return _parse_env_bool(v)

    @field_validator("tbank_invest_verify_ssl", mode="before")
    @classmethod
    def _coerce_tbank_verify_ssl(cls, v: object) -> bool:
        if v is None:
            return True
        return _parse_env_bool(v)

    public_base_url: str = "http://localhost:8000"
    # Web app origin for MCP OAuth login/consent UI (AuthShell + NextAuth session).
    frontend_public_url: str = "http://localhost:3000"
    vk_id_client_id: str = ""
    yandex_client_id: str = ""

    # Email auth: OTP / reset link lifetime, cooldowns and limits.
    email_verification_ttl_seconds: int = 900
    password_reset_ttl_seconds: int = 1800
    auth_resend_cooldown_seconds: int = 60
    email_code_max_attempts: int = 5
    auth_code_requests_per_hour: int = 5
    auth_reset_requests_per_hour: int = 5
    auth_ip_requests_per_hour: int = 20
    auth_login_failures_per_window: int = 10
    auth_login_failure_window_seconds: int = 900
    # Доверять X-Forwarded-For (только если backend стоит за доверенным прокси).
    trust_proxy_headers: bool = False
    # Optional separate secret for OTP/reset token hashes; falls back to auth_secret.
    email_token_secret: str | None = None

    # Outgoing mail (mailcow SMTP). For local development use Mailpit.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_use_tls: bool = True
    smtp_ssl: bool = False
    smtp_timeout_seconds: int = 15
    smtp_from_email: str | None = None
    smtp_from_name: str = "ФИНАТИК"
    smtp_reply_to: str | None = None
    # Необязательный публичный URL иконки в шапке письма. Если не задан,
    # используется {FRONTEND_PUBLIC_URL}/images/email/finatik-icon.png.
    # Удобно для локальной отправки писем на реальные ящики.
    email_icon_url: str | None = None
    moex_base_url: str = "https://iss.moex.com/iss"
    moex_timeout_seconds: int = 20

    # CoinGecko (optional API key; without key: 30 req/min limit)
    coingecko_base_url: str = "https://api.coingecko.com/api/v3"
    coingecko_api_key: str | None = None
    coingecko_timeout_seconds: int = 15

    # Yandex OAuth (same app as NextAuth web login; used by MCP consent screen)
    yandex_client_id: str | None = None
    yandex_client_secret: str | None = None

    vapid_public_key: str | None = None
    vapid_private_key: str | None = None
    vapid_subject: str = "mailto:noreply@example.com"

    # MCP auth: False = OAuth 2.1 (ChatGPT) + PAT; True = open /mcp as mcp_dev_user_id.
    # NEVER leave True on a publicly reachable tunnel/production host.
    mcp_auth_disabled: bool = False
    mcp_dev_user_id: int = 1

    # In-app AI chat (platform keys + optional BYOK fallback)
    deepseek_default_base_url: str = "https://api.deepseek.com"
    yandex_ai_default_base_url: str = "https://ai.api.cloud.yandex.net"
    # Platform (app-owned) keys. Never expose to the client.
    deepseek_api_key: str | None = None
    yandex_ai_api_key: str | None = None
    yandex_ai_folder_id: str | None = None
    # Legacy lifetime token cap (kept for compatibility; credits limit is used).
    ai_platform_token_quota: int = 0
    # AI credits financial model: monthly ruble limit per user, 1 credit = 0.01 RUB.
    ai_monthly_limit_rub: float = 50.0
    ai_credit_rub: float = 0.01
    # DeepSeek API pricing conversion: CBR USD rate + margin, VAT 6%.
    ai_usd_rub_margin: float = 2.0
    ai_usd_rub_fallback_rate: float = 82.3316
    ai_vat_rate: float = 0.06
    ai_cbr_rate_url: str = "https://www.cbr.ru/scripts/XML_daily.asp"
    ai_cbr_refresh_seconds: int = 21600

    @field_validator("smtp_use_tls", "smtp_ssl", "trust_proxy_headers", mode="before")
    @classmethod
    def _coerce_smtp_flags(cls, v: object) -> bool:
        if v is None:
            return False
        return _parse_env_bool(v)

    @field_validator("mcp_auth_disabled", mode="before")
    @classmethod
    def _coerce_mcp_auth_disabled(cls, v: object) -> bool:
        if v is None:
            return False
        return _parse_env_bool(v)

settings = Settings()
