import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException

import integrations
import tbank_sync
from config import Settings, settings
from integration_gate import INTEGRATIONS_DISABLED_DETAIL, ensure_integrations_enabled
from schemas import (
    BrokerAccountLinksPut,
    TbankCompleteImportIn,
    UserIntegrationCreate,
    UserIntegrationPatch,
)


class _FakeDb:
    def __init__(self, row):
        self.row = row
        self.committed = False
        self.refreshed = False

    def get(self, _model, _id):
        return self.row

    def commit(self):
        self.committed = True

    def refresh(self, _row):
        self.refreshed = True


def _row():
    now = datetime.now(timezone.utc)
    return SimpleNamespace(
        id=7,
        user_id=1,
        provider="TBANK_INVEST",
        token_ciphertext="encrypted-token",
        sandbox=False,
        last_sync_at=None,
        last_error=None,
        tbank_is_premium=None,
        tbank_is_qualified=None,
        tbank_risk_category=None,
        tbank_info_fetched_at=None,
        tbank_wizard_import_completed_at=None,
        created_at=now,
        updated_at=now,
    )


class IntegrationsFeatureFlagTest(unittest.TestCase):
    def test_settings_switch_defaults_to_off_and_parses_env(self):
        self.assertFalse(Settings(_env_file=None, integrations_enabled=None).integrations_enabled)
        self.assertFalse(Settings(_env_file=None, integrations_enabled="false").integrations_enabled)
        self.assertTrue(Settings(_env_file=None, integrations_enabled="true").integrations_enabled)

    def test_gate_blocks_when_disabled_and_allows_when_enabled(self):
        with patch.object(settings, "integrations_enabled", False):
            with self.assertRaises(HTTPException) as ctx:
                ensure_integrations_enabled()
            self.assertEqual(ctx.exception.status_code, 403)
            self.assertEqual(ctx.exception.detail, INTEGRATIONS_DISABLED_DETAIL)
        with patch.object(settings, "integrations_enabled", True):
            ensure_integrations_enabled()

    def test_all_connect_read_and_import_routes_are_blocked_when_disabled(self):
        user = SimpleNamespace(id=1)
        db = object()
        with patch.object(settings, "integrations_enabled", False):
            calls = [
                lambda: integrations.list_integrations(db=db, user=user),
                lambda: integrations.create_or_get_integration(
                    payload=UserIntegrationCreate(), db=db, user=user
                ),
                lambda: integrations.get_integration(7, db=db, user=user),
                lambda: integrations.patch_integration(
                    7, UserIntegrationPatch(token="token"), db=db, user=user
                ),
                lambda: integrations.sync_integration(7, db=db, user=user),
                lambda: integrations.get_tbank_info(7, db=db, user=user),
                lambda: integrations.get_tbank_accounts(7, db=db, user=user),
                lambda: integrations.preview_tbank_import(7, db=db, user=user),
                lambda: integrations.complete_tbank_wizard_import(
                    7, TbankCompleteImportIn(mappings=[]), db=db, user=user
                ),
                lambda: integrations.list_account_links(7, db=db, user=user),
                lambda: integrations.put_account_links(
                    7, BrokerAccountLinksPut(links=[]), db=db, user=user
                ),
            ]
            for call in calls:
                with self.subTest(call=call):
                    with self.assertRaises(HTTPException) as ctx:
                        call()
                    self.assertEqual(ctx.exception.status_code, 403)

    def test_sync_helpers_are_blocked_when_disabled(self):
        integration = SimpleNamespace(id=7, user_id=1, token_ciphertext="token")
        payload = TbankCompleteImportIn(mappings=[])
        with patch.object(settings, "integrations_enabled", False):
            calls = [
                lambda: tbank_sync.run_tbank_sync(object(), integration),
                lambda: tbank_sync.set_integration_token(integration, "token"),
                lambda: tbank_sync.fetch_tbank_info_snapshot(object(), integration),
                lambda: tbank_sync.list_tbank_open_accounts(object(), integration),
                lambda: tbank_sync.preview_tbank_operations_import(object(), integration),
                lambda: tbank_sync.complete_tbank_import(object(), integration, payload),
            ]
            for call in calls:
                with self.subTest(call=call):
                    with self.assertRaises(HTTPException) as ctx:
                        call()
                    self.assertEqual(ctx.exception.status_code, 403)

    def test_revoke_token_remains_available_when_disabled(self):
        row = _row()
        db = _FakeDb(row)
        with patch.object(settings, "integrations_enabled", False):
            out = integrations.delete_integration_token(
                7, db=db, user=SimpleNamespace(id=1)
            )
        self.assertIsNone(row.token_ciphertext)
        self.assertFalse(out.has_token)
        self.assertTrue(db.committed)
        self.assertTrue(db.refreshed)

    def test_features_endpoint_reflects_switch(self):
        import main

        with patch.object(settings, "integrations_enabled", False):
            self.assertFalse(main.get_features().integrations_enabled)
        with patch.object(settings, "integrations_enabled", True):
            self.assertTrue(main.get_features().integrations_enabled)


if __name__ == "__main__":
    unittest.main()
