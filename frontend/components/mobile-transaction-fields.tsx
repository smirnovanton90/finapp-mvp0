"use client";

import { MobileSearchField } from "@/components/mobile-search-field";
import { MobileCategorySearchField } from "@/components/mobile-category-search-field";
import { CurrencyChip } from "@/components/currency-chip";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { DateInput } from "@/components/ui/date-input";
import { API_BASE, type CounterpartyOut, type ItemOut, type TransactionOut } from "@/lib/api";
import type { CategoryNode } from "@/lib/categories";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { formatRubInput, normalizeRubOnBlur } from "@/lib/format-rub";
import { assetsNavIconPath, commentIconPath } from "@/lib/image-paths";

export type TransactionFieldId =
  | "amount"
  | "date"
  | "category"
  | "primaryItem"
  | "comment";

export const TX_FIELD_META: Record<
  TransactionFieldId,
  { title: string; description: string; editLabel: string }
> = {
  amount: {
    title: "Какая сумма?",
    description: "Сумма в валюте выбранного актива.",
    editLabel: "Сумма",
  },
  date: {
    title: "Когда произошла?",
    description: "Дата операции.",
    editLabel: "Дата",
  },
  category: {
    title: "Какая категория?",
    description: "Выберите категорию дохода или расхода.",
    editLabel: "Категория",
  },
  primaryItem: {
    title: "С какого актива?",
    description: "Счёт или актив, с которым связана операция.",
    editLabel: "Актив",
  },
  comment: {
    title: "Комментарий",
    description: "Необязательная заметка к операции.",
    editLabel: "Комментарий",
  },
};

export function TxAmountField({
  value,
  onChange,
  currencyCode = "RUB",
  onSubmit,
  autoFocus = true,
  "aria-label": ariaLabel = "Сумма",
}: {
  value: string;
  onChange: (value: string) => void;
  currencyCode?: string;
  onSubmit?: () => void;
  autoFocus?: boolean;
  "aria-label"?: string;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={(next) => onChange(formatRubInput(next))}
      onBlur={() => onChange(normalizeRubOnBlur(value))}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={<CurrencyChip code={currencyCode} />}
      inputClassName="!pl-16"
      inputMode="decimal"
      placeholder="0"
      aria-label={ariaLabel}
      clearAriaLabel="Очистить сумму"
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function TxDateField({
  value,
  onChange,
  onComplete,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
}) {
  return <DateInput className="w-full" value={value} onChange={onChange} onComplete={onComplete} />;
}

export function TxCategoryField({
  categoryNodes,
  selectedPath,
  onChange,
  direction,
  disabled,
}: {
  categoryNodes: CategoryNode[];
  selectedPath: { l1: string; l2: string; l3: string } | null;
  onChange: (path: { l1: string; l2: string; l3: string } | null) => void;
  direction?: "INCOME" | "EXPENSE";
  disabled?: boolean;
}) {
  return (
    <MobileCategorySearchField
      categoryNodes={categoryNodes}
      selectedPath={selectedPath}
      onChange={onChange}
      direction={direction}
      disabled={disabled}
      ariaLabel="Категория транзакции"
    />
  );
}

/** Единое поле выбора актива: триггер как поиск + оверлей со списком. */
export function TxItemField({
  items,
  value,
  onChange,
  onClear,
  itemTxCounts,
  getCounterparty,
  placeholder = "Актив",
  searchPlaceholder = "Поиск актива",
  ariaLabel = "Актив",
  autoOpen = false,
}: {
  items: ItemOut[];
  value: ItemOut | null;
  onChange: (item: ItemOut) => void;
  onClear?: () => void;
  itemTxCounts?: Map<number, number>;
  /** Контрагент актива — для той же иконки, что в карточках/фильтрах. */
  getCounterparty?: (item: ItemOut) => CounterpartyOut | null;
  placeholder?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  autoOpen?: boolean;
}) {
  const resolveCounterparty = (item: ItemOut) => getCounterparty?.(item) ?? null;

  return (
    <MobileSearchSelectOverlay
      autoOpen={autoOpen}
      value={value}
      options={items}
      getOptionLabel={(item) => item.name}
      getOptionKey={(item) => item.id}
      getOptionCount={(item) => itemTxCounts?.get(item.id) ?? 0}
      onSelect={onChange}
      onClear={onClear}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      ariaLabel={ariaLabel}
      renderEmptyTriggerContent={() => (
        <>
          <img
            src={assetsNavIconPath()}
            alt=""
            width={20}
            height={20}
            className="size-5 shrink-0 object-contain"
          />
          <span className="min-w-0 flex-1 truncate font-normal">{placeholder}</span>
        </>
      )}
      renderTriggerContent={(item) => (
        <>
          <AssetItemIcon
            item={item}
            counterparty={resolveCounterparty(item)}
            apiBase={API_BASE}
            size={20}
            fallbackIconColor={ACTIVE_TEXT_DARK}
          />
          <span className="truncate" style={{ color: ACTIVE_TEXT_DARK }}>
            {item.name}
          </span>
        </>
      )}
      renderOption={(item) => (
        <MobileAssetSearchOption
          item={item}
          counterparty={resolveCounterparty(item)}
        />
      )}
    />
  );
}

export function TxCommentField({
  value,
  onChange,
  autoFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={onChange}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={
        <img
          src={commentIconPath()}
          alt=""
          width={20}
          height={20}
          className="size-5 object-contain"
        />
      }
      multiline
      placeholder="Комментарий"
      aria-label="Комментарий"
      clearAriaLabel="Очистить комментарий"
    />
  );
}

export function txDateKey(tx: TransactionOut): string {
  return tx.transaction_date.slice(0, 10);
}
