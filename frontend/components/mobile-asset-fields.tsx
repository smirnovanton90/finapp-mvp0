"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { AssetCard } from "@/components/asset-card";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { MobileFieldChoiceButton } from "@/components/mobile-field-flow-shell";
import { MobileSearchField } from "@/components/mobile-search-field";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { ChipsInput } from "@/components/ui/chips-input";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { DateInput } from "@/components/ui/date-input";
import { Table, TableBody } from "@/components/ui/table";
import {
  ASSET_TYPES,
  ALLOWED_PHOTO_TYPES,
  ITEM_SECTIONS,
  LIABILITY_TYPES,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_DIM,
  getDefaultPrimaryValueKind,
  getPrimaryValueLabel,
  getTodayDateKey,
} from "@/lib/asset-item-form-constants";
import {
  API_BASE,
  fetchMarketInstrumentDetails,
  fetchMarketInstruments,
  type CardKind,
  type CounterpartyOut,
  type CurrencyOut,
  type ItemKind,
  type ItemOut,
  type MarketBoardOut,
  type MarketInstrumentOut,
  type PaymentAmountKind,
  type RepaymentType,
  type TransactionOut,
} from "@/lib/api";
import {
  ACTUALIZATION_FREQUENCY_OPTIONS,
  type ActualizationFrequency,
} from "@/lib/actualization";
import { ACCENT_FILL_LIGHT, ACCENT_FILL_LIGHT_SOLID, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { assetIconPath, assetSectionIconPath, contactsIconPath } from "@/lib/image-paths";
import { formatRubInput } from "@/lib/format-rub";
import { buildCategoryLookup } from "@/lib/categories";
import { getItemTypeLabel } from "@/lib/item-types";
import { cn } from "@/lib/utils";

export type AssetFieldId = "name" | "openDate" | "currency" | "actualization";

export const ASSET_FIELD_META: Record<AssetFieldId, { title: string; description: string; editLabel: string }> = {
  name: {
    title: "Как его назвать?",
    description: "Так вы легко найдёте актив в списке и отчётах.",
    editLabel: "Название",
  },
  openDate: {
    title: "Когда появился актив?",
    description: "С этой даты начнётся его история в приложении.",
    editLabel: "Дата появления",
  },
  currency: {
    title: "В какой валюте?",
    description: "Все суммы по активу будут отображаться в этой валюте.",
    editLabel: "Валюта",
  },
  actualization: {
    title: "Как часто актуализировать?",
    description: "Финатик напомнит сверить остаток или стоимость. Можно выбрать «Не актуализировать».",
    editLabel: "Частота актуализации",
  },
};

/** Все виды активов, включая MOEX и крипту (мобильный визард). */
export const MOBILE_ASSET_TYPES = ASSET_TYPES;

export function AssetKindField({
  value,
  onChange,
}: {
  value: ItemKind | null;
  onChange: (kind: ItemKind) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MobileFieldChoiceButton
        selected={value === "ASSET"}
        onClick={() => onChange("ASSET")}
        title="Актив"
        description="То, чем вы владеете: деньги, имущество, инвестиции."
        icon={
          <Image
            src={assetSectionIconPath("cash_assets")}
            alt=""
            width={40}
            height={40}
            unoptimized
            className="size-10 object-contain"
          />
        }
      />
      <MobileFieldChoiceButton
        selected={value === "LIABILITY"}
        onClick={() => onChange("LIABILITY")}
        title="Обязательство"
        description="То, что вы должны: кредиты, долги, платежи."
        icon={
          <Image
            src={assetSectionIconPath("credit_liabilities")}
            alt=""
            width={40}
            height={40}
            unoptimized
            className="size-10 object-contain"
          />
        }
      />
    </div>
  );
}

export function AssetSectionField({
  kind,
  value,
  onChange,
}: {
  kind: ItemKind;
  value: string;
  onChange: (sectionId: string) => void;
}) {
  const options = ITEM_SECTIONS.filter((section) => section.kind === kind);
  return (
    <div className="flex flex-col gap-2">
      {options.map((section) => (
        <MobileFieldChoiceButton
          key={section.id}
          selected={value === section.id}
          onClick={() => onChange(section.id)}
          title={section.label}
          icon={
            <Image
              src={assetSectionIconPath(section.id)}
              alt=""
              width={40}
              height={40}
              unoptimized
              className="size-10 object-contain"
            />
          }
        />
      ))}
    </div>
  );
}

export function AssetTypeField({
  kind,
  sectionId,
  value,
  onChange,
}: {
  kind: ItemKind;
  sectionId: string;
  value: string;
  onChange: (typeCode: string) => void;
}) {
  const section = ITEM_SECTIONS.find((item) => item.id === sectionId);
  const source = kind === "LIABILITY" ? LIABILITY_TYPES : MOBILE_ASSET_TYPES;
  const options = source.filter((type) => section?.typeCodes.includes(type.code));
  return (
    <div className="flex flex-col gap-2">
      {options.map((type) => (
        <MobileFieldChoiceButton
          key={type.code}
          selected={value === type.code}
          onClick={() => onChange(type.code)}
          title={type.label}
          icon={
            <Image
              src={assetIconPath(type.code, "png")!}
              alt=""
              width={40}
              height={40}
              className="size-10 object-contain"
            />
          }
        />
      ))}
    </div>
  );
}

export function AssetNameField({
  value,
  onChange,
  onSubmit,
  placeholder,
  typeCode,
  autoFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  /** Код выбранного вида актива/обязательства — 3D-иконка слева. */
  typeCode?: string | null;
  autoFocus?: boolean;
}) {
  const iconSrc = typeCode ? assetIconPath(typeCode, "png") : null;
  return (
    <MobileSearchField
      value={value}
      onChange={onChange}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={
        iconSrc ? (
          <img
            src={iconSrc}
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain"
          />
        ) : undefined
      }
      placeholder={placeholder ?? "Название"}
      aria-label="Название"
      clearAriaLabel="Очистить название"
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function AssetCurrencyField({
  currencies,
  value,
  onChange,
  autoOpen = false,
  disabled = false,
}: {
  currencies: CurrencyOut[];
  value: string;
  onChange: (code: string) => void;
  /** Открывать поиск сразу при монтировании (по умолчанию нет — сначала поле, клик открывает). */
  autoOpen?: boolean;
  disabled?: boolean;
}) {
  const primaryOrder = ["RUB", "USD", "EUR", "CNY", "JPY"];
  const options = useMemo(() => {
    const unique = new Map(currencies.map((currency) => [currency.iso_char_code, currency]));
    if (!unique.has("RUB")) {
      unique.set("RUB", {
        iso_char_code: "RUB",
        iso_num_code: "643",
        nominal: 1,
        name: "Российский рубль",
        eng_name: "Russian ruble",
      });
    }
    return [...unique.values()].sort((a, b) => {
      const aIndex = primaryOrder.indexOf(a.iso_char_code);
      const bIndex = primaryOrder.indexOf(b.iso_char_code);
      if (aIndex >= 0 || bIndex >= 0) {
        return (aIndex < 0 ? primaryOrder.length : aIndex) - (bIndex < 0 ? primaryOrder.length : bIndex);
      }
      return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
    });
  }, [currencies]);

  const selected = useMemo(
    () => options.find((currency) => currency.iso_char_code === value) ?? null,
    [options, value]
  );

  return (
    <MobileSearchSelectOverlay
      autoOpen={autoOpen}
      value={selected}
      options={options}
      getOptionLabel={(currency) =>
        `${currency.name} ${currency.eng_name} ${currency.iso_char_code}`
      }
      getOptionKey={(currency) => currency.iso_char_code}
      onSelect={(currency) => onChange(currency.iso_char_code)}
      placeholder="Выберите валюту"
      searchPlaceholder="Валюта"
      ariaLabel="Валюта"
      emptyMessage="Нет валют"
      noResultsMessage="Ничего не найдено"
      disabled={disabled}
      renderTriggerContent={(currency) => (
        <>
          <CurrencyChip code={currency.iso_char_code} />
          <span className="min-w-0 flex-1 truncate" style={{ color: ACTIVE_TEXT_DARK }}>
            {currency.name}
          </span>
        </>
      )}
      renderOption={(currency) => (
        <>
          <CurrencyChip code={currency.iso_char_code} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
              {currency.name}
            </span>
            <span className="mt-0.5 block truncate text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {currency.iso_char_code}
              {currency.eng_name ? ` · ${currency.eng_name}` : ""}
            </span>
          </span>
        </>
      )}
    />
  );
}

export function AssetDateField({
  value,
  onChange,
  onComplete,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <DateInput
      className="w-full"
      value={value}
      onChange={onChange}
      onComplete={onComplete}
    />
  );
}

export function AssetBalanceField({
  value,
  onChange,
  onSubmit,
  currencyCode = "RUB",
  autoFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  currencyCode?: string;
  autoFocus?: boolean;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={(next) => onChange(formatRubInput(next))}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={<CurrencyChip code={currencyCode} />}
      inputMode="decimal"
      placeholder="0"
      aria-label="Баланс"
      clearAriaLabel="Очистить баланс"
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function formatOpenDateLabel(dateKey: string) {
  const [y, m, d] = dateKey.split("-");
  if (!d || !m || !y) return dateKey;
  return `${d}.${m}.${y}`;
}

export function buildAssetPreviewItem({
  kind,
  typeCode,
  name,
  currencyCode,
  openDate,
  balanceCents,
  fundingSourceItemId,
  balanceRubCents,
  counterpartyId = null,
  cardKind = null,
  cardAccountId = null,
  creditLimit = null,
  accountLast7 = null,
  contractNumber = null,
  depositTermDays = null,
  interestRate = null,
  interestPayoutOrder = null,
  interestCapitalization = null,
  interestPayoutAccountId = null,
  instrumentId = null,
  instrumentBoardId = null,
  positionLots = null,
  quantityUnits = null,
  synonyms = [],
  historyStatus = "NEW",
}: {
  kind: ItemKind;
  typeCode: string;
  name: string;
  currencyCode: string;
  openDate: string;
  balanceCents: number;
  fundingSourceItemId: number | null;
  balanceRubCents?: number | null;
  counterpartyId?: number | null;
  cardKind?: CardKind | null;
  cardAccountId?: number | null;
  creditLimit?: number | null;
  accountLast7?: string | null;
  contractNumber?: string | null;
  depositTermDays?: number | null;
  interestRate?: number | null;
  interestPayoutOrder?: "END_OF_TERM" | "MONTHLY" | null;
  interestCapitalization?: boolean | null;
  interestPayoutAccountId?: number | null;
  instrumentId?: string | null;
  instrumentBoardId?: string | null;
  positionLots?: number | null;
  quantityUnits?: number | null;
  synonyms?: string[];
  historyStatus?: "NEW" | "HISTORICAL";
}): ItemOut {
  const apiTypeCode =
    typeCode === "bank_card_debit" || typeCode === "bank_card_credit" ? "bank_card" : typeCode;
  const primaryValueKind = getDefaultPrimaryValueKind(typeCode, kind);
  const amount = Number.isFinite(balanceCents) ? balanceCents : 0;
  const rub =
    balanceRubCents != null && Number.isFinite(balanceRubCents)
      ? Math.round(balanceRubCents)
      : currencyCode === "RUB"
        ? amount
        : null;
  return {
    id: -1,
    kind,
    type_code: apiTypeCode,
    name: name.trim() || (kind === "LIABILITY" ? "Обязательство" : "Актив"),
    synonyms,
    currency_code: currencyCode,
    counterparty_id: counterpartyId,
    open_date: openDate,
    opening_counterparty_item_id: fundingSourceItemId,
    account_last7: accountLast7,
    contract_number: contractNumber,
    card_last4: null,
    card_account_id: cardAccountId,
    card_kind: cardKind,
    credit_limit: creditLimit,
    deposit_term_days: depositTermDays,
    deposit_end_date: null,
    interest_rate: interestRate,
    interest_payout_order: interestPayoutOrder,
    interest_capitalization: interestCapitalization,
    interest_payout_account_id: interestPayoutAccountId,
    instrument_id: instrumentId,
    instrument_board_id: instrumentBoardId,
    position_lots: positionLots,
    lot_size: null,
    face_value_cents: null,
    quantity_units: quantityUnits,
    initial_balance_minor: amount,
    current_value_rub: rub ?? 0,
    balance_currency_cents: amount,
    balance_rub_cents: rub,
    start_date: openDate,
    history_status: historyStatus,
    created_at: new Date().toISOString(),
    closed_at: null,
    archived_at: null,
    photo_url: null,
    photo_updated_at: null,
    primary_value_kind: primaryValueKind,
  };
}

/** Превью автотранзакции открытия без выбранного источника средств. */
export function buildOpeningIncomeExpensePreviewTx({
  item,
  amountCents,
}: {
  item: ItemOut;
  amountCents: number;
}): TransactionOut {
  const isAsset = item.kind === "ASSET";
  const typeLabel = getItemTypeLabel(item);
  const comment = typeLabel
    ? `Открытие: ${typeLabel} «${item.name}»`
    : `Открытие: «${item.name}»`;
  return {
    id: -2,
    transaction_date: item.open_date || "",
    timezone: null,
    primary_item_id: item.id,
    primary_card_item_id: null,
    counterparty_item_id: null,
    counterparty_card_item_id: null,
    counterparty_id: null,
    plan_id: null,
    plan_name: null,
    realizes_planned_id: null,
    amount: amountCents,
    amount_counterparty: null,
    primary_quantity_lots: null,
    counterparty_quantity_lots: null,
    primary_quantity_units: null,
    counterparty_quantity_units: null,
    direction: isAsset ? "INCOME" : "EXPENSE",
    transaction_type: "ACTUAL",
    status: "CONFIRMED",
    category_id: null,
    comment,
    created_at: "",
    deleted_at: null,
    related_item_id: item.id,
    asset_link_type: null,
    parent_transaction_id: null,
    is_split_parent: false,
  };
}

export function AssetConfirmPreview({
  item,
  openingTx,
  openingTxNote,
  itemsById,
  rate,
  rubEquivalent,
}: {
  item: ItemOut;
  /** Автотранзакция на начальный баланс, если источник средств не выбран. */
  openingTx?: TransactionOut | null;
  openingTxNote?: string | null;
  itemsById?: Map<number, ItemOut>;
  rate?: number | null;
  rubEquivalent?: number | null;
}) {
  const { baseCurrency } = useBaseCurrency();
  const emptyLookup = useMemo(() => buildCategoryLookup([]), []);
  const map = useMemo(() => {
    const next = new Map(itemsById ?? []);
    next.set(item.id, item);
    return next;
  }, [item, itemsById]);
  const categoryLabel =
    openingTx?.direction === "EXPENSE" ? "Прочие расходы" : "Прочие доходы";
  const resolvedRub =
    rubEquivalent ??
    item.balance_rub_cents ??
    (item.currency_code === "RUB"
      ? item.balance_currency_cents ?? item.initial_balance_minor ?? null
      : null);

  return (
    <div className="flex flex-col gap-5">
      <div
        className="overflow-hidden rounded-lg border-0 outline-none shadow-lg p-4"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <Table className="table-fixed w-full border-separate border-spacing-0 [&_tr]:border-b-0">
          <TableBody className="[&_tr]:bg-transparent [&_tr:hover]:bg-transparent">
            <AssetCard
              item={item}
              layout="tableRow"
              accountingStartDate={item.open_date}
              primaryValueLabel={getPrimaryValueLabel(item.primary_value_kind)}
              getItemDisplayBalanceCents={(it) =>
                it.balance_currency_cents ?? it.initial_balance_minor ?? 0
              }
              showRubEquivalent={
                (item.currency_code ?? "RUB").toUpperCase() !== baseCurrency
              }
              rate={rate}
              rubEquivalent={resolvedRub}
            />
          </TableBody>
        </Table>
      </div>
      {openingTx && openingTxNote ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-5 text-center" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {openingTxNote}
          </p>
          <TransactionMobileCard
            tx={openingTx}
            counterparty={null}
            itemName={(id) => (id != null ? map.get(id)?.name ?? "" : "")}
            categoryLookup={emptyLookup}
            getCategoryLines={() => [categoryLabel, "", ""]}
            itemsById={map}
            getItemCounterparty={() => null}
            apiBase={API_BASE}
            onActivate={() => {}}
            actionsDisabled
          />
        </div>
      ) : null}
    </div>
  );
}

function AssetTextField({
  value,
  onChange,
  onSubmit,
  placeholder,
  ariaLabel,
  inputMode,
  leading,
  autoFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  ariaLabel: string;
  inputMode?: "text" | "numeric" | "decimal";
  leading?: ReactNode;
  autoFocus?: boolean;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={onChange}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={leading}
      inputMode={inputMode}
      placeholder={placeholder}
      aria-label={ariaLabel}
      clearAriaLabel={`Очистить: ${ariaLabel}`}
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function AssetCounterpartyField({
  counterparties,
  valueId,
  onChange,
  onClear,
  label = "Контрагент",
  counterpartyTxCounts,
}: {
  counterparties: CounterpartyOut[];
  valueId: number | null;
  onChange: (id: number) => void;
  onClear?: () => void;
  label?: string;
  counterpartyTxCounts?: Map<number, number>;
}) {
  const selected = useMemo(
    () => (valueId != null ? counterparties.find((c) => c.id === valueId) ?? null : null),
    [counterparties, valueId]
  );
  return (
    <MobileSearchSelectOverlay
      value={selected}
      options={counterparties}
      getOptionLabel={buildCounterpartyDisplayName}
      getOptionKey={(c) => c.id}
      getOptionCount={(c) => counterpartyTxCounts?.get(c.id) ?? 0}
      onSelect={(c) => onChange(c.id)}
      onClear={onClear}
      placeholder={label}
      searchPlaceholder={label}
      ariaLabel={label}
      emptyMessage="Нет контрагентов"
      noResultsMessage="Ничего не найдено"
      renderEmptyTriggerContent={() => (
        <>
          <img
            src={contactsIconPath()}
            alt=""
            width={20}
            height={20}
            className="size-5 shrink-0 object-contain"
          />
          <span className="min-w-0 flex-1 truncate font-normal">{label}</span>
        </>
      )}
      renderTriggerContent={(c) => (
        <>
          <CounterpartyIconImage
            counterparty={c}
            apiBase={API_BASE}
            size={20}
            fallbackIconColor={ACTIVE_TEXT_DARK}
          />
          <span className="truncate">{buildCounterpartyDisplayName(c)}</span>
        </>
      )}
      renderOption={(c) => (
        <>
          <CounterpartyIconImage
            counterparty={c}
            apiBase={API_BASE}
            size={32}
            fallbackIconColor={ACTIVE_TEXT_DARK}
          />
          <span className="min-w-0 flex-1 truncate text-base">
            {buildCounterpartyDisplayName(c)}
          </span>
        </>
      )}
    />
  );
}

export function AssetCreditLimitField({
  value,
  onChange,
  onSubmit,
  currencyCode = "RUB",
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  currencyCode?: string;
}) {
  return (
    <AssetBalanceField
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      currencyCode={currencyCode}
    />
  );
}

export function AssetAccountLast7Field({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <AssetTextField
      value={value}
      onChange={(next) => onChange(next.replace(/\D/g, "").slice(0, 7))}
      onSubmit={onSubmit}
      placeholder="0000000"
      ariaLabel="Последние 7 цифр счёта"
      inputMode="numeric"
    />
  );
}

export function AssetContractNumberField({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <AssetTextField
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      placeholder=""
      ariaLabel="Номер договора"
    />
  );
}

export function AssetInterestRateField({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <AssetTextField
      value={value}
      onChange={(next) => {
        const cleaned = next.replace(/[^\d.,]/g, "");
        onChange(cleaned);
      }}
      onSubmit={onSubmit}
      placeholder="0"
      ariaLabel="Процентная ставка"
      inputMode="decimal"
      leading={<span className="text-sm text-white/60">%</span>}
    />
  );
}

export function AssetPayoutOrderField({
  value,
  onChange,
}: {
  value: "END_OF_TERM" | "MONTHLY" | "";
  onChange: (value: "END_OF_TERM" | "MONTHLY") => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MobileFieldChoiceButton
        selected={value === "END_OF_TERM"}
        onClick={() => onChange("END_OF_TERM")}
        title="В конце срока"
      />
      <MobileFieldChoiceButton
        selected={value === "MONTHLY"}
        onClick={() => onChange("MONTHLY")}
        title="Ежемесячно"
      />
    </div>
  );
}

export function AssetDepositTermField({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <AssetTextField
      value={value}
      onChange={(next) => onChange(next.replace(/\D/g, "").slice(0, 5))}
      onSubmit={onSubmit}
      placeholder="365"
      ariaLabel="Срок вклада в днях"
      inputMode="numeric"
      leading={<span className="text-sm text-white/60">дн.</span>}
    />
  );
}

export function AssetYesNoField({
  value,
  onChange,
  yesLabel = "Да",
  noLabel = "Нет",
}: {
  value: boolean | null;
  onChange: (value: boolean) => void;
  yesLabel?: string;
  noLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MobileFieldChoiceButton
        selected={value === true}
        onClick={() => onChange(true)}
        title={yesLabel}
      />
      <MobileFieldChoiceButton
        selected={value === false}
        onClick={() => onChange(false)}
        title={noLabel}
      />
    </div>
  );
}

export function AssetRepaymentTypeField({
  value,
  onChange,
}: {
  value: RepaymentType | "";
  onChange: (value: RepaymentType) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MobileFieldChoiceButton
        selected={value === "ANNUITY"}
        onClick={() => onChange("ANNUITY")}
        title="Аннуитет"
        description="Равные платежи каждый период."
      />
      <MobileFieldChoiceButton
        selected={value === "DIFFERENTIATED"}
        onClick={() => onChange("DIFFERENTIATED")}
        title="Дифференцированный"
        description="Основной долг равными частями, проценты убывают."
      />
    </div>
  );
}

export function AssetPaymentAmountKindField({
  value,
  onChange,
}: {
  value: PaymentAmountKind | "";
  onChange: (value: PaymentAmountKind) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MobileFieldChoiceButton
        selected={value === "TOTAL"}
        onClick={() => onChange("TOTAL")}
        title="Полная сумма платежа"
      />
      <MobileFieldChoiceButton
        selected={value === "PRINCIPAL"}
        onClick={() => onChange("PRINCIPAL")}
        title="Только основной долг"
      />
    </div>
  );
}

export function AssetActualizationFrequencyField({
  value,
  onChange,
}: {
  value: ActualizationFrequency;
  onChange: (value: ActualizationFrequency) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {ACTUALIZATION_FREQUENCY_OPTIONS.map((option) => (
        <MobileFieldChoiceButton
          key={option.value}
          selected={value === option.value}
          onClick={() => onChange(option.value)}
          title={option.label}
        />
      ))}
    </div>
  );
}

export function AssetFrequencyField({
  value,
  onChange,
}: {
  value: "WEEKLY" | "MONTHLY" | "REGULAR" | "";
  onChange: (value: "WEEKLY" | "MONTHLY" | "REGULAR") => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MobileFieldChoiceButton
        selected={value === "MONTHLY"}
        onClick={() => onChange("MONTHLY")}
        title="Ежемесячно"
      />
      <MobileFieldChoiceButton
        selected={value === "WEEKLY"}
        onClick={() => onChange("WEEKLY")}
        title="Еженедельно"
      />
      <MobileFieldChoiceButton
        selected={value === "REGULAR"}
        onClick={() => onChange("REGULAR")}
        title="Каждые N дней"
      />
    </div>
  );
}

export function AssetDayNumberField({
  value,
  onChange,
  onSubmit,
  ariaLabel,
  placeholder,
  max,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  ariaLabel: string;
  placeholder?: string;
  max?: number;
}) {
  return (
    <AssetTextField
      value={value}
      onChange={(next) => {
        const digits = next.replace(/\D/g, "");
        if (!digits) {
          onChange("");
          return;
        }
        const n = Number(digits);
        if (max != null && n > max) {
          onChange(String(max));
          return;
        }
        onChange(digits);
      }}
      onSubmit={onSubmit}
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      inputMode="numeric"
    />
  );
}

export function AssetSynonymsField({
  value,
  onChange,
  hint,
  placeholder = "Синонимы",
  kindLabel = "актив",
}: {
  value: string[];
  onChange: (value: string[]) => void;
  hint?: string;
  placeholder?: string;
  /** «актив» или «обязательство» — подставляется в подсказку. */
  kindLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <ChipsInput
        variant="mobile"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        maxItems={50}
        maxLengthPerItem={300}
      />
      <p className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        {hint ??
          `Добавьте альтернативные названия, которые могут встречаться в выписках из банков и других источниках транзакций, чтобы легче было идентифицировать ${kindLabel}`}
      </p>
    </div>
  );
}

export function AssetPhotoField({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (file: File | null, error?: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleFile = async (next: File | null) => {
    if (!next) {
      onChange(null, null);
      return;
    }
    if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(next.type)) {
      onChange(null, "Допустимы PNG, JPEG или WebP.");
      return;
    }
    if (next.size > MAX_PHOTO_BYTES) {
      onChange(null, "Файл больше 2 МБ.");
      return;
    }
    try {
      const bitmap = await createImageBitmap(next);
      if (bitmap.width > MAX_PHOTO_DIM || bitmap.height > MAX_PHOTO_DIM) {
        bitmap.close();
        onChange(null, `Сторона изображения не больше ${MAX_PHOTO_DIM}px.`);
        return;
      }
      bitmap.close();
      onChange(next, null);
    } catch {
      onChange(null, "Не удалось прочитать изображение.");
    }
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <MobileTapScale>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex size-[200px] items-center justify-center overflow-hidden rounded-[9px] focus:outline-none focus:ring-0"
          style={{ backgroundColor: ACCENT_FILL_LIGHT, boxShadow: "none" }}
          aria-label="Фото"
        >
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span
              className="px-4 text-center text-base"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              Фото
            </span>
          )}
        </button>
      </MobileTapScale>
      <input
        ref={inputRef}
        type="file"
        accept={ALLOWED_PHOTO_TYPES.join(",")}
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
      />
      {file ? (
        <button
          type="button"
          className="text-sm underline"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
          onClick={() => onChange(null, null)}
        >
          Убрать фото
        </button>
      ) : null}
    </div>
  );
}

export function AssetInstrumentField({
  typeCode,
  value,
  onChange,
  autoOpen = false,
}: {
  typeCode: string;
  value: MarketInstrumentOut | null;
  onChange: (instrument: MarketInstrumentOut) => void;
  autoOpen?: boolean;
}) {
  const [options, setOptions] = useState<MarketInstrumentOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    const q = query.trim();
    setLoading(true);
    if (q) setOptions([]);
    const handle = window.setTimeout(() => {
      fetchMarketInstruments({
        q: q || undefined,
        type_code: typeCode,
        limit: q ? 20 : 40,
      })
        .then((data) => {
          if (!cancelled) setOptions(data);
        })
        .catch(() => {
          if (!cancelled) setOptions([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, q ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [typeCode, query]);

  const label = (inst: MarketInstrumentOut) =>
    inst.short_name || inst.name || inst.secid;

  return (
    <MobileSearchSelectOverlay
      autoOpen={autoOpen}
      value={value}
      options={options}
      getOptionLabel={(inst) => `${label(inst)} ${inst.secid} ${inst.isin ?? ""}`}
      getOptionKey={(inst) => inst.secid}
      onSelect={onChange}
      onQueryChange={setQuery}
      filterOptions={(opts) => opts}
      placeholder="Инструмент"
      searchPlaceholder="Поиск инструмента"
      ariaLabel="Инструмент"
      emptyMessage={
        loading ? "Загрузка…" : query.trim() ? "Ничего не найдено" : "Нет инструментов"
      }
      noResultsMessage="Ничего не найдено"
      renderTriggerContent={(inst) => (
        <span className="min-w-0 flex-1 truncate">{label(inst)}</span>
      )}
      renderOption={(inst) => (
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {label(inst)}
          </span>
          <span className="mt-0.5 block truncate text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {inst.secid}
            {inst.isin ? ` · ${inst.isin}` : ""}
          </span>
        </span>
      )}
    />
  );
}

export function AssetBoardField({
  boards,
  value,
  onChange,
}: {
  boards: MarketBoardOut[];
  value: string;
  onChange: (boardId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {boards.map((board) => (
        <MobileFieldChoiceButton
          key={board.board_id}
          selected={value === board.board_id}
          onClick={() => onChange(board.board_id)}
          title={board.title || board.board_id}
          description={board.currency_code ?? undefined}
        />
      ))}
    </div>
  );
}

export function useInstrumentBoards(secid: string | null) {
  const [boards, setBoards] = useState<MarketBoardOut[]>([]);
  const [defaultBoardId, setDefaultBoardId] = useState<string | null>(null);
  const [currencyCode, setCurrencyCode] = useState<string | null>(null);

  useEffect(() => {
    if (!secid) {
      setBoards([]);
      setDefaultBoardId(null);
      setCurrencyCode(null);
      return;
    }
    let cancelled = false;
    fetchMarketInstrumentDetails(secid)
      .then((details) => {
        if (cancelled) return;
        setBoards(details.boards);
        const primary =
          details.boards.find((b) => b.is_primary)?.board_id ||
          details.instrument.default_board_id ||
          details.boards[0]?.board_id ||
          null;
        setDefaultBoardId(primary);
        setCurrencyCode(details.instrument.currency_code);
      })
      .catch(() => {
        if (!cancelled) {
          setBoards([]);
          setDefaultBoardId(null);
          setCurrencyCode(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [secid]);

  return { boards, defaultBoardId, currencyCode };
}

export function AssetLotsPriceField({
  lots,
  price,
  onLotsChange,
  onPriceChange,
  onSubmit,
  currencyCode = "RUB",
}: {
  lots: string;
  price: string;
  onLotsChange: (value: string) => void;
  onPriceChange: (value: string) => void;
  onSubmit?: () => void;
  currencyCode?: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      <AssetTextField
        value={lots}
        onChange={(next) => onLotsChange(next.replace(/\D/g, "").slice(0, 9))}
        placeholder="Лоты"
        ariaLabel="Количество лотов"
        inputMode="numeric"
      />
      <AssetBalanceField
        value={price}
        onChange={onPriceChange}
        onSubmit={onSubmit}
        currencyCode={currencyCode}
      />
    </div>
  );
}

export function AssetQuantityField({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <AssetTextField
      value={value}
      onChange={(next) => onChange(formatRubInput(next).replace(/^-/, ""))}
      onSubmit={onSubmit}
      placeholder="0"
      ariaLabel="Количество"
      inputMode="decimal"
    />
  );
}

export { getTodayDateKey };
