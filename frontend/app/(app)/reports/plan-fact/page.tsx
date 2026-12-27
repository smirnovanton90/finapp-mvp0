"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";

import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobileCardPress } from "@/components/mobile-card-press";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import {
  FILTER_CHIP_ICON_SRC,
  QuickFilterChip,
} from "@/components/quick-filter-chip";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import {
  WidgetFilterDialog,
  type WidgetFilterOption,
} from "@/components/widget-filter-dialog";
import {
  ReportEmptyState,
  ReportFilterChipIcon,
  ReportFilterPortal,
  ReportPage,
  ReportPeriodChip,
  formatReportPeriodChipLabel,
  useOpenReportFilters,
} from "@/components/reports/report-ui";
import { Skeleton } from "@/components/ui/skeleton";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import {
  API_BASE,
  fetchCategories,
  fetchPlanFactTable,
  fetchPlanSnapshots,
  type CategoryNode,
  type PlanFactTableOut,
  type PlanFactTableRow,
  type PlanSnapshotListItem,
  type PlanSnapshotPeriodType,
} from "@/lib/api";
import {
  buildCategoryLookup,
  type CategoryLookup,
} from "@/lib/categories";
import { formatSnapshotOptionLabel } from "@/lib/plan-snapshot-labels";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BURGUNDY,
  GREEN,
  GREEN_TRANSACTION,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import {
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import { formatAmount } from "@/lib/item-utils";
import {
  getPeriodKey,
  parseDateKey,
  toDateKey,
} from "@/lib/report-period-utils";
import { cn } from "@/lib/utils";

const LIVE_SNAPSHOT_VALUE = "live";
const MUTED = "rgba(255,255,255,0.55)";
const PLAN_LAYER_FILTER_OPTIONS: WidgetFilterOption[] = [
  {
    key: "planned",
    label: "Плановые",
    description: "Плановые транзакции в плане",
  },
  {
    key: "budget",
    label: "Бюджет",
    description: "Невыполненный бюджет периода в плане",
  },
];

type SnapshotOption = {
  id: number | null;
  label: string;
};


type PlanLayers = {
  planned: boolean;
  /** Невыполненный бюджет периода (лимит бюджета). */
  budget: boolean;
};

const DEFAULT_PLAN_LAYERS: PlanLayers = {
  planned: true,
  budget: true,
};

function togglePlanLayer(prev: PlanLayers, key: keyof PlanLayers): PlanLayers {
  const next = { ...prev, [key]: !prev[key] };
  if (!next.planned && !next.budget) {
    return { ...next, [key]: true };
  }
  return next;
}

type PlanFactPeriodSelection = {
  kind: "week" | "month" | "months" | "year";
  startKey: string;
  endKey: string;
  periodType: PlanSnapshotPeriodType;
  periodKey: string;
  snapshotPeriodType: PlanSnapshotPeriodType;
  snapshotPeriodKey: string;
};

function getMonthRangeFor(date: Date) {
  return {
    startKey: toDateKey(new Date(date.getFullYear(), date.getMonth(), 1)),
    endKey: toDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0)),
  };
}

function getIsoWeekRangeFor(date: Date) {
  const offset = (date.getDay() + 6) % 7;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset);
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6
  );
  return { startKey: toDateKey(monday), endKey: toDateKey(sunday) };
}

/**
 * Ограничение периода план-факта: только полная неделя (пн–вс),
 * один полный месяц, несколько полных месяцев или полный год.
 */
function resolvePlanFactPeriod(
  startKey: string,
  endKey: string
): PlanFactPeriodSelection | null {
  if (!startKey || !endKey) return null;
  const [rawStart, rawEnd] =
    startKey <= endKey ? [startKey, endKey] : [endKey, startKey];
  const startDate = parseDateKey(rawStart);
  const endDate = parseDateKey(rawEnd);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return null;
  }

  const startMonthKey = toDateKey(
    new Date(startDate.getFullYear(), startDate.getMonth(), 1)
  );
  const endMonthEndKey = toDateKey(
    new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0)
  );
  if (rawStart === startMonthKey && rawEnd === endMonthEndKey) {
    const startMonth = rawStart.slice(0, 7);
    const endMonth = rawEnd.slice(0, 7);
    if (startMonth === endMonth) {
      return {
        kind: "month",
        startKey: rawStart,
        endKey: rawEnd,
        periodType: "MONTHLY",
        periodKey: startMonth,
        snapshotPeriodType: "MONTHLY",
        snapshotPeriodKey: startMonth,
      };
    }
    if (
      startDate.getMonth() === 0 &&
      endDate.getMonth() === 11 &&
      startDate.getFullYear() === endDate.getFullYear()
    ) {
      const year = String(startDate.getFullYear());
      return {
        kind: "year",
        startKey: rawStart,
        endKey: rawEnd,
        periodType: "YEARLY",
        periodKey: year,
        snapshotPeriodType: "YEARLY",
        snapshotPeriodKey: year,
      };
    }
    return {
      kind: "months",
      startKey: rawStart,
      endKey: rawEnd,
      periodType: "MONTHLY",
      periodKey: `${startMonth}..${endMonth}`,
      snapshotPeriodType: "MONTHLY",
      snapshotPeriodKey: startMonth,
    };
  }

  if (startDate.getDay() === 1 && endDate.getDay() === 0) {
    const diffDays = Math.round(
      (Date.UTC(
        endDate.getFullYear(),
        endDate.getMonth(),
        endDate.getDate()
      ) -
        Date.UTC(
          startDate.getFullYear(),
          startDate.getMonth(),
          startDate.getDate()
        )) /
        86400000
    );
    const weekKey = getPeriodKey(rawStart, "week");
    if (diffDays === 6 && getPeriodKey(rawEnd, "week") === weekKey) {
      return {
        kind: "week",
        startKey: rawStart,
        endKey: rawEnd,
        periodType: "WEEKLY",
        periodKey: weekKey,
        snapshotPeriodType: "WEEKLY",
        snapshotPeriodKey: weekKey,
      };
    }
  }

  return null;
}

function normalizePlanFactRange(
  range: { startKey: string; endKey: string },
  today: Date = new Date()
): PlanFactPeriodSelection | null {
  if (!range.startKey) return null;
  const endKey = range.endKey || range.startKey;
  let resolved = resolvePlanFactPeriod(range.startKey, endKey);
  if (!resolved) {
    const fallbackMonth = getMonthRangeFor(parseDateKey(range.startKey));
    resolved = resolvePlanFactPeriod(fallbackMonth.startKey, fallbackMonth.endKey);
  }
  if (!resolved) return null;
  if (resolved.startKey > toDateKey(today)) {
    if (resolved.kind === "week") {
      const currentWeek = getIsoWeekRangeFor(today);
      resolved = resolvePlanFactPeriod(currentWeek.startKey, currentWeek.endKey);
    } else if (resolved.kind === "year") {
      const year = String(today.getFullYear());
      resolved = resolvePlanFactPeriod(`${year}-01-01`, `${year}-12-31`);
    } else {
      const currentMonth = getMonthRangeFor(today);
      resolved = resolvePlanFactPeriod(
        currentMonth.startKey,
        currentMonth.endKey
      );
    }
  }
  return resolved;
}

/** План (предел бара) = плановые +/или бюджет периода. */
function planLimitRub(row: PlanFactTableRow, layers: PlanLayers): number {
  let total = 0;
  if (layers.planned) total += Math.max(0, row.planned_rub);
  if (layers.budget) total += Math.max(0, row.budget_rub);
  return total;
}

function percentLabelFor(fact: number, plan: number) {
  if (plan > 0) return `${Math.round((fact / plan) * 100)}%`;
  return fact > 0 ? "Без плана" : "0%";
}

function CategorySection({
  title,
  rows,
  layers,
  showMonthRemainder,
  showYearRemainder,
  categoryLookup,
  rangeStartKey,
  rangeEndKey,
}: {
  title: string;
  rows: PlanFactTableRow[];
  layers: PlanLayers;
  showMonthRemainder: boolean;
  showYearRemainder: boolean;
  categoryLookup: CategoryLookup;
  rangeStartKey: string;
  rangeEndKey: string;
}) {
  const { baseCurrency } = useBaseCurrency();
  const [expanded, setExpanded] = useState(true);
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<number>>(
    () => new Set()
  );
  const visible = useMemo(() => {
    const hasContent = (row: PlanFactTableRow) =>
      planLimitRub(row, layers) > 0 ||
      Math.max(0, row.fact_rub) > 0 ||
      (showMonthRemainder && row.month_budget_remaining_rub != null) ||
      (showYearRemainder && row.year_budget_remaining_rub != null);
    const filterNode = (row: PlanFactTableRow): PlanFactTableRow | null => {
      const children = (row.children ?? [])
        .map(filterNode)
        .filter((child): child is PlanFactTableRow => child != null)
        .sort((a, b) => {
          const planDiff = planLimitRub(b, layers) - planLimitRub(a, layers);
          if (planDiff !== 0) return planDiff;
          return a.category_name.localeCompare(b.category_name, "ru", {
            sensitivity: "base",
          });
        });
      if (!hasContent(row) && children.length === 0) return null;
      return { ...row, children };
    };
    return rows
      .map(filterNode)
      .filter((row): row is PlanFactTableRow => row != null)
      .sort((a, b) => {
        const planDiff = planLimitRub(b, layers) - planLimitRub(a, layers);
        if (planDiff !== 0) return planDiff;
        return a.category_name.localeCompare(b.category_name, "ru", {
          sensitivity: "base",
        });
      });
  }, [layers, rows, showMonthRemainder, showYearRemainder]);

  if (visible.length === 0) return null;

  const isIncome = visible[0]?.direction === "INCOME";
  const rowMetrics = visible.map((row) => {
    const plan = planLimitRub(row, layers);
    const fact = Math.max(0, row.fact_rub);
    return { row, plan, fact };
  });
  const scaleMax = Math.max(
    1,
    ...rowMetrics.map(({ plan, fact }) => Math.max(plan, fact))
  );
  const totals = rowMetrics.reduce(
    (acc, { plan, fact }) => ({
      fact: acc.fact + fact,
      plan: acc.plan + plan,
    }),
    { fact: 0, plan: 0 }
  );
  const totalProgress =
    totals.plan > 0
      ? totals.fact / totals.plan
      : totals.fact > 0
        ? Number.POSITIVE_INFINITY
        : 0;
  const totalColor = getGoalProgressColor(
    Number.isFinite(totalProgress) ? totalProgress : 1,
    Boolean(isIncome)
  );
  const hasNoPlan = totals.plan <= 0 && totals.fact > 0;
  const overageColor = isIncome ? GREEN_TRANSACTION : BURGUNDY;
  const signColor = isIncome ? GREEN : RED;
  const headerGradient = isIncome
    ? INCOME_SECTION_GRADIENT
    : LIABILITY_SECTION_GRADIENT;
  const sign = isIncome ? "+" : "−";
  const toggle = () => setExpanded((value) => !value);
  const toggleCategory = (id: number) => {
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (row: PlanFactTableRow, depth: number): ReactNode => {
    const plan = planLimitRub(row, layers);
    const fact = Math.max(0, row.fact_rub);
    const children = row.children ?? [];
    const hasChildren = children.length > 0;
    const isNodeExpanded = expandedCategoryIds.has(row.category_id);
    const progress =
      plan > 0
        ? fact / plan
        : fact > 0
          ? Number.POSITIVE_INFINITY
          : 0;
    const barColor = getGoalProgressColor(
      Number.isFinite(progress) ? progress : 1,
      isIncome
    );
    const refs: string[] = [];
    if (showMonthRemainder && row.month_budget_remaining_rub != null) {
      refs.push(
        `мес. ${formatAmount(Math.abs(row.month_budget_remaining_rub))}`
      );
    }
    if (showYearRemainder && row.year_budget_remaining_rub != null) {
      refs.push(
        `год ${formatAmount(Math.abs(row.year_budget_remaining_rub))}`
      );
    }
    const hasNoPlan = plan <= 0 && fact > 0;
    const txQuery = new URLSearchParams({
      category_id: String(row.category_id),
      date_from: rangeStartKey,
      date_to: rangeEndKey,
      direction: isIncome ? "INCOME" : "EXPENSE",
    });

    return (
      <div key={`${row.category_id}-${depth}`} className="py-1">
        <div className="flex min-h-11 items-center gap-2">
          {hasChildren ? (
            <button
              type="button"
              data-card-press-ignore
              aria-expanded={isNodeExpanded}
              aria-label={
                isNodeExpanded
                  ? "Свернуть подкатегории"
                  : "Развернуть подкатегории"
              }
              className="grid size-11 -mx-2 shrink-0 place-items-center rounded-[8px] active:scale-95 active:bg-white/5"
              onClick={() => toggleCategory(row.category_id)}
            >
              <Image
                src="/images/navigation/expand.png"
                alt=""
                width={20}
                height={20}
                unoptimized
                draggable={false}
                className={cn(
                  "size-5 object-contain transition-transform",
                  isNodeExpanded && "rotate-180"
                )}
              />
            </button>
          ) : (
            <span className="-mx-2 size-11 shrink-0" aria-hidden />
          )}
          <Link
            href={`/transactions?${txQuery.toString()}`}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF] active:bg-white/5"
          >
            <CategoryIconImage
              categoryId={row.category_id}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              size={28}
              className="size-7 shrink-0"
              fallbackIconColor={ACCENT}
            />
            <span className="min-w-0 flex-1 truncate text-base leading-5 text-white/60">
              {row.category_name}
            </span>
            <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-base font-medium leading-5 tabular-nums">
              <span style={{ color: barColor }}>{formatAmount(fact)}</span>
              {!hasNoPlan ? (
                <>
                  <span style={{ color: MUTED }}>/</span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>
                    {formatAmount(plan)}
                  </span>
                </>
              ) : null}
              <CurrencyChip code={baseCurrency} className="shrink-0" />
            </span>
            <span
              className={cn(
                CHIP_SHELL_CLASS,
                "shrink-0 font-medium tabular-nums"
              )}
              style={{
                backgroundColor: "rgba(255,255,255,0.08)",
                color: barColor,
              }}
            >
              {percentLabelFor(fact, plan)}
            </span>
          </Link>
        </div>
        <div className="flex min-w-0 flex-col gap-1 pl-9">
          {refs.length > 0 ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm leading-5 tabular-nums text-white/55">
              <span className="min-w-0 truncate">
                Остаток: {refs.join(" · ")}
              </span>
              <CurrencyChip code={baseCurrency} className="shrink-0" />
            </div>
          ) : null}
          <div
            className="min-w-0"
            style={{
              width: `${Math.min(1, Math.max(0.04, Math.max(plan, fact) / scaleMax)) * 100}%`,
            }}
          >
            <GoalProgressBar
              progress={progress}
              color={barColor}
              showPercent={false}
              percentPlacement="end"
              mutedColor={MUTED}
              overageColor={overageColor}
              trackClassName="h-1.5"
            />
          </div>
        </div>
        {hasChildren && isNodeExpanded ? (
          <div className="pl-6">
            {children.map((child) => renderNode(child, depth + 1))}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <MobileCardPress className="overflow-hidden rounded-[10px]">
      <div
        className="flex items-center gap-3 px-6 py-[18px]"
        style={{ background: headerGradient }}
      >
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          aria-label={
            expanded
              ? `Свернуть ${title.toLowerCase()}`
              : `Раскрыть ${title.toLowerCase()}`
          }
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none"
        >
          <span
            className="shrink-0 text-[28px] font-semibold leading-7"
            style={{ color: signColor }}
          >
            {sign}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="flex min-w-0 flex-wrap items-center gap-1 whitespace-nowrap text-[20px] font-semibold leading-7 tabular-nums sm:text-[24px]">
                <span style={{ color: totalColor }}>
                  {formatAmount(totals.fact)}
                </span>
                {!hasNoPlan ? (
                  <>
                    <span style={{ color: MUTED }}>/</span>
                    <span style={{ color: ACTIVE_TEXT_DARK }}>
                      {formatAmount(totals.plan)}
                    </span>
                  </>
                ) : null}
                <CurrencyChip code={baseCurrency} className="shrink-0" />
              </span>
              <span
                className={cn(
                  CHIP_SHELL_CLASS,
                  "shrink-0 font-medium tabular-nums"
                )}
                style={{
                  backgroundColor: "rgba(255,255,255,0.08)",
                  color: totalColor,
                }}
              >
                {percentLabelFor(totals.fact, totals.plan)}
              </span>
            </span>
            <span className="mt-1.5 block max-w-[280px]">
              <GoalProgressBar
                progress={totalProgress}
                color={totalColor}
                showPercent={false}
                percentPlacement="end"
                mutedColor={MUTED}
                overageColor={overageColor}
                trackClassName="h-1.5"
              />
            </span>
          </span>
        </button>
        <button
          type="button"
          data-card-press-ignore
          onClick={toggle}
          aria-label={
            expanded
              ? `Свернуть ${title.toLowerCase()}`
              : `Раскрыть ${title.toLowerCase()}`
          }
          aria-expanded={expanded}
          className="grid size-11 shrink-0 place-items-center rounded-[8px] text-white/85 active:bg-white/10"
        >
          <Image
            src="/images/navigation/expand.png"
            alt=""
            width={24}
            height={24}
            unoptimized
            draggable={false}
            className={cn(
              "size-6 object-contain transition-transform",
              expanded && "rotate-180"
            )}
          />
        </button>
      </div>
      {expanded ? (
        <div
          className="px-6 py-[18px]"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <div className="flex flex-col">
            {visible.map((row) => renderNode(row, 0))}
          </div>
        </div>
      ) : null}
    </MobileCardPress>
  );
}

export default function PlanFactReportPage() {
  const toast = useToast();
  const { data: session, status } = useSession();
  const { openFilters } = useSidebar();
  const openFiltersPanel = useOpenReportFilters();
  const [periodRange, setPeriodRange] = useState(() =>
    getMonthRangeFor(new Date())
  );
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [layers, setLayers] = useState<PlanLayers>(DEFAULT_PLAN_LAYERS);
  const [layersFilterOpen, setLayersFilterOpen] = useState(false);
  const [snapshotId, setSnapshotId] = useState<number | null>(null);
  const [snapshots, setSnapshots] = useState<PlanSnapshotListItem[]>([]);
  const [data, setData] = useState<PlanFactTableOut | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const rangeStartKey = periodRange.startKey;
  const rangeEndKey = periodRange.endKey;
  const selectedPeriod = useMemo(
    () => resolvePlanFactPeriod(rangeStartKey, rangeEndKey),
    [rangeStartKey, rangeEndKey]
  );

  const loadSnapshots = useCallback(async () => {
    if (status !== "authenticated" || !session) return;
    try {
      const snapshotPeriodType =
        selectedPeriod?.snapshotPeriodType ?? "MONTHLY";
      const snapshotPeriodKey =
        selectedPeriod?.snapshotPeriodKey ?? rangeStartKey.slice(0, 7);
      // Базовый срез периода + недавние ежедневные/ручные срезы.
      const [periodSnaps, recentSnaps] = await Promise.all([
        fetchPlanSnapshots({
          period_type: snapshotPeriodType,
          period_key: snapshotPeriodKey,
          ensure_baselines: true,
          limit: 20,
        }).catch(() => [] as PlanSnapshotListItem[]),
        fetchPlanSnapshots({
          ensure_baselines: false,
          limit: 40,
        }).catch(() => [] as PlanSnapshotListItem[]),
      ]);
      const byId = new Map<number, PlanSnapshotListItem>();
      for (const snap of [...periodSnaps, ...recentSnaps]) {
        byId.set(snap.id, snap);
      }
      const merged = [...byId.values()].sort(
        (a, b) => new Date(b.as_of).getTime() - new Date(a.as_of).getTime()
      );
      setSnapshots(merged);
      setSnapshotId((prev) =>
        prev != null && !byId.has(prev) ? null : prev
      );
    } catch {
      setSnapshots([]);
    }
  }, [rangeStartKey, selectedPeriod, session, status]);

  const load = useCallback(async () => {
    if (status !== "authenticated" || !session) return;
    setLoading(true);
    setLoadFailed(false);
    try {
      const period = selectedPeriod;
      if (!period) {
        throw new Error(
          "Выберите период: неделю, месяц, несколько полных месяцев или год"
        );
      }
      const tablePromise =
        period.kind === "months"
          ? fetchPlanFactTable({
              dateFrom: period.startKey,
              dateTo: period.endKey,
              snapshotId,
            })
          : fetchPlanFactTable({
              periodType: period.periodType,
              periodKey: period.periodKey,
              snapshotId,
            });
      const [result, cats] = await Promise.all([
        tablePromise,
        fetchCategories().catch(() => [] as CategoryNode[]),
      ]);
      setData(result);
      setCategoryNodes(cats);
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
  }, [selectedPeriod, session, snapshotId, status, toast]);

  useEffect(() => {
    void loadSnapshots();
  }, [loadSnapshots]);

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(async () => {
    await Promise.all([loadSnapshots(), load()]);
  });

  const snapshotOptions = useMemo<SnapshotOption[]>(
    () => [
      { id: null, label: "Текущий план" },
      ...snapshots.map((snap) => ({
        id: snap.id,
        label: formatSnapshotOptionLabel(snap),
      })),
    ],
    [snapshots]
  );

  const selectedSnapshotOption =
    snapshotOptions.find((opt) => opt.id === snapshotId) ?? snapshotOptions[0]!;

  const snapshotSelector = (
    <MobileSearchSelectOverlay
      value={selectedSnapshotOption}
      options={snapshotOptions}
      getOptionLabel={(opt) => opt.label}
      getOptionKey={(opt) => (opt.id == null ? LIVE_SNAPSHOT_VALUE : opt.id)}
      onSelect={(opt) => setSnapshotId(opt.id)}
      placeholder="Срез плана"
      searchPlaceholder="Поиск среза"
      ariaLabel="Срез плана"
      emptyMessage="Нет срезов"
      noResultsMessage="Ничего не найдено"
      triggerClassName="md:min-h-10 md:py-2 md:text-sm"
    />
  );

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

  const incomeRows = useMemo(
    () => (data?.rows ?? []).filter((r) => r.direction === "INCOME"),
    [data]
  );
  const expenseRows = useMemo(
    () => (data?.rows ?? []).filter((r) => r.direction === "EXPENSE"),
    [data]
  );

  const layerChips = (
    <div
      className="flex flex-wrap gap-2"
      role="group"
      aria-label="Состав плана: плановые платежи и бюджет"
    >
      <QuickFilterChip
        label="Плановые"
        ariaLabel="Плановые транзакции в плане"
        active={layers.planned}
        onClick={() => setLayers((prev) => togglePlanLayer(prev, "planned"))}
        iconSrc="/images/transaction-type/planned.png"
      />
      <QuickFilterChip
        label="Бюджет"
        ariaLabel="Невыполненный бюджет периода в плане"
        active={layers.budget}
        onClick={() => setLayers((prev) => togglePlanLayer(prev, "budget"))}
        iconSrc="/images/dashboard-widgets/goals.png"
      />
    </div>
  );

  const today = new Date();
  const weekRange = getIsoWeekRangeFor(today);
  const monthRange = getMonthRangeFor(today);
  const periodRangeIsDefault =
    rangeStartKey === monthRange.startKey && rangeEndKey === monthRange.endKey;
  const periodPresetValue =
    rangeStartKey === weekRange.startKey && rangeEndKey === weekRange.endKey
      ? "week"
      : rangeStartKey === monthRange.startKey &&
          rangeEndKey === monthRange.endKey
        ? "month"
        : "custom";
  const layersAreDefault =
    layers.planned === DEFAULT_PLAN_LAYERS.planned &&
    layers.budget === DEFAULT_PLAN_LAYERS.budget;
  const selectedLayerKeys = useMemo(
    () =>
      new Set<string>(
        Object.entries(layers)
          .filter(([, active]) => active)
          .map(([key]) => key)
      ),
    [layers]
  );
  const hasAnyFilter =
    !periodRangeIsDefault || !layersAreDefault || snapshotId != null;

  const resetAllFilters = useCallback(() => {
    setPeriodRange(getMonthRangeFor(new Date()));
    setLayers(DEFAULT_PLAN_LAYERS);
    setSnapshotId(null);
  }, []);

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
        icon={<ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />}
      />
      <QuickFilterChip
        label="Срезы"
        active={!layersAreDefault}
        showChevron
        onClick={() => setLayersFilterOpen(true)}
        ariaLabel="Состав плана: плановые и бюджет"
        icon={<ReportFilterChipIcon src="/images/ui/filter.png" />}
      />
      <QuickFilterChip
        label={selectedSnapshotOption.label}
        active={snapshotId != null}
        showChevron
        onClick={openFiltersPanel}
        ariaLabel="Выбрать срез плана"
        icon={<ReportFilterChipIcon src="/images/ui/checkpoint.png" />}
      />
    </SimpleMobileFilterBar>
  );

  const settingsForm = (
    <>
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
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
          <QuickFilterChip
            label="Месяц"
            active={periodPresetValue === "month"}
            onClick={() => applyPeriodRange(monthRange)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
          <QuickFilterChip
            label={formatReportPeriodChipLabel(rangeStartKey, rangeEndKey)}
            active={periodPresetValue === "custom" && !periodRangeIsDefault}
            showChevron
            onClick={() => setPeriodSheetOpen(true)}
            iconSrc={FILTER_CHIP_ICON_SRC.period}
          />
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Срезы"
        iconSrc="/images/ui/filter.png"
        showReset={!layersAreDefault}
        onReset={() => setLayers(DEFAULT_PLAN_LAYERS)}
      >
        {layerChips}
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Срез плана"
        iconSrc="/images/ui/checkpoint.png"
        showReset={snapshotId != null}
        onReset={() => setSnapshotId(null)}
      >
        {snapshotSelector}
      </FilterSectionTitle>
    </>
  );

  const hasAnyData = useMemo(
    () =>
      (data?.rows ?? []).some(
        (row) =>
          planLimitRub(row, layers) > 0 ||
          Math.max(0, row.fact_rub) > 0 ||
          (data?.show_month_remainder &&
            row.month_budget_remaining_rub != null) ||
          (data?.show_year_remainder &&
            row.year_budget_remaining_rub != null)
      ),
    [data, layers]
  );

  const renderContent = () => {
    if (loading) {
      return (
        <div className="flex flex-col gap-3" aria-hidden>
          <Skeleton className="h-[84px] w-full rounded-lg" />
          <Skeleton className="h-[84px] w-full rounded-lg" />
        </div>
      );
    }
    if (loadFailed) {
      return (
        <ReportEmptyState
          report="plan-fact"
          title="Отчёт недоступен"
          description="Попробуйте обновить страницу или выбрать другой период."
        />
      );
    }
    if (!data) {
      return (
        <ReportEmptyState
          report="plan-fact"
          title="Нет данных"
          description="Попробуйте выбрать другой период или срез плана."
        />
      );
    }
    if (!hasAnyData) {
      return (
        <ReportEmptyState
          report="plan-fact"
          title="За выбранный период нет плана и факта"
          description="Выберите другой период или срез плана, либо добавьте плановые платежи и бюджеты по категориям."
        />
      );
    }
    return (
      <div className="flex flex-col gap-3">
        <CategorySection
          title="Доходы"
          rows={incomeRows}
          layers={layers}
          showMonthRemainder={data.show_month_remainder}
          showYearRemainder={data.show_year_remainder}
          categoryLookup={categoryLookup}
          rangeStartKey={rangeStartKey}
          rangeEndKey={rangeEndKey}
        />
        <CategorySection
          title="Расходы"
          rows={expenseRows}
          layers={layers}
          showMonthRemainder={data.show_month_remainder}
          showYearRemainder={data.show_year_remainder}
          categoryLookup={categoryLookup}
          rangeStartKey={rangeStartKey}
          rangeEndKey={rangeEndKey}
        />
      </div>
    );
  };

  return (
    <>
      <ReportPage
        report="plan-fact"
        title="План-факт анализ"
        description="Анализ выполнения запланированных доходов и расходов за нужный период"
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
      <WidgetFilterDialog
        open={layersFilterOpen}
        onOpenChange={setLayersFilterOpen}
        title="Срезы"
        options={PLAN_LAYER_FILTER_OPTIONS}
        selectedKeys={selectedLayerKeys}
        onToggleKey={(key) => {
          if (key !== "planned" && key !== "budget") return;
          setLayers((prev) => togglePlanLayer(prev, key));
        }}
      />
    </>
  );
}
