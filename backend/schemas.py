import json
from datetime import datetime, date
from pydantic import AliasChoices, BaseModel, Field, field_validator, model_validator
from typing import Any, Literal

ItemKind = Literal["ASSET", "LIABILITY"]
ItemHistoryStatus = Literal["NEW", "HISTORICAL"]
InterestPayoutOrder = Literal["END_OF_TERM", "MONTHLY"]
CardKind = Literal["DEBIT", "CREDIT"]
TransactionDirection = Literal["INCOME", "EXPENSE", "TRANSFER"]
TransactionType = Literal["ACTUAL", "PLANNED"]
TransactionStatus = Literal["CONFIRMED", "UNCONFIRMED", "REALIZED", "SKIPPED"]
PlanSource = Literal["AI", "MANUAL"]
PlanDirection = Literal["INCOME", "EXPENSE"]
PrimaryValueKind = Literal["BALANCE", "ACQUISITION", "INVESTED", "MARKET"]
ActualizationFrequency = Literal["DAILY", "WEEKLY", "MONTHLY", "SEMIANNUAL", "YEARLY", "NEVER"]
AssetLinkType = Literal[
    "ASSET_PURCHASE",
    "ASSET_INVESTMENT",
    "ASSET_EXPENSE",
    "ASSET_SALE",
    "ASSET_INCOME",
]
CategoryScope = Literal["INCOME", "EXPENSE", "BOTH"]
LimitPeriod = Literal["MONTHLY", "WEEKLY", "YEARLY", "CUSTOM"]
GoalPeriod = LimitPeriod
CounterpartyType = Literal["LEGAL", "PERSON"]
OnboardingDeviceType = Literal["WEB", "MOBILE"]
OnboardingStatus = Literal["PENDING", "POSTPONED", "IN_PROGRESS", "COMPLETED", "SKIPPED"]
CheckpointSource = Literal["MANUAL", "IMPORTED", "AI"]
# MANUAL — UI; AI — ассистент/MCP; IMPORTED — импорт.
EntitySource = Literal["MANUAL", "AI", "IMPORTED"]
TransactionSource = Literal[
    "AUTO_ITEM_OPENING",
    "AUTO_ITEM_CLOSING",
    "AUTO_ITEM_COMMISSION",
    "MANUAL",
    "TBANK_IMPORT",
    "AI_MCP_IMPORT",
]


class AuthRegisterRequestCode(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=128)
    name: str | None = Field(default=None, max_length=200)

    @field_validator("name", mode="before")
    @classmethod
    def normalize_name(cls, value: object) -> object | None:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value


class AuthRegisterVerifyCode(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    code: str = Field(min_length=1, max_length=12)


class AuthEmailRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)


class AuthLogin(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)


class AuthUserOut(BaseModel):
    id: int
    email: str | None = None
    name: str | None = None
    email_verified: bool = False
    email_source: str | None = None
    login: str | None = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "Bearer"
    user: AuthUserOut


class AuthMessageOut(BaseModel):
    message: str
    retry_after_seconds: int | None = None


class PasswordResetValidateIn(BaseModel):
    token: str = Field(min_length=10, max_length=512)


class PasswordResetValidateOut(BaseModel):
    valid: bool = True


class PasswordResetConfirmIn(BaseModel):
    token: str = Field(min_length=10, max_length=512)
    new_password: str = Field(min_length=8, max_length=128)


class YandexExchangeIn(BaseModel):
    access_token: str = Field(min_length=1, max_length=4096)


class VkExchangeIn(BaseModel):
    code: str = Field(min_length=1, max_length=4096)
    device_id: str = Field(min_length=1, max_length=512)
    state: str = Field(min_length=1, max_length=512)
    code_verifier: str = Field(min_length=43, max_length=128, pattern=r"^[A-Za-z0-9._~-]+$")


class VkLinkIn(VkExchangeIn):
    grant: str = Field(min_length=1, max_length=128)


class CurrentPasswordIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class DeleteAccountIn(BaseModel):
    password: str | None = Field(default=None, max_length=128)


class UnlinkProviderIn(BaseModel):
    password: str | None = Field(default=None, max_length=128)


class PrepareProviderLinkIn(BaseModel):
    password: str | None = Field(default=None, max_length=128)


class YandexLinkIn(YandexExchangeIn):
    grant: str = Field(min_length=1, max_length=128)


class ProviderProfileApplyIn(BaseModel):
    provider: Literal["vk", "yandex"]
    version: str = Field(min_length=1, max_length=40)
    fields: set[Literal["first_name", "birth_date", "email", "photo"]] = Field(max_length=4)
    current_password: str | None = Field(default=None, max_length=128)


class EmailChangeRequestIn(BaseModel):
    new_email: str = Field(min_length=3, max_length=320)
    current_password: str | None = Field(default=None, max_length=128)


class EmailChangeConfirmIn(BaseModel):
    code: str = Field(min_length=1, max_length=12)
    expected_email: str | None = Field(default=None, max_length=320)


class FeaturesOut(BaseModel):
    integrations_enabled: bool = False


class UserMeOut(BaseModel):
    id: int
    login: str | None
    email: str | None
    email_verified: bool = False
    email_source: str | None = None
    has_password: bool = False
    yandex_linked: bool = False
    vk_linked: bool = False
    name: str | None
    first_name: str | None
    birth_date: date | None
    photo_url: str | None
    accounting_start_date: date | None
    timezone: str = "Europe/Moscow"
    timezone_auto: bool = True
    timezone_detected: str | None = None
    base_currency: str = "RUB"
    actualization_reminders_enabled: bool = True

    class Config:
        from_attributes = True


class UserIntegrationOut(BaseModel):
    id: int
    provider: str
    has_token: bool
    sandbox: bool
    last_sync_at: datetime | None = None
    last_error: str | None = None
    # TBANK_INVEST GetInfo snapshot (may be empty until first probe)
    tbank_is_premium: bool | None = None
    tbank_is_qualified: bool | None = None
    tbank_risk_category: str | None = None
    tbank_info_fetched_at: datetime | None = None
    tbank_wizard_import_completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class BrokerAccountLinkOut(BaseModel):
    id: int
    external_account_id: str
    item_id: int | None = None
    display_name: str | None = None
    account_type_hint: str | None = None

    class Config:
        from_attributes = True


class UserIntegrationCreate(BaseModel):
    provider: Literal["TBANK_INVEST"] = "TBANK_INVEST"
    sandbox: bool = False


class UserIntegrationTokenUpdate(BaseModel):
    token: str = Field(min_length=1, max_length=2000)


class UserIntegrationPatch(BaseModel):
    sandbox: bool | None = None
    token: str | None = Field(default=None, max_length=2000)


class TbankInfoOut(BaseModel):
    is_premium: bool | None = None
    is_qualified: bool | None = None
    risk_category: str | None = None
    tariff: str | None = None
    raw: dict | None = None


class TbankAccountOut(BaseModel):
    external_account_id: str
    type: str | None = None
    type_label: str | None = None
    name: str | None = None
    opened_date: datetime | None = None


class TbankOperationsPreviewOut(BaseModel):
    external_account_id: str
    importable_total: int
    not_imported_total: int
    importable_by_type: dict[str, int]
    not_imported_by_type: dict[str, int]


class TbankOperationsPreviewResponse(BaseModel):
    accounts: list[TbankOperationsPreviewOut]


class TbankAccountMappingIn(BaseModel):
    external_account_id: str = Field(min_length=1, max_length=100)
    item_id: int | None = None
    create_new: bool = False
    new_item_name: str | None = Field(default=None, max_length=200)


class TbankCompleteImportIn(BaseModel):
    mappings: list[TbankAccountMappingIn]


class BrokerAccountLinkUpdateRow(BaseModel):
    external_account_id: str = Field(min_length=1, max_length=100)
    item_id: int | None = None


class BrokerAccountLinksPut(BaseModel):
    links: list[BrokerAccountLinkUpdateRow]


class UserProfileUpdate(BaseModel):
    first_name: str | None = Field(default=None, max_length=100)
    birth_date: date | None = None
    timezone: str | None = Field(default=None, max_length=64)
    timezone_auto: bool | None = None
    timezone_detected: str | None = Field(default=None, max_length=64)
    base_currency: str | None = Field(default=None, min_length=3, max_length=3)

class AccountingStartDateUpdate(BaseModel):
    accounting_start_date: date


class ItemCloseRequest(BaseModel):
    close_cards: bool = False
    closing_date: date  # обязательна при закрытии
    transfer_to_item_id: int | None = None
    write_off: bool = False

    @model_validator(mode="after")
    def validate_closing_options(self) -> "ItemCloseRequest":
        if self.write_off and self.transfer_to_item_id is not None:
            raise ValueError("Cannot specify both write_off and transfer_to_item_id")
        return self


class ItemClosedAtUpdate(BaseModel):
    """Обновление даты закрытия (только для уже закрытых активов)."""
    closing_date: date


class ItemArchivedAtUpdate(BaseModel):
    """Установка даты архивации (для восстановления из бэкапа)."""
    archived_date: date


class CounterpartyDeletedAtUpdate(BaseModel):
    """Установка даты удаления контрагента (для восстановления из бэкапа)."""
    deleted_date: date


class GoalDeletedAtUpdate(BaseModel):
    """Установка даты удаления цели (для восстановления из бэкапа)."""
    deleted_date: date


class CategoryArchivedAtUpdate(BaseModel):
    """Установка даты архивации категории (для восстановления из бэкапа)."""
    archived_date: date


class OnboardingStateOut(BaseModel):
    device_type: OnboardingDeviceType
    status: OnboardingStatus

    class Config:
        from_attributes = True


class OnboardingStateUpdate(BaseModel):
    device_type: OnboardingDeviceType
    status: OnboardingStatus


class OpeningDealCreate(BaseModel):
    """Одна сделка при открытии позиции: количество лотов и цена за единицу (копейки)."""
    quantity_lots: int = Field(..., ge=0)
    price_cents: int = Field(..., ge=0)


class OpeningDealOut(BaseModel):
    quantity_lots: int
    price_cents: int


class ItemCreate(BaseModel):
    kind: ItemKind
    type_code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=200)
    currency_code: str = Field(default="RUB", min_length=3, max_length=3)
    counterparty_id: int | None = None
    open_date: date
    opening_counterparty_item_id: int | None = None
    account_last7: str | None = Field(default=None, min_length=7, max_length=7, pattern=r"^\d{7}$")
    contract_number: str | None = Field(default=None, max_length=100)
    card_last4: str | None = Field(default=None, min_length=4, max_length=4, pattern=r"^\d{4}$")
    card_account_id: int | None = None
    card_kind: CardKind | None = None
    credit_limit: int | None = Field(default=None, ge=0)
    deposit_term_days: int | None = Field(default=None, ge=1)
    interest_rate: float | None = Field(default=None, ge=0)
    interest_payout_order: InterestPayoutOrder | None = None
    interest_capitalization: bool | None = None
    interest_payout_account_id: int | None = None
    instrument_id: str | None = None
    instrument_board_id: str | None = None
    position_lots: int | None = Field(default=None, ge=0)
    quantity_units: float | None = Field(default=None, ge=0)
    opening_price_cents: int | None = Field(default=None, ge=0)
    """Сделки при открытии (MOEX): список { quantity_lots, price_cents }. Если задан, position_lots и сумма считаются из него."""
    opening_deals: list[OpeningDealCreate] | None = Field(default=None, max_length=100)
    """НКД при покупке облигации (копейки), добавляется к сумме расхода. Только для type_code bonds."""
    opening_accint_minor: int | None = Field(default=None, ge=0)
    commission_enabled: bool | None = None
    commission_amount_rub: int | None = Field(default=None, ge=0)
    commission_payment_item_id: int | None = None
    # Начальный остаток в валюте актива (минорные единицы: копейки/центы).
    initial_balance_minor: int
    synonyms: list[str] | None = None
    primary_value_kind: PrimaryValueKind | None = None
    acquisition_value_rub: int | None = None
    """Стоимость приобретения для исторического актива с primary_value_kind=MARKET (копейки)."""
    actualization_frequency: ActualizationFrequency | None = None
    """Как часто актуализировать: DAILY, WEEKLY, MONTHLY, SEMIANNUAL, YEARLY или NEVER. Если не задано, MONTHLY."""
    source: EntitySource | None = None

    @field_validator("account_last7", "contract_number", "card_last4", mode="before")
    @classmethod
    def normalize_optional_strings(cls, value: object) -> object | None:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @model_validator(mode="after")
    def validate_counterparty_fields(self) -> "ItemCreate":
        bank_account_types = {"bank_account", "savings_account"}
        contract_number_types = {"bank_account", "bank_card", "deposit", "savings_account"}
        loan_types = {
            "loan_to_third_party",
            "third_party_receivables",
            "credit_card_debt",
            "consumer_loan",
            "mortgage",
            "car_loan",
            "education_loan",
            "installment",
            "microloan",
            "private_loan",
            "third_party_payables",
        }
        card_types = {"bank_card"}
        deposit_types = {"deposit"}
        interest_rate_types = {
            "deposit",
            "savings_account",
            "loan_to_third_party",
            "third_party_receivables",
            "credit_card_debt",
            "consumer_loan",
            "mortgage",
            "car_loan",
            "education_loan",
            "installment",
            "microloan",
            "private_loan",
            "third_party_payables",
        }
        interest_details_types = {"deposit", "savings_account"}

        if self.account_last7 is not None and self.type_code not in bank_account_types:
            raise ValueError("account_last7 is only allowed for bank_account or savings_account")

        if self.contract_number is not None and self.type_code not in contract_number_types:
            raise ValueError("contract_number is only allowed for bank-related assets")

        if self.card_last4 is not None and self.type_code not in card_types:
            raise ValueError("card_last4 is only allowed for bank_card")

        if self.card_account_id is not None and self.type_code not in card_types:
            raise ValueError("card_account_id is only allowed for bank_card")

        if self.card_kind is not None and self.type_code not in card_types:
            raise ValueError("card_kind is only allowed for bank_card")

        if self.credit_limit is not None and self.type_code not in card_types:
            raise ValueError("credit_limit is only allowed for bank_card")

        if self.deposit_term_days is not None and self.type_code not in deposit_types:
            raise ValueError("deposit_term_days is only allowed for deposit")

        if self.interest_rate is not None and self.type_code not in interest_rate_types:
            raise ValueError(
                "interest_rate is only allowed for deposit, savings_account, or loan types"
            )

        if (
            self.interest_payout_order is not None
            or self.interest_capitalization is not None
            or self.interest_payout_account_id is not None
        ) and self.type_code not in interest_details_types:
            raise ValueError(
                "interest payout fields are only allowed for deposit or savings_account"
            )

        if self.type_code in card_types:
            if self.kind != "ASSET":
                raise ValueError("bank_card kind must be ASSET")
            if self.card_kind is None:
                self.card_kind = "DEBIT"
            if self.card_kind == "CREDIT":
                if self.card_account_id is not None:
                    raise ValueError("card_account_id is not allowed for credit bank_card")
                if self.credit_limit is None:
                    raise ValueError("credit_limit is required for credit bank_card")
                if self.initial_balance_minor < -self.credit_limit:
                    raise ValueError("initial_balance_minor cannot be below credit_limit")
            else:
                if self.credit_limit is not None:
                    raise ValueError("credit_limit is only allowed for credit bank_card")
                if self.initial_balance_minor < 0:
                    raise ValueError("initial_balance_minor must be non-negative")
        else:
            # Активы: отрицательное сальдо допускается
            pass
        return self

    @field_validator("synonyms", mode="before")
    @classmethod
    def normalize_item_synonyms(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, list):
            result = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                    if s:
                        if len(s) > 300:
                            raise ValueError("Каждый синоним не должен превышать 300 символов.")
                        result.append(s)
            if len(result) > 50:
                raise ValueError("Не более 50 синонимов.")
            return result
        return []


class LinkedBrokerageAccountOut(BaseModel):
    """Брокерский счёт (элемент), к которому привязана позиция через T‑Invest."""

    account_name: str
    bank_name: str | None = None
    bank_counterparty_id: int | None = None
    """Контрагент банка у элемента брокерского счёта (иконка как у активов с банком)."""


class ItemOut(BaseModel):
    id: int
    kind: ItemKind
    type_code: str
    name: str
    synonyms: list[str] = []
    currency_code: str
    counterparty_id: int | None
    open_date: date
    opening_counterparty_item_id: int | None
    account_last7: str | None
    contract_number: str | None
    card_last4: str | None
    card_account_id: int | None
    card_kind: CardKind | None
    credit_limit: int | None
    deposit_term_days: int | None
    deposit_end_date: date | None
    interest_rate: float | None
    interest_payout_order: InterestPayoutOrder | None
    interest_capitalization: bool | None
    interest_payout_account_id: int | None
    instrument_id: str | None
    instrument_board_id: str | None
    position_lots: int | None
    lot_size: int | None
    face_value_cents: int | None
    quantity_units: float | None = None
    # Начальный остаток в валюте актива (минорные единицы: копейки/центы).
    initial_balance_minor: int
    current_value_rub: int
    """Рублёвый эквивалент текущего сальдо (копейки). Для RUB = current_balance_minor."""
    balance_currency_cents: int | None = None
    """Текущее сальдо в валюте актива (минорные единицы). Заполняется в list/get."""
    balance_rub_cents: int | None = None
    """Текущее сальдо в базовой валюте пользователя (минорные единицы, legacy-имя поля)."""
    base_currency: str = "RUB"
    """Базовая валюта пользователя, в которой отданы агрегаты (balance_rub_cents, current_value_rub, latest_market_value_rub)."""
    start_date: date
    history_status: ItemHistoryStatus
    created_at: datetime
    closed_at: datetime | None
    archived_at: datetime | None
    photo_url: str | None = None
    photo_updated_at: datetime | None = None
    primary_value_kind: PrimaryValueKind | None = None
    """Последняя рыночная стоимость в рублях (копейки), для primary_value_kind=MARKET. Заполняется в list/get."""
    latest_market_value_rub: int | None = None
    """Эквивалент рыночной стоимости в рублях (копейки). Справа на карточке при валюте != RUB."""
    latest_market_value_currency_cents: int | None = None
    """Рыночная стоимость в валюте актива (центы), когда валюта не RUB. Слева на карточке."""
    acquisition_rub: int | None = None
    """Стоимость приобретения (копейки), из транзакций ASSET_PURCHASE. Заполняется в list/get."""
    initial_acquisition_rub: int | None = None
    """Сохранённая стоимость приобретения исторического актива (копейки). Для экспорта/восстановления."""
    invested_rub: int | None = None
    """Стоимость вложенных средств (копейки), acquisition + ASSET_INVESTMENT. Заполняется в list/get."""
    opening_deals: list[OpeningDealOut] | None = None
    """Сделки при открытии (MOEX), для отображения при редактировании."""
    linked_brokerage_accounts: list[LinkedBrokerageAccountOut] = Field(default_factory=list)
    """Позиции с broker_position_links: счёт(а) брокера и банк (контрагент счёта)."""
    source: EntitySource = "MANUAL"
    """MANUAL | AI | IMPORTED — происхождение записи."""
    actualization_frequency: ActualizationFrequency = "MONTHLY"
    last_actualized_at: datetime | None = None
    actualization_due: bool = False
    """Пора ли актуализировать актив по частоте и действующим правилам."""


    @field_validator("synonyms", mode="before")
    @classmethod
    def ensure_item_synonyms_list(cls, value: object) -> list:
        if value is None:
            return []
        if isinstance(value, list):
            return value
        return []

    class Config:
        from_attributes = True


class ItemActualizationUpdate(BaseModel):
    actualization_frequency: ActualizationFrequency


class ItemSynonymsAdd(BaseModel):
    add: list[str] = Field(default_factory=list)

    @field_validator("add", mode="before")
    @classmethod
    def normalize_add(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, list):
            result = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                    if s:
                        if len(s) > 300:
                            raise ValueError("Каждый синоним не должен превышать 300 символов.")
                        result.append(s)
            if len(result) > 50:
                raise ValueError("Не более 50 синонимов для добавления.")
            return result
        return []


class ItemMarketValueCreate(BaseModel):
    value_date: date
    value_rub: int | None = Field(default=None, ge=0)
    """Legacy: value in RUB kopecks. Use value_currency_cents for value in asset currency."""
    value_currency_cents: int | None = Field(default=None, ge=0)
    """Value in asset currency (kopecks/cents). Preferred when item has a currency."""

    @model_validator(mode="after")
    def require_value(self) -> "ItemMarketValueCreate":
        if self.value_currency_cents is None and self.value_rub is None:
            raise ValueError("Either value_currency_cents or value_rub must be provided")
        return self


class ItemMarketValueOut(BaseModel):
    id: int
    item_id: int
    value_date: date
    value_rub: int
    """RUB equivalent (computed from value_currency_cents when set)."""
    value_currency_cents: int | None = None
    """Value in asset currency when stored."""
    created_at: datetime

    class Config:
        from_attributes = True


class ItemCostsOut(BaseModel):
    """Cost types for an item. Баланс в валюте актива и в базовой валюте пользователя."""

    balance_currency_cents: int
    """Баланс в валюте актива (минорные единицы)."""
    balance_rub_cents: int
    """Баланс в базовой валюте пользователя (минорные единицы, legacy-имя поля)."""
    balance_rub: int
    """Алиас balance_rub_cents для обратной совместимости."""
    base_currency: str = "RUB"
    """Базовая валюта пользователя, в которой отданы агрегаты."""
    acquisition_rub: int
    invested_rub: int
    market_rub: int | None
    """Рыночная стоимость в валюте актива (центы/копейки). Для RUB — копейки, для USD — центы."""
    market_value_rub: int | None = None
    """Эквивалент рыночной стоимости в базовой валюте пользователя (минорные единицы)."""
    # Суммы фактических транзакций по типу связи с активом (в базовой валюте)
    income_rub: int = 0   # ASSET_INCOME
    expense_rub: int = 0  # ASSET_EXPENSE


class ItemCostsBatchOut(BaseModel):
    """Пакетный ответ costs: ключ — id актива строкой."""

    items: dict[str, ItemCostsOut]


class ItemCostHistoryPoint(BaseModel):
    """Один день в истории стоимости. Для RUB-активов — в копейках; для инвалютных — в минорных единицах валюты актива (balance/acquisition/invested)."""

    date: str  # YYYY-MM-DD
    balance_rub: int  # баланс: RUB — копейки; иначе — минорные единицы валюты актива
    acquisition_rub: int
    invested_rub: int
    market_rub: int | None
    # Для графика рыночной стоимости: количество единиц и цена за единицу на эту дату (MOEX)
    market_quantity_units: int | None = None
    market_price_rub: int | None = None  # копейки за одну единицу


class ItemCostHistoryOut(BaseModel):
    """Time series of cost types for charting."""

    points: list[ItemCostHistoryPoint]


class CapitalStructureItemOut(BaseModel):
    """Объект в отчёте «Структура капитала» на выбранную дату."""

    id: int
    name: str
    kind: ItemKind
    type_code: str
    card_kind: CardKind | None = None
    counterparty_id: int | None = None
    currency_code: str
    value_rub_cents: int | None = None
    """Стоимость в рублях на дату (копейки). None — объект не удалось оценить."""
    value_currency_cents: int | None = None
    """Стоимость в валюте актива на дату (копейки/центы)."""


class CapitalStructureGroupOut(BaseModel):
    """Вид актива/обязательства внутри круговой диаграммы."""

    type_code: str
    """Код вида для подписи и иконки (для карт — bank_card_debit / bank_card_credit)."""
    kind: ItemKind
    total_rub_cents: int
    items: list[CapitalStructureItemOut] = Field(default_factory=list)


class CapitalStructureSideOut(BaseModel):
    """Одна сторона капитала (активы или обязательства)."""

    total_rub_cents: int
    groups: list[CapitalStructureGroupOut] = Field(default_factory=list)


class CapitalStructureOut(BaseModel):
    """Графический отчёт «Структура капитала — круговые диаграммы»."""

    date: date
    assets: CapitalStructureSideOut
    liabilities: CapitalStructureSideOut
    net_rub_cents: int
    """Чистый капитал в базовой валюте пользователя (legacy-имя поля)."""
    base_currency: str = "RUB"
    unvalued_items: list[CapitalStructureItemOut] = Field(default_factory=list)


class CapitalChangeOperationOut(BaseModel):
    """Операция или элемент переоценки внутри фактора изменения капитала."""

    transaction_id: int | None = None
    date: str
    description: str | None = None
    category_id: int | None = None
    category_name: str | None = None
    amount_rub_cents: int
    direction: str | None = None
    primary_item_id: int | None = None
    primary_item_name: str | None = None
    related_item_id: int | None = None
    related_item_name: str | None = None


class CapitalChangeObjectOut(BaseModel):
    """Объект (счёт, актив, обязательство), через который раскрыт фактор."""

    item_id: int | None = None
    name: str
    kind: ItemKind | None = None
    type_code: str | None = None
    currency_code: str | None = None
    amount_rub_cents: int
    operations: list[CapitalChangeOperationOut] = Field(default_factory=list)


class CapitalChangeFactorOut(BaseModel):
    """Один фактор изменения чистого капитала."""

    key: str
    label: str
    description: str
    amount_rub_cents: int
    objects: list[CapitalChangeObjectOut] = Field(default_factory=list)


class CapitalChangeUnvaluedOut(BaseModel):
    """Объект, который не удалось оценить на одну из дат отчёта."""

    id: int
    name: str
    kind: ItemKind
    date: date
    currency_code: str
    reason: str


class CapitalChangeFactorsOut(BaseModel):
    """Отчёт «Факторы изменения капитала» — каскадная диаграмма Waterfall."""

    date_from: date
    date_to: date
    opening_rub_cents: int
    closing_rub_cents: int
    change_rub_cents: int
    opening_assets_rub_cents: int
    opening_liabilities_rub_cents: int
    closing_assets_rub_cents: int
    closing_liabilities_rub_cents: int
    factors: list[CapitalChangeFactorOut] = Field(default_factory=list)
    unvalued_items: list[CapitalChangeUnvaluedOut] = Field(default_factory=list)
    base_currency: str = "RUB"
    has_data: bool
    reconciled: bool


CheckpointStatus = Literal["OK", "MISMATCH"]


class BalanceCheckpointCreate(BaseModel):
    checkpoint_at: datetime
    timezone: str | None = None
    stated_balance_cents: int
    source: CheckpointSource | None = None


class BalanceCheckpointUpdate(BaseModel):
    checkpoint_at: datetime | None = None
    timezone: str | None = None
    stated_balance_cents: int | None = None
    source: CheckpointSource | None = None


class BalanceCheckpointOut(BaseModel):
    id: int
    checkpoint_at: datetime
    timezone: str = "Europe/Moscow"
    stated_balance_cents: int
    computed_balance_cents: int
    status: CheckpointStatus
    source: CheckpointSource

    class Config:
        from_attributes = True


class BalanceAtOut(BaseModel):
    computed_balance_cents: int


class BalanceCheckpointWithItemOut(BalanceCheckpointOut):
    """КТ с полем item для списка на странице транзакций."""

    item_id: int
    item_name: str


class TransactionBase(BaseModel):
    transaction_date: datetime
    primary_item_id: int
    counterparty_item_id: int | None = None
    counterparty_id: int | None = None
    # Сумма в валюте счёта primary (минорные единицы). В API — amount_rub или amount; при конструировании в коде — amount_primary_minor.
    amount_primary_minor: int = Field(
        ge=0,
        validation_alias=AliasChoices(
            "amount_rub", "amount", "amount_primary_minor", "amount_minor"
        ),
        serialization_alias="amount_rub",
    )
    amount_counterparty: int | None = Field(default=None, ge=0)
    primary_quantity_lots: int | None = Field(default=None, ge=0)
    counterparty_quantity_lots: int | None = Field(default=None, ge=0)
    primary_quantity_units: float | None = Field(default=None, ge=0)
    counterparty_quantity_units: float | None = Field(default=None, ge=0)
    direction: TransactionDirection
    transaction_type: TransactionType
    category_id: int | None = None
    comment: str | None = None
    related_item_id: int | None = None
    asset_link_type: AssetLinkType | None = None
    timezone: str | None = None

    @model_validator(mode="after")
    def validate_category_for_direction(self) -> "TransactionBase":
        if self.direction == "TRANSFER":
            if self.category_id is not None:
                raise ValueError("category_id is not allowed for TRANSFER")
            if self.counterparty_id is not None:
                raise ValueError("counterparty_id is not allowed for TRANSFER")
            if self.related_item_id is not None:
                raise ValueError("related_item_id is not allowed for TRANSFER")
        return self


class TransactionCreate(TransactionBase):
    status: TransactionStatus | None = None
    parent_transaction_id: int | None = None
    is_split_parent: bool = False
    plan_id: int | None = None
    realizes_planned_id: int | None = None
    source: TransactionSource | None = None

    @model_validator(mode="after")
    def validate_direction_and_asset_link(self) -> "TransactionCreate":
        if self.direction == "TRANSFER":
            if self.category_id is not None:
                raise ValueError("category_id is not allowed for TRANSFER")
            if self.counterparty_id is not None:
                raise ValueError("counterparty_id is not allowed for TRANSFER")
            if self.related_item_id is not None:
                raise ValueError("related_item_id is not allowed for TRANSFER")
            if self.asset_link_type is not None:
                raise ValueError("asset_link_type is not allowed for TRANSFER")
        if self.asset_link_type is not None:
            if self.related_item_id is None:
                raise ValueError("related_item_id is required when asset_link_type is set")
            if self.direction == "EXPENSE" and self.asset_link_type not in (
                "ASSET_PURCHASE",
                "ASSET_INVESTMENT",
                "ASSET_EXPENSE",
            ):
                raise ValueError(
                    "asset_link_type for EXPENSE must be ASSET_PURCHASE, ASSET_INVESTMENT or ASSET_EXPENSE"
                )
            if self.direction == "INCOME" and self.asset_link_type not in (
                "ASSET_SALE",
                "ASSET_INCOME",
            ):
                raise ValueError(
                    "asset_link_type for INCOME must be ASSET_SALE or ASSET_INCOME"
                )
        return self


DebtDirection = Literal["I_PAID", "THEY_PAID"]


class TransactionDebtsCreate(BaseModel):
    """Payload for creating a «Долги» (debts) transaction — transfer to/from Взаиморасчёты.
    Exactly one of counterparty_settlements_item_id or new_settlement_name (non-empty) is required."""

    debt_direction: DebtDirection
    counterparty_id: int  # Used for Взаиморасчёты (settlements item)
    transaction_counterparty_id: int | None = None  # If set, used as transaction counterparty (e.g. «Где платите»); otherwise same as counterparty_id
    primary_item_id: int = Field(..., description="User-selected asset/liability (source or target)")
    transaction_date: datetime
    # Сумма в валюте счёта primary (минорные единицы). В API — amount_rub или amount.
    amount_primary_minor: int = Field(
        ..., ge=1,
        validation_alias=AliasChoices(
            "amount_rub", "amount", "amount_primary_minor", "amount_minor"
        ),
        serialization_alias="amount_rub",
    )
    amount_counterparty: int | None = Field(default=None, ge=0)
    transaction_type: TransactionType = "ACTUAL"
    comment: str | None = None
    status: TransactionStatus | None = None
    timezone: str | None = None
    parent_transaction_id: int | None = None
    counterparty_settlements_item_id: int | None = None  # Existing settlement item; use this OR new_settlement_name
    new_settlement_name: str | None = None  # Create new settlement item with this name; use this OR counterparty_settlements_item_id


class TransactionTheyPaidForMeCreate(BaseModel):
    """Payload for «Кто-то заплатил за меня» — expense from Взаиморасчёты (who paid) with counterparty (where paid).
    Exactly one of counterparty_settlements_item_id or new_settlement_name (non-empty) is required for who_paid."""

    who_paid_counterparty_id: int
    where_paid_counterparty_id: int
    # Сумма в валюте счёта (минорные единицы). В API — amount_rub или amount.
    amount_primary_minor: int = Field(
        ..., ge=1,
        validation_alias=AliasChoices(
            "amount_rub", "amount", "amount_primary_minor", "amount_minor"
        ),
        serialization_alias="amount_rub",
    )
    transaction_date: datetime | None = None
    category_id: int | None = None
    comment: str | None = None
    timezone: str | None = None
    counterparty_settlements_item_id: int | None = None  # Existing settlement item (who paid); use this OR new_settlement_name
    new_settlement_name: str | None = None  # Create new settlement item with this name; use this OR counterparty_settlements_item_id


class TransactionOut(TransactionBase):
    id: int
    status: TransactionStatus
    balance_applied: bool = True
    created_at: datetime
    plan_id: int | None = None
    plan_name: str | None = None
    realizes_planned_id: int | None = None
    # Для PLANNED: id фактической, которая реализует эту плановую.
    realizing_actual_id: int | None = None
    primary_card_item_id: int | None = None
    counterparty_card_item_id: int | None = None
    deleted_at: datetime | None = None
    related_item_id: int | None = None
    source: str | None = None
    parent_transaction_id: int | None = None
    is_split_parent: bool = False

    @model_validator(mode="before")
    @classmethod
    def normalize_transfer_for_response(cls, data: Any) -> Any:
        """В ответе API у переводов обнуляем поля, запрещённые для TRANSFER (legacy/импорт)."""
        if data is None:
            return data
        direction = (
            getattr(data, "direction", None)
            if not isinstance(data, dict)
            else data.get("direction")
        )
        if direction != "TRANSFER":
            return data
        if isinstance(data, dict):
            return {
                **data,
                "counterparty_id": None,
                "category_id": None,
                "related_item_id": None,
            }
        d = {f: getattr(data, f, None) for f in cls.model_fields}
        d["counterparty_id"] = None
        d["category_id"] = None
        d["related_item_id"] = None
        return d

    class Config:
        from_attributes = True

class TransactionPageOut(BaseModel):
    items: list[TransactionOut]
    next_cursor: str | None = None
    has_more: bool


class TransactionCountsByDirectionOut(BaseModel):
    income: int = 0
    expense: int = 0
    transfer: int = 0


class IdCountOut(BaseModel):
    id: int
    count: int


class TransactionFilterFacetsOut(BaseModel):
    """Счётчики значений фильтров. Каждый список посчитан без собственного фильтра раздела."""

    categories: list[IdCountOut] = []
    items: list[IdCountOut] = []
    counterparties: list[IdCountOut] = []
    plans: list[IdCountOut] = []
    related_items: list[IdCountOut] = []
    transfer_destinations: list[IdCountOut] = []

class TransactionStatusUpdate(BaseModel):
    status: TransactionStatus


class TransactionSplitPartCreate(BaseModel):
    # Сумма части в валюте счёта primary (минорные единицы). В API поле называется amount_rub.
    amount_rub: int = Field(
        ...,
        ge=0,
        validation_alias=AliasChoices(
            "amount_rub", "amount", "amount_primary_minor", "amount_minor"
        ),
    )
    category_id: int | None = None
    comment: str | None = None
    related_item_id: int | None = None
    asset_link_type: AssetLinkType | None = None


class TransactionSplitCreate(BaseModel):
    parts: list[TransactionSplitPartCreate] = Field(..., min_length=1)


class TransactionSplitOut(BaseModel):
    parent: TransactionOut
    parts: list[TransactionOut]


class PlanCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    comment: str | None = None
    direction: PlanDirection = "EXPENSE"
    source: PlanSource = "MANUAL"


class PlanUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    comment: str | None = None
    direction: PlanDirection | None = None


class PlanClosedAtUpdate(BaseModel):
    closing_date: date


class PlanOut(BaseModel):
    id: int
    name: str
    comment: str | None = None
    direction: PlanDirection = "EXPENSE"
    source: PlanSource = "MANUAL"
    photo_url: str | None = None
    photo_updated_at: datetime | None = None
    closed_at: datetime | None = None
    deleted_at: datetime | None = None
    created_at: datetime
    total_count: int = 0
    realized_count: int = 0
    skipped_count: int = 0
    overdue_count: int = 0
    upcoming_count: int = 0
    planned_amount_minor: int = 0
    # Сумма плановых (реализованные + просроченные) — знаменатель «Выполнение».
    due_amount_minor: int = 0
    overdue_amount_minor: int = 0
    upcoming_amount_minor: int = 0
    realized_amount_minor: int = 0
    skipped_amount_minor: int = 0
    currency_code: str = "RUB"
    """Базовая валюта пользователя, в которой отданы суммы плана (legacy-имена *_amount_minor)."""
    first_transaction_date: date | None = None
    last_transaction_date: date | None = None

    class Config:
        from_attributes = True


class PlanAttachTransactions(BaseModel):
    transaction_ids: list[int] = Field(default_factory=list, min_length=1)


class PlanAttachTransactionsOut(BaseModel):
    plan: PlanOut
    attached: int
    transaction_ids: list[int]


class PlanWithTransactionsCreate(BaseModel):
    """Создание плана вместе с пакетом плановых транзакций (для ИИ / batch)."""

    plan: PlanCreate
    transactions: list[TransactionCreate] = Field(default_factory=list)


class PlanWithTransactionsOut(BaseModel):
    plan: PlanOut
    transactions: list[TransactionOut] = Field(default_factory=list)


class RealizePlannedOut(BaseModel):
    planned: TransactionOut
    actual: TransactionOut


class LimitBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    period: LimitPeriod
    category_id: int
    amount_rub: int = Field(ge=0)
    currency_code: str = Field(default="RUB", min_length=3, max_length=3)
    custom_start_date: date | None = None
    custom_end_date: date | None = None

    @field_validator("currency_code", mode="before")
    @classmethod
    def normalize_currency_code(cls, value: object) -> str:
        if value is None or (isinstance(value, str) and not value.strip()):
            return "RUB"
        return str(value).strip().upper()

    @model_validator(mode="after")
    def validate_custom_period(self) -> "LimitBase":
        if self.period == "CUSTOM":
            if self.custom_start_date is None or self.custom_end_date is None:
                raise ValueError(
                    "custom_start_date and custom_end_date are required for CUSTOM period"
                )
            if self.custom_start_date > self.custom_end_date:
                raise ValueError("custom_start_date must be on or before custom_end_date")
        else:
            if self.custom_start_date is not None or self.custom_end_date is not None:
                raise ValueError(
                    "custom_start_date/custom_end_date are only allowed for CUSTOM period"
                )
        return self


class LimitCreate(LimitBase):
    source: EntitySource = "MANUAL"


class LimitOut(LimitBase):
    id: int
    created_at: datetime
    deleted_at: datetime | None
    source: EntitySource = "MANUAL"
    status_reminders_enabled: bool = True
    # Сумма цели/бюджета в базовой валюте пользователя (amount_rub — в currency_code).
    amount_base: int | None = None
    base_currency: str = "RUB"


class GoalRemindersUpdate(BaseModel):
    status_reminders_enabled: bool

    class Config:
        from_attributes = True


# Цели (Goals) — публичный API и схема (алиасы для лимитов)
GoalBase = LimitBase
GoalCreate = LimitCreate
GoalOut = LimitOut


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    parent_id: int | None = None
    scope: CategoryScope
    icon_name: str | None = Field(default=None, max_length=50)
    synonyms: list[str] | None = None
    source: EntitySource | None = None

    @field_validator("synonyms", mode="before")
    @classmethod
    def normalize_category_synonyms(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, list):
            result = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                    if s:
                        if len(s) > 300:
                            raise ValueError("Каждый синоним не должен превышать 300 символов.")
                        result.append(s)
            if len(result) > 50:
                raise ValueError("Не более 50 синонимов.")
            return result
        return []


class CategoryScopeUpdate(BaseModel):
    scope: CategoryScope


class CategoryVisibilityUpdate(BaseModel):
    enabled: bool


class CategoryIconUpdate(BaseModel):
    icon_name: str | None = Field(default=None, max_length=50)


class CategorySynonymsUpdate(BaseModel):
    synonyms: list[str] = Field(default_factory=list)

    @field_validator("synonyms", mode="before")
    @classmethod
    def normalize_synonyms(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, list):
            result = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                    if s:
                        if len(s) > 300:
                            raise ValueError("Каждый синоним не должен превышать 300 символов.")
                        result.append(s)
            if len(result) > 50:
                raise ValueError("Не более 50 синонимов.")
            return result
        return []


class CategorySynonymsAdd(BaseModel):
    add: list[str] = Field(default_factory=list)

    @field_validator("add", mode="before")
    @classmethod
    def normalize_add(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, list):
            result = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                    if s:
                        if len(s) > 300:
                            raise ValueError("Каждый синоним не должен превышать 300 символов.")
                        result.append(s)
            if len(result) > 50:
                raise ValueError("Не более 50 синонимов для добавления.")
            return result
        return []


class CategoryOut(BaseModel):
    id: int
    name: str
    scope: CategoryScope
    icon_name: str | None
    icon_override: str | None = None
    parent_id: int | None
    owner_user_id: int | None
    enabled: bool
    archived_at: datetime | None
    photo_url: str | None = None
    photo_updated_at: datetime | None = None
    children: list["CategoryOut"] = []
    synonyms: list[str] = []
    source: EntitySource = "MANUAL"

    @field_validator("synonyms", mode="before")
    @classmethod
    def ensure_category_synonyms_list(cls, value: object) -> list:
        if value is None:
            return []
        if isinstance(value, list):
            return value
        return []

    class Config:
        from_attributes = True


class CurrencyOut(BaseModel):
    iso_char_code: str
    iso_num_code: str
    nominal: int
    name: str
    eng_name: str

    class Config:
        from_attributes = True


class FxRateOut(BaseModel):
    char_code: str
    nominal: int
    value: float
    rate: float


class MarketInstrumentOut(BaseModel):
    secid: str
    provider: str
    isin: str | None
    short_name: str | None
    name: str | None
    type_code: str | None
    engine: str | None
    market: str | None
    default_board_id: str | None
    currency_code: str | None
    lot_size: int | None
    face_value_cents: int | None
    is_traded: bool | None

    class Config:
        from_attributes = True


class MarketBoardOut(BaseModel):
    board_id: str
    title: str | None
    engine: str | None
    market: str | None
    currency_code: str | None
    is_primary: bool | None


class MarketInstrumentDetailsOut(BaseModel):
    instrument: MarketInstrumentOut
    boards: list[MarketBoardOut]


class MarketPriceOut(BaseModel):
    instrument_id: str
    board_id: str
    price_date: date
    price_time: datetime | None
    price_cents: int | None
    price_percent_bp: int | None
    accint_cents: int | None
    yield_bp: int | None
    currency_code: str | None
    price_usd_cents: int | None = None  # для крипты: цена в центах USD


class BondCouponOut(BaseModel):
    """Одна запись о купонной выплате по облигации (из MOEX bondization)."""
    payment_date: date
    coupon_value_cents: int
    currency_code: str


class DividendOut(BaseModel):
    """Одна запись о планируемой выплате дивидендов по акции (из MOEX dividends)."""
    payment_date: date
    dividend_value_cents: int
    currency_code: str


class FxRatesBatchRequest(BaseModel):
    dates: list[str] = Field(min_length=1)


class BankOut(BaseModel):
    id: int
    name: str
    logo_url: str | None

    class Config:
        from_attributes = True


MAX_SYNONYM_LENGTH = 300
MAX_SYNONYMS_COUNT = 50


class CounterpartyBase(BaseModel):
    entity_type: CounterpartyType
    name: str | None = Field(default=None, max_length=300)
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    is_bank: bool = False
    synonyms: list[str] | None = Field(default=None, max_length=MAX_SYNONYMS_COUNT)

    @field_validator(
        "name",
        "first_name",
        "last_name",
        mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: object) -> object | None:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("synonyms", mode="before")
    @classmethod
    def normalize_synonyms(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, str):
            try:
                value = json.loads(value)
            except Exception:
                return []
        if not isinstance(value, list):
            return []
        result = []
        for item in value:
            if isinstance(item, str):
                s = item.strip()
                if s:
                    if len(s) > MAX_SYNONYM_LENGTH:
                        raise ValueError(
                            f"Каждый синоним не должен превышать {MAX_SYNONYM_LENGTH} символов."
                        )
                    result.append(s)
        if len(result) > MAX_SYNONYMS_COUNT:
            raise ValueError(
                f"Не более {MAX_SYNONYMS_COUNT} синонимов на контрагента."
            )
        return result


class CounterpartyCreate(CounterpartyBase):
    source: EntitySource | None = None


class CounterpartyUpdate(CounterpartyBase):
    pass


class CounterpartyOut(CounterpartyBase):
    id: int
    logo_url: str | None
    photo_url: str | None
    owner_user_id: int | None
    created_at: datetime
    deleted_at: datetime | None
    source: EntitySource = "MANUAL"
    # Effective synonyms for matching/display.
    # For default CPs with a per-user override, synonyms == user_synonyms (full list).
    # Without override, synonyms are base catalog values and user_synonyms is empty.
    user_synonyms: list[str] = Field(default_factory=list)
    has_user_synonyms_override: bool = False

    @field_validator("synonyms", "user_synonyms", mode="before")
    @classmethod
    def ensure_synonyms_list(cls, value: object) -> list[str]:
        """При чтении из ORM гарантировать список (на случай None или строки из БД)."""
        if value is None:
            return []
        if isinstance(value, str):
            try:
                parsed = json.loads(value)
                return parsed if isinstance(parsed, list) else []
            except Exception:
                return []
        if isinstance(value, list):
            return value
        return []

    class Config:
        from_attributes = True


class CounterpartySynonymsUpdate(BaseModel):
    synonyms: list[str] = Field(default_factory=list)

    @field_validator("synonyms", mode="before")
    @classmethod
    def normalize_synonyms(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, list):
            result = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                    if s:
                        if len(s) > MAX_SYNONYM_LENGTH:
                            raise ValueError(
                                f"Каждый синоним не должен превышать {MAX_SYNONYM_LENGTH} символов."
                            )
                        result.append(s)
            if len(result) > MAX_SYNONYMS_COUNT:
                raise ValueError(
                    f"Не более {MAX_SYNONYMS_COUNT} синонимов на контрагента."
                )
            return result
        return []


class CounterpartySynonymsAdd(BaseModel):
    add: list[str] = Field(default_factory=list)

    @field_validator("add", mode="before")
    @classmethod
    def normalize_add(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, list):
            result = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                    if s:
                        if len(s) > MAX_SYNONYM_LENGTH:
                            raise ValueError(
                                f"Каждый синоним не должен превышать {MAX_SYNONYM_LENGTH} символов."
                            )
                        result.append(s)
            if len(result) > MAX_SYNONYMS_COUNT:
                raise ValueError(
                    f"Не более {MAX_SYNONYMS_COUNT} синонимов для добавления."
                )
            return result
        return []


class DashboardCashflowMonthOut(BaseModel):
    month: str
    rub_cents: int


class DashboardCashflowCategoryOut(BaseModel):
    category_id: int | None = None
    name: str
    rub_cents: int
    """Факт по категории за период."""
    planned_rub_cents: int = 0
    """Открытые PLANNED по категории в прогнозе периода: в периоде и просроченные (FIN-242)."""
    overdue_planned_rub_cents: int = 0
    """Из них просроченные открытые PLANNED (дата раньше сегодня в выбранном поясе)."""
    months: list[DashboardCashflowMonthOut] = []


class DashboardCashflowDirectionOut(BaseModel):
    total_rub_cents: int
    categories: list[DashboardCashflowCategoryOut]


class DashboardCashflowOut(BaseModel):
    """Доходы и расходы за период в базовой валюте пользователя, по верхним категориям."""

    base_currency: str = "RUB"
    income: DashboardCashflowDirectionOut
    expense: DashboardCashflowDirectionOut
    """Факт за период: только ACTUAL (реализованные PLANNED не входят)."""
    planned_income_rub_cents: int = 0
    """Открытые PLANNED доходы в прогнозе периода: в периоде и просроченные (FIN-242)."""
    planned_expense_rub_cents: int = 0
    """Открытые PLANNED расходы в прогнозе периода: в периоде и просроченные (FIN-242)."""
    overdue_planned_income_rub_cents: int = 0
    """Из них просроченные открытые PLANNED доходы (дата раньше сегодня в выбранном поясе)."""
    overdue_planned_expense_rub_cents: int = 0
    """Из них просроченные открытые PLANNED расходы (дата раньше сегодня в выбранном поясе)."""
    projected_income_rub_cents: int = 0
    """Итог доходов за период: факт + открытый план."""
    projected_expense_rub_cents: int = 0
    """Итог расходов за период: факт + открытый план."""


class PlannedDueItemOut(BaseModel):
    """Короткая строка для виджета «плановые / просроченные» на дашборде."""

    id: int
    direction: TransactionDirection
    amount_primary_minor: int
    transaction_date: datetime
    timezone: str
    category_id: int | None = None
    comment: str | None = None
    currency_code: str = "RUB"


class PlannedDueSummaryOut(BaseModel):
    """Сегодняшние и просроченные открытые PLANNED без полного dashboard-feed."""

    today: list[PlannedDueItemOut]
    today_total: int
    overdue: list[PlannedDueItemOut]
    overdue_total: int


class GoalProgressPeriodOut(BaseModel):
    start_date: date
    end_date: date
    # Факт в базовой валюте пользователя (legacy-имя поля).
    rub_cents: int
    # Факт в валюте бюджета.
    amount_cents: int = 0


class GoalProgressOut(BaseModel):
    goal_id: int
    # Валюта, в которой создан бюджет.
    currency_code: str = "RUB"
    base_currency: str = "RUB"
    # Факт в базовой валюте пользователя (legacy-имя поля).
    rub_cents: int
    # Факт в валюте бюджета.
    amount_cents: int = 0
    history: list[GoalProgressPeriodOut] = []


class GoalHistoryPeriodOut(BaseModel):
    start_date: date
    end_date: date
    # Лимит, который действовал в этом периоде, в базовой валюте (legacy-имя поля).
    plan_rub: int
    # Лимит в валюте бюджета.
    plan_amount: int = 0
    # Факт по категории за период, в базовой валюте (legacy-имя поля).
    rub_cents: int
    # Факт по категории за период, в валюте бюджета.
    amount_cents: int = 0
    is_current: bool = False


class GoalHistoryOut(BaseModel):
    goal_id: int
    currency_code: str = "RUB"
    base_currency: str = "RUB"
    periods: list[GoalHistoryPeriodOut] = []


PlanSnapshotReason = Literal["period_start", "on_change", "manual"]
PlanSnapshotPeriodType = Literal["WEEKLY", "MONTHLY", "YEARLY"]
PlanSnapshotSection = Literal["plans", "planned_transactions", "budgets"]


class PlanSnapshotSummaryOut(BaseModel):
    plans_count: int = 0
    planned_count: int = 0
    planned_amount_by_currency: dict[str, int] = Field(default_factory=dict)
    budgets_count: int = 0
    budgets_target_rub: int = 0


class PlanSnapshotListItemOut(BaseModel):
    id: int
    as_of: datetime
    reason: PlanSnapshotReason
    period_type: PlanSnapshotPeriodType | None = None
    period_key: str | None = None
    label: str | None = None
    comment: str | None = None
    created_at: datetime
    summary: PlanSnapshotSummaryOut
    content_hash: str


class PlanSnapshotOut(PlanSnapshotListItemOut):
    payload: dict[str, Any]


class PlanSnapshotCreate(BaseModel):
    label: str | None = Field(default=None, max_length=200)
    comment: str | None = None


class PlanSnapshotUpdate(BaseModel):
    label: str | None = Field(default=None, max_length=200)
    comment: str | None = None


class PlanSnapshotImportItem(BaseModel):
    as_of: datetime
    reason: PlanSnapshotReason
    period_type: PlanSnapshotPeriodType | None = None
    period_key: str | None = None
    label: str | None = Field(default=None, max_length=200)
    comment: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_period_fields(self) -> "PlanSnapshotImportItem":
        if self.reason == "period_start":
            if self.period_type is None or self.period_key is None:
                raise ValueError(
                    "period_type and period_key are required for period_start snapshots"
                )
        elif self.period_type is not None or self.period_key is not None:
            raise ValueError(
                "period_type and period_key are only allowed for period_start snapshots"
            )
        return self


class PlanSnapshotImportIn(BaseModel):
    snapshots: list[PlanSnapshotImportItem] = Field(default_factory=list, max_length=5000)


class PlanSnapshotImportOut(BaseModel):
    imported: int = 0
    skipped: int = 0


class PlanSnapshotCompareCurrencyAmount(BaseModel):
    currency: str
    planned_minor: int = 0
    actual_minor: int = 0
    delta_minor: int = 0


class PlanSnapshotComparePlansSection(BaseModel):
    plans_count: int = 0
    planned_count: int = 0
    planned_amount_by_currency: dict[str, int] = Field(default_factory=dict)
    actual_amount_by_currency: dict[str, int] = Field(default_factory=dict)
    realized_planned_count: int = 0
    unrealized_planned_count: int = 0
    amounts: list[PlanSnapshotCompareCurrencyAmount] = Field(default_factory=list)
    planned_transactions: list[dict[str, Any]] = Field(default_factory=list)
    realizing_actuals: list[dict[str, Any]] = Field(default_factory=list)


class PlanSnapshotCompareBudgetsSection(BaseModel):
    budgets_count: int = 0
    budgets_target_rub: int = 0
    budgets_actual_rub: int = 0
    delta_rub: int = 0
    items: list[dict[str, Any]] = Field(default_factory=list)


class PlanSnapshotCompareOut(BaseModel):
    snapshot: PlanSnapshotListItemOut
    period_type: PlanSnapshotPeriodType
    period_key: str
    start_date: date
    end_date: date
    base_currency: str = "RUB"
    sections: dict[str, Any]


PlanSnapshotDiffChangeKind = Literal["added", "removed", "changed"]


class PlanSnapshotDiffFieldChange(BaseModel):
    field: str
    from_value: Any = None
    to_value: Any = None


class PlanSnapshotDiffItem(BaseModel):
    kind: PlanSnapshotDiffChangeKind
    id: int
    from_entity: dict[str, Any] | None = None
    to_entity: dict[str, Any] | None = None
    changes: list[PlanSnapshotDiffFieldChange] = Field(default_factory=list)


class PlanSnapshotDiffSection(BaseModel):
    added_count: int = 0
    removed_count: int = 0
    changed_count: int = 0
    items: list[PlanSnapshotDiffItem] = Field(default_factory=list)


class PlanSnapshotDiffSummary(BaseModel):
    plans_count_delta: int = 0
    planned_count_delta: int = 0
    planned_amount_delta_by_currency: dict[str, int] = Field(default_factory=dict)
    budgets_count_delta: int = 0
    budgets_target_rub_delta: int = 0
    total_changes: int = 0


class PlanSnapshotDiffPlanRef(BaseModel):
    """Справочник плана из payload срезов — чтобы в дельте показывать имя, а не id."""

    name: str
    direction: str = "EXPENSE"


class PlanSnapshotDiffOut(BaseModel):
    """Дельта между двумя срезами: только отличия (to − from)."""

    from_snapshot: PlanSnapshotListItemOut
    to_snapshot: PlanSnapshotListItemOut
    identical: bool = False
    summary: PlanSnapshotDiffSummary
    sections: dict[str, PlanSnapshotDiffSection] = Field(default_factory=dict)
    # id плана → имя/направление из обоих срезов (в т.ч. для неизменённых планов).
    plans_by_id: dict[str, PlanSnapshotDiffPlanRef] = Field(default_factory=dict)


class PlanFactDirectionTotals(BaseModel):
    planned_rub: int = 0
    actual_rub: int = 0
    delta_rub: int = 0


class PlanFactTimelineBucket(BaseModel):
    key: str
    label: str
    planned_rub: int = 0
    actual_rub: int = 0


class PlanFactPaymentsSection(BaseModel):
    income: PlanFactDirectionTotals
    expense: PlanFactDirectionTotals
    timeline: list[PlanFactTimelineBucket] = Field(default_factory=list)


class PlanFactBudgetItem(BaseModel):
    id: int
    name: str
    period: str
    category_id: int
    target_rub: int
    actual_rub: int
    delta_rub: int


class PlanFactBudgetsSection(BaseModel):
    budgets_count: int = 0
    budgets_target_rub: int = 0
    budgets_actual_rub: int = 0
    delta_rub: int = 0
    items: list[PlanFactBudgetItem] = Field(default_factory=list)


class PlanFactLiveCompareOut(BaseModel):
    """Сравнение плана (текущего или из снапшота) с фактом за период."""

    granularity: PlanSnapshotPeriodType
    start_date: date
    end_date: date
    base_currency: str = "RUB"
    snapshot_id: int | None = None
    snapshot_as_of: datetime | None = None
    snapshot_label: str | None = None
    payments: PlanFactPaymentsSection
    budgets: PlanFactBudgetsSection


class PlanFactTableRow(BaseModel):
    category_id: int
    category_name: str
    direction: Literal["INCOME", "EXPENSE"]
    planned_rub: int = 0
    budget_rub: int = 0
    month_budget_remaining_rub: int | None = None
    year_budget_remaining_rub: int | None = None
    fact_rub: int = 0
    children: list["PlanFactTableRow"] = Field(default_factory=list)


PlanFactTableRow.model_rebuild()


class PlanFactTableOut(BaseModel):
    period_type: PlanSnapshotPeriodType
    period_key: str
    start_date: date
    end_date: date
    base_currency: str = "RUB"
    snapshot_id: int | None = None
    snapshot_as_of: datetime | None = None
    snapshot_label: str | None = None
    show_month_remainder: bool = False
    show_year_remainder: bool = False
    rows: list[PlanFactTableRow] = Field(default_factory=list)
    totals: PlanFactTableRow


class CategoryPlanFactCategoryOut(BaseModel):
    id: int
    name: str
    scope: str
    direction: Literal["INCOME", "EXPENSE"]


class CategoryPlanFactPlannedSummaryOut(BaseModel):
    scheduled_count: int = 0
    scheduled_amount_rub: int = 0
    realized_count: int = 0
    realized_planned_amount_rub: int = 0
    realized_actual_amount_rub: int = 0
    skipped_count: int = 0
    skipped_amount_rub: int = 0
    overdue_in_period_count: int = 0
    overdue_in_period_amount_rub: int = 0
    upcoming_count: int = 0
    upcoming_amount_rub: int = 0
    overdue_total_count: int = 0
    overdue_total_amount_rub: int = 0
    overdue_before_period_count: int = 0
    overdue_before_period_amount_rub: int = 0


class CategoryPlanFactActualSummaryOut(BaseModel):
    total_count: int = 0
    total_amount_rub: int = 0
    linked_count: int = 0
    linked_amount_rub: int = 0
    linked_to_period_planned_count: int = 0
    linked_to_period_planned_amount_rub: int = 0
    linked_to_overdue_planned_count: int = 0
    linked_to_overdue_planned_amount_rub: int = 0
    linked_to_other_planned_count: int = 0
    linked_to_other_planned_amount_rub: int = 0
    linked_late_count: int = 0
    linked_late_amount_rub: int = 0
    unlinked_count: int = 0
    unlinked_amount_rub: int = 0


class CategoryPlanFactBudgetItemOut(BaseModel):
    id: int
    name: str
    period: str
    category_id: int
    category_name: str
    is_longer_period: bool = False
    period_start: date
    period_end: date
    target_rub: int = 0
    actual_rub: int = 0
    remaining_rub: int = 0
    excess_rub: int = 0
    execution_percent: float = 0.0


class CategoryPlanFactBudgetsOut(BaseModel):
    period_budgets: list[CategoryPlanFactBudgetItemOut] = Field(default_factory=list)
    longer_budgets: list[CategoryPlanFactBudgetItemOut] = Field(default_factory=list)


class CategoryPlanFactPlannedItemOut(BaseModel):
    id: int
    planned_date: date
    amount_rub: int = 0
    category_id: int | None = None
    category_name: str | None = None
    comment: str | None = None
    status: str
    state: Literal["realized", "skipped", "overdue", "upcoming"]
    in_selected_period: bool = False
    linked_actual_id: int | None = None
    linked_actual_date: date | None = None
    linked_actual_amount_rub: int | None = None


class CategoryPlanFactActualItemOut(BaseModel):
    id: int
    actual_date: date
    amount_rub: int = 0
    category_id: int | None = None
    category_name: str | None = None
    comment: str | None = None
    link_kind: Literal["period", "overdue", "future", "unlinked"]
    linked_planned_id: int | None = None
    linked_planned_date: date | None = None
    linked_planned_amount_rub: int | None = None
    is_late: bool = False


class CategoryPlanFactOut(BaseModel):
    category: CategoryPlanFactCategoryOut
    period_type: PlanSnapshotPeriodType
    period_key: str
    start_date: date
    end_date: date
    fact_end_date: date
    today: date
    base_currency: str = "RUB"
    planned: CategoryPlanFactPlannedSummaryOut
    actual: CategoryPlanFactActualSummaryOut
    budgets: CategoryPlanFactBudgetsOut
    planned_items: list[CategoryPlanFactPlannedItemOut] = Field(default_factory=list)
    overdue_items: list[CategoryPlanFactPlannedItemOut] = Field(default_factory=list)
    actual_items: list[CategoryPlanFactActualItemOut] = Field(default_factory=list)


class CounterpartyPageOut(BaseModel):
    items: list[CounterpartyOut]
    next_cursor: str | None = None
    has_more: bool


class ReceiptRecognizeOut(BaseModel):
    """Результат распознавания чека (OCR): ИНН, дата, сумма, сырой текст и контрагент при совпадении."""

    inn: str | None = None
    transaction_date: str | None = None  # YYYY-MM-DD
    amount_rub: int | None = None  # в копейках
    raw_text: str | None = None
    counterparty: CounterpartyOut | None = None
