import ssl

from system_http import ssl_context, system_session


def test_bundled_russian_ca_fingerprints_load():
    ctx = ssl_context()
    assert ctx.verify_mode == ssl.CERT_REQUIRED
    assert ctx.check_hostname is True


def test_system_session_fetches_moex_sber():
    response = system_session().get(
        "https://iss.moex.com/iss/securities/SBER.json",
        params={"iss.meta": "off"},
        timeout=20,
    )
    assert response.status_code == 200
    payload = response.json()
    assert "description" in payload
