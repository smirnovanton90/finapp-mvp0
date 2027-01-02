import { getSession, signOut } from "next-auth/react";
import {
  readStoredCategories,
  readStoredCategoriesEtag,
  writeStoredCategories,
  writeStoredCategoriesEtag,
} from "@/lib/categories";
import {
  getFreshReferenceCache,
  invalidateReferenceCache,
  peekReferenceCache,
  referenceCacheKey,
  REFERENCE_STALE_MS,
  setReferenceCache,
  withReferenceInflight,
} from "@/lib/reference-data-cache";

export { invalidateReferenceCache } from "@/lib/reference-data-cache";

export type ItemKind = "ASSET" | "LIABILITY";
export type PrimaryValueKind = "BALANCE" | "ACQUISITION" | "INVESTED" | "MARKET";
export type ActualizationFrequency =
  | "DAILY"
  | "WEEKLY"
  | "MONTHLY"
  | "SEMIANNUAL"
  | "YEARLY"
  | "NEVER";
export type CardKind = "DEBIT" | "CREDIT";
export type ItemHistoryStatus = "NEW" | "HISTORICAL";
/** Происхождение сущности: UI, ассистент/MCP или импорт. */
export type EntitySource = "MANUAL" | "AI" | "IMPORTED";
export type AssetLinkType =
  | "ASSET_PURCHASE"
  | "ASSET_INVESTMENT"
  | "ASSET_EXPENSE"
  | "ASSET_SALE"
  | "ASSET_INCOME";
export type PlanSource = "AI" | "MANUAL";

/** @deprecated */
export type RepaymentType = "ANNUITY" | "DIFFERENTIATED";
/** @deprecated */
export type PaymentAmountKind = "TOTAL" | "PRINCIPAL";

export type LinkedBrokerageAccountOut = {
  account_name: string;
  bank_name: string | null;
  bank_counterparty_id?: number | null;
};

export type ItemOut = {
  id: number;
  kind: ItemKind;
  type_code: string;
  name: string;
  synonyms: string[];
  currency_code: string;
  counterparty_id: number | null;
  open_date: string;
  opening_counterparty_item_id: number | null;
  account_last7: string | null;
  contract_number: string | null;
  card_last4: string | null;
  card_account_id: number | null;
  card_kind: CardKind | null;
  credit_limit: number | null;
  deposit_term_days: number | null;
  deposit_end_date: string | null;
  interest_rate: number | null;
  interest_payout_order: "END_OF_TERM" | "MONTHLY" | null;
  interest_capitalization: boolean | null;
  interest_payout_account_id: number | null;
  instrument_id: string | null;
  instrument_board_id: string | null;
  position_lots: number | null;
  lot_size: number | null;
  face_value_cents: number | null;
  quantity_units: number | null;
  /** Начальный остаток в валюте актива (минорные единицы: копейки/центы). */
  initial_balance_minor: number;
  current_value_rub: number;
  /** Текущее сальдо в валюте актива (минорные единицы). Заполняется в list/get. */
  balance_currency_cents?: number | null;
  /** Текущее сальдо в рублях (копейки). Заполняется в list/get. */
  balance_rub_cents?: number | null;
  /** Базовая валюта пользователя, в которой API вернул агрегаты. */
  base_currency?: string;
  start_date: string;
  history_status: ItemHistoryStatus;
  created_at: string;
  closed_at: string | null;
  archived_at: string | null;
  /** MANUAL | AI | IMPORTED — происхождение записи. */
  source?: EntitySource;
  photo_url: string | null;
  photo_updated_at: string | null;
  actualization_frequency?: ActualizationFrequency;
  last_actualized_at?: string | null;
  /** Пора ли актуализировать актив по частоте и действующим правилам. */
  actualization_due?: boolean;
  primary_value_kind?: PrimaryValueKind | null;
  /** Последняя рыночная стоимость (копейки), для primary_value_kind=MARKET. Заполняется API в list/get. */
  latest_market_value_rub?: number | null;
  /** Рыночная стоимость в валюте актива (центы), когда валюта не RUB. Слева на карточке. */
  latest_market_value_currency_cents?: number | null;
  /** Стоимость приобретения в валюте актива (копейки для RUB, центы для иностранной валюты). Заполняется при маппинге из API (acquisition_rub). */
  acquisitionCents?: number | null;
  /** Сохранённая стоимость приобретения исторического актива (копейки), для экспорта/восстановления. */
  initial_acquisition_rub?: number | null;
  /** Стоимость вложенных средств в валюте актива (копейки для RUB, центы для иностранной валюты). Заполняется при маппинге из API (invested_rub). */
  investedCents?: number | null;
  /** Сделки при открытии (MOEX), для отображения при редактировании. */
  opening_deals?: { quantity_lots: number; price_cents: number }[] | null;
  /** Позиции с broker_position_links: брокерский счёт и банк. */
  linked_brokerage_accounts?: LinkedBrokerageAccountOut[];
};

export type ItemMarketValueOut = {
  id: number;
  item_id: number;
  value_date: string;
  value_rub: number;
  /** Value in asset currency (kopecks/cents) when stored. */
  value_currency_cents?: number | null;
  created_at: string;
};

export type ItemMarketValueCreate = {
  value_date: string;
  /** Legacy: value in RUB kopecks. Prefer value_currency_cents for value in asset currency. */
  value_rub?: number;
  /** Value in asset currency (kopecks/cents). Preferred when item has a currency. */
  value_currency_cents?: number;
};

/**
 * Стоимости актива (поля совпадают с API).
 * Баланс: balance_currency_cents (в валюте актива), balance_rub_cents (в рублях).
 * acquisition_rub, invested_rub, market_rub — в валюте актива (копейки/центы).
 * income_rub, expense_rub — рублёвый эквивалент по курсу на дату каждой транзакции.
 */
export type ItemCostsOut = {
  balance_currency_cents: number;
  balance_rub_cents: number;
  balance_rub: number;
  acquisition_rub: number;
  invested_rub: number;
  /** Рыночная стоимость в валюте актива (копейки/центы), если приходит с API. */
  market?: number | null;
  market_rub: number | null;
  market_value_rub?: number | null;
  income_rub: number;
  expense_rub: number;
};

/**
 * Точка истории стоимостей актива.
 * Поля balance, acquisition, invested, market — значения в валюте актива (рубли в копейках или иностранная валюта в центах).
 */
export type ItemCostHistoryPoint = {
  date: string;
  /** Балансовая стоимость в валюте актива (копейки/центы). */
  balance: number;
  /** Стоимость приобретения в валюте актива (копейки/центы). */
  acquisition: number;
  /** Стоимость вложенных средств в валюте актива (копейки/центы). */
  invested: number;
  /** Рыночная стоимость в валюте актива (копейки/центы). */
  market: number | null;
  /** Количество единиц на дату (для графика рыночной стоимости, MOEX) */
  market_quantity_units?: number | null;
  /** Цена за единицу на дату, копейки (для графика рыночной стоимости, MOEX) */
  market_price_rub?: number | null;
};

export type ItemCostHistoryOut = {
  points: ItemCostHistoryPoint[];
};

export type CheckpointStatus = "OK" | "MISMATCH";
export type CheckpointSource = "MANUAL" | "IMPORTED" | "AI";

export function checkpointSourceLabel(source: CheckpointSource | string | null | undefined): string {
  const s = (source || "MANUAL").toUpperCase();
  if (s === "IMPORTED") return "Импортированная";
  if (s === "AI") return "Финатик";
  return "Ручная";
}

export type BalanceCheckpointOut = {
  id: number;
  checkpoint_at: string;
  timezone?: string | null;
  stated_balance_cents: number;
  computed_balance_cents: number;
  status: CheckpointStatus;
  source: CheckpointSource;
};

export type BalanceCheckpointCreate = {
  checkpoint_at: string;
  timezone?: string | null;
  stated_balance_cents: number;
  source?: CheckpointSource | null;
};

export type BalanceCheckpointUpdate = {
  checkpoint_at?: string | null;
  timezone?: string | null;
  stated_balance_cents?: number | null;
  source?: CheckpointSource | null;
};

export type BalanceAtOut = {
  computed_balance_cents: number;
};

export type BalanceCheckpointWithItemOut = BalanceCheckpointOut & {
  item_id: number;
  item_name: string;
};

export type ItemCreate = {
  kind: ItemKind;
  type_code: string;
  name: string;
  currency_code: string;
  counterparty_id?: number | null;
  open_date: string;
  opening_counterparty_item_id?: number | null;
  account_last7?: string | null;
  contract_number?: string | null;
  card_last4?: string | null;
  card_account_id?: number | null;
  card_kind?: CardKind | null;
  credit_limit?: number | null;
  deposit_term_days?: number | null;
  interest_rate?: number | null;
  interest_payout_order?: "END_OF_TERM" | "MONTHLY" | null;
  interest_capitalization?: boolean | null;
  interest_payout_account_id?: number | null;
  instrument_id?: string | null;
  instrument_board_id?: string | null;
  position_lots?: number | null;
  quantity_units?: number | null;
  opening_price_cents?: number | null;
  /** Сделки при открытии (MOEX): список { quantity_lots, price_cents }. Если задан, position_lots и сумма считаются из него. */
  opening_deals?: { quantity_lots: number; price_cents: number }[] | null;
  /** НКД при покупке облигации (копейки). Обязательно для type_code bonds при создании/редактировании с открытием. */
  opening_accint_minor?: number | null;
  commission_enabled?: boolean | null;
  commission_amount_rub?: number | null;
  commission_payment_item_id?: number | null;
  /** Начальный остаток в валюте актива (минорные единицы: копейки/центы). */
  initial_balance_minor: number;
  synonyms?: string[];
  primary_value_kind?: PrimaryValueKind | null;
  /** Стоимость приобретения для исторического актива с primary_value_kind=MARKET (копейки). */
  acquisition_value_rub?: number | null;
  actualization_frequency?: ActualizationFrequency | null;
  /** Происхождение записи при восстановлении из бэкапа. */
  source?: EntitySource | null;
};

export type BankOut = {
  id: number;
  name: string;
  logo_url: string | null;
};

export type CounterpartyType = "LEGAL" | "PERSON";
export type OnboardingDeviceType = "WEB" | "MOBILE";
export type OnboardingStatus =
  | "PENDING"
  | "POSTPONED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "SKIPPED";

export type CounterpartyOut = {
  id: number;
  entity_type: CounterpartyType;
  name: string;
  first_name: string | null;
  last_name: string | null;
  is_bank: boolean;
  /** Effective synonyms for matching (base + personal for defaults). */
  synonyms: string[];
  /** Personal synonyms only (editable for default counterparties). */
  user_synonyms?: string[];
  /** Есть ли персональный override синонимов системного контрагента (в т.ч. пустой список). */
  has_user_synonyms_override?: boolean;
  logo_url: string | null;
  photo_url: string | null;
  owner_user_id: number | null;
  created_at: string;
  deleted_at: string | null;
  /** MANUAL | AI | IMPORTED — происхождение записи. */
  source?: EntitySource;
};

export type CounterpartyPageOut = {
  items: CounterpartyOut[];
  next_cursor: string | null;
  has_more: boolean;
};

export type OnboardingStateOut = {
  device_type: OnboardingDeviceType;
  status: OnboardingStatus;
};

export type OnboardingStateUpdate = {
  device_type: OnboardingDeviceType;
  status: OnboardingStatus;
};

export type CounterpartyCreate = {
  entity_type: CounterpartyType;
  name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  is_bank?: boolean;
  synonyms?: string[];
  source?: EntitySource | null;
};

export type CounterpartyUpdate = CounterpartyCreate;

export type CurrencyOut = {
  iso_char_code: string;
  iso_num_code: string;
  nominal: number;
  name: string;
  eng_name: string;
};

export type FxRateOut = {
  char_code: string;
  nominal: number;
  value: number;
  rate: number;
};

export type MarketInstrumentOut = {
  secid: string;
  provider: string;
  isin: string | null;
  short_name: string | null;
  name: string | null;
  type_code: string | null;
  engine: string | null;
  market: string | null;
  default_board_id: string | null;
  currency_code: string | null;
  lot_size: number | null;
  face_value_cents: number | null;
  is_traded: boolean | null;
};

export type MarketBoardOut = {
  board_id: string;
  title: string | null;
  engine: string | null;
  market: string | null;
  currency_code: string | null;
  is_primary: boolean | null;
};

export type MarketInstrumentDetailsOut = {
  instrument: MarketInstrumentOut;
  boards: MarketBoardOut[];
};

export type MarketPriceOut = {
  instrument_id: string;
  board_id: string;
  price_date: string;
  price_time: string | null;
  price_cents: number | null;
  price_percent_bp: number | null;
  accint_cents: number | null;
  yield_bp: number | null;
  currency_code: string | null;
  price_usd_cents?: number | null;
};

export type BondCouponOut = {
  payment_date: string;
  coupon_value_cents: number;
  currency_code: string;
};

export type DividendOut = {
  payment_date: string;
  dividend_value_cents: number;
  currency_code: string;
};

export type CategoryScope = "INCOME" | "EXPENSE" | "BOTH";

export type CategoryNode = {
  id: number;
  name: string;
  scope: CategoryScope;
  icon_name?: string | null;
  /** Персональный override иконки для системной категории. */
  icon_override?: string | null;
  parent_id?: number | null;
  owner_user_id?: number | null;
  enabled?: boolean;
  archived_at?: string | null;
  photo_url?: string | null;
  photo_updated_at?: string | null;
  children?: CategoryNode[];
  synonyms?: string[];
  /** MANUAL | AI | IMPORTED — происхождение записи. */
  source?: EntitySource;
};

export type CategoryCreate = {
  name: string;
  parent_id?: number | null;
  scope: CategoryScope;
  icon_name?: string | null;
  synonyms?: string[];
  source?: EntitySource | null;
};

export type TransactionDirection = "INCOME" | "EXPENSE" | "TRANSFER";
export type TransactionType = "ACTUAL" | "PLANNED";
export type TransactionStatus =
  | "CONFIRMED"
  | "UNCONFIRMED"
  | "REALIZED"
  | "SKIPPED";
export type TransactionSource =
  | "AUTO_ITEM_OPENING"
  | "AUTO_ITEM_CLOSING"
  | "AUTO_ITEM_COMMISSION"
  | "MANUAL"
  | "TBANK_IMPORT"
  | "AI_MCP_IMPORT";
export type TransactionOut = {
  id: number;

  transaction_date: string; // YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  timezone?: string | null;
  primary_item_id: number;
  primary_card_item_id: number | null;
  counterparty_item_id: number | null;
  counterparty_card_item_id: number | null;
  counterparty_id: number | null;
  plan_id: number | null;
  plan_name: string | null;
  realizes_planned_id: number | null;
  /** Для PLANNED: id фактической, которая реализует эту плановую. */
  realizing_actual_id?: number | null;

  /** Сумма в валюте primary-счёта: рубли в копейках или иностранная валюта в центах; для related_item — в валюте актива. */
  amount: number;
  amount_counterparty: number | null;
  primary_quantity_lots: number | null;
  counterparty_quantity_lots: number | null;
  primary_quantity_units: number | null;
  counterparty_quantity_units: number | null;
  direction: TransactionDirection;
  transaction_type: TransactionType;
  status: TransactionStatus;
  balance_applied?: boolean;

  category_id: number | null;

  comment: string | null;

  created_at: string;
  deleted_at: string | null;
  related_item_id?: number | null;
  asset_link_type?: AssetLinkType | null;
  source?: TransactionSource | null;
  parent_transaction_id: number | null;
  is_split_parent: boolean;
};

export type UserMeOut = {
  id: number;
  login: string | null;
  email: string | null;
  email_verified?: boolean;
  email_source?: string | null;
  has_password?: boolean;
  yandex_linked?: boolean;
  vk_linked?: boolean;
  name: string | null;
  first_name: string | null;
  birth_date: string | null;
  photo_url: string | null;
  accounting_start_date: string | null;
  timezone?: string;
  timezone_auto?: boolean;
  timezone_detected?: string | null;
  base_currency?: string;
};

export type UserProfileUpdate = {
  first_name?: string | null;
  birth_date?: string | null;
  timezone?: string | null;
  timezone_auto?: boolean | null;
  timezone_detected?: string | null;
  base_currency?: string | null;
};

export type AccountingStartDateUpdate = {
  accounting_start_date: string;
};

export type TransactionPageOut = {
  items: TransactionOut[];
  next_cursor: string | null;
  has_more: boolean;
};

export type TransactionCountsByDirectionOut = {
  income: number;
  expense: number;
  transfer: number;
};

export type FetchTransactionsPageParams = {
  limit?: number;
  cursor?: string | null;
  include_deleted?: boolean;
  deleted_only?: boolean;
  date_from?: string;
  date_to?: string;
  status?: TransactionStatus[];
  direction?: TransactionDirection[];
  transaction_type?: TransactionType[];
  /** Exact transaction ids (deep-link / AI chat filter). */
  ids?: number[];
  item_ids?: number[];
  card_item_ids?: number[];
  currency_item_ids?: number[];
  category_ids?: number[];
  counterparty_ids?: number[];
  counterparty_missing?: boolean;
  plan_ids?: number[];
  plan_missing?: boolean;
  comment_query?: string;
  /** Full search across comment, counterparties, items, categories, amounts. */
  search_query?: string;
  related_item_ids?: number[];
  transfer_destination_item_ids?: number[];
  /** Поток операций карточки актива: доходы/расходы или вложения. */
  asset_flow_item_id?: number;
  asset_flow?: "income_expense" | "income" | "expense" | "investment";
  /** Части сплита: parent_transaction_id IN (...). */
  parent_transaction_ids?: number[];
  /** Фактические, которые реализуют плановые: realizes_planned_id IN (...). */
  realizes_planned_ids?: number[];
  /** Только без связи план↔факт (ACTUAL без realizes_planned_id; PLANNED без реализующей ACTUAL). */
  realize_link_missing?: boolean;
  /** Только со связью план↔факт. */
  realize_link_present?: boolean;
  /** Открытые плановые: overdue — дата раньше due_as_of, not_overdue — в этот день и позже. */
  due_state?: "overdue" | "not_overdue";
  /** Сегодня пользователя (YYYY-MM-DD) для due_state. */
  due_as_of?: string;
  /** mine — вручную, finatik — создано Финатиком. */
  source?: ("mine" | "finatik")[];
  min_amount?: number;
  max_amount?: number;
};

export type PlanDirection = "INCOME" | "EXPENSE";

export type PlanCreate = {
  name: string;
  comment?: string | null;
  direction?: PlanDirection;
  source?: PlanSource;
};

export type PlanUpdate = {
  name?: string | null;
  comment?: string | null;
  direction?: PlanDirection | null;
};

export type PlanOut = {
  id: number;
  name: string;
  comment: string | null;
  direction: PlanDirection;
  source: PlanSource;
  photo_url: string | null;
  photo_updated_at: string | null;
  closed_at: string | null;
  deleted_at: string | null;
  created_at: string;
  total_count: number;
  realized_count: number;
  skipped_count?: number;
  overdue_count: number;
  upcoming_count: number;
  planned_amount_minor: number;
  /** Сумма плановых реализованных + просроченных (знаменатель «Выполнение»). */
  due_amount_minor: number;
  /** Сумма плановых просроченных. */
  overdue_amount_minor: number;
  /** Сумма плановых предстоящих. */
  upcoming_amount_minor: number;
  realized_amount_minor: number;
  /** Сумма плановых, закрытых без факта (SKIPPED). */
  skipped_amount_minor?: number;
  /** Базовая валюта пользователя, в которой отданы суммы плана. */
  currency_code?: string;
  /** ISO date (YYYY-MM-DD) самой ранней транзакции плана. */
  first_transaction_date: string | null;
  /** ISO date (YYYY-MM-DD) самой поздней транзакции плана. */
  last_transaction_date: string | null;
};

export type PlanWithTransactionsOut = {
  plan: PlanOut;
  transactions: TransactionOut[];
};

export type RealizePlannedOut = {
  planned: TransactionOut;
  actual: TransactionOut;
};

export type BudgetPeriod = "MONTHLY" | "WEEKLY" | "YEARLY" | "CUSTOM";
/** @deprecated используйте BudgetPeriod */
export type GoalPeriod = BudgetPeriod;

export type BudgetOut = {
  id: number;
  name: string;
  period: BudgetPeriod;
  custom_start_date: string | null;
  custom_end_date: string | null;
  category_id: number;
  /** Сумма бюджета в валюте бюджета (минорные единицы). */
  amount: number;
  /** Исходная сумма бюджета в его валюте (минорные единицы), как хранится на бэкенде. */
  amount_rub?: number;
  /** Сумма бюджета в базовой валюте пользователя (минорные единицы). */
  amount_base?: number;
  /** Валюта, в которой создан и хранится бюджет. */
  currency_code?: string;
  /** Базовая валюта отображения. */
  base_currency?: string;
  created_at: string;
  deleted_at: string | null;
  /** MANUAL | AI | IMPORTED — происхождение записи. */
  source?: EntitySource;
  status_reminders_enabled?: boolean;
};
/** @deprecated используйте BudgetOut */
export type GoalOut = BudgetOut;

export type BudgetCreate = {
  name: string;
  period: BudgetPeriod;
  custom_start_date?: string | null;
  custom_end_date?: string | null;
  category_id: number;
  /** Сумма бюджета в валюте currency_code (минорные единицы). */
  amount: number;
  currency_code?: string;
  source?: EntitySource;
};
/** @deprecated используйте BudgetCreate */
export type GoalCreate = BudgetCreate;

export type TransactionCreate = {
  transaction_date: string; // YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  timezone?: string | null;
  primary_item_id: number;
  counterparty_item_id?: number | null;
  counterparty_id?: number | null;

  /** Сумма в валюте primary-счёта: рубли в копейках или иностранная валюта в центах. */
  amount: number;
  amount_counterparty?: number | null;
  primary_quantity_lots?: number | null;
  counterparty_quantity_lots?: number | null;
  primary_quantity_units?: number | null;
  counterparty_quantity_units?: number | null;
  direction: TransactionDirection;
  transaction_type: TransactionType;
  status?: TransactionStatus;

  category_id: number | null;

  comment?: string | null;
  related_item_id?: number | null;
  asset_link_type?: AssetLinkType | null;
  parent_transaction_id?: number | null;
  is_split_parent?: boolean;
  plan_id?: number | null;
  realizes_planned_id?: number | null;
  source?: TransactionSource | null;
};

export type TransactionSplitPartCreate = {
  amount_rub: number;
  category_id?: number | null;
  comment?: string | null;
};

export type TransactionSplitCreate = {
  parts: TransactionSplitPartCreate[];
};

export type TransactionSplitOut = {
  parent: TransactionOut;
  parts: TransactionOut[];
};

export type DebtDirection =
  | "I_PAID"
  | "THEY_PAID"
  | "I_PAID_FOR_SOMEONE"
  | "THEY_PAID_FOR_ME"
  | "DEBT_OFFSET";

export type TransactionDebtsCreate = {
  debt_direction: "I_PAID" | "THEY_PAID";
  counterparty_id: number;
  transaction_counterparty_id?: number | null;
  primary_item_id: number;
  transaction_date: string;
  timezone?: string | null;
  /** Сумма в копейках (рубли) — валюта платежа/счёта. */
  amount: number;
  /** Сумма в копейках/центах в валюте долга (для перекрёстной валюты). */
  amount_counterparty?: number | null;
  transaction_type?: TransactionType;
  comment?: string | null;
  status?: TransactionStatus | null;
  /** При создании дочерней части разделённой транзакции — id родительской. */
  parent_transaction_id?: number | null;
  /** Существующий элемент взаиморасчётов по контрагенту. Указать либо его, либо new_settlement_name. */
  counterparty_settlements_item_id?: number | null;
  /** Название нового долга (создать элемент). Указать либо его, либо counterparty_settlements_item_id. */
  new_settlement_name?: string | null;
};

export type TransactionTheyPaidForMeCreate = {
  who_paid_counterparty_id: number;
  where_paid_counterparty_id: number;
  /** Сумма в копейках/центах в валюте. */
  amount: number;
  transaction_date?: string | null;
  timezone?: string | null;
  category_id?: number | null;
  comment?: string | null;
  /** Существующий элемент взаиморасчётов по контрагенту «Кто платит». Указать либо его, либо new_settlement_name. */
  counterparty_settlements_item_id?: number | null;
  /** Название нового долга. Указать либо его, либо counterparty_settlements_item_id. */
  new_settlement_name?: string | null;
};

export const API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

let sessionExpiryHandling = false;

async function handleRevokedSession() {
  if (typeof window === "undefined" || sessionExpiryHandling) return;
  if (window.location.pathname.startsWith("/login")) return;
  sessionExpiryHandling = true;
  try {
    await signOut({ redirect: false });
  } catch {
    /* ignore */
  }
  window.location.replace("/login?error=SessionExpired");
}

export async function authFetch(input: RequestInfo, init?: RequestInit) {
  // broadcast: false — не уведомлять другие вкладки при каждом запросе, чтобы не вызывать
  // каскад refetch сессии во всех вкладках и не блокировать загрузку данных (мультисессия).
  const session = await getSession({ broadcast: false });
  const idToken = (session as any)?.idToken;

  if (!idToken) throw new Error("No idToken in session");

  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${idToken}`);
  const isFormData =
    typeof FormData !== "undefined" && init?.body instanceof FormData;
  if (!headers.has("Content-Type") && !isFormData) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(input, { ...init, headers, cache: init?.cache ?? "no-store" });
  if (response.status === 401) {
    void handleRevokedSession();
  }
  return response;
}

export async function fetchUserMe(): Promise<UserMeOut> {
  const res = await authFetch(`${API_BASE}/users/me`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type FeaturesOut = {
  integrations_enabled: boolean;
};

/** Публичные выключатели функций (FIN-198). */
export async function fetchFeatures(): Promise<FeaturesOut> {
  const res = await fetch(`${API_BASE}/features`, { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** Т-Инвестиции и др. интеграции (личный кабинет). */
export type UserIntegrationOut = {
  id: number;
  provider: string;
  has_token: boolean;
  sandbox: boolean;
  last_sync_at: string | null;
  last_error: string | null;
  tbank_is_premium?: boolean | null;
  tbank_is_qualified?: boolean | null;
  tbank_risk_category?: string | null;
  tbank_info_fetched_at?: string | null;
  /** Заполняется после успешного завершения мастера импорта в модалке (POST tbank/import). */
  tbank_wizard_import_completed_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type TbankInfoOut = {
  is_premium: boolean | null;
  is_qualified: boolean | null;
  risk_category: string | null;
  /** Наименование тарифа из GetInfo (отдельно от категории риска, если API её отдаст). */
  tariff?: string | null;
  raw: Record<string, unknown> | null;
};

export type TbankAccountOut = {
  external_account_id: string;
  type: string | null;
  type_label: string | null;
  name: string | null;
  opened_date: string | null;
};

export type TbankOperationsPreviewOut = {
  external_account_id: string;
  importable_total: number;
  not_imported_total: number;
  importable_by_type: Record<string, number>;
  not_imported_by_type: Record<string, number>;
};

export type TbankOperationsPreviewResponse = {
  accounts: TbankOperationsPreviewOut[];
};

export async function fetchTbankInfo(integrationId: number): Promise<TbankInfoOut> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/tbank/info`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchTbankAccounts(
  integrationId: number
): Promise<TbankAccountOut[]> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/tbank/accounts`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function previewTbankImport(
  integrationId: number
): Promise<TbankOperationsPreviewResponse> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/tbank/preview`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function completeTbankImport(
  integrationId: number,
  payload: {
    mappings: {
      external_account_id: string;
      item_id: number | null;
      create_new: boolean;
      new_item_name: string | null;
    }[];
  }
): Promise<UserIntegrationOut> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/tbank/import`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type BrokerAccountLinkOut = {
  id: number;
  external_account_id: string;
  item_id: number | null;
  display_name: string | null;
  account_type_hint: string | null;
};

export async function fetchIntegrations(): Promise<UserIntegrationOut[]> {
  const res = await authFetch(`${API_BASE}/users/me/integrations`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function createOrGetTbankIntegration(
  sandbox = false
): Promise<UserIntegrationOut> {
  const res = await authFetch(`${API_BASE}/users/me/integrations`, {
    method: "POST",
    body: JSON.stringify({ provider: "TBANK_INVEST", sandbox }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchIntegration(
  integrationId: number
): Promise<UserIntegrationOut> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function patchIntegration(
  integrationId: number,
  payload: { token?: string; sandbox?: boolean }
): Promise<UserIntegrationOut> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteIntegrationToken(
  integrationId: number
): Promise<UserIntegrationOut> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/token`,
    { method: "DELETE" }
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function syncIntegration(
  integrationId: number
): Promise<UserIntegrationOut> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/sync`,
    { method: "POST" }
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAccountLinks(
  integrationId: number
): Promise<BrokerAccountLinkOut[]> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/account-links`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function putAccountLinks(
  integrationId: number,
  links: { external_account_id: string; item_id: number | null }[]
): Promise<BrokerAccountLinkOut[]> {
  const res = await authFetch(
    `${API_BASE}/users/me/integrations/${integrationId}/account-links`,
    {
      method: "PUT",
      body: JSON.stringify({ links }),
    }
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchOnboardingStatus(
  deviceType: OnboardingDeviceType = "WEB"
): Promise<OnboardingStateOut> {
  const qs = new URLSearchParams({ device_type: deviceType });
  const res = await authFetch(`${API_BASE}/onboarding/status?${qs.toString()}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function updateOnboardingStatus(
  payload: OnboardingStateUpdate
): Promise<OnboardingStateOut> {
  const res = await authFetch(`${API_BASE}/onboarding/status`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function updateUserProfile(
  payload: UserProfileUpdate
): Promise<UserMeOut> {
  const res = await authFetch(`${API_BASE}/users/me`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function uploadUserPhoto(file: File): Promise<UserMeOut> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authFetch(`${API_BASE}/users/me/photo`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** URL фото, которое отдаётся бэкендом через защищённый /users/me/photo. */
export function isUserPhotoEndpoint(photoUrl: string): boolean {
  return photoUrl.endsWith("/users/me/photo");
}

export async function fetchUserPhotoAsBlob(): Promise<string | null> {
  try {
    const res = await authFetch(`${API_BASE}/users/me/photo`);
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function setAccountingStartDate(
  payload: AccountingStartDateUpdate
): Promise<UserMeOut> {
  const res = await authFetch(`${API_BASE}/users/me/accounting-start-date`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** Удаляет все данные пользователя и сбрасывает в начальное состояние (онбординг). */
export async function resetAllUserData(): Promise<UserMeOut> {
  const res = await authFetch(`${API_BASE}/users/me/reset-all-data`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type NotificationSettingsOut = {
  actualization_reminders_enabled?: boolean;
  planned_payment_reminders_enabled?: boolean;
  budget_reminders_enabled?: boolean;
  upcoming_payment_reminders_enabled?: boolean;
  deposit_reminders_enabled?: boolean;
  period_summary_reminders_enabled?: boolean;
  actualization_reminder_hour?: number;
  actualization_reminder_repeat?: string;
  planned_payment_reminder_hour?: number;
  planned_payment_reminder_repeat?: string;
  upcoming_payment_reminder_hour?: number;
  upcoming_payment_horizon_days?: number;
  budget_reminder_mode?: string;
  budget_reminder_hour?: number;
  deposit_reminder_hour?: number;
  deposit_reminder_advance_days?: number;
  period_summary_hour?: number;
  period_summary_frequency?: string;
  period_summary_weekday?: number;
  actualization_reminder_time?: string;
  actualization_reminder_timezone?: string;
  planned_payment_reminder_time?: string;
  planned_payment_reminder_timezone?: string;
  upcoming_payment_reminder_time?: string;
  upcoming_payment_reminder_timezone?: string;
  budget_reminder_time?: string;
  budget_reminder_timezone?: string;
  deposit_reminder_time?: string;
  deposit_reminder_timezone?: string;
  period_summary_time?: string;
  period_summary_timezone?: string;
  push_subscribed: boolean;
  vapid_configured: boolean;
};

export async function fetchNotificationSettings(): Promise<NotificationSettingsOut> {
  const res = await authFetch(`${API_BASE}/users/me/notifications`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type NotificationSettingsUpdate = Partial<
  Omit<NotificationSettingsOut, "push_subscribed" | "vapid_configured">
>;

export async function updateNotificationSettings(
  payload: NotificationSettingsUpdate
): Promise<NotificationSettingsOut> {
  const res = await authFetch(`${API_BASE}/users/me/notifications`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchVapidPublicKey(): Promise<{ public_key: string }> {
  const res = await authFetch(`${API_BASE}/users/me/push/vapid-public-key`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function subscribePush(payload: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): Promise<NotificationSettingsOut> {
  const res = await authFetch(`${API_BASE}/users/me/push/subscribe`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function unsubscribePush(endpoint?: string | null): Promise<NotificationSettingsOut> {
  const res = await authFetch(`${API_BASE}/users/me/push/subscribe`, {
    method: "DELETE",
    body: JSON.stringify({ endpoint: endpoint ?? null }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchItems(options?: {
  includeArchived?: boolean;
  includeClosed?: boolean;
  /** Игнорировать кэш и сходить в сеть. */
  fresh?: boolean;
}): Promise<ItemOut[]> {
  const variant = `archived=${options?.includeArchived ? 1 : 0}&closed=${options?.includeClosed ? 1 : 0}`;
  const cacheKey = referenceCacheKey("items", variant);
  if (!options?.fresh) {
    const cached = getFreshReferenceCache<ItemOut[]>(
      cacheKey,
      REFERENCE_STALE_MS.items
    );
    if (cached) return cached;
  }

  return withReferenceInflight(cacheKey, async () => {
    if (!options?.fresh) {
      const cached = getFreshReferenceCache<ItemOut[]>(
        cacheKey,
        REFERENCE_STALE_MS.items
      );
      if (cached) return cached;
    }
    const params = new URLSearchParams();
    if (options?.includeArchived) params.set("include_archived", "true");
    if (options?.includeClosed) params.set("include_closed", "true");
    const qs = params.toString();
    const res = await authFetch(`${API_BASE}/items${qs ? `?${qs}` : ""}`);
    if (!res.ok) throw new Error(await readError(res));
    const raw = (await res.json()) as unknown[];
    const mapped = raw.map(mapItemFromApi);
    setReferenceCache(cacheKey, mapped);
    return mapped;
  });
}

export async function fetchItemTransactionCounts(): Promise<Record<string, number>> {
  const res = await authFetch(`${API_BASE}/items/transaction-counts`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchCounterpartyTransactionCounts(): Promise<Record<string, number>> {
  const res = await authFetch(`${API_BASE}/transactions/counterparty-counts`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchItem(itemId: number): Promise<ItemOut> {
  const res = await authFetch(`${API_BASE}/items/${itemId}`);
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json();
  return mapItemFromApi(raw);
}

export async function fetchBanks(query?: string): Promise<BankOut[]> {
  const qs = query ? `?q=${encodeURIComponent(query)}` : "";
  const res = await authFetch(`${API_BASE}/banks${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchCounterparties(options?: {
  include_deleted?: boolean;
  deleted_only?: boolean;
  /** Игнорировать кэш и сходить в сеть. */
  fresh?: boolean;
}): Promise<CounterpartyOut[]> {
  const variant = `deleted=${options?.include_deleted ? 1 : 0}&only=${options?.deleted_only ? 1 : 0}`;
  const cacheKey = referenceCacheKey("counterparties", variant);
  if (!options?.fresh) {
    const cached = getFreshReferenceCache<CounterpartyOut[]>(
      cacheKey,
      REFERENCE_STALE_MS.counterparties
    );
    if (cached) return cached;
  }

  return withReferenceInflight(cacheKey, async () => {
    if (!options?.fresh) {
      const cached = getFreshReferenceCache<CounterpartyOut[]>(
        cacheKey,
        REFERENCE_STALE_MS.counterparties
      );
      if (cached) return cached;
    }
    const params = new URLSearchParams();
    if (options?.include_deleted) params.set("include_deleted", "true");
    if (options?.deleted_only) params.set("deleted_only", "true");
    const qs = params.toString();
    const res = await authFetch(
      `${API_BASE}/counterparties${qs ? `?${qs}` : ""}`
    );
    if (!res.ok) throw new Error(await readError(res));
    const data = (await res.json()) as CounterpartyOut[];
    setReferenceCache(cacheKey, data);
    return data;
  });
}

export type FetchCounterpartiesPageParams = {
  limit?: number;
  cursor?: string | null;
  include_deleted?: boolean;
  deleted_only?: boolean;
  source?: ("added" | "default" | "finatik")[];
  entity_type?: ("LEGAL" | "PERSON")[];
  status_active?: boolean;
  status_deleted?: boolean;
  is_bank?: boolean | null;
  name_query?: string | null;
};

export async function fetchCounterpartiesPage(
  options?: FetchCounterpartiesPageParams
): Promise<CounterpartyPageOut> {
  const params = new URLSearchParams();
  if (options?.limit) params.set("limit", String(options.limit));
  if (options?.cursor) params.set("cursor", options.cursor);
  if (options?.include_deleted) params.set("include_deleted", "true");
  if (options?.deleted_only) params.set("deleted_only", "true");
  if (options?.status_active !== undefined)
    params.set("status_active", options.status_active ? "true" : "false");
  if (options?.status_deleted !== undefined)
    params.set("status_deleted", options.status_deleted ? "true" : "false");
  if (options?.source?.length)
    options.source.forEach((s) => params.append("source", s));
  if (options?.entity_type?.length)
    options.entity_type.forEach((t) => params.append("entity_type", t));
  if (options?.is_bank != null) params.set("is_bank", options.is_bank ? "true" : "false");
  if (options?.name_query?.trim())
    params.set("name_query", options.name_query.trim());
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/counterparties/page${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchCounterparty(id: number): Promise<CounterpartyOut> {
  const res = await authFetch(`${API_BASE}/counterparties/${id}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function findCounterpartyLogo(id: number): Promise<CounterpartyOut> {
  const res = await authFetch(`${API_BASE}/counterparties/${id}/find-logo`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export type ReceiptRecognizeOut = {
  inn: string | null;
  transaction_date: string | null;
  /** Сумма в валюте чека (копейки/центы). */
  amount: number | null;
  raw_text: string | null;
  counterparty: CounterpartyOut | null;
};

export async function recognizeReceipt(file: File): Promise<ReceiptRecognizeOut> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authFetch(`${API_BASE}/receipts/recognize`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json();
  return mapReceiptRecognizeFromApi(raw);
}

export async function createCounterparty(
  payload: CounterpartyCreate
): Promise<CounterpartyOut> {
  const res = await authFetch(`${API_BASE}/counterparties`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export async function updateCounterparty(
  id: number,
  payload: CounterpartyUpdate
): Promise<CounterpartyOut> {
  const res = await authFetch(`${API_BASE}/counterparties/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export async function updateCounterpartySynonyms(
  id: number,
  synonyms: string[]
): Promise<CounterpartyOut> {
  const res = await authFetch(`${API_BASE}/counterparties/${id}/synonyms`, {
    method: "PATCH",
    body: JSON.stringify({ synonyms }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export async function addCounterpartySynonyms(
  id: number,
  add: string[]
): Promise<CounterpartyOut> {
  const res = await authFetch(`${API_BASE}/counterparties/${id}/synonyms`, {
    method: "POST",
    body: JSON.stringify({ add }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export async function deleteCounterparty(id: number): Promise<void> {
  const res = await authFetch(`${API_BASE}/counterparties/${id}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
}

export async function updateCounterpartyDeletedAt(
  id: number,
  deleted_date: string
): Promise<CounterpartyOut> {
  const res = await authFetch(`${API_BASE}/counterparties/${id}/deleted_at`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deleted_date }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export async function uploadCounterpartyLogo(
  id: number,
  file: File
): Promise<CounterpartyOut> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authFetch(`${API_BASE}/counterparties/${id}/logo`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export async function uploadCounterpartyPhoto(
  id: number,
  file: File
): Promise<CounterpartyOut> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authFetch(`${API_BASE}/counterparties/${id}/photo`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("counterparties");
  return res.json();
}

export async function fetchCurrencies(): Promise<CurrencyOut[]> {
  const res = await authFetch(`${API_BASE}/currencies`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchFxRates(dateReq?: string): Promise<FxRateOut[]> {
  const qs = dateReq ? `?date_req=${encodeURIComponent(dateReq)}` : "";
  const res = await authFetch(`${API_BASE}/fx-rates${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchFxRatesBatch(
  dates: string[]
): Promise<Record<string, FxRateOut[]>> {
  if (dates.length === 0) return {};
  const res = await authFetch(`${API_BASE}/fx-rates/batch`, {
    method: "POST",
    body: JSON.stringify({ dates }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchMarketInstruments(options?: {
  q?: string;
  type_code?: string;
  limit?: number;
  offset?: number;
}): Promise<MarketInstrumentOut[]> {
  const params = new URLSearchParams();
  if (options?.q) params.set("q", options.q);
  if (options?.type_code) params.set("type_code", options.type_code);
  if (options?.limit != null) params.set("limit", String(options.limit));
  if (options?.offset != null) params.set("offset", String(options.offset));
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/market/instruments${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchMarketInstrumentDetails(
  secid: string
): Promise<MarketInstrumentDetailsOut> {
  const res = await authFetch(`${API_BASE}/market/instruments/${secid}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchMarketInstrumentPrice(
  secid: string,
  boardId?: string
): Promise<MarketPriceOut> {
  const params = new URLSearchParams();
  if (boardId) params.set("board_id", boardId);
  const qs = params.toString();
  const res = await authFetch(
    `${API_BASE}/market/instruments/${secid}/price${qs ? `?${qs}` : ""}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchMarketInstrumentPrices(
  secid: string,
  options: { from: string; to: string; boardId?: string }
): Promise<MarketPriceOut[]> {
  const params = new URLSearchParams();
  params.set("from", options.from);
  params.set("to", options.to);
  if (options.boardId) params.set("board_id", options.boardId);
  const qs = params.toString();
  const res = await authFetch(
    `${API_BASE}/market/instruments/${secid}/prices${qs ? `?${qs}` : ""}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchMarketInstrumentCoupons(
  secid: string
): Promise<BondCouponOut[]> {
  const res = await authFetch(
    `${API_BASE}/market/instruments/${secid}/coupons`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchMarketInstrumentDividends(
  secid: string
): Promise<DividendOut[]> {
  const res = await authFetch(
    `${API_BASE}/market/instruments/${secid}/dividends`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchCategories(options?: {
  includeArchived?: boolean;
  /** @deprecated Используйте fresh. */
  noCache?: boolean;
  /** Игнорировать memory-кэш; ETag/304 всё ещё используются. */
  fresh?: boolean;
}): Promise<CategoryNode[]> {
  const includeArchived = options?.includeArchived === true;
  const forceNetwork = Boolean(options?.fresh || options?.noCache);
  const cacheKey = referenceCacheKey(
    "categories",
    `archived=${includeArchived ? 1 : 0}`
  );

  if (!forceNetwork) {
    const cached = getFreshReferenceCache<CategoryNode[]>(
      cacheKey,
      REFERENCE_STALE_MS.categories
    );
    if (cached) return cached;
  }

  return withReferenceInflight(cacheKey, async () => {
    if (!forceNetwork) {
      const cached = getFreshReferenceCache<CategoryNode[]>(
        cacheKey,
        REFERENCE_STALE_MS.categories
      );
      if (cached) return cached;
    }

    // Подтянуть localStorage в memory (после reload) с fetchedAt=0 → сразу ETag-revalidate.
    let peeked = peekReferenceCache<CategoryNode[]>(cacheKey);
    if (!peeked && includeArchived === false) {
      const stored = readStoredCategories();
      const storedEtag = readStoredCategoriesEtag();
      if (stored?.length) {
        setReferenceCache(
          cacheKey,
          stored as CategoryNode[],
          storedEtag ?? undefined,
          0
        );
        peeked = peekReferenceCache<CategoryNode[]>(cacheKey);
      }
    }

    const params = new URLSearchParams();
    params.set("include_archived", includeArchived ? "true" : "false");
    const qs = params.toString();
    const headers = new Headers();
    const etag = peeked?.etag ?? (includeArchived === false ? readStoredCategoriesEtag() : null);
    if (etag) headers.set("If-None-Match", etag);

    const res = await authFetch(`${API_BASE}/categories?${qs}`, {
      cache: "no-store",
      headers,
    });

    if (res.status === 304) {
      const fallback =
        peeked?.data ??
        (includeArchived === false
          ? (readStoredCategories() as CategoryNode[] | null)
          : null);
      if (fallback) {
        setReferenceCache(cacheKey, fallback, etag ?? undefined);
        return fallback;
      }
      // Неожиданный 304 без локальной копии — повторим без ETag.
      const retry = await authFetch(`${API_BASE}/categories?${qs}`, {
        cache: "no-store",
      });
      if (!retry.ok) throw new Error(await readError(retry));
      const data = (await retry.json()) as CategoryNode[];
      const nextEtag = retry.headers.get("ETag");
      setReferenceCache(cacheKey, data, nextEtag ?? undefined);
      if (!includeArchived) {
        writeStoredCategories(data);
        writeStoredCategoriesEtag(nextEtag);
      }
      return data;
    }

    if (!res.ok) throw new Error(await readError(res));
    const data = (await res.json()) as CategoryNode[];
    const nextEtag = res.headers.get("ETag");
    setReferenceCache(cacheKey, data, nextEtag ?? undefined);
    if (!includeArchived) {
      writeStoredCategories(data);
      writeStoredCategoriesEtag(nextEtag);
    }
    return data;
  });
}

function invalidateCategoriesCache() {
  invalidateReferenceCache("categories");
  writeStoredCategoriesEtag(null);
}

export async function createCategory(payload: CategoryCreate): Promise<CategoryNode> {
  const res = await authFetch(`${API_BASE}/categories`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function updateCategoryScope(
  id: number,
  scope: CategoryScope
): Promise<CategoryNode> {
  const res = await authFetch(`${API_BASE}/categories/${id}/scope`, {
    method: "PATCH",
    body: JSON.stringify({ scope }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function updateCategoryVisibility(
  id: number,
  enabled: boolean,
  options?: { cascade?: boolean }
): Promise<CategoryNode> {
  const params = new URLSearchParams();
  if (options?.cascade !== undefined) {
    params.set("cascade", options.cascade ? "true" : "false");
  }
  const url = params.toString()
    ? `${API_BASE}/categories/${id}/visibility?${params.toString()}`
    : `${API_BASE}/categories/${id}/visibility`;
  const res = await authFetch(url, {
    method: "PATCH",
    body: JSON.stringify({ enabled }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function updateCategoryIcon(
  id: number,
  iconName: string | null
): Promise<CategoryNode> {
  const res = await authFetch(`${API_BASE}/categories/${id}/icon`, {
    method: "PATCH",
    body: JSON.stringify({ icon_name: iconName }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function uploadCategoryPhoto(
  categoryId: number,
  file: File
): Promise<CategoryNode> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authFetch(`${API_BASE}/categories/${categoryId}/photo`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function deleteCategoryPhoto(
  categoryId: number
): Promise<CategoryNode> {
  const res = await authFetch(`${API_BASE}/categories/${categoryId}/photo`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function updateCategorySynonyms(
  id: number,
  synonyms: string[]
): Promise<CategoryNode> {
  const res = await authFetch(`${API_BASE}/categories/${id}/synonyms`, {
    method: "PATCH",
    body: JSON.stringify({ synonyms }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function addCategorySynonyms(
  id: number,
  add: string[]
): Promise<CategoryNode> {
  const res = await authFetch(`${API_BASE}/categories/${id}/synonyms`, {
    method: "POST",
    body: JSON.stringify({ add }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function deleteCategory(
  id: number,
  options?: { cascade?: boolean }
): Promise<void> {
  const params = new URLSearchParams();
  if (options?.cascade !== undefined) {
    params.set("cascade", options.cascade ? "true" : "false");
  }
  const url = params.toString()
    ? `${API_BASE}/categories/${id}?${params.toString()}`
    : `${API_BASE}/categories/${id}`;
  const res = await authFetch(url, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
}

export async function updateCategoryArchivedAt(
  id: number,
  archived_date: string
): Promise<CategoryNode> {
  const res = await authFetch(`${API_BASE}/categories/${id}/archived_at`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ archived_date }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateCategoriesCache();
  return res.json();
}

export async function createItem(payload: ItemCreate): Promise<ItemOut> {
  const res = await authFetch(`${API_BASE}/items`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function updateItemActualization(
  id: number,
  actualization_frequency: ActualizationFrequency
): Promise<ItemOut> {
  const res = await authFetch(`${API_BASE}/items/${id}/actualization`, {
    method: "PATCH",
    body: JSON.stringify({ actualization_frequency }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function updateItem(
  id: number,
  payload: ItemCreate,
  options?: { purgeCardTransactions?: boolean }
): Promise<ItemOut> {
  const params = new URLSearchParams();
  if (options?.purgeCardTransactions) {
    params.set("purge_card_transactions", "true");
  }
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/items/${id}${qs ? `?${qs}` : ""}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function addItemSynonyms(
  itemId: number,
  add: string[]
): Promise<ItemOut> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/synonyms`, {
    method: "POST",
    body: JSON.stringify({ add }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function uploadItemPhoto(itemId: number, file: File): Promise<ItemOut> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authFetch(`${API_BASE}/items/${itemId}/photo`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function archiveItem(id: number): Promise<ItemOut> {
  const res = await authFetch(`${API_BASE}/items/${id}/archive`, {
    method: "PATCH",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function closeItem(
  id: number,
  payload: {
    closing_date: string;
    closeCards?: boolean;
    transfer_to_item_id?: number;
    write_off?: boolean;
  }
): Promise<ItemOut> {
  const params = new URLSearchParams();
  if (payload.closeCards) params.set("close_cards", "true");
  const qs = params.toString();
  const bodyPayload: Record<string, unknown> = {
    closing_date: payload.closing_date,
  };
  if (payload.closeCards !== undefined) bodyPayload.close_cards = payload.closeCards;
  if (payload.transfer_to_item_id !== undefined) bodyPayload.transfer_to_item_id = payload.transfer_to_item_id;
  if (payload.write_off !== undefined) bodyPayload.write_off = payload.write_off;
  const res = await authFetch(`${API_BASE}/items/${id}/close${qs ? `?${qs}` : ""}`, {
    method: "PATCH",
    body: JSON.stringify(bodyPayload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function updateItemClosedAt(
  id: number,
  closing_date: string
): Promise<ItemOut> {
  const res = await authFetch(`${API_BASE}/items/${id}/closed_at`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ closing_date }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

export async function updateItemArchivedAt(
  id: number,
  archived_date: string
): Promise<ItemOut> {
  const res = await authFetch(`${API_BASE}/items/${id}/archived_at`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ archived_date }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapItemFromApi(await res.json());
}

/** Маппинг ответа API item: acquisition_rub → acquisitionCents, invested_rub → investedCents (значения в валюте актива). */
function mapItemFromApi(raw: unknown): ItemOut {
  const r = raw as Record<string, unknown>;
  const linked = r.linked_brokerage_accounts;
  return {
    ...r,
    acquisitionCents: (r.acquisitionCents ?? r.acquisition_rub) as number | null | undefined,
    investedCents: (r.investedCents ?? r.invested_rub) as number | null | undefined,
    linked_brokerage_accounts: Array.isArray(linked)
      ? (linked as LinkedBrokerageAccountOut[])
      : [],
  } as ItemOut;
}

/** Маппинг ответа API: поля совпадают с ItemCostsOut (balance_currency_cents, balance_rub_cents, *_rub). */
function mapItemCostsFromApi(raw: unknown): ItemCostsOut {
  const r = raw as Record<string, unknown>;
  const balanceCurrency = (r.balance_currency_cents ?? r.balance ?? r.balance_rub) as number;
  const balanceRub = (r.balance_rub_cents ?? r.balance_rub ?? r.balance_currency_cents ?? r.balance) as number;
  return {
    balance_currency_cents: balanceCurrency,
    balance_rub_cents: balanceRub,
    balance_rub: balanceRub,
    acquisition_rub: (r.acquisition_rub ?? r.acquisition) as number,
    invested_rub: (r.invested_rub ?? r.invested) as number,
    market: r.market as number | null | undefined,
    market_rub: (r.market_rub ?? r.market) as number | null,
    market_value_rub: r.market_value_rub as number | null | undefined,
    income_rub: (r.income_rub ?? r.income) as number,
    expense_rub: (r.expense_rub ?? r.expense) as number,
  };
}

/** Маппинг точки истории: *_rub → поля в валюте актива (balance, acquisition, invested, market). */
function mapItemCostHistoryPointFromApi(raw: unknown): ItemCostHistoryPoint {
  const r = raw as Record<string, unknown>;
  return {
    date: r.date as string,
    balance: (r.balance ?? r.balance_rub) as number,
    acquisition: (r.acquisition ?? r.acquisition_rub) as number,
    invested: (r.invested ?? r.invested_rub) as number,
    market: (r.market ?? r.market_rub) as number | null,
    market_quantity_units: r.market_quantity_units as number | null | undefined,
    market_price_rub: r.market_price_rub as number | null | undefined,
  };
}

/** Маппинг транзакции: amount_rub → amount (сумма в валюте primary-счёта, копейки/центы). */
function mapTransactionFromApi(raw: unknown): TransactionOut {
  const r = raw as Record<string, unknown>;
  return {
    ...r,
    amount: (r.amount ?? r.amount_rub) as number,
    parent_transaction_id: (r.parent_transaction_id ?? null) as number | null,
    is_split_parent: Boolean(r.is_split_parent),
    realizes_planned_id: (r.realizes_planned_id ?? null) as number | null,
    realizing_actual_id: (r.realizing_actual_id ?? null) as number | null,
  } as TransactionOut;
}

function mapReceiptRecognizeFromApi(raw: unknown): ReceiptRecognizeOut {
  const r = raw as Record<string, unknown>;
  return { ...r, amount: (r.amount ?? r.amount_rub) as number | null } as ReceiptRecognizeOut;
}

function mapBudgetFromApi(raw: unknown): BudgetOut {
  const r = raw as Record<string, unknown>;
  const storedAmount = (r.amount_rub ?? r.amount) as number;
  return {
    ...r,
    amount: storedAmount,
    amount_rub: storedAmount,
    amount_base: (r.amount_base ?? storedAmount) as number,
    currency_code:
      typeof r.currency_code === "string" && r.currency_code
        ? r.currency_code.toUpperCase()
        : "RUB",
  } as BudgetOut;
}
/** @deprecated используйте mapBudgetFromApi */
const mapGoalFromApi = mapBudgetFromApi;

export async function fetchItemCosts(itemId: number): Promise<ItemCostsOut> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/costs`);
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json();
  return mapItemCostsFromApi(raw);
}

/** Пакетный costs: один reconcile на бэке вместо N× /items/{id}/costs. */
export async function fetchItemsCostsBatch(
  itemIds: number[]
): Promise<Map<number, ItemCostsOut>> {
  const unique = [...new Set(itemIds.filter((id) => Number.isFinite(id)))];
  const map = new Map<number, ItemCostsOut>();
  if (unique.length === 0) return map;
  const params = new URLSearchParams();
  unique.forEach((id) => params.append("ids", String(id)));
  const res = await authFetch(`${API_BASE}/items/costs?${params.toString()}`);
  if (!res.ok) throw new Error(await readError(res));
  const raw = (await res.json()) as { items?: Record<string, unknown> };
  Object.entries(raw.items ?? {}).forEach(([id, costs]) => {
    map.set(Number(id), mapItemCostsFromApi(costs));
  });
  return map;
}

export async function fetchItemCostHistory(
  itemId: number,
  params?: { date_from?: string; date_to?: string; max_points?: number }
): Promise<ItemCostHistoryOut> {
  const q = new URLSearchParams();
  if (params?.date_from) q.set("date_from", params.date_from);
  if (params?.date_to) q.set("date_to", params.date_to);
  if (params?.max_points != null) q.set("max_points", String(params.max_points));
  const res = await authFetch(`${API_BASE}/items/${itemId}/cost-history${q.toString() ? `?${q}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json() as { points?: unknown[] };
  return { points: (raw.points ?? []).map(mapItemCostHistoryPointFromApi) };
}

export async function fetchItemMarketValues(itemId: number): Promise<ItemMarketValueOut[]> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/market-values`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function createItemMarketValue(
  itemId: number,
  payload: ItemMarketValueCreate
): Promise<ItemMarketValueOut> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/market-values`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return res.json();
}

export async function updateItemMarketValue(
  itemId: number,
  mvId: number,
  payload: ItemMarketValueCreate
): Promise<ItemMarketValueOut> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/market-values/${mvId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return res.json();
}

export async function deleteItemMarketValue(itemId: number, mvId: number): Promise<void> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/market-values/${mvId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
}

export async function fetchItemBalanceAt(
  itemId: number,
  at: string
): Promise<BalanceAtOut> {
  const res = await authFetch(
    `${API_BASE}/items/${itemId}/balance-at?at=${encodeURIComponent(at)}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchItemBalanceCheckpoints(
  itemId: number
): Promise<BalanceCheckpointOut[]> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/balance-checkpoints`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function createBalanceCheckpoint(
  itemId: number,
  payload: BalanceCheckpointCreate
): Promise<BalanceCheckpointOut> {
  const res = await authFetch(`${API_BASE}/items/${itemId}/balance-checkpoints`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return res.json();
}

export async function updateBalanceCheckpoint(
  itemId: number,
  checkpointId: number,
  payload: BalanceCheckpointUpdate
): Promise<BalanceCheckpointOut> {
  const res = await authFetch(
    `${API_BASE}/items/${itemId}/balance-checkpoints/${checkpointId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return res.json();
}

export async function deleteBalanceCheckpoint(
  itemId: number,
  checkpointId: number
): Promise<void> {
  const res = await authFetch(
    `${API_BASE}/items/${itemId}/balance-checkpoints/${checkpointId}`,
    { method: "DELETE" }
  );
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
}

export async function fetchBalanceCheckpointsForItems(
  itemIds?: number[],
  options?: {
    includeClosed?: boolean;
    includeArchived?: boolean;
    date_from?: string;
    date_to?: string;
  }
): Promise<BalanceCheckpointWithItemOut[]> {
  const params = new URLSearchParams();
  if (itemIds != null && itemIds.length > 0) params.set("item_ids", itemIds.join(","));
  if (options?.includeClosed) params.set("include_closed", "true");
  if (options?.includeArchived) params.set("include_archived", "true");
  if (options?.date_from) params.set("date_from", options.date_from);
  if (options?.date_to) params.set("date_to", options.date_to);
  const q = params.toString() ? `?${params.toString()}` : "";
  const res = await authFetch(`${API_BASE}/balance-checkpoints${q}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

function friendlyHttpError(status: number, text: string): string | null {
  const lower = text.toLowerCase();
  const looksHtml =
    lower.includes("<html") ||
    lower.includes("<!doctype") ||
    lower.includes("<center>") ||
    lower.includes("nginx/");

  if (status === 504 || lower.includes("gateway time-out") || lower.includes("gateway timeout")) {
    return "Сервер не успел ответить вовремя. Попробуйте ещё раз или выберите более быструю модель (не Reasoner).";
  }
  if (status === 502 || lower.includes("bad gateway")) {
    return "Сервер временно недоступен. Попробуйте чуть позже.";
  }
  if (status === 503 || lower.includes("service unavailable")) {
    return "Сервис временно недоступен. Попробуйте чуть позже.";
  }
  if (status === 408 || lower.includes("request time-out") || lower.includes("request timeout")) {
    return "Запрос превысил время ожидания. Попробуйте ещё раз.";
  }
  if (looksHtml) {
    if (status >= 500) {
      return "Ошибка сервера. Попробуйте ещё раз чуть позже.";
    }
    return resStatusFallback(status);
  }
  return null;
}

function resStatusFallback(status: number): string {
  if (status === 401) return "Нужно войти заново.";
  if (status === 403) return "Недостаточно прав.";
  if (status === 404) return "Не найдено.";
  if (status === 413) return "Слишком большой запрос.";
  if (status >= 500) return "Ошибка сервера. Попробуйте ещё раз чуть позже.";
  return `Ошибка запроса (${status})`;
}

async function readError(res: Response) {
  const text = await res.text();
  if (!text) return resStatusFallback(res.status) || res.statusText || "Request failed";

  const fromHttp = friendlyHttpError(res.status, text);
  if (fromHttp) return fromHttp;

  const tryParseJson = () => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };

  let data: unknown = null;
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    data = tryParseJson();
  } else {
    const trimmed = text.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      data = tryParseJson();
    }
  }

  if (data && typeof data === "object") {
    const detail = (data as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: unknown };
      if (typeof first?.msg === "string") return first.msg;
    }
    const message = (data as { message?: unknown }).message;
    if (typeof message === "string") return message;
    const error = (data as { error?: unknown }).error;
    if (typeof error === "string") return error;
  }

  if (typeof data === "string") return data;

  // Не показываем сырой HTML/огромный текст в UI.
  const trimmed = text.trim();
  if (trimmed.startsWith("<") || trimmed.length > 400) {
    return resStatusFallback(res.status);
  }
  return trimmed;
}

/** @deprecated Предпочитайте fetchAllTransactionsPaged с фильтрами (date_from / item_ids / type). */
export async function fetchTransactions(): Promise<TransactionOut[]> {
  return fetchAllTransactionsPaged({});
}

export type DashboardCashflowMonth = {
  month: string;
  rub_cents: number;
};

export type DashboardCashflowCategory = {
  category_id: number | null;
  name: string;
  rub_cents: number;
  /** Открытые PLANNED по категории в прогнозе периода: в периоде и просроченные (FIN-242). */
  planned_rub_cents?: number;
  /** Из них просроченные открытые PLANNED (дата раньше сегодня в выбранном поясе). */
  overdue_planned_rub_cents?: number;
  months: DashboardCashflowMonth[];
};

export type DashboardCashflowDirection = {
  total_rub_cents: number;
  categories: DashboardCashflowCategory[];
};

export type DashboardCashflowOut = {
  base_currency?: string;
  income: DashboardCashflowDirection;
  expense: DashboardCashflowDirection;
  /** Открытые PLANNED в прогнозе периода: в периоде и просроченные (FIN-242). */
  planned_income_rub_cents?: number;
  planned_expense_rub_cents?: number;
  /** Из них просроченные открытые PLANNED (дата раньше сегодня в выбранном поясе). */
  overdue_planned_income_rub_cents?: number;
  overdue_planned_expense_rub_cents?: number;
  /** Факт + открытый план (включая просроченные). */
  projected_income_rub_cents?: number;
  projected_expense_rub_cents?: number;
};

export async function fetchDashboardCashflow(
  dateFrom: string,
  dateTo: string,
  includeMonths = false
): Promise<DashboardCashflowOut> {
  const params = new URLSearchParams({
    date_from: dateFrom,
    date_to: dateTo,
  });
  if (includeMonths) params.set("include_months", "true");
  const res = await authFetch(`${API_BASE}/dashboard/cashflow?${params.toString()}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchDashboardTransactions(dateFrom: string): Promise<TransactionOut[]> {
  const params = new URLSearchParams({ date_from: dateFrom });
  const res = await authFetch(`${API_BASE}/transactions/dashboard-feed?${params.toString()}`);
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json() as unknown[];
  return raw.map(mapTransactionFromApi);
}

export type PlannedDueItemOut = {
  id: number;
  direction: TransactionOut["direction"];
  amount_primary_minor: number;
  transaction_date: string;
  timezone: string;
  category_id: number | null;
  comment: string | null;
  currency_code: string;
};

export type PlannedDueSummaryOut = {
  today: PlannedDueItemOut[];
  today_total: number;
  overdue: PlannedDueItemOut[];
  overdue_total: number;
};

/** Лёгкая сводка открытых PLANNED для виджета «сегодня / просрочено». */
export async function fetchPlannedDueSummary(options?: {
  limit?: number;
  today?: string;
  displayTimezone?: string;
}): Promise<PlannedDueSummaryOut> {
  const params = new URLSearchParams();
  if (options?.limit != null) params.set("limit", String(options.limit));
  if (options?.today) params.set("today", options.today);
  if (options?.displayTimezone) params.set("display_timezone", options.displayTimezone);
  const qs = params.toString();
  const res = await authFetch(
    `${API_BASE}/transactions/planned-due-summary${qs ? `?${qs}` : ""}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlannedDueSummaryOut>;
}

export async function fetchTransaction(id: number): Promise<TransactionOut> {
  const res = await authFetch(`${API_BASE}/transactions/${id}`);
  if (!res.ok) throw new Error(await readError(res));
  return mapTransactionFromApi(await res.json() as unknown);
}

export type IdCountOut = {
  id: number;
  count: number;
};

export type TransactionFilterFacetsOut = {
  categories: IdCountOut[];
  items: IdCountOut[];
  counterparties: IdCountOut[];
  plans: IdCountOut[];
  related_items: IdCountOut[];
  transfer_destinations: IdCountOut[];
};

function appendTransactionListFilters(
  params: URLSearchParams,
  options: Omit<FetchTransactionsPageParams, "limit" | "cursor">
) {
  if (options.include_deleted) params.set("include_deleted", "true");
  if (options.deleted_only) params.set("deleted_only", "true");
  if (options.date_from) params.set("date_from", options.date_from);
  if (options.date_to) params.set("date_to", options.date_to);
  if (options.comment_query) params.set("comment_query", options.comment_query);
  if (options.search_query) params.set("search_query", options.search_query);
  if (options.min_amount != null) params.set("min_amount", String(options.min_amount));
  if (options.max_amount != null) params.set("max_amount", String(options.max_amount));
  options.status?.forEach((value) => params.append("status", value));
  options.direction?.forEach((value) => params.append("direction", value));
  options.transaction_type?.forEach((value) => params.append("transaction_type", value));
  options.ids?.forEach((value) => params.append("ids", String(value)));
  options.item_ids?.forEach((value) => params.append("item_ids", String(value)));
  options.card_item_ids?.forEach((value) => params.append("card_item_ids", String(value)));
  options.currency_item_ids?.forEach((value) =>
    params.append("currency_item_ids", String(value))
  );
  options.category_ids?.forEach((value) => params.append("category_ids", String(value)));
  options.counterparty_ids?.forEach((value) =>
    params.append("counterparty_ids", String(value))
  );
  if (options.counterparty_missing) params.set("counterparty_missing", "true");
  options.plan_ids?.forEach((value) => params.append("plan_ids", String(value)));
  if (options.plan_missing) params.set("plan_missing", "true");
  options.related_item_ids?.forEach((value) =>
    params.append("related_item_ids", String(value))
  );
  options.transfer_destination_item_ids?.forEach((value) =>
    params.append("transfer_destination_item_ids", String(value))
  );
  if (options.asset_flow_item_id != null) {
    params.set("asset_flow_item_id", String(options.asset_flow_item_id));
  }
  if (options.asset_flow) params.set("asset_flow", options.asset_flow);
  options.parent_transaction_ids?.forEach((value) =>
    params.append("parent_transaction_ids", String(value))
  );
  options.realizes_planned_ids?.forEach((value) =>
    params.append("realizes_planned_ids", String(value))
  );
  if (options.realize_link_missing) params.set("realize_link_missing", "true");
  if (options.realize_link_present) params.set("realize_link_present", "true");
  if (options.due_state) params.set("due_state", options.due_state);
  if (options.due_as_of) params.set("due_as_of", options.due_as_of);
  options.source?.forEach((value) => params.append("source", value));
}

/**
 * Собирает все страницы /transactions/page с фильтрами.
 * Вместо fetchTransactions() — всегда передавайте date_from / item_ids / type и т.п.
 */
export async function fetchAllTransactionsPaged(
  options: Omit<FetchTransactionsPageParams, "limit" | "cursor"> & {
    pageSize?: number;
  } = {}
): Promise<TransactionOut[]> {
  const { pageSize = 500, ...filters } = options;
  const items: TransactionOut[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page = await fetchTransactionsPage({
      ...filters,
      limit: pageSize,
      cursor,
    });
    items.push(...page.items);
    if (!page.has_more || !page.next_cursor) break;
    cursor = page.next_cursor;
    if (items.length >= 100_000) break;
  }
  return items;
}

export async function fetchTransactionsPage(
  options: FetchTransactionsPageParams
): Promise<TransactionPageOut> {
  const params = new URLSearchParams();
  if (options.limit) params.set("limit", String(options.limit));
  if (options.cursor) params.set("cursor", options.cursor);
  appendTransactionListFilters(params, options);
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/transactions/page${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json() as { items: unknown[]; next_cursor: string | null; has_more: boolean };
  return { next_cursor: raw.next_cursor, has_more: raw.has_more, items: raw.items.map(mapTransactionFromApi) };
}

export async function fetchTransactionCounts(
  params: Omit<FetchTransactionsPageParams, "limit" | "cursor">
): Promise<TransactionCountsByDirectionOut> {
  const searchParams = new URLSearchParams();
  appendTransactionListFilters(searchParams, params);
  const qs = searchParams.toString();
  const res = await authFetch(`${API_BASE}/transactions/counts${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<TransactionCountsByDirectionOut>;
}

export async function fetchTransactionFilterFacets(
  params: Omit<FetchTransactionsPageParams, "limit" | "cursor">
): Promise<TransactionFilterFacetsOut> {
  const searchParams = new URLSearchParams();
  appendTransactionListFilters(searchParams, params);
  const qs = searchParams.toString();
  const res = await authFetch(`${API_BASE}/transactions/filter-facets${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<TransactionFilterFacetsOut>;
}

export async function fetchDeletedTransactions(): Promise<TransactionOut[]> {
  return fetchAllTransactionsPaged({ deleted_only: true });
}

export async function splitTransaction(
  txId: number,
  payload: TransactionSplitCreate
): Promise<TransactionSplitOut> {
  const res = await authFetch(`${API_BASE}/transactions/${txId}/split`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json() as { parent: unknown; parts: unknown[] };
  return {
    parent: mapTransactionFromApi(raw.parent),
    parts: (raw.parts ?? []).map(mapTransactionFromApi),
  };
}

export async function unsplitTransaction(txId: number): Promise<TransactionOut> {
  const res = await authFetch(`${API_BASE}/transactions/${txId}/unsplit`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json();
  return mapTransactionFromApi(raw);
}

export async function createTransaction(
  payload: TransactionCreate
): Promise<TransactionOut> {
  const { amount, ...rest } = payload;
  const amountCents =
    amount != null && Number.isFinite(amount) ? amount : 0;
  const body: Record<string, unknown> = {
    ...rest,
    amount_rub: amountCents,
    amount: amountCents,
  };
  if (payload.parent_transaction_id != null) {
    body.parent_transaction_id = payload.parent_transaction_id;
  }
  if (payload.is_split_parent === true) {
    body.is_split_parent = true;
  }
  const res = await authFetch(`${API_BASE}/transactions`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  const raw = await res.json();
  return mapTransactionFromApi(raw);
}

export async function createDebtsTransaction(
  payload: TransactionDebtsCreate
): Promise<TransactionOut> {
  const { amount, amount_counterparty, ...rest } = payload;
  const amountCents =
    amount != null && Number.isFinite(amount) ? amount : 0;
  if (amountCents < 1) {
    throw new Error("Укажите сумму транзакции (больше нуля).");
  }
  const body: Record<string, unknown> = {
    ...rest,
    amount_rub: amountCents,
    amount: amountCents,
  };
  if (amount_counterparty != null) body.amount_counterparty = amount_counterparty;
  const res = await authFetch(`${API_BASE}/transactions/debts`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  const raw = await res.json();
  return mapTransactionFromApi(raw);
}

export async function createTheyPaidForMeTransaction(
  payload: TransactionTheyPaidForMeCreate
): Promise<TransactionOut> {
  const { amount, ...rest } = payload;
  const body = { ...rest, amount_rub: amount };
  const res = await authFetch(`${API_BASE}/transactions/they-paid-for-me`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  const raw = await res.json();
  return mapTransactionFromApi(raw);
}

export async function deleteTransaction(id: number): Promise<void> {
  const res = await authFetch(`${API_BASE}/transactions/${id}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
}

export async function restoreTransaction(id: number): Promise<TransactionOut> {
  const res = await authFetch(`${API_BASE}/transactions/${id}/restore`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  return mapTransactionFromApi(await res.json());
}

export async function updateTransaction(
  id: number,
  payload: TransactionCreate
): Promise<TransactionOut> {
  const { amount, ...rest } = payload;
  const body = { ...rest, amount_rub: amount };
  const res = await authFetch(`${API_BASE}/transactions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  const raw = await res.json();
  return mapTransactionFromApi(raw);
}

export async function updateTransactionStatus(
  id: number,
  status: TransactionStatus
): Promise<TransactionOut> {
  const res = await authFetch(`${API_BASE}/transactions/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  const raw = await res.json();
  return mapTransactionFromApi(raw);
}

export async function fetchPlans(options?: {
  includeClosed?: boolean;
}): Promise<PlanOut[]> {
  const params = new URLSearchParams();
  if (options?.includeClosed) params.set("include_closed", "true");
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/plans${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut[]>;
}

export async function fetchPlan(id: number): Promise<PlanOut> {
  const res = await authFetch(`${API_BASE}/plans/${id}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut>;
}

export async function createPlan(payload: PlanCreate): Promise<PlanOut> {
  const res = await authFetch(`${API_BASE}/plans`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut>;
}

export async function createPlanWithTransactions(payload: {
  plan: PlanCreate;
  transactions: TransactionCreate[];
}): Promise<PlanWithTransactionsOut> {
  const body = {
    plan: payload.plan,
    transactions: payload.transactions.map(({ amount, ...rest }) => ({
      ...rest,
      amount_rub: amount,
    })),
  };
  const res = await authFetch(`${API_BASE}/plans/with-transactions`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  const raw = (await res.json()) as {
    plan: PlanOut;
    transactions: unknown[];
  };
  return {
    plan: raw.plan,
    transactions: raw.transactions.map(mapTransactionFromApi),
  };
}

export async function updatePlan(
  id: number,
  payload: PlanUpdate
): Promise<PlanOut> {
  const res = await authFetch(`${API_BASE}/plans/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut>;
}

export async function uploadPlanPhoto(planId: number, file: File): Promise<PlanOut> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authFetch(`${API_BASE}/plans/${planId}/photo`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut>;
}

export async function attachTransactionsToPlan(
  planId: number,
  transactionIds: number[]
): Promise<{ plan: PlanOut; attached: number; transaction_ids: number[] }> {
  const res = await authFetch(`${API_BASE}/plans/${planId}/attach-transactions`, {
    method: "POST",
    body: JSON.stringify({ transaction_ids: transactionIds }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<{
    plan: PlanOut;
    attached: number;
    transaction_ids: number[];
  }>;
}

/** Полный payload для PATCH из текущей транзакции + частичный патч. */
export function transactionToUpdatePayload(
  tx: TransactionOut,
  patch: Partial<TransactionCreate> = {}
): TransactionCreate {
  return {
    transaction_date: tx.transaction_date,
    timezone: tx.timezone ?? null,
    primary_item_id: tx.primary_item_id,
    counterparty_item_id: tx.counterparty_item_id,
    counterparty_id: tx.counterparty_id,
    amount: tx.amount,
    amount_counterparty: tx.amount_counterparty,
    primary_quantity_lots: tx.primary_quantity_lots,
    counterparty_quantity_lots: tx.counterparty_quantity_lots,
    primary_quantity_units: tx.primary_quantity_units,
    counterparty_quantity_units: tx.counterparty_quantity_units,
    direction: tx.direction,
    transaction_type: tx.transaction_type,
    status: tx.status,
    category_id: tx.category_id,
    comment: tx.comment,
    related_item_id: tx.related_item_id ?? null,
    asset_link_type: tx.asset_link_type ?? null,
    parent_transaction_id: tx.parent_transaction_id,
    is_split_parent: tx.is_split_parent,
    plan_id: tx.plan_id ?? null,
    realizes_planned_id: tx.realizes_planned_id ?? null,
    ...patch,
  };
}

/**
 * Связать фактическую с плановой 1:1.
 * Сначала POST /link-planned; при 404 (старый бэкенд без роута) — PATCH.
 */
export async function linkActualToPlanned(
  actual: TransactionOut,
  plannedId: number
): Promise<TransactionOut> {
  const res = await authFetch(
    `${API_BASE}/transactions/${actual.id}/link-planned/${plannedId}`,
    { method: "POST" }
  );
  if (res.ok) {
    invalidateReferenceCache("items");
    return mapTransactionFromApi(await res.json());
  }
  if (res.status === 404) {
    return updateTransaction(
      actual.id,
      transactionToUpdatePayload(actual, { realizes_planned_id: plannedId })
    );
  }
  throw new Error(await readError(res));
}

/**
 * Удалить связь факт↔план.
 * Сначала DELETE /link-planned; при 404 — PATCH с realizes_planned_id=null.
 */
export async function unlinkActualFromPlanned(
  actual: TransactionOut
): Promise<TransactionOut> {
  const res = await authFetch(
    `${API_BASE}/transactions/${actual.id}/link-planned`,
    { method: "DELETE" }
  );
  if (res.ok) {
    invalidateReferenceCache("items");
    return mapTransactionFromApi(await res.json());
  }
  if (res.status === 404) {
    return updateTransaction(
      actual.id,
      transactionToUpdatePayload(actual, { realizes_planned_id: null })
    );
  }
  throw new Error(await readError(res));
}

export async function updatePlanClosedAt(
  id: number,
  closing_date: string
): Promise<PlanOut> {
  const res = await authFetch(`${API_BASE}/plans/${id}/closed_at`, {
    method: "PATCH",
    body: JSON.stringify({ closing_date }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut>;
}

export async function closePlan(id: number): Promise<PlanOut> {
  const res = await authFetch(`${API_BASE}/plans/${id}/close`, {
    method: "PATCH",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut>;
}

export async function reopenPlan(id: number): Promise<PlanOut> {
  const res = await authFetch(`${API_BASE}/plans/${id}/reopen`, {
    method: "PATCH",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanOut>;
}

export async function deletePlan(
  id: number,
  options?: { soft_delete_planned?: boolean }
): Promise<void> {
  const params = new URLSearchParams();
  if (options?.soft_delete_planned === false) {
    params.set("soft_delete_planned", "false");
  }
  const qs = params.toString();
  const res = await authFetch(
    `${API_BASE}/plans/${id}${qs ? `?${qs}` : ""}`,
    { method: "DELETE" }
  );
  if (!res.ok) throw new Error(await readError(res));
}

export async function realizePlannedTransaction(
  id: number
): Promise<RealizePlannedOut> {
  const res = await authFetch(`${API_BASE}/transactions/${id}/realize`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  invalidateReferenceCache("items");
  const raw = (await res.json()) as { planned: unknown; actual: unknown };
  return {
    planned: mapTransactionFromApi(raw.planned),
    actual: mapTransactionFromApi(raw.actual),
  };
}

/** Закрыть плановую без фактической (SKIPPED): план в отчётах, факт 0. */
export async function skipPlannedTransaction(
  id: number
): Promise<TransactionOut> {
  const res = await authFetch(`${API_BASE}/transactions/${id}/skip`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  return mapTransactionFromApi(await res.json());
}

/** Вернуть SKIPPED плановую в открытый план. */
export async function unskipPlannedTransaction(
  id: number
): Promise<TransactionOut> {
  const res = await authFetch(`${API_BASE}/transactions/${id}/unskip`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  return mapTransactionFromApi(await res.json());
}

export async function fetchBudgets(options?: {
  include_deleted?: boolean;
  deleted_only?: boolean;
}): Promise<BudgetOut[]> {
  const params = new URLSearchParams();
  if (options?.include_deleted) params.set("include_deleted", "true");
  if (options?.deleted_only) params.set("deleted_only", "true");
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/budgets${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json() as unknown[];
  return raw.map(mapBudgetFromApi);
}
/** @deprecated используйте fetchBudgets */
export const fetchGoals = fetchBudgets;

export type BudgetProgressPeriod = {
  start_date: string;
  end_date: string;
  /** Факт в базовой валюте пользователя (legacy-имя поля). */
  rub_cents: number;
  /** Факт в валюте бюджета. */
  amount_cents?: number;
};
/** @deprecated используйте BudgetProgressPeriod */
export type GoalProgressPeriod = BudgetProgressPeriod;

export type BudgetProgress = {
  goal_id: number;
  /** Валюта, в которой создан бюджет. */
  currency_code?: string;
  base_currency?: string;
  /** Факт в базовой валюте пользователя (legacy-имя поля). */
  rub_cents: number;
  /** Факт в валюте бюджета. */
  amount_cents?: number;
  history: BudgetProgressPeriod[];
};

export type BudgetHistoryPeriod = {
  start_date: string;
  end_date: string;
  /** Лимит, который действовал в периоде, в базовой валюте (legacy-имя поля). */
  plan_rub: number;
  /** Лимит в валюте бюджета. */
  plan_amount?: number;
  /** Факт по категории за период, в базовой валюте (legacy-имя поля). */
  rub_cents: number;
  /** Факт по категории за период, в валюте бюджета. */
  amount_cents?: number;
  is_current: boolean;
};
/** @deprecated используйте BudgetProgress */
export type GoalProgress = BudgetProgress;

export async function fetchBudgetHistory(id: number): Promise<BudgetHistoryPeriod[]> {
  const res = await authFetch(`${API_BASE}/budgets/${id}/history`);
  if (!res.ok) throw new Error(await readError(res));
  const data = (await res.json()) as { periods?: BudgetHistoryPeriod[] };
  return data.periods ?? [];
}

export async function fetchBudgetProgress(options?: {
  include_deleted?: boolean;
  include_history?: boolean;
}): Promise<BudgetProgress[]> {
  const params = new URLSearchParams();
  if (options?.include_deleted) params.set("include_deleted", "true");
  if (options?.include_history) params.set("include_history", "true");
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/budgets/progress${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
/** @deprecated используйте fetchBudgetProgress */
export const fetchGoalProgress = fetchBudgetProgress;

function currentBaseCurrencyCode(): string {
  if (typeof window === "undefined") return "RUB";
  try {
    const raw = window.localStorage.getItem("finapp-base-currency") || "RUB";
    const code = raw.trim().toUpperCase();
    return code.length === 3 ? code : "RUB";
  } catch {
    return "RUB";
  }
}

export async function createBudget(payload: BudgetCreate): Promise<BudgetOut> {
  const { amount, ...rest } = payload;
  const body = {
    ...rest,
    currency_code: payload.currency_code ?? currentBaseCurrencyCode(),
    amount_rub: amount,
    ...(payload.source ? { source: payload.source } : {}),
  };
  const res = await authFetch(`${API_BASE}/budgets`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json();
  return mapBudgetFromApi(raw);
}
/** @deprecated используйте createBudget */
export const createGoal = createBudget;

export async function updateBudget(
  id: number,
  payload: BudgetCreate
): Promise<BudgetOut> {
  const { amount, ...rest } = payload;
  const body = {
    ...rest,
    currency_code: payload.currency_code ?? currentBaseCurrencyCode(),
    amount_rub: amount,
    ...(payload.source ? { source: payload.source } : {}),
  };
  const res = await authFetch(`${API_BASE}/budgets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json();
  return mapBudgetFromApi(raw);
}
/** @deprecated используйте updateBudget */
export const updateGoal = updateBudget;

export async function updateBudgetReminders(
  id: number,
  statusRemindersEnabled: boolean
): Promise<BudgetOut> {
  const res = await authFetch(`${API_BASE}/budgets/${id}/reminders`, {
    method: "PATCH",
    body: JSON.stringify({ status_reminders_enabled: statusRemindersEnabled }),
  });
  if (!res.ok) throw new Error(await readError(res));
  const raw = await res.json();
  return mapBudgetFromApi(raw);
}

export async function deleteBudget(id: number): Promise<void> {
  const res = await authFetch(`${API_BASE}/budgets/${id}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
}
/** @deprecated используйте deleteBudget */
export const deleteGoal = deleteBudget;

export async function updateBudgetDeletedAt(
  id: number,
  deleted_date: string
): Promise<BudgetOut> {
  const res = await authFetch(`${API_BASE}/budgets/${id}/deleted_at`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deleted_date }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return mapBudgetFromApi(await res.json());
}
/** @deprecated используйте updateBudgetDeletedAt */
export const updateGoalDeletedAt = updateBudgetDeletedAt;

/* ─── AI chat (DeepSeek / Yandex AI Studio BYOK) ─── */

export type AiConnectionOut = {
  provider: string;
  has_key: boolean;
  platform_available?: boolean;
  chat_available?: boolean;
  default_model?: string | null;
  base_url?: string | null;
  folder_id?: string | null;
  updated_at?: string | null;
};

export type AiProviderTokenUsage = {
  provider: string;
  used_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  credits_micro: number;
};

export type AiTokenUsageOut = {
  used_tokens: number;
  platform_used_tokens: number;
  byok_used_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  quota_tokens: number;
  remaining_tokens: number | null;
  quota_exhausted: boolean;
  used_credits_micro: number;
  platform_used_credits_micro: number;
  byok_used_credits_micro: number;
  monthly_limit_credits_micro: number;
  remaining_credits_micro: number | null;
  period_start?: string | null;
  period_end?: string | null;
  period_timezone?: string | null;
  byok_by_provider?: Record<string, AiProviderTokenUsage>;
};

export function isAiConnectionReady(
  conn?: AiConnectionOut | null
): conn is AiConnectionOut {
  if (!conn) return false;
  if (typeof conn.chat_available === "boolean") return conn.chat_available;
  return Boolean(conn.has_key || conn.platform_available);
}

export type AiThreadOut = {
  id: number;
  title: string;
  provider: string;
  model: string;
  is_primary?: boolean;
  has_summary?: boolean;
  created_at: string;
  updated_at: string;
};

export type AiConversationOut = {
  id: number;
  title: string;
  provider: string;
  model: string;
  has_summary?: boolean;
  created_at: string;
  updated_at: string;
  unread_count?: number;
};

export type AiPersonaOut = {
  id: string;
  display_name: string;
  short_bio: string;
  avatar_key: string;
};

export type AiAttachmentOut = {
  filename: string;
  mime?: string | null;
  kind?: "text" | "image";
  char_count: number;
  /** Base64 без data:-префикса — для миниатюр изображений в ленте. */
  data_base64?: string | null;
};

export type AiAttachmentIn = {
  filename: string;
  mime?: string | null;
  kind: "text" | "image";
  text?: string;
  data_base64?: string | null;
  char_count?: number;
};

export type AiMessageUsage = {
  input_cache_tokens: number;
  input_cache_miss_tokens: number;
  output_tokens: number;
  total_tokens: number;
  credits_micro?: number;
  calls?: number;
};

export type AiMessageOut = {
  id: number;
  role: string;
  content?: string | null;
  tool_call_id?: string | null;
  name?: string | null;
  tool_calls_json?: unknown;
  ui_cards?: AiEntityCard[];
  quick_replies?: string[];
  attachments?: AiAttachmentOut[];
  persona_id?: string | null;
  usage?: AiMessageUsage | null;
  created_at: string;
};

export type AiMessagesPageOut = {
  items: AiMessageOut[];
  has_more: boolean;
};

export type AiToolTraceItem = {
  name: string;
  ok: boolean;
  summary?: string | null;
};

export type AiEntityCard = {
  kind: string;
  payload: Record<string, unknown>;
};

export type AiMessageSendResponse = {
  user_message: AiMessageOut;
  assistant_message: AiMessageOut;
  tool_trace: AiToolTraceItem[];
  entity_cards?: AiEntityCard[];
  thread: AiThreadOut;
  conversation?: AiConversationOut | null;
};

export async function fetchAiTokenUsage(): Promise<AiTokenUsageOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/usage`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAiDeepseekConnection(): Promise<AiConnectionOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/connections/deepseek`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function putAiDeepseekConnection(payload: {
  api_key: string;
  default_model?: string;
  base_url?: string | null;
}): Promise<AiConnectionOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/connections/deepseek`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteAiDeepseekConnection(): Promise<AiConnectionOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/connections/deepseek`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAiYandexConnection(): Promise<AiConnectionOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/connections/yandex`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function putAiYandexConnection(payload: {
  api_key: string;
  folder_id: string;
  default_model?: string;
  base_url?: string | null;
}): Promise<AiConnectionOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/connections/yandex`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteAiYandexConnection(): Promise<AiConnectionOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/connections/yandex`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAiPersonas(): Promise<AiPersonaOut[]> {
  const res = await authFetch(`${API_BASE}/users/me/ai/personas`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAiConversation(): Promise<AiConversationOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/conversation`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function markAiConversationRead(): Promise<AiConversationOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/conversation/read`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAiConversationMessages(params?: {
  beforeId?: number;
  afterId?: number;
  limit?: number;
}): Promise<AiMessagesPageOut> {
  const qs = new URLSearchParams();
  if (params?.beforeId != null) qs.set("before_id", String(params.beforeId));
  if (params?.afterId != null) qs.set("after_id", String(params.afterId));
  if (params?.limit != null) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await authFetch(
    `${API_BASE}/users/me/ai/conversation/messages${suffix}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function startAiChatOnboarding(): Promise<{ step: string | null }> {
  const res = await authFetch(`${API_BASE}/users/me/ai/chat-onboarding/start`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function fetchAiChatOnboarding(): Promise<{ step: string | null }> {
  const res = await authFetch(`${API_BASE}/users/me/ai/chat-onboarding`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function greetAiChatOnboarding(): Promise<AiMessageOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/chat-onboarding/greet`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function sendAiConversationMessage(payload: {
  content: string;
  model?: string;
  provider?: string;
  attachments?: AiAttachmentIn[];
}): Promise<AiMessageSendResponse> {
  const res = await authFetch(`${API_BASE}/users/me/ai/conversation/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** @deprecated unified chat — use fetchAiConversation */
export async function fetchAiThreads(): Promise<AiThreadOut[]> {
  const res = await authFetch(`${API_BASE}/users/me/ai/threads`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** @deprecated unified chat — use fetchAiConversation */
export async function createAiThread(payload?: {
  title?: string;
  model?: string;
  provider?: string;
}): Promise<AiThreadOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/threads`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteAiThread(threadId: number): Promise<void> {
  const res = await authFetch(`${API_BASE}/users/me/ai/threads/${threadId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
}

export async function patchAiThread(
  threadId: number,
  payload: { title?: string; model?: string; provider?: string }
): Promise<AiThreadOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/threads/${threadId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** @deprecated unified chat — use fetchAiConversationMessages */
export async function fetchAiMessages(threadId: number): Promise<AiMessageOut[]> {
  const res = await authFetch(
    `${API_BASE}/users/me/ai/threads/${threadId}/messages`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** @deprecated unified chat — use sendAiConversationMessage */
export async function sendAiMessage(
  threadId: number,
  payload: {
    content: string;
    model?: string;
    provider?: string;
    attachments?: AiAttachmentIn[];
  }
): Promise<AiMessageSendResponse> {
  const res = await authFetch(
    `${API_BASE}/users/me/ai/threads/${threadId}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type AiDashboardBriefOut = {
  text: string;
  source: "ai" | "fallback";
};

export type PlanSnapshotReason = "period_start" | "on_change" | "manual";
export type PlanSnapshotPeriodType = "WEEKLY" | "MONTHLY" | "YEARLY";
export type PlanSnapshotSection = "plans" | "planned_transactions" | "budgets";

export type PlanSnapshotSummary = {
  plans_count: number;
  planned_count: number;
  planned_amount_by_currency: Record<string, number>;
  budgets_count: number;
  budgets_target_rub: number;
};

export type PlanSnapshotListItem = {
  id: number;
  as_of: string;
  reason: PlanSnapshotReason;
  period_type: PlanSnapshotPeriodType | null;
  period_key: string | null;
  label: string | null;
  comment: string | null;
  created_at: string;
  summary: PlanSnapshotSummary;
  content_hash: string;
};

export type PlanSnapshotOut = PlanSnapshotListItem & {
  payload: {
    sections: {
      plans?: Array<{
        id: number;
        name: string;
        direction: string;
        comment: string | null;
      }>;
      planned_transactions?: Array<{
        id: number;
        plan_id: number | null;
        date: string;
        amount_minor: number;
        /** Сумма в базовой валюте пользователя (заполняется API при отдаче среза). */
        amount_base_minor?: number | null;
        currency: string;
        category_id: number | null;
        direction: string;
        status: string;
        comment: string | null;
        parent_id: number | null;
        is_split_parent?: boolean;
      }>;
      budgets?: Array<{
        id: number;
        name: string;
        period: string;
        category_id: number;
        amount_rub: number;
        /** Сумма бюджета в базовой валюте пользователя (заполняется API при отдаче среза). */
        amount_base?: number | null;
        currency_code?: string;
        custom_start_date: string | null;
        custom_end_date: string | null;
      }>;
    };
    base_currency?: string;
    summary: PlanSnapshotSummary;
  };
};

export type PlanSnapshotCompareOut = {
  snapshot: PlanSnapshotListItem;
  period_type: PlanSnapshotPeriodType;
  period_key: string;
  start_date: string;
  end_date: string;
  sections: {
    plans?: {
      plans_count: number;
      planned_count: number;
      planned_amount_by_currency: Record<string, number>;
      actual_amount_by_currency: Record<string, number>;
      realized_planned_count: number;
      unrealized_planned_count: number;
      amounts: Array<{
        currency: string;
        planned_minor: number;
        actual_minor: number;
        delta_minor: number;
      }>;
      planned_transactions: Array<Record<string, unknown>>;
      realizing_actuals: Array<Record<string, unknown>>;
    };
    budgets?: {
      budgets_count: number;
      budgets_target_rub: number;
      budgets_actual_rub: number;
      delta_rub: number;
      items: Array<{
        id: number;
        name: string;
        period: string;
        category_id: number;
        target_rub: number;
        actual_rub: number;
        delta_rub: number;
      }>;
    };
  };
};

export async function fetchPlanSnapshots(params?: {
  reason?: PlanSnapshotReason;
  period_type?: PlanSnapshotPeriodType;
  period_key?: string;
  ensure_baselines?: boolean;
  limit?: number;
  offset?: number;
}): Promise<PlanSnapshotListItem[]> {
  const qs = new URLSearchParams();
  if (params?.reason) qs.set("reason", params.reason);
  if (params?.period_type) qs.set("period_type", params.period_type);
  if (params?.period_key) qs.set("period_key", params.period_key);
  if (params?.ensure_baselines === false) qs.set("ensure_baselines", "false");
  if (params?.limit != null) qs.set("limit", String(params.limit));
  if (params?.offset != null) qs.set("offset", String(params.offset));
  const res = await authFetch(
    `${API_BASE}/plan-snapshots${qs.toString() ? `?${qs}` : ""}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanSnapshotListItem[]>;
}

export async function fetchPlanSnapshot(
  id: number,
  sections?: PlanSnapshotSection[]
): Promise<PlanSnapshotOut> {
  const qs = new URLSearchParams();
  if (sections?.length) qs.set("sections", sections.join(","));
  const res = await authFetch(
    `${API_BASE}/plan-snapshots/${id}${qs.toString() ? `?${qs}` : ""}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanSnapshotOut>;
}

export type PlanSnapshotImportItem = {
  as_of: string;
  reason: PlanSnapshotReason;
  period_type?: PlanSnapshotPeriodType | null;
  period_key?: string | null;
  label?: string | null;
  comment?: string | null;
  payload: Record<string, unknown>;
};

export async function importPlanSnapshots(snapshots: PlanSnapshotImportItem[]): Promise<{
  imported: number;
  skipped: number;
}> {
  const res = await authFetch(`${API_BASE}/plan-snapshots/import`, {
    method: "POST",
    body: JSON.stringify({ snapshots }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<{ imported: number; skipped: number }>;
}

export async function createPlanSnapshot(options?: {
  label?: string | null;
  comment?: string | null;
}): Promise<PlanSnapshotOut> {
  const res = await authFetch(`${API_BASE}/plan-snapshots`, {
    method: "POST",
    body: JSON.stringify({
      label: options?.label ?? null,
      comment: options?.comment ?? null,
    }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanSnapshotOut>;
}

export async function updatePlanSnapshot(
  id: number,
  data: { label?: string | null; comment?: string | null }
): Promise<PlanSnapshotOut> {
  const body: Record<string, string | null> = {};
  if ("label" in data) body.label = data.label ?? null;
  if ("comment" in data) body.comment = data.comment ?? null;
  const res = await authFetch(`${API_BASE}/plan-snapshots/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanSnapshotOut>;
}

export async function deletePlanSnapshot(id: number): Promise<void> {
  const res = await authFetch(`${API_BASE}/plan-snapshots/${id}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await readError(res));
}

export async function comparePlanSnapshot(
  id: number,
  periodType: PlanSnapshotPeriodType,
  periodKey: string,
  sections?: PlanSnapshotSection[]
): Promise<PlanSnapshotCompareOut> {
  const qs = new URLSearchParams();
  qs.set("period_type", periodType);
  qs.set("period_key", periodKey);
  if (sections?.length) qs.set("sections", sections.join(","));
  const res = await authFetch(
    `${API_BASE}/plan-snapshots/${id}/compare?${qs}`
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanSnapshotCompareOut>;
}

export type PlanSnapshotDiffChangeKind = "added" | "removed" | "changed";

export type PlanSnapshotDiffFieldChange = {
  field: string;
  from_value: unknown;
  to_value: unknown;
};

export type PlanSnapshotDiffItem = {
  kind: PlanSnapshotDiffChangeKind;
  id: number;
  from_entity: Record<string, unknown> | null;
  to_entity: Record<string, unknown> | null;
  changes: PlanSnapshotDiffFieldChange[];
};

export type PlanSnapshotDiffSection = {
  added_count: number;
  removed_count: number;
  changed_count: number;
  items: PlanSnapshotDiffItem[];
};

export type PlanSnapshotDiffSummary = {
  plans_count_delta: number;
  planned_count_delta: number;
  planned_amount_delta_by_currency: Record<string, number>;
  budgets_count_delta: number;
  budgets_target_rub_delta: number;
  total_changes: number;
};

export type PlanSnapshotDiffPlanRef = {
  name: string;
  direction: string;
};

export type PlanSnapshotDiffOut = {
  from_snapshot: PlanSnapshotListItem;
  to_snapshot: PlanSnapshotListItem;
  identical: boolean;
  summary: PlanSnapshotDiffSummary;
  sections: {
    plans?: PlanSnapshotDiffSection;
    planned_transactions?: PlanSnapshotDiffSection;
    budgets?: PlanSnapshotDiffSection;
  };
  /** id плана → имя/направление из обоих срезов (в т.ч. неизменённые планы). */
  plans_by_id?: Record<string, PlanSnapshotDiffPlanRef>;
};

/** Дельта между двумя срезами (только отличия). */
export async function diffPlanSnapshots(
  fromId: number,
  toId: number
): Promise<PlanSnapshotDiffOut> {
  const qs = new URLSearchParams();
  qs.set("from_id", String(fromId));
  qs.set("to_id", String(toId));
  const res = await authFetch(`${API_BASE}/plan-snapshots/diff?${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanSnapshotDiffOut>;
}

export type PlanFactDirectionTotals = {
  planned_rub: number;
  actual_rub: number;
  delta_rub: number;
};

export type PlanFactTimelineBucket = {
  key: string;
  label: string;
  planned_rub: number;
  actual_rub: number;
};

export type PlanFactLiveCompareOut = {
  granularity: PlanSnapshotPeriodType;
  start_date: string;
  end_date: string;
  snapshot_id?: number | null;
  snapshot_as_of?: string | null;
  snapshot_label?: string | null;
  payments: {
    income: PlanFactDirectionTotals;
    expense: PlanFactDirectionTotals;
    timeline: PlanFactTimelineBucket[];
  };
  budgets: {
    budgets_count: number;
    budgets_target_rub: number;
    budgets_actual_rub: number;
    delta_rub: number;
    items: Array<{
      id: number;
      name: string;
      period: string;
      category_id: number;
      target_rub: number;
      actual_rub: number;
      delta_rub: number;
    }>;
  };
};

/** Сравнение плана с фактом: нарезка отдельно, период (date_from..date_to) отдельно. */
export async function fetchPlanFactLiveCompare(params: {
  granularity: PlanSnapshotPeriodType;
  dateFrom: string;
  dateTo: string;
  snapshotId?: number | null;
}): Promise<PlanFactLiveCompareOut> {
  const qs = new URLSearchParams({
    granularity: params.granularity,
    date_from: params.dateFrom,
    date_to: params.dateTo,
  });
  if (params.snapshotId != null) qs.set("snapshot_id", String(params.snapshotId));
  const res = await authFetch(`${API_BASE}/plan-snapshots/live-compare?${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanFactLiveCompareOut>;
}

export type PlanFactTableRow = {
  category_id: number;
  category_name: string;
  direction: "INCOME" | "EXPENSE";
  planned_rub: number;
  budget_rub: number;
  month_budget_remaining_rub: number | null;
  year_budget_remaining_rub: number | null;
  fact_rub: number;
  children?: PlanFactTableRow[];
};

export type PlanFactTableOut = {
  period_type: PlanSnapshotPeriodType;
  period_key: string;
  start_date: string;
  end_date: string;
  snapshot_id?: number | null;
  snapshot_as_of?: string | null;
  snapshot_label?: string | null;
  show_month_remainder: boolean;
  show_year_remainder: boolean;
  rows: PlanFactTableRow[];
  totals: PlanFactTableRow;
};

/** Таблица факт-план по категориям за целый период (неделя / месяц / год). */
export async function fetchPlanFactTable(params: {
  periodType?: PlanSnapshotPeriodType;
  periodKey?: string;
  dateFrom?: string;
  dateTo?: string;
  snapshotId?: number | null;
}): Promise<PlanFactTableOut> {
  const qs = new URLSearchParams();
  if (params.dateFrom && params.dateTo) {
    qs.set("date_from", params.dateFrom);
    qs.set("date_to", params.dateTo);
  } else if (params.periodType && params.periodKey) {
    qs.set("period_type", params.periodType);
    qs.set("period_key", params.periodKey);
  }
  if (params.snapshotId != null) qs.set("snapshot_id", String(params.snapshotId));
  const res = await authFetch(`${API_BASE}/plan-snapshots/plan-fact-table?${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<PlanFactTableOut>;
}

export type CategoryPlanFactPlannedSummary = {
  scheduled_count: number;
  scheduled_amount_rub: number;
  realized_count: number;
  realized_planned_amount_rub: number;
  realized_actual_amount_rub: number;
  skipped_count: number;
  skipped_amount_rub: number;
  overdue_in_period_count: number;
  overdue_in_period_amount_rub: number;
  upcoming_count: number;
  upcoming_amount_rub: number;
  overdue_total_count: number;
  overdue_total_amount_rub: number;
  overdue_before_period_count: number;
  overdue_before_period_amount_rub: number;
};

export type CategoryPlanFactActualSummary = {
  total_count: number;
  total_amount_rub: number;
  linked_count: number;
  linked_amount_rub: number;
  linked_to_period_planned_count: number;
  linked_to_period_planned_amount_rub: number;
  linked_to_overdue_planned_count: number;
  linked_to_overdue_planned_amount_rub: number;
  linked_to_other_planned_count: number;
  linked_to_other_planned_amount_rub: number;
  linked_late_count: number;
  linked_late_amount_rub: number;
  unlinked_count: number;
  unlinked_amount_rub: number;
};

export type CategoryPlanFactBudgetItem = {
  id: number;
  name: string;
  period: string;
  category_id: number;
  category_name: string;
  is_longer_period: boolean;
  period_start: string;
  period_end: string;
  target_rub: number;
  actual_rub: number;
  remaining_rub: number;
  excess_rub: number;
  execution_percent: number;
};

export type CategoryPlanFactPlannedItem = {
  id: number;
  planned_date: string;
  amount_rub: number;
  category_id: number | null;
  category_name: string | null;
  comment: string | null;
  status: string;
  state: "realized" | "skipped" | "overdue" | "upcoming";
  in_selected_period: boolean;
  linked_actual_id: number | null;
  linked_actual_date: string | null;
  linked_actual_amount_rub: number | null;
};

export type CategoryPlanFactActualItem = {
  id: number;
  actual_date: string;
  amount_rub: number;
  category_id: number | null;
  category_name: string | null;
  comment: string | null;
  link_kind: "period" | "overdue" | "future" | "unlinked";
  linked_planned_id: number | null;
  linked_planned_date: string | null;
  linked_planned_amount_rub: number | null;
  is_late: boolean;
};

export type CategoryPlanFactOut = {
  category: {
    id: number;
    name: string;
    scope: string;
    direction: "INCOME" | "EXPENSE";
  };
  period_type: PlanSnapshotPeriodType;
  period_key: string;
  start_date: string;
  end_date: string;
  fact_end_date: string;
  today: string;
  base_currency: string;
  planned: CategoryPlanFactPlannedSummary;
  actual: CategoryPlanFactActualSummary;
  budgets: {
    period_budgets: CategoryPlanFactBudgetItem[];
    longer_budgets: CategoryPlanFactBudgetItem[];
  };
  planned_items: CategoryPlanFactPlannedItem[];
  overdue_items: CategoryPlanFactPlannedItem[];
  actual_items: CategoryPlanFactActualItem[];
};

/** План-факт по одной категории: планы, просрочка, бюджеты и факт. */
export async function fetchCategoryPlanFact(params: {
  categoryId: number;
  periodType?: PlanSnapshotPeriodType;
  periodKey?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<CategoryPlanFactOut> {
  const qs = new URLSearchParams({ category_id: String(params.categoryId) });
  if (params.dateFrom && params.dateTo) {
    qs.set("date_from", params.dateFrom);
    qs.set("date_to", params.dateTo);
  } else if (params.periodType && params.periodKey) {
    qs.set("period_type", params.periodType);
    qs.set("period_key", params.periodKey);
  }
  const res = await authFetch(`${API_BASE}/reports/category-plan-fact?${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<CategoryPlanFactOut>;
}

export type CapitalStructureItemOut = {
  id: number;
  name: string;
  kind: ItemKind;
  type_code: string;
  card_kind: CardKind | null;
  counterparty_id: number | null;
  currency_code: string;
  value_rub_cents: number | null;
  value_currency_cents: number | null;
};

export type CapitalStructureGroupOut = {
  type_code: string;
  kind: ItemKind;
  total_rub_cents: number;
  items: CapitalStructureItemOut[];
};

export type CapitalStructureSideOut = {
  total_rub_cents: number;
  groups: CapitalStructureGroupOut[];
};

export type CapitalStructureOut = {
  date: string;
  assets: CapitalStructureSideOut;
  liabilities: CapitalStructureSideOut;
  net_rub_cents: number;
  base_currency?: string;
  unvalued_items: CapitalStructureItemOut[];
};

export type CapitalStructureLayers = {
  fact: boolean;
  planned: boolean;
  overdue: boolean;
  budgets: boolean;
};

/** Структура капитала на выбранную дату: активы и обязательства по видам. */
export async function fetchCapitalStructure(
  dateKey: string,
  layers?: Partial<CapitalStructureLayers>
): Promise<CapitalStructureOut> {
  const qs = new URLSearchParams({ date: dateKey });
  if (layers) {
    (["fact", "planned", "overdue", "budgets"] as const).forEach((key) => {
      if (layers[key] != null) qs.set(key, layers[key] ? "true" : "false");
    });
  }
  const res = await authFetch(`${API_BASE}/reports/capital-structure?${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<CapitalStructureOut>;
}

export type CapitalChangeOperationOut = {
  transaction_id: number | null;
  date: string;
  description: string | null;
  category_id: number | null;
  category_name: string | null;
  amount_rub_cents: number;
  direction: string | null;
  primary_item_id: number | null;
  primary_item_name: string | null;
  related_item_id: number | null;
  related_item_name: string | null;
};

export type CapitalChangeObjectOut = {
  item_id: number | null;
  name: string;
  kind: ItemKind | null;
  type_code: string | null;
  currency_code: string | null;
  amount_rub_cents: number;
  operations: CapitalChangeOperationOut[];
};

export type CapitalChangeFactorOut = {
  key: string;
  label: string;
  description: string;
  amount_rub_cents: number;
  objects: CapitalChangeObjectOut[];
};

export type CapitalChangeUnvaluedOut = {
  id: number;
  name: string;
  kind: ItemKind;
  date: string;
  currency_code: string;
  reason: string;
};

export type CapitalChangeFactorsOut = {
  base_currency?: string;
  date_from: string;
  date_to: string;
  opening_rub_cents: number;
  closing_rub_cents: number;
  change_rub_cents: number;
  opening_assets_rub_cents: number;
  opening_liabilities_rub_cents: number;
  closing_assets_rub_cents: number;
  closing_liabilities_rub_cents: number;
  factors: CapitalChangeFactorOut[];
  unvalued_items: CapitalChangeUnvaluedOut[];
  has_data: boolean;
  reconciled: boolean;
};

/** Факторы изменения капитала между двумя датами (Waterfall). */
export async function fetchCapitalChangeFactors(
  dateFromKey: string,
  dateToKey: string,
  itemIds?: number[]
): Promise<CapitalChangeFactorsOut> {
  const qs = new URLSearchParams({
    date_from: dateFromKey,
    date_to: dateToKey,
  });
  (itemIds ?? []).forEach((id) => qs.append("item_ids", String(id)));
  const res = await authFetch(`${API_BASE}/reports/capital-change-factors?${qs}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<CapitalChangeFactorsOut>;
}

/** Совет ИИ-помощника на дашборде. Суммы — в рублях. */
export async function fetchAiDashboardBrief(payload: {
  net_worth_rub?: number | null;
  assets_rub?: number | null;
  liabilities_rub?: number | null;
  income_rub?: number | null;
  expense_rub?: number | null;
  period_label?: string | null;
  previous_tips?: string[];
  focus_hint?: string | null;
}): Promise<AiDashboardBriefOut> {
  const res = await authFetch(`${API_BASE}/users/me/ai/dashboard-brief`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
