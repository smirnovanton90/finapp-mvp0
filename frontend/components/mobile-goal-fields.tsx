"use client";

import { MobileFieldChoiceButton } from "@/components/mobile-field-flow-shell";
import { MobileCategorySearchField } from "@/components/mobile-category-search-field";
import { MobileSearchField } from "@/components/mobile-search-field";
import { GoalCard } from "@/components/goal-card";
import { AssetCurrencyField } from "@/components/mobile-asset-fields";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { DateInput } from "@/components/ui/date-input";
import { API_BASE, type CurrencyOut, type GoalOut, type GoalPeriod } from "@/lib/api";
import type { CategoryLookup, CategoryNode } from "@/lib/categories";
import { GOAL_PERIOD_LABELS } from "@/lib/goal-period";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { formatRubInput } from "@/lib/format-rub";
import { goalsIconPath } from "@/lib/image-paths";

export { TappableField } from "@/components/mobile-tappable-field";

export type GoalFieldId = "name" | "period" | "dates" | "category" | "currency" | "amount";

export type GoalWizardStepId = GoalFieldId | "confirm";

export const GOAL_FIELD_META: Record<
  GoalFieldId,
  { title: string; description: string; editLabel: string }
> = {
  name: {
    title: "Как назвать бюджет?",
    description: "Короткое имя, по которому вы его узнаете.",
    editLabel: "Название",
  },
  period: {
    title: "Какой период?",
    description: "Как часто обновляется лимит бюджета.",
    editLabel: "Период",
  },
  dates: {
    title: "Укажите даты",
    description: "Начало и конец произвольного периода.",
    editLabel: "Даты периода",
  },
  category: {
    title: "Какая категория?",
    description: "Доходы или расходы, которые учитываются в бюджете.",
    editLabel: "Категория",
  },
  currency: {
    title: "В какой валюте?",
    description: "Бюджет и суммы по нему будут отображаться в этой валюте.",
    editLabel: "Валюта",
  },
  amount: {
    title: "Какая сумма?",
    description: "Лимит бюджета за период.",
    editLabel: "Сумма",
  },
};

export const GOAL_CONFIRM_META = {
  title: "Проверьте бюджет",
  description: "Так он появится в списке",
  editLabel: "Подтверждение",
};

const PERIOD_OPTIONS: { value: GoalPeriod; description: string }[] = [
  { value: "MONTHLY", description: "Лимит обновляется каждый месяц" },
  { value: "WEEKLY", description: "Лимит обновляется каждую неделю" },
  { value: "YEARLY", description: "Лимит на календарный год" },
  { value: "CUSTOM", description: "Свои даты начала и окончания" },
];

export function GoalNameField({
  value,
  onChange,
  onSubmit,
  autoFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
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
          src={goalsIconPath()}
          alt=""
          width={20}
          height={20}
          className="size-5 object-contain"
        />
      }
      placeholder="Например, Рестораны"
      aria-label="Название бюджета"
      clearAriaLabel="Очистить название"
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function GoalPeriodField({
  value,
  onChange,
}: {
  value: GoalPeriod;
  onChange: (value: GoalPeriod) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {PERIOD_OPTIONS.map((option) => (
        <MobileFieldChoiceButton
          key={option.value}
          selected={value === option.value}
          onClick={() => onChange(option.value)}
          title={GOAL_PERIOD_LABELS[option.value]}
          description={option.description}
        />
      ))}
    </div>
  );
}

export function GoalDatesField({
  startDate,
  endDate,
  onStartChange,
  onEndChange,
  onEndComplete,
  minDate,
}: {
  startDate: string;
  endDate: string;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
  /** Полная дата окончания зафиксирована (год / календарь / вставка). */
  onEndComplete?: (value: string) => void;
  minDate?: string | null;
}) {
  const guardMin = (next: string) => {
    if (minDate && next && next < minDate) return false;
    return true;
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Дата начала
        </span>
        <DateInput
          className="w-full"
          value={startDate}
          onChange={(next) => {
            if (!guardMin(next)) return;
            onStartChange(next);
          }}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Дата окончания
        </span>
        <DateInput
          className="w-full"
          value={endDate}
          onChange={(next) => {
            if (!guardMin(next)) return;
            onEndChange(next);
          }}
          onComplete={(next) => {
            if (!guardMin(next)) return;
            onEndChange(next);
            onEndComplete?.(next);
          }}
        />
      </label>
    </div>
  );
}

export function GoalCategoryField({
  categoryNodes,
  selectedPath,
  onChange,
  onAddCategory,
  disabled,
}: {
  categoryNodes: CategoryNode[];
  selectedPath: { l1: string; l2: string; l3: string } | null;
  onChange: (path: { l1: string; l2: string; l3: string } | null) => void;
  onAddCategory?: () => void;
  disabled?: boolean;
}) {
  return (
    <MobileCategorySearchField
      categoryNodes={categoryNodes}
      selectedPath={selectedPath}
      onChange={onChange}
      onAddCategory={onAddCategory}
      disabled={disabled}
      ariaLabel="Категория бюджета"
    />
  );
}

export function GoalCurrencyField({
  currencies,
  value,
  onChange,
  disabled = false,
}: {
  currencies: CurrencyOut[];
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
}) {
  return (
    <AssetCurrencyField
      currencies={currencies}
      value={value}
      onChange={onChange}
      autoOpen={false}
      disabled={disabled}
    />
  );
}

export function GoalAmountField({
  value,
  onChange,
  onSubmit,
  autoFocus = true,
  currencyCode,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
  currencyCode?: string;
}) {
  const { baseCurrency } = useBaseCurrency();
  const chipCurrency = (currencyCode || baseCurrency || "RUB").toUpperCase();
  return (
    <MobileSearchField
      value={value}
      onChange={(next) => onChange(formatRubInput(next))}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={<CurrencyChip code={chipCurrency} />}
      inputMode="decimal"
      placeholder="0"
      aria-label="Сумма бюджета"
      clearAriaLabel="Очистить сумму"
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function GoalConfirmPreview({
  goal,
  categoryLookup,
  categoryPathLabel,
  isIncomeGoal,
}: {
  goal: GoalOut;
  categoryLookup: CategoryLookup;
  categoryPathLabel: string;
  isIncomeGoal: boolean;
}) {
  const categoryDescendants = new Map<number, Set<number>>([
    [goal.category_id, new Set([goal.category_id])],
  ]);

  return (
    <GoalCard
      goal={goal}
      isIncomeGoal={isIncomeGoal}
      categoryLookup={categoryLookup}
      apiBase={API_BASE}
      categoryPathLabel={categoryPathLabel}
      categoryDescendants={categoryDescendants}
      txs={[]}
      currentAmount={0}
      currentAmountBase={0}
      currentProgress={0}
      variant="mobile"
    />
  );
}

export function goalFieldValueLabel(
  field: GoalFieldId,
  values: {
    name: string;
    period: GoalPeriod;
    customStartDate: string;
    customEndDate: string;
    categoryLabel: string;
    currencyLabel?: string;
    amountLabel: string;
  }
): string {
  switch (field) {
    case "name":
      return values.name || "Не задано";
    case "period":
      return GOAL_PERIOD_LABELS[values.period];
    case "dates":
      return values.customStartDate && values.customEndDate
        ? `${values.customStartDate} — ${values.customEndDate}`
        : "Не задано";
    case "category":
      return values.categoryLabel || "Не выбрана";
    case "currency":
      return values.currencyLabel || "RUB";
    case "amount":
      return values.amountLabel || "Не задана";
    default:
      return "";
  }
}
