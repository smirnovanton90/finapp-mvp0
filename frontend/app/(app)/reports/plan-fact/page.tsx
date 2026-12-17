"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import {
  getMobileSearchFieldStyle,
  MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
} from "@/components/mobile-search-field";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { SelectField } from "@/components/ui/form-field";
import { Label } from "@/components/ui/label";
import { SegmentedSelector } from "@/components/ui/segmented-selector";
import { useSidebar } from "@/components/ui/sidebar-context";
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
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  BURGUNDY,
  GREEN_TRANSACTION,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import { formatAmount } from "@/lib/item-utils";
import {
  getPeriodKey,
  parseDateKey,
  toDateKey,
  type ReportPeriodGranularity,
} from "@/lib/report-period-utils";
import { cn } from "@/lib/utils";

const PERIOD_OPTIONS: { value: PlanSnapshotPeriodType; label: string }[] = [
  { value: "WEEKLY", label: "Неделя" },
  { value: "MONTHLY", label: "Месяц" },
  { value: "YEARLY", label: "Год" },
];

const LIVE_SNAPSHOT_VALUE = "live";
const MUTED = "rgba(255,255,255,0.55)";

/** Панель настроек отчёта: глубина + лёгкое акцентное свечение. */
const REPORT_SETTINGS_PANEL_STYLE = {
  backgroundImage: [
    "radial-gradient(120% 90% at 100% -10%, rgba(127, 92, 255, 0.34) 0%, transparent 52%)",
    "radial-gradient(90% 70% at -5% 110%, rgba(85, 68, 209, 0.28) 0%, transparent 48%)",
    "linear-gradient(165deg, #1C1A38 0%, #14152F 48%, #10122A 100%)",
  ].join(", "),
} as const;

type SnapshotOption = {
  id: number | null;
  label: string;
};

function formatSnapshotAsOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSnapshotOptionLabel(snap: PlanSnapshotListItem): string {
  const when = formatSnapshotAsOf(snap.as_of);
  if (snap.label?.trim()) return `${snap.label.trim()} · ${when}`;
  if (snap.reason === "period_start") return `Начало периода · ${when}`;
  if (snap.reason === "on_change") return `После изменения · ${when}`;
  return `Срез · ${when}`;
}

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

function toGranularity(periodType: PlanSnapshotPeriodType): ReportPeriodGranularity {
  if (periodType === "WEEKLY") return "week";
  if (periodType === "MONTHLY") return "month";
  return "year";
}

function periodKeyFromDate(day: Date, periodType: PlanSnapshotPeriodType): string {
  return getPeriodKey(toDateKey(day), toGranularity(periodType));
}

function periodBoundsFromKey(
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): { start: Date; end: Date } {
  if (periodType === "YEARLY") {
    const year = Number.parseInt(periodKey, 10);
    return { start: new Date(year, 0, 1), end: new Date(year, 11, 31) };
  }
  if (periodType === "MONTHLY") {
    const [y, m] = periodKey.split("-").map(Number);
    return {
      start: new Date(y, m - 1, 1),
      end: new Date(y, m, 0),
    };
  }
  const match = periodKey.match(/^(\d{4})-W(\d{2})$/);
  if (!match) {
    const today = new Date();
    return { start: today, end: today };
  }
  const year = Number.parseInt(match[1]!, 10);
  const week = Number.parseInt(match[2]!, 10);
  const jan4 = new Date(year, 0, 4);
  const monday = new Date(jan4);
  monday.setDate(jan4.getDate() - ((jan4.getDay() || 7) - 1) + (week - 1) * 7);
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: monday, end: sunday };
}

function shiftPeriodKey(
  periodType: PlanSnapshotPeriodType,
  periodKey: string,
  delta: number
): string {
  const { start } = periodBoundsFromKey(periodType, periodKey);
  if (periodType === "YEARLY") {
    start.setFullYear(start.getFullYear() + delta);
  } else if (periodType === "MONTHLY") {
    start.setMonth(start.getMonth() + delta);
  } else {
    start.setDate(start.getDate() + delta * 7);
  }
  return periodKeyFromDate(start, periodType);
}

function clampToHistorical(
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const { start } = periodBoundsFromKey(periodType, periodKey);
  if (start > today) {
    return periodKeyFromDate(today, periodType);
  }
  return periodKey;
}

function formatPeriodLabel(
  periodType: PlanSnapshotPeriodType,
  periodKey: string
): string {
  if (periodType === "YEARLY") return periodKey;
  if (periodType === "MONTHLY") {
    const [y, m] = periodKey.split("-");
    const date = new Date(Number(y), Number(m) - 1, 1);
    const label = date.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const { start, end } = periodBoundsFromKey(periodType, periodKey);
  const sameMonth = start.getMonth() === end.getMonth();
  const startLabel = start.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
  });
  const endLabel = end.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: sameMonth ? undefined : "short",
    year: "numeric",
  });
  return `${startLabel} — ${endLabel}`;
}

/** План (предел бара) = плановые +/или бюджет периода. */
function planLimitRub(row: PlanFactTableRow, layers: PlanLayers): number {
  let total = 0;
  if (layers.planned) total += Math.max(0, row.planned_rub);
  if (layers.budget) total += Math.max(0, row.budget_rub);
  return total;
}

function CategorySection({
  title,
  rows,
  layers,
  showMonthRemainder,
  showYearRemainder,
  categoryLookup,
  compact = false,
}: {
  title: string;
  rows: PlanFactTableRow[];
  layers: PlanLayers;
  showMonthRemainder: boolean;
  showYearRemainder: boolean;
  categoryLookup: CategoryLookup;
  compact?: boolean;
}) {
  const visible = useMemo(
    () =>
      rows.filter((row) => {
        const plan = planLimitRub(row, layers);
        if (plan > 0 || row.fact_rub > 0) return true;
        if (showMonthRemainder && row.month_budget_remaining_rub != null) return true;
        if (showYearRemainder && row.year_budget_remaining_rub != null) return true;
        return false;
      }),
    [layers, rows, showMonthRemainder, showYearRemainder]
  );

  if (visible.length === 0) return null;

  const isIncome = visible[0]?.direction === "INCOME";
  const rowMetrics = visible
    .map((row) => {
      const plan = planLimitRub(row, layers);
      const fact = Math.max(0, row.fact_rub);
      return { row, plan, fact };
    })
    .sort((a, b) => {
      if (b.plan !== a.plan) return b.plan - a.plan;
      return a.row.category_name.localeCompare(b.row.category_name, "ru", {
        sensitivity: "base",
      });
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
  const amountTone = isIncome ? "income" : "expense";
  const overageColor = isIncome ? GREEN_TRANSACTION : BURGUNDY;

  const renderBar = (plan: number, fact: number, progress: number, color: string) => (
    <div
      className="min-w-0"
      style={{
        // Общая шкала: длина бара пропорциональна абсолютной величине.
        width: `${Math.min(1, Math.max(0.04, Math.max(plan, fact) / scaleMax)) * 100}%`,
      }}
    >
      <GoalProgressBar
        progress={progress}
        color={color}
        percentPlacement="end"
        mutedColor={MUTED}
        overageColor={overageColor}
        trackClassName="h-3"
      />
    </div>
  );

  if (compact) {
    const headerBg = isIncome ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
    return (
      <section className="mb-4 overflow-hidden rounded-[10px]">
        <div className="px-4 py-3" style={{ backgroundColor: headerBg }}>
          <h3 className="text-base font-semibold text-white/95">{title}</h3>
        </div>
        <div className="flex flex-col px-4" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
          {rowMetrics.map(({ row, plan, fact }) => {
            const progress =
              plan > 0 ? fact / plan : fact > 0 ? Number.POSITIVE_INFINITY : 0;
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

            return (
              <div
                key={row.category_id}
                className="flex flex-col gap-2 py-3"
              >
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <CategoryIconImage
                      categoryId={row.category_id}
                      categoryLookup={categoryLookup}
                      apiBase={API_BASE}
                      size={20}
                      className="h-5 w-5 shrink-0 rounded-sm"
                      fallbackIconColor={ACCENT}
                    />
                    <div className="min-w-0">
                      <p
                        className="truncate text-sm font-medium leading-5"
                        style={{ color: ACTIVE_TEXT_DARK }}
                      >
                        {row.category_name}
                      </p>
                      {refs.length > 0 ? (
                        <p className="truncate text-xs leading-4" style={{ color: MUTED }}>
                          Остаток: {refs.join(" · ")}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 text-sm tabular-nums">
                    <span style={{ color: barColor }}>{formatAmount(fact)}</span>
                    <span style={{ color: MUTED }}>/</span>
                    <span style={{ color: ACTIVE_TEXT_DARK }}>{formatAmount(plan)}</span>
                    <CurrencyChip code="RUB" tone={amountTone} />
                  </div>
                </div>
                {renderBar(plan, fact, progress, barColor)}
              </div>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 px-4 py-3" style={{ backgroundColor: headerBg }}>
          <div className="flex min-w-0 items-center justify-between gap-3">
            <span className="text-sm font-semibold text-white/95">Итого</span>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 text-sm font-medium tabular-nums">
              <span style={{ color: totalColor }}>{formatAmount(totals.fact)}</span>
              <span style={{ color: MUTED }}>/</span>
              <span className="text-white/95">{formatAmount(totals.plan)}</span>
              <CurrencyChip code="RUB" tone={amountTone} />
            </div>
          </div>
          <GoalProgressBar
            progress={totalProgress}
            color={totalColor}
            percentPlacement="end"
            mutedColor={MUTED}
            overageColor={overageColor}
            trackClassName="h-3"
          />
        </div>
      </section>
    );
  }

  const catPad = "py-3 pl-8 pr-6";
  const barColClass = "w-[62%] px-4 py-3 pr-8 align-middle text-sm";

  return (
    <div className="relative mb-4 overflow-hidden rounded-lg border-0 outline-none">
      <div className="px-0 pb-2 pt-1">
        <h3 className="text-base font-semibold" style={{ color: ACTIVE_TEXT_DARK }}>
          {title}
        </h3>
      </div>
      <div className="overflow-x-auto px-0">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr style={{ color: PLACEHOLDER_COLOR_DARK, backgroundColor: BACKGROUND_DT }}>
              <th className={cn(catPad, "text-sm font-medium")}>Категория</th>
              <th className={cn(barColClass, "font-medium")}>Факт / план</th>
            </tr>
          </thead>
          <tbody>
            {rowMetrics.map(({ row, plan, fact }) => {
              const progress =
                plan > 0 ? fact / plan : fact > 0 ? Number.POSITIVE_INFINITY : 0;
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

              return (
                <tr
                  key={row.category_id}
                  className="border-t border-white/10 transition-colors hover:bg-white/[0.06]"
                >
                  <td className={cn(catPad, "align-middle text-sm")}>
                    <div className="flex min-w-0 items-center gap-2">
                      <CategoryIconImage
                        categoryId={row.category_id}
                        categoryLookup={categoryLookup}
                        apiBase={API_BASE}
                        size={20}
                        className="h-5 w-5 shrink-0 rounded-sm"
                        fallbackIconColor={ACCENT}
                      />
                      <div className="min-w-0">
                        <span style={{ color: ACTIVE_TEXT_DARK }}>
                          {row.category_name}
                        </span>
                        {refs.length > 0 ? (
                          <p
                            className="truncate text-xs leading-4"
                            style={{ color: MUTED }}
                          >
                            Остаток: {refs.join(" · ")}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className={barColClass}>
                    <div className="flex w-full min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1 tabular-nums">
                        <span style={{ color: barColor }}>{formatAmount(fact)}</span>
                        <span style={{ color: MUTED }}>/</span>
                        <span style={{ color: ACTIVE_TEXT_DARK }}>
                          {formatAmount(plan)}
                        </span>
                        <CurrencyChip code="RUB" tone={amountTone} />
                      </div>
                      {renderBar(plan, fact, progress, barColor)}
                    </div>
                  </td>
                </tr>
              );
            })}
            <tr
              className="border-t border-white/10 font-medium"
              style={{ backgroundColor: BACKGROUND_DT }}
            >
              <td className={cn(catPad, "text-sm")} style={{ color: ACTIVE_TEXT_DARK }}>
                Итого
              </td>
              <td className={barColClass}>
                <div className="flex w-full min-w-0 flex-col gap-1.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-1 tabular-nums">
                    <span style={{ color: totalColor }}>
                      {formatAmount(totals.fact)}
                    </span>
                    <span style={{ color: MUTED }}>/</span>
                    <span style={{ color: ACTIVE_TEXT_DARK }}>
                      {formatAmount(totals.plan)}
                    </span>
                    <CurrencyChip code="RUB" tone={amountTone} />
                  </div>
                  <GoalProgressBar
                    progress={totalProgress}
                    color={totalColor}
                    percentPlacement="end"
                    mutedColor={MUTED}
                    overageColor={overageColor}
                    trackClassName="h-3"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function PlanFactReportPage() {
  const { data: session, status } = useSession();
  const { isDesktop } = useSidebar();
  const [periodType, setPeriodType] = useState<PlanSnapshotPeriodType>("MONTHLY");
  const [periodKey, setPeriodKey] = useState(() =>
    periodKeyFromDate(new Date(), "MONTHLY")
  );
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [layers, setLayers] = useState<PlanLayers>(DEFAULT_PLAN_LAYERS);
  const [snapshotId, setSnapshotId] = useState<number | null>(null);
  const [snapshots, setSnapshots] = useState<PlanSnapshotListItem[]>([]);
  const [data, setData] = useState<PlanFactTableOut | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const { start: rangeStart, end: rangeEnd } = useMemo(
    () => periodBoundsFromKey(periodType, periodKey),
    [periodType, periodKey]
  );
  const rangeStartKey = toDateKey(rangeStart);
  const rangeEndKey = toDateKey(rangeEnd);

  const loadSnapshots = useCallback(async () => {
    if (status !== "authenticated" || !session) return;
    try {
      // Базовый срез периода + недавние on_change/manual.
      const [periodSnaps, recentSnaps] = await Promise.all([
        fetchPlanSnapshots({
          period_type: periodType,
          period_key: periodKey,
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
  }, [periodKey, periodType, session, status]);

  const load = useCallback(async () => {
    if (status !== "authenticated" || !session) return;
    setLoading(true);
    setError(null);
    try {
      const [result, cats] = await Promise.all([
        fetchPlanFactTable({
          periodType,
          periodKey,
          snapshotId,
        }),
        fetchCategories().catch(() => [] as CategoryNode[]),
      ]);
      setData(result);
      setCategoryNodes(cats);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : "Не удалось загрузить отчёт");
    } finally {
      setLoading(false);
    }
  }, [periodKey, periodType, session, snapshotId, status]);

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

  const desktopSnapshotSelector = (
    <SelectField
      label="Срез плана"
      value={
        selectedSnapshotOption.id == null
          ? LIVE_SNAPSHOT_VALUE
          : String(selectedSnapshotOption.id)
      }
      onValueChange={(value) => {
        if (value === LIVE_SNAPSHOT_VALUE) {
          setSnapshotId(null);
          return;
        }
        const id = Number(value);
        setSnapshotId(Number.isFinite(id) ? id : null);
      }}
      options={snapshotOptions.map((opt) => ({
        value: opt.id == null ? LIVE_SNAPSHOT_VALUE : String(opt.id),
        label: opt.label,
      }))}
      placeholder="Выберите срез"
    />
  );

  const mobileSnapshotSelector = (
    <MobileSearchSelectOverlay
      value={selectedSnapshotOption}
      options={snapshotOptions}
      getOptionLabel={(opt) => opt.label}
      getOptionKey={(opt) =>
        opt.id == null ? LIVE_SNAPSHOT_VALUE : opt.id
      }
      onSelect={(opt) => setSnapshotId(opt.id)}
      placeholder="Срез плана"
      searchPlaceholder="Поиск среза"
      ariaLabel="Срез плана"
      emptyMessage="Нет срезов"
      noResultsMessage="Ничего не найдено"
    />
  );

  const handlePeriodTypeChange = useCallback(
    (next: PlanSnapshotPeriodType) => {
      setPeriodType(next);
      setPeriodKey((prev) => {
        const { start } = periodBoundsFromKey(periodType, prev);
        return clampToHistorical(next, periodKeyFromDate(start, next));
      });
    },
    [periodType]
  );

  const shiftPeriod = useCallback(
    (delta: number) => {
      setPeriodKey((prev) =>
        clampToHistorical(periodType, shiftPeriodKey(periodType, prev, delta))
      );
    },
    [periodType]
  );

  const applyPeriodRange = useCallback(
    (range: { startKey: string; endKey: string }) => {
      if (!range.startKey) return;
      const day = parseDateKey(range.startKey);
      const nextKey = clampToHistorical(periodType, periodKeyFromDate(day, periodType));
      setPeriodKey(nextKey);
    },
    [periodType]
  );

  const canGoNext = useMemo(() => {
    const nextKey = shiftPeriodKey(periodType, periodKey, 1);
    const { start } = periodBoundsFromKey(periodType, nextKey);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return start <= today;
  }, [periodKey, periodType]);

  const incomeRows = useMemo(
    () => (data?.rows ?? []).filter((r) => r.direction === "INCOME"),
    [data]
  );
  const expenseRows = useMemo(
    () => (data?.rows ?? []).filter((r) => r.direction === "EXPENSE"),
    [data]
  );

  const periodLabelText = formatPeriodLabel(periodType, periodKey);

  /** Выбор периода: ← название → в стиле мобильного поля ввода. */
  const periodSwitcher = (
    <div
      className={cn(
        "flex w-full items-center gap-1 rounded-[9px] px-1",
        MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS
      )}
      style={getMobileSearchFieldStyle(false, true)}
    >
      <button
        type="button"
        onClick={() => shiftPeriod(-1)}
        className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10"
        aria-label="Предыдущий период"
      >
        <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
      </button>
      <button
        type="button"
        onClick={() => setPeriodSheetOpen(true)}
        className="min-w-0 flex-1 truncate px-1 text-center text-base font-normal"
        style={{ color: ACTIVE_TEXT_DARK }}
        aria-label="Выбрать отчётный период"
      >
        {periodLabelText}
      </button>
      <button
        type="button"
        onClick={() => shiftPeriod(1)}
        disabled={!canGoNext}
        className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10 disabled:opacity-40"
        aria-label="Следующий период"
      >
        <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
      </button>
    </div>
  );

  const layerChips = (
    <div
      className="flex shrink-0 gap-1"
      role="group"
      aria-label="Состав плана: плановые платежи и бюджет"
    >
      <QuickFilterChip
        label="Плановые"
        ariaLabel="Плановые транзакции в плане"
        active={layers.planned}
        onClick={() => setLayers((prev) => togglePlanLayer(prev, "planned"))}
        className="h-9 justify-center px-2"
      />
      <QuickFilterChip
        label="Бюджет"
        ariaLabel="Невыполненный бюджет периода в плане"
        active={layers.budget}
        onClick={() => setLayers((prev) => togglePlanLayer(prev, "budget"))}
        className="h-9 justify-center px-2"
      />
    </div>
  );

  const reportBody = (compact: boolean) =>
    loading ? (
      <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        Загрузка…
      </p>
    ) : error ? (
      <p className="text-sm" style={{ color: RED }}>
        {error}
      </p>
    ) : !data ? (
      <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        Нет данных
      </p>
    ) : (
      <>
        <CategorySection
          title="Доходы"
          rows={incomeRows}
          layers={layers}
          showMonthRemainder={data.show_month_remainder}
          showYearRemainder={data.show_year_remainder}
          categoryLookup={categoryLookup}
          compact={compact}
        />
        <CategorySection
          title="Расходы"
          rows={expenseRows}
          layers={layers}
          showMonthRemainder={data.show_month_remainder}
          showYearRemainder={data.show_year_remainder}
          categoryLookup={categoryLookup}
          compact={compact}
        />
      </>
    );

  if (!isDesktop) {
    return (
      <main className="flex min-h-screen flex-col">
        <MobileProfileHeader showSearch={false} />
        <div
          className="-mx-4 flex flex-col gap-3 rounded-b-[10px] px-4 pb-4 pt-2"
          style={REPORT_SETTINGS_PANEL_STYLE}
        >
          <div className="overflow-x-auto scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex w-max min-w-full items-center gap-2">
              {PERIOD_OPTIONS.map((option) => (
                <QuickFilterChip
                  key={option.value}
                  label={option.label}
                  active={periodType === option.value}
                  onClick={() => handlePeriodTypeChange(option.value)}
                />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <QuickFilterChip
              label="Плановые"
              active={layers.planned}
              onClick={() => setLayers((prev) => togglePlanLayer(prev, "planned"))}
            />
            <QuickFilterChip
              label="Бюджет"
              active={layers.budget}
              onClick={() => setLayers((prev) => togglePlanLayer(prev, "budget"))}
            />
          </div>
          {periodSwitcher}
          {mobileSnapshotSelector}
        </div>
        <div className="mt-6 flex flex-col gap-3">{reportBody(true)}</div>
        <PeriodRangeSheet
          open={periodSheetOpen}
          onOpenChange={setPeriodSheetOpen}
          startKey={rangeStartKey}
          endKey={rangeEndKey}
          onApply={applyPeriodRange}
          title="Период"
        />
      </main>
    );
  }

  return (
    <main className="min-h-screen px-8 py-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <div
          className="flex flex-wrap items-end justify-between gap-4 rounded-[10px] px-5 py-4"
          style={REPORT_SETTINGS_PANEL_STYLE}
        >
          <div className="grid w-fit gap-2">
            <Label style={{ color: ACTIVE_TEXT_DARK }}>Период</Label>
            <SegmentedSelector
              className="w-fit"
              segmentWidth="auto"
              options={PERIOD_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              }))}
              value={periodType}
              onChange={(v) =>
                handlePeriodTypeChange(v as PlanSnapshotPeriodType)
              }
              multiple={false}
            />
          </div>
          <div className="grid min-w-[240px] max-w-sm flex-1 gap-2">
            <Label style={{ color: ACTIVE_TEXT_DARK }}>Дата</Label>
            {periodSwitcher}
          </div>
          <div className="grid w-fit gap-2">
            <Label style={{ color: ACTIVE_TEXT_DARK }}>План</Label>
            {layerChips}
          </div>
          <div className="grid min-w-[240px] max-w-sm flex-1 gap-2">
            {desktopSnapshotSelector}
          </div>
        </div>

        <div
          className="relative overflow-hidden rounded-lg border-0 outline-none px-6 pb-6 pt-6"
          style={{ backgroundColor: MODAL_BG }}
        >
          {reportBody(false)}
        </div>
      </div>

      <PeriodRangeSheet
        open={periodSheetOpen}
        onOpenChange={setPeriodSheetOpen}
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        onApply={applyPeriodRange}
        title="Период"
      />
    </main>
  );
}
