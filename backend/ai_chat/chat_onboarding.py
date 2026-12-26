"""Первый чат после слайдов онбординга: шаги мастера и плашки закрытых ответов."""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy.orm import Session

from models import User

STEP_DONE = "done"
STEP_BASE_CURRENCY = "base_currency"
STEP_ACCOUNTS = "accounts"
STEP_ACCOUNTS_CONFIRM = "accounts_confirm"
STEP_ACCOUNTS_MORE = "accounts_more"
STEP_ACCOUNTS_FREQ = "accounts_freq"
STEP_INVESTMENTS = "investments"
STEP_INVESTMENTS_CONFIRM = "investments_confirm"
STEP_INVESTMENTS_MORE = "investments_more"
STEP_INVESTMENTS_FREQ = "investments_freq"
STEP_PROPERTY = "property"
STEP_PROPERTY_CONFIRM = "property_confirm"
STEP_PROPERTY_MORE = "property_more"
STEP_PROPERTY_FREQ = "property_freq"
STEP_DEBTS = "debts"
STEP_DEBTS_CONFIRM = "debts_confirm"
STEP_DEBTS_MORE = "debts_more"
STEP_DEBTS_FREQ = "debts_freq"
STEP_HISTORY = "history"
STEP_HISTORY_BANK = "history_bank"
STEP_HISTORY_SOURCE = "history_source"
STEP_HISTORY_PERIOD = "history_period"
STEP_HISTORY_UPLOAD = "history_upload"
STEP_HISTORY_CONFIRM = "history_confirm"
STEP_PLANS = "plans"
STEP_PLANS_TERM = "plans_term"
STEP_PLANS_COLLECT = "plans_collect"
STEP_PLANS_CONFIRM = "plans_confirm"
STEP_REMINDERS = "reminders"
STEP_BUDGETS = "budgets"
STEP_BUDGETS_START = "budgets_start"
STEP_BUDGETS_COLLECT = "budgets_collect"
STEP_BUDGETS_CONFIRM = "budgets_confirm"
STEP_BUDGETS_AMOUNT = "budgets_amount"
STEP_CATALOGS = "catalogs"
STEP_CATALOGS_ADD = "catalogs_add"

FINISH_TEXT = (
    "Отлично, всё настроено. Теперь можно пройтись по вкладкам и посмотреть, "
    "что получилось. Или попроси меня собрать какую-нибудь аналитику."
)

ACTIVE_STEPS = frozenset(
    {
        STEP_BASE_CURRENCY,
        STEP_ACCOUNTS,
        STEP_ACCOUNTS_CONFIRM,
        STEP_ACCOUNTS_MORE,
        STEP_ACCOUNTS_FREQ,
        STEP_INVESTMENTS,
        STEP_INVESTMENTS_CONFIRM,
        STEP_INVESTMENTS_MORE,
        STEP_INVESTMENTS_FREQ,
        STEP_PROPERTY,
        STEP_PROPERTY_CONFIRM,
        STEP_PROPERTY_MORE,
        STEP_PROPERTY_FREQ,
        STEP_DEBTS,
        STEP_DEBTS_CONFIRM,
        STEP_DEBTS_MORE,
        STEP_DEBTS_FREQ,
        STEP_HISTORY,
        STEP_HISTORY_BANK,
        STEP_HISTORY_SOURCE,
        STEP_HISTORY_PERIOD,
        STEP_HISTORY_UPLOAD,
        STEP_HISTORY_CONFIRM,
        STEP_PLANS,
        STEP_PLANS_TERM,
        STEP_PLANS_COLLECT,
        STEP_PLANS_CONFIRM,
        STEP_REMINDERS,
        STEP_BUDGETS,
        STEP_BUDGETS_START,
        STEP_BUDGETS_COLLECT,
        STEP_BUDGETS_CONFIRM,
        STEP_BUDGETS_AMOUNT,
        STEP_CATALOGS,
        STEP_CATALOGS_ADD,
    }
)

OPENING_MARK = "соберем, что у меня есть сейчас"

GREETING_TEXT = (
    "Привет. Соберём картину на сегодня.\n"
    "Сначала выбери базовую валюту — в ней будут показаны все суммы, капитал и отчёты. "
    "Например, RUB, USD, EUR или CNY."
)

GREETING_QUICK_REPLIES = ["RUB", "USD", "EUR", "CNY"]

LATER_ASSETS = (
    "Если потом что-то вспомнишь, это можно добавить на вкладке «Активы» "
    "или просто написать мне - я всё внесу."
)
LATER_TRANSACTIONS = (
    "Если потом вспомнишь операцию, её можно добавить на вкладке «Транзакции» "
    "или написать мне - я всё внесу."
)
LATER_PLANS = (
    "Если потом вспомнишь регулярный платёж, его можно добавить на вкладке «Планы платежей» "
    "или написать мне - я всё внесу."
)
LATER_BUDGETS = (
    "Если потом вспомнишь бюджет, его можно добавить на вкладке «Бюджеты» "
    "или написать мне - я всё внесу."
)

_MARKER_RE = re.compile(
    r"\[\[chips:(none|accounts|confirm|more_accounts|investments|more_investments|property|more_property|debts|more_debts|"
    r"history|history_source|history_period|history_save|plans|plans_term|"
    r"reminders|budgets|budget_start|budget_amount|catalogs|card_link|actualization_freq|done)"
    r"(?::(\d{1,12}))?\]\]",
    re.IGNORECASE,
)

_CURRENCY_ALIASES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("RUB", ("rub", "руб", "₽", "ruble")),
    ("USD", ("usd", "доллар", "$", "dollar")),
    ("EUR", ("eur", "евро", "€", "euro")),
    ("CNY", ("cny", "юан", "¥", "yuan", "renminbi")),
    ("GBP", ("gbp", "фунт", "£", "pound")),
    ("CHF", ("chf", "франк", "franc")),
    ("JPY", ("jpy", "иен", "йен", "yen")),
    ("KZT", ("kzt", "тенге", "tenge")),
    ("BYN", ("byn", "белорусск", "belarus")),
    ("TRY", ("try", "лир", "lira")),
    ("AED", ("aed", "дирхам", "dirham")),
    ("THB", ("thb", "бат", "baht")),
    ("INR", ("inr", "рупи", "rupee")),
    ("KRW", ("krw", "вон", "won")),
)
_CURRENCY_CODE_RE = re.compile(r"(?<![A-Za-z])([A-Za-z]{3})(?![A-Za-z])")


def extract_base_currency_code(text: str | None) -> str | None:
    """Найти код валюты в ответе пользователя на шаге выбора базовой валюты."""
    raw = (text or "").strip()
    if not raw:
        return None
    lowered = _norm(raw)
    for code, aliases in _CURRENCY_ALIASES:
        for alias in aliases:
            if alias in lowered:
                return code
    # Также принимаем любой трёхбуквенный ISO-код латиницей (KZT, GEL и т.п.).
    for match in _CURRENCY_CODE_RE.finditer(raw):
        code = match.group(1).upper()
        if code.isalpha():
            return code
    return None

_CONFIRM_WORDS = (
    "верно",
    "да",
    "ок",
    "окей",
    "правильно",
    "всё верно",
    "все верно",
    "подтверждаю",
    "записывай",
    "запиши",
    "записать",
    "согласен",
    "согласна",
)
_FIX_WORDS = (
    "поправить",
    "поправь",
    "исправить",
    "исправь",
    "неверно",
    "не верно",
    "не так",
    "ошибка",
    "поправить список",
)
_SKIP_WORDS = (
    "нет",
    "пока нет",
    "пропусти",
    "пропустить",
    "потом",
    "не сейчас",
    "без этого",
    "не надо",
    "не нужно",
)


@dataclass(frozen=True)
class OnboardingTurn:
    step: str
    intent: str
    prompt: str
    currency_code: str | None = None


def is_active(step: str | None) -> bool:
    return bool(step) and step in ACTIVE_STEPS


def start_chat_onboarding(db: Session, user: User) -> str | None:
    current = (user.chat_onboarding_step or "").strip() or None
    if current == STEP_DONE:
        return STEP_DONE
    if is_active(current):
        return current
    user.chat_onboarding_step = STEP_BASE_CURRENCY
    db.add(user)
    db.commit()
    db.refresh(user)
    return user.chat_onboarding_step


def prepare_turn(
    user: User,
    user_text: str,
    *,
    has_attachments: bool,
) -> OnboardingTurn | None:
    step = (user.chat_onboarding_step or "").strip()
    if not is_active(step) and step != STEP_DONE and OPENING_MARK in _norm(user_text):
        user.chat_onboarding_step = STEP_BASE_CURRENCY
        step = STEP_BASE_CURRENCY
    if not is_active(step):
        return None
    intent = _intent(step, user_text, has_attachments=has_attachments)
    currency_code = (
        extract_base_currency_code(user_text)
        if step == STEP_BASE_CURRENCY and intent == "base_currency"
        else None
    )
    return OnboardingTurn(
        step=step,
        intent=intent,
        prompt=_prompt(step, intent, user_text, has_attachments=has_attachments),
        currency_code=currency_code,
    )


def strip_chip_markers(text: str) -> str:
    clean, _marker, _amount = _strip_marker(text)
    return clean


def settle_reply(
    db: Session,
    user: User,
    turn: OnboardingTurn,
    assistant_text: str,
) -> tuple[str, list[str]]:
    clean, marker, amount = _strip_marker(assistant_text)
    currency_applied = True
    if turn.step == STEP_BASE_CURRENCY and turn.currency_code:
        currency_applied = _apply_base_currency(db, user, turn.currency_code)
    chips, next_step = _chips_and_step(turn, clean, marker, amount)
    if turn.step == STEP_BASE_CURRENCY and not currency_applied:
        next_step = STEP_BASE_CURRENCY
    user.chat_onboarding_step = next_step
    db.add(user)
    db.commit()
    db.refresh(user)
    if next_step == STEP_DONE:
        return FINISH_TEXT, []
    return clean, chips


def _apply_base_currency(db: Session, user: User, code: str) -> bool:
    from sqlalchemy import select

    from models import Currency

    normalized = (code or "").strip().upper()
    if len(normalized) != 3:
        return False
    if normalized != "RUB":
        exists = db.execute(
            select(Currency.iso_char_code).where(
                Currency.iso_char_code == normalized
            )
        ).scalar_one_or_none()
        if exists is None:
            return False
    user.base_currency = normalized
    db.add(user)
    return True


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower().replace("ё", "е"))


def _intent(step: str, user_text: str, *, has_attachments: bool) -> str:
    text = _norm(user_text)
    if step == STEP_BASE_CURRENCY:
        return "base_currency" if extract_base_currency_code(user_text) else "unclear"
    if step == STEP_ACCOUNTS and OPENING_MARK in text:
        return "kickoff"
    if has_attachments and step in {
        STEP_ACCOUNTS,
        STEP_ACCOUNTS_MORE,
        STEP_INVESTMENTS,
        STEP_INVESTMENTS_MORE,
        STEP_PROPERTY,
        STEP_PROPERTY_MORE,
        STEP_DEBTS,
        STEP_DEBTS_MORE,
        STEP_HISTORY_UPLOAD,
        STEP_HISTORY,
        STEP_HISTORY_BANK,
        STEP_HISTORY_SOURCE,
        STEP_HISTORY_PERIOD,
        STEP_PLANS_COLLECT,
        STEP_PLANS_TERM,
    }:
        return "files"
    if not text and has_attachments:
        return "files"

    if step in {
        STEP_ACCOUNTS_FREQ,
        STEP_INVESTMENTS_FREQ,
        STEP_PROPERTY_FREQ,
        STEP_DEBTS_FREQ,
    }:
        if "не актуализ" in text or text in {"никогда", "не нужно", "не надо"}:
            return "freq_never"
        if "день" in text or "дня" in text or "ежеднев" in text:
            return "freq_daily"
        if "недел" in text:
            return "freq_weekly"
        if "полгод" in text or "полугод" in text or "6 месяц" in text:
            return "freq_semiannual"
        if "год" in text or "ежегод" in text:
            return "freq_yearly"
        if "месяц" in text:
            return "freq_monthly"
        if text:
            return "unclear"
        return "unclear"

    if step in {
        STEP_ACCOUNTS_CONFIRM,
        STEP_INVESTMENTS_CONFIRM,
        STEP_PROPERTY_CONFIRM,
        STEP_DEBTS_CONFIRM,
        STEP_PLANS_CONFIRM,
        STEP_BUDGETS_CONFIRM,
        STEP_HISTORY_CONFIRM,
    }:
        if _matches_any(text, _FIX_WORDS) or text in {"поправить список"}:
            return "fix"
        if step == STEP_HISTORY_CONFIRM and text in {"записать", "запиши", "да"}:
            return "confirm"
        if _matches_any(text, _CONFIRM_WORDS) or text == "верно":
            return "confirm"
        if text:
            return "provide"
        return "unclear"

    if step == STEP_INVESTMENTS and (
        text in {"инвестиций нет", "нет инвестиций", "инвестиций нету"}
        or _matches_any(text, _SKIP_WORDS)
    ):
        return "skip"
    if step == STEP_PROPERTY and (
        text in {"имущества нет", "нет имущества", "имущества нету"}
        or _matches_any(text, _SKIP_WORDS)
    ):
        return "skip"
    if step == STEP_DEBTS and (
        text in {"долгов нет", "нет долгов", "долгов нету"}
        or _matches_any(text, _SKIP_WORDS)
    ):
        return "skip"
    if step in {STEP_ACCOUNTS_MORE, STEP_INVESTMENTS_MORE, STEP_PROPERTY_MORE, STEP_DEBTS_MORE}:
        if text in {"дальше", "это все", "это всё", "все", "всё"} or text.startswith("дальше"):
            return "next"
        if "еще" in text or "ещё" in (user_text or "").lower() or text.startswith("добавить"):
            return "more"
        if text or has_attachments:
            return "provide"
        return "unclear"
    if step == STEP_HISTORY and (
        text in {"да, загружу", "да загружу", "загружу", "да"}
        or text.startswith("да,")
    ):
        return "yes"
    if step == STEP_HISTORY and (
        text in {"пока без истории", "без истории"} or _matches_any(text, _SKIP_WORDS)
    ):
        return "skip"
    if step == STEP_HISTORY_SOURCE:
        if "подскаж" in text or "как скачать" in text:
            return "help"
        if "скрин" in text:
            return "screens"
        if "выписк" in text or text.startswith("пришлю"):
            return "statement"
        if has_attachments:
            return "files"
        if text:
            return "provide"
        return "unclear"
    if step == STEP_PLANS_TERM:
        if "год" in text:
            return "term_year"
        if "полгод" in text or "6 месяц" in text:
            return "term_half"
        if "месяц" in text:
            return "term_quarter"
        if text:
            return "provide"
        return "unclear"
    if step == STEP_HISTORY_PERIOD:
        if "полгод" in text or "6 месяц" in text:
            return "period_half"
        if "3 месяц" in text or "три месяц" in text:
            return "period_quarter"
        if "месяц" in text:
            return "period_month"
        if has_attachments:
            return "files"
        if text:
            return "provide"
        return "unclear"
    if step == STEP_PLANS and (
        text in {"да, есть", "да есть", "есть", "да"} or text.startswith("да")
    ):
        return "yes"
    if step == STEP_PLANS and (
        text in {"пока нет"} or _matches_any(text, _SKIP_WORDS)
    ):
        return "skip"
    if step == STEP_REMINDERS and (
        text in {"напоминать", "да", "напоминай"} or text.startswith("напомин")
    ):
        return "yes"
    if step == STEP_REMINDERS and (
        text in {"без напоминаний", "не напоминать"} or _matches_any(text, _SKIP_WORDS)
    ):
        return "skip"
    if step == STEP_BUDGETS and (
        text in {"да, есть цели", "да есть цели", "есть цели", "да"}
        or text.startswith("да")
    ):
        return "yes"
    if step == STEP_BUDGETS and (
        text in {"пока без бюджетов", "без бюджетов"} or _matches_any(text, _SKIP_WORDS)
    ):
        return "skip"
    if step == STEP_BUDGETS_START:
        if "категор" in text:
            return "budget_category"
        if "доход" in text:
            return "budget_income"
        if "расход" in text:
            return "budget_expense"
        if text:
            return "provide"
        return "unclear"
    if step == STEP_BUDGETS_AMOUNT:
        if text.startswith("да,") or text in {"да", "верно"}:
            return "confirm"
        if "друг" in text:
            return "fix"
        if text:
            return "provide"
        return "unclear"
    if step == STEP_CATALOGS:
        if text in {"хватит встроенных", "встроенных хватит"} or _matches_any(text, _SKIP_WORDS):
            return "skip"
        if text in {"добавить свои", "да", "добавить"} or text.startswith("добав"):
            return "yes"
        if text:
            return "provide"
        return "unclear"
    if step == STEP_CATALOGS_ADD:
        if _matches_any(text, _SKIP_WORDS) or text in {"хватит", "готово"}:
            return "skip"
        if _matches_any(text, _CONFIRM_WORDS):
            return "confirm"
        if text or has_attachments:
            return "provide"
        return "unclear"

    if text or has_attachments:
        return "provide"
    return "unclear"


def _matches_any(text: str, words: tuple[str, ...]) -> bool:
    if text in words:
        return True
    return any(text == word or text.startswith(word + " ") for word in words)


def _strip_marker(text: str) -> tuple[str, str | None, int | None]:
    raw = text or ""
    marker = None
    amount = None
    for match in _MARKER_RE.finditer(raw):
        marker = match.group(1).lower()
        amount = int(match.group(2)) if match.group(2) else None
    clean = _MARKER_RE.sub("", raw)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return clean, marker, amount


def _format_rub(amount: int) -> str:
    return f"{amount:,}".replace(",", " ")


def _chips_for(marker: str, amount: int | None) -> list[str]:
    if marker == "confirm":
        return ["Верно", "Поправить"]
    if marker == "property":
        return ["Имущества нет"]
    if marker == "investments":
        return ["Инвестиций нет"]
    if marker == "more_investments":
        return ["Добавить ещё", "Дальше"]
    if marker == "more_accounts":
        return ["Добавить ещё", "Дальше"]
    if marker == "more_property":
        return ["Добавить ещё", "Дальше"]
    if marker == "debts":
        return ["Долгов нет"]
    if marker == "more_debts":
        return ["Добавить ещё", "Дальше"]
    if marker == "history":
        return ["Да, загружу", "Пока без истории"]
    if marker == "history_source":
        return ["Подскажи, как скачать", "Пришлю выписку", "Пришлю скриншоты"]
    if marker == "history_period":
        return ["Последний месяц", "3 месяца", "Полгода"]
    if marker == "plans_term":
        return ["3 месяца", "Полгода", "Год"]
    if marker == "history_save":
        return ["Записать", "Поправить список"]
    if marker == "plans":
        return ["Да, есть", "Пока нет"]
    if marker == "reminders":
        return ["Напоминать", "Без напоминаний"]
    if marker == "budgets":
        return ["Да, есть цели", "Пока без бюджетов"]
    if marker == "budget_start":
        return ["Доход на месяц", "Расход на месяц", "По категориям"]
    if marker == "budget_amount" and amount:
        return [f"Да, {_format_rub(amount)}", "Другая сумма"]
    if marker == "catalogs":
        return ["Добавить свои", "Хватит встроенных"]
    if marker == "card_link":
        return ["Привязать к счёту", "Оставить отдельно"]
    if marker == "actualization_freq":
        return [
            "Раз в день",
            "Раз в неделю",
            "Раз в месяц",
            "Раз в полгода",
            "Раз в год",
            "Не актуализировать",
        ]
    return []


def _step_for_marker(marker: str) -> str | None:
    return {
        "accounts": STEP_ACCOUNTS,
        "confirm": None,
        "more_accounts": STEP_ACCOUNTS_MORE,
        "investments": STEP_INVESTMENTS,
        "more_investments": STEP_INVESTMENTS_MORE,
        "property": STEP_PROPERTY,
        "more_property": STEP_PROPERTY_MORE,
        "debts": STEP_DEBTS,
        "more_debts": STEP_DEBTS_MORE,
        "history": STEP_HISTORY,
        "history_source": STEP_HISTORY_SOURCE,
        "history_period": STEP_HISTORY_PERIOD,
        "history_save": STEP_HISTORY_CONFIRM,
        "plans": STEP_PLANS,
        "plans_term": STEP_PLANS_TERM,
        "reminders": STEP_REMINDERS,
        "budgets": STEP_BUDGETS,
        "budget_start": STEP_BUDGETS_START,
        "budget_amount": STEP_BUDGETS_AMOUNT,
        "catalogs": STEP_CATALOGS,
        "done": STEP_DONE,
        "none": None,
    }.get(marker)


def _confirm_step(step: str) -> str:
    return {
        STEP_ACCOUNTS: STEP_ACCOUNTS_CONFIRM,
        STEP_ACCOUNTS_CONFIRM: STEP_ACCOUNTS_CONFIRM,
        STEP_ACCOUNTS_MORE: STEP_ACCOUNTS_CONFIRM,
        STEP_INVESTMENTS: STEP_INVESTMENTS_CONFIRM,
        STEP_INVESTMENTS_CONFIRM: STEP_INVESTMENTS_CONFIRM,
        STEP_INVESTMENTS_MORE: STEP_INVESTMENTS_CONFIRM,
        STEP_PROPERTY: STEP_PROPERTY_CONFIRM,
        STEP_PROPERTY_CONFIRM: STEP_PROPERTY_CONFIRM,
        STEP_PROPERTY_MORE: STEP_PROPERTY_CONFIRM,
        STEP_DEBTS: STEP_DEBTS_CONFIRM,
        STEP_DEBTS_CONFIRM: STEP_DEBTS_CONFIRM,
        STEP_DEBTS_MORE: STEP_DEBTS_CONFIRM,
        STEP_PLANS_COLLECT: STEP_PLANS_CONFIRM,
        STEP_PLANS_CONFIRM: STEP_PLANS_CONFIRM,
        STEP_BUDGETS_COLLECT: STEP_BUDGETS_CONFIRM,
        STEP_BUDGETS_CONFIRM: STEP_BUDGETS_CONFIRM,
        STEP_BUDGETS_AMOUNT: STEP_BUDGETS_CONFIRM,
        STEP_HISTORY_UPLOAD: STEP_HISTORY_CONFIRM,
        STEP_HISTORY_CONFIRM: STEP_HISTORY_CONFIRM,
    }.get(step, step)


def _collect_step(step: str) -> str:
    return {
        STEP_ACCOUNTS_CONFIRM: STEP_ACCOUNTS,
        STEP_INVESTMENTS_CONFIRM: STEP_INVESTMENTS,
        STEP_PROPERTY_CONFIRM: STEP_PROPERTY,
        STEP_DEBTS_CONFIRM: STEP_DEBTS,
        STEP_PLANS_CONFIRM: STEP_PLANS_COLLECT,
        STEP_BUDGETS_CONFIRM: STEP_BUDGETS_COLLECT,
        STEP_HISTORY_CONFIRM: STEP_HISTORY_UPLOAD,
        STEP_BUDGETS_AMOUNT: STEP_BUDGETS_COLLECT,
    }.get(step, step)


def _expected_marker(turn: OnboardingTurn, assistant_text: str) -> str:
    step = turn.step
    intent = turn.intent
    asked_confirm = "верно?" in _norm(assistant_text) or "записать" in _norm(assistant_text)

    if intent == "kickoff":
        return "none"
    if intent == "fix":
        return "none"
    if intent == "unclear":
        return "none"
    if step == STEP_BASE_CURRENCY and intent == "base_currency":
        return "accounts"

    if step in {
        STEP_ACCOUNTS,
        STEP_ACCOUNTS_CONFIRM,
        STEP_ACCOUNTS_MORE,
        STEP_INVESTMENTS,
        STEP_INVESTMENTS_CONFIRM,
        STEP_INVESTMENTS_MORE,
        STEP_PROPERTY,
        STEP_PROPERTY_CONFIRM,
        STEP_PROPERTY_MORE,
        STEP_DEBTS,
        STEP_DEBTS_CONFIRM,
        STEP_DEBTS_MORE,
        STEP_PLANS_COLLECT,
        STEP_PLANS_CONFIRM,
        STEP_BUDGETS_COLLECT,
        STEP_BUDGETS_CONFIRM,
        STEP_BUDGETS_AMOUNT,
    } and intent in {"provide", "files"}:
        return "confirm" if asked_confirm else "none"

    if step == STEP_ACCOUNTS_CONFIRM and intent == "confirm":
        return "actualization_freq"
    if step == STEP_ACCOUNTS_FREQ and intent.startswith("freq_"):
        return "more_accounts"
    if step == STEP_ACCOUNTS_MORE and intent == "more":
        return "none"
    if step == STEP_ACCOUNTS_MORE and intent == "next":
        return "investments"
    if step == STEP_INVESTMENTS and intent == "skip":
        return "property"
    if step == STEP_INVESTMENTS_CONFIRM and intent == "confirm":
        return "actualization_freq"
    if step == STEP_INVESTMENTS_FREQ and intent.startswith("freq_"):
        return "more_investments"
    if step == STEP_INVESTMENTS_MORE and intent == "more":
        return "none"
    if step == STEP_INVESTMENTS_MORE and intent == "next":
        return "property"
    if step == STEP_PROPERTY and intent == "skip":
        return "debts"
    if step == STEP_PROPERTY_CONFIRM and intent == "confirm":
        return "actualization_freq"
    if step == STEP_PROPERTY_FREQ and intent.startswith("freq_"):
        return "more_property"
    if step == STEP_PROPERTY_MORE and intent == "more":
        return "none"
    if step == STEP_PROPERTY_MORE and intent == "next":
        return "debts"
    if step == STEP_DEBTS and intent == "skip":
        return "history"
    if step == STEP_DEBTS_CONFIRM and intent == "confirm":
        return "actualization_freq"
    if step == STEP_DEBTS_FREQ and intent.startswith("freq_"):
        return "more_debts"
    if step == STEP_DEBTS_MORE and intent == "more":
        return "none"
    if step == STEP_DEBTS_MORE and intent == "next":
        return "history"
    if step == STEP_HISTORY and intent == "yes":
        return "none"
    if step == STEP_HISTORY_BANK and intent in {"provide", "files"}:
        return "history_source"
    if step == STEP_HISTORY and intent == "skip":
        return "plans"
    if step == STEP_HISTORY_PERIOD and intent.startswith("period"):
        return "none"
    if step in {
        STEP_HISTORY_UPLOAD,
        STEP_HISTORY_PERIOD,
        STEP_HISTORY,
        STEP_HISTORY_BANK,
        STEP_HISTORY_SOURCE,
    } and intent == "files":
        return "history_save"
    if step == STEP_HISTORY_CONFIRM and intent == "confirm":
        return "plans"
    if step == STEP_HISTORY_CONFIRM and intent == "fix":
        return "none"
    if step == STEP_PLANS and intent == "yes":
        return "plans_term"
    if step == STEP_PLANS_TERM and (
        intent.startswith("term") or intent in {"provide", "files"}
    ):
        return "none"
    if step == STEP_PLANS and intent == "skip":
        return "budgets"
    if step == STEP_PLANS_CONFIRM and intent == "confirm":
        return "reminders"
    if step == STEP_REMINDERS and intent in {"yes", "skip"}:
        return "budgets"
    if step == STEP_BUDGETS and intent == "yes":
        return "budget_start"
    if step == STEP_BUDGETS and intent == "skip":
        return "catalogs"
    if step == STEP_BUDGETS_START and intent.startswith("budget_"):
        return "none"
    if step == STEP_BUDGETS_CONFIRM and intent == "confirm":
        return "catalogs"
    if step == STEP_BUDGETS_AMOUNT and intent == "confirm":
        return "catalogs"
    if step == STEP_CATALOGS and intent == "skip":
        return "done"
    if step == STEP_CATALOGS and intent in {"yes", "more", "provide"}:
        return "none"
    if step == STEP_CATALOGS_ADD and intent == "skip":
        return "done"
    return "none"


def _chips_and_step(
    turn: OnboardingTurn,
    assistant_text: str,
    marker: str | None,
    amount: int | None,
) -> tuple[list[str], str]:
    asked_confirm = "верно?" in _norm(assistant_text) or "записать" in _norm(assistant_text)
    chosen = marker or _expected_marker(turn, assistant_text)
    forced = {
        (STEP_ACCOUNTS_CONFIRM, "confirm"): "actualization_freq",
        (STEP_ACCOUNTS_MORE, "next"): "investments",
        (STEP_INVESTMENTS, "skip"): "property",
        (STEP_INVESTMENTS_CONFIRM, "confirm"): "actualization_freq",
        (STEP_INVESTMENTS_MORE, "more"): "none",
        (STEP_INVESTMENTS_MORE, "next"): "property",
        (STEP_PROPERTY_CONFIRM, "confirm"): "actualization_freq",
        (STEP_DEBTS_CONFIRM, "confirm"): "actualization_freq",
    }.get((turn.step, turn.intent))
    if forced:
        chosen = forced
    if (
        turn.step in {STEP_INVESTMENTS, STEP_INVESTMENTS_MORE, STEP_INVESTMENTS_CONFIRM}
        and turn.intent in {"provide", "files"}
        and asked_confirm
    ):
        chosen = "confirm"
    norm = _norm(assistant_text)
    if (
        chosen in {None, "none"}
        and turn.step in {STEP_ACCOUNTS, STEP_ACCOUNTS_CONFIRM, STEP_ACCOUNTS_MORE}
        and not asked_confirm
        and ("есть еще" in norm or "есть ли еще" in norm)
    ):
        chosen = "more_accounts"
    if (
        chosen in {None, "none"}
        and turn.step in {STEP_INVESTMENTS, STEP_INVESTMENTS_CONFIRM, STEP_INVESTMENTS_MORE}
        and not asked_confirm
        and ("есть еще" in norm or "есть ли еще" in norm)
    ):
        chosen = "more_investments"
    if chosen == "budget_amount" and not amount:
        chosen = "none"

    if turn.intent == "fix" and chosen == "none":
        return [], _collect_step(turn.step)

    chips = _chips_for(chosen, amount)
    mapped = _step_for_marker(chosen)
    if chosen == "actualization_freq":
        freq_step = {
            STEP_ACCOUNTS_CONFIRM: STEP_ACCOUNTS_FREQ,
            STEP_INVESTMENTS_CONFIRM: STEP_INVESTMENTS_FREQ,
            STEP_PROPERTY_CONFIRM: STEP_PROPERTY_FREQ,
            STEP_DEBTS_CONFIRM: STEP_DEBTS_FREQ,
        }.get(turn.step, turn.step)
        return chips, freq_step
    if chosen == "confirm":
        return chips, _confirm_step(turn.step)
    if chosen == "history_save":
        return chips, STEP_HISTORY_CONFIRM
    if chosen == "none":
        if turn.intent == "kickoff":
            return [], STEP_ACCOUNTS
        if turn.step == STEP_HISTORY_PERIOD and turn.intent.startswith("period"):
            return [], STEP_HISTORY_UPLOAD
        if turn.step == STEP_HISTORY and turn.intent == "yes":
            return [], STEP_HISTORY_BANK
        if turn.step == STEP_HISTORY_SOURCE and turn.intent in {"help", "statement", "screens", "provide"}:
            return [], STEP_HISTORY_UPLOAD
        if turn.step in {
            STEP_ACCOUNTS_MORE,
            STEP_INVESTMENTS_MORE,
            STEP_PROPERTY_MORE,
            STEP_DEBTS_MORE,
        } and turn.intent == "more":
            return [], {
                STEP_ACCOUNTS_MORE: STEP_ACCOUNTS,
                STEP_INVESTMENTS_MORE: STEP_INVESTMENTS,
                STEP_PROPERTY_MORE: STEP_PROPERTY,
                STEP_DEBTS_MORE: STEP_DEBTS,
            }[turn.step]
        if turn.step == STEP_PLANS_TERM and (
            turn.intent.startswith("term") or turn.intent in {"provide", "files"}
        ):
            return [], STEP_PLANS_COLLECT
        if turn.step == STEP_BUDGETS_START and turn.intent.startswith("budget_"):
            return [], STEP_BUDGETS_COLLECT
        if turn.step == STEP_CATALOGS and turn.intent in {"yes", "more", "provide"}:
            return [], STEP_CATALOGS_ADD
        if turn.intent == "fix":
            return [], _collect_step(turn.step)
        return [], turn.step if turn.intent in {"unclear", "fix"} else _collect_step(turn.step)
    if mapped:
        return chips, mapped
    return chips, turn.step


def _prompt(
    step: str,
    intent: str,
    user_text: str,
    *,
    has_attachments: bool,
) -> str:
    task = _task(step, intent, has_attachments=has_attachments)
    return (
        "Сейчас идёт первый чат после онбординга. Веди пользователя по мастеру, коротко, "
        "как в мессенджере. Не выдумывай суммы. Создавай счета, инвестиции, имущество, долги, операции, "
        "планы и бюджеты только после явного подтверждения пользователя. "
        "После подтверждения списка счетов, инвестиций, имущества или долгов "
        "одним вопросом уточни частоту актуализации: раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
        "Пока частота не названа, эти записи не создавай и не подставляй частоту сам. "
        "В одном сообщении только один вопрос. "
        "Первым шагом выбора валюты (base_currency) нельзя создавать счета; просто примени валюту через set_base_currency. "
        "Пока шаг accounts, accounts_confirm или accounts_more, спрашивай только про карты, наличные и текущие счета. "
        "Вклады, накопительные счета, брокерские счета, акции и облигации на этих шагах не спрашивай и не создавай. "
        "Если на этом ходе видны банковские карты и про привязку ещё не спрашивал, "
        "коротко скажи, что к одному банковскому счёту можно привязать несколько карт, "
        "и одним вопросом спроси, нужно ли привязать эти карты к счёту. "
        "Пока не спрашивай, верно ли, и ничего не создавай. Метка [[chips:card_link]]. "
        "Дебетовую карту привязывай через card_account_id только после ответа пользователя. "
        "Кредитную карту к счёту не привязывай. "
        "Бюджет создавай только через create_goal, не через план. "
        "Контекст только этого пользователя и только сообщения этого диалога. "
        "Скриншот переписки не продолжай как прошлый разговор и не бери из него "
        "счета, операции, откаты и даты. "
        "Не пиши пользователю слова chips, marker, шаг мастера и служебные метки. "
        "В самом конце ответа, отдельной последней строкой, поставь ровно одну метку из списка: "
        "[[chips:none]] [[chips:accounts]] [[chips:confirm]] [[chips:more_accounts]] "
        "[[chips:investments]] [[chips:more_investments]] [[chips:property]] "
        "[[chips:more_property]] [[chips:debts]] [[chips:more_debts]] [[chips:history]] "
        "[[chips:history_source]] [[chips:history_save]] [[chips:plans]] [[chips:plans_term]] "
        "[[chips:reminders]] [[chips:budgets]] [[chips:budget_start]] "
        "[[chips:budget_amount:ЧИСЛО]] [[chips:catalogs]] [[chips:card_link]] "
        "[[chips:actualization_freq]] [[chips:done]]. "
        "Метку пользователь не увидит: интерфейс сам покажет плашки. "
        "Не перечисляй плашки списком в тексте, если метка уже закрывает вопрос. "
        "Суммы в ответе пиши в базовой валюте пользователя (после шага base_currency она выбрана; до выбора осторожно уточни валюту).\n\n"
        f"Текущий шаг: {step}. Намерение пользователя: {intent}. "
        f"Вложения: {'да' if has_attachments else 'нет'}.\n"
        f"Задача этого хода: {task}\n"
        f"Сообщение пользователя: {user_text.strip() or '(файл без текста)'}"
    )


def _task(step: str, intent: str, *, has_attachments: bool) -> str:
    if step == STEP_BASE_CURRENCY and intent == "base_currency":
        code = extract_base_currency_code(user_text) or ""
        return (
            f"Пользователь выбрал базовую валюту {code}. "
            f"Вызови set_base_currency с currency_code={code}, если это ещё не сделано. "
            "Коротко подтверди выбор и одним вопросом попроси счета: карты, наличные, текущие счета. "
            "Можно одним сообщением или скрином. Ничего не создавай. Метка [[chips:accounts]]."
        )
    if step == STEP_BASE_CURRENCY:
        return (
            "Одним вопросом уточни базовую валюту: предложи RUB, USD, EUR, CNY или другой трёхбуквенный код. "
            "Пока ничего не меняй и не создавай. Метка [[chips:none]]."
        )
    if intent == "kickoff":
        return (
            "Поздоровайся и первым вопросом спроси, какую валюту сделать базовой: "
            "RUB, USD, EUR, CNY или другой код. Пока ничего не создавай. Метка [[chips:none]]."
        )
    if intent == "fix":
        return (
            "Пользователь хочет поправить список. Спроси, что изменить. Ничего не сохраняй. "
            "Метка [[chips:none]]."
        )
    if step == STEP_ACCOUNTS and intent in {"provide", "files"}:
        return (
            "Разбери карты, наличные и текущие счета. Вклады, накопительные и брокерские счета сюда не включай. "
            "Если видны карты и про привязку ещё не спрашивал, "
            "скажи, что к одному счёту можно привязать несколько карт, и спроси, нужно ли привязать. "
            "Метка [[chips:card_link]]. Если привязку уже обсудили, покажи таблицу Счёт | Сумма и итог "
            "и спроси, верно ли. Пока не создавай счета. Метка [[chips:confirm]]."
        )
    if step == STEP_ACCOUNTS_CONFIRM and intent == "confirm":
        return (
            "Список подтверждён. Пока ничего не создавай. "
            "Одним вопросом спроси частоту актуализации этих счетов: раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Метка [[chips:actualization_freq]]."
        )
    if step == STEP_ACCOUNTS_FREQ and intent.startswith("freq_"):
        freq = {
            "freq_daily": "DAILY",
            "freq_weekly": "WEEKLY",
            "freq_monthly": "MONTHLY",
            "freq_semiannual": "SEMIANNUAL",
            "freq_yearly": "YEARLY",
            "freq_never": "NEVER",
        }[intent]
        return (
            "Создай подтверждённые счета через create_item с остатком на сегодня. "
            f"Для каждого укажи actualization_frequency={freq}. "
            "type_code только из справочника: bank_card, bank_account, cash. "
            "Вклады, накопительные счета и брокерские на этом шаге не создавай: про них будет отдельный вопрос. "
            "Если пользователь просил привязать карты, сначала создай банковский счёт, затем карты "
            "с card_account_id этого счёта. Несколько карт могут быть на одном счёте. "
            "Карта и счёт должны быть одного банка и одной валюты. Кредитную карту не привязывай. "
            "create_item сам сохранит контрольную точку остатка. Скажи пользователю, что контрольные точки записаны. "
            "Затем одним вопросом спроси, есть ли ещё карты, наличные или текущие счета. "
            "Не спрашивай про вклады, накопительные и брокерские счета. Метка [[chips:more_accounts]]."
        )
    if step == STEP_ACCOUNTS_FREQ:
        return (
            "Повтори вопрос: какая частота актуализации этих счетов, раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Пока ничего не создавай. Метка [[chips:actualization_freq]]."
        )
    if step == STEP_ACCOUNTS_MORE and intent == "more":
        return (
            "Попроси добавить ещё карты, наличные или текущие счета: названия и остатки или скрин. "
            "Про вклады и инвестиции пока не спрашивай. Метка [[chips:none]]."
        )
    if step == STEP_ACCOUNTS_MORE and intent == "next":
        return (
            "Счета закончены. Пользователь нажал «Дальше» по счетам: это ещё не ответ про инвестиции. "
            "Не пиши, что инвестиций нет, и не переходи к имуществу. "
            "Одним вопросом спроси, есть ли инвестиции: "
            "акции, облигации, вклады, накопительные счета, брокерский счёт. "
            "Можно назвать суммы или прислать скрин. Метка [[chips:investments]]."
        )
    if step == STEP_ACCOUNTS_MORE and intent in {"provide", "files"}:
        return (
            "Пользователь прислал ещё счета. Если видны новые карты и про их привязку ещё не спрашивал, "
            "скажи, что к одному счёту можно привязать несколько карт, и спроси, нужно ли привязать. "
            "Метка [[chips:card_link]]. Иначе покажи обновлённый список и спроси подтверждение. "
            "Метка [[chips:confirm]]."
        )
    if step == STEP_ACCOUNTS_CONFIRM and intent == "provide":
        return (
            "Пользователь прислал правки. Покажи обновлённый список и снова спроси подтверждение. "
            "Метка [[chips:confirm]]."
        )
    if step == STEP_INVESTMENTS and intent in {"provide", "files"}:
        return (
            "Разбери инвестиции: акции, облигации, вклады, накопительные счета, брокерский счёт. "
            "Покажи список и спроси, верно ли. Пока не создавай и не спрашивай, есть ли ещё. "
            "Метка [[chips:confirm]]."
        )
    if step == STEP_INVESTMENTS and intent == "skip":
        return "Инвестиций нет. Спроси про имущество. Метка [[chips:property]]."
    if step == STEP_INVESTMENTS_CONFIRM and intent == "confirm":
        return (
            "Список подтверждён. Пока ничего не создавай. "
            "Одним вопросом спроси частоту актуализации этих инвестиций: раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Метка [[chips:actualization_freq]]."
        )
    if step == STEP_INVESTMENTS_FREQ and intent.startswith("freq_"):
        freq = {
            "freq_daily": "DAILY",
            "freq_weekly": "WEEKLY",
            "freq_monthly": "MONTHLY",
            "freq_semiannual": "SEMIANNUAL",
            "freq_yearly": "YEARLY",
            "freq_never": "NEVER",
        }[intent]
        return (
            "Создай подтверждённые инвестиции через create_item. "
            f"Для каждой укажи actualization_frequency={freq}. "
            "Вклад - deposit, накопительный счёт - savings_account, брокерский счёт - brokerage. "
            "Укажи банк, если он назван, и остаток. "
            "Акции, облигации и фонды создавай как securities, bonds, etf, bpif или pif только если известны тикер и количество: "
            "нужны instrument_id и position_lots. Если названа только общая стоимость без тикера, запиши её на brokerage с этим остатком. "
            "Криптовалюту создавай как crypto только если известны монета и количество. "
            "create_item сам сохранит контрольную точку, где это остаток. "
            "Затем одним вопросом спроси, есть ли ещё инвестиции. Метка [[chips:more_investments]]."
        )
    if step == STEP_INVESTMENTS_FREQ:
        return (
            "Повтори вопрос: какая частота актуализации этих инвестиций, раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Пока ничего не создавай. Метка [[chips:actualization_freq]]."
        )
    if step == STEP_INVESTMENTS_CONFIRM and intent == "provide":
        return (
            "Пользователь прислал правки по инвестициям. Покажи обновлённый список и снова спроси подтверждение. "
            "Метка [[chips:confirm]]."
        )
    if step == STEP_INVESTMENTS_MORE and intent == "more":
        return "Попроси добавить ещё инвестиции: названия и суммы или скрин. Метка [[chips:none]]."
    if step == STEP_INVESTMENTS_MORE and intent == "next":
        return "Инвестиции закончены. Спроси про имущество. Метка [[chips:property]]."
    if step == STEP_INVESTMENTS_MORE and intent in {"provide", "files"}:
        return (
            "Пользователь прислал ещё инвестиции. Покажи список и спроси, верно ли. "
            "Пока не создавай и не спрашивай, есть ли ещё. Метка [[chips:confirm]]."
        )
    if step == STEP_PROPERTY and intent in {"provide", "files"}:
        return (
            "Разбери имущество. Если рыночной цены нет, сам найди аналоги через web_search "
            "и предложи быструю оценку. В этом сообщении только один вопрос: записать эту оценку? "
            "Пока не создавай. Метка [[chips:confirm]]."
        )
    if step == STEP_PROPERTY and intent == "skip":
        return "Имущества нет. Спроси про долги. Метка [[chips:debts]]."
    if step == STEP_PROPERTY_CONFIRM and intent == "confirm":
        return (
            "Список подтверждён. Пока ничего не создавай. "
            "Одним вопросом спроси частоту актуализации этого имущества: раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Метка [[chips:actualization_freq]]."
        )
    if step == STEP_PROPERTY_FREQ and intent.startswith("freq_"):
        freq = {
            "freq_daily": "DAILY",
            "freq_weekly": "WEEKLY",
            "freq_monthly": "MONTHLY",
            "freq_semiannual": "SEMIANNUAL",
            "freq_yearly": "YEARLY",
            "freq_never": "NEVER",
        }[intent]
        return (
            "Создай подтверждённое имущество. Для квартиры, машины и подобного укажи рыночную стоимость. "
            f"Для каждого укажи actualization_frequency={freq}. "
            "Затем спроси, есть ли ещё имущество. Метка [[chips:more_property]]."
        )
    if step == STEP_PROPERTY_FREQ:
        return (
            "Повтори вопрос: какая частота актуализации этого имущества, раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Пока ничего не создавай. Метка [[chips:actualization_freq]]."
        )
    if step == STEP_PROPERTY_MORE and intent == "more":
        return "Попроси добавить ещё имущество. Метка [[chips:none]]."
    if step == STEP_PROPERTY_MORE and intent == "next":
        return "Имущество закончено. Спроси про долги. Метка [[chips:debts]]."
    if step == STEP_PROPERTY_MORE and intent in {"provide", "files"}:
        return (
            "Пользователь прислал ещё имущество. Покажи список и спроси подтверждение. "
            "Метка [[chips:confirm]]."
        )
    if step == STEP_DEBTS and intent in {"provide", "files"}:
        return (
            "Разбери долги: остаток и платёж, если назван. Покажи список и спроси, верно ли. "
            "Пока не создавай. Метка [[chips:confirm]]."
        )
    if step == STEP_DEBTS and intent == "skip":
        return (
            "Долгов нет. Посчитай чистый капитал по уже созданным счетам, инвестициям и имуществу через get_items. "
            "Покажи таблицу и итог. "
            f"{LATER_ASSETS} "
            "Затем одним вопросом спроси, хочет ли пользователь загрузить историю платежей, "
            "чтобы сразу разобрать доходы и расходы. Метка [[chips:history]]."
        )
    if step == STEP_DEBTS_CONFIRM and intent == "confirm":
        return (
            "Список подтверждён. Пока ничего не создавай. "
            "Одним вопросом спроси частоту актуализации этих обязательств: раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Метка [[chips:actualization_freq]]."
        )
    if step == STEP_DEBTS_FREQ and intent.startswith("freq_"):
        freq = {
            "freq_daily": "DAILY",
            "freq_weekly": "WEEKLY",
            "freq_monthly": "MONTHLY",
            "freq_semiannual": "SEMIANNUAL",
            "freq_yearly": "YEARLY",
            "freq_never": "NEVER",
        }[intent]
        return (
            "Создай подтверждённые обязательства. Пока не строй график погашения и не создавай план. "
            f"Для каждого укажи actualization_frequency={freq}. "
            "Затем спроси, есть ли ещё долги. Метка [[chips:more_debts]]."
        )
    if step == STEP_DEBTS_FREQ:
        return (
            "Повтори вопрос: какая частота актуализации этих обязательств, раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. "
            "Пока ничего не создавай. Метка [[chips:actualization_freq]]."
        )
    if step == STEP_DEBTS_MORE and intent == "more":
        return "Попроси добавить ещё долги. Метка [[chips:none]]."
    if step == STEP_DEBTS_MORE and intent == "next":
        return (
            "Долги закончены. Посчитай чистый капитал через get_items. Покажи таблицу и итог. "
            f"{LATER_ASSETS} "
            "Затем одним вопросом спроси, хочет ли пользователь загрузить историю платежей. "
            "Метка [[chips:history]]."
        )
    if step == STEP_DEBTS_MORE and intent in {"provide", "files"}:
        return (
            "Пользователь прислал ещё долги. Покажи список и спроси подтверждение. "
            "Метка [[chips:confirm]]."
        )
    if step == STEP_HISTORY and intent == "yes":
        return "Спроси, из какого банка загрузить историю. Метка [[chips:none]]."
    if step == STEP_HISTORY_BANK and intent in {"provide", "files"}:
        return (
            "Банк назван. Предложи прислать выписку или скриншоты из банка. "
            "Скажи, что можешь подсказать, как скачать выписку именно в этом банке. "
            "Метка [[chips:history_source]]."
        )
    if step == STEP_HISTORY_SOURCE and intent == "help":
        return (
            "Подскажи, как скачать выписку в названном банке. Если нужны актуальные шаги, вызови web_search. "
            "Затем попроси прислать файл выписки или скриншоты. Метка [[chips:none]]."
        )
    if step == STEP_HISTORY_SOURCE and intent in {"statement", "screens", "provide"}:
        return (
            "Попроси прислать выписку файлом или скриншоты из банка. Метка [[chips:none]]."
        )
    if step == STEP_HISTORY and intent == "skip":
        return (
            "Историю пока не грузим. "
            f"{LATER_TRANSACTIONS} "
            "Затем одним вопросом спроси про регулярные платежи. Метка [[chips:plans]]."
        )
    if step == STEP_HISTORY_PERIOD and intent.startswith("period"):
        return (
            "Период выбран. Попроси выписку, PDF или скрины за этот период. "
            "Метка [[chips:none]]."
        )
    if step in {STEP_HISTORY_UPLOAD, STEP_HISTORY, STEP_HISTORY_PERIOD} and (
        intent == "files" or has_attachments
    ):
        return (
            "Разбери выписку. Если есть перевод на счёт, которого ещё нет, не спрашивай про запись. "
            "Одним вопросом предложи сначала завести этот счёт и прислать по нему операции. "
            "Метка [[chips:none]]. Если все счета уже есть, покажи число операций, доходы и расходы "
            "и одним вопросом спроси, записать ли операции. Пока не создавай их. Метка [[chips:history_save]]."
        )
    if step == STEP_HISTORY_CONFIRM and intent == "confirm":
        return (
            "Операции раньше текущей даты начала учёта записывай сразу: дата сдвинется сама. "
            "Не проси менять даты в карточках счетов и не создавай счета заново. "
            "Начальные остатки подбери так, чтобы после операций сегодняшние остатки не изменились. "
            "Если в выписке перевод на счёт, которого ещё нет, сначала одним вопросом предложи завести его. "
            "Иначе запиши операции через create_transactions и подтверди их. "
            "Суммы передавай целым числом в минорных единицах валюты счёта "
            "(2.12 USD = 212, 2 руб 12 коп = 212; не умножай на 100 дважды). "
            "По найденным остаткам создай контрольные точки на счетах и скажи об этом. "
            f"{LATER_TRANSACTIONS} "
            "Затем одним вопросом спроси про регулярные платежи. "
            "Метка [[chips:plans]]."
        )
    if step == STEP_HISTORY_CONFIRM and intent == "fix":
        return "Спроси, что поправить в списке операций. Метка [[chips:none]]."
    if step == STEP_PLANS and intent == "yes":
        return "Спроси, на какой срок планировать платежи. Метка [[chips:plans_term]]."
    if step == STEP_PLANS_TERM and (
        intent.startswith("term") or intent in {"provide", "files"}
    ):
        return (
            "Срок выбран. Попроси регулярные платежи и поступления. Для кредита или ипотеки "
            "не строй график только из остатка и ежемесячной суммы: там обычно есть проценты. "
            "Предложи прислать фото графика погашения или файл. Метка [[chips:none]]."
        )
    if step == STEP_PLANS and intent == "skip":
        return (
            "Регулярных планов пока нет. "
            f"{LATER_PLANS} "
            "Затем одним вопросом спроси, есть ли цели по бюджету доходов и расходов. "
            "Метка [[chips:budgets]]."
        )
    if step == STEP_PLANS_COLLECT and intent in {"provide", "files"}:
        return (
            "Собери планы из сообщения или из фото/файла графика. Не выдумывай проценты и не добивай "
            "график равными платежами, если графика нет. Покажи список и спроси, верно ли. "
            "Пока не создавай. Метка [[chips:confirm]]."
        )
    if step == STEP_PLANS_CONFIRM and intent == "confirm":
        return (
            "Создай подтверждённые планы. Затем спроси, напоминать ли о них заранее. "
            "Метка [[chips:reminders]]."
        )
    if step == STEP_REMINDERS and intent in {"yes", "skip"}:
        remind = "да" if intent == "yes" else "нет"
        return (
            f"Пользователь ответил про напоминания: {remind}. Если планы уже созданы и напоминания нужны, "
            "учти это в планах, если tools позволяют. "
            f"{LATER_PLANS} "
            "Затем одним вопросом спроси про цели бюджета. "
            "Метка [[chips:budgets]]."
        )
    if step == STEP_BUDGETS and intent == "yes":
        return "Спроси, с какого бюджета начать. Метка [[chips:budget_start]]."
    if step == STEP_BUDGETS and intent == "skip":
        return (
            "Бюджеты пока не ставим. "
            f"{LATER_BUDGETS} "
            "Скажи, что категории и контрагенты уже есть во встроенных справочниках, "
            "и одним вопросом спроси, добавить ли свои. Метка [[chips:catalogs]]."
        )
    if step == STEP_BUDGETS_START and intent.startswith("budget_"):
        return "Попроси сумму выбранного бюджета. Метка [[chips:none]]."
    if step == STEP_BUDGETS_COLLECT and intent == "provide":
        return (
            "Покажи предложенный бюджет и спроси подтверждение. Если опираешься на факт прошлого периода, "
            "можно предложить сумму и поставить метку [[chips:budget_amount:ЧИСЛО]] с суммой в рублях. "
            "Иначе метка [[chips:confirm]]. Пока не создавай бюджет."
        )
    if step in {STEP_BUDGETS_CONFIRM, STEP_BUDGETS_AMOUNT} and intent == "confirm":
        return (
            "Создай подтверждённый бюджет только через create_goal, не через план. "
            f"{LATER_BUDGETS} "
            "Затем скажи, что категории и контрагенты уже есть во встроенных справочниках, "
            "и одним вопросом спроси, добавить ли свои. Метка [[chips:catalogs]]."
        )
    if step == STEP_BUDGETS_AMOUNT and intent == "fix":
        return "Попроси другую сумму бюджета. Метка [[chips:none]]."
    if step == STEP_CATALOGS and intent == "skip":
        return (
            "Пользователь оставляет встроенные справочники. "
            f"Ответь только этим текстом: {FINISH_TEXT} Метка [[chips:done]]."
        )
    if step == STEP_CATALOGS and intent in {"yes", "more", "provide"}:
        return (
            "Пользователь хочет свои категории или контрагентов. "
            "Одним вопросом спроси, что добавить. Пока не создавай. Метка [[chips:none]]."
        )
    if step == STEP_CATALOGS_ADD and intent in {"provide", "files", "confirm"}:
        return (
            "Создай названные категории или контрагентов после подтверждения, если его ещё не было. "
            "Если подтверждения не было, покажи список и спроси, верно ли. Метка [[chips:confirm]]. "
            f"Если уже создал, ответь только этим текстом: {FINISH_TEXT} Метка [[chips:done]]."
        )
    if step == STEP_CATALOGS_ADD and intent == "skip":
        return f"Ответь только этим текстом: {FINISH_TEXT} Метка [[chips:done]]."
    if intent == "unclear":
        return "Уточни один недостающий момент по текущему шагу. Метка [[chips:none]]."
    return (
        "Продолжи текущий шаг мастера по смыслу сообщения. Если нужен закрытый ответ, "
        "поставь подходящую метку. Иначе [[chips:none]]."
    )
