"""HTTP-сессия с проверкой TLS для внешних API.

requests по умолчанию проверяет TLS только по certifi. iss.moex.com отдаёт
цепочку Russian Trusted Sub CA, которой нет в certifi, поэтому запрос падает
с CERTIFICATE_VERIFY_FAILED: self-signed certificate in certificate chain.
Сессия доверяет certifi, хранилищу ОС и официальным корням НУЦ Минцифры.
"""

from __future__ import annotations

import hashlib
import ssl
from pathlib import Path

import certifi
import requests
from requests.adapters import HTTPAdapter

_session: requests.Session | None = None
_ssl_context: ssl.SSLContext | None = None
_CERTS_DIR = Path(__file__).resolve().parent / "certs"

# Отпечатки с https://www.gosuslugi.ru/crt (файлы на gu-st.ru).
_TRUSTED_CA_FILES: dict[str, str] = {
    "russian_trusted_root_ca.crt": "D26D2D0231B7C39F92CC738512BA54103519E4405D68B5BD703E9788CA8ECF31",
    "russian_trusted_sub_ca.crt": "BBBDE2103E790B999EC62BD03CF625A5A2E7C316E10AFE6A490EEDEAD8B3FD9B",
    "russian_trusted_sub_ca_2024.crt": "2155785036C900DBB5F1BB2A1569C80C55595BD6BF94867A29BBDDBC7D88A3F2",
}


def _cert_sha256(path: Path) -> str:
    pem = path.read_text(encoding="ascii")
    der = ssl.PEM_cert_to_DER_cert(pem)
    return hashlib.sha256(der).hexdigest().upper()


def _load_trusted_ca(ctx: ssl.SSLContext, filename: str, expected_sha256: str) -> None:
    path = _CERTS_DIR / filename
    if not path.is_file():
        raise RuntimeError(f"Не найден доверенный сертификат: {path}")
    actual = _cert_sha256(path)
    if actual != expected_sha256:
        raise RuntimeError(
            f"Отпечаток {filename} не совпадает с ожидаемым: {actual}"
        )
    ctx.load_verify_locations(cafile=str(path))


def ssl_context() -> ssl.SSLContext:
    """Контекст TLS: certifi + хранилище ОС + корни НУЦ Минцифры."""
    global _ssl_context
    if _ssl_context is None:
        ctx = ssl.create_default_context()
        ctx.load_verify_locations(cafile=certifi.where())
        for filename, expected in _TRUSTED_CA_FILES.items():
            _load_trusted_ca(ctx, filename, expected)
        _ssl_context = ctx
    return _ssl_context


class _SystemTrustAdapter(HTTPAdapter):
    def build_connection_pool_key_attributes(self, request, verify, cert=None):
        host_params, pool_kwargs = super().build_connection_pool_key_attributes(
            request, verify, cert
        )
        if verify:
            pool_kwargs["ssl_context"] = ssl_context()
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
