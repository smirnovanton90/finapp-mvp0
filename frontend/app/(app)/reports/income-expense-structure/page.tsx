"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ChevronDown, ChevronUp, CircleHelp } from "lucide-react";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { useSortedItemsByTransactionCount } from "@/hooks/use-item-transaction-counts";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { MobileAssetSearchOption } from "@/components/mobile-search-option-card";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { PopularFilterChips } from "@/components/popular-filter-chips";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import {
  ReportEmptyState,
  ReportFilterChipIcon,
  ReportFilterPortal,
  ReportGhostButton,
  ReportPage,
  ReportPanel,
  ReportPeriodChip,
} from "@/components/reports/report-ui";
import {
  WidgetFilterDialog,
  type WidgetFilterOption,
} from "@/components/widget-filter-dialog";
import {
  API_BASE,
  fetchBudgets,
  fetchCategories,
  fetchCounterparties,
  fetchFxRatesBatch,
  fetchItems,
  fetchTransactionsPage,
  type BudgetOut,
  type CategoryNode,
  type CounterpartyOut,
  type FxRateOut,
  type ItemOut,
  type TransactionOut,
} from "@/lib/api";
import {
  buildCategoryDescendants,
  buildCategoryLookup,
  type CategoryLookup,
} from "@/lib/categories";
import { CASHFLOW_LAYER_FILTER_OPTIONS } from "@/lib/dashboard-layers";
import { isOpenPlannedTransaction } from "@/lib/forecast-plan";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  ACCENT_FILL_LIGHT_SOLID,
  GREEN,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { buildCashflowTransactionsHref } from "@/lib/cashflow-buckets";
import { formatFilterDateChipLabel } from "@/lib/date-chip-label";
import {
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import {
  buildCategoryNodeIndex,
  buildIncomeExpenseStructure,
  getCurrentCalendarMonthRange,
  getLastFullCalendarMonthRange,
  getOperationRubCents,
  type IncomeExpenseDirection,
  type StructureBudgetEntry,
  type StructureSector,
  type StructureSubcategory,
} from "@/lib/income-expense-structure";
import { parseDateKey, toDateKey } from "@/lib/report-period-utils";
import { buildBudgetGapEntriesForRange } from "@/lib/report-budget-layers";
import { formatAmount, getItemPrimaryValueCents, isItemActive } from "@/lib/item-utils";
import { transactionDateKey, todayDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";

type ReportLayerKey = "fact" | "planned" | "overdue" | "budgets";
type ReportLayers = Record<ReportLayerKey, boolean>;

const DEFAULT_REPORT_LAYERS: ReportLayers = {
  fact: true,
  planned: true,
  overdue: true,
  budgets: true,
};

const REPORT_LAYER_FILTER_OPTIONS: WidgetFilterOption[] =
  CASHFLOW_LAYER_FILTER_OPTIONS;

function shiftDateKey(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  if (Number.isNaN(date.getTime())) return "";
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

const INCOME_PALETTE = [
  "#34D399",
  "#2FC7A3",
  "#4FA8DC",
  "#55C2A3",
  "#5B8DEF",
  "#67B7DC",
  "#8BC34A",
  "#45B8B0",
  "#7F5CFF",
  "#A3C76D",
  "#3BAF8F",
  "#6C8FD9",
];

const EXPENSE_PALETTE = [
  "#FB4C4F",
  "#F08A5D",
  "#C95B7E",
  "#E25D5D",
  "#D9A441",
  "#B06AB3",
  "#E77A6A",
  "#D9798C",
  "#8B6FD8",
  "#C9A227",
  "#B85C9E",
  "#9B7EDE",
];

const UNCATEGORIZED_COLOR = "#94A3B8";

const DONUT_CENTER = 120;
const DONUT_OUTER_RADIUS = 104;
const DONUT_INNER_RADIUS = 72;

type SectorWithColor = StructureSector & { color: string };

function resolveCounterpartyForItem(
  item: ItemOut,
  counterpartiesById: Map<number, CounterpartyOut>
) {
  if (item.counterparty_id == null) return null;
  return counterpartiesById.get(item.counterparty_id) ?? null;
}

function pluralOperations(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "операция";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "операции";
  }
  return "операций";
}

function formatSharePercent(value: number, total: number) {
  if (total <= 0 || value <= 0) return "0%";
  const percent = (value / total) * 100;
  if (percent > 0 && percent < 0.1) return "<0,1%";
  const formatted = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(percent);
  return `${formatted}%`;
}

function hashString(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function assignSectorColors(
  sectors: StructureSector[],
  direction: IncomeExpenseDirection
): SectorWithColor[] {
  const palette =
    direction === "INCOME" ? INCOME_PALETTE : EXPENSE_PALETTE;
  const used = new Set<number>();
  return sectors.map((sector, index) => {
    if (sector.categoryId == null) {
      return { ...sector, color: UNCATEGORIZED_COLOR };
    }
    let slot = hashString(sector.key) % palette.length;
    let tries = 0;
    while (used.has(slot) && tries < palette.length) {
      slot = (slot + 1) % palette.length;
      tries += 1;
    }
    let color: string;
    if (tries >= palette.length) {
      const hue = (index * 137.508 + (direction === "INCOME" ? 140 : 350)) % 360;
      color = `hsl(${hue} 62% 62%)`;
    } else {
      used.add(slot);
      color = palette[slot]!;
    }
    return { ...sector, color };
  });
}

function polarPoint(radius: number, angle: number) {
  return [
    DONUT_CENTER + radius * Math.cos(angle),
    DONUT_CENTER + radius * Math.sin(angle),
  ] as const;
}

function donutSlicePath(startAngle: number, endAngle: number) {
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  const [outerStartX, outerStartY] = polarPoint(DONUT_OUTER_RADIUS, startAngle);
  const [outerEndX, outerEndY] = polarPoint(DONUT_OUTER_RADIUS, endAngle);
  const [innerEndX, innerEndY] = polarPoint(DONUT_INNER_RADIUS, endAngle);
  const [innerStartX, innerStartY] = polarPoint(DONUT_INNER_RADIUS, startAngle);
  return [
    `M ${outerStartX} ${outerStartY}`,
    `A ${DONUT_OUTER_RADIUS} ${DONUT_OUTER_RADIUS} 0 ${largeArc} 1 ${outerEndX} ${outerEndY}`,
    `L ${innerEndX} ${innerEndY}`,
    `A ${DONUT_INNER_RADIUS} ${DONUT_INNER_RADIUS} 0 ${largeArc} 0 ${innerStartX} ${innerStartY}`,
    "Z",
  ].join(" ");
}

function fullDonutPath() {
  return [
    `M ${DONUT_CENTER} ${DONUT_CENTER - DONUT_OUTER_RADIUS}`,
    `A ${DONUT_OUTER_RADIUS} ${DONUT_OUTER_RADIUS} 0 1 1 ${DONUT_CENTER} ${DONUT_CENTER + DONUT_OUTER_RADIUS}`,
    `A ${DONUT_OUTER_RADIUS} ${DONUT_OUTER_RADIUS} 0 1 1 ${DONUT_CENTER} ${DONUT_CENTER - DONUT_OUTER_RADIUS}`,
    "Z",
    `M ${DONUT_CENTER} ${DONUT_CENTER - DONUT_INNER_RADIUS}`,
    `A ${DONUT_INNER_RADIUS} ${DONUT_INNER_RADIUS} 0 1 0 ${DONUT_CENTER} ${DONUT_CENTER + DONUT_INNER_RADIUS}`,
    `A ${DONUT_INNER_RADIUS} ${DONUT_INNER_RADIUS} 0 1 0 ${DONUT_CENTER} ${DONUT_CENTER - DONUT_INNER_RADIUS}`,
    "Z",
  ].join(" ");
}

type DonutSlice = {
  sector: SectorWithColor;
  path: string;
};

function buildDonutSlices(
  sectors: SectorWithColor[],
  totalRubCents: number
): DonutSlice[] {
  if (totalRubCents <= 0 || sectors.length === 0) return [];
  if (sectors.length === 1) {
    return [{ sector: sectors[0]!, path: fullDonutPath() }];
  }
  let cursor = -Math.PI / 2;
  return sectors.map((sector) => {
    const share = sector.totalRubCents / totalRubCents;
    const start = cursor;
    const end = cursor + share * Math.PI * 2;
    cursor = end;
    return { sector, path: donutSlicePath(start, end) };
  });
}

function StructureDonut({
  title,
  genitiveLabel,
  totalRubCents,
  sectors,
  selectedKey,
  hoveredKey,
  onSelectSector,
  onHoverSector,
}: {
  title: string;
  genitiveLabel: string;
  totalRubCents: number;
  sectors: SectorWithColor[];
  selectedKey: string | null;
  hoveredKey: string | null;
  onSelectSector: (key: string) => void;
  onHoverSector: (key: string | null) => void;
}) {
  const { baseCurrency } = useBaseCurrency();
  const slices = useMemo(
    () => buildDonutSlices(sectors, totalRubCents),
    [sectors, totalRubCents]
  );
  const formattedTotal = formatAmount(totalRubCents);
  const centerTextClass =
    formattedTotal.length >= 13
      ? "text-lg"
      : formattedTotal.length >= 10
        ? "text-xl"
        : "text-2xl";

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[280px] shrink-0 sm:max-w-[300px]">
      <svg
        viewBox="0 0 240 240"
        className="h-full w-full"
        role="group"
        aria-label={`Круговая диаграмма: ${title}`}
      >
        {slices.length > 0 ? (
          slices.map(({ sector, path }) => {
            const selected = selectedKey === sector.key;
            const hovered = hoveredKey === sector.key;
            const shareLabel = formatSharePercent(
              sector.totalRubCents,
              totalRubCents
            );
            return (
              <path
                key={sector.key}
                d={path}
                fill={sector.color}
                fillRule="evenodd"
                fillOpacity={selected ? 1 : hovered ? 0.94 : 0.78}
                stroke={
                  selected
                    ? "rgba(255,255,255,0.9)"
                    : hovered
                      ? "rgba(255,255,255,0.45)"
                      : sector.color
                }
                strokeWidth={selected ? 1.75 : hovered ? 1 : 0.75}
                strokeLinejoin="round"
                className="cursor-pointer outline-none transition-[fill-opacity] duration-150 focus-visible:stroke-white"
                tabIndex={0}
                role="button"
                aria-pressed={selected}
                aria-label={`${sector.name}: ${formatAmount(sector.totalRubCents)} ${baseCurrency}, ${shareLabel} от ${genitiveLabel}`}
                onClick={() => onSelectSector(sector.key)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectSector(sector.key);
                  }
                }}
                onMouseEnter={() => onHoverSector(sector.key)}
                onMouseLeave={() => onHoverSector(null)}
                onFocus={() => onHoverSector(sector.key)}
                onBlur={() => onHoverSector(null)}
              >
                <title>{`${sector.name}: ${formatAmount(sector.totalRubCents)} ${baseCurrency} (${shareLabel})`}</title>
              </path>
            );
          })
        ) : (
          <circle
            cx={DONUT_CENTER}
            cy={DONUT_CENTER}
            r={(DONUT_OUTER_RADIUS + DONUT_INNER_RADIUS) / 2}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth={DONUT_OUTER_RADIUS - DONUT_INNER_RADIUS}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-5 text-center">
        <span
          className={cn(
            "max-w-full break-words font-semibold leading-tight tabular-nums",
            centerTextClass
          )}
          style={{ color: "rgba(255,255,255,0.95)" }}
        >
          {formattedTotal}
        </span>
        <CurrencyChip code={baseCurrency} className="shrink-0" />
      </div>
    </div>
  );
}

function SubcategoryTree({
  nodes,
  totalRubCents,
  direction,
  categoryLookup,
  expandedIds,
  onToggle,
  rangeStartKey,
  rangeEndKey,
}: {
  nodes: StructureSubcategory[];
  totalRubCents: number;
  direction: IncomeExpenseDirection;
  categoryLookup: CategoryLookup;
  expandedIds: Set<number>;
  onToggle: (id: number) => void;
  rangeStartKey: string;
  rangeEndKey: string;
}) {
  const { baseCurrency } = useBaseCurrency();
  if (nodes.length === 0) return null;
  const headerBg =
    direction === "INCOME" ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const formatCategoryValue = (value: number) =>
    direction === "EXPENSE"
      ? `−${formatAmount(value)}`
      : formatAmount(value);

  return (
    <div className="flex flex-col gap-3">
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const isExpanded = expandedIds.has(node.id);
        const href = buildCashflowTransactionsHref({
          direction,
          bucket: "actual",
          periodStartKey: rangeStartKey,
          periodEndKey: rangeEndKey,
          categoryId: node.id,
        });
        const share = formatSharePercent(node.totalRubCents, totalRubCents);
        return (
          <article
            key={node.id}
            className="flex w-full flex-col overflow-hidden rounded-[10px] text-left"
          >
            <div
              className="flex min-w-0 items-center gap-2 px-4 py-3 sm:gap-3"
              style={{ backgroundColor: headerBg }}
            >
              <Link
                href={href}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] text-left transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF] sm:gap-3"
              >
                <CategoryIconImage
                  categoryId={node.id}
                  categoryLookup={categoryLookup}
                  apiBase={API_BASE}
                  size={36}
                  className="size-9 shrink-0 rounded-[8px] object-contain"
                  fallbackIconColor={ACCENT}
                />
                <span
                  className="min-w-0 flex-1 overflow-hidden"
                  style={{
                    WebkitMaskImage:
                      "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
                    maskImage:
                      "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
                  }}
                >
                  <span
                    className="block overflow-hidden whitespace-nowrap text-base font-semibold leading-5 sm:text-lg"
                    style={{ color: ACTIVE_TEXT_DARK }}
                    title={node.name}
                  >
                    {node.name}
                  </span>
                </span>
                <span className="flex shrink-0 flex-nowrap items-center justify-end gap-x-1 sm:gap-x-1.5">
                  <span
                    className="whitespace-nowrap text-base font-semibold leading-tight tabular-nums"
                    style={{ color: "rgba(255,255,255,0.95)" }}
                  >
                    {formatCategoryValue(node.totalRubCents)}
                  </span>
                  <CurrencyChip code={baseCurrency} className="shrink-0" />
                  <span
                    className={cn(CHIP_SHELL_CLASS, "tabular-nums")}
                    style={{
                      backgroundColor: "rgba(148, 163, 184, 0.22)",
                      color: "rgba(255, 255, 255, 0.75)",
                    }}
                  >
                    <span
                      className="font-semibold"
                      style={{ color: "rgba(255, 255, 255, 0.75)" }}
                    >
                      {share}
                    </span>
                  </span>
                </span>
              </Link>
              {hasChildren ? (
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded
                      ? "Свернуть подкатегории"
                      : "Развернуть подкатегории"
                  }
                  className="grid size-9 shrink-0 place-items-center rounded-[9px] active:opacity-80"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggle(node.id);
                  }}
                >
                  {isExpanded ? (
                    <ChevronUp
                      className="size-5"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    />
                  ) : (
                    <ChevronDown
                      className="size-5"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    />
                  )}
                </button>
              ) : null}
            </div>
            {hasChildren && isExpanded ? (
              <div
                className="flex flex-col gap-3 px-4 py-3"
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <SubcategoryTree
                  nodes={node.children}
                  totalRubCents={totalRubCents}
                  direction={direction}
                  categoryLookup={categoryLookup}
                  expandedIds={expandedIds}
                  onToggle={onToggle}
                  rangeStartKey={rangeStartKey}
                  rangeEndKey={rangeEndKey}
                />
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

function buildSectorTransactionsHref(
  direction: IncomeExpenseDirection,
  sector: Pick<StructureSector, "categoryId">,
  rangeStartKey: string,
  rangeEndKey: string
) {
  return buildCashflowTransactionsHref({
    direction,
    bucket: "actual",
    periodStartKey: rangeStartKey,
    periodEndKey: rangeEndKey,
    ...(sector.categoryId == null
      ? { uncategorized: true }
      : { categoryId: sector.categoryId }),
  });
}

function SectorPlate({
  direction,
  sector,
  totalRubCents,
  selected,
  onToggle,
  onHover,
  categoryLookup,
  rangeStartKey,
  rangeEndKey,
}: {
  direction: IncomeExpenseDirection;
  sector: SectorWithColor;
  totalRubCents: number;
  selected: boolean;
  onToggle: () => void;
  onHover: (key: string | null) => void;
  categoryLookup: CategoryLookup;
  rangeStartKey: string;
  rangeEndKey: string;
}) {
  const { baseCurrency } = useBaseCurrency();
  const [expandedSubcategoryIds, setExpandedSubcategoryIds] = useState<
    Set<number>
  >(() => new Set());
  const share = formatSharePercent(sector.totalRubCents, totalRubCents);
  const gradient =
    direction === "INCOME"
      ? INCOME_SECTION_GRADIENT
      : LIABILITY_SECTION_GRADIENT;
  const hasSubcategories = sector.subcategories.length > 0;
  const href = buildSectorTransactionsHref(
    direction,
    sector,
    rangeStartKey,
    rangeEndKey
  );
  const toggleSubcategory = (id: number) => {
    setExpandedSubcategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-[10px]">
      <div
        className="flex min-w-0 items-center gap-1 px-4 py-3 sm:gap-2"
        style={{ background: gradient }}
        onMouseEnter={() => onHover(sector.key)}
        onMouseLeave={() => onHover(null)}
      >
        <Link
          href={href}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] text-left transition-transform active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:gap-3"
          onFocus={() => onHover(sector.key)}
          onBlur={() => onHover(null)}
        >
          <span
            className="h-6 w-1 shrink-0 rounded-full"
            style={{ backgroundColor: sector.color }}
            aria-hidden
          />
          {sector.categoryId != null ? (
            <CategoryIconImage
              categoryId={sector.categoryId}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              size={28}
              className="size-6 shrink-0 rounded-[6px] object-contain sm:size-7 sm:rounded-[8px]"
              fallbackIconColor={ACCENT}
            />
          ) : (
            <CircleHelp
              className="size-5 shrink-0"
              style={{ color: "rgba(255,255,255,0.6)" }}
              strokeWidth={1.5}
              aria-hidden
            />
          )}
          <span
            className="min-w-0 flex-1 overflow-hidden"
            style={{
              WebkitMaskImage:
                "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
              maskImage:
                "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
            }}
          >
            <span
              className="block overflow-hidden whitespace-nowrap text-lg font-medium leading-tight sm:text-xl"
              style={{ color: "rgba(255,255,255,0.95)" }}
              title={sector.name}
            >
              {sector.name}
            </span>
          </span>
          <span className="flex shrink-0 flex-nowrap items-center justify-end gap-x-1 sm:gap-x-1.5">
            <span
              className="whitespace-nowrap text-base font-semibold leading-tight tabular-nums sm:text-xl md:text-2xl"
              style={{ color: "rgba(255,255,255,0.95)" }}
            >
              {formatAmount(sector.totalRubCents)}
            </span>
            <CurrencyChip code={baseCurrency} className="shrink-0" />
            <span
              className={cn(CHIP_SHELL_CLASS, "tabular-nums")}
              style={{
                backgroundColor: "rgba(148, 163, 184, 0.22)",
                color: "rgba(255, 255, 255, 0.75)",
              }}
            >
              <span
                className="font-semibold"
                style={{ color: "rgba(255, 255, 255, 0.75)" }}
              >
                {share}
              </span>
            </span>
          </span>
        </Link>
        {hasSubcategories ? (
          <IconButton
            type="button"
            aria-label={
              selected ? "Свернуть подкатегории" : "Развернуть подкатегории"
            }
            aria-expanded={selected}
            onClick={onToggle}
          >
            <Image
              src="/images/navigation/expand.png"
              width={20}
              height={20}
              alt=""
              unoptimized
              draggable={false}
              className={`size-5 shrink-0 object-contain transition-transform ${
                selected ? "rotate-180" : ""
              }`}
              aria-hidden
            />
          </IconButton>
        ) : null}
      </div>
      {selected && hasSubcategories ? (
        <div
          className="flex flex-col gap-3 px-4 py-3"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <SubcategoryTree
            nodes={sector.subcategories}
            totalRubCents={totalRubCents}
            direction={direction}
            categoryLookup={categoryLookup}
            expandedIds={expandedSubcategoryIds}
            onToggle={toggleSubcategory}
            rangeStartKey={rangeStartKey}
            rangeEndKey={rangeEndKey}
          />
        </div>
      ) : null}
    </div>
  );
}

function StructureSide({
  direction,
  side,
  selectedKey,
  onSelectKey,
  categoryLookup,
  rangeStartKey,
  rangeEndKey,
  hideHeading = false,
}: {
  direction: IncomeExpenseDirection;
  side: { totalRubCents: number; sectors: StructureSector[] };
  selectedKey: string | null;
  onSelectKey: (key: string | null) => void;
  categoryLookup: CategoryLookup;
  rangeStartKey: string;
  rangeEndKey: string;
  hideHeading?: boolean;
}) {
  const router = useRouter();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const sectors = useMemo(
    () => assignSectorColors(side.sectors, direction),
    [side.sectors, direction]
  );
  const total = side.totalRubCents;
  const label = direction === "INCOME" ? "Доходы" : "Расходы";
  const genitiveLabel = direction === "INCOME" ? "доходов" : "расходов";
  const sideAccent = direction === "INCOME" ? GREEN : RED;

  const toggleSector = useCallback(
    (key: string) => {
      onSelectKey(selectedKey === key ? null : key);
    },
    [onSelectKey, selectedKey]
  );

  const openSector = useCallback(
    (key: string) => {
      const sector = sectors.find((item) => item.key === key);
      if (!sector) return;
      router.push(
        buildSectorTransactionsHref(direction, sector, rangeStartKey, rangeEndKey)
      );
    },
    [sectors, direction, rangeStartKey, rangeEndKey, router]
  );

  return (
    <section className="@container flex min-w-0 flex-col gap-3">
      {!hideHeading ? (
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-5 w-1 shrink-0 rounded-full"
            style={{ backgroundColor: sideAccent }}
            aria-hidden
          />
          <h2
            className="min-w-0 text-lg font-semibold leading-tight sm:text-xl"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {label}
          </h2>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col gap-4 @[680px]:flex-row @[680px]:items-start @[680px]:gap-6">
        <div className="flex min-w-0 justify-center @[680px]:w-[260px] @[680px]:shrink-0 @[860px]:w-[300px]">
          <StructureDonut
            title={label}
            genitiveLabel={genitiveLabel}
            totalRubCents={total}
            sectors={sectors}
            selectedKey={selectedKey}
            hoveredKey={hoveredKey}
            onSelectSector={openSector}
            onHoverSector={setHoveredKey}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {sectors.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-3">
              {sectors.map((sector) => (
                <SectorPlate
                  key={sector.key}
                  direction={direction}
                  sector={sector}
                  totalRubCents={total}
                  selected={selectedKey === sector.key}
                  onToggle={() => toggleSector(sector.key)}
                  onHover={setHoveredKey}
                  categoryLookup={categoryLookup}
                  rangeStartKey={rangeStartKey}
                  rangeEndKey={rangeEndKey}
                />
              ))}
            </div>
          ) : (
            <div className="max-w-sm text-center @[680px]:text-left">
              <p
                className="text-base font-medium leading-5"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {direction === "INCOME"
                  ? "Доходов за период нет"
                  : "Расходов за период нет"}
              </p>
              <p
                className="mt-1.5 text-sm leading-5"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {direction === "INCOME"
                  ? "Выберите другой период или счета, чтобы увидеть структуру доходов."
                  : "Выберите другой период или счета, чтобы увидеть структуру расходов."}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function StructureSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-4 md:gap-5" aria-hidden>
      <Skeleton className="h-11 w-full rounded-lg md:hidden" />
      <div className="flex flex-col gap-6">
        {[0, 1].map((sideIndex) => (
          <div
            key={sideIndex}
            className="@container flex min-w-0 flex-col gap-3"
          >
            <Skeleton className="hidden h-5 w-28 rounded-md md:block" />
            <div className="flex min-w-0 flex-col gap-4 @[680px]:flex-row @[680px]:items-start @[680px]:gap-6">
              <div className="flex justify-center @[680px]:w-[260px] @[680px]:shrink-0 @[860px]:w-[300px]">
                <Skeleton className="aspect-square w-[280px] max-w-full rounded-full" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {[0, 1, 2].map((row) => (
                  <Skeleton key={row} className="h-[64px] w-full rounded-lg" />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function IncomeExpenseStructurePage() {
  const toast = useToast();
  const { data: session } = useSession();
  const { openFilters, isDesktop } = useSidebar();
  const { baseCurrency } = useBaseCurrency();
  const todayKey = todayDateKey();
  const lastMonthRange = useMemo(
    () => getLastFullCalendarMonthRange(todayKey),
    [todayKey]
  );
  const currentMonthRange = useMemo(
    () => getCurrentCalendarMonthRange(todayKey),
    [todayKey]
  );

  const [meta, setMeta] = useState<{
    items: ItemOut[];
    categories: CategoryNode[];
    counterparties: CounterpartyOut[];
    budgets: BudgetOut[];
  } | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [txResult, setTxResult] = useState<{
    key: string;
    transactions: TransactionOut[];
    ratesByDate: Record<string, FxRateOut[]>;
    error: string | null;
  } | null>(null);

  const [periodMode, setPeriodMode] = useState<
    "last_month" | "current_month" | "custom"
  >("last_month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(
    () => new Set()
  );
  const [mobileSide, setMobileSide] = useState<IncomeExpenseDirection>("INCOME");
  const [selectedIncomeKey, setSelectedIncomeKey] = useState<string | null>(
    null
  );
  const [selectedExpenseKey, setSelectedExpenseKey] = useState<string | null>(
    null
  );
  const [reportLayers, setReportLayers] =
    useState<ReportLayers>(DEFAULT_REPORT_LAYERS);
  const [layersFilterOpen, setLayersFilterOpen] = useState(false);
  const reportLayersSelectedKeys = useMemo(
    () =>
      new Set<string>(
        (Object.keys(DEFAULT_REPORT_LAYERS) as ReportLayerKey[]).filter(
          (key) => reportLayers[key]
        )
      ),
    [reportLayers]
  );
  const reportLayersFilterActive = useMemo(
    () =>
      (Object.keys(DEFAULT_REPORT_LAYERS) as ReportLayerKey[]).some(
        (key) => DEFAULT_REPORT_LAYERS[key] !== reportLayers[key]
      ),
    [reportLayers]
  );
  const toggleReportLayerKey = useCallback((key: string) => {
    if (
      key !== "fact" &&
      key !== "planned" &&
      key !== "overdue" &&
      key !== "budgets"
    ) {
      return;
    }
    setReportLayers((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.fact && !next.planned && !next.overdue && !next.budgets) {
        return prev;
      }
      return next;
    });
  }, []);

  const rangeStartKey =
    periodMode === "last_month"
      ? lastMonthRange.startKey
      : periodMode === "current_month"
        ? currentMonthRange.startKey
        : customStart || lastMonthRange.startKey;
  const rangeEndKey =
    periodMode === "last_month"
      ? lastMonthRange.endKey
      : periodMode === "current_month"
        ? currentMonthRange.endKey
        : customEnd || lastMonthRange.endKey;

  const items = useMemo(() => meta?.items ?? [], [meta]);
  const categories = useMemo(() => meta?.categories ?? [], [meta]);
  const counterparties = useMemo(() => meta?.counterparties ?? [], [meta]);
  const activeItems = useMemo(
    () => items.filter(isItemActive),
    [items]
  );
  const {
    items: sortedFilterItems,
    getCount: getFilterItemCount,
  } = useSortedItemsByTransactionCount(activeItems, Boolean(session));

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((item) => [item.id, item])),
    [counterparties]
  );
  const categoryById = useMemo(
    () => buildCategoryNodeIndex(categories),
    [categories]
  );
  const categoryLookup = useMemo(
    () => buildCategoryLookup(categories),
    [categories]
  );
  const categoryDescendantsMap = useMemo(
    () => buildCategoryDescendants(categories),
    [categories]
  );

  const { itemFilterIds, cardItemFilterIds } = useMemo(() => {
    if (selectedItemIds.size === 0) {
      return { itemFilterIds: [] as number[], cardItemFilterIds: [] as number[] };
    }
    const itemIds: number[] = [];
    const cardIds: number[] = [];
    selectedItemIds.forEach((id) => {
      const item = itemsById.get(id);
      if (item?.type_code === "bank_card" && item.card_account_id) {
        cardIds.push(id);
      } else {
        itemIds.push(id);
      }
    });
    return { itemFilterIds: itemIds.sort((a, b) => a - b), cardItemFilterIds: cardIds.sort((a, b) => a - b) };
  }, [selectedItemIds, itemsById]);

  const layersQueryKey = `${reportLayers.fact ? 1 : 0}${reportLayers.planned ? 1 : 0}${reportLayers.overdue ? 1 : 0}${reportLayers.budgets ? 1 : 0}`;
  const queryKey = `${rangeStartKey}|${rangeEndKey}|${itemFilterIds.join(",")}|${cardItemFilterIds.join(",")}|${baseCurrency}|${layersQueryKey}|${todayKey}`;

  const fetchTransactionsData = useCallback(
    async (itemsList: ItemOut[]) => {
      const transactionTypes: TransactionOut["transaction_type"][] = [];
      if (reportLayers.fact) transactionTypes.push("ACTUAL");
      if (reportLayers.planned || reportLayers.overdue) {
        transactionTypes.push("PLANNED");
      }
      const all: TransactionOut[] = [];
      const fetchAllPages = async (
        filters: Parameters<typeof fetchTransactionsPage>[0]
      ) => {
        let cursor: string | null = null;
        for (;;) {
          const page = await fetchTransactionsPage({
            limit: 200,
            cursor,
            ...filters,
          });
          all.push(...page.items);
          if (!page.has_more || !page.next_cursor) break;
          cursor = page.next_cursor;
        }
      };
      if (transactionTypes.length > 0) {
        await fetchAllPages({
          date_from: rangeStartKey,
          date_to: rangeEndKey,
          direction: ["INCOME", "EXPENSE"],
          transaction_type: transactionTypes,
          status: ["CONFIRMED", "UNCONFIRMED"],
          item_ids: itemFilterIds.length ? itemFilterIds : undefined,
          card_item_ids: cardItemFilterIds.length
            ? cardItemFilterIds
            : undefined,
        });
        if (reportLayers.overdue) {
          const dayBeforeStart = shiftDateKey(rangeStartKey, -1);
          if (dayBeforeStart) {
            await fetchAllPages({
              date_to: dayBeforeStart,
              direction: ["INCOME", "EXPENSE"],
              transaction_type: ["PLANNED"],
              status: ["CONFIRMED", "UNCONFIRMED"],
              item_ids: itemFilterIds.length ? itemFilterIds : undefined,
              card_item_ids: cardItemFilterIds.length
                ? cardItemFilterIds
                : undefined,
            });
          }
        }
      }
      const seenTxIds = new Set<number>();
      const merged = all.filter((tx) => {
        if (seenTxIds.has(tx.id)) return false;
        seenTxIds.add(tx.id);
        return true;
      });
      all.length = 0;
      all.push(...merged);
      const itemMap = new Map(itemsList.map((item) => [item.id, item]));
      const foreignDates = new Set<string>();
      all.forEach((tx) => {
        if (tx.is_split_parent) return;
        const code = (
          itemMap.get(tx.primary_item_id)?.currency_code ?? "RUB"
        ).toUpperCase();
        if (code === baseCurrency) return;
        const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);
        if (dateKey) foreignDates.add(dateKey);
      });
      let ratesByDate: Record<string, FxRateOut[]> = {};
      if (foreignDates.size > 0) {
        try {
          ratesByDate = await fetchFxRatesBatch(Array.from(foreignDates).sort());
        } catch {
          ratesByDate = {};
        }
      }
      return { transactions: all, ratesByDate };
    },
    [
      rangeStartKey,
      rangeEndKey,
      itemFilterIds,
      cardItemFilterIds,
      baseCurrency,
      reportLayers,
    ]
  );

  useEffect(() => {
    if (!session) return;
    let active = true;
    setMetaError(null);
    Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }),
      fetchCategories(),
      fetchCounterparties().catch(() => [] as CounterpartyOut[]),
      fetchBudgets().catch(() => [] as BudgetOut[]),
    ])
      .then(
        ([
          itemsData,
          categoriesData,
          counterpartiesData,
          budgetsData,
        ]) => {
          if (!active) return;
          setMeta({
            items: itemsData,
            categories: categoriesData,
            counterparties: counterpartiesData,
            budgets: budgetsData,
          });
        }
      )
      .catch((e: unknown) => {
        if (!active) return;
        const message =
          e instanceof Error && e.message
            ? e.message
            : "Не удалось загрузить счета и категории.";
        setMetaError(message);
        toast.error({ title: "Не удалось построить отчёт", text: message });
      });
    return () => {
      active = false;
    };
  }, [session, toast]);

  useEffect(() => {
    if (!session || !meta) return;
    let cancelled = false;
    fetchTransactionsData(meta.items)
      .then((result) => {
        if (cancelled) return;
        setTxResult({
          key: queryKey,
          transactions: result.transactions,
          ratesByDate: result.ratesByDate,
          error: null,
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const message =
          e instanceof Error && e.message
            ? e.message
            : "Не удалось загрузить операции за период.";
        setTxResult({
          key: queryKey,
          transactions: [],
          ratesByDate: {},
          error: message,
        });
        toast.error({ title: "Не удалось построить отчёт", text: message });
      });
    return () => {
      cancelled = true;
    };
  }, [session, meta, fetchTransactionsData, queryKey, toast]);

  usePullToRefresh(async () => {
    if (!session) return;
    try {
      const [
        itemsData,
        categoriesData,
        counterpartiesData,
        budgetsData,
      ] = await Promise.all([
        fetchItems({ includeClosed: true, includeArchived: true }),
        fetchCategories(),
        fetchCounterparties().catch(() => [] as CounterpartyOut[]),
        fetchBudgets().catch(() => [] as BudgetOut[]),
      ]);
      const result = await fetchTransactionsData(itemsData);
      setMeta({
        items: itemsData,
        categories: categoriesData,
        counterparties: counterpartiesData,
        budgets: budgetsData,
      });
      setTxResult({
        key: queryKey,
        transactions: result.transactions,
        ratesByDate: result.ratesByDate,
        error: null,
      });
      setMetaError(null);
    } catch (e: unknown) {
      const message =
        e instanceof Error && e.message
          ? e.message
          : "Не удалось обновить отчёт.";
      if (!meta) setMetaError(message);
      else {
        setTxResult({
          key: queryKey,
          transactions: [],
          ratesByDate: {},
          error: message,
        });
      }
      toast.error({ title: "Не удалось обновить отчёт", text: message });
    }
  });

  const error =
    metaError ??
    (txResult && txResult.key === queryKey ? txResult.error : null);
  const loading =
    !error && (!session || !meta || txResult?.key !== queryKey);

  const resolveStructureTransactionDateKey = useCallback(
    (tx: TransactionOut): string | null => {
      if (tx.transaction_type === "ACTUAL") {
        return reportLayers.fact
          ? transactionDateKey(tx.transaction_date, tx.timezone)
          : null;
      }
      if (tx.transaction_type !== "PLANNED" || !isOpenPlannedTransaction(tx)) {
        return null;
      }
      const rawDateKey = transactionDateKey(tx.transaction_date, tx.timezone);
      if (!rawDateKey) return null;
      if (rawDateKey < todayKey) {
        if (!reportLayers.overdue) return null;
        if (todayKey >= rangeStartKey && todayKey <= rangeEndKey) {
          return todayKey;
        }
        if (rangeStartKey > todayKey) return rangeStartKey;
        return null;
      }
      if (!reportLayers.planned) return null;
      return rawDateKey;
    },
    [reportLayers, todayKey, rangeStartKey, rangeEndKey]
  );

  const structureBudgetEntries = useMemo<StructureBudgetEntry[]>(() => {
    if (
      !meta ||
      !txResult ||
      txResult.key !== queryKey ||
      !reportLayers.budgets
    ) {
      return [];
    }
    const gapEntries = buildBudgetGapEntriesForRange({
      budgets: meta.budgets,
      layers: reportLayers,
      todayKey,
      rangeStartKey,
      rangeEndKey,
      categoryLookup,
      categoryDescendantsMap,
      transactions: txResult.transactions,
      resolvePlannedDateKey: (tx) =>
        tx.transaction_type === "PLANNED"
          ? resolveStructureTransactionDateKey(tx)
          : null,
      toRubCents: (tx) => {
        const cents = getOperationRubCents(
          tx,
          itemsById,
          txResult.ratesByDate,
          baseCurrency
        );
        return cents == null ? null : Math.abs(cents);
      },
    });
    return gapEntries.map((entry) => ({
      budgetId: entry.budgetId,
      categoryId: entry.categoryId,
      direction: entry.direction,
      amountRubCents: entry.gapCents,
    }));
  }, [
    meta,
    txResult,
    queryKey,
    reportLayers,
    todayKey,
    rangeStartKey,
    rangeEndKey,
    categoryLookup,
    categoryDescendantsMap,
    resolveStructureTransactionDateKey,
    itemsById,
    baseCurrency,
  ]);

  const structure = useMemo(() => {
    if (!meta || !txResult || txResult.key !== queryKey) return null;
    return buildIncomeExpenseStructure({
      transactions: txResult.transactions,
      rangeStartKey,
      rangeEndKey,
      itemsById,
      categoryById,
      ratesByDate: txResult.ratesByDate,
      baseCurrency,
      resolveTransactionDateKey: resolveStructureTransactionDateKey,
      budgetEntries: structureBudgetEntries,
    });
  }, [
    meta,
    txResult,
    queryKey,
    rangeStartKey,
    rangeEndKey,
    itemsById,
    categoryById,
    baseCurrency,
    resolveStructureTransactionDateKey,
    structureBudgetEntries,
  ]);

  const missingRatesWarningKey =
    structure && !loading && structure.missingRateCount > 0
      ? `${queryKey}|${structure.missingRateCount}`
      : null;
  useEffect(() => {
    if (!missingRatesWarningKey || !structure) return;
    const count = structure.missingRateCount;
    toast.warning({
      title: "Часть операций не учтена",
      text: `Не удалось пересчитать в ${baseCurrency} ${count} ${pluralOperations(count)} — нет курса валюты на дату операции. Эти операции не учтены в кругах.`,
    });
  }, [missingRatesWarningKey, structure, toast, baseCurrency]);

  const isDefaultPeriod =
    periodMode === "last_month" &&
    rangeStartKey === lastMonthRange.startKey &&
    rangeEndKey === lastMonthRange.endKey;
  const isLastMonthPreset =
    rangeStartKey === lastMonthRange.startKey &&
    rangeEndKey === lastMonthRange.endKey;
  const isCurrentMonthPreset =
    rangeStartKey === currentMonthRange.startKey &&
    rangeEndKey === currentMonthRange.endKey;
  const dateChanged = !isDefaultPeriod;
  const accountsChanged = selectedItemIds.size > 0;
  const hasAnyFilter =
    dateChanged || accountsChanged || reportLayersFilterActive;

  const clearSelections = useCallback(() => {
    setSelectedIncomeKey(null);
    setSelectedExpenseKey(null);
  }, []);

  const applyRange = useCallback(
    (startKey: string, endKey: string) => {
      if (!startKey) return;
      const resolvedEnd = endKey || startKey;
      if (
        startKey === lastMonthRange.startKey &&
        resolvedEnd === lastMonthRange.endKey
      ) {
        setPeriodMode("last_month");
        setCustomStart("");
        setCustomEnd("");
      } else if (
        startKey === currentMonthRange.startKey &&
        resolvedEnd === currentMonthRange.endKey
      ) {
        setPeriodMode("current_month");
        setCustomStart("");
        setCustomEnd("");
      } else {
        setPeriodMode("custom");
        setCustomStart(startKey);
        setCustomEnd(resolvedEnd);
      }
      clearSelections();
    },
    [lastMonthRange, currentMonthRange, clearSelections]
  );

  const resetAllFilters = useCallback(() => {
    setPeriodMode("last_month");
    setCustomStart("");
    setCustomEnd("");
    setSelectedItemIds(new Set());
    setReportLayers(DEFAULT_REPORT_LAYERS);
    clearSelections();
  }, [clearSelections]);

  const resetPeriod = useCallback(() => {
    setPeriodMode("last_month");
    setCustomStart("");
    setCustomEnd("");
    clearSelections();
  }, [clearSelections]);

  const setAccounts = useCallback(
    (next: Set<number>) => {
      setSelectedItemIds(next);
      clearSelections();
    },
    [clearSelections]
  );

  const getDisplayBalanceCents = useCallback(
    (item: ItemOut) => {
      if (item.type_code === "bank_card" && item.card_account_id) {
        const linked = itemsById.get(item.card_account_id);
        if (linked) return getItemPrimaryValueCents(linked);
      }
      return getItemPrimaryValueCents(item);
    },
    [itemsById]
  );

  const isEmpty = Boolean(
    structure &&
      structure.income.totalRubCents <= 0 &&
      structure.expense.totalRubCents <= 0
  );

  const isPeriodDefault = isDefaultPeriod;

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      <ReportPeriodChip
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        active={dateChanged}
        onClick={() => setPeriodSheetOpen(true)}
        icon={
          <ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />
        }
      />
      <QuickFilterChip
        label="Слои"
        active={reportLayersFilterActive}
        showChevron
        onClick={() => setLayersFilterOpen(true)}
        ariaLabel="Фильтр сумм отчёта: факт, планы и бюджеты"
        iconSrc="/images/ui/filter.png"
      />
    </SimpleMobileFilterBar>
  );

  const settingsForm = (
    <>
      <FilterSectionTitle
        title="Период"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={!isPeriodDefault}
        onReset={resetPeriod}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Прошлый месяц"
            active={isLastMonthPreset}
            onClick={() =>
              applyRange(lastMonthRange.startKey, lastMonthRange.endKey)
            }
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label="Текущий месяц"
            active={isCurrentMonthPreset}
            onClick={() =>
              applyRange(currentMonthRange.startKey, currentMonthRange.endKey)
            }
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <QuickFilterChip
            label={formatFilterDateChipLabel(rangeStartKey, rangeEndKey)}
            active={!isLastMonthPreset && !isCurrentMonthPreset}
            showChevron
            onClick={() => setPeriodSheetOpen(true)}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Слои"
        iconSrc="/images/ui/filter.png"
        showReset={reportLayersFilterActive}
        onReset={() => setReportLayers(DEFAULT_REPORT_LAYERS)}
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="Слои сумм">
          {REPORT_LAYER_FILTER_OPTIONS.map((option) => (
            <QuickFilterChip
              key={option.key}
              label={option.label}
              ariaLabel={option.description}
              active={reportLayers[option.key as ReportLayerKey]}
              onClick={() => toggleReportLayerKey(option.key)}
              iconSrc={
                option.key === "fact"
                  ? "/images/transaction-type/actual.png"
                  : option.key === "budgets"
                    ? "/images/dashboard-widgets/goals.png"
                    : option.key === "overdue"
                      ? "/images/transaction-status/unconfirmed.png"
                      : "/images/transaction-type/planned.png"
              }
            />
          ))}
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Счета"
        iconSrc="/images/navigation/assets.png"
        showReset={accountsChanged}
        onReset={() => setAccounts(new Set())}
      >
        <PopularFilterChips
          options={sortedFilterItems}
          getOptionKey={(item) => item.id}
          getOptionLabel={(item) => item.name}
          getOptionCount={(item) => getFilterItemCount(item.id)}
          selectedKeys={new Set<string | number>(selectedItemIds)}
          onToggleKey={(key) => {
            const id = Number(key);
            setSelectedItemIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              clearSelections();
              return next;
            });
          }}
          otherLabel="Другие счета"
          otherIconSrc="/images/navigation/assets.png"
          searchPlaceholder="Счета"
          emptyMessage="Нет счетов"
          noResultsMessage="Ничего не найдено"
          renderChipIcon={(item) => (
            <AssetItemIcon
              item={item}
              counterparty={resolveCounterpartyForItem(item, counterpartiesById)}
              apiBase={API_BASE}
              size={16}
              fallbackIconColor={ACTIVE_TEXT_DARK}
            />
          )}
          renderSearchOption={(item) => (
            <MobileAssetSearchOption
              item={item}
              counterparty={resolveCounterpartyForItem(item, counterpartiesById)}
              getBalanceCents={getDisplayBalanceCents}
              apiBase={API_BASE}
            />
          )}
        />
      </FilterSectionTitle>
    </>
  );

  const reportContent = () => {
    if (loading) return <StructureSkeleton />;
    if (error) {
      return (
        <ReportPanel>
          <ReportEmptyState
            report="income-expense-structure"
            title="Отчёт недоступен"
            description="Попробуйте обновить страницу или изменить параметры."
          />
        </ReportPanel>
      );
    }
    if (!structure) return null;
    if (isEmpty) {
      return (
        <ReportPanel>
          <ReportEmptyState
            report="income-expense-structure"
            title="Нет доходов и расходов за выбранный период"
            description="Измените период или выберите другие счета."
            action={
              hasAnyFilter ? (
                <ReportGhostButton
                  onClick={resetAllFilters}
                  className="px-3 text-white/85"
                >
                  Вернуться к прошлому месяцу
                </ReportGhostButton>
              ) : undefined
            }
          />
        </ReportPanel>
      );
    }
    return (
      <div className="flex min-w-0 flex-col gap-4 md:gap-5">
        {!isDesktop ? (
          <div
            className="flex min-w-0 gap-2 rounded-[10px] p-1"
            style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
            role="tablist"
            aria-label="Тип операций"
          >
            {(["INCOME", "EXPENSE"] as const).map((side) => {
              const active = mobileSide === side;
              const sideLabel = side === "INCOME" ? "Доходы" : "Расходы";
              const sideAccent = side === "INCOME" ? GREEN : RED;
              return (
                <button
                  key={side}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMobileSide(side)}
                  className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-[transform,filter] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  style={{
                    background: active
                      ? side === "INCOME"
                        ? INCOME_SECTION_GRADIENT
                        : LIABILITY_SECTION_GRADIENT
                      : "transparent",
                    color: active
                      ? "rgba(255,255,255,0.95)"
                      : PLACEHOLDER_COLOR_DARK,
                  }}
                >
                  <span
                    className="h-5 w-1 shrink-0 rounded-full"
                    style={{ backgroundColor: sideAccent }}
                    aria-hidden
                  />
                  <span className="truncate">{sideLabel}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {isDesktop ? (
          <div className="flex min-w-0 flex-col gap-6">
            <StructureSide
              direction="INCOME"
              side={structure.income}
              selectedKey={selectedIncomeKey}
              onSelectKey={setSelectedIncomeKey}
              categoryLookup={categoryLookup}
              rangeStartKey={rangeStartKey}
              rangeEndKey={rangeEndKey}
            />
            <StructureSide
              direction="EXPENSE"
              side={structure.expense}
              selectedKey={selectedExpenseKey}
              onSelectKey={setSelectedExpenseKey}
              categoryLookup={categoryLookup}
              rangeStartKey={rangeStartKey}
              rangeEndKey={rangeEndKey}
            />
          </div>
        ) : mobileSide === "INCOME" ? (
          <StructureSide
            direction="INCOME"
            side={structure.income}
            selectedKey={selectedIncomeKey}
            onSelectKey={setSelectedIncomeKey}
            categoryLookup={categoryLookup}
            rangeStartKey={rangeStartKey}
            rangeEndKey={rangeEndKey}
            hideHeading
          />
        ) : (
          <StructureSide
            direction="EXPENSE"
            side={structure.expense}
            selectedKey={selectedExpenseKey}
            onSelectKey={setSelectedExpenseKey}
            categoryLookup={categoryLookup}
            rangeStartKey={rangeStartKey}
            rangeEndKey={rangeEndKey}
            hideHeading
          />
        )}
      </div>
    );
  };

  return (
    <>
      <ReportPage
        report="income-expense-structure"
        title="Структура доходов и расходов"
        description="Доходы и расходы по категориям за выбранный период: доли, подкатегории и операции"
        filterBar={quickFilterBar}
      >
        {reportContent()}
      </ReportPage>

      <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
        {settingsForm}
      </ReportFilterPortal>

      <PeriodRangeSheet
        open={periodSheetOpen}
        onOpenChange={setPeriodSheetOpen}
        startKey={rangeStartKey}
        endKey={rangeEndKey}
        onApply={(range) => {
          if (range.startKey) applyRange(range.startKey, range.endKey);
        }}
        title="Период"
        selectionMode="range"
      />
      <WidgetFilterDialog
        open={layersFilterOpen}
        onOpenChange={setLayersFilterOpen}
        title="Слои сумм"
        options={REPORT_LAYER_FILTER_OPTIONS}
        selectedKeys={reportLayersSelectedKeys}
        onToggleKey={toggleReportLayerKey}
      />
    </>
  );
}
