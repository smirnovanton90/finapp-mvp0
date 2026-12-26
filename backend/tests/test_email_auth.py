from __future__ import annotations

import re
import secrets
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select, text
from sqlalchemy.orm import sessionmaker

import auth_router
import db as db_module
import email_service
from auth import (
    create_access_token,
    YandexAuthError,
    get_current_user,
    hash_auth_secret,
    resolve_yandex_user,
    utcnow,
)
from auth_router import router as auth_router_instance
from config import settings
from db import Base, get_db
from email_service import EmailDeliveryError, build_password_reset_email, deliver_email
from models import (
    AuthRateLimitEvent,
    EmailChangeRequest,
    OnboardingState,
    PasswordResetToken,
    PendingRegistration,
    ProviderProfileReview,
    User,
    Currency,
    Item,
)

PASSWORD = "correct-horse-42"


class EmailAuthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema = f"test_email_auth_{secrets.token_hex(4)}"
        cls.admin_engine = create_engine(settings.database_url, isolation_level="AUTOCOMMIT")
        with cls.admin_engine.connect() as conn:
            conn.execute(text(f'CREATE SCHEMA "{cls.schema}"'))

        cls.engine = create_engine(
            settings.database_url,
            connect_args={"options": f"-csearch_path={cls.schema}"},
            pool_pre_ping=True,
        )
        cls.Session = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)
        Base.metadata.create_all(
            cls.engine,
            tables=[
                User.__table__,
                OnboardingState.__table__,
                PendingRegistration.__table__,
                EmailChangeRequest.__table__,
                PasswordResetToken.__table__,
                AuthRateLimitEvent.__table__,
                ProviderProfileReview.__table__,
            ],
        )

        app = FastAPI()
        app.include_router(auth_router_instance)

        @app.get("/test/me")
        def test_me(user: User = Depends(get_current_user)):
            return {"id": user.id, "email": user.email}

        def override_get_db():
            db = cls.Session()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        cls.app = app
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        with cls.admin_engine.connect() as conn:
            conn.execute(text(f'DROP SCHEMA IF EXISTS "{cls.schema}" CASCADE'))
        cls.admin_engine.dispose()

    def setUp(self):
        self._settings_before = {
            name: getattr(settings, name)
            for name in (
                "auth_resend_cooldown_seconds",
                "auth_code_requests_per_hour",
                "auth_reset_requests_per_hour",
                "auth_ip_requests_per_hour",
                "auth_login_failures_per_window",
                "email_code_max_attempts",
                "yandex_client_id",
            )
        }
        settings.auth_resend_cooldown_seconds = 0
        settings.auth_code_requests_per_hour = 100
        settings.auth_reset_requests_per_hour = 100
        settings.auth_ip_requests_per_hour = 1000
        settings.auth_login_failures_per_window = 100
        settings.email_code_max_attempts = 5
        settings.yandex_client_id = ""

        with self.Session() as db:
            for model in (
                AuthRateLimitEvent,
                PasswordResetToken,
                EmailChangeRequest,
                PendingRegistration,
                OnboardingState,
                User,
            ):
                db.execute(delete(model))
            db.commit()
        self.outbox = []
        self._queue_patch = patch.object(
            auth_router,
            "queue_email",
            side_effect=lambda background_tasks, message: self.outbox.append(message),
        )
        self._queue_patch.start()

    def tearDown(self):
        self._queue_patch.stop()
        for name, value in self._settings_before.items():
            setattr(settings, name, value)

    # --- helpers ---------------------------------------------------------

    def _latest(self, template: str):
        matches = [m for m in self.outbox if m.template == template]
        self.assertTrue(matches, f"no email with template {template}")
        return matches[-1]

    def _code_from(self, template: str = "verify_email") -> str:
        message = self._latest(template)
        match = re.search(r"(\d{6})", message.text)
        self.assertIsNotNone(match)
        return match.group(1)

    def _reset_token_from(self, message) -> str:
        match = re.search(r"/reset-password#token=([A-Za-z0-9_\-]+)", message.text)
        self.assertIsNotNone(match)
        return match.group(1)

    def _register(self, email: str, password: str = PASSWORD) -> None:
        res = self.client.post(
            "/auth/register/request-code",
            json={"email": email, "password": password},
        )
        self.assertEqual(res.status_code, 202, res.text)
        code = self._code_from()
        res = self.client.post(
            "/auth/register/verify-code",
            json={"email": email, "code": code},
        )
        self.assertEqual(res.status_code, 200, res.text)

    def _login(self, email: str, password: str = PASSWORD) -> str:
        res = self.client.post("/auth/login", json={"email": email, "password": password})
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["access_token"]

    # --- registration / login -------------------------------------------

    def test_vk_registration_and_repeat_login_without_a_verified_email(self):
        payload = {"code": "code", "device_id": "device", "state": "state", "code_verifier": "v" * 43}
        profile = {"user_id": 101, "first_name": "Анна", "email": "new@gmail.com"}
        with patch.object(auth_router, "_vk_profile", return_value=profile):
            first = self.client.post("/auth/vk/exchange", json=payload)
            second = self.client.post("/auth/vk/exchange", json=payload)
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(second.status_code, 200, second.text)
        self.assertEqual(first.json()["user"]["id"], second.json()["user"]["id"])
        self.assertIsNone(first.json()["user"]["email"])
        headers = {"Authorization": f"Bearer {first.json()['access_token']}"}
        self.assertEqual(self.client.get("/test/me", headers=headers).status_code, 200)
        rejected = self.client.post("/users/me/vk/unlink", json={"password": PASSWORD}, headers=headers)
        self.assertEqual(rejected.status_code, 409, rejected.text)
        self.assertEqual(rejected.json()["detail"]["code"], "PASSWORD_REQUIRED")
        requested = self.client.post(
            "/users/me/email/request-code", json={"new_email": "new@gmail.com"}, headers=headers
        )
        self.assertEqual(requested.status_code, 202, requested.text)
        confirmed = self.client.post(
            "/users/me/email/confirm", json={"code": self._code_from("email_change_code")}, headers=headers
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.text)
        self.assertEqual(self.client.get("/test/me", headers=headers).json()["email"], "new@gmail.com")

    def test_existing_vk_profile_can_accept_only_selected_fields_and_confirm_email(self):
        payload = {"code": "code", "device_id": "device", "state": "state", "code_verifier": "v" * 43}
        first = {"user_id": 404, "first_name": "Анна", "birthday": "04.05.1990"}
        new = {**first, "first_name": "Анна-Мария", "birthday": "1991-05-04", "email": "new.profile@gmail.com"}
        with (
            patch.object(auth_router, "_vk_profile", return_value=first),
            patch.object(auth_router, "provider_avatar", return_value=b"portrait-before"),
        ):
            registered = self.client.post("/auth/vk/exchange", json=payload)
        self.assertEqual(registered.status_code, 200, registered.text)
        user_id = registered.json()["user"]["id"]
        headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
        with self.Session() as db:
            user = db.get(User, user_id)
            self.assertEqual(user.first_name, "Анна")
            self.assertEqual(user.birth_date.isoformat(), "1990-05-04")
            self.assertEqual(user.photo_data, b"portrait-before")
        with (
            patch.object(auth_router, "_vk_profile", return_value=new),
            patch.object(auth_router, "provider_avatar", return_value=b"portrait-after"),
        ):
            self.assertEqual(self.client.post("/auth/vk/exchange", json=payload).status_code, 200)
            review = self.client.get("/users/me/provider-profile", headers=headers).json()
            self.assertEqual(set(review["changes"]), {"first_name", "birth_date", "photo", "email"})
            self.assertEqual(review["changes"]["first_name"], {"before": "Анна", "after": "Анна-Мария"})
            private_photo = self.client.get(
                f"/users/me/provider-profile/vk/photo?version={review['version']}", headers=headers,
            )
            self.assertEqual(private_photo.content, b"portrait-after")
            accepted = self.client.post("/users/me/provider-profile/apply", headers=headers, json={
                "provider": "vk", "version": review["version"], "fields": ["first_name", "email"],
            })
            self.assertEqual(accepted.status_code, 200, accepted.text)
            self.assertIsNone(self.client.get("/test/me", headers=headers).json()["email"])
            with self.Session() as db:
                user = db.get(User, user_id)
                self.assertEqual(user.first_name, "Анна-Мария")
                self.assertEqual(user.birth_date.isoformat(), "1990-05-04")
                self.assertEqual(user.photo_data, b"portrait-before")
            code = self._code_from("email_change_code")
            confirmed = self.client.post("/users/me/email/confirm", headers=headers, json={
                "code": code, "expected_email": "new.profile@gmail.com",
            })
            self.assertEqual(confirmed.status_code, 200, confirmed.text)
            self.assertEqual(self.client.post("/auth/vk/exchange", json=payload).status_code, 200)
            self.assertIsNone(self.client.get("/users/me/provider-profile", headers=headers).json())

    def test_yandex_registration_sets_preferred_name_birthday_and_portrait(self):
        profile = {"id": 505, "default_email": "yandex@example.com", "first_name": "Иван",
                   "birthday": "1994-09-06", "default_avatar_id": "1/2"}
        with (
            patch("auth._fetch_yandex_profile", return_value=profile),
            patch("auth.provider_avatar", return_value=b"yandex-portrait"),
        ):
            result = self.client.post("/auth/yandex/exchange", json={"access_token": "oauth"})
        self.assertEqual(result.status_code, 200, result.text)
        with self.Session() as db:
            user = db.get(User, result.json()["user"]["id"])
            self.assertEqual(user.first_name, "Иван")
            self.assertEqual(user.birth_date.isoformat(), "1994-09-06")
            self.assertEqual(user.photo_data, b"yandex-portrait")

    def test_vk_conflicting_email_requires_explicit_link_and_supports_unlink(self):
        email = "vk-link@gmail.com"
        self._register(email)
        token = self._login(email)
        headers = {"Authorization": f"Bearer {token}"}
        user_id = self.client.get("/test/me", headers=headers).json()["id"]
        payload = {"code": "code", "device_id": "device", "state": "state", "code_verifier": "v" * 43}
        profile = {"user_id": 202, "email": email}
        with (
            patch.object(settings, "vk_id_client_id", "123"),
            patch.object(auth_router, "_vk_profile", return_value=profile),
        ):
            result = self.client.post("/auth/vk/exchange", json=payload)
            self.assertEqual(result.status_code, 409, result.text)
            grant = self.client.post("/users/me/vk/prepare", json={"password": PASSWORD}, headers=headers)
            self.assertEqual(grant.status_code, 200, grant.text)
            result = self.client.post(
                "/users/me/vk/link", json={**payload, "grant": grant.json()["grant"]}, headers=headers
            )
            self.assertEqual(result.status_code, 200, result.text)
            self.assertEqual(result.json()["user"]["id"], user_id)
            result = self.client.post("/auth/vk/exchange", json=payload)
            self.assertEqual(result.status_code, 200, result.text)
            self.assertEqual(result.json()["user"]["id"], user_id)
            result = self.client.post("/users/me/vk/unlink", json={"password": PASSWORD}, headers=headers)
            self.assertEqual(result.status_code, 200, result.text)
            self.assertEqual(self.client.post("/auth/vk/exchange", json=payload).status_code, 409)
        self._login(email)

    def test_unlink_providers_rules(self):
        email = "unlink-rules@example.com"
        self._register(email)
        token = self._login(email)
        headers = {"Authorization": f"Bearer {token}"}
        with self.Session() as db:
            user = db.execute(select(User).where(User.email == email)).scalar_one()
            user.vk_id = "vk-unlink-rules"
            user.yandex_id = "yandex-unlink-rules"
            db.commit()

        # Пока есть альтернативный способ входа, пароль не требуется.
        yandex_unlink = self.client.post("/users/me/yandex/unlink", headers=headers, json={})
        self.assertEqual(yandex_unlink.status_code, 200, yandex_unlink.text)
        with self.Session() as db:
            user = db.execute(select(User).where(User.email == email)).scalar_one()
            self.assertIsNone(user.yandex_id)
            self.assertEqual(user.vk_id, "vk-unlink-rules")

        # Остался только вход по почте и паролю — нужен текущий пароль.
        wrong = self.client.post("/users/me/vk/unlink", headers=headers, json={"password": "wrong-password"})
        self.assertEqual(wrong.status_code, 400, wrong.text)
        self.assertEqual(wrong.json()["detail"]["code"], "INVALID_PASSWORD")
        missing = self.client.post("/users/me/vk/unlink", headers=headers, json={})
        self.assertEqual(missing.status_code, 400, missing.text)
        vk_unlink = self.client.post("/users/me/vk/unlink", headers=headers, json={"password": PASSWORD})
        self.assertEqual(vk_unlink.status_code, 200, vk_unlink.text)
        with self.Session() as db:
            user = db.execute(select(User).where(User.email == email)).scalar_one()
            self.assertIsNone(user.vk_id)
        self._login(email)

    def test_yandex_unlink_requires_password_when_only_email_remains(self):
        email = "yandex-unlink@example.com"
        self._register(email)
        token = self._login(email)
        headers = {"Authorization": f"Bearer {token}"}
        with self.Session() as db:
            user = db.execute(select(User).where(User.email == email)).scalar_one()
            user.yandex_id = "yandex-solo"
            db.commit()
        missing = self.client.post("/users/me/yandex/unlink", headers=headers, json={})
        self.assertEqual(missing.status_code, 400, missing.text)
        wrong = self.client.post("/users/me/yandex/unlink", headers=headers, json={"password": "wrong-password"})
        self.assertEqual(wrong.status_code, 400, wrong.text)
        unlinked = self.client.post("/users/me/yandex/unlink", headers=headers, json={"password": PASSWORD})
        self.assertEqual(unlinked.status_code, 200, unlinked.text)
        with self.Session() as db:
            user = db.execute(select(User).where(User.email == email)).scalar_one()
            self.assertIsNone(user.yandex_id)

    def test_unlink_passwordless_account_requires_remaining_method(self):
        with self.Session() as db:
            user = User(vk_id="vk-passwordless", yandex_id="yandex-passwordless")
            db.add(user)
            db.commit()
            user_id = user.id
        headers = {"Authorization": f"Bearer {create_access_token(user_id)}"}
        yandex_unlink = self.client.post("/users/me/yandex/unlink", headers=headers, json={})
        self.assertEqual(yandex_unlink.status_code, 200, yandex_unlink.text)
        vk_unlink = self.client.post("/users/me/vk/unlink", headers=headers, json={})
        self.assertEqual(vk_unlink.status_code, 409, vk_unlink.text)
        self.assertEqual(vk_unlink.json()["detail"]["code"], "PASSWORD_REQUIRED")
        with self.Session() as db:
            user = db.get(User, user_id)
            self.assertIsNone(user.yandex_id)
            self.assertEqual(user.vk_id, "vk-passwordless")

    def test_yandex_link_conflict_requires_deleting_other_profile(self):
        Base.metadata.create_all(self.engine)
        with self.Session() as db:
            target = User(vk_id="vk-target", name="Оставить")
            source = User(yandex_id="yandex-source", email="second@example.com",
                          email_source="YANDEX", email_verified_at=utcnow())
            db.add_all([target, source])
            if db.get(Currency, "RUB") is None:
                db.add(Currency(iso_char_code="RUB", iso_num_code="643", nominal=1, name="Рубль", eng_name="Ruble"))
            db.flush()
            keep, discard = target.id, source.id
            for user in (target, source):
                db.add(Item(user_id=user.id, name=f"Счёт {user.id}", kind="ASSET", type_code="CASH",
                            currency_code="RUB", open_date=utcnow().date(), history_status="NEW",
                            initial_balance_minor=100, current_balance_minor=100, current_value_rub=100))
            db.commit()
        headers = {"Authorization": f"Bearer {create_access_token(keep)}"}
        old_headers = {"Authorization": f"Bearer {create_access_token(discard)}"}
        yandex = {"id": "yandex-source", "client_id": "expected-app", "default_email": "second@example.com"}
        try:
            with patch.object(settings, "yandex_client_id", "expected-app"):
                with patch("auth.time.time", return_value=utcnow().timestamp() - 601):
                    older_token = create_access_token(keep)
                stale = self.client.post(
                    "/users/me/yandex/prepare", headers={"Authorization": f"Bearer {older_token}"}, json={}
                )
                self.assertEqual(stale.status_code, 428, stale.text)
                prepare = self.client.post("/users/me/yandex/prepare", headers=headers, json={})
                self.assertEqual(prepare.status_code, 200, prepare.text)
                payload = {"access_token": "oauth", "grant": prepare.json()["grant"]}
                with patch.object(auth_router, "_fetch_yandex_profile", return_value={**yandex, "client_id": "other-app"}):
                    self.assertEqual(self.client.post("/users/me/yandex/link", headers=headers, json=payload).status_code, 401)
                with patch.object(auth_router, "_fetch_yandex_profile", return_value=yandex):
                    result = self.client.post("/users/me/yandex/link", headers=headers, json=payload)
                self.assertEqual(result.status_code, 409, result.text)
                detail = result.json()["detail"]
                self.assertEqual(detail["code"], "PROVIDER_ACCOUNT_IN_USE")
                self.assertIn("удалите", detail["message"])
                self.assertNotIn("grant", detail)
                self.assertEqual(self.client.get("/test/me", headers=old_headers).status_code, 200)
                self.assertEqual(
                    self.client.post("/users/me/providers/merge", headers=headers,
                                     json={"grant": "unused", "confirm_delete": True}).status_code,
                    404,
                )
                deleted = self.client.post("/users/me/delete", headers=old_headers, json={})
                self.assertEqual(deleted.status_code, 200, deleted.text)
                self.assertEqual(self.client.get("/test/me", headers=old_headers).status_code, 401)
                with patch.object(auth_router, "_fetch_yandex_profile", return_value=yandex):
                    result = self.client.post("/users/me/yandex/link", headers=headers, json=payload)
                self.assertEqual(result.status_code, 200, result.text)
                self.assertEqual(result.json()["user"]["id"], keep)
                with patch("auth._fetch_yandex_profile", return_value=yandex):
                    login = self.client.post("/auth/yandex/exchange", json={"access_token": "oauth"})
                self.assertEqual(login.status_code, 200, login.text)
                self.assertEqual(login.json()["user"]["id"], keep)
                self.assertIsNone(login.json()["user"]["email"])
                with self.Session() as db:
                    self.assertEqual(db.scalars(select(Item.user_id)).all(), [keep])
                    self.assertIsNone(db.get(User, discard))
        finally:
            with self.Session() as db:
                db.execute(delete(Item).where(Item.user_id.in_([keep, discard])))
                db.commit()

    def test_vk_link_conflict_requires_deleting_other_profile(self):
        Base.metadata.create_all(self.engine)
        with self.Session() as db:
            target = User(yandex_id="yandex-keep", email="keep@example.com",
                          email_source="YANDEX", email_verified_at=utcnow())
            source = User(vk_id="vk-discard")
            db.add_all([target, source])
            db.flush()
            keep, discard = target.id, source.id
            db.commit()
        headers = {"Authorization": f"Bearer {create_access_token(keep)}"}
        source_headers = {"Authorization": f"Bearer {create_access_token(discard)}"}
        with (
            patch.object(settings, "vk_id_client_id", "123"),
            patch.object(settings, "yandex_client_id", "expected-app"),
            patch.object(auth_router, "_vk_profile", return_value={"user_id": "vk-discard"}),
        ):
            preparation = self.client.post("/users/me/vk/prepare", headers=headers, json={})
            self.assertEqual(preparation.status_code, 200, preparation.text)
            payload = {"code": "code", "device_id": "device", "state": "state", "code_verifier": "v" * 43}
            result = self.client.post(
                "/users/me/vk/link", headers=headers, json={**payload, "grant": preparation.json()["grant"]}
            )
            self.assertEqual(result.status_code, 409, result.text)
            detail = result.json()["detail"]
            self.assertEqual(detail["code"], "PROVIDER_ACCOUNT_IN_USE")
            self.assertIn("удалите", detail["message"])
            self.assertNotIn("grant", detail)
            deleted = self.client.post("/users/me/delete", headers=source_headers, json={})
            self.assertEqual(deleted.status_code, 200, deleted.text)
            result = self.client.post(
                "/users/me/vk/link", headers=headers, json={**payload, "grant": preparation.json()["grant"]}
            )
            self.assertEqual(result.status_code, 200, result.text)
            result = self.client.post("/auth/vk/exchange", json=payload)
            self.assertEqual(result.json()["user"]["id"], keep)
        with self.Session() as db:
            self.assertIsNone(db.get(User, discard))
            self.assertEqual(db.get(User, keep).email, "keep@example.com")

    def test_delete_account_requires_password_and_removes_owned_data(self):
        Base.metadata.create_all(self.engine)
        email = "delete-me@example.com"
        self._register(email)
        token = self._login(email)
        headers = {"Authorization": f"Bearer {token}"}
        with self.Session() as db:
            user = db.execute(select(User).where(User.email == email)).scalar_one()
            user_id = user.id
            other = User(email="other-delete@example.com", email_verified_at=utcnow(), email_source="LOCAL")
            db.add(other)
            if db.get(Currency, "RUB") is None:
                db.add(Currency(iso_char_code="RUB", iso_num_code="643", nominal=1, name="Рубль", eng_name="Ruble"))
            db.flush()
            other_id = other.id
            db.add_all([
                Item(user_id=user_id, name="Мой счёт", kind="ASSET", type_code="CASH", currency_code="RUB",
                     open_date=utcnow().date(), history_status="NEW",
                     initial_balance_minor=100, current_balance_minor=100, current_value_rub=100),
                Item(user_id=other_id, name="Чужой счёт", kind="ASSET", type_code="CASH", currency_code="RUB",
                     open_date=utcnow().date(), history_status="NEW",
                     initial_balance_minor=200, current_balance_minor=200, current_value_rub=200),
            ])
            db.commit()
        try:
            wrong = self.client.post("/users/me/delete", headers=headers, json={"password": "wrong-password"})
            self.assertEqual(wrong.status_code, 400, wrong.text)
            self.assertEqual(wrong.json()["detail"]["code"], "INVALID_PASSWORD")
            missing = self.client.post("/users/me/delete", headers=headers, json={})
            self.assertEqual(missing.status_code, 400, missing.text)
            self.assertEqual(self.client.get("/test/me", headers=headers).status_code, 200)
            deleted = self.client.post("/users/me/delete", headers=headers, json={"password": PASSWORD})
            self.assertEqual(deleted.status_code, 200, deleted.text)
            self.assertEqual(self.client.get("/test/me", headers=headers).status_code, 401)
            self.assertEqual(
                self.client.post("/auth/login", json={"email": email, "password": PASSWORD}).status_code,
                401,
            )
            with self.Session() as db:
                self.assertIsNone(db.get(User, user_id))
                self.assertIsNone(db.get(OnboardingState, (user_id, "WEB")))
                self.assertEqual(db.scalars(select(Item.user_id)).all(), [other_id])
                self.assertIsNotNone(db.get(User, other_id))
        finally:
            with self.Session() as db:
                db.execute(delete(Item).where(Item.user_id.in_([user_id, other_id])))
                db.execute(delete(User).where(User.id == other_id))
                db.commit()

    def test_registration_requires_code_and_then_allows_email_login(self):
        email = "New.User+tag@Example.com"
        res = self.client.post(
            "/auth/register/request-code",
            json={"email": email, "password": PASSWORD},
        )
        self.assertEqual(res.status_code, 202)
        generic_message = res.json()["message"]
        code = self._code_from()
        self.assertEqual(len(code), 6)
        self.assertNotIn(code, res.text)
        with self.Session() as db:
            self.assertIsNone(db.execute(select(User)).scalar_one_or_none())
            self.assertIsNotNone(db.execute(select(PendingRegistration)).scalar_one_or_none())

        # неверный код не создаёт пользователя
        res = self.client.post(
            "/auth/register/verify-code",
            json={"email": email.lower(), "code": "000000" if code != "000000" else "111111"},
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["detail"]["code"], "INVALID_CODE")

        res = self.client.post(
            "/auth/register/verify-code",
            json={"email": email.lower(), "code": code},
        )
        self.assertEqual(res.status_code, 200, res.text)
        # повторное использование кода невозможно
        res = self.client.post(
            "/auth/register/verify-code",
            json={"email": email.lower(), "code": code},
        )
        self.assertEqual(res.status_code, 400)

        # вход по нормализованному email
        token = self._login("  NEW.USER+TAG@example.com ")
        res = self.client.get("/test/me", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["email"], "new.user+tag@example.com")
        with self.Session() as db:
            user = db.execute(select(User)).scalar_one()
            self.assertEqual(user.email, "new.user+tag@example.com")
            self.assertEqual(user.email_source, "LOCAL")
            self.assertIsNotNone(user.email_verified_at)
            self.assertIsNone(user.login)

        # повторная заявка на существующий email: тот же ответ, письмо-уведомление, без кода
        res = self.client.post(
            "/auth/register/request-code",
            json={"email": email, "password": PASSWORD},
        )
        self.assertEqual(res.status_code, 202)
        self.assertEqual(res.json()["message"], generic_message)
        self.assertEqual(self._latest("account_exists").to, "new.user+tag@example.com")

        # неверный пароль
        res = self.client.post(
            "/auth/login",
            json={"email": email, "password": "wrong-password"},
        )
        self.assertEqual(res.status_code, 401)
        self.assertEqual(res.json()["detail"]["code"], "INVALID_CREDENTIALS")

    def test_code_resend_cooldown_and_attempt_limit(self):
        settings.auth_resend_cooldown_seconds = 60
        email = "cooldown@example.com"
        res = self.client.post(
            "/auth/register/request-code", json={"email": email, "password": PASSWORD}
        )
        self.assertEqual(res.status_code, 202)
        first_code = self._code_from()
        res = self.client.post("/auth/register/resend-code", json={"email": email})
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.json()["detail"]["code"], "RATE_LIMITED")
        self.assertEqual(len([m for m in self.outbox if m.template == "verify_email"]), 1)

        settings.auth_resend_cooldown_seconds = 0
        res = self.client.post("/auth/register/resend-code", json={"email": email})
        self.assertEqual(res.status_code, 202)
        second_code = self._code_from()
        if first_code != second_code:
            res = self.client.post(
                "/auth/register/verify-code", json={"email": email, "code": first_code}
            )
            self.assertEqual(res.status_code, 400)

        # после 5 неверных попыток даже верный код не принимается
        for _ in range(5):
            self.client.post(
                "/auth/register/verify-code", json={"email": email, "code": "999999"}
            )
        res = self.client.post(
            "/auth/register/verify-code", json={"email": email, "code": second_code}
        )
        self.assertEqual(res.status_code, 400)

    def test_raw_and_foreign_tokens_are_rejected(self):
        for token in ("y0_AgAAAAB123", "aaa.bbb.ccc", "garbage"):
            res = self.client.get(
                "/test/me", headers={"Authorization": f"Bearer {token}"}
            )
            self.assertEqual(res.status_code, 401)

    # --- password reset --------------------------------------------------

    def test_password_reset_revokes_sessions_and_old_password(self):
        email = "reset@example.com"
        self._register(email)
        token_one = self._login(email)
        token_two = self._login(email)
        with self.Session() as db:
            user_id = db.execute(select(User.id)).scalar_one()

        res = self.client.post("/auth/password-reset/request", json={"email": email})
        self.assertEqual(res.status_code, 202)
        reset_message = self._latest("password_reset")
        raw_token = self._reset_token_from(reset_message)
        self.assertNotIn("token=", res.text)

        # ссылка валидна, но открытие/проверка не меняет пароль
        res = self.client.post("/auth/password-reset/validate", json={"token": raw_token})
        self.assertEqual(res.status_code, 200)
        for token in (token_one, token_two):
            res = self.client.get("/test/me", headers={"Authorization": f"Bearer {token}"})
            self.assertEqual(res.status_code, 200)

        # повторный запрос отзывает предыдущую ссылку
        res = self.client.post("/auth/password-reset/request", json={"email": email})
        self.assertEqual(res.status_code, 202)
        second_token = self._reset_token_from(self._latest("password_reset"))
        self.assertNotEqual(raw_token, second_token)
        res = self.client.post("/auth/password-reset/validate", json={"token": raw_token})
        self.assertEqual(res.status_code, 410)
        self.assertEqual(res.json()["detail"]["code"], "RESET_LINK_INVALID")

        new_password = "brand-new-password-77"
        res = self.client.post(
            "/auth/password-reset/confirm",
            json={"token": second_token, "new_password": new_password},
        )
        self.assertEqual(res.status_code, 204, res.text)
        # одноразовость
        res = self.client.post(
            "/auth/password-reset/confirm",
            json={"token": second_token, "new_password": "another-password-99"},
        )
        self.assertEqual(res.status_code, 410)
        self.assertEqual(self._latest("password_changed").to, email)

        # старый пароль не работает, новый работает
        res = self.client.post("/auth/login", json={"email": email, "password": PASSWORD})
        self.assertEqual(res.status_code, 401)
        fresh_token = self._login(email, new_password)

        # старые сессии отозваны через token_version, новая — работает
        for old_token in (token_one, token_two):
            res = self.client.get(
                "/test/me", headers={"Authorization": f"Bearer {old_token}"}
            )
            self.assertEqual(res.status_code, 401)
        res = self.client.get(
            "/test/me", headers={"Authorization": f"Bearer {fresh_token}"}
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["id"], user_id)
        with self.Session() as db:
            user = db.get(User, user_id)
            self.assertEqual(user.email, email)
            self.assertEqual(user.token_version, 1)
            self.assertEqual(
                db.execute(
                    select(OnboardingState).where(OnboardingState.user_id == user_id)
                ).scalar_one().status,
                "PENDING",
            )

    def test_password_reset_concurrent_confirm_only_one_wins(self):
        email = "race@example.com"
        self._register(email)
        res = self.client.post("/auth/password-reset/request", json={"email": email})
        self.assertEqual(res.status_code, 202)
        raw_token = self._reset_token_from(self._latest("password_reset"))
        passwords = ["concurrent-password-one", "concurrent-password-two"]

        def confirm(password: str):
            with TestClient(self.app) as client:
                return client.post(
                    "/auth/password-reset/confirm",
                    json={"token": raw_token, "new_password": password},
                ).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(confirm, passwords))
        self.assertEqual(sorted(statuses), [204, 410])
        winner_index = statuses.index(204)
        loser_index = 1 - winner_index
        self.assertEqual(
            self.client.post(
                "/auth/login", json={"email": email, "password": passwords[loser_index]}
            ).status_code,
            401,
        )
        self._login(email, passwords[winner_index])

    def test_expired_reset_link_is_rejected(self):
        email = "expired@example.com"
        self._register(email)
        res = self.client.post("/auth/password-reset/request", json={"email": email})
        self.assertEqual(res.status_code, 202)
        raw_token = self._reset_token_from(self._latest("password_reset"))
        with self.Session() as db:
            row = db.execute(select(PasswordResetToken)).scalar_one()
            row.expires_at = utcnow() - timedelta(seconds=1)
            db.commit()
        res = self.client.post("/auth/password-reset/validate", json={"token": raw_token})
        self.assertEqual(res.status_code, 410)
        res = self.client.post(
            "/auth/password-reset/confirm",
            json={"token": raw_token, "new_password": "new-password-123"},
        )
        self.assertEqual(res.status_code, 410)

    def test_reset_request_is_generic_for_unknown_and_unverified(self):
        res = self.client.post(
            "/auth/password-reset/request", json={"email": "nobody@example.com"}
        )
        self.assertEqual(res.status_code, 202)
        message_unknown = res.json()["message"]
        self.assertEqual(self.outbox, [])

        self._register("known@example.com")
        res = self.client.post(
            "/auth/password-reset/request", json={"email": "known@example.com"}
        )
        self.assertEqual(res.status_code, 202)
        self.assertEqual(res.json()["message"], message_unknown)

    def test_reset_link_is_created_for_yandex_email(self):
        profile = {
            "id": 555001,
            "default_email": "yandex-user@example.com",
            "display_name": "Yandex User",
            "login": "yandex-user",
        }
        with patch("auth._fetch_yandex_profile", return_value=dict(profile)):
            res = self.client.post(
                "/auth/yandex/exchange", json={"access_token": "yandex-access"}
            )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertTrue(res.json()["user"]["email_verified"])
        self.assertEqual(res.json()["user"]["email_source"], "YANDEX")

        res = self.client.post(
            "/auth/password-reset/request", json={"email": "yandex-user@example.com"}
        )
        self.assertEqual(res.status_code, 202)
        self.assertEqual(self._latest("password_reset").to, "yandex-user@example.com")

    def test_failed_email_delivery_revokes_reset_token(self):
        self._register("mailfail@example.com")
        with self.Session() as db:
            user = db.execute(select(User)).scalar_one()
            token_row = PasswordResetToken(
                user_id=user.id,
                token_hash=hash_auth_secret("raw-token-value", "password-reset"),
                expires_at=utcnow() + timedelta(minutes=30),
            )
            db.add(token_row)
            db.commit()
            token_id = token_row.id
            target_email = user.email
            self.assertIsNone(token_row.revoked_at)

        message = build_password_reset_email(target_email, "raw-token-value", token_id)
        with patch.object(
            email_service,
            "send_email_now",
            side_effect=EmailDeliveryError("SMTP delivery failed"),
        ), patch.object(email_service.time, "sleep", return_value=None), patch.object(
            db_module, "SessionLocal", self.Session
        ):
            delivered = deliver_email(message)
        self.assertFalse(delivered)
        with self.Session() as db:
            row = db.get(PasswordResetToken, token_id)
            self.assertIsNotNone(row.revoked_at)

    # --- Yandex resolution ----------------------------------------------

    def test_yandex_does_not_auto_link_existing_email_and_proposes_own_email(self):
        self._register("taken@example.com")
        with patch(
            "auth._fetch_yandex_profile",
            return_value={
                "id": 777001,
                "default_email": "taken@example.com",
                "display_name": "Yandex",
            },
        ):
            res = self.client.post(
                "/auth/yandex/exchange", json={"access_token": "yandex-token"}
            )
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()["detail"]["code"], "EMAIL_CONFLICT")
        self.assertEqual(res.json()["detail"]["sign_in"], "password")
        with self.Session() as db:
            local_user = db.execute(
                select(User).where(User.email == "taken@example.com")
            ).scalar_one()
            self.assertIsNone(local_user.yandex_id)

        with patch(
            "auth._fetch_yandex_profile",
            return_value={
                "id": 777002,
                "default_email": "first-yandex@example.com",
                "display_name": "Yandex",
            },
        ):
            res = self.client.post(
                "/auth/yandex/exchange", json={"access_token": "yandex-token"}
            )
        self.assertEqual(res.status_code, 200)
        yandex_user_id = res.json()["user"]["id"]

        with patch(
            "auth._fetch_yandex_profile",
            return_value={
                "id": 777002,
                "default_email": "second-yandex@example.com",
                "display_name": "Yandex Updated",
            },
        ):
            res = self.client.post(
                "/auth/yandex/exchange", json={"access_token": "yandex-token-2"}
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["user"]["id"], yandex_user_id)
        self.assertEqual(res.json()["user"]["email"], "first-yandex@example.com")
        headers = {"Authorization": f"Bearer {res.json()['access_token']}"}
        review = self.client.get("/users/me/provider-profile", headers=headers).json()
        self.assertEqual(review["changes"]["email"], {
            "before": "first-yandex@example.com", "after": "second-yandex@example.com",
        })
        proposed = self.client.post("/users/me/provider-profile/apply", headers=headers, json={
            "provider": "yandex", "version": review["version"], "fields": ["email"],
        })
        self.assertEqual(proposed.status_code, 200, proposed.text)
        code = self._code_from("email_change_code")
        confirmed = self.client.post("/users/me/email/confirm", headers=headers, json={
            "code": code, "expected_email": "second-yandex@example.com",
        })
        self.assertEqual(confirmed.status_code, 200, confirmed.text)
        self.assertEqual(self.client.get("/test/me", headers=headers).json()["email"], "second-yandex@example.com")

        with self.assertRaises(YandexAuthError) as ctx:
            with self.Session() as db:
                with patch(
                    "auth._fetch_yandex_profile",
                    return_value={"id": 777003, "display_name": "No Email"},
                ):
                    resolve_yandex_user("token", db)
        self.assertEqual(ctx.exception.code, "email_required")

    # --- email change in cabinet ----------------------------------------

    def test_email_change_requires_password_and_code(self):
        email = "cabinet@example.com"
        self._register(email)
        token = self._login(email)
        headers = {"Authorization": f"Bearer {token}"}

        res = self.client.post(
            "/users/me/email/request-code",
            headers=headers,
            json={"new_email": "new-cabinet@example.com", "current_password": "wrong"},
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["detail"]["code"], "INVALID_PASSWORD")

        res = self.client.post(
            "/users/me/email/request-code",
            headers=headers,
            json={"new_email": "new-cabinet@example.com", "current_password": PASSWORD},
        )
        self.assertEqual(res.status_code, 202)
        code = self._code_from("email_change_code")
        self.assertEqual(self._latest("email_change_code").to, "new-cabinet@example.com")

        res = self.client.post(
            "/users/me/email/confirm", headers=headers, json={"code": code}
        )
        self.assertEqual(res.status_code, 200, res.text)
        templates = [m.template for m in self.outbox]
        self.assertIn("email_changed_new", templates)
        self.assertIn("email_changed_old", templates)

        self.assertEqual(
            self.client.post(
                "/auth/login", json={"email": email, "password": PASSWORD}
            ).status_code,
            401,
        )
        self._login("new-cabinet@example.com")
        with self.Session() as db:
            user = db.execute(
                select(User).where(User.email == "new-cabinet@example.com")
            ).scalar_one()
            self.assertEqual(user.email_source, "LOCAL")
            self.assertIsNotNone(user.email_verified_at)

    def test_yandex_email_cannot_be_changed_in_cabinet(self):
        with patch(
            "auth._fetch_yandex_profile",
            return_value={
                "id": 888001,
                "default_email": "ya-email@example.com",
                "display_name": "Yandex",
            },
        ):
            res = self.client.post(
                "/auth/yandex/exchange", json={"access_token": "yandex"}
            )
        self.assertEqual(res.status_code, 200)
        token = res.json()["access_token"]
        res = self.client.post(
            "/users/me/email/request-code",
            headers={"Authorization": f"Bearer {token}"},
            json={"new_email": "other@example.com", "current_password": PASSWORD},
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["detail"]["code"], "YANDEX_EMAIL_MANAGED")


if __name__ == "__main__":
    unittest.main()
