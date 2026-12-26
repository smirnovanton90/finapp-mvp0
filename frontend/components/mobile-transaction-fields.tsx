"use client";

import { useMemo } from "react";
import { MobileSearchField } from "@/components/mobile-search-field";
import { MobileCategorySearchField } from "@/components/mobile-category-search-field";
import { CurrencyChip } from "@/components/currency-chip";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { PlanVisualIcon } from "@/components/plan-card";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { TimeInput } from "@/components/ui/time-input";
import {
  API_BASE,
  type AssetLinkType,
  type CounterpartyOut,
  type ItemOut,
  type PlanOut,
  type TransactionOut,
} from "@/lib/api";
import type { CategoryNode } from "@/lib/categories";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { formatRubInput, normalizeRubOnBlur } from "@/lib/format-rub";
import { assetsNavIconPath, commentIconPath, contactsIconPath } from "@/lib/image-paths";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_GLASS_BUTTON_STYLE,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { normalizeTimeInput } from "@/lib/format-time";
import { TimezoneOffsetChip } from "@/components/timezone-offset-chip";
import { timezoneOptions, type TimezoneOption } from "@/lib/timezone";
import { cn } from "@/lib/utils";

export type TransactionFieldId =
  | "amount"
  | "date"
  | "category"
  | "primaryItem"
  | "counterparty"
  | "relatedItem"
  | "comment"
  | "plan";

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
    description: "Дату и время можно оставить текущими или изменить.",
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
  counterparty: {
    title: "Кто контрагент?",
    description: "Контрагент операции — можно оставить пустым.",
    editLabel: "Контрагент",
  },
  relatedItem: {
    title: "Связь с активом",
    description: "Связанный актив и тип связи — можно оставить пустым.",
    editLabel: "Связь с активом",
  },
  comment: {
    title: "Комментарий",
    description: "Необязательная заметка к операции.",
    editLabel: "Комментарий",
  },
  plan: {
    title: "К какому плану?",
    description: "План, к которому относится эта плановая операция.",
    editLabel: "План",
  },
};

export function assetLinkOptionsForDirection(
  direction: "INCOME" | "EXPENSE" | "TRANSFER"
): { value: AssetLinkType; label: string }[] {
  if (direction === "EXPENSE") {
    return [
      { value: "ASSET_PURCHASE", label: "Приобретение актива" },
      { value: "ASSET_INVESTMENT", label: "Вложение в актив" },
      { value: "ASSET_EXPENSE", label: "Расход по активу" },
    ];
  }
  return [
    { value: "ASSET_SALE", label: "Продажа актива" },
    { value: "ASSET_INCOME", label: "Доход от актива" },
  ];
}

export function defaultAssetLinkTypeForDirection(
  direction: "INCOME" | "EXPENSE" | "TRANSFER"
): AssetLinkType {
  return direction === "EXPENSE" ? "ASSET_EXPENSE" : "ASSET_INCOME";
}

function buildCounterpartyName(cp: CounterpartyOut) {
  return cp.name?.trim() || "Контрагент";
}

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

/** Выбор часового пояса — тот же паттерн, что у остальных мобильных селекторов. */
export function TxTimezoneField({
  value,
  onChange,
  disabled = false,
  placeholder = "Часовой пояс",
  searchPlaceholder = "Поиск города",
  ariaLabel = "Часовой пояс",
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
}) {
  const options = useMemo(() => timezoneOptions(), []);
  const selected = useMemo(
    () => options.find((option) => option.value === value) ?? null,
    [options, value]
  );

  return (
    <MobileSearchSelectOverlay
      value={selected}
      options={options}
      getOptionLabel={(option) => option.label}
      getOptionKey={(option) => option.value}
      onSelect={(option) => onChange(option.value)}
      disabled={disabled}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      ariaLabel={ariaLabel}
      renderTriggerContent={(option) => (
        <>
          <span className="min-w-0 flex-1 truncate" style={{ color: ACTIVE_TEXT_DARK }}>
            {option.label}
          </span>
          <TimezoneOffsetChip offset={option.offset} />
        </>
      )}
      renderOption={(option) => (
        <>
          <span className="min-w-0 flex-1 truncate" style={{ color: ACTIVE_TEXT_DARK }}>
            {option.label}
          </span>
          <TimezoneOffsetChip offset={option.offset} />
        </>
      )}
      filterOptions={(opts, query) => {
        const normalized = query.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
        if (!normalized) return opts;
        return opts.filter((option: TimezoneOption) =>
          option.searchText.includes(normalized)
        );
      }}
    />
  );
}

/** Дата + время в одной строке — как на шаге создания транзакции. */
export function TxDateTimeFields({
  date,
  time,
  onDateChange,
  onTimeChange,
}: {
  date: string;
  time: string;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
}) {
  return (
    <div className="flex w-full items-stretch gap-2">
      <div className="min-w-0" style={{ flex: "1.45 1 0%" }}>
        <DateInput className="w-full" value={date} onChange={onDateChange} />
      </div>
      <div className="min-w-0" style={{ flex: "1 1 0%" }}>
        <TimeInput className="w-full" value={time} onChange={onTimeChange} />
      </div>
    </div>
  );
}

export function TxCategoryField({
  categoryNodes,
  selectedPath,
  onChange,
  direction,
  disabled,
  autoOpen = false,
  categoryCounts,
}: {
  categoryNodes: CategoryNode[];
  selectedPath: { l1: string; l2: string; l3: string } | null;
  onChange: (path: { l1: string; l2: string; l3: string } | null) => void;
  direction?: "INCOME" | "EXPENSE";
  disabled?: boolean;
  autoOpen?: boolean;
  categoryCounts?: Map<number, number> | Record<number, number>;
}) {
  return (
    <MobileCategorySearchField
      categoryNodes={categoryNodes}
      selectedPath={selectedPath}
      onChange={onChange}
      direction={direction}
      disabled={disabled}
      autoOpen={autoOpen}
      categoryCounts={categoryCounts}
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

export function TxCounterpartyField({
  counterparties,
  value,
  onChange,
  onClear,
  autoOpen = false,
  counterpartyTxCounts,
}: {
  counterparties: CounterpartyOut[];
  value: CounterpartyOut | null;
  onChange: (counterparty: CounterpartyOut) => void;
  onClear?: () => void;
  autoOpen?: boolean;
  counterpartyTxCounts?: Map<number, number>;
}) {
  const options = useMemo(
    () => counterparties.filter((c) => !c.deleted_at),
    [counterparties]
  );

  return (
    <MobileSearchSelectOverlay
      autoOpen={autoOpen}
      value={value}
      options={options}
      getOptionLabel={buildCounterpartyName}
      getOptionKey={(c) => c.id}
      getOptionCount={(c) => counterpartyTxCounts?.get(c.id) ?? 0}
      onSelect={onChange}
      onClear={onClear}
      placeholder="Контрагент"
      searchPlaceholder="Контрагент"
      ariaLabel="Контрагент"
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
          <span className="min-w-0 flex-1 truncate font-normal">Контрагент</span>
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
          <span className="truncate" style={{ color: ACTIVE_TEXT_DARK }}>
            {buildCounterpartyName(c)}
          </span>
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
          <span className="min-w-0 flex-1 truncate text-base">{buildCounterpartyName(c)}</span>
        </>
      )}
    />
  );
}

export function TxRelatedAssetField({
  items,
  value,
  linkType,
  direction,
  onChangeItem,
  onChangeLinkType,
  onClear,
  getCounterparty,
  itemTxCounts,
  autoOpen = false,
}: {
  items: ItemOut[];
  value: ItemOut | null;
  linkType: AssetLinkType | null;
  direction: "INCOME" | "EXPENSE" | "TRANSFER";
  onChangeItem: (item: ItemOut) => void;
  onChangeLinkType: (type: AssetLinkType) => void;
  onClear?: () => void;
  getCounterparty?: (item: ItemOut) => CounterpartyOut | null;
  itemTxCounts?: Map<number, number>;
  autoOpen?: boolean;
}) {
  const defaultType = defaultAssetLinkTypeForDirection(direction);
  const effectiveType = linkType ?? defaultType;
  const options = assetLinkOptionsForDirection(direction);

  return (
    <div className="grid gap-3">
      <MobileSearchSelectOverlay
        autoOpen={autoOpen}
        value={value}
        options={items}
        getOptionLabel={(item) => item.name}
        getOptionKey={(item) => item.id}
        getOptionCount={(item) => itemTxCounts?.get(item.id) ?? 0}
        onSelect={onChangeItem}
        onClear={onClear}
        placeholder="Связанный актив"
        searchPlaceholder="Связанный актив"
        ariaLabel="Связанный актив"
        emptyMessage="Нет активов"
        noResultsMessage="Ничего не найдено"
        renderEmptyTriggerContent={() => (
          <>
            <img
              src={assetsNavIconPath()}
              alt=""
              width={20}
              height={20}
              className="size-5 shrink-0 object-contain"
            />
            <span className="min-w-0 flex-1 truncate font-normal">Связанный актив</span>
          </>
        )}
        renderTriggerContent={(item) => (
          <>
            <AssetItemIcon
              item={item}
              counterparty={getCounterparty?.(item) ?? null}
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
            counterparty={getCounterparty?.(item) ?? null}
          />
        )}
      />
      {value != null ? (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Вид связи
          </p>
          {options.map((opt) => {
            const selected = effectiveType === opt.value;
            return (
              <MobileTapScale key={opt.value} className="w-full">
                <Button
                  type="button"
                  variant={selected ? "authPrimary" : "glass"}
                  aria-pressed={selected}
                  onClick={() => onChangeLinkType(opt.value)}
                  className={cn(
                    MOBILE_SHEET_BUTTON_CLASS,
                    "h-auto w-full px-4 py-3 text-center whitespace-normal leading-snug",
                    selected && "text-white"
                  )}
                  style={
                    selected
                      ? MOBILE_SHEET_PRIMARY_BUTTON_STYLE
                      : MOBILE_SHEET_GLASS_BUTTON_STYLE
                  }
                >
                  <span
                    className="block text-base font-medium"
                    style={{ color: selected ? "#fff" : ACTIVE_TEXT_DARK }}
                  >
                    {opt.label}
                  </span>
                </Button>
              </MobileTapScale>
            );
          })}
        </div>
      ) : null}
    </div>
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

export function TxPlanField({
  plans,
  value,
  onChange,
  onClear,
  direction,
  autoOpen = false,
}: {
  plans: PlanOut[];
  value: PlanOut | null;
  onChange: (plan: PlanOut) => void;
  onClear?: () => void;
  /** Доход — планы дохода, расход — планы расхода, перевод — любой план. */
  direction?: "INCOME" | "EXPENSE" | "TRANSFER";
  /** По умолчанию false: сначала поле, селектор по клику. */
  autoOpen?: boolean;
}) {
  const compatiblePlans = useMemo(() => {
    if (direction === "INCOME" || direction === "EXPENSE") {
      return plans.filter((plan) => plan.direction === direction);
    }
    if (direction === "TRANSFER") {
      return plans;
    }
    return [];
  }, [plans, direction]);

  const emptyMessage =
    direction === "INCOME"
      ? "Нет планов дохода"
      : direction === "EXPENSE"
        ? "Нет планов расхода"
        : "Нет планов";

  return (
    <MobileSearchSelectOverlay
      autoOpen={autoOpen}
      value={value}
      options={compatiblePlans}
      getOptionLabel={(plan) => plan.name}
      getOptionKey={(plan) => plan.id}
      onSelect={onChange}
      onClear={onClear}
      placeholder="План"
      searchPlaceholder="План"
      ariaLabel="План"
      emptyMessage={emptyMessage}
      noResultsMessage="Ничего не найдено"
      renderEmptyTriggerContent={() => (
        <>
          <PlanVisualIcon size={20} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate font-normal">План</span>
        </>
      )}
      renderTriggerContent={(plan) => (
        <>
          <PlanVisualIcon plan={plan} size={20} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate font-normal">{plan.name}</span>
        </>
      )}
      renderOption={(plan) => (
        <>
          <PlanVisualIcon plan={plan} size={32} className="size-8 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-base">{plan.name}</span>
        </>
      )}
    />
  );
}

export function txDateKey(tx: TransactionOut): string {
  return tx.transaction_date.slice(0, 10);
}

/** HH:mm из transaction_date (с секундами или без). */
export function txTimeHHmm(tx: TransactionOut): string {
  if (!tx.transaction_date.includes("T")) return "00:00";
  const raw = tx.transaction_date.slice(11, 16);
  return normalizeTimeInput(raw) || "00:00";
}

export function buildTxDateTime(dateKey: string, timeHHmm: string): string {
  const t = /^\d{1,2}:\d{2}$/.test(timeHHmm) ? timeHHmm : "00:00";
  return `${dateKey}T${t}:00`;
}
