"use client";

import { useMemo } from "react";
import Image from "next/image";
import { AssetCard } from "@/components/asset-card";
import { MobileFieldChoiceButton } from "@/components/mobile-field-flow-shell";
import { MobileSearchField } from "@/components/mobile-search-field";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import { CurrencyChip } from "@/components/currency-chip";
import { DateInput } from "@/components/ui/date-input";
import { Table, TableBody } from "@/components/ui/table";
import {
  ASSET_TYPES,
  ITEM_SECTIONS,
  LIABILITY_TYPES,
  MOEX_TYPE_CODES,
  getDefaultPrimaryValueKind,
  getPrimaryValueLabel,
} from "@/lib/asset-item-form-constants";
import {
  API_BASE,
  type CurrencyOut,
  type ItemKind,
  type ItemOut,
  type TransactionOut,
} from "@/lib/api";
import { ACCENT_FILL_LIGHT, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { assetIconPath, assetSectionIconPath } from "@/lib/image-paths";
import { formatRubInput } from "@/lib/format-rub";
import { buildCategoryLookup } from "@/lib/categories";
import { getItemTypeLabel } from "@/lib/item-types";

export type AssetFieldId = "name" | "openDate" | "currency";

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
};

export const MOBILE_ASSET_TYPES = ASSET_TYPES.filter(
  (type) => !MOEX_TYPE_CODES.includes(type.code) && type.code !== "crypto"
);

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
}: {
  currencies: CurrencyOut[];
  value: string;
  onChange: (code: string) => void;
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
      autoOpen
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
      inputClassName="!pl-16"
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
}: {
  kind: ItemKind;
  typeCode: string;
  name: string;
  currencyCode: string;
  openDate: string;
  balanceCents: number;
  fundingSourceItemId: number | null;
  /** Рублёвый эквивалент начального баланса (если известен курс). */
  balanceRubCents?: number | null;
}): ItemOut {
  const primaryValueKind = getDefaultPrimaryValueKind(typeCode, kind);
  const amount = Number.isFinite(balanceCents) && balanceCents >= 0 ? balanceCents : 0;
  const rub =
    balanceRubCents != null && Number.isFinite(balanceRubCents)
      ? Math.max(0, Math.round(balanceRubCents))
      : currencyCode === "RUB"
        ? amount
        : null;
  return {
    id: -1,
    kind,
    type_code: typeCode,
    name: name.trim() || (kind === "LIABILITY" ? "Обязательство" : "Актив"),
    synonyms: [],
    currency_code: currencyCode,
    counterparty_id: null,
    open_date: openDate,
    opening_counterparty_item_id: fundingSourceItemId,
    account_last7: null,
    contract_number: null,
    card_last4: null,
    card_account_id: null,
    card_kind: null,
    credit_limit: null,
    deposit_term_days: null,
    deposit_end_date: null,
    interest_rate: null,
    interest_payout_order: null,
    interest_capitalization: null,
    interest_payout_account_id: null,
    instrument_id: null,
    instrument_board_id: null,
    position_lots: null,
    lot_size: null,
    face_value_cents: null,
    quantity_units: null,
    initial_balance_minor: amount,
    current_value_rub: rub ?? 0,
    balance_currency_cents: amount,
    balance_rub_cents: rub,
    start_date: openDate,
    history_status: "NEW",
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
    chain_id: null,
    chain_name: null,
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
        style={{ backgroundColor: ACCENT_FILL_LIGHT }}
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
              showRubEquivalent={item.currency_code !== "RUB"}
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
