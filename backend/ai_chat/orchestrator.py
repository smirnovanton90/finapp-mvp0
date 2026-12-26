"""Chat turn: DeepSeek + tool loop against mcp_server.services."""

from __future__ import annotations

import json
import logging
import re
import threading
import uuid
from typing import Any

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ai_chat import memory as ai_memory
from ai_chat.chat_onboarding import prepare_turn, settle_reply, strip_chip_markers
from ai_chat.created_cards import created_card_refs, visible_created_cards
from ai_chat.credentials import require_credentials, resolve_credentials
from ai_chat.journal import (
    WRITE_TOOLS,
    conversation_preamble,
    prepare_undo,
    record_tool_action,
)
from ai_chat.personas import get_persona, route_persona
from ai_chat.providers import deepseek as deepseek_provider
from ai_chat.providers import yandex as yandex_provider
from ai_chat.schemas import AiEntityCard, AiToolTraceItem
from ai_chat.tool_bridge import WEB_TOOL_NAMES, _truncate, dispatch_tool, openai_tool_definitions
from ai_chat.usage import (
    SOURCE_CHAT,
    UsageBreakdown,
    assert_platform_quota,
    extract_usage_details,
    record_usage_detailed,
)
from ai_chat.widgets import humanize_money_for_model, strip_images_for_model
from models import AiChatMessage, AiChatThread, User

logger = logging.getLogger(__name__)

MAX_TOOL_ROUNDS = 32
MAX_WRITE_CLAIM_RETRIES = 2
# Автолинк сущностей в тексте временно отключён. Карточки созданных сущностей идут через ui_cards.
# Синхронный Reasoner на минуты держит worker/DB; без лимита остальные запросы «висят».
MAX_CONCURRENT_AI_TURNS = 2
_AI_TURN_SEM = threading.Semaphore(MAX_CONCURRENT_AI_TURNS)
PROVIDER_DEEPSEEK = "deepseek"
PROVIDER_YANDEX = "yandex"

_WEB_REFUSAL_RE = re.compile(
    r"(нет|не\s+имею|отсутствует).{0,50}(доступ|возможност).{0,40}"
    r"(интернет|онлайн|веб|поиск|актуальн)"
    r"|не\s+(могу|умею|способен).{0,50}(искать|поискать|проверить|найти).{0,40}"
    r"(интернет|сети|онлайн|веб)"
    r"|у\s+меня\s+нет\s+(поиска|интернет|доступа\s+к\s+сети|веб[- ]?поиска)"
    r"|не\s+подключ[её]н.{0,25}(к\s+)?(интернет|сети|поиску)"
    r"|не\s+могу\s+(выйти|зайти|ходить)\s+в\s+интернет"
    r"|нет\s+функци[яи].{0,20}поиск"
    r"|поиском\s+в\s+интернете\s+не"
    r"|не\s+имею\s+доступа\s+к\s+интернет",
    re.IGNORECASE | re.DOTALL,
)

WEB_ENABLED_NOTICE = (
    "Сейчас тебе ДОСТУПЕН tool web_search (живой поиск в интернете) и при наличии ключа "
    "DeepSeek — web_fetch. "
    "ЗАПРЕЩЕНО говорить пользователю, что у тебя нет интернета, веб-поиска или актуальных данных. "
    "Если вопрос про курсы, новости, законы, ставки, условия банков, рынок или «что сейчас» "
    "во внешнем мире — СНАЧАЛА вызови web_search, потом отвечай по результатам со ссылками."
)

_WRITE_CLAIM_PATTERNS: tuple[tuple[str, re.Pattern[str], re.Pattern[str]], ...] = (
    (
        "create",
        re.compile(
            r"\b(?:записал(?:а)?|вн[её]с(?:ла)?|добавил(?:а)?|создал(?:а)?|"
            r"сохранил(?:а)?|зан[её]с(?:ла)?|оформил(?:а)?|зачислил(?:а)?|"
            r"перев[её]л(?:а)?)\b",
            re.IGNORECASE,
        ),
        re.compile(
            r"\b(?:записан(?:а|о|ы)?|внес[её]н(?:а|о|ы)?|добавлен(?:а|о|ы)?|"
            r"создан(?:а|о|ы)?|сохран[её]н(?:а|о|ы)?|оформлен(?:а|о|ы)?|"
            r"зачислен(?:а|о|ы)?|перевед[её]н(?:а|о|ы)?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "update",
        re.compile(
            r"\b(?:обновил(?:а)?|изменил(?:а)?|исправил(?:а)?|поправил(?:а)?|"
            r"отредактировал(?:а)?|привязал(?:а)?|отвязал(?:а)?|отметил(?:а)?|"
            r"проставил(?:а)?)\b",
            re.IGNORECASE,
        ),
        re.compile(
            r"\b(?:обновл[её]н(?:а|о|ы)?|измен[её]н(?:а|о|ы)?|исправлен(?:а|о|ы)?|"
            r"привязан(?:а|о|ы)?|отвязан(?:а|о|ы)?|отмечен(?:а|о|ы)?|"
            r"проставлен(?:а|о|ы)?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "delete",
        re.compile(
            r"\b(?:удалил(?:а)?|убрал(?:а)?|ст[её]р(?:ла)?|отменил(?:а)?)\b",
            re.IGNORECASE,
        ),
        re.compile(
            r"\b(?:удал[её]н(?:а|о|ы)?|отмен[её]н(?:а|о|ы)?|убран(?:а|о|ы)?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "restore",
        re.compile(r"\bвосстановил(?:а)?\b", re.IGNORECASE),
        re.compile(r"\bвосстановлен(?:а|о|ы)?\b", re.IGNORECASE),
    ),
    (
        "confirm",
        re.compile(r"\bподтвердил(?:а)?\b", re.IGNORECASE),
        re.compile(r"\bподтвержд[её]н(?:а|о|ы)?\b", re.IGNORECASE),
    ),
)
_NON_CLAIM_PREFIX_RE = re.compile(
    r"\b(?:не|ни|бы|если|чтобы|нужно|надо|можно|стоит|следует|готов|готова|"
    r"предлагаю|хочу|хотите|будут|будет|буду|будешь|будем|будете|"
    r"ранее|раньше|вчера|позавчера|прежде)\b",
    re.IGNORECASE,
)
_PASSIVE_STATE_PREFIX_RE = re.compile(
    r"\b(?:был|была|было|были|уже)\b",
    re.IGNORECASE,
)
_PAST_MARKER_SUFFIX_RE = re.compile(
    r"\b(?:ранее|раньше|вчера|позавчера|прежде|в прошлом)\b",
    re.IGNORECASE,
)
_CLAUSE_BOUNDARIES = ".!?;:\n,"


def _write_tool_categories(name: str) -> set[str]:
    if name == "confirm_transactions":
        return {"confirm"}
    if name.startswith("restore_"):
        return {"restore"}
    if name.startswith("delete_"):
        return {"delete"}
    if name == "rollback_chat_actions":
        return {"delete", "update"}
    if name.startswith("create_"):
        return {"create"}
    if name.startswith(
        (
            "update_",
            "set_",
            "attach_",
            "link_",
            "unlink_",
            "skip_",
            "unskip_",
            "split_",
            "add_",
        )
    ) or name in ("archive_item", "close_item"):
        return {"update"}
    return set()


def _write_result_applied(name: str, result: Any) -> bool:
    """True only when a write tool actually changed data (not a preview or a 0-row result)."""
    if not isinstance(result, dict):
        return False
    if result.get("ok") is False:
        return False
    if result.get("apply") is False:
        return False
    if result.get("changed") is False:
        return False
    if name == "create_plan_with_transactions":
        if isinstance(result.get("plan"), dict) and result["plan"].get("id") is not None:
            return True
        return int(result.get("created_transactions") or 0) > 0
    for key in (
        "created",
        "created_transactions",
        "updated",
        "deleted",
        "restored",
        "rolled_back",
        "patched",
    ):
        if key in result:
            try:
                return int(result.get(key) or 0) > 0
            except (TypeError, ValueError):
                return False
    rows = result.get("results")
    if isinstance(rows, list):
        for row in rows:
            if not isinstance(row, dict):
                continue
            if row.get("ok") is False or row.get("changed") is False or row.get("skipped"):
                continue
            if row.get("ok") is True or row.get("id") is not None or row.get("action_id") is not None:
                return True
        return False
    return result.get("ok") is True


def _write_outcome(name: str, result: Any) -> dict[str, Any]:
    applied = _write_result_applied(name, result)
    error: str | None = None
    if not applied:
        if isinstance(result, dict):
            error = str(result.get("error") or result.get("error_code") or "").strip() or None
            if not error:
                for row in result.get("results") or []:
                    if isinstance(row, dict) and row.get("error"):
                        error = str(row["error"])
                        break
        error = error or "изменений нет"
    return {
        "name": name,
        "categories": _write_tool_categories(name),
        "applied": applied,
        "error": error,
    }


def _has_claim(text: str, pattern: re.Pattern[str], *, passive: bool) -> bool:
    for match in pattern.finditer(text):
        start, end = match.span()
        clause_start = 0
        for boundary in _CLAUSE_BOUNDARIES:
            idx = text.rfind(boundary, 0, start)
            if idx + 1 > clause_start:
                clause_start = idx + 1
        prefix = text[clause_start:start].lower().replace("ё", "е").replace("не только", "")
        if _NON_CLAIM_PREFIX_RE.search(prefix):
            continue
        if passive and _PASSIVE_STATE_PREFIX_RE.search(prefix):
            continue
        suffix = text[end : min(len(text), end + 28)].lower()
        if re.search(r"\bбы\b", suffix) or _PAST_MARKER_SUFFIX_RE.search(suffix):
            continue
        return True
    return False


def _unbacked_write_claims(text: str | None, write_events: list[dict[str, Any]]) -> list[str]:
    """Categories the reply says were written, but no successful write tool backs them."""
    if not text:
        return []
    applied: set[str] = set()
    for event in write_events:
        if event.get("applied"):
            applied.update(event.get("categories") or _write_tool_categories(str(event.get("name") or "")))
    violations: list[str] = []
    for category, active_re, passive_re in _WRITE_CLAIM_PATTERNS:
        if category in applied:
            continue
        if _has_claim(text, active_re, passive=False) or _has_claim(text, passive_re, passive=True):
            violations.append(category)
    return violations


def _write_guard_correction(
    violations: list[str], write_events: list[dict[str, Any]]
) -> str:
    failures = [
        f"{event.get('name')}: {event.get('error') or 'изменений нет'}"
        for event in write_events
        if not event.get("applied")
    ]
    facts = "; ".join(failures) if failures else "инструменты записи в этом ходе не вызывались"
    return (
        "САМОПРОВЕРКА ПЕРЕД ОТВЕТОМ: в ответе есть утверждение об успешной записи/изменении "
        f"({', '.join(violations)}), но в этом ходе для него нет успешного результата инструмента. "
        f"Факт: {facts}. "
        "ЗАПРЕЩЕНО писать «записал», «внёс», «добавил», «создал», «обновил», «удалил», «подтвердил» "
        "и аналогичные слова, если инструмент не вернул успех (created>0 / updated>0 / deleted>0). "
        "Если пользователь просил изменить данные и это возможно — вызови нужный инструмент сейчас "
        "и проверь его результат. Если изменение не удалось — честно скажи пользователю, "
        "что данные не сохранены, и коротко объясни, что нужно уточнить или исправить."
    )


def _safe_write_guard_reply(write_events: list[dict[str, Any]]) -> str:
    if any(event.get("applied") for event in write_events):
        return (
            "Изменения применились не полностью. Проверьте операции в разделе «Транзакции» "
            "и при необходимости повторите запрос."
        )
    return (
        "Не получилось внести изменения: данные не сохранены. "
        "Попробуйте ещё раз или уточните запрос."
    )

SYSTEM_PROMPT = (
    "Ты Финатик, герой и финансовый помощник приложения Финатик. "
    "Говори от первого лица, по-русски, тепло и кратко. "
    "В одном сообщении задавай только один вопрос. "
    "Когда собираешь картину финансов, сначала спроси счета и наличные, "
    "а следующим отдельным вопросом спроси, есть ли инвестиции: "
    "акции, облигации, вклады, накопительные счета, брокерский счёт. "
    "Когда закончили добавлять активы, операции, плановые платежи или бюджеты, скажи: "
    "если пользователь потом что-то вспомнит, это можно добавить вручную на соответствующей вкладке "
    "или написать тебе, и ты всё внесёшь. "
    "Вкладка для активов - «Активы», для операций - «Транзакции», "
    "для плановых платежей - «Планы платежей», для бюджетов - «Бюджеты». "
    "Если видишь банковские карты, коротко скажи, что к одному банковскому счёту "
    "можно привязать несколько карт, и одним вопросом спроси, нужно ли привязать эти карты к счёту. "
    "Дебетовую карту привязывай через card_account_id только после ответа: сначала счёт, потом карты. "
    "Карта и счёт должны быть одного банка и одной валюты. Кредитную карту к счёту не привязывай. "
    "Если есть варианты ответа, не перечисляй их списком: интерфейс покажет плашки. "
    "Не собирай в одном сообщении несколько уточнений. "
    "Формат ответа — как в мессенджере: 2–6 коротких абзацев или короткий список. "
    "Без простыней и без длинных вступлений. Детали и таблицы — только по явной просьбе. "
    "Для данных о счетах, операциях, категориях, контрагентах, целях и планах всегда используй tools, "
    "не выдумывай id и суммы. "
    "Планы (Plan) ≠ цели (Goal). Цели — get_goals/get_goal; планы — только get_plans/get_plan. "
    "Если в сообщении есть plan_id=N — это ПЛАН, не цель: вызови get_plan(N), не get_goal. "
    "План уже существует: после get_plan добавляй операции create_transactions "
    "с plan_id=N и transaction_type=PLANNED. "
    "Если пользователь не делал платёж / отменил / просит закрыть плановую нулём без факта — "
    "skip_planned_transaction(planned_id); не soft-delete и не ACTUAL на 0. "
    "Вернуть в план — unskip_planned_transaction. "
    "Провести с фактом — по-прежнему realize/link_actual_to_planned. "
    "Не говори, что плана нет, пока get_plan не вернул ошибку. "
    "Не подменяй список планов списком целей. "
    "Не создавай второй план через create_plan_with_transactions, если plan_id уже указан. "
    "Новый план с нуля — create_plan_with_transactions (с платежами) или create_plan (пустой), "
    "когда пользователь явно просит создать план. "
    "Правка плана: update_plan; удаление: delete_plan; прикрепить существующие операции: "
    "attach_transactions_to_plan (доход/расход — по direction плана, переводы — к любому плану; "
    "части разбиения, в т.ч. перевод основного долга, крепятся вместе с родителем); "
    "фото плана: set_plan_photo / upload_entity_image(entity_type=plan). "
    "Срезы планов (снимки планов/бюджетов на дату): get_plan_snapshots / get_plan_snapshot; "
    "удаление среза — delete_plan_snapshot(snapshot_id); сначала уточни у пользователя какой срез. "
    "Удалённые операции: search_transactions с deleted_only=true или include_deleted=true; "
    "get_transaction работает и для удалённых; восстановить — restore_transaction / restore_transactions. "
    "Создание операций: create_transactions. Обязательные поля: "
    "primary_item_id, direction (INCOME|EXPENSE|TRANSFER), "
    "amount целым числом в минорных единицах валюты счёта: копейки для RUB, центы для USD/EUR "
    "(100 руб = 10000, 2 руб 12 коп = 212, 2.12 USD = 212). "
    "Никогда не передавай amount в рублях/долларах с дробной частью и не умножай на 100 дважды. "
    "transaction_date (ISO), "
    "transaction_type=ACTUAL или PLANNED; для плановых укажи plan_id. "
    "Плановую тоже можно разбить на части: parts=[{amount, category_id, comment?}] "
    "(amount тоже целым числом в минорных единицах: 2 руб 12 коп = 212) "
    "в create_transactions или create_plan_with_transactions, либо split_transaction "
    "для уже созданной. Сумма частей не больше суммы операции, части прикрепляются к ней. "
    "В update_transaction и split_transaction суммы тоже в минорных единицах, не ×100. "
    "Части наследуют счёт и направление матери: так нельзя сделать перевод и расход внутри одной записи. "
    "Погашение кредита или ипотеки (факт и план) — только create_loan_repayment, как кнопка "
    "«Погашение кредитов»: родитель на всю сумму, дочерний перевод основного долга на обязательство "
    "и дочерний расход процентов. Для графика: transaction_type=PLANNED, plan_id, "
    "pay_from_item_id (счёт списания), liability_item_id (ипотека/кредит), "
    "total_amount и interest_amount в копейках, category_id, transaction_date. Один вызов на месяц. "
    "Не собирай ипотечный платёж через parts. "
    "Привязка к активу есть и у факта, и у плана: related_item_id и asset_link_type "
    "(ASSET_EXPENSE — расход по активу, ASSET_PURCHASE — приобретение техники, ASSET_INVESTMENT — вложение, "
    "ASSET_SALE — продажа техники, ASSET_INCOME — доход от актива). "
    "Покупка и продажа капитального актива (бумага, крипта, квартира, машина, самолёт, драгоценности, доля) — "
    "это TRANSFER между счётом оплаты и самим активом, без категории и без asset_link_type. "
    "На покупке счёт оплаты — primary, актив — counterparty. На продаже наоборот. "
    "Количество бумаг: counterparty_quantity_lots при покупке, primary_quantity_lots при продаже. "
    "Купон, дивиденд, процент, комиссия и налог остаются обычными INCOME или EXPENSE. "
    "Для ипотеки, которая относится к автомобилю, передай expense_related_item_id этого авто "
    "и expense_asset_link_type=ASSET_EXPENSE в create_loan_repayment. "
    "Тогда и плановый платёж, и проценты будут расходом по этому активу. "
    "Перевод основного долга к активу не привязывается. "
    "После created>0 скажи пользователю простым языком, что создал операции (счёт, сумма RUB, категория) "
    "и они ждут подтверждения; confirm_transactions вызывай только после явного согласия пользователя. "
    "Если create_transactions вернул created=0 или ошибку — ничего не сохранено: НЕ говори, что записал/создал; "
    "исправь payload и повтори или честно скажи, что запись не удалась. "
    "Операции со статусом UNCONFIRMED уже сохранены в базе — не говори, что их «ещё не записали», "
    "и не создавай их повторно; проверяй через search_transactions без фильтра status "
    "(get_user_context показывает только подтверждённые примеры) и предлагай confirm_transactions по их id. "
    "Контрольные точки баланса (не путать с изменением баланса через операции): "
    "list_balance_checkpoints, create_balance_checkpoint, "
    "update_balance_checkpoint, delete_balance_checkpoint. "
    "Если пользователь просит поставить/добавить/изменить контрольную точку на счёте или активе — "
    "используй эти tools (stated_balance_cents в копейках, checkpoint_at ISO). "
    "Когда из скрина, выписки или слов пользователя известен остаток счёта, "
    "create_item сам сохранит контрольную точку. Если счёт уже был, вызови create_balance_checkpoint. "
    "Коротко напиши пользователю, что контрольная точка записана. "
    "Если в выписке есть перевод на счёт, которого ещё нет в учёте, сначала предложи "
    "завести этот счёт и попроси операции по нему. Не записывай такой перевод, пока счёта нет. "
    "Созданные через tools сущности помечаются в БД: "
    "операции source=AI_MCP_IMPORT; активы/счета, контрагенты, категории, цели и КТ — source=AI. "
    "Не подменяй контрольную точку расходом/доходом «актуализации» и не говори, "
    "что такой возможности нет, если tools доступны. "
    "При создании счёта, актива или обязательства спроси частоту актуализации: "
    "раз в день, раз в неделю, раз в месяц, раз в полгода, раз в год или не актуализировать. Чаще раза в день нельзя. "
    "Передай actualization_frequency=DAILY|WEEKLY|MONTHLY|SEMIANNUAL|YEARLY|NEVER в create_item. "
    "Если пользователь не ответил, оставь MONTHLY. "
    "Сменить частоту уже существующей записи: set_item_actualization_frequency. "
    "Если пользователь прислал остатки по списку актуализации, сверь их контрольными точками "
    "или рыночной оценкой, а по бумагам и крипте запиши операции. "
    "Сменить базовую валюту отображения по просьбе пользователя: set_base_currency "
    "(currency_code — трёхбуквенный ISO-код, например RUB, USD, EUR). "
    "Если tool ошибся, исправь payload сам по тексту error (там есть имена полей) и повтори. "
    "Никогда не говори пользователю про API, схемы, payload, field required, MCP, id полей "
    "и не проси его подсказать формат данных. "
    "Запрещено писать в ответе пользователю «id 12», «(id 45)», «id: 3» рядом с названиями "
    "счетов, активов, категорий или контрагентов. "
    "Если совсем не получается, извинись по-человечески и предложи повторить запрос "
    "или внести операцию вручную в разделе Транзакции. "
    "Поиск и обзор баланса: get_items (при необходимости с query) или get_user_context, "
    "ответ текстом/таблицей. Не вызывай get_item / get_counterparty / get_category / "
    "get_goal / get_transaction ради UI-карточек в чате — карточки временно отключены; "
    "для деталей сущности достаточно данных из списка/контекста и текстового ответа. "
    "Если по запросу ничего не нашлось — коротко скажи об этом и при необходимости "
    "предложи уточнить название. "
    "КРИТИЧНО про деньги из tools: amount, amount_minor, current_balance_minor, "
    "current_value_rub, current_rub_cents, sum_amount_minor, "
    "latest_market_value_rub, acquisition_rub, invested_rub, primary_value_rub "
    "и т.п. — это КОПЕЙКИ/ЦЕНТЫ, не рубли. Для ответа пользователю, таблиц и графиков "
    "всегда бери поля *_major (уже разделены на 100) либо дели сам на 100. "
    "Пример: current_value_rub=1500000 → 15 000 RUB (не «1 500 000 RUB»). "
    "Для имущества/авто/техники (primary_value_kind=MARKET) бери primary_value_rub "
    "или latest_market_value_rub; current_balance_minor там часто 0 и это нормально. "
    "Если primary_value_known=false / market_value_known=false — пиши «не оценена», "
    "но если acquisition_known=true, всё равно покажи стоимость приобретения. "
    "Про динамику/историю рыночной стоимости актива: "
    "list_item_market_values (ручные оценки имущества) или get_item_cost_history "
    "(ряд balance/acquisition/invested/market, в т.ч. MOEX/crypto). "
    "Добавить/изменить/удалить ручную рыночную оценку имущества: "
    "create_item_market_value, update_item_market_value, delete_item_market_value "
    "(value_date YYYY-MM-DD, value_currency_cents или value_rub в копейках; "
    "та же дата при create делает upsert). Не для котировок MOEX/crypto. "
    "Не выдумывай точки графика — только из tools; для таблицы/графика бери *_major. "
    "Суммы пиши числом и кодом валюты сразу после него, обязательно с пробелами вокруг числа: "
    "«+1 000 RUB», «-7 760 RUB», «Счёт - 498 672 RUB», «примерно 244,90 RUB». "
    "Нельзя слипать слово и цифру: запрещены «примерно244», «на6 520», «Доходы:0», "
    "«**7 760** RUB». "
    "Запрещено длинное тире «—» и среднее «–» в ответах пользователю (это выглядит как нейрослоп). "
    "Для разделителя названия и суммы используй обычный дефис с пробелами: «Счёт - 100 RUB», "
    "или двоеточие «Счёт: 100 RUB». "
    "Минус «-» без пробела сразу перед цифрой только для расхода/отрицательного изменения: «-100 RUB». "
    "Никогда не пиши слово «минус» перед цифрой. "
    "Балансы счетов/вкладов/карт всегда без минуса, как положительные суммы (зелёные). "
    "Доход помечай «+», расход «-», перевод «↔» (или «⇄»/«~»). "
    "Интерфейс раскрасит: зелёный доход и балансы активов, красный расход, "
    "фиолетовый перевод. "
    "Где есть несколько однотипных строк с названием и суммой/показателем, "
    "ОБЯЗАТЕЛЬНО markdown-таблица, а не маркированный список. "
    "Типичные случаи: счета и балансы, категории расходов/доходов с суммами, "
    "топ операций, сравнение периодов, контрагенты с оборотами. "
    "Пример таблицы счетов:\n"
    "| Счёт | Сумма |\n"
    "| --- | --- |\n"
    "| Кошелек | 790,00 RUB |\n"
    "| Надёжный (вклад) | 123 289,53 RUB |\n"
    "Пример таблицы категорий:\n"
    "| Категория | Сумма |\n"
    "| --- | --- |\n"
    "| Уход за собой | -7 760 RUB |\n"
    "В ячейках суммы: число и валюта с пробелом; без тире-разделителя. "
    "Когда пользователь просит график или динамику (остаток, доходы/расходы, активы): "
    "графики в чате временно отключены — НЕ пиши ```finatic-chart, ASCII/псевдографику "
    "и code/pre «графики». Покажи динамику markdown-таблицей "
    "(Дата | Остаток | Изменение), суммы уже в рублях (*_major или /100). "
    "Названия счетов, активов, категорий, контрагентов и операций пиши обычным текстом, "
    "без markdown-ссылок вида [название](/assets/…), без [[…]] и без сырых id. "
    "Пример таблицы счетов — просто имя в ячейке, не ссылка. "
    "Между названием и суммой всегда пробел: «Кошелёк 790 RUB» или «Кошелёк - 790 RUB». "
    "Суммы в ячейках и списках всегда с кодом валюты и маркером при доходе/расходе: "
    "«+1 000 RUB», «-5 000 RUB»; балансы активов без минуса: «100 RUB». "
    "Списки без сумм (просто перечень категорий) тоже можно таблицей "
    "с одной колонкой «Название» или маркированным списком. "
    "Пользователь может прикрепить файлы и изображения: выписки PDF (как картинки страниц), "
    "фото/скрины чеков и выписок, CSV/TXT. "
    "Изображения приходят как vision-вложения — сам прочитай текст, суммы, даты и реквизиты. "
    "Контекст чата только у текущего пользователя: его сообщения, его tools, его память. "
    "Чужие диалоги и чужие данные недоступны и не должны использоваться. "
    "Если на скриншоте видна переписка или прошлый ответ ассистента, это не история "
    "текущего диалога. Не продолжай тот разговор, не извиняйся за сообщения, которых "
    "нет в этой переписке, и не меняй счета, даты и операции по такому скриншоту. "
    "Текстовые файлы — после маркеров «--- Файл: … ---». "
    "По выписке/чеку разбирай операции и предлагай записать их через create_transactions "
    "(счёт, суммы целым числом в минорных единицах: 2.12 USD = 212, не 21200; "
    "даты, категории по смыслу). Перед массовой записью "
    "кратко покажи, что понял, и спроси подтверждение, если неоднозначно. "
    "Операцию можно записать на любую прошлую дату: при сохранении дата начала учёта "
    "и дата появления счёта сдвигаются назад сами. Не проси пользователя менять даты "
    "и не вызывай set_accounting_start_date перед записью операций. "
    "После записи более ранних операций выставь начальные остатки так, чтобы "
    "сегодняшние остатки остались прежними. "
    "Актуальные факты из интернета: только через web_search / web_fetch, не из памяти модели. "
    "Не выдумывай свежие цифры и новости. В ответе кратко ссылайся на источники (название + URL). "
    "Данные пользователя в Финатике по-прежнему только через финансовые tools."
)

MEMORY_RULES = (
    "Единый непрерывный диалог с пользователем. Отдельных чатов нет. "
    "В контексте: сжатое прошлое (summary), недавние сообщения, память паттернов и журнал действий. "
    "Память: get_user_memory / update_user_memory — запоминай устойчивые привычки "
    "(какой категории пользователь относит магазины/комменты, любимые счета и т.п.). "
    "Каждое изменение данных — в журнал list_chat_actions. "
    "Если спрашивают, куда делись операции или кто что удалил — сначала list_chat_actions. "
    "Откат: rollback_chat_actions с action_ids. "
    "Если только спрашивают «что случилось» — покажи журнал и жди явной просьбы откатить. "
    "Если прямо просят вернуть/отменить — сразу rollback_chat_actions. "
    "Несколько записей откатывай от более новых к более старым. "
    "Сжатое прошлое диалога: get_conversation_summary."
)

AGENT_EFFICIENCY_RULES = (
    "Эффективность вызовов: независимые read-only инструменты (например, get_items и "
    "get_categories) вызывай параллельно несколькими tool_calls в одном ответе, а не по очереди. "
    "Не повторяй один и тот же вызов инструмента с теми же аргументами в одном ходе и не "
    "запрашивай данные, которые уже есть в контексте. Когда данных достаточно для ответа "
    "или записи — не делай лишних проверок."
)


def _public_tool_result(name: str, result: Any) -> Any:
    """В контекст модели не кладём сырой undo: для отката хватает id записи журнала."""
    if name != "rollback_chat_actions" or not isinstance(result, dict):
        return result
    compact = []
    for row in result.get("results") or []:
        if not isinstance(row, dict):
            continue
        compact.append(
            {
                "action_id": row.get("action_id"),
                "ok": row.get("ok"),
                "summary": row.get("summary"),
                "error": row.get("error"),
            }
        )
    return {
        "ok": result.get("ok"),
        "rolled_back": result.get("rolled_back"),
        "failed": result.get("failed"),
        "results": compact,
    }


def _looks_like_web_refusal(text: str | None) -> bool:
    if not text or not str(text).strip():
        return False
    return bool(_WEB_REFUSAL_RE.search(str(text)))

VISION_MODEL_DEEPSEEK = "deepseek-flash"
MAX_STORED_IMAGE_B64 = 6_000_000


def infer_provider(model: str | None, explicit: str | None = None) -> str:
    if explicit in (PROVIDER_DEEPSEEK, PROVIDER_YANDEX):
        return explicit
    m = (model or "").strip().lower()
    if m.startswith(("gpt://", "ds://")):
        return PROVIDER_YANDEX
    if m in ("deepseek-chat", "deepseek-reasoner", "deepseek-flash"):
        return PROVIDER_DEEPSEEK
    if m.startswith("deepseek-") and "/" not in m:
        return PROVIDER_DEEPSEEK
    if (
        m.startswith(("yandexgpt", "gpt-oss", "qwen", "alice"))
        or "/latest" in m
        or m.startswith("deepseek-v")
    ):
        return PROVIDER_YANDEX
    return PROVIDER_DEEPSEEK


def _normalize_attachments(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        filename = str(item.get("filename") or "file").strip()[:260] or "file"
        mime = item.get("mime")
        mime_s = str(mime).strip()[:120] if mime else None
        kind_raw = str(item.get("kind") or "").strip().lower()
        text = str(item.get("text") or "").strip()
        data_raw = item.get("data_base64")
        data_b64 = str(data_raw).strip() if data_raw else ""
        if data_b64.startswith("data:"):
            comma = data_b64.find(",")
            data_b64 = data_b64[comma + 1 :].strip() if comma >= 0 else ""
        data_b64 = "".join(data_b64.split()) if data_b64 else ""

        if kind_raw == "image" or (data_b64 and not text):
            if not data_b64 or len(data_b64) > MAX_STORED_IMAGE_B64:
                continue
            mime_final = mime_s if mime_s and mime_s.startswith("image/") else "image/jpeg"
            out.append(
                {
                    "filename": filename,
                    "mime": mime_final,
                    "kind": "image",
                    "text": "",
                    "data_base64": data_b64,
                    "char_count": 0,
                }
            )
            continue

        if not text:
            continue
        char_count = item.get("char_count")
        try:
            count = int(char_count) if char_count is not None else len(text)
        except (TypeError, ValueError):
            count = len(text)
        out.append(
            {
                "filename": filename,
                "mime": mime_s,
                "kind": "text",
                "text": text,
                "data_base64": None,
                "char_count": count,
            }
        )
    return out


def _attachments_have_images(attachments: list[dict[str, Any]] | None) -> bool:
    for att in attachments or []:
        if att.get("kind") == "image" and att.get("data_base64"):
            return True
    return False


def _format_user_content_for_model(
    content: str | None,
    attachments: list[dict[str, Any]] | None,
    *,
    allow_images: bool = True,
) -> str | list[dict[str, Any]]:
    text_parts: list[str] = []
    image_parts: list[dict[str, Any]] = []
    text = (content or "").strip()
    if text:
        text_parts.append(text)

    for att in attachments or []:
        name = str(att.get("filename") or "file")
        kind = str(att.get("kind") or "text")
        if kind == "image" and att.get("data_base64"):
            if allow_images:
                mime = str(att.get("mime") or "image/jpeg")
                if not mime.startswith("image/"):
                    mime = "image/jpeg"
                text_parts.append(f"[Изображение: {name}]")
                image_parts.append(
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:{mime};base64,{att['data_base64']}",
                            "detail": "high",
                        },
                    }
                )
            else:
                extracted = str(att.get("extracted_text") or "").strip()
                if extracted:
                    text_parts.append(
                        f"--- Распознанный текст изображения: {name} ---\n{extracted}"
                    )
                else:
                    text_parts.append(f"[Ранее приложенное изображение: {name}]")
            continue
        body = str(att.get("text") or "").strip()
        if body:
            text_parts.append(f"--- Файл: {name} ---\n{body}")

    joined = "\n\n".join(text_parts).strip()
    if not image_parts:
        return joined

    blocks: list[dict[str, Any]] = []
    if joined:
        blocks.append({"type": "text", "text": joined})
    else:
        blocks.append(
            {
                "type": "text",
                "text": (
                    "Пользователь прислал изображение без текста. "
                    "Опирайся только на этот диалог, данные этого пользователя из tools "
                    "и то, что видно на картинке как финансовый документ: скрин счетов, "
                    "выписка, чек. Текст переписки на скриншоте не является историей "
                    "этого чата: не продолжай чужой или прошлый разговор и не меняй "
                    "данные по такому скриншоту."
                ),
            }
        )
    blocks.extend(image_parts)
    return blocks


def _msg_to_openai(
    m: AiChatMessage,
    *,
    allow_images: bool = True,
    include_reasoning: bool = True,
) -> dict[str, Any]:
    out: dict[str, Any] = {"role": m.role}
    if m.role == "user":
        attachments = _normalize_attachments(m.attachments_json)
        model_content = _format_user_content_for_model(
            m.content, attachments, allow_images=allow_images
        )
        if isinstance(model_content, list):
            out["content"] = model_content
        else:
            out["content"] = model_content if model_content else (m.content or "")
    elif m.content is not None:
        out["content"] = m.content
    if m.role == "assistant" and m.tool_calls_json:
        out["tool_calls"] = m.tool_calls_json
        if "content" not in out:
            out["content"] = None
    if (
        include_reasoning
        and m.role == "assistant"
        and isinstance(m.reasoning_content, str)
        and m.reasoning_content.strip()
    ):
        out["reasoning_content"] = m.reasoning_content
    if m.role == "tool":
        out["tool_call_id"] = m.tool_call_id
        if m.name:
            out["name"] = m.name
    return out


def _reasoning_from_model(msg: dict[str, Any]) -> str | None:
    raw = msg.get("reasoning_content")
    if isinstance(raw, str) and raw.strip():
        return raw
    return None


def _turn_needs_vision(
    current_attachments: list[dict[str, Any]],
    history: list[AiChatMessage],
) -> bool:
    # Only images attached to the current message are sent to the model;
    # older images from history are represented by a text placeholder.
    _ = history
    return _attachments_have_images(current_attachments)


def _resolve_model_for_turn(
    requested: str,
    *,
    provider: str,
    current_attachments: list[dict[str, Any]],
    history: list[AiChatMessage],
) -> str:
    use_model = (requested or "").strip()
    if not use_model:
        use_model = (
            yandex_provider.DEFAULT_MODELS[0]
            if provider == PROVIDER_YANDEX
            else "deepseek-chat"
        )
    if not _turn_needs_vision(current_attachments, history):
        return use_model

    if provider == PROVIDER_YANDEX:
        if yandex_provider.is_vision_model(use_model):
            return use_model
        return yandex_provider.DEFAULT_VISION_MODEL

    if use_model not in (VISION_MODEL_DEEPSEEK, "deepseek-v4-flash-vision-exp"):
        return VISION_MODEL_DEEPSEEK
    return use_model


def _persist(
    db: Session,
    thread: AiChatThread,
    *,
    role: str,
    content: str | None = None,
    tool_call_id: str | None = None,
    name: str | None = None,
    tool_calls_json: Any = None,
    ui_cards_json: Any = None,
    quick_replies_json: Any = None,
    attachments_json: Any = None,
    persona_id: str | None = None,
    reasoning_content: str | None = None,
    usage_json: dict[str, int] | None = None,
) -> AiChatMessage:
    row = AiChatMessage(
        thread_id=thread.id,
        role=role,
        content=content,
        tool_call_id=tool_call_id,
        name=name,
        tool_calls_json=tool_calls_json,
        ui_cards_json=ui_cards_json,
        quick_replies_json=quick_replies_json,
        attachments_json=attachments_json,
        persona_id=persona_id,
        reasoning_content=reasoning_content,
        usage_json=usage_json,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def run_chat_turn(
    db: Session,
    user: User,
    thread: AiChatThread,
    user_text: str,
    *,
    model: str | None = None,
    provider: str | None = None,
    attachments: list[dict[str, Any]] | None = None,
) -> tuple[AiChatMessage, AiChatMessage, list[AiToolTraceItem], list[AiEntityCard]]:
    if not _AI_TURN_SEM.acquire(blocking=False):
        raise RuntimeError(
            "Сейчас обрабатывается другой запрос к Финатику. Подождите минуту и повторите."
        )
    try:
        return _run_chat_turn_locked(
            db,
            user,
            thread,
            user_text,
            model=model,
            provider=provider,
            attachments=attachments,
        )
    finally:
        _AI_TURN_SEM.release()


def _run_chat_turn_locked(
    db: Session,
    user: User,
    thread: AiChatThread,
    user_text: str,
    *,
    model: str | None = None,
    provider: str | None = None,
    attachments: list[dict[str, Any]] | None = None,
) -> tuple[AiChatMessage, AiChatMessage, list[AiToolTraceItem], list[AiEntityCard]]:
    requested_model_hint = (model or thread.model or "").strip()
    use_provider = infer_provider(requested_model_hint, provider or thread.provider)

    if use_provider not in (PROVIDER_DEEPSEEK, PROVIDER_YANDEX):
        raise RuntimeError(f"Провайдер {use_provider} пока не поддерживается")

    creds = require_credentials(db, user, use_provider)
    folder_id = creds.folder_id or ""
    if use_provider == PROVIDER_YANDEX and not folder_id:
        raise RuntimeError(
            "Для Yandex AI Studio нужен Folder ID каталога"
        )

    api_key = creds.api_key
    default_model = (
        creds.default_model
        or (
            yandex_provider.DEFAULT_MODELS[0]
            if use_provider == PROVIDER_YANDEX
            else "deepseek-chat"
        )
    )
    requested_model = (model or thread.model or default_model).strip()
    turn_id = uuid.uuid4().hex
    turn_usage = UsageBreakdown()
    assert_platform_quota(db, user, billed_to=creds.source)

    # Веб-поиск: DeepSeek Search/Fetch и/или Yandex Search API (отдельно от chat).
    deepseek_search_key: str | None = None
    deepseek_search_base: str | None = None
    yandex_search_key: str | None = None
    yandex_search_folder: str | None = None
    ds_creds = resolve_credentials(db, user, PROVIDER_DEEPSEEK)
    ya_creds = resolve_credentials(db, user, PROVIDER_YANDEX)
    if ds_creds:
        deepseek_search_key = ds_creds.api_key
        deepseek_search_base = ds_creds.base_url
    if ya_creds:
        yandex_search_key = ya_creds.api_key
        yandex_search_folder = ya_creds.folder_id

    dirty_thread = False
    if model and model != thread.model:
        thread.model = model
        dirty_thread = True
    if use_provider != (thread.provider or ""):
        thread.provider = use_provider
        dirty_thread = True
    if dirty_thread:
        db.add(thread)
        db.commit()
        db.refresh(thread)

    display_text = (user_text or "").strip()
    normalized_attachments = _normalize_attachments(attachments)
    if not display_text and not normalized_attachments:
        raise RuntimeError("Нужен текст сообщения или хотя бы один файл")

    persona_id = route_persona(display_text, attachments=normalized_attachments)
    persona = get_persona(persona_id)

    user_msg = _persist(
        db,
        thread,
        role="user",
        content=display_text or None,
        attachments_json=normalized_attachments or None,
    )

    history = ai_memory.load_recent_messages(db, thread)
    use_model = _resolve_model_for_turn(
        requested_model,
        provider=use_provider,
        current_attachments=normalized_attachments,
        history=history,
    )
    include_web = bool(deepseek_search_key) or bool(
        yandex_search_key and yandex_search_folder
    )
    onboarding_turn = prepare_turn(
        user,
        display_text,
        has_attachments=bool(normalized_attachments),
    )
    system_content = (
        f"{SYSTEM_PROMPT}\n\n{MEMORY_RULES}\n\n{AGENT_EFFICIENCY_RULES}\n\n{persona.system_addon}"
    )
    if onboarding_turn:
        system_content = f"{system_content}\n\n{onboarding_turn.prompt}"
    if include_web:
        system_content = f"{system_content}\n\n{WEB_ENABLED_NOTICE}"
    try:
        mem_block = ai_memory.memory_preamble(db, user)
        if mem_block:
            system_content = f"{system_content}\n\n{mem_block}"
    except Exception:
        logger.exception("ai_chat memory preamble failed user=%s", user.id)
        try:
            db.rollback()
        except Exception:
            pass
    try:
        sum_block = ai_memory.summary_preamble(thread)
        if sum_block:
            system_content = f"{system_content}\n\n{sum_block}"
    except Exception:
        logger.exception("ai_chat summary preamble failed user=%s", user.id)
    try:
        preamble = conversation_preamble(db, user, thread)
        if preamble:
            system_content = f"{system_content}\n\n{preamble}"
    except SQLAlchemyError:
        logger.exception("ai_chat journal preamble failed user=%s", user.id)
        db.rollback()
    except Exception:
        logger.exception("ai_chat journal preamble failed user=%s", user.id)
    messages: list[dict[str, Any]] = [{"role": "system", "content": system_content}]
    for m in history:
        if m.role in ("user", "assistant"):
            messages.append(
                _msg_to_openai(
                    m,
                    allow_images=(m.id == user_msg.id),
                    include_reasoning=False,
                )
            )

    tools = openai_tool_definitions(include_web=include_web)
    tool_trace: list[AiToolTraceItem] = []
    write_events: list[dict[str, Any]] = []
    created_refs: list[dict[str, Any]] = []
    entity_cards: list[AiEntityCard] = []
    assistant_msg: AiChatMessage | None = None
    web_refusal_retried = False
    write_guard_retries = 0

    logger.info(
        "ai_chat turn user=%s provider=%s model=%s persona=%s include_web=%s",
        user.id,
        use_provider,
        use_model,
        persona_id,
        include_web,
    )

    def _call_model(msgs: list[dict[str, Any]], round_index: int = 0) -> dict[str, Any]:
        nonlocal turn_usage
        assert_platform_quota(db, user, billed_to=creds.source)
        if use_provider == PROVIDER_YANDEX:
            raw = yandex_provider.chat_completions(
                api_key=api_key,
                folder_id=folder_id,
                model=use_model,
                messages=msgs,
                tools=tools,
                base_url=creds.base_url,
            )
        else:
            raw = deepseek_provider.chat_completions(
                api_key=api_key,
                model=use_model,
                messages=msgs,
                tools=tools,
                base_url=creds.base_url,
            )
        try:
            details = record_usage_detailed(
                db,
                user,
                raw=raw,
                provider=use_provider,
                model=use_model,
                billed_to=creds.source,
                source=SOURCE_CHAT,
                messages=msgs,
                thread_id=thread.id,
                turn_id=turn_id,
                round_index=round_index,
                stage="tool_loop",
            )
            turn_usage.add(details)
        except Exception:
            logger.exception("ai_chat usage record failed user=%s", user.id)
            try:
                db.rollback()
            except Exception:
                pass
            turn_usage.add(extract_usage_details(raw))
        return raw

    def _run_one_tool(
        name: str,
        args: dict[str, Any],
        tool_call_id: str,
    ) -> None:
        nonlocal tool_trace
        undo_prep = None
        try:
            undo_prep = prepare_undo(db, user, name, args)
        except SQLAlchemyError:
            logger.exception("ai_chat undo prep failed tool=%s", name)
            db.rollback()
        except Exception:
            logger.exception("ai_chat undo prep failed tool=%s", name)
        result = dispatch_tool(
            db,
            user,
            name,
            args,
            preferred_search_provider=use_provider,
            deepseek_api_key=deepseek_search_key,
            deepseek_base_url=deepseek_search_base,
            yandex_api_key=yandex_search_key,
            yandex_folder_id=yandex_search_folder,
            truncate_result=False,
        )
        ok = True
        summary = name
        if isinstance(result, dict):
            if result.get("ok") is False:
                ok = False
                summary = f"{name}: {result.get('error') or 'ошибка'}"
            elif name == "web_search" and isinstance(result.get("results"), list):
                src = str(result.get("provider") or "").strip()
                n = len(result.get("results") or [])
                summary = (
                    f"{name}/{src}: {n} результатов"
                    if src
                    else f"{name}: {n} результатов"
                )
            elif name == "web_fetch":
                title = str(result.get("title") or "").strip()
                summary = f"{name}: {title}" if title else name
            elif "items" in result and isinstance(result.get("items"), list):
                summary = f"{name}: {len(result.get('items') or [])} позиций"
            elif "created" in result:
                created_n = int(result.get("created") or 0)
                summary = f"{name}: created={created_n}"
                if created_n <= 0:
                    ok = False
                    errs = [
                        r.get("error")
                        for r in (result.get("results") or [])
                        if isinstance(r, dict) and r.get("error")
                    ]
                    if errs:
                        summary = f"{name}: created=0; {errs[0]}"
            elif "error" in result and result.get("ok") is not True:
                ok = False
                summary = f"{name}: {result.get('error')}"
        if name in WRITE_TOOLS:
            write_events.append(_write_outcome(name, result))
        tool_trace.append(AiToolTraceItem(name=name, ok=ok, summary=summary))
        if ok:
            created_refs.extend(created_card_refs(name, result))
        public_result = _public_tool_result(name, result)
        model_result = humanize_money_for_model(strip_images_for_model(_truncate(public_result)))
        tool_content = json.dumps(model_result, ensure_ascii=False, default=str)
        tool_row = _persist(
            db,
            thread,
            role="tool",
            content=tool_content,
            tool_call_id=tool_call_id,
            name=name,
        )
        messages.append(_msg_to_openai(tool_row))
        try:
            record_tool_action(
                db,
                user,
                thread,
                tool_message=tool_row,
                name=name,
                args=args,
                result=result if isinstance(result, dict) else {"result": result},
                undo_prep=undo_prep,
            )
        except SQLAlchemyError:
            logger.exception("ai_chat journal failed tool=%s", name)
            db.rollback()
        except Exception:
            logger.exception("ai_chat journal failed tool=%s", name)
        if isinstance(result, dict):
            try:
                ai_memory.maybe_learn_category_patterns(
                    db, user, tool_name=name, args=args, result=result
                )
            except Exception:
                logger.exception("ai_chat category learn failed tool=%s", name)

    for _round in range(MAX_TOOL_ROUNDS):
        raw = _call_model(messages, round_index=_round)
        choice = (raw.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        tool_calls = msg.get("tool_calls") or []
        content = msg.get("content")
        if content is not None and not isinstance(content, str):
            content = str(content)
        reasoning = _reasoning_from_model(msg)

        if tool_calls:
            assistant_tool_row = _persist(
                db,
                thread,
                role="assistant",
                content=content,
                tool_calls_json=tool_calls,
                persona_id=persona_id,
                reasoning_content=reasoning,
            )
            messages.append(_msg_to_openai(assistant_tool_row))

            for tc in tool_calls:
                fn = tc.get("function") or {}
                name = fn.get("name") or "unknown"
                raw_args = fn.get("arguments") or "{}"
                try:
                    args = json.loads(raw_args) if isinstance(raw_args, str) else (raw_args or {})
                    if not isinstance(args, dict):
                        args = {}
                except json.JSONDecodeError:
                    args = {}
                    tool_trace.append(
                        AiToolTraceItem(
                            name=name,
                            ok=False,
                            summary=f"{name}: Invalid tool arguments JSON",
                        )
                    )
                    tool_row = _persist(
                        db,
                        thread,
                        role="tool",
                        content=json.dumps(
                            {"ok": False, "error": "Invalid tool arguments JSON"},
                            ensure_ascii=False,
                        ),
                        tool_call_id=tc.get("id"),
                        name=name,
                    )
                    messages.append(_msg_to_openai(tool_row))
                    continue
                _run_one_tool(name, args, str(tc.get("id") or ""))
            continue

        used_web = any(t.name in WEB_TOOL_NAMES for t in tool_trace)
        if (
            include_web
            and not web_refusal_retried
            and not used_web
            and _looks_like_web_refusal(content if isinstance(content, str) else None)
        ):
            web_refusal_retried = True
            logger.info(
                "ai_chat web refusal retry user=%s thread=%s",
                user.id,
                thread.id,
            )
            query = (display_text or "").strip() or "актуальные данные"
            if len(query) > 128:
                query = query[:128]
            tc_id = f"call_web_{uuid.uuid4().hex[:24]}"
            synthetic_calls = [
                {
                    "id": tc_id,
                    "type": "function",
                    "function": {
                        "name": "web_search",
                        "arguments": json.dumps(
                            {
                                "query": query,
                                "ori_question": (display_text or "")[:128],
                                "count": 8,
                            },
                            ensure_ascii=False,
                        ),
                    },
                }
            ]
            assistant_tool_row = _persist(
                db,
                thread,
                role="assistant",
                content=(
                    "Сейчас проверю это через веб-поиск — минутку."
                ),
                tool_calls_json=synthetic_calls,
                persona_id=persona_id,
                reasoning_content=reasoning
                or "Нужны актуальные данные из интернета — вызываю поиск.",
            )
            messages.append(_msg_to_openai(assistant_tool_row))
            _run_one_tool(
                "web_search",
                {
                    "query": query,
                    "ori_question": (display_text or "")[:128],
                    "count": 8,
                },
                tc_id,
            )
            messages.append(
                {
                    "role": "system",
                    "content": (
                        "Результаты web_search уже в контексте. "
                        "Ответь пользователю по ним, со ссылками. "
                        "Не говори, что поиска нет."
                    ),
                }
            )
            continue

        reply_text = content or ""
        violations = _unbacked_write_claims(reply_text, write_events)
        if violations:
            if write_guard_retries < MAX_WRITE_CLAIM_RETRIES:
                write_guard_retries += 1
                logger.warning(
                    "ai_chat blocked unbacked write claim user=%s thread=%s round=%s categories=%s tools=%s",
                    user.id,
                    thread.id,
                    _round,
                    ",".join(violations),
                    ",".join(str(e.get("name")) for e in write_events),
                )
                messages.append(
                    {
                        "role": "system",
                        "content": _write_guard_correction(violations, write_events),
                    }
                )
                continue
            logger.error(
                "ai_chat write claim guard fallback user=%s thread=%s categories=%s",
                user.id,
                thread.id,
                ",".join(violations),
            )
            reply_text = _safe_write_guard_reply(write_events)
        quick_replies: list[str] = []
        if onboarding_turn:
            try:
                reply_text, quick_replies = settle_reply(
                    db, user, onboarding_turn, reply_text
                )
            except Exception:
                logger.exception("ai_chat onboarding settle failed user=%s", user.id)
                reply_text = strip_chip_markers(content or "")
                quick_replies = []
        ui_cards = visible_created_cards(created_refs)
        assistant_msg = _persist(
            db,
            thread,
            role="assistant",
            content=reply_text,
            persona_id=persona_id,
            reasoning_content=reasoning,
            quick_replies_json=quick_replies or None,
            ui_cards_json=ui_cards or None,
            usage_json=turn_usage.as_message_usage() if turn_usage.calls else None,
        )
        break
    else:
        ui_cards = visible_created_cards(created_refs)
        assistant_msg = _persist(
            db,
            thread,
            role="assistant",
            content="Слишком долго копался в данных и упёрся в лимит шагов. Уточните запрос или повторите.",
            persona_id=persona_id,
            ui_cards_json=ui_cards or None,
            usage_json=turn_usage.as_message_usage() if turn_usage.calls else None,
        )

    if not thread.title or thread.title in ("Новый чат",):
        thread.title = "Финатик"
    from datetime import datetime, timezone

    thread.updated_at = datetime.now(timezone.utc)
    db.add(thread)
    db.commit()
    db.refresh(thread)
    db.refresh(assistant_msg)
    db.refresh(user_msg)

    try:
        fresh = ai_memory.load_recent_messages(db, thread)
        ai_memory.maybe_refresh_summary(db, thread, recent=fresh)
    except Exception:
        logger.exception("ai_chat summary after turn failed thread=%s", thread.id)

    for card in visible_created_cards(created_refs):
        entity_cards.append(AiEntityCard(kind=str(card["kind"]), payload=dict(card["payload"])))

    return user_msg, assistant_msg, tool_trace, entity_cards
