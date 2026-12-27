"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useSession } from "next-auth/react";
import { ChevronDown, ChevronUp } from "lucide-react";

import { CategoryIconImage } from "@/components/category-icon-image";
import { buildCategoryPaths } from "@/components/category-selector";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobileFilterSearchOverlay } from "@/components/mobile-filter-search-overlay";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import {
  ReportEmptyState,
  ReportFilterChipIcon,
  ReportFilterPortal,
  ReportPage,
  ReportPanel,
  ReportPeriodChip,
  ReportTypeBadge,
  formatReportPeriodChipLabel,
} from "@/components/reports/report-ui";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import {
  API_BASE,
  fetchCategories,
  fetchCategoryPlanFact,
  type CategoryNode,
  type CategoryPlanFactActualItem,
  type CategoryPlanFactBudgetItem,
  type CategoryPlanFactOut,
  type CategoryPlanFactPlannedItem,
} from "@/lib/api";
import {
  CATEGORY_SCOPE_LABELS,
  buildCategoryLookup,
  makeCategoryPathKey,
} from "@/lib/categories";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  BURGUNDY,
  GREEN,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import { formatAmount } from "@/lib/item-utils";
import {
  getIsoWeekRangeFor,
  getMonthRangeFor,
  getYearRangeFor,
  normalizePlanFactRange,
  resolvePlanFactPeriod,
} from "@/lib/plan-fact-period";
import { cn } from "@/lib/utils";

const MUTED = "rgba(255,255,255,0.55)";
const SUBTLE_BORDER = "rgba(255,255,255,0.06)";

const BUDGET_PERIOD_LABELS: Record<string, string> = {
  WEEKLY: "Неделя",
  MONTHLY: "Месяц",
  YEARLY: "Год",
  CUSTOM: "Свой период",
};

type CategoryFilterOption = {
  key: string;
  id: number | null;
  l1: string;
  l2: string;
  l3: string;
  label: string;
  leafLabel: string;
};

function normalizeCategoryValue(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
}

function pluralize(count: number, one: string, few: string, many: string) {
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function formatDay(key: string): string {
  const [year, month, day] = key.split("-");
  if (!year || !month || !day) return key;
  return `${day}.${month}.${year}`;
}

function formatRange(startKey: string, endKey: string): string {
  if (!startKey && !endKey) return "";
  if (!endKey || startKey === endKey) return formatDay(startKey);
  return `${formatDay(startKey)} — ${formatDay(endKey)}`;
}

function formatPercent(value: number, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value)}%`;
}

function SummaryTile({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "income" | "expense" | "warning" | "accent";
}) {
  const valueColor =
    tone === "income"
      ? GREEN
      : tone === "expense"
        ? RED
        : tone === "warning"
          ? ORANGE
          : tone === "accent"
            ? "#B7A8FF"
            : ACTIVE_TEXT_DARK;
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5 rounded-[9px] px-3.5 py-3"
      style={{ backgroundColor: BACKGROUND_DT }}
    >
      <span
        className="text-xs font-medium leading-4 sm:text-sm"
        style={{ color: PLACEHOLDER_COLOR_DARK }}
      >
        {label}
      </span>
      <span
        className="min-w-0 break-words text-lg font-semibold leading-6 tabular-nums"
        style={{ color: valueColor }}
      >
        {value}
      </span>
      {hint ? (
        <span className="text-xs leading-4 text-white/45 tabular-nums">{hint}</span>
      ) : null}
    </div>
  );
}

function BreakdownRow({
  label,
  amount,
  count,
  hint,
  color,
  currency,
  nested = false,
}: {
  label: string;
  amount: number;
  count?: number;
  hint?: ReactNode;
  color?: string;
  currency: string;
  nested?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3 py-2",
        nested && "pl-4"
      )}
      style={{ borderBottom: `1px solid ${SUBTLE_BORDER}` }}
    >
      <div className="min-w-0 flex-1">
        <div
          className={cn("text-sm leading-5", nested ? "text-white/70" : "text-white/85")}
          style={color && !nested ? { color } : undefined}
        >
          {label}
        </div>
        {hint ? (
          <div className="mt-0.5 text-xs leading-4 text-white/45">{hint}</div>
        ) : null}
      </div>
      <div className="shrink-0 text-right">
        <div className="flex items-center justify-end gap-1.5 text-sm font-medium leading-5 tabular-nums">
          <span style={{ color: color ?? ACTIVE_TEXT_DARK }}>
            {formatAmount(Math.abs(amount))}
          </span>
          <CurrencyChip code={currency} className="shrink-0" />
        </div>
        {count != null ? (
          <div className="mt-0.5 text-xs leading-4 text-white/45 tabular-nums">
            {count} {pluralize(count, "операция", "операции", "операций")}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function StateBadge({ state }: { state: CategoryPlanFactPlannedItem["state"] }) {
  const map = {
    realized: { label: "Реализовано", color: GREEN, bg: "rgba(52,211,153,0.14)" },
    skipped: { label: "Пропущено", color: "rgba(255,255,255,0.55)", bg: "rgba(255,255,255,0.07)" },
    overdue: { label: "Просрочено", color: ORANGE, bg: "rgba(255,141,40,0.18)" },
    upcoming: { label: "Ожидает", color: "#B7A8FF", bg: "rgba(127,92,255,0.18)" },
  }[state];
  return (
    <span
      className="inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none"
      style={{ color: map.color, backgroundColor: map.bg }}
    >
      {map.label}
    </span>
  );
}

function LinkBadge({ item }: { item: CategoryPlanFactActualItem }) {
  const config =
    item.link_kind === "period"
      ? { label: "К плановой периода", color: GREEN, bg: "rgba(52,211,153,0.14)" }
      : item.link_kind === "overdue"
        ? { label: "К просроченной", color: ORANGE, bg: "rgba(255,141,40,0.18)" }
        : item.link_kind === "future"
          ? { label: "К плановой другого периода", color: "#B7A8FF", bg: "rgba(127,92,255,0.18)" }
          : { label: "Без привязки", color: "rgba(255,255,255,0.55)", bg: "rgba(255,255,255,0.07)" };
  return (
    <span
      className="inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none"
      style={{ color: config.color, backgroundColor: config.bg }}
    >
      {config.label}
    </span>
  );
}

function CollapsibleList({
  title,
  count,
  children,
  defaultOpen = false,
}: {
  title: string;
  count: number;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (count <= 0) return null;
  return (
    <div
      className="mt-3 overflow-hidden rounded-[8px]"
      style={{ backgroundColor: "rgba(255,255,255,0.035)" }}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium text-white/80 active:bg-white/5"
      >
        <span>
          {title} <span className="text-white/45 tabular-nums">· {count}</span>
        </span>
        {open ? (
          <ChevronUp className="size-4 shrink-0 text-white/50" aria-hidden />
        ) : (
          <ChevronDown className="size-4 shrink-0 text-white/50" aria-hidden />
        )}
      </button>
      {open ? (
        <div
          className="px-3 py-1"
          style={{ borderTop: `1px solid ${SUBTLE_BORDER}` }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

function PlannedItemsList({
  items,
  currency,
  showInPeriodFlag = false,
}: {
  items: CategoryPlanFactPlannedItem[];
  currency: string;
  showInPeriodFlag?: boolean;
}) {
  return (
    <div>
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-start justify-between gap-3 py-2"
          style={{ borderBottom: `1px solid ${SUBTLE_BORDER}` }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm text-white/85 tabular-nums">
                {formatDay(item.planned_date)}
              </span>
              {item.category_name ? (
                <span className="truncate text-xs text-white/50">
                  {item.category_name}
                </span>
              ) : null}
              <StateBadge state={item.state} />
              {showInPeriodFlag ? (
                <span className="text-[11px] text-white/45">
                  {item.in_selected_period ? "в периоде" : "до периода"}
                </span>
              ) : null}
            </div>
            {item.comment ? (
              <div className="mt-0.5 truncate text-xs text-white/45">
                {item.comment}
              </div>
            ) : null}
            {item.linked_actual_id != null && item.linked_actual_date ? (
              <div className="mt-0.5 text-xs text-white/45 tabular-nums">
                Факт от {formatDay(item.linked_actual_date)}
                {item.linked_actual_amount_rub != null
                  ? ` · ${formatAmount(item.linked_actual_amount_rub)} ${currency}`
                  : ""}
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-sm font-medium tabular-nums text-white/85">
            <span>{formatAmount(item.amount_rub)}</span>
            <CurrencyChip code={currency} className="shrink-0" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ActualItemsList({
  items,
  currency,
}: {
  items: CategoryPlanFactActualItem[];
  currency: string;
}) {
  return (
    <div>
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-start justify-between gap-3 py-2"
          style={{ borderBottom: `1px solid ${SUBTLE_BORDER}` }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm text-white/85 tabular-nums">
                {formatDay(item.actual_date)}
              </span>
              {item.category_name ? (
                <span className="truncate text-xs text-white/50">
                  {item.category_name}
                </span>
              ) : null}
              <LinkBadge item={item} />
              {item.is_late ? (
                <span className="text-[11px] font-medium text-orange-300">
                  позже срока
                </span>
              ) : null}
            </div>
            {item.comment ? (
              <div className="mt-0.5 truncate text-xs text-white/45">
                {item.comment}
              </div>
            ) : null}
            {item.linked_planned_date ? (
              <div className="mt-0.5 text-xs text-white/45 tabular-nums">
                Плановая от {formatDay(item.linked_planned_date)}
                {item.linked_planned_amount_rub != null
                  ? ` · ${formatAmount(item.linked_planned_amount_rub)} ${currency}`
                  : ""}
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-sm font-medium tabular-nums text-white/85">
            <span>{formatAmount(item.amount_rub)}</span>
            <CurrencyChip code={currency} className="shrink-0" />
          </div>
        </div>
      ))}
    </div>
  );
}

function BudgetCard({
  item,
  direction,
  selectedCategoryName,
  currency,
}: {
  item: CategoryPlanFactBudgetItem;
  direction: "INCOME" | "EXPENSE";
  selectedCategoryName: string;
  currency: string;
}) {
  const isIncome = direction === "INCOME";
  const progress =
    item.target_rub > 0
      ? item.actual_rub / item.target_rub
      : item.actual_rub > 0
        ? Number.POSITIVE_INFINITY
        : 0;
  const color = getGoalProgressColor(
    Number.isFinite(progress) ? progress : 1,
    isIncome
  );
  const overageColor = isIncome ? GREEN : BURGUNDY;
  const hasTarget = item.target_rub > 0;
  const percent = hasTarget ? (item.actual_rub / item.target_rub) * 100 : null;
  const over = item.remaining_rub < 0;
  const statusLabel = over
    ? `${isIncome ? "Сверх плана" : "Перерасход"} ${formatAmount(item.excess_rub)}`
    : `Остаток ${formatAmount(Math.max(0, item.remaining_rub))}`;
  const bridgeLabel = item.period in BUDGET_PERIOD_LABELS
    ? BUDGET_PERIOD_LABELS[item.period]
    : item.period;

  return (
    <div
      className="rounded-[9px] px-3.5 py-3"
      style={{ backgroundColor: BACKGROUND_DT }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium text-white/90">{item.name}</span>
            <span
              className="inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none"
              style={{
                color: "#B7A8FF",
                backgroundColor: "rgba(127,92,255,0.18)",
              }}
            >
              {bridgeLabel}
            </span>
            {item.is_longer_period ? (
              <span className="text-[11px] text-white/45">длиннее периода</span>
            ) : null}
          </div>
          <div className="mt-1 text-xs leading-4 text-white/45">
            {formatRange(item.period_start, item.period_end)}
            {item.category_name && item.category_name !== selectedCategoryName
              ? ` · ${item.category_name}`
              : ""}
          </div>
        </div>
        {percent != null ? (
          <span
            className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums"
            style={{
              color,
              backgroundColor: "rgba(255,255,255,0.07)",
            }}
          >
            {formatPercent(percent)}
          </span>
        ) : null}
      </div>

      <div
        className="mt-2.5 grid grid-cols-2 gap-2 text-sm tabular-nums"
      >
        <div className="min-w-0">
          <div className="text-xs text-white/45">План</div>
          <div className="mt-0.5 flex items-center gap-1 font-medium text-white/85">
            <span>{formatAmount(item.target_rub)}</span>
            <CurrencyChip code={currency} className="shrink-0" />
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-white/45">Факт</div>
          <div className="mt-0.5 flex items-center gap-1 font-medium text-white/85">
            <span>{formatAmount(item.actual_rub)}</span>
            <CurrencyChip code={currency} className="shrink-0" />
          </div>
        </div>
      </div>

      <div className="mt-2.5">
        <GoalProgressBar
          progress={progress}
          color={color}
          showPercent={false}
          percentPlacement="end"
          mutedColor={MUTED}
          overageColor={overageColor}
          trackClassName="h-1.5"
        />
      </div>
      <div
        className="mt-2 text-xs tabular-nums"
        style={{ color: over ? (isIncome ? GREEN : RED) : PLACEHOLDER_COLOR_DARK }}
      >
        {statusLabel} {currency}
      </div>
    </div>
  );
}

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-2">
      <h2 className="text-base font-semibold leading-6 text-white/90">
        {title}
      </h2>
      {subtitle ? (
        <p className="mt-0.5 text-xs leading-4 text-white/45">{subtitle}</p>
      ) : null}
    </div>
  );
}

export default function CategoryPlanFactReportPage() {
  const toast = useToast();
  const { data: session, status } = useSession();
  const { openFilters } = useSidebar();
  const { baseCurrency } = useBaseCurrency();

  const [periodRange, setPeriodRange] = useState(() =>
    getMonthRangeFor(new Date())
  );
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(
    null
  );
  const [categorySelectorOpen, setCategorySelectorOpen] = useState(false);
  const [data, setData] = useState<CategoryPlanFactOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categories),
    [categories]
  );
  const categoryOptions = useMemo<CategoryFilterOption[]>(
    () =>
      buildCategoryPaths(categories)
        .map((path) => {
          const key = makeCategoryPathKey(
            normalizeCategoryValue(path.l1),
            normalizeCategoryValue(path.l2),
            normalizeCategoryValue(path.l3)
          );
          return {
            key,
            id: path.categoryId,
            l1: path.l1,
            l2: path.l2,
            l3: path.l3,
            label: path.label,
            leafLabel: path.l3 || path.l2 || path.l1 || path.label,
          };
        })
        .sort((a, b) => a.label.localeCompare(b.label, "ru", { sensitivity: "base" })),
    [categories]
  );
  const defaultCategoryId = useMemo(() => {
    const expenseRoot = categories.find(
      (node) => node.scope === "EXPENSE" && !node.archived_at
    );
    return (expenseRoot ?? categories[0])?.id ?? null;
  }, [categories]);

  useEffect(() => {
    if (status !== "authenticated" || !session) return;
    let cancelled = false;
    setCategoriesLoading(true);
    fetchCategories()
      .then((nodes) => {
        if (!cancelled) setCategories(nodes);
      })
      .catch(() => {
        if (!cancelled) setCategories([]);
      })
      .finally(() => {
        if (!cancelled) setCategoriesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session, status]);

  useEffect(() => {
    if (
      selectedCategoryId != null &&
      categoryLookup.idToPath.has(selectedCategoryId)
    ) {
      return;
    }
    if (defaultCategoryId != null) {
      setSelectedCategoryId(defaultCategoryId);
    }
  }, [categoryLookup, defaultCategoryId, selectedCategoryId]);

  const rangeStartKey = periodRange.startKey;
  const rangeEndKey = periodRange.endKey;
  const selectedPeriod = useMemo(
    () => resolvePlanFactPeriod(rangeStartKey, rangeEndKey),
    [rangeStartKey, rangeEndKey]
  );
  const selectedCategoryOption = useMemo(
    () =>
      selectedCategoryId == null
        ? null
        : categoryOptions.find((option) => option.id === selectedCategoryId) ?? null,
    [categoryOptions, selectedCategoryId]
  );
  const selectedCategoryPathLabel = useMemo(() => {
    if (selectedCategoryId == null) return null;
    return categoryLookup.idToPath.get(selectedCategoryId)?.join(" / ") ?? null;
  }, [categoryLookup, selectedCategoryId]);
  const selectedCategoryLeafName =
    selectedCategoryOption?.leafLabel ?? "Категория";
  const selectedCategoryKeys = useMemo(
    () =>
      new Set<string | number>(
        selectedCategoryOption ? [selectedCategoryOption.key] : []
      ),
    [selectedCategoryOption]
  );

  const openCategorySelector = useCallback(() => {
    flushSync(() => setCategorySelectorOpen(true));
  }, []);

  const load = useCallback(async () => {
    if (status !== "authenticated" || !session) return;
    if (selectedCategoryId == null) return;
    setLoading(true);
    setLoadFailed(false);
    try {
      const period = selectedPeriod;
      if (!period) {
        throw new Error(
          "Выберите период: неделю, месяц, несколько полных месяцев или год"
        );
      }
      const result =
        period.kind === "months"
          ? await fetchCategoryPlanFact({
              categoryId: selectedCategoryId,
              dateFrom: period.startKey,
              dateTo: period.endKey,
            })
          : await fetchCategoryPlanFact({
              categoryId: selectedCategoryId,
              periodType: period.periodType,
              periodKey: period.periodKey,
            });
      setData(result);
    } catch (err) {
      setData(null);
      setLoadFailed(true);
      toast.error({
        title: "Не удалось загрузить отчёт",
        text: err instanceof Error ? err.message : "Попробуйте ещё раз.",
      });
    } finally {
      setLoading(false);
    }
  }, [selectedCategoryId, selectedPeriod, session, status, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(async () => {
    await load();
  });

  const applyPeriodRange = useCallback(
    (range: { startKey: string; endKey: string }) => {
      const normalized = normalizePlanFactRange(range);
      if (!normalized) return;
      setPeriodRange({
        startKey: normalized.startKey,
        endKey: normalized.endKey,
      });
    },
    []
  );

  const today = new Date();
  const weekRange = getIsoWeekRangeFor(today);
  const monthRange = getMonthRangeFor(today);
  const yearRange = getYearRangeFor(today);
  const periodRangeIsDefault =
    rangeStartKey === monthRange.startKey && rangeEndKey === monthRange.endKey;
  const periodPresetValue =
    rangeStartKey === weekRange.startKey && rangeEndKey === weekRange.endKey
      ? "week"
      : periodRangeIsDefault
        ? "month"
        : rangeStartKey === yearRange.startKey && rangeEndKey === yearRange.endKey
          ? "year"
          : "custom";
  const categoryIsDefault = selectedCategoryId === defaultCategoryId;
  const hasAnyFilter = !periodRangeIsDefault || !categoryIsDefault;

  const resetAllFilters = useCallback(() => {
    setPeriodRange(getMonthRangeFor(new Date()));
    setSelectedCategoryId(defaultCategoryId);
  }, [defaultCategoryId]);

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      <ReportPeriodChip
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        active={!periodRangeIsDefault}
        onClick={() => setPeriodSheetOpen(true)}
        icon={
          <ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />
        }
      />
      <QuickFilterChip
        label={selectedCategoryLeafName}
        active={!categoryIsDefault}
        showChevron
        onClick={openCategorySelector}
        ariaLabel="Выбрать категорию"
        icon={<ReportFilterChipIcon src="/images/navigation/categories.png" />}
      />
    </SimpleMobileFilterBar>
  );

  const categorySelector = (
    <button
      type="button"
      onClick={openCategorySelector}
      aria-label="Выбрать категорию"
      aria-haspopup="dialog"
      className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-[9px] px-3 py-2 text-left transition-colors active:bg-white/10 md:min-h-10"
      style={{
        backgroundColor: "rgba(255,255,255,0.04)",
        border: "1px solid rgba(255,255,255,0.10)",
      }}
    >
      {selectedCategoryId != null ? (
        <CategoryIconImage
          categoryId={selectedCategoryId}
          categoryLookup={categoryLookup}
          apiBase={API_BASE}
          size={24}
          className="size-6 shrink-0"
          fallbackIconColor={ACTIVE_TEXT_DARK}
        />
      ) : null}
      <span
        className="min-w-0 flex-1 truncate text-sm"
        style={{
          color: selectedCategoryPathLabel ? ACTIVE_TEXT_DARK : PLACEHOLDER_COLOR_DARK,
        }}
      >
        {selectedCategoryPathLabel ?? "Выберите категорию"}
      </span>
      <ChevronDown className="size-4 shrink-0 text-white/50" aria-hidden />
    </button>
  );

  const settingsForm = (
    <>
      <FilterSectionTitle
        title="Категория"
        iconSrc="/images/navigation/categories.png"
        showReset={!categoryIsDefault}
        onReset={() => setSelectedCategoryId(defaultCategoryId)}
      >
        {categorySelector}
        <p className="mt-2 text-xs leading-4 text-white/45">
          Отчёт учитывает выбранную категорию и все её подкатегории.
        </p>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Период"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={!periodRangeIsDefault}
        onReset={() => setPeriodRange(getMonthRangeFor(new Date()))}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Неделя"
            active={periodPresetValue === "week"}
            onClick={() => applyPeriodRange(weekRange)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label="Месяц"
            active={periodPresetValue === "month"}
            onClick={() => applyPeriodRange(monthRange)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label="Год"
            active={periodPresetValue === "year"}
            onClick={() => applyPeriodRange(yearRange)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label={formatReportPeriodChipLabel(rangeStartKey, rangeEndKey)}
            active={periodPresetValue === "custom"}
            showChevron
            onClick={() => setPeriodSheetOpen(true)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
        </div>
      </FilterSectionTitle>
    </>
  );

  const renderContent = () => {
    if (loading || categoriesLoading) {
      return (
        <div className="flex flex-col gap-3" aria-hidden>
          <Skeleton className="h-[112px] w-full rounded-[10px]" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-[92px] w-full rounded-[10px]" />
            <Skeleton className="h-[92px] w-full rounded-[10px]" />
            <Skeleton className="h-[92px] w-full rounded-[10px]" />
            <Skeleton className="h-[92px] w-full rounded-[10px]" />
          </div>
          <Skeleton className="h-[210px] w-full rounded-[10px]" />
          <Skeleton className="h-[210px] w-full rounded-[10px]" />
        </div>
      );
    }
    if (!categoryLookup.idToPath.size || selectedCategoryId == null) {
      return (
        <ReportEmptyState
          report="category-plan-fact"
          title="Нет категорий"
          description="Создайте категорию, чтобы построить отчёт план-факта."
        />
      );
    }
    if (loadFailed) {
      return (
        <ReportEmptyState
          report="category-plan-fact"
          title="Отчёт недоступен"
          description="Попробуйте обновить страницу или выбрать другую категорию и период."
        />
      );
    }
    if (!data) {
      return (
        <ReportEmptyState
          report="category-plan-fact"
          title="Нет данных"
          description="Попробуйте выбрать другую категорию или период."
        />
      );
    }

    const { planned, actual, budgets } = data;
    const category = data.category;
    const isIncome = category.direction === "INCOME";
    const currency = data.base_currency || baseCurrency;
    const periodBudgets = budgets.period_budgets;
    const longerBudgets = budgets.longer_budgets;
    const periodBudgetsTarget = periodBudgets.reduce(
      (sum, item) => sum + item.target_rub,
      0
    );
    const periodBudgetsActual = periodBudgets.reduce(
      (sum, item) => sum + item.actual_rub,
      0
    );
    const budgetCount = periodBudgets.length + longerBudgets.length;
    const realizationRatio =
      planned.scheduled_amount_rub > 0
        ? planned.realized_planned_amount_rub / planned.scheduled_amount_rub
        : 0;
    const linkedRatio =
      actual.total_amount_rub > 0
        ? actual.linked_amount_rub / actual.total_amount_rub
        : 0;
    const selectedCategoryName = category.name;
    const factClamped = data.fact_end_date !== data.end_date;

    return (
      <div className="flex min-w-0 flex-col gap-4 md:gap-5">
        <ReportPanel padded>
          <div className="flex items-start gap-3">
            <CategoryIconImage
              categoryId={category.id}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              size={40}
              className="size-10 shrink-0"
              fallbackIconColor={ACCENT}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 break-words text-lg font-semibold leading-6 text-white/95">
                  {category.name}
                </h1>
                <ReportTypeBadge tone={isIncome ? "income" : "expense"}>
                  {CATEGORY_SCOPE_LABELS[category.scope as keyof typeof CATEGORY_SCOPE_LABELS] ??
                    (isIncome ? "Доход" : "Расход")}
                </ReportTypeBadge>
              </div>
              <p className="mt-1 text-xs leading-4 text-white/50">
                {formatRange(data.start_date, data.end_date)}
                {factClamped
                  ? ` · факт по ${formatDay(data.fact_end_date)}`
                  : ""}
                {selectedCategoryPathLabel &&
                selectedCategoryPathLabel !== category.name
                  ? ` · ${selectedCategoryPathLabel}`
                  : ""}
              </p>
            </div>
          </div>
        </ReportPanel>

        <div className="grid min-w-0 grid-cols-2 gap-3">
          <SummaryTile
            label="Плановые в периоде"
            value={
              <span className="flex flex-wrap items-center gap-1.5">
                <span>{formatAmount(planned.scheduled_amount_rub)}</span>
                <CurrencyChip code={currency} className="shrink-0" />
              </span>
            }
            hint={`${planned.scheduled_count} ${pluralize(
              planned.scheduled_count,
              "операция",
              "операции",
              "операций"
            )}`}
          />
          <SummaryTile
            label="Просроченные плановые"
            tone={planned.overdue_total_count > 0 ? "warning" : "default"}
            value={
              <span className="flex flex-wrap items-center gap-1.5">
                <span>{formatAmount(planned.overdue_total_amount_rub)}</span>
                <CurrencyChip code={currency} className="shrink-0" />
              </span>
            }
            hint={`${planned.overdue_total_count} всего${
              planned.overdue_in_period_count
                ? ` · ${planned.overdue_in_period_count} в периоде`
                : ""
            }`}
          />
          <SummaryTile
            label="Факт в периоде"
            value={
              <span className="flex flex-wrap items-center gap-1.5">
                <span>{formatAmount(actual.total_amount_rub)}</span>
                <CurrencyChip code={currency} className="shrink-0" />
              </span>
            }
            hint={`${actual.total_count} ${pluralize(
              actual.total_count,
              "операция",
              "операции",
              "операций"
            )} · привязано ${actual.linked_count}`}
          />
          <SummaryTile
            label="Бюджеты"
            tone={budgetCount > 0 ? "accent" : "default"}
            value={
              budgetCount > 0 ? (
                <span className="flex flex-wrap items-center gap-1.5">
                  <span>{periodBudgets.length + longerBudgets.length}</span>
                  <span className="text-sm font-normal text-white/55">
                    {pluralize(budgetCount, "бюджет", "бюджета", "бюджетов")}
                  </span>
                </span>
              ) : (
                "Не заданы"
              )
            }
            hint={
              budgetCount > 0
                ? `план ${formatAmount(periodBudgetsTarget)} · факт ${formatAmount(
                    periodBudgetsActual
                  )}`
                : "по выбранной категории"
            }
          />
        </div>

        <ReportPanel padded>
          <SectionHeading
            title="Плановые операции"
            subtitle="Сколько запланировано в периоде, что реализовано и что просрочено"
          />
          <div>
            <BreakdownRow
              label="Запланировано в периоде"
              amount={planned.scheduled_amount_rub}
              count={planned.scheduled_count}
              currency={currency}
            />
            <BreakdownRow
              label="Реализовано"
              amount={planned.realized_planned_amount_rub}
              count={planned.realized_count}
              currency={currency}
              color={GREEN}
              hint={
                planned.realized_count > 0
                  ? `Факт по связанным: ${formatAmount(
                      planned.realized_actual_amount_rub
                    )} ${currency}`
                  : undefined
              }
            />
            <BreakdownRow
              label="Просрочено (открытые)"
              amount={planned.overdue_total_amount_rub}
              count={planned.overdue_total_count}
              currency={currency}
              color={planned.overdue_total_count > 0 ? ORANGE : undefined}
              hint={
                planned.overdue_total_count > 0
                  ? `в периоде: ${planned.overdue_in_period_count} · до периода: ${planned.overdue_before_period_count}`
                  : "нет просроченных планов"
              }
            />
            <BreakdownRow
              label="Ожидают оплаты в периоде"
              amount={planned.upcoming_amount_rub}
              count={planned.upcoming_count}
              currency={currency}
            />
            <BreakdownRow
              label="Пропущено"
              amount={planned.skipped_amount_rub}
              count={planned.skipped_count}
              currency={currency}
            />
          </div>
          {planned.scheduled_amount_rub > 0 ? (
            <div className="mt-3">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-white/45">
                <span>Реализация плана по сумме</span>
                <span className="tabular-nums text-white/70">
                  {formatPercent(realizationRatio * 100)}
                </span>
              </div>
              <GoalProgressBar
                progress={Math.min(1, Math.max(0, realizationRatio))}
                color={GREEN}
                showPercent={false}
                percentPlacement="end"
                mutedColor={MUTED}
                trackClassName="h-1.5"
              />
            </div>
          ) : null}

          <CollapsibleList
            title="Плановые операции периода"
            count={data.planned_items.length}
          >
            <PlannedItemsList items={data.planned_items} currency={currency} />
          </CollapsibleList>
          <CollapsibleList
            title="Просроченные плановые"
            count={data.overdue_items.length}
            defaultOpen={planned.overdue_total_count > 0}
          >
            <PlannedItemsList
              items={data.overdue_items}
              currency={currency}
              showInPeriodFlag
            />
          </CollapsibleList>
        </ReportPanel>

        <ReportPanel padded>
          <SectionHeading
            title="Фактические операции"
            subtitle="Как факт соотносится с плановыми и просроченными планами"
          />
          <div>
            <BreakdownRow
              label="Всего фактических в периоде"
              amount={actual.total_amount_rub}
              count={actual.total_count}
              currency={currency}
            />
            <BreakdownRow
              label="Привязано к плановым"
              amount={actual.linked_amount_rub}
              count={actual.linked_count}
              currency={currency}
              color={GREEN}
            />
            <BreakdownRow
              label="к плановым выбранного периода"
              amount={actual.linked_to_period_planned_amount_rub}
              count={actual.linked_to_period_planned_count}
              currency={currency}
              nested
            />
            <BreakdownRow
              label="к просроченным планам прошлых периодов"
              amount={actual.linked_to_overdue_planned_amount_rub}
              count={actual.linked_to_overdue_planned_count}
              currency={currency}
              color={
                actual.linked_to_overdue_planned_count > 0 ? ORANGE : undefined
              }
              nested
            />
            {actual.linked_to_other_planned_count > 0 ? (
              <BreakdownRow
                label="к плановым других периодов"
                amount={actual.linked_to_other_planned_amount_rub}
                count={actual.linked_to_other_planned_count}
                currency={currency}
                nested
              />
            ) : null}
            {actual.linked_late_count > 0 ? (
              <BreakdownRow
                label="из привязанных оплачено позже срока"
                amount={actual.linked_late_amount_rub}
                count={actual.linked_late_count}
                currency={currency}
                color={ORANGE}
                nested
              />
            ) : null}
            <BreakdownRow
              label="Без привязки к плану"
              amount={actual.unlinked_amount_rub}
              count={actual.unlinked_count}
              currency={currency}
            />
          </div>
          {actual.total_amount_rub > 0 ? (
            <div className="mt-3">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-white/45">
                <span>Доля факта с привязкой к плану</span>
                <span className="tabular-nums text-white/70">
                  {formatPercent(linkedRatio * 100)}
                </span>
              </div>
              <GoalProgressBar
                progress={Math.min(1, Math.max(0, linkedRatio))}
                color={ACCENT}
                showPercent={false}
                percentPlacement="end"
                mutedColor={MUTED}
                trackClassName="h-1.5"
              />
            </div>
          ) : null}

          <CollapsibleList
            title="Фактические операции периода"
            count={data.actual_items.length}
          >
            <ActualItemsList items={data.actual_items} currency={currency} />
          </CollapsibleList>
        </ReportPanel>

        <ReportPanel padded>
          <SectionHeading
            title="Бюджеты"
            subtitle="Исполнение бюджетов по выбранной категории и её подкатегориям"
          />
          {periodBudgets.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium uppercase tracking-wide text-white/40">
                Бюджеты этого периода
              </div>
              {periodBudgets.map((item) => (
                <BudgetCard
                  key={`period-${item.id}`}
                  item={item}
                  direction={category.direction}
                  selectedCategoryName={selectedCategoryName}
                  currency={currency}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm leading-5 text-white/50">
              На выбранный период бюджет по этой категории не задан.
            </p>
          )}

          {longerBudgets.length > 0 ? (
            <div className="mt-4 flex flex-col gap-2">
              <div className="text-xs font-medium uppercase tracking-wide text-white/40">
                Бюджеты длиннее выбранного периода
              </div>
              <p className="-mt-0.5 text-xs leading-4 text-white/45">
                Показано исполнение за собственный период каждого бюджета.
              </p>
              {longerBudgets.map((item, index) => (
                <BudgetCard
                  key={`longer-${item.id}-${item.period_start}-${index}`}
                  item={item}
                  direction={category.direction}
                  selectedCategoryName={selectedCategoryName}
                  currency={currency}
                />
              ))}
            </div>
          ) : null}
        </ReportPanel>
      </div>
    );
  };

  return (
    <>
      <ReportPage
        report="category-plan-fact"
        title="План-факт по категории"
        description="Разбивка плана и факта по одной категории: плановые и просроченные операции, бюджеты и их исполнение"
        filterBar={quickFilterBar}
      >
        {renderContent()}

        <PeriodRangeSheet
          open={periodSheetOpen}
          onOpenChange={setPeriodSheetOpen}
          startKey={rangeStartKey}
          endKey={rangeEndKey}
          onApply={applyPeriodRange}
          selectionMode="fullPeriods"
          title="Период"
        />
      </ReportPage>
      <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
        {settingsForm}
      </ReportFilterPortal>
      <MobileFilterSearchOverlay
        open={categorySelectorOpen}
        onOpenChange={setCategorySelectorOpen}
        options={categoryOptions}
        getOptionLabel={(option) => option.label}
        getOptionKey={(option) => option.key}
        selectedKeys={selectedCategoryKeys}
        onToggleKey={(key) => {
          const option = categoryOptions.find((item) => item.key === key);
          if (option?.id != null) {
            setSelectedCategoryId(option.id);
          }
          setCategorySelectorOpen(false);
        }}
        searchPlaceholder="Категория"
        emptyMessage="Нет категорий"
        noResultsMessage="Ничего не найдено"
        applyLabel="Готово"
        renderOption={(option) => (
          <>
            {option.id != null ? (
              <CategoryIconImage
                categoryId={option.id}
                categoryLookup={categoryLookup}
                apiBase={API_BASE}
                size={32}
                fallbackIconColor={ACTIVE_TEXT_DARK}
              />
            ) : null}
            <span className="min-w-0 flex-1 break-words text-base">
              {option.label}
            </span>
          </>
        )}
      />
    </>
  );
}
