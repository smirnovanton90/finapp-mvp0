"""Server-side VK ID code exchange and profile lookup."""

import httpx


class VkIdError(Exception):
    pass


def _post(client: httpx.Client, path: str, data: dict[str, str]) -> dict:
    response = client.post(path, data=data)
    response.raise_for_status()
    result = response.json()
    if not isinstance(result, dict) or result.get("error"):
        raise VkIdError()
    return result


def get_vk_profile(
    *, client_id: str, redirect_uri: str, code: str, device_id: str,
    state: str, code_verifier: str,
) -> dict:
    try:
        with httpx.Client(base_url="https://id.vk.com", timeout=10) as client:
            tokens = _post(client, "/oauth2/auth", {
                "grant_type": "authorization_code",
                "client_id": client_id,
                "redirect_uri": redirect_uri,
                "code": code,
                "device_id": device_id,
                "state": state,
                "code_verifier": code_verifier,
            })
            access_token = tokens.get("access_token")
            if not isinstance(access_token, str) or not access_token:
                raise VkIdError()
            if tokens.get("state", state) != state:
                raise VkIdError()
            profile = _post(client, "/oauth2/user_info", {
                "client_id": client_id,
                "access_token": access_token,
            }).get("user")
    except (httpx.HTTPError, ValueError):
        raise VkIdError() from None
    if not isinstance(profile, dict):
        raise VkIdError()
    subject = str(profile.get("user_id", ""))
    if (
        not subject.isascii() or not subject.isdecimal() or len(subject) > 64
        or str(tokens.get("user_id", "")) != subject
    ):
        raise VkIdError()
    return profile
