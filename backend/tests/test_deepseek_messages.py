"""DeepSeek tool history must stay paired and carry reasoning_content."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ai_chat.providers.deepseek import (  # noqa: E402
    LEGACY_REASONING_PLACEHOLDER,
    drop_tool_transcript,
    prepare_messages_for_tool_request,
)


def _call(call_id: str, name: str = "get_items", arguments: str = "{}") -> dict:
    return {
        "id": call_id,
        "type": "function",
        "function": {"name": name, "arguments": arguments},
    }


class PrepareMessagesTests(unittest.TestCase):
    def test_orphan_tool_is_dropped(self) -> None:
        out = prepare_messages_for_tool_request(
            [
                {"role": "system", "content": "sys"},
                {"role": "tool", "tool_call_id": "call_a", "content": "{}"},
                {"role": "user", "content": "привет"},
            ]
        )
        self.assertEqual([m["role"] for m in out], ["system", "user"])

    def test_legacy_tool_pair_gets_reasoning(self) -> None:
        out = prepare_messages_for_tool_request(
            [
                {"role": "user", "content": "баланс"},
                {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [_call("call_a")],
                },
                {"role": "tool", "tool_call_id": "call_a", "content": '{"ok": true}'},
                {"role": "assistant", "content": "На счёте 10 ₽"},
            ]
        )
        self.assertEqual(out[1]["tool_calls"][0]["id"], "call_a")
        self.assertEqual(out[1]["reasoning_content"], LEGACY_REASONING_PLACEHOLDER)
        self.assertEqual(out[2]["role"], "tool")
        self.assertEqual(out[2]["tool_call_id"], "call_a")
        self.assertEqual(out[3]["reasoning_content"], LEGACY_REASONING_PLACEHOLDER)
        self.assertNotIn("tool_calls", out[3])

    def test_real_reasoning_is_kept(self) -> None:
        out = prepare_messages_for_tool_request(
            [
                {
                    "role": "assistant",
                    "content": "",
                    "reasoning_content": "Сначала сверю счета.",
                    "tool_calls": [_call("call_b", arguments={"query": "x"})],
                },
                {"role": "tool", "tool_call_id": "call_b", "content": "{}"},
            ]
        )
        self.assertEqual(out[0]["reasoning_content"], "Сначала сверю счета.")
        self.assertEqual(out[0]["tool_calls"][0]["function"]["arguments"], '{"query": "x"}')

    def test_incomplete_tool_group_is_collapsed(self) -> None:
        out = prepare_messages_for_tool_request(
            [
                {
                    "role": "assistant",
                    "content": "Смотрю операции.",
                    "tool_calls": [_call("call_a"), _call("call_b")],
                },
                {"role": "tool", "tool_call_id": "call_a", "content": "{}"},
                {"role": "user", "content": "дальше"},
            ]
        )
        self.assertEqual([m["role"] for m in out], ["assistant", "user"])
        self.assertNotIn("tool_calls", out[0])
        self.assertEqual(out[0]["content"], "Смотрю операции.")

    def test_drop_tool_transcript_keeps_visible_text(self) -> None:
        out = drop_tool_transcript(
            [
                {"role": "user", "content": "вопрос"},
                {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [_call("call_a")],
                },
                {"role": "tool", "tool_call_id": "call_a", "content": "{}"},
                {"role": "assistant", "content": "Готово"},
            ]
        )
        self.assertEqual([m["role"] for m in out], ["user", "assistant"])
        self.assertEqual(out[1]["content"], "Готово")


if __name__ == "__main__":
    unittest.main()
