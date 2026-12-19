"""Persona registry and lightweight router for the unified AI chat."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any


PERSONA_FINATIK = "finatik"
PERSONA_PLANNER = "planner"
PERSONA_REPORTER = "reporter"
PERSONA_ROBOT = "robot"

DEFAULT_PERSONA_ID = PERSONA_FINATIK


@dataclass(frozen=True)
class Persona:
    id: str
    display_name: str
    short_bio: str
    system_addon: str
    avatar_key: str
    # None = all tools; otherwise allowlist (plus memory/journal/web always kept by bridge)
    tool_allowlist: frozenset[str] | None = None


PERSONAS: dict[str, Persona] = {
    PERSONA_FINATIK: Persona(
        id=PERSONA_FINATIK,
        display_name="Финатик",
        short_bio="Фактический учёт: операции, счета, категории, контрагенты",
        avatar_key="finatik",
        system_addon=(
            "Сейчас ты в роли Финатика — фактический учёт. "
            "Фокус: операции, счета/активы, категории, контрагенты, контрольные точки. "
            "Отвечай коротко, как в мессенджере: 2–6 коротких абзацев или короткий список. "
            "Длинные отчёты и таблицы — только если пользователь явно просит. "
            "Не уходи в планирование и длинную аналитику, если вопрос про факт."
        ),
    ),
    PERSONA_PLANNER: Persona(
        id=PERSONA_PLANNER,
        display_name="Планировщик",
        short_bio="Планы, цели, напоминания и будущие платежи",
        avatar_key="planner",
        system_addon=(
            "Сейчас ты в роли Планировщика. "
            "Фокус: планы (Plan), цели (Goal), плановые операции, графики платежей. "
            "Отвечай коротко и по делу, предлагай конкретные следующие шаги. "
            "Не путай планы с целями. Длинные простыни — только по явной просьбе."
        ),
    ),
    PERSONA_REPORTER: Persona(
        id=PERSONA_REPORTER,
        display_name="Аналитик",
        short_bio="Отчёты, сводки и разбор доходов/расходов",
        avatar_key="reporter",
        system_addon=(
            "Сейчас ты в роли Аналитика. "
            "Фокус: отчёты, сводки, топ категорий, динамика доходов/расходов, чистые активы. "
            "Давай компактные выводы: 1–2 главных инсайта + короткие цифры. "
            "Подробные таблицы — только если пользователь просит развернуть."
        ),
    ),
    PERSONA_ROBOT: Persona(
        id=PERSONA_ROBOT,
        display_name="Робот",
        short_bio="Служебные сообщения без нейросети",
        avatar_key="robot",
        system_addon="",
    ),
}


_PLANNER_RE = re.compile(
    r"\b(план|планов|планов\w*|запланир|график\s+платеж|напоминан|"
    r"цел[ьи]|лимит|budget|upcoming|расписан)\w*\b",
    re.IGNORECASE,
)
_REPORTER_RE = re.compile(
    r"\b(отч[её]т|сводк|аналит|статистик|топ\s+категор|куда\s+уходят|"
    r"динамик|сравни|за\s+месяц|за\s+период|доход[ыа]?\s+и\s+расход|"
    r"расход[ыа]?\s+по|инсайт)\w*\b",
    re.IGNORECASE,
)


def get_persona(persona_id: str | None) -> Persona:
    if persona_id and persona_id in PERSONAS:
        return PERSONAS[persona_id]
    return PERSONAS[DEFAULT_PERSONA_ID]


def list_personas_public() -> list[dict[str, Any]]:
    return [
        {
            "id": p.id,
            "display_name": p.display_name,
            "short_bio": p.short_bio,
            "avatar_key": p.avatar_key,
        }
        for p in PERSONAS.values()
    ]


def route_persona(user_text: str, *, attachments: list | None = None) -> str:
    """Keyword router; default finatik. Attachments (receipts) → accounting."""
    text = (user_text or "").strip()
    if attachments:
        return PERSONA_FINATIK
    if not text:
        return PERSONA_FINATIK
    # Reporter slightly preferred when both match (отчёт vs план отчёта rare)
    if _REPORTER_RE.search(text):
        return PERSONA_REPORTER
    if _PLANNER_RE.search(text):
        return PERSONA_PLANNER
    return PERSONA_FINATIK
