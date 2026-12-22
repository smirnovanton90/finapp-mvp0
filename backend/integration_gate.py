"""Feature gate for external financial integrations (FIN-198)."""

from fastapi import HTTPException

from config import settings

INTEGRATIONS_DISABLED_DETAIL = "Подключение внешних источников временно недоступно."


def ensure_integrations_enabled() -> None:
    """Raise 403 when external integrations are disabled by the server switch."""
    if not settings.integrations_enabled:
        raise HTTPException(status_code=403, detail=INTEGRATIONS_DISABLED_DETAIL)
