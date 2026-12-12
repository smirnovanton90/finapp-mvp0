"""HTTP-сессия, которая доверяет хранилищу сертификатов ОС.

requests по умолчанию проверяет TLS только по пакету certifi. На машине с
дополнительным корневым сертификатом (прокси, антивирус) запросы к MOEX и
CoinGecko падают, хотя системный urllib их принимает.
"""

from __future__ import annotations

import ssl

import requests
from requests.adapters import HTTPAdapter

_session: requests.Session | None = None


class _SystemTrustAdapter(HTTPAdapter):
    def build_connection_pool_key_attributes(self, request, verify, cert=None):
        host_params, pool_kwargs = super().build_connection_pool_key_attributes(
            request, verify, cert
        )
        if verify:
            pool_kwargs["ssl_context"] = ssl.create_default_context()
            pool_kwargs.pop("ca_certs", None)
            pool_kwargs.pop("ca_cert_dir", None)
        return host_params, pool_kwargs


def system_session() -> requests.Session:
    global _session
    if _session is None:
        session = requests.Session()
        adapter = _SystemTrustAdapter()
        session.mount("https://", adapter)
        _session = session
    return _session
