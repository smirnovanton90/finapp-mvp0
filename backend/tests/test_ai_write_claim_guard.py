"""Chat must not claim a write that no successful tool call backs."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ai_chat import orchestrator  # noqa: E402


class WriteOutcomeTests(unittest.TestCase):
    def test_create_transactions_success_is_applied(self) -> None:
        event = orchestrator._write_outcome(
            "create_transactions",
            {
                "created": 3,
                "failed": 0,
                "total": 3,
                "all_succeeded": True,
                "results": [{"ok": True, "id": 1}, {"ok": True, "id": 2}, {"ok": True, "id": 3}],
            },
        )
        self.assertTrue(event["applied"])
        self.assertEqual(event["categories"], {"create"})
        self.assertIsNone(event["error"])

    def test_create_transactions_zero_is_not_applied(self) -> None:
        event = orchestrator._write_outcome(
            "create_transactions",
            {
                "created": 0,
                "failed": 3,
                "total": 3,
                "results": [
                    {"ok": False, "error": "transaction_date is required"},
                    {"ok": False, "error": "transaction_date is required"},
                    {"ok": False, "error": "transaction_date is required"},
                ],
            },
        )
        self.assertFalse(event["applied"])
        self.assertEqual(event["error"], "transaction_date is required")

    def test_confirm_with_zero_updated_is_not_applied(self) -> None:
        event = orchestrator._write_outcome(
            "confirm_transactions",
            {
                "apply": True,
                "matched": 3,
                "updated": 0,
                "results": [{"id": 1, "ok": True, "changed": False}],
            },
        )
        self.assertFalse(event["applied"])
        self.assertEqual(event["categories"], {"confirm"})

    def test_confirm_with_updated_is_applied(self) -> None:
        event = orchestrator._write_outcome(
            "confirm_transactions",
            {"apply": True, "matched": 3, "updated": 3, "results": []},
        )
        self.assertTrue(event["applied"])

    def test_preview_apply_false_is_not_applied(self) -> None:
        event = orchestrator._write_outcome(
            "update_transactions",
            {"apply": False, "matched": 5, "sample": []},
        )
        self.assertFalse(event["applied"])

    def test_create_plan_with_empty_plan_is_applied(self) -> None:
        event = orchestrator._write_outcome(
            "create_plan_with_transactions",
            {"ok": True, "plan": {"id": 7}, "transactions": [], "created_transactions": 0},
        )
        self.assertTrue(event["applied"])

    def test_error_result_is_not_applied(self) -> None:
        event = orchestrator._write_outcome(
            "update_item",
            {"ok": False, "error_code": "ACCOUNT_NOT_FOUND", "error": "Invalid primary_item"},
        )
        self.assertFalse(event["applied"])
        self.assertEqual(event["error"], "Invalid primary_item")


class WriteClaimGuardTests(unittest.TestCase):
    def test_screenshot_false_claim_is_caught(self) -> None:
        text = "Записал переводы за 25 декабря:\n\n| Операция | Сумма |"
        self.assertEqual(orchestrator._unbacked_write_claims(text, []), ["create"])

    def test_truthful_negative_status_is_not_caught(self) -> None:
        text = "Проверил: переводы ещё не были записаны, я их как раз вношу сейчас - все на 25.12.2026."
        self.assertEqual(orchestrator._unbacked_write_claims(text, []), [])

    def test_question_and_future_are_not_caught(self) -> None:
        for text in (
            "Подтвердить эти три перевода вместе с двумя операциями?",
            "Операции будут записаны после вашего подтверждения.",
            "Я бы записал их, но не хватает данных.",
            "Не удалось записать переводы, уточните счёт.",
        ):
            self.assertEqual(orchestrator._unbacked_write_claims(text, []), [], text)

    def test_historical_state_is_not_caught(self) -> None:
        for text in (
            "Вчера были записаны три перевода.",
            "Ранее я записал эти операции.",
            "Операции уже записаны в базе.",
        ):
            self.assertEqual(orchestrator._unbacked_write_claims(text, []), [], text)

    def test_claim_is_allowed_when_matching_write_succeeded(self) -> None:
        events = [
            orchestrator._write_outcome(
                "create_transactions",
                {"created": 3, "total": 3, "results": [{"ok": True, "id": 1}]},
            )
        ]
        self.assertEqual(orchestrator._unbacked_write_claims("Записал переводы.", events), [])

    def test_failed_create_does_not_allow_claim(self) -> None:
        events = [
            orchestrator._write_outcome(
                "create_transactions",
                {
                    "created": 0,
                    "total": 3,
                    "results": [{"ok": False, "error": "Invalid primary_item"}],
                },
            )
        ]
        self.assertEqual(orchestrator._unbacked_write_claims("Создал 3 перевода.", events), ["create"])

    def test_confirm_claim_requires_confirm_result(self) -> None:
        create_events = [
            orchestrator._write_outcome(
                "create_transactions",
                {"created": 3, "total": 3, "results": [{"ok": True, "id": 1}]},
            )
        ]
        self.assertEqual(
            orchestrator._unbacked_write_claims("Подтвердил все три перевода.", create_events),
            ["confirm"],
        )
        create_events.append(
            orchestrator._write_outcome(
                "confirm_transactions",
                {"apply": True, "matched": 3, "updated": 3, "results": []},
            )
        )
        self.assertEqual(
            orchestrator._unbacked_write_claims("Подтвердил все три перевода.", create_events),
            [],
        )

    def test_passive_success_claim_is_caught_without_write(self) -> None:
        self.assertEqual(
            orchestrator._unbacked_write_claims("Готово, переводы внесены.", []),
            ["create"],
        )

    def test_negated_claim_is_not_caught(self) -> None:
        for text in (
            "Я ничего не записал.",
            "Операции не добавлены.",
            "Ничего не удалил.",
        ):
            self.assertEqual(orchestrator._unbacked_write_claims(text, []), [], text)

    def test_other_write_category_does_not_allow_false_delete_claim(self) -> None:
        events = [
            orchestrator._write_outcome(
                "create_transactions",
                {"created": 1, "total": 1, "results": [{"ok": True, "id": 1}]},
            )
        ]
        self.assertEqual(orchestrator._unbacked_write_claims("Удалил операцию.", events), ["delete"])


class PromptAndToolContractTests(unittest.TestCase):
    def test_prompt_forbids_success_claims_on_zero_created(self) -> None:
        self.assertIn("created=0", orchestrator.SYSTEM_PROMPT)
        self.assertIn("НЕ говори, что записал/создал", orchestrator.SYSTEM_PROMPT)
        self.assertIn("UNCONFIRMED", orchestrator.SYSTEM_PROMPT)


if __name__ == "__main__":
    unittest.main()
