"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { useSession } from "next-auth/react";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useDisplayTimezone } from "@/components/timezone-context";
import { dateKeyInTimezone, hasTransactionOccurred, todayDateKey, transactionDateKey } from "@/lib/timezone";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import {
  WidgetFilterButton,
  WidgetFilterDialog,
  type WidgetFilterOption,
} from "@/components/widget-filter-dialog";
import {
  NetWorthDynamicsRow,
} from "@/components/net-worth-dynamics-chip";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import {
  CATEGORY_ICON_BY_NAME,
  CATEGORY_ICON_FALLBACK,
  CATEGORY_ICON_NAME_BY_L1,
} from "@/lib/category-icons";
import {
  API_BASE,
  fetchCategories,
  fetchBudgets,
  fetchBudgetProgress,
  type BudgetProgress,
  fetchFxRates,
  fetchFxRatesBatch,
  fetchItems,
  fetchDashboardTransactions,
  fetchDashboardCashflow,
  fetchPlannedDueSummary,
  type DashboardCashflowOut,
  type PlannedDueItemOut,
  type PlannedDueSummaryOut,
  fetchAiDashboardBrief,
  FxRateOut,
  ItemKind,
  ItemOut,
  BudgetOut,
  type BudgetPeriod,
  TransactionOut,
} from "@/lib/api";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CurrencyChip, type CurrencyChipTone } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobileWidgetStack, WidgetDragHandle } from "@/components/mobile-widget-stack";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { useSidebar } from "@/components/ui/sidebar-context";
import { ITEM_TYPE_LABELS } from "@/lib/item-types";
import { getEffectiveItemKind, formatAmount, getItemPrimaryValueCents } from "@/lib/item-utils";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import {
  AI_ASSISTANT_CLOSED_PATH,
  AI_ASSISTANT_ICON_PATH,
  transactionTypeIconPath,
  transferIconPath,
} from "@/lib/image-paths";
import { ACCENT, ACCENT_FILL_LIGHT_SOLID, ACTIVE_TEXT_DARK, BURGUNDY, GREEN, GREEN_TRANSACTION, MODAL_BG, ORANGE, ORANGE_FILL, OVERDUE_FILL, RED, TX_HEADER_EXPENSE_BG, TX_HEADER_INCOME_BG } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  CASHFLOW_BUCKET_ORDER,
  CASHFLOW_LABELS,
  buildCashflowTransactionsHref,
  classifyCashflowBucket,
  type CashflowBucket,
} from "@/lib/cashflow-buckets";
import {
  CASHFLOW_LAYER_FILTER_OPTIONS,
  DEFAULT_DASHBOARD_LAYERS,
  buildBudgetGapsByLabel,
  cashflowAmountForLayers,
  rangesExactlyMatch,
  toggleDashboardLayer,
  type BudgetLayerInput,
  type DashboardLayers,
} from "@/lib/dashboard-layers";
import {
  isOpenPlannedTransaction,
  resolveOpenPlanBalanceDateKey,
} from "@/lib/forecast-plan";

type BudgetPeriodFilter = Extract<BudgetPeriod, "WEEKLY" | "MONTHLY" | "YEARLY">;

const BUDGET_PERIOD_FILTER_OPTIONS: WidgetFilterOption[] = [
  { key: "WEEKLY", label: "Недельные", description: "Бюджеты с недельным периодом" },
  { key: "MONTHLY", label: "Месячные", description: "Бюджеты с месячным периодом" },
  { key: "YEARLY", label: "Годовые", description: "Бюджеты с годовым периодом" },
];

const DEFAULT_BUDGET_PERIOD_FILTERS: ReadonlySet<BudgetPeriodFilter> = new Set<BudgetPeriodFilter>([
  "MONTHLY",
]);

const ALL_BUDGET_PERIOD_FILTERS = new Set<BudgetPeriodFilter>([
  "WEEKLY",
  "MONTHLY",
  "YEARLY",
]);

function toggleBudgetPeriodFilter(
  prev: Set<BudgetPeriodFilter>,
  key: BudgetPeriodFilter
): Set<BudgetPeriodFilter> {
  const next = new Set(prev);
  if (next.has(key)) {
    if (next.size <= 1) return prev;
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}

/** Подложка в стиле карточки актива: MODAL_BG, rounded-lg, без бордера. */
const assetCardSurfaceClass =
  "relative rounded-lg overflow-hidden border-0 outline-none";

const TAP_MOVE_PX = 10;
const PRESS_DELAY_MS = 80;

/** Уменьшение карточки только на тап. Сдвиг пальца считается скроллом и анимацию отменяет. */
function MobileCardPress({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  const pointRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const movedRef = useRef(false);
  const pressTimerRef = useRef<number | null>(null);
  const releaseTimerRef = useRef<number | null>(null);

  const clearPressTimer = () => {
    if (pressTimerRef.current != null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  return (
    <div
      className={cn(
        "origin-center touch-manipulation transition-transform duration-75 ease-out motion-reduce:transition-none",
        pressed && "scale-[0.97] motion-reduce:scale-100",
        className
      )}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if ((event.target as HTMLElement | null)?.closest("[data-card-press-ignore]")) return;
        pointRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
        movedRef.current = false;
        clearPressTimer();
        if (releaseTimerRef.current != null) {
          window.clearTimeout(releaseTimerRef.current);
          releaseTimerRef.current = null;
        }
        pressTimerRef.current = window.setTimeout(() => {
          if (!movedRef.current) setPressed(true);
        }, PRESS_DELAY_MS);
      }}
      onPointerMove={(event) => {
        const start = pointRef.current;
        if (!start || event.pointerId !== start.id || movedRef.current) return;
        const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
        if (distance > TAP_MOVE_PX) {
          movedRef.current = true;
          clearPressTimer();
          setPressed(false);
        }
      }}
      onPointerUp={(event) => {
        if (pointRef.current && event.pointerId !== pointRef.current.id) return;
        clearPressTimer();
        pointRef.current = null;
        if (!movedRef.current) {
          setPressed(true);
          releaseTimerRef.current = window.setTimeout(() => setPressed(false), 90);
        } else {
          setPressed(false);
        }
        movedRef.current = false;
      }}
      onPointerCancel={() => {
        clearPressTimer();
        pointRef.current = null;
        movedRef.current = true;
        setPressed(false);
      }}
    >
      {children}
    </div>
  );
}

function MobileNumberSkeleton({ className }: { className?: string }) {
  return <Skeleton aria-hidden className={cn("rounded-[4px]", className)} />;
}

function excludedCategoryNote(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const noun =
    mod10 === 1 && mod100 !== 11
      ? "категория"
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? "категории"
        : "категорий";
  return `${count} ${noun} не в сумме`;
}

const CASHFLOW_SWIPE_EXCLUDE_THRESHOLD_PX = 64;
const CASHFLOW_SWIPE_MAX_PX = 88;
const CASHFLOW_SWIPE_DIRECTION_LOCK_PX = 10;

/**
 * Свайп влево — исключить/вернуть категорию в сумме.
 * На десктопе: кнопка по ховеру (свайп мышкой тоже работает).
 * Короткий тап без горизонтального сдвига — переход по href (фильтр транзакций).
 */
function CashflowCategorySwipeRow({
  href,
  isExcluded,
  onExcludeToggle,
  children,
}: {
  href: string;
  isExcluded: boolean;
  onExcludeToggle: () => void;
  children: React.ReactNode;
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const offsetRef = useRef(0);
  const axisRef = useRef<"pending" | "h" | "v">("pending");
  const suppressClickRef = useRef(false);

  const setOffset = (value: number) => {
    offsetRef.current = value;
    setOffsetX(value);
  };

  const resetOffset = () => {
    setDragging(false);
    setOffset(0);
  };

  const actionLabel = isExcluded ? "Вернуть" : "Исключить";

  return (
    <div className="group/cashflow relative overflow-hidden rounded-[6px]">
      <div
        className="pointer-events-none absolute inset-y-0 right-0 flex w-[88px] items-center justify-center md:hidden"
        aria-hidden
      >
        <span
          className={cn(
            "text-[11px] font-medium leading-3 tracking-[-0.1px]",
            isExcluded ? "text-white/70" : "text-[#F87171]"
          )}
          style={{
            opacity: Math.min(1, Math.abs(offsetX) / CASHFLOW_SWIPE_EXCLUDE_THRESHOLD_PX),
          }}
        >
          {actionLabel}
        </span>
      </div>
      <Link
        href={href}
        draggable={false}
        data-card-press-ignore=""
        aria-pressed={isExcluded}
        onDragStart={(event) => {
          // Без этого браузер начинает drag ссылки и срывает свайп мышкой.
          event.preventDefault();
        }}
        onClick={(event) => {
          if (suppressClickRef.current) {
            event.preventDefault();
            suppressClickRef.current = false;
          }
        }}
        onPointerDown={(event) => {
          if (event.pointerType === "mouse" && event.button !== 0) return;
          startRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
          axisRef.current = "pending";
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const start = startRef.current;
          if (!start || event.pointerId !== start.id) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (axisRef.current === "pending") {
            if (Math.hypot(dx, dy) < CASHFLOW_SWIPE_DIRECTION_LOCK_PX) return;
            axisRef.current = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
            if (axisRef.current === "h") {
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                /* ignore */
              }
            }
          }
          if (axisRef.current !== "h") return;
          // Только свайп справа налево.
          const next = Math.max(-CASHFLOW_SWIPE_MAX_PX, Math.min(0, dx));
          setOffset(next);
          if (event.cancelable) event.preventDefault();
        }}
        onPointerUp={(event) => {
          const start = startRef.current;
          if (!start || event.pointerId !== start.id) return;
          const swiped = axisRef.current === "h" && offsetRef.current <= -CASHFLOW_SWIPE_EXCLUDE_THRESHOLD_PX;
          const movedHorizontally =
            axisRef.current === "h" && Math.abs(offsetRef.current) > CASHFLOW_SWIPE_DIRECTION_LOCK_PX;
          startRef.current = null;
          axisRef.current = "pending";
          if (swiped) {
            suppressClickRef.current = true;
            onExcludeToggle();
          } else if (movedHorizontally) {
            suppressClickRef.current = true;
          }
          resetOffset();
        }}
        onPointerCancel={() => {
          startRef.current = null;
          axisRef.current = "pending";
          suppressClickRef.current = true;
          resetOffset();
        }}
        className={cn(
          "relative z-[1] flex min-h-11 w-full items-center gap-2 rounded-[6px] text-left touch-pan-y select-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF] active:bg-white/5",
          dragging ? "transition-none" : "transition-transform duration-200 ease-out motion-reduce:transition-none"
        )}
        style={{ transform: `translate3d(${offsetX}px, 0, 0)` }}
      >
        {children}
      </Link>
      <button
        type="button"
        data-card-press-ignore=""
        aria-label={isExcluded ? "Вернуть в сумму" : "Исключить из суммы"}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onExcludeToggle();
        }}
        className={cn(
          "pointer-events-none absolute inset-y-0 right-0 z-[2] hidden items-center pl-6 pr-1",
          "bg-gradient-to-l from-[#14152F] from-60% to-transparent",
          "text-[11px] font-medium leading-3 tracking-[-0.1px]",
          "opacity-0 transition-opacity duration-150",
          "md:flex md:group-hover/cashflow:opacity-100 md:focus-visible:opacity-100",
          "focus-visible:outline-none",
          isExcluded ? "text-white/70" : "text-[#F87171]"
        )}
      >
        <span className="pointer-events-none rounded-[6px] px-2 py-1.5 hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-[#7F5CFF] md:group-hover/cashflow:pointer-events-auto md:focus-visible:pointer-events-auto">
          {actionLabel}
        </span>
      </button>
    </div>
  );
}

function CashflowStrike({
  on,
  delay = false,
}: {
  on: boolean;
  delay?: boolean;
}) {
  return (
    <span
      aria-hidden
      data-on={on ? "true" : "false"}
      className={delay ? "cashflow-strike cashflow-strike-late" : "cashflow-strike"}
    />
  );
}

function MobileAdvisorRefreshButton({
  onClick,
  loading,
}: {
  onClick: () => void;
  loading: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      aria-label="Обновить совет"
      aria-busy={loading}
      className="grid size-9 shrink-0 place-items-center rounded-[4px] transition-transform active:scale-90 disabled:opacity-60"
      style={{ backgroundColor: ACCENT }}
    >
      <Image
        src="/images/navigation/refresh.png"
        width={22}
        height={22}
        className={cn("size-[22px] object-contain", loading && "animate-spin")}
        alt=""
        draggable={false}
        unoptimized
      />
    </button>
  );
}

type CashflowSegment = {
  key: CashflowBucket;
  label: string;
  value: number;
  color: string;
};

type CashflowBreakdown = {
  actual: number;
  planned: number;
  overdueMonth: number;
  overduePrev: number;
  total: number;
  segments: CashflowSegment[];
};

type CashflowBucketGroup = {
  key: CashflowBucket;
  label: string;
  color: string;
  total: number;
  categories: {
    label: string;
    value: number;
    planned?: number;
    overdue?: number;
    budgetGap?: number;
  }[];
};

const INCOME_SEGMENT_COLORS: Record<CashflowBucket, string> = {
  actual: GREEN,
  planned: "rgba(52, 211, 153, 0.45)",
  overdue_month: ORANGE,
  overdue_prev: "#E11D48",
};

const EXPENSE_SEGMENT_COLORS: Record<CashflowBucket, string> = {
  actual: RED,
  planned: "rgba(251, 76, 79, 0.45)",
  overdue_month: ORANGE,
  overdue_prev: "#BE123C",
};

type ChartPoint = {
  x: number;
  y: number;
  value: number;
};

type DailyRow = {
  date: string;
  totalRubCents: number | null;
  assetsRubCents: number | null;
  liabilitiesRubCents: number | null;
};

type CategoryIcon = ComponentType<{ className?: string; strokeWidth?: number }>;

const CASH_TYPES = ["cash", "bank_account", "bank_card", "e_wallet"];
const FINANCIAL_INSTRUMENTS_TYPES = [
  "deposit",
  "savings_account",
  "brokerage",
  "securities",
  "bonds",
  "crypto",
  "precious_metals",
];
const PROPERTY_TYPES = [
  "real_estate",
  "townhouse",
  "land_plot",
  "garage",
  "commercial_real_estate",
  "real_estate_share",
  "car",
  "motorcycle",
  "boat",
  "trailer",
  "special_vehicle",
  "jewelry",
  "electronics",
  "art",
  "collectibles",
  "other_valuables",
];
const OTHER_ASSET_TYPES = [
  "loan_to_third_party",
  "third_party_receivables",
  "counterparty_settlements",
  "npf",
  "investment_life_insurance",
  "business_share",
  "sole_proprietor",
  "other_asset",
];

type AssetStructureSegment = {
  label: string;
  value: number;
  percent: number;
  color: string;
};

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngleRad: number,
  endAngleRad: number
): string {
  const xi1 = cx + innerR * Math.cos(startAngleRad);
  const yi1 = cy - innerR * Math.sin(startAngleRad);
  const xo1 = cx + outerR * Math.cos(startAngleRad);
  const yo1 = cy - outerR * Math.sin(startAngleRad);
  const xo2 = cx + outerR * Math.cos(endAngleRad);
  const yo2 = cy - outerR * Math.sin(endAngleRad);
  const xi2 = cx + innerR * Math.cos(endAngleRad);
  const yi2 = cy - innerR * Math.sin(endAngleRad);
  const angleSpan = Math.abs(endAngleRad - startAngleRad);
  const largeArc = angleSpan > Math.PI ? 1 : 0;
  const sweep = endAngleRad < startAngleRad ? 1 : 0;
  const innerSweep = 1 - sweep;
  return `M ${xi1} ${yi1} L ${xo1} ${yo1} A ${outerR} ${outerR} 0 ${largeArc} ${sweep} ${xo2} ${yo2} L ${xi2} ${yi2} A ${innerR} ${innerR} 0 ${largeArc} ${innerSweep} ${xi1} ${yi1} Z`;
}

const DONUT_COLORS = [
  "#7F5CFF",
  "#34D399",
  "#F59E0B",
  "#3B82F6",
  "#F97316",
  "#F43F5E",
  "#22C55E",
  "#0EA5E9",
];
const CATEGORY_BREAKDOWN_LIMIT = 6;
const UNCATEGORIZED_LABEL = "Без категории";
const OTHER_LABEL = "Другое";
const OTHER_SHARE_MAX = 0.1;

const LIABILITY_TYPES = [
  { code: "credit_card_debt", label: "Задолженность по кредитной карте" },
  { code: "consumer_loan", label: "Потребительский кредит" },
  { code: "mortgage", label: "Ипотека" },
  { code: "car_loan", label: "Автокредит" },
  { code: "education_loan", label: "Образовательный кредит" },
  { code: "installment", label: "Рассрочка" },
  { code: "microloan", label: "МФО" },
  { code: "private_loan", label: "Полученные займы от третьих лиц" },
  { code: "third_party_payables", label: "Долги третьим лицам" },
  { code: "counterparty_settlements", label: "Взаиморасчёты" },
  { code: "tax_debt", label: "Налоги и обязательные платежи" },
  { code: "personal_income_tax_debt", label: "Задолженность по НДФЛ" },
  { code: "property_tax_debt", label: "Задолженность по налогу на имущество" },
  { code: "land_tax_debt", label: "Задолженность по земельному налогу" },
  { code: "transport_tax_debt", label: "Задолженность по транспортному налогу" },
  { code: "fns_debt", label: "Задолженности перед ФНС" },
  { code: "utilities_debt", label: "Задолженность по ЖКХ" },
  { code: "telecom_debt", label: "Задолженность за интернет / связь" },
  { code: "traffic_fines_debt", label: "Задолженность по штрафам (ГИБДД и прочие)" },
  { code: "enforcement_debt", label: "Задолженность по исполнительным листам" },
  { code: "alimony_debt", label: "Задолженность по алиментам" },
  { code: "court_debt", label: "Судебные задолженности" },
  { code: "court_fine_debt", label: "Штрафы по решениям суда" },
  { code: "business_liability", label: "Бизнес-обязательства" },
  { code: "other_liability", label: "Прочие обязательства" },
];

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toTxDateKey(value: string, txTimezone?: string | null) {
  return transactionDateKey(value, txTimezone);
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatShortDate(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!year || !month || !day) return dateKey;
  const paddedDay = String(day).padStart(2, "0");
  const paddedMonth = String(month).padStart(2, "0");
  return `${paddedDay}.${paddedMonth}.${year}`;
}

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function addMonths(date: Date, months: number) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const lastDay = new Date(year, month + months + 1, 0).getDate();
  return new Date(year, month + months, Math.min(day, lastDay));
}

function getWeekStart(date: Date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - diff);
}

function buildLinePath(points: ChartPoint[]) {
  if (points.length === 0) return "";
  const path = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i += 1) {
    path.push(`L ${points[i].x} ${points[i].y}`);
  }
  return path.join(" ");
}

function buildAreaPath(points: ChartPoint[], baselineY: number) {
  const line = buildLinePath(points);
  if (!line) return "";
  return `${line} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`;
}

function niceStep(range: number, targetTicks: number) {
  const rough = range / targetTicks;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const fraction = rough / power;
  let niceFraction = 1;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;
  return niceFraction * power;
}

function buildTicks(minValue: number, maxValue: number) {
  const safeRange = Math.max(maxValue - minValue, 1);
  const step = niceStep(safeRange, 5);
  const minTick = Math.floor(minValue / step) * step;
  const maxTick = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let value = minTick; value <= maxTick + step / 2; value += step) {
    ticks.push(value);
  }
  return ticks;
}

function formatRub(valueInCents: number) {
  return formatAmount(valueInCents);
}

function formatLiabilityRub(valueInCents: number) {
  if (valueInCents === 0) return formatRub(0);
  return `−${formatRub(valueInCents)}`;
}

function formatSignedRub(cents: number) {
  return cents < 0 ? `−${formatRub(Math.abs(cents))}` : formatRub(cents);
}

/** Дельта плана: всегда с явным + или −. */
function formatDeltaRub(cents: number) {
  if (cents < 0) return `−${formatRub(Math.abs(cents))}`;
  return `+${formatRub(cents)}`;
}

const ADVISOR_FOCUS_HINTS = [
  "expenses",
  "savings",
  "liabilities",
  "goals",
  "cashflow",
  "assets",
  "recent_transactions",
  "categories",
  "investments",
  "cash_accounts",
] as const;

const LOCAL_ADVISOR_TIPS = [
  "Загляните в доходы и расходы — там самое важное на сегодня.",
  "Кратко: сверьте крупные траты с планом и отложите лишнее.",
  "Проверьте обязательства: платежи по кредитам не должны съедать весь запас.",
  "Если есть свободный остаток — направьте часть в бюджет накоплений или подушку.",
  "Сравните этот период с прошлым: где расходы выросли без причины?",
  "Отметьте 1–2 категории, которые можно сократить на этой неделе.",
] as const;

/** Локальный совет, если API/ИИ недоступны; ротация по nonce. */
function buildLocalDashboardBrief(input: {
  netWorthCents: number;
  incomeCents: number;
  expenseCents: number;
  periodLabel: string;
  nonce: number;
  previousTips: string[];
}): string {
  const { netWorthCents, incomeCents, expenseCents, periodLabel, nonce, previousTips } = input;
  const previous = new Set(previousTips.map((t) => t.trim()).filter(Boolean));
  const contextual: string[] = [];
  if (expenseCents > incomeCents * 1.05) {
    contextual.push(
      `За ${periodLabel} расходы выше доходов — стоит посмотреть крупные категории трат.`
    );
  }
  if (incomeCents > 0 && expenseCents < incomeCents * 0.7) {
    contextual.push("Доходы заметно выше расходов — хорошая подушка для целей и накоплений.");
  }
  if (netWorthCents < 0) {
    contextual.push("Чистые активы отрицательные — обратите внимание на обязательства.");
  }
  if (expenseCents > 0) {
    contextual.push("Кратко: следите за расходами в периоде и сверяйте их с планом.");
  }
  const pool = [...contextual, ...LOCAL_ADVISOR_TIPS].filter((t) => !previous.has(t));
  const tips = pool.length > 0 ? pool : [...LOCAL_ADVISOR_TIPS];
  return tips[Math.abs(nonce) % tips.length]!;
}

function formatPercent(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

function sumMapValues(map: Map<string, number>) {
  let total = 0;
  map.forEach((value) => {
    total += value;
  });
  return total;
}

function calcPercentChange(current: number, baseline: number | null) {
  if (!baseline) return null;
  const percent = ((current - baseline) / Math.abs(baseline)) * 100;
  if (!Number.isFinite(percent)) return null;
  return percent;
}

function getChangeVariant(
  percent: number | null,
  type: "income" | "expense"
): "good" | "bad" {
  if (percent === null) return "bad";
  if (type === "income") {
    // Для доходов: положительный = хорошо, отрицательный = плохо
    return percent >= 0 ? "good" : "bad";
  } else {
    // Для расходов: отрицательный = хорошо (расходы снизились), положительный = плохо
    return percent <= 0 ? "good" : "bad";
  }
}

function changeBadgeClass(percent: number | null) {
  if (percent === null) return "bg-slate-100 text-slate-500";
  return percent >= 0
    ? "bg-rose-50 text-rose-700"
    : "bg-emerald-50 text-emerald-700";
}

function formatDateLabel(dateKey: string) {
  const [year, month, day] = dateKey.split("-");
  return `${day}.${month}.${year}`;
}

function formatRangeLabel(startKey: string, endKey: string) {
  return `${formatDateLabel(startKey)} - ${formatDateLabel(endKey)}`;
}

function getBudgetRange(budget: BudgetOut, today: Date) {
  if (budget.period === "CUSTOM") {
    if (!budget.custom_start_date || !budget.custom_end_date) return null;
    return {
      startKey: budget.custom_start_date,
      endKey: budget.custom_end_date,
      rangeLabel: formatRangeLabel(budget.custom_start_date, budget.custom_end_date),
    };
  }

  if (budget.period === "WEEKLY") {
    const start = getWeekStart(today);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const startKey = toDateKey(start);
    const endKey = toDateKey(end);
    return { startKey, endKey, rangeLabel: formatRangeLabel(startKey, endKey) };
  }

  if (budget.period === "MONTHLY") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const startKey = toDateKey(start);
    const endKey = toDateKey(end);
    return { startKey, endKey, rangeLabel: formatRangeLabel(startKey, endKey) };
  }

  const start = new Date(today.getFullYear(), 0, 1);
  const end = new Date(today.getFullYear(), 11, 31);
  const startKey = toDateKey(start);
  const endKey = toDateKey(end);
  return { startKey, endKey, rangeLabel: formatRangeLabel(startKey, endKey) };
}

function formatMonthLabel(date: Date) {
  return new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
  }).format(date);
}

/** «31 декабря»; год — только если не текущий. */
function formatForecastDateLabel(dateKey: string) {
  if (!dateKey) return "";
  const date = parseDateKey(dateKey);
  if (Number.isNaN(date.getTime())) return dateKey;
  const currentYear = new Date().getFullYear();
  if (date.getFullYear() === currentYear) {
    return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  }
  return date
    .toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    .replace(/\s*г\.?\s*$/i, "");
}

function getCurrentMonthRangeKeys(date: Date = new Date()) {
  return {
    startKey: toDateKey(new Date(date.getFullYear(), date.getMonth(), 1)),
    endKey: toDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0)),
  };
}

/** Границы календарного месяца по ключу даты в выбранном поясе (YYYY-MM-DD). */
function getMonthRangeKeysForDateKey(dateKey: string) {
  const [yearStr, monthStr] = dateKey.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) return getCurrentMonthRangeKeys();
  const lastDay = new Date(year, month, 0).getDate();
  return {
    startKey: `${yearStr}-${monthStr}-01`,
    endKey: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, "0")}`,
  };
}

function isFullCalendarMonthRange(startKey: string, endKey: string) {
  const start = parseDateKey(startKey);
  if (Number.isNaN(start.getTime())) return false;
  const expectedStart = toDateKey(
    new Date(start.getFullYear(), start.getMonth(), 1)
  );
  const expectedEnd = toDateKey(
    new Date(start.getFullYear(), start.getMonth() + 1, 0)
  );
  return startKey === expectedStart && endKey === expectedEnd;
}

function formatDashboardPeriodLabel(startKey: string, endKey: string) {
  if (isFullCalendarMonthRange(startKey, endKey)) {
    const label = formatMonthLabel(parseDateKey(startKey));
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return formatRangeLabel(startKey, endKey);
}

function formatMobileCashflowPeriod(startKey: string, endKey: string) {
  if (isFullCalendarMonthRange(startKey, endKey)) {
    return `За ${formatMonthLabel(parseDateKey(startKey))}`;
  }
  return formatDashboardPeriodLabel(startKey, endKey);
}

function getPreviousMonthRange(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth() - 1, 1);
  const end = new Date(date.getFullYear(), date.getMonth(), 0);
  return { start, end };
}

/** Факт на дашборде: только ACTUAL. Реализованные PLANNED не учитываются. */
function isActualDashboardTransaction(tx: TransactionOut) {
  return tx.transaction_type === "ACTUAL";
}

/** Учитывать ли транзакцию в цифрах дашборда при включённом/выключенном «Плане». */
function isDashboardTxIncluded(tx: TransactionOut, includePlan: boolean) {
  if (isActualDashboardTransaction(tx)) return true;
  return includePlan && isOpenPlannedTransaction(tx);
}

function buildCashflowBreakdown(
  txs: TransactionOut[],
  direction: "INCOME" | "EXPENSE",
  periodStartKey: string,
  periodEndKey: string,
  todayKey: string,
  colors: Record<CashflowBucket, string>,
  toRubCents: (tx: TransactionOut) => number | null
): CashflowBreakdown {
  const totals: Record<CashflowBucket, number> = {
    actual: 0,
    planned: 0,
    overdue_month: 0,
    overdue_prev: 0,
  };

  txs.forEach((tx) => {
    const bucket = classifyCashflowBucket(
      tx,
      direction,
      periodStartKey,
      periodEndKey,
      todayKey
    );
    if (!bucket) return;
    const rub = toRubCents(tx);
    if (rub == null) return;
    totals[bucket] += rub;
  });

  const segments = CASHFLOW_BUCKET_ORDER.map((key) => ({
    key,
    label: CASHFLOW_LABELS[key],
    value: totals[key],
    color: colors[key],
  })).filter((segment) => segment.value > 0);

  return {
    actual: totals.actual,
    planned: totals.planned,
    overdueMonth: totals.overdue_month,
    overduePrev: totals.overdue_prev,
    total:
      totals.actual +
      totals.planned +
      totals.overdue_month +
      totals.overdue_prev,
    segments,
  };
}

function withCashflowPlanFilter(
  breakdown: CashflowBreakdown,
  includePlan: boolean,
  colors: Record<CashflowBucket, string>
): CashflowBreakdown {
  if (includePlan) return breakdown;
  const actual = breakdown.actual;
  return {
    actual,
    planned: 0,
    overdueMonth: 0,
    overduePrev: 0,
    total: actual,
    segments:
      actual > 0
        ? [
            {
              key: "actual",
              label: CASHFLOW_LABELS.actual,
              value: actual,
              color: colors.actual,
            },
          ]
        : [],
  };
}

function buildCashflowBucketGroups(
  txs: TransactionOut[],
  direction: "INCOME" | "EXPENSE",
  periodStartKey: string,
  periodEndKey: string,
  todayKey: string,
  categoryLookup: ReturnType<typeof buildCategoryLookup>,
  includePlan: boolean,
  colors: Record<CashflowBucket, string>,
  toRubCents: (tx: TransactionOut) => number | null
): CashflowBucketGroup[] {
  const byBucket = new Map<CashflowBucket, Map<string, number>>();

  txs.forEach((tx) => {
    const bucket = classifyCashflowBucket(
      tx,
      direction,
      periodStartKey,
      periodEndKey,
      todayKey
    );
    if (!bucket) return;
    if (!includePlan && bucket !== "actual") return;
    const label = resolveTopLevelLabel(tx.category_id, categoryLookup);
    const rub = toRubCents(tx);
    if (rub == null) return;
    if (!byBucket.has(bucket)) byBucket.set(bucket, new Map());
    const categories = byBucket.get(bucket);
    if (!categories) return;
    categories.set(label, (categories.get(label) ?? 0) + rub);
  });

  const keys = includePlan ? CASHFLOW_BUCKET_ORDER : (["actual"] as CashflowBucket[]);

  return keys
    .map((key) => {
      const categoriesMap = byBucket.get(key) ?? new Map<string, number>();
      const categories = Array.from(categoriesMap.entries())
        .map(([label, value]) => ({ label, value }))
        .filter((row) => row.value > 0)
        .sort((a, b) => b.value - a.value);
      const total = categories.reduce((sum, row) => sum + row.value, 0);
      return {
        key,
        label: CASHFLOW_LABELS[key],
        color: colors[key],
        total,
        categories,
      };
    })
    .filter((group) => group.total > 0);
}

type CategoryBreakdownRow = {
  label: string;
  value: number;
  /** Текущий открытый план по категории (сегодня и позже в периоде). */
  planned?: number;
  /** Просроченный открытый план по категории (дата раньше сегодня). */
  overdue?: number;
  /** Остаток бюджетов по top-level категории. */
  budgetGap?: number;
};

type CategoryBreakdown = {
  total: number;
  rows: CategoryBreakdownRow[];
};

function collapseCategoryRows(
  rows: CategoryBreakdownRow[],
  limit: number
): CategoryBreakdown {
  const sorted = rows
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);
  const total = sorted.reduce((sum, row) => sum + row.value, 0);
  if (total <= 0) return { total: 0, rows: [] };
  const baseCount = Math.min(limit, sorted.length);
  let visibleCount = baseCount;
  let visibleSum = sorted.slice(0, visibleCount).reduce((sum, row) => sum + row.value, 0);
  let otherValue = Math.max(total - visibleSum, 0);
  const maxOtherValue = total * OTHER_SHARE_MAX;
  while (visibleCount < sorted.length && otherValue > maxOtherValue) {
    visibleSum += sorted[visibleCount].value;
    visibleCount += 1;
    otherValue = Math.max(total - visibleSum, 0);
  }
  const head = sorted.slice(0, visibleCount);
  if (otherValue > 0) head.push({ label: OTHER_LABEL, value: otherValue });
  return { total, rows: head };
}

/** Открытые планы по категориям: текущий план и просроченный план раздельно. */
function splitCategoryPlanned(category: {
  planned_rub_cents?: number;
  overdue_planned_rub_cents?: number;
}): { planned: number; overdue: number } {
  const total = category.planned_rub_cents ?? 0;
  const overdue = Math.min(category.overdue_planned_rub_cents ?? 0, total);
  return { planned: Math.max(0, total - overdue), overdue };
}

function categoryRows(
  direction: DashboardCashflowOut["income"] | null | undefined,
  budgetGapByLabel?: Map<string, number>
): CategoryBreakdownRow[] {
  const rows = (direction?.categories ?? []).map((category) => ({
    label: category.name,
    value: category.rub_cents,
    ...splitCategoryPlanned(category),
    budgetGap: budgetGapByLabel?.get(category.name) ?? 0,
  }));
  if (budgetGapByLabel) {
    for (const [label, gap] of budgetGapByLabel) {
      if (gap <= 0) continue;
      if (rows.some((row) => row.label === label)) continue;
      rows.push({ label, value: 0, planned: 0, overdue: 0, budgetGap: gap });
    }
  }
  return rows.filter(
    (category) =>
      category.value > 0 ||
      category.planned > 0 ||
      (category.overdue ?? 0) > 0 ||
      (category.budgetGap ?? 0) > 0
  );
}

/** Сплит плановых по категориям для расчёта остатка бюджетов. */
function plannedMapsByLabel(
  direction: DashboardCashflowOut["income"] | null | undefined
): { planned: Map<string, number>; overdue: Map<string, number> } {
  const planned = new Map<string, number>();
  const overdue = new Map<string, number>();
  direction?.categories.forEach((category) => {
    const split = splitCategoryPlanned(category);
    planned.set(category.name, split.planned);
    overdue.set(category.name, split.overdue);
  });
  return { planned, overdue };
}

function categoryTotalMap(
  direction: DashboardCashflowOut["income"] | null | undefined
) {
  const map = new Map<string, number>();
  direction?.categories.forEach((category) => {
    map.set(category.name, category.rub_cents);
  });
  return map;
}

function categoryMonthMap(
  direction: DashboardCashflowOut["income"] | null | undefined,
  monthKey: string
) {
  const map = new Map<string, number>();
  direction?.categories.forEach((category) => {
    const month = category.months.find((row) => row.month === monthKey);
    if (month) map.set(category.name, month.rub_cents);
  });
  return map;
}

function categoryMonthlyMap(
  direction: DashboardCashflowOut["income"] | null | undefined
) {
  const map = new Map<string, Map<string, number>>();
  direction?.categories.forEach((category) => {
    const months = new Map<string, number>();
    category.months.forEach((row) => months.set(row.month, row.rub_cents));
    map.set(category.name, months);
  });
  return map;
}

type CategorySegment = CategoryBreakdownRow & {
  percent: number;
  color: string;
};

type LegendRow = CategorySegment & {
  prevDelta: number | null;
  avgDelta: number | null;
};

function resolveTopLevelLabel(
  categoryId: number | null,
  categoryLookup: ReturnType<typeof buildCategoryLookup>
) {
  if (!categoryId) return UNCATEGORIZED_LABEL;
  const path = categoryLookup.idToPath.get(categoryId);
  const label = path?.[0]?.trim();
  return label || UNCATEGORIZED_LABEL;
}

function buildCategoryBreakdown(
  txs: TransactionOut[],
  direction: "INCOME" | "EXPENSE",
  startKey: string,
  endKey: string,
  categoryLookup: ReturnType<typeof buildCategoryLookup>,
  limit: number,
  includePlan: boolean,
  toRubCents: (tx: TransactionOut) => number | null
): CategoryBreakdown {
  const totals = new Map<string, number>();
  let total = 0;

  const resolveLabel = (categoryId: number | null) =>
    resolveTopLevelLabel(categoryId, categoryLookup);

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    if (tx.direction !== direction) return;
    const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
    if (!dateKey) return;
    if (dateKey < startKey || dateKey > endKey) return;
    if (!isDashboardTxIncluded(tx, includePlan)) return;
    const rub = toRubCents(tx);
    if (rub == null) return;
    const label = resolveLabel(tx.category_id);
    totals.set(label, (totals.get(label) ?? 0) + rub);
    total += rub;
  });

  if (total <= 0) return { total, rows: [] };

  const rows = Array.from(totals.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);

  const baseCount = Math.min(limit, rows.length);
  let visibleCount = baseCount;
  let visibleSum = rows.slice(0, visibleCount).reduce((sum, row) => sum + row.value, 0);
  let otherValue = Math.max(total - visibleSum, 0);
  const maxOtherValue = total * OTHER_SHARE_MAX;

  while (visibleCount < rows.length && otherValue > maxOtherValue) {
    visibleSum += rows[visibleCount].value;
    visibleCount += 1;
    otherValue = Math.max(total - visibleSum, 0);
  }

  const head = rows.slice(0, visibleCount);
  if (otherValue > 0) head.push({ label: OTHER_LABEL, value: otherValue });
  return { total, rows: head };
}

function buildCategoryTotalsByLabel(
  txs: TransactionOut[],
  direction: "INCOME" | "EXPENSE",
  startKey: string,
  endKey: string,
  categoryLookup: ReturnType<typeof buildCategoryLookup>,
  includePlan: boolean,
  toRubCents: (tx: TransactionOut) => number | null
) {
  const totals = new Map<string, number>();

  const resolveLabel = (categoryId: number | null) =>
    resolveTopLevelLabel(categoryId, categoryLookup);

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    if (tx.direction !== direction) return;
    const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
    if (!dateKey) return;
    if (dateKey < startKey || dateKey > endKey) return;
    if (!isDashboardTxIncluded(tx, includePlan)) return;
    const rub = toRubCents(tx);
    if (rub == null) return;
    const label = resolveLabel(tx.category_id);
    totals.set(label, (totals.get(label) ?? 0) + rub);
  });

  return totals;
}

function buildCategoryMonthlyTotals(
  txs: TransactionOut[],
  direction: "INCOME" | "EXPENSE",
  startKey: string,
  endKey: string,
  categoryLookup: ReturnType<typeof buildCategoryLookup>,
  includePlan: boolean,
  toRubCents: (tx: TransactionOut) => number | null
) {
  const totals = new Map<string, Map<string, number>>();

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    if (tx.direction !== direction) return;
    const dateKey = toTxDateKey(tx.transaction_date, tx.timezone);
    if (!dateKey) return;
    if (dateKey < startKey || dateKey > endKey) return;
    if (!isDashboardTxIncluded(tx, includePlan)) return;
    const rub = toRubCents(tx);
    if (rub == null) return;
    const label = resolveTopLevelLabel(tx.category_id, categoryLookup);
    const monthKey = dateKey.slice(0, 7);
    if (!totals.has(label)) totals.set(label, new Map());
    const monthTotals = totals.get(label);
    if (!monthTotals) return;
    monthTotals.set(monthKey, (monthTotals.get(monthKey) ?? 0) + rub);
  });

  return totals;
}

function buildOtherMonthlyTotals(
  monthlyTotalsByLabel: Map<string, Map<string, number>>,
  otherLabels: string[]
) {
  const totals = new Map<string, number>();
  otherLabels.forEach((label) => {
    const monthTotals = monthlyTotalsByLabel.get(label);
    if (!monthTotals) return;
    monthTotals.forEach((value, monthKey) => {
      totals.set(monthKey, (totals.get(monthKey) ?? 0) + value);
    });
  });
  return totals;
}

function averageMonthlyTotal(monthTotals: Map<string, number>) {
  let sum = 0;
  let count = 0;
  monthTotals.forEach((value) => {
    if (value !== 0) {
      sum += value;
      count += 1;
    }
  });
  return count > 0 ? sum / count : null;
}

function buildCategorySegments(
  breakdown: CategoryBreakdown,
  colorOffset: number
): CategorySegment[] {
  if (breakdown.total <= 0 || breakdown.rows.length === 0) return [];
  return breakdown.rows.map((row, index) => ({
    ...row,
    percent: row.value / breakdown.total,
    color: DONUT_COLORS[(index + colorOffset) % DONUT_COLORS.length],
  }));
}

function buildDateRange(startKey: string, endKey: string) {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  const [rangeStart, rangeEnd] = start > end ? [end, start] : [start, end];

  const dates: string[] = [];
  for (
    let current = rangeStart;
    current <= rangeEnd;
    current = addDays(current, 1)
  ) {
    dates.push(toDateKey(current));
  }
  return dates;
}

function transferDelta(kind: ItemKind, isPrimary: boolean, amount: number) {
  if (kind === "LIABILITY") return isPrimary ? amount : -amount;
  return isPrimary ? -amount : amount;
}

function transferAmounts(
  tx: TransactionOut,
  itemTypeById?: Map<number, string>
) {
  const primaryAmount = tx.amount;
  const counterAmount = tx.amount_counterparty ?? tx.amount;
  const primaryType = itemTypeById?.get(tx.primary_item_id);
  const counterType = tx.counterparty_item_id
    ? itemTypeById?.get(tx.counterparty_item_id)
    : undefined;
  const primarySettlement = primaryType === "counterparty_settlements";
  const counterSettlement = counterType === "counterparty_settlements";
  if (primarySettlement && !counterSettlement) {
    return { primary: counterAmount, counter: primaryAmount };
  }
  if (counterSettlement && !primarySettlement) {
    return { primary: primaryAmount, counter: counterAmount };
  }
  return { primary: primaryAmount, counter: counterAmount };
}

function getItemStartKey(item: ItemOut, accountingStartDate?: string | null) {
  let minDate = accountingStartDate ?? item.open_date ?? "";
  if (item.open_date && item.open_date > minDate) {
    minDate = item.open_date;
  }
  return minDate ? minDate.slice(0, 10) : dateKeyInTimezone(new Date(item.created_at));
}

function getRateForDate(
  ratesByDate: Record<string, FxRateOut[]>,
  dateKey: string,
  currencyCode: string,
  latestRatesByCurrency: Map<string, { dateKey: string; rate: number }>,
  todayKey: string
) {
  if (currencyCode === "RUB") return 1;
  if (dateKey > todayKey) {
    return latestRatesByCurrency.get(currencyCode)?.rate ?? null;
  }
  const rates = ratesByDate[dateKey];
  if (!rates) return null;
  const match = rates.find((rate) => rate.char_code === currencyCode);
  return match?.rate ?? null;
}

function buildDeltasByDate(
  txs: TransactionOut[],
  selectedIds: Set<number>,
  itemKindById: Map<number, ItemKind>,
  includePlan: boolean,
  kind: "both" | "actual" | "planned" = "both",
  itemTypeById?: Map<number, string>,
  todayKey?: string
) {
  const map = new Map<string, Map<number, number>>();
  const addDelta = (dateKey: string, itemId: number, delta: number) => {
    if (!map.has(dateKey)) map.set(dateKey, new Map());
    const bucket = map.get(dateKey);
    if (!bucket) return;
    bucket.set(itemId, (bucket.get(itemId) ?? 0) + delta);
  };

  txs.forEach((tx) => {
    if (tx.is_split_parent) return;
    let dateKey = toTxDateKey(tx.transaction_date);
    if (!dateKey) return;
    if (tx.source === "AUTO_ITEM_OPENING" || tx.source === "AUTO_ITEM_CLOSING") {
      return;
    }
    const actual = isActualDashboardTransaction(tx);
    const planned = isOpenPlannedTransaction(tx);
    if (kind === "actual" && !actual) return;
    if (kind === "planned" && !planned) return;
    if (kind === "both" && !isDashboardTxIncluded(tx, includePlan)) return;

    // FIN-242: просроченный открытый план уменьшает остаток с сегодняшнего дня,
    // а не задним числом — историческая часть графика остаётся фактической.
    if (planned && todayKey) {
      dateKey = resolveOpenPlanBalanceDateKey(dateKey, todayKey);
    }

    const primarySelected = selectedIds.has(tx.primary_item_id);
    const counterSelected = tx.counterparty_item_id
      ? selectedIds.has(tx.counterparty_item_id)
      : false;
    if (!primarySelected && !counterSelected) return;

    if (primarySelected) {
      let delta = 0;
      if (tx.direction === "INCOME") delta = tx.amount;
      if (tx.direction === "EXPENSE") delta = -tx.amount;
      if (tx.direction === "TRANSFER") {
        const itemKind = itemKindById.get(tx.primary_item_id) ?? "ASSET";
        const { primary } = transferAmounts(tx, itemTypeById);
        delta = transferDelta(itemKind, true, primary);
      }
      addDelta(dateKey, tx.primary_item_id, delta);
    }

    if (counterSelected && tx.direction === "TRANSFER" && tx.counterparty_item_id) {
      const itemKind = itemKindById.get(tx.counterparty_item_id) ?? "ASSET";
      const { counter } = transferAmounts(tx, itemTypeById);
      const delta = transferDelta(itemKind, false, counter);
      addDelta(dateKey, tx.counterparty_item_id, delta);
    }
  });

  return map;
}

function upperBoundDate(dates: string[], key: string) {
  let lo = 0;
  let hi = dates.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function buildDeltaPrefix(deltas: Map<string, Map<number, number>>, itemIds: number[]) {
  const dates = Array.from(deltas.keys()).sort();
  const prefix = new Map<number, number[]>();
  itemIds.forEach((itemId) => {
    const sums = new Array<number>(dates.length + 1);
    sums[0] = 0;
    for (let i = 0; i < dates.length; i += 1) {
      sums[i + 1] = sums[i] + (deltas.get(dates[i])?.get(itemId) ?? 0);
    }
    prefix.set(itemId, sums);
  });
  return { dates, prefix };
}

function sumDeltaRange(
  built: { dates: string[]; prefix: Map<number, number[]> },
  itemId: number,
  afterKey: string,
  throughKey: string
) {
  if (afterKey >= throughKey) return 0;
  const sums = built.prefix.get(itemId);
  if (!sums) return 0;
  const hi = upperBoundDate(built.dates, throughKey);
  const lo = upperBoundDate(built.dates, afterKey);
  return sums[hi] - sums[lo];
}

const TODAY_PLANNED_VISIBLE = 3;

type PlannedPaymentRow = {
  id: number;
  label: string;
  categoryName: string | null;
  categoryId: number | null;
  amountCents: number;
  currency: string;
  direction: TransactionOut["direction"];
};

function paymentCountLabel(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? "платёж"
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? "платежа"
        : "платежей";
  return `${count} ${word}`;
}

function amountTone(direction: TransactionOut["direction"]): CurrencyChipTone {
  if (direction === "INCOME") return "income";
  if (direction === "TRANSFER") return "transfer";
  return "expense";
}

function PlannedPaymentRowsList({
  rows,
  hiddenCount,
  categoryLookup,
}: {
  rows: PlannedPaymentRow[];
  hiddenCount: number;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
}) {
  return (
    <span className="flex flex-col gap-3">
      {rows.map((row) => (
        <span key={row.id} className="flex items-center gap-3">
          <span className="grid size-7 shrink-0 place-items-center">
            {row.direction === "TRANSFER" ? (
              <Image
                src={transferIconPath("png")!}
                alt=""
                width={28}
                height={28}
                unoptimized
                className="size-7 rounded-[6px] object-contain"
                aria-hidden
              />
            ) : (
              <CategoryIconImage
                categoryId={row.categoryId}
                categoryLookup={categoryLookup}
                apiBase={API_BASE}
                size={28}
                className="size-7 rounded-[6px] object-contain"
                fallbackIconColor={ACCENT}
              />
            )}
          </span>
          <span className="min-w-0 flex-1">
            {row.categoryName ? (
              <>
                <span className="block truncate text-sm font-semibold leading-4 text-white/85">
                  {row.categoryName}
                </span>
                <span className="block truncate text-sm leading-4 text-white/55">
                  {row.label}
                </span>
              </>
            ) : (
              <span className="block truncate text-sm font-semibold leading-4 text-white/85">
                {row.label}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <span
              className="text-base font-medium leading-[18px] tabular-nums"
              style={{
                color:
                  row.direction === "INCOME"
                    ? GREEN
                    : row.direction === "TRANSFER"
                      ? ACTIVE_TEXT_DARK
                      : RED,
              }}
            >
              {formatAmount(row.amountCents)}
            </span>
            <CurrencyChip code={row.currency} tone={amountTone(row.direction)} />
          </span>
        </span>
      ))}
      {hiddenCount > 0 ? (
        <span className="text-sm font-medium leading-4 text-white/70">Посмотреть все</span>
      ) : null}
    </span>
  );
}

function PlannedPaymentPlateSkeleton({
  headerClassName,
  bodyFill,
}: {
  headerClassName: string;
  bodyFill: string;
}) {
  return (
    <div className="overflow-hidden rounded-[10px]" aria-hidden>
      <div className={cn(headerClassName, "flex items-center gap-3 px-6 py-3")}>
        <MobileNumberSkeleton className="size-7 shrink-0 rounded-[6px]" />
        <MobileNumberSkeleton className="h-5 flex-1 max-w-[140px]" />
        <MobileNumberSkeleton className="ml-auto h-4 w-16 shrink-0" />
      </div>
      <div className="flex flex-col gap-3 px-6 py-[18px]" style={{ backgroundColor: bodyFill }}>
        <div className="flex items-center gap-3">
          <MobileNumberSkeleton className="size-7 shrink-0 rounded-[6px]" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <MobileNumberSkeleton className="h-3.5 w-28" />
            <MobileNumberSkeleton className="h-4 w-36" />
          </div>
          <MobileNumberSkeleton className="h-4 w-16 shrink-0" />
        </div>
      </div>
    </div>
  );
}

function PlannedPaymentsWidget({
  loading,
  todayRows,
  todayTotal,
  overdueRows,
  overdueCount,
  categoryLookup,
}: {
  loading: boolean;
  todayRows: PlannedPaymentRow[];
  todayTotal: number;
  overdueRows: PlannedPaymentRow[];
  overdueCount: number;
  categoryLookup: ReturnType<typeof buildCategoryLookup>;
}) {
  const hiddenToday = Math.max(todayTotal - todayRows.length, 0);
  const hiddenOverdue = Math.max(overdueCount - overdueRows.length, 0);
  const showToday = !loading && todayTotal > 0;
  const showOverdue = !loading && overdueCount > 0;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Image
          src="/images/transaction-type/planned.png"
          width={44}
          height={44}
          className="size-11 shrink-0 object-contain"
          alt=""
          draggable={false}
          unoptimized
        />
        <WidgetDragHandle id="payments" className="min-w-0 flex-1">
          <h2 className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
            Платежи
          </h2>
        </WidgetDragHandle>
      </div>

      {loading ? (
        <>
          <PlannedPaymentPlateSkeleton
            headerClassName="asset-plan-nav-shimmer"
            bodyFill={ORANGE_FILL}
          />
          <PlannedPaymentPlateSkeleton
            headerClassName="asset-overdue-nav-shimmer"
            bodyFill={OVERDUE_FILL}
          />
        </>
      ) : null}

      {showToday ? (
        <MobileCardPress className="overflow-hidden rounded-[10px]">
          <Link
            href="/transactions?preset=today-planned"
            className="flex flex-col overflow-hidden"
            aria-label="Плановые транзакции на сегодня"
          >
            <span className="asset-plan-nav-shimmer flex items-center gap-3 px-6 py-3">
              <Image
                src={transactionTypeIconPath("PLANNED")}
                alt=""
                width={28}
                height={28}
                unoptimized
                className="size-7 shrink-0 object-contain"
                aria-hidden
              />
              <span
                className="min-w-0 flex-1 truncate text-lg font-medium"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                На сегодня
              </span>
              <span className="shrink-0 text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                {paymentCountLabel(todayTotal)}
              </span>
            </span>
            <span
              className="flex flex-col gap-3 px-6 py-[18px]"
              style={{ backgroundColor: ORANGE_FILL }}
            >
              <PlannedPaymentRowsList
                rows={todayRows}
                hiddenCount={hiddenToday}
                categoryLookup={categoryLookup}
              />
            </span>
          </Link>
        </MobileCardPress>
      ) : null}

      {showOverdue ? (
        <MobileCardPress className="overflow-hidden rounded-[10px]">
          <Link
            href="/transactions?preset=overdue-planned"
            className="flex flex-col overflow-hidden"
            aria-label="Просроченные транзакции"
          >
            <span className="asset-overdue-nav-shimmer flex items-center gap-3 px-6 py-3">
              <Image
                src="/images/assistant-prompts/scheduled.png"
                alt=""
                width={28}
                height={28}
                unoptimized
                className="size-7 shrink-0 object-contain"
                aria-hidden
              />
              <span
                className="min-w-0 flex-1 truncate text-lg font-medium"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                Просроченные
              </span>
              <span className="shrink-0 text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                {paymentCountLabel(overdueCount)}
              </span>
            </span>
            <span
              className="flex flex-col gap-3 px-6 py-[18px]"
              style={{ backgroundColor: OVERDUE_FILL }}
            >
              <PlannedPaymentRowsList
                rows={overdueRows}
                hiddenCount={hiddenOverdue}
                categoryLookup={categoryLookup}
              />
            </span>
          </Link>
        </MobileCardPress>
      ) : null}

      {!loading && todayTotal === 0 && overdueCount === 0 ? (
        <p className="py-2 text-sm leading-4 text-white/55">Платежей пока нет</p>
      ) : null}
    </section>
  );
}

export default function DashboardPage() {
  const { isDesktop } = useSidebar();
  const { timezone: displayTimezone } = useDisplayTimezone();
  const { data: session } = useSession();
  const { accountingStartDate } = useAccountingStart();
  const [items, setItems] = useState<ItemOut[]>([]);
  const [txs, setTxs] = useState<TransactionOut[]>([]);
  const [txsLoaded, setTxsLoaded] = useState(false);
  const [txWindowStartKey, setTxWindowStartKey] = useState<string | null>(null);
  const [plannedDueSummary, setPlannedDueSummary] =
    useState<PlannedDueSummaryOut | null>(null);
  const [plannedDueLoaded, setPlannedDueLoaded] = useState(false);
  const [periodCashflow, setPeriodCashflow] = useState<DashboardCashflowOut | null>(null);
  const [comparisonCashflow, setComparisonCashflow] = useState<DashboardCashflowOut | null>(null);
  const [cashflowLoading, setCashflowLoading] = useState(true);
  const [comparisonReady, setComparisonReady] = useState(false);
  const [budgets, setBudgets] = useState<BudgetOut[]>([]);
  const [budgetProgress, setBudgetProgress] = useState<BudgetProgress[]>([]);
  const [budgetsProgressLoading, setBudgetsProgressLoading] = useState(true);
  const [aiBriefText, setAiBriefText] = useState<string | null>(null);
  const [aiBriefLoading, setAiBriefLoading] = useState(false);
  const [advisorNonce, setAdvisorNonce] = useState(0);
  const [advisorRobotEyesClosed, setAdvisorRobotEyesClosed] = useState(false);
  const advisorRobotBlinkTimersRef = useRef<number[]>([]);
  const previousAdvisorTipsRef = useRef<string[]>([]);
  const advisorRequestIdRef = useRef(0);
  const advisorLoadingStartedAtRef = useRef(0);
  const [fxRates, setFxRates] = useState<FxRateOut[]>([]);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>(
    {}
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [incomeHover, setIncomeHover] = useState<CategorySegment | null>(null);
  const [expenseHover, setExpenseHover] = useState<CategorySegment | null>(null);
  const [mobileDetail, setMobileDetail] = useState<"structure" | null>(null);
  const [mobileDetailExpanded, setMobileDetailExpanded] = useState(false);
  /** Слои сумм только для виджета «Доходы и расходы». */
  const [cashflowLayers, setCashflowLayers] = useState<DashboardLayers>(
    DEFAULT_DASHBOARD_LAYERS
  );
  const [cashflowFilterOpen, setCashflowFilterOpen] = useState(false);
  const [budgetFilterOpen, setBudgetFilterOpen] = useState(false);
  const [budgetPeriodFilter, setBudgetPeriodFilter] = useState<Set<BudgetPeriodFilter>>(
    () => new Set<BudgetPeriodFilter>(DEFAULT_BUDGET_PERIOD_FILTERS)
  );
  /** Проекцию dailyRows всегда считаем с плановыми — нужна для слоя planned. */
  const showPlan = true;
  const [cashflowExpanded, setCashflowExpanded] = useState({
    income: false,
    expense: false,
  });
  const [excludedCashflowLabels, setExcludedCashflowLabels] = useState<{
    income: Record<string, boolean>;
    expense: Record<string, boolean>;
  }>({ income: {}, expense: {} });
  const [periodStartKey, setPeriodStartKey] = useState(
    () => getMonthRangeKeysForDateKey(todayDateKey(displayTimezone)).startKey
  );
  const [periodEndKey, setPeriodEndKey] = useState(
    () => getMonthRangeKeysForDateKey(todayDateKey(displayTimezone)).endKey
  );
  const [periodDialogOpen, setPeriodDialogOpen] = useState(false);
  const [forecastDateKey, setForecastDateKey] = useState(
    () => getMonthRangeKeysForDateKey(todayDateKey(displayTimezone)).endKey
  );
  const [forecastDialogOpen, setForecastDialogOpen] = useState(false);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const [chartSize, setChartSize] = useState({ width: 240, height: 128 });
  const now = new Date();
  // «Сегодня» — по выбранному поясу отображения (сутки 00:00–24:00).
  const todayKey = todayDateKey(displayTimezone);
  const calendarMonthStartKey = `${todayKey.slice(0, 7)}-01`;
  const calendarYearStartKey = `${todayKey.slice(0, 4)}-01-01`;
  // Базовая точка — конец предыдущего дня, чтобы учитывать операции 1-го числа.
  const calendarMonthBaselineKey = toDateKey(
    addDays(parseDateKey(calendarMonthStartKey), -1)
  );
  const calendarYearBaselineKey = toDateKey(
    addDays(parseDateKey(calendarYearStartKey), -1)
  );
  const currentMonthRange = getMonthRangeKeysForDateKey(todayKey);
  const isCurrentMonthPeriod =
    periodStartKey === currentMonthRange.startKey &&
    periodEndKey === currentMonthRange.endKey;
  const periodLabel = formatDashboardPeriodLabel(periodStartKey, periodEndKey);
  const rangeStartKey = periodStartKey;
  const rangeEndKey =
    periodEndKey >= forecastDateKey ? periodEndKey : forecastDateKey;
  const forecastDateLabel = formatForecastDateLabel(forecastDateKey);
  const previousMonthRange = getPreviousMonthRange(now);
  const previousMonthEndKey = toDateKey(previousMonthRange.end);
  const priorMonthRange = getPreviousMonthRange(previousMonthRange.start);
  const priorMonthStartKey = toDateKey(priorMonthRange.start);
  const priorMonthEndKey = toDateKey(priorMonthRange.end);
  const twelveMonthStartKey = toDateKey(addMonths(previousMonthRange.start, -11));
  const twelveMonthEndKey = previousMonthEndKey;
  const feedStartKey = useMemo(() => {
    const keys = [periodStartKey, twelveMonthStartKey, priorMonthStartKey];
    budgets.forEach((budget) => {
      if (budget.deleted_at) return;
      const range = getBudgetRange(budget, new Date());
      if (range?.startKey) keys.push(range.startKey);
    });
    return keys.filter(Boolean).sort()[0] ?? periodStartKey;
  }, [budgets, periodStartKey, priorMonthStartKey, twelveMonthStartKey]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    setError(null);
    setTxs([]);
    setTxsLoaded(false);
    setTxWindowStartKey(null);

    Promise.all([
      fetchItems({ includeArchived: true }),
      fetchFxRates().catch(() => [] as FxRateOut[]),
      fetchCategories({ includeArchived: false }),
      fetchBudgets(),
    ])
      .then(([itemsData, fxRatesData, categoriesData, budgetsData]) => {
        if (!active) return;
        setItems(itemsData);
        setFxRates(fxRatesData);
        setCategoryNodes(categoriesData);
        setBudgets(budgetsData);
      })
      .catch((e: any) => {
        if (!active) return;
        setError(e?.message ?? "Не удалось загрузить данные");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!session || loading || !feedStartKey) return;
    if (txWindowStartKey && feedStartKey >= txWindowStartKey) return;
    let active = true;
    setTxsLoaded(false);
    fetchDashboardTransactions(feedStartKey)
      .then((txData) => {
        if (!active) return;
        setTxs(txData);
        setTxWindowStartKey(feedStartKey);
      })
      .catch((e: any) => {
        if (!active) return;
        setError((prev) => prev ?? (e?.message ?? "Не удалось загрузить операции"));
      })
      .finally(() => {
        if (active) setTxsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [session, feedStartKey, txWindowStartKey, loading]);

  useEffect(() => {
    if (!session || !periodStartKey || !periodEndKey) return;
    let active = true;
    setCashflowLoading(true);
    fetchDashboardCashflow(periodStartKey, periodEndKey, false)
      .then((data) => {
        if (active) setPeriodCashflow(data);
      })
      .catch((e: any) => {
        if (!active) return;
        setPeriodCashflow(null);
        setError((prev) => prev ?? (e?.message ?? "Не удалось загрузить доходы и расходы"));
      })
      .finally(() => {
        if (active) setCashflowLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, periodStartKey, periodEndKey]);

  useEffect(() => {
    if (!session || !twelveMonthStartKey || !twelveMonthEndKey) return;
    let active = true;
    setComparisonReady(false);
    fetchDashboardCashflow(twelveMonthStartKey, twelveMonthEndKey, true)
      .then((data) => {
        if (active) setComparisonCashflow(data);
      })
      .catch(() => {
        if (active) setComparisonCashflow(null);
      })
      .finally(() => {
        if (active) setComparisonReady(true);
      });
    return () => {
      active = false;
    };
  }, [session, twelveMonthStartKey, twelveMonthEndKey]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setBudgetsProgressLoading(true);
    fetchBudgetProgress()
      .then((data) => {
        if (active) setBudgetProgress(data);
      })
      .catch(() => {
        if (active) setBudgetProgress([]);
      })
      .finally(() => {
        if (active) setBudgetsProgressLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  const rateByCode = useMemo(() => {
    const map: Record<string, number> = { RUB: 1 };
    fxRates.forEach((rate) => {
      map[rate.char_code] = rate.rate;
    });
    return map;
  }, [fxRates]);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );
  const paymentsTodayKey = todayDateKey(displayTimezone);

  // Виджет плановых не ждёт полный dashboard-feed — отдельный лёгкий запрос.
  useEffect(() => {
    if (!session) return;
    let active = true;
    setPlannedDueLoaded(false);
    fetchPlannedDueSummary({
      limit: TODAY_PLANNED_VISIBLE,
      today: paymentsTodayKey,
      displayTimezone,
    })
      .then((data) => {
        if (active) setPlannedDueSummary(data);
      })
      .catch(() => {
        if (active) setPlannedDueSummary(null);
      })
      .finally(() => {
        if (active) setPlannedDueLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [session, paymentsTodayKey, displayTimezone]);

  const plannedPayments = useMemo(() => {
    const toRow = (item: PlannedDueItemOut): PlannedPaymentRow => {
      const path = item.category_id
        ? categoryLookup.idToPath.get(item.category_id)
        : undefined;
      const categoryName = path?.[path.length - 1]?.trim() || null;
      const comment = item.comment?.trim();
      const fallbackLabel =
        item.direction === "TRANSFER"
          ? "Перевод"
          : item.direction === "INCOME"
            ? "Поступление"
            : "Платёж";
      const label = comment || categoryName || fallbackLabel;
      return {
        id: item.id,
        label,
        categoryName: categoryName && categoryName !== label ? categoryName : null,
        categoryId: item.category_id,
        amountCents: Math.abs(item.amount_primary_minor),
        currency: (item.currency_code || "RUB").toUpperCase(),
        direction: item.direction,
      };
    };
    if (!plannedDueSummary) {
      return {
        todayRows: [] as PlannedPaymentRow[],
        todayTotal: 0,
        overdueRows: [] as PlannedPaymentRow[],
        overdueCount: 0,
      };
    }
    return {
      todayRows: plannedDueSummary.today.map(toRow),
      todayTotal: plannedDueSummary.today_total,
      overdueRows: plannedDueSummary.overdue.map(toRow),
      overdueCount: plannedDueSummary.overdue_total,
    };
  }, [categoryLookup, plannedDueSummary]);
  const topLevelIconByLabel = useMemo(() => {
    const map = new Map<string, CategoryIcon>();
    categoryNodes.forEach((node) => {
      const label = node.name?.trim();
      if (!label) return;
      const iconName = node.icon_name?.trim();
      if (!iconName) return;
      const Icon = CATEGORY_ICON_BY_NAME[iconName];
      if (!Icon) return;
      map.set(label, Icon);
    });
    return map;
  }, [categoryNodes]);

  const activeBudgets = useMemo(
    () => budgets.filter((budget) => !budget.deleted_at),
    [budgets]
  );

  const filteredBudgets = useMemo(() => {
    const showCustom =
      budgetPeriodFilter.size === ALL_BUDGET_PERIOD_FILTERS.size;
    return activeBudgets.filter((budget) => {
      if (budget.period === "CUSTOM") return showCustom;
      return budgetPeriodFilter.has(budget.period as BudgetPeriodFilter);
    });
  }, [activeBudgets, budgetPeriodFilter]);

  const budgetSummaryById = useMemo(() => {
    const progressById = new Map(budgetProgress.map((row) => [row.goal_id, row.rub_cents]));
    const now = new Date();
    const map = new Map<
      number,
      { amount: number; progress: number; rangeLabel: string; endLabel: string }
    >();
    activeBudgets.forEach((budget) => {
      const range = getBudgetRange(budget, now);
      const amount = progressById.get(budget.id) ?? 0;
      const progress =
        budget.amount > 0
          ? amount / budget.amount
          : amount > 0
            ? Number.POSITIVE_INFINITY
            : 0;
      map.set(budget.id, {
        amount,
        progress,
        rangeLabel: range?.rangeLabel ?? "",
        endLabel: range ? `до ${formatForecastDateLabel(range.endKey)}` : "",
      });
    });
    return map;
  }, [activeBudgets, budgetProgress]);

  const filteredBudgetsTotal = useMemo(() => {
    let spent = 0;
    let planned = 0;
    let incomeCount = 0;
    let expenseCount = 0;
    for (const budget of filteredBudgets) {
      spent += budgetSummaryById.get(budget.id)?.amount ?? 0;
      planned += budget.amount;
      if (categoryLookup.idToScope?.get(budget.category_id) === "INCOME") {
        incomeCount += 1;
      } else {
        expenseCount += 1;
      }
    }
    const progress =
      planned > 0
        ? spent / planned
        : spent > 0
          ? Number.POSITIVE_INFINITY
          : 0;
    return {
      spent,
      planned,
      progress,
      isIncome: expenseCount === 0 && incomeCount > 0,
    };
  }, [filteredBudgets, budgetSummaryById, categoryLookup.idToScope]);

  const budgetLayerInputs = useMemo((): BudgetLayerInput[] => {
    const progressById = new Map(budgetProgress.map((row) => [row.goal_id, row.rub_cents]));
    const now = new Date();
    return activeBudgets.map((budget) => {
      const range = getBudgetRange(budget, now);
      const scope = categoryLookup.idToScope?.get(budget.category_id);
      const direction: "INCOME" | "EXPENSE" = scope === "INCOME" ? "INCOME" : "EXPENSE";
      return {
        id: budget.id,
        amount: budget.amount,
        factRubCents: progressById.get(budget.id) ?? 0,
        topLevelLabel: resolveTopLevelLabel(budget.category_id, categoryLookup),
        direction,
        // Только точное совпадение периода: год ≠ месяц, месяц ≠ неделя.
        overlapsDashboardPeriod: range
          ? rangesExactlyMatch(
              range.startKey,
              range.endKey,
              periodStartKey,
              periodEndKey
            )
          : false,
      };
    });
  }, [activeBudgets, budgetProgress, categoryLookup, periodEndKey, periodStartKey]);

  useEffect(() => {
    if (fxRates.length === 0) return;
    setFxRatesByDate((prev) => {
      if (prev[todayKey]) return prev;
      return { ...prev, [todayKey]: fxRates };
    });
  }, [fxRates, todayKey]);

  /** Основная стоимость в рублях (копейках) для итогов по primary_value_kind. */
  function getPrimaryValueRubCents(item: ItemOut): number | null {
    const rate = rateByCode[item.currency_code];
    if (!rate) return null;
    const amount = Math.abs(getItemPrimaryValueCents(item)) / 100;
    return Math.round(amount * rate * 100);
  }

  const activeItems = useMemo(
    () =>
      items.filter(
        (item) =>
          !item.archived_at &&
          !item.closed_at &&
          !(item.type_code === "bank_card" && item.card_account_id)
      ),
    [items]
  );
  const resolveItemEffectiveKind = useCallback(
    (item: ItemOut, balanceCents?: number) =>
      getEffectiveItemKind(item, balanceCents ?? item.current_value_rub),
    []
  );

  const cashItems = useMemo(
    () =>
      activeItems.filter(
        (x) =>
          resolveItemEffectiveKind(x) === "ASSET" && CASH_TYPES.includes(x.type_code)
      ),
    [activeItems, resolveItemEffectiveKind]
  );

  const financialInstrumentsItems = useMemo(
    () =>
      activeItems.filter(
        (x) =>
          resolveItemEffectiveKind(x) === "ASSET" &&
          FINANCIAL_INSTRUMENTS_TYPES.includes(x.type_code)
      ),
    [activeItems, resolveItemEffectiveKind]
  );

  const propertyItems = useMemo(
    () =>
      activeItems.filter(
        (x) =>
          resolveItemEffectiveKind(x) === "ASSET" && PROPERTY_TYPES.includes(x.type_code)
      ),
    [activeItems, resolveItemEffectiveKind]
  );

  const otherAssetItems = useMemo(
    () =>
      activeItems.filter(
        (x) =>
          resolveItemEffectiveKind(x) === "ASSET" && OTHER_ASSET_TYPES.includes(x.type_code)
      ),
    [activeItems, resolveItemEffectiveKind]
  );

  const liabilityItems = useMemo(
    () => activeItems.filter((x) => resolveItemEffectiveKind(x) === "LIABILITY"),
    [activeItems, resolveItemEffectiveKind]
  );

  const cashTotal = useMemo(
    () => cashItems.reduce((sum, x) => sum + (getPrimaryValueRubCents(x) ?? 0), 0),
    [cashItems, rateByCode]
  );

  const financialInstrumentsTotal = useMemo(
    () =>
      financialInstrumentsItems.reduce(
        (sum, x) => sum + (getPrimaryValueRubCents(x) ?? 0),
        0
      ),
    [financialInstrumentsItems, rateByCode]
  );

  const propertyTotal = useMemo(
    () => propertyItems.reduce((sum, x) => sum + (getPrimaryValueRubCents(x) ?? 0), 0),
    [propertyItems, rateByCode]
  );

  const otherAssetTotal = useMemo(
    () => otherAssetItems.reduce((sum, x) => sum + (getPrimaryValueRubCents(x) ?? 0), 0),
    [otherAssetItems, rateByCode]
  );

  const incomePlannedMaps = useMemo(
    () => plannedMapsByLabel(periodCashflow?.income),
    [periodCashflow]
  );

  const expensePlannedMaps = useMemo(
    () => plannedMapsByLabel(periodCashflow?.expense),
    [periodCashflow]
  );

  const incomeBudgetGaps = useMemo(
    () =>
      buildBudgetGapsByLabel({
        budgets: budgetLayerInputs.filter((b) => b.direction === "INCOME"),
        plannedByLabel: incomePlannedMaps.planned,
        overdueByLabel: incomePlannedMaps.overdue,
        layers: cashflowLayers,
      }),
    [budgetLayerInputs, cashflowLayers, incomePlannedMaps]
  );

  const expenseBudgetGaps = useMemo(
    () =>
      buildBudgetGapsByLabel({
        budgets: budgetLayerInputs.filter((b) => b.direction === "EXPENSE"),
        plannedByLabel: expensePlannedMaps.planned,
        overdueByLabel: expensePlannedMaps.overdue,
        layers: cashflowLayers,
      }),
    [budgetLayerInputs, cashflowLayers, expensePlannedMaps]
  );

  const incomeBreakdown = useMemo(
    () =>
      collapseCategoryRows(
        categoryRows(
          periodCashflow?.income,
          cashflowLayers.budgets ? incomeBudgetGaps.gapByLabel : undefined
        ),
        CATEGORY_BREAKDOWN_LIMIT
      ),
    [incomeBudgetGaps.gapByLabel, cashflowLayers.budgets, periodCashflow]
  );

  const expenseBreakdown = useMemo(
    () =>
      collapseCategoryRows(
        categoryRows(
          periodCashflow?.expense,
          cashflowLayers.budgets ? expenseBudgetGaps.gapByLabel : undefined
        ),
        CATEGORY_BREAKDOWN_LIMIT
      ),
    [expenseBudgetGaps.gapByLabel, cashflowLayers.budgets, periodCashflow]
  );

  const incomeCashflow = useMemo(() => {
    const total = periodCashflow?.income.total_rub_cents ?? 0;
    return {
      actual: total,
      planned: 0,
      overdueMonth: 0,
      overduePrev: 0,
      total,
      segments:
        total > 0
          ? [
              {
                key: "actual" as const,
                label: CASHFLOW_LABELS.actual,
                value: total,
                color: INCOME_SEGMENT_COLORS.actual,
              },
            ]
          : [],
    };
  }, [periodCashflow]);

  const expenseCashflow = useMemo(() => {
    const total = periodCashflow?.expense.total_rub_cents ?? 0;
    return {
      actual: total,
      planned: 0,
      overdueMonth: 0,
      overduePrev: 0,
      total,
      segments:
        total > 0
          ? [
              {
                key: "actual" as const,
                label: CASHFLOW_LABELS.actual,
                value: total,
                color: EXPENSE_SEGMENT_COLORS.actual,
              },
            ]
          : [],
    };
  }, [periodCashflow]);

  const displayIncomeCashflow = incomeCashflow;
  const displayExpenseCashflow = expenseCashflow;

  const incomeBucketGroups = useMemo<CashflowBucketGroup[]>(() => {
    const categories = categoryRows(
      periodCashflow?.income,
      cashflowLayers.budgets ? incomeBudgetGaps.gapByLabel : undefined
    );
    return [
      {
        key: "actual",
        label: CASHFLOW_LABELS.actual,
        color: INCOME_SEGMENT_COLORS.actual,
        total: periodCashflow?.income.total_rub_cents ?? 0,
        categories,
      },
    ];
  }, [incomeBudgetGaps.gapByLabel, cashflowLayers.budgets, periodCashflow]);

  const expenseBucketGroups = useMemo<CashflowBucketGroup[]>(() => {
    const categories = categoryRows(
      periodCashflow?.expense,
      cashflowLayers.budgets ? expenseBudgetGaps.gapByLabel : undefined
    );
    return [
      {
        key: "actual",
        label: CASHFLOW_LABELS.actual,
        color: EXPENSE_SEGMENT_COLORS.actual,
        total: periodCashflow?.expense.total_rub_cents ?? 0,
        categories,
      },
    ];
  }, [expenseBudgetGaps.gapByLabel, cashflowLayers.budgets, periodCashflow]);

  const toggleCashflowExpand = useCallback((direction: "income" | "expense") => {
    setCashflowExpanded((prev) => ({ ...prev, [direction]: !prev[direction] }));
  }, []);

  const toggleExcludedCashflowCategory = useCallback(
    (direction: "income" | "expense", label: string) => {
      setExcludedCashflowLabels((prev) => ({
        ...prev,
        [direction]: {
          ...prev[direction],
          [label]: !prev[direction][label],
        },
      }));
    },
    []
  );

  const cashflowFilterSelectedKeys = useMemo(
    () =>
      new Set<string>(
        (Object.keys(DEFAULT_DASHBOARD_LAYERS) as (keyof DashboardLayers)[]).filter(
          (key) => cashflowLayers[key]
        )
      ),
    [cashflowLayers]
  );
  const cashflowFilterActive = useMemo(
    () =>
      (Object.keys(DEFAULT_DASHBOARD_LAYERS) as (keyof DashboardLayers)[]).some(
        (key) => DEFAULT_DASHBOARD_LAYERS[key] !== cashflowLayers[key]
      ),
    [cashflowLayers]
  );
  const toggleCashflowFilterKey = useCallback((key: string) => {
    setCashflowLayers((prev) =>
      toggleDashboardLayer(prev, key as keyof DashboardLayers)
    );
  }, []);

  const budgetFilterSelectedKeys = useMemo(
    () => new Set<string>(Array.from(budgetPeriodFilter)),
    [budgetPeriodFilter]
  );
  const budgetFilterActive = useMemo(
    () =>
      budgetPeriodFilter.size !== DEFAULT_BUDGET_PERIOD_FILTERS.size ||
      Array.from(DEFAULT_BUDGET_PERIOD_FILTERS).some(
        (key) => !budgetPeriodFilter.has(key)
      ),
    [budgetPeriodFilter]
  );
  const toggleBudgetFilterKey = useCallback((key: string) => {
    setBudgetPeriodFilter((prev) =>
      toggleBudgetPeriodFilter(prev, key as BudgetPeriodFilter)
    );
  }, []);

  const incomeSegments = useMemo(
    () => buildCategorySegments(incomeBreakdown, 0),
    [incomeBreakdown]
  );

  const expenseSegments = useMemo(
    () => buildCategorySegments(expenseBreakdown, 2),
    [expenseBreakdown]
  );

  const priorMonthKey = priorMonthStartKey.slice(0, 7);

  const incomeTotalsCurrent = useMemo(
    () => categoryTotalMap(periodCashflow?.income),
    [periodCashflow]
  );

  const expenseTotalsCurrent = useMemo(
    () => categoryTotalMap(periodCashflow?.expense),
    [periodCashflow]
  );

  const incomeTotalsPrevMonth = useMemo(
    () => categoryMonthMap(comparisonCashflow?.income, priorMonthKey),
    [comparisonCashflow, priorMonthKey]
  );

  const expenseTotalsPrevMonth = useMemo(
    () => categoryMonthMap(comparisonCashflow?.expense, priorMonthKey),
    [comparisonCashflow, priorMonthKey]
  );

  const incomeMonthlyTotals = useMemo(
    () => categoryMonthlyMap(comparisonCashflow?.income),
    [comparisonCashflow]
  );

  const expenseMonthlyTotals = useMemo(
    () => categoryMonthlyMap(comparisonCashflow?.expense),
    [comparisonCashflow]
  );

  const incomePrevMonthTotal = useMemo(
    () => sumMapValues(incomeTotalsPrevMonth),
    [incomeTotalsPrevMonth]
  );

  const expensePrevMonthTotal = useMemo(
    () => sumMapValues(expenseTotalsPrevMonth),
    [expenseTotalsPrevMonth]
  );

  const incomeLegendRows = useMemo<LegendRow[]>(() => {
    if (incomeSegments.length === 0) return [];
    const visibleLabels = incomeSegments
      .map((segment) => segment.label)
      .filter((label) => label !== OTHER_LABEL);
    const otherLabels = Array.from(incomeTotalsCurrent.keys()).filter(
      (label) => !visibleLabels.includes(label)
    );
    const prevTopSum = visibleLabels.reduce(
      (sum, label) => sum + (incomeTotalsPrevMonth.get(label) ?? 0),
      0
    );
    const otherPrevValue = Math.max(incomePrevMonthTotal - prevTopSum, 0);
    const otherMonthlyTotals = buildOtherMonthlyTotals(
      incomeMonthlyTotals,
      otherLabels
    );
    const otherAvgValue = averageMonthlyTotal(otherMonthlyTotals);
    const emptyMonthly = new Map<string, number>();

    return incomeSegments.map((segment) => {
      const isOther = segment.label === OTHER_LABEL;
      const prevValue = !comparisonReady
        ? null
        : isOther
          ? otherPrevValue
          : incomeTotalsPrevMonth.get(segment.label) ?? 0;
      const avgValue = !comparisonReady
        ? null
        : isOther
          ? otherAvgValue
          : averageMonthlyTotal(incomeMonthlyTotals.get(segment.label) ?? emptyMonthly);
      return {
        ...segment,
        prevDelta: calcPercentChange(segment.value, prevValue),
        avgDelta: calcPercentChange(segment.value, avgValue),
      };
    });
  }, [
    incomeSegments,
    incomeTotalsCurrent,
    incomeMonthlyTotals,
    incomeTotalsPrevMonth,
    incomePrevMonthTotal,
    comparisonReady,
  ]);

  const expenseLegendRows = useMemo<LegendRow[]>(() => {
    if (expenseSegments.length === 0) return [];
    const visibleLabels = expenseSegments
      .map((segment) => segment.label)
      .filter((label) => label !== OTHER_LABEL);
    const otherLabels = Array.from(expenseTotalsCurrent.keys()).filter(
      (label) => !visibleLabels.includes(label)
    );
    const prevTopSum = visibleLabels.reduce(
      (sum, label) => sum + (expenseTotalsPrevMonth.get(label) ?? 0),
      0
    );
    const otherPrevValue = Math.max(expensePrevMonthTotal - prevTopSum, 0);
    const otherMonthlyTotals = buildOtherMonthlyTotals(
      expenseMonthlyTotals,
      otherLabels
    );
    const otherAvgValue = averageMonthlyTotal(otherMonthlyTotals);
    const emptyMonthly = new Map<string, number>();

    return expenseSegments.map((segment) => {
      const isOther = segment.label === OTHER_LABEL;
      const prevValue = !comparisonReady
        ? null
        : isOther
          ? otherPrevValue
          : expenseTotalsPrevMonth.get(segment.label) ?? 0;
      const avgValue = !comparisonReady
        ? null
        : isOther
          ? otherAvgValue
          : averageMonthlyTotal(expenseMonthlyTotals.get(segment.label) ?? emptyMonthly);
      return {
        ...segment,
        prevDelta: calcPercentChange(segment.value, prevValue),
        avgDelta: calcPercentChange(segment.value, avgValue),
      };
    });
  }, [
    expenseSegments,
    expenseTotalsCurrent,
    expenseMonthlyTotals,
    expenseTotalsPrevMonth,
    expensePrevMonthTotal,
    comparisonReady,
  ]);

  const resolveCategoryIcon = useCallback(
    (categoryId: number | null): CategoryIcon => {
      if (!categoryId) return CATEGORY_ICON_FALLBACK;
      const path = categoryLookup.idToPath.get(categoryId);
      if (!path || path.length === 0) return CATEGORY_ICON_FALLBACK;

      for (let depth = path.length; depth >= 1; depth -= 1) {
        const key = makeCategoryPathKey(...path.slice(0, depth));
        const targetId = categoryLookup.pathToId.get(key);
        if (!targetId) continue;
        const iconName = categoryLookup.idToIcon.get(targetId);
        if (!iconName) continue;
        const normalized = iconName.trim();
        if (!normalized) continue;
        const Icon = CATEGORY_ICON_BY_NAME[normalized];
        if (Icon) return Icon;
      }

      return CATEGORY_ICON_FALLBACK;
    },
    [categoryLookup.idToIcon, categoryLookup.idToPath, categoryLookup.pathToId]
  );


  const chartItems = useMemo(() => activeItems, [activeItems]);

  const dateKeys = useMemo(
    () => buildDateRange(rangeStartKey, rangeEndKey),
    [rangeEndKey, rangeStartKey]
  );

  const needsRates = useMemo(
    () => chartItems.some((item) => (item.currency_code || "RUB").toUpperCase() !== "RUB"),
    [chartItems]
  );

  const rateFetchKeys = useMemo(() => {
    if (!needsRates) return [];
    const pastKeys = dateKeys.filter((dateKey) => dateKey <= todayKey);
    const keys = [
      ...(pastKeys.length > 0 ? pastKeys : [todayKey]),
      calendarMonthBaselineKey,
      calendarYearBaselineKey,
    ].filter((dateKey) => dateKey <= todayKey);
    return Array.from(new Set(keys));
  }, [
    calendarMonthBaselineKey,
    calendarYearBaselineKey,
    dateKeys,
    needsRates,
    todayKey,
  ]);

  const latestRatesByCurrency = useMemo(() => {
    const latest = new Map<string, { dateKey: string; rate: number }>();
    Object.entries(fxRatesByDate).forEach(([dateKey, rates]) => {
      if (dateKey > todayKey) return;
      rates?.forEach((rate) => {
        const prev = latest.get(rate.char_code);
        if (!prev || dateKey > prev.dateKey) {
          latest.set(rate.char_code, { dateKey, rate: rate.rate });
        }
      });
    });
    return latest;
  }, [fxRatesByDate, todayKey]);

  useEffect(() => {
    if (!needsRates || rateFetchKeys.length === 0) return;

    const missingDates = rateFetchKeys.filter(
      (dateKey) => !fxRatesByDate[dateKey]
    );
    if (missingDates.length === 0) return;

    let cancelled = false;
    fetchFxRatesBatch(missingDates)
      .then((next) => {
        if (cancelled || Object.keys(next).length === 0) return;
        setFxRatesByDate((prev) => ({ ...prev, ...next }));
      })
      .catch(() => {
        if (cancelled) return;
      });

    return () => {
      cancelled = true;
    };
  }, [fxRatesByDate, needsRates, rateFetchKeys]);

  const { dailyRows, actualDeltas } = useMemo(() => {
    const emptyBalances = new Map<number, number>();
    if (!txsLoaded || !chartItems.length || !rangeStartKey || !rangeEndKey) {
      return {
        dailyRows: [] as DailyRow[],
        endBalancesByItemId: emptyBalances,
        actualDeltas: null,
      };
    }

    const selectedIds = new Set(chartItems.map((item) => item.id));
    const itemIds = chartItems.map((item) => item.id);
    const itemKindById = new Map(chartItems.map((item) => [item.id, item.kind]));
    const itemTypeById = new Map(items.map((item) => [item.id, item.type_code]));
    const itemStartKeyById = new Map(
      chartItems.map((item) => [item.id, getItemStartKey(item, accountingStartDate)])
    );
    const actualDeltas = buildDeltaPrefix(
      buildDeltasByDate(txs, selectedIds, itemKindById, false, "actual", itemTypeById),
      itemIds
    );
    const plannedDeltas = buildDeltaPrefix(
      buildDeltasByDate(txs, selectedIds, itemKindById, true, "planned", itemTypeById, todayKey),
      itemIds
    );

    let startDate = parseDateKey(rangeStartKey);
    const endDate = parseDateKey(rangeEndKey);
    if (startDate > endDate) startDate = endDate;

    const balances = new Map<number, number>();
    const rows: DailyRow[] = [];

    for (
      let current = startDate;
      current <= endDate;
      current = addDays(current, 1)
    ) {
      const dateKey = toDateKey(current);
      const rateCache = new Map<string, number | null>();
      const getRate = (currency: string) => {
        if (!rateCache.has(currency)) {
          rateCache.set(
            currency,
            getRateForDate(
              fxRatesByDate,
              dateKey,
              currency,
              latestRatesByCurrency,
              todayKey
            )
          );
        }
        return rateCache.get(currency) ?? null;
      };

      let totalRubCents: number | null = 0;
      let assetsRubCents: number | null = 0;
      let liabilitiesRubCents: number | null = 0;
      let missingRate = false;

      chartItems.forEach((item) => {
        const startKeyForItem = itemStartKeyById.get(item.id) ?? "";
        if (startKeyForItem && dateKey < startKeyForItem) {
          return;
        }
        const actualNow = item.balance_currency_cents ?? item.initial_balance_minor;
        const valueCents =
          dateKey <= todayKey
            ? actualNow - sumDeltaRange(actualDeltas, item.id, dateKey, todayKey)
            : actualNow + sumDeltaRange(actualDeltas, item.id, todayKey, dateKey);
        const withPlan = showPlan
          ? valueCents + sumDeltaRange(plannedDeltas, item.id, "", dateKey)
          : valueCents;
        balances.set(item.id, withPlan);
        const currency = (item.currency_code ?? "RUB").toUpperCase();
        const rate = getRate(item.currency_code);
        if (rate === null) {
          if (currency !== "RUB") missingRate = true;
        } else {
          const rubValueCents = Math.round((withPlan / 100) * rate * 100);
          const effectiveKind = resolveItemEffectiveKind(item, withPlan);
          if (effectiveKind === "LIABILITY") {
            if (liabilitiesRubCents !== null) liabilitiesRubCents += rubValueCents;
            if (totalRubCents !== null) totalRubCents -= rubValueCents;
          } else {
            if (assetsRubCents !== null) assetsRubCents += rubValueCents;
            if (totalRubCents !== null) totalRubCents += rubValueCents;
          }
        }
      });

      if (missingRate) {
        totalRubCents = null;
        assetsRubCents = null;
        liabilitiesRubCents = null;
      }

      rows.push({
        date: dateKey,
        totalRubCents,
        assetsRubCents,
        liabilitiesRubCents,
      });
    }

    return {
      dailyRows: rows,
      endBalancesByItemId: new Map(balances),
      actualDeltas,
    };
  }, [
    accountingStartDate,
    chartItems,
    fxRatesByDate,
    items,
    latestRatesByCurrency,
    rangeEndKey,
    rangeStartKey,
    resolveItemEffectiveKind,
    showPlan,
    todayKey,
    txs,
    txsLoaded,
  ]);

  const itemRubCentsById = useMemo(() => {
    const map = new Map<number, number>();
    activeItems.forEach((item) => {
      const value = getPrimaryValueRubCents(item);
      if (value != null) map.set(item.id, value);
    });
    return map;
  }, [activeItems, rateByCode]);

  const { totalAssets, totalLiabilities, netTotal } = useMemo(() => {
    let assets = 0;
    let liabilities = 0;
    activeItems.forEach((item) => {
      const value = itemRubCentsById.get(item.id) ?? 0;
      const kind = resolveItemEffectiveKind(item, item.balance_currency_cents ?? undefined);
      if (kind === "ASSET") assets += value;
      else liabilities += value;
    });
    return {
      totalAssets: assets,
      totalLiabilities: liabilities,
      netTotal: assets - liabilities,
    };
  }, [
    activeItems,
    itemRubCentsById,
    resolveItemEffectiveKind,
  ]);

  const netWorthDynamics = useMemo(() => {
    const empty = {
      monthDeltaCents: null as number | null,
      monthPercent: null as number | null,
      yearDeltaCents: null as number | null,
      yearPercent: null as number | null,
    };
    if (loading || !txsLoaded || !actualDeltas || chartItems.length === 0) {
      return empty;
    }

    const getRateForBaseline = (baselineKey: string, currency: string) => {
      const exact = getRateForDate(
        fxRatesByDate,
        baselineKey,
        currency,
        latestRatesByCurrency,
        todayKey
      );
      if (exact !== null) return exact;
      if (currency === "RUB") return 1;
      let bestKey: string | null = null;
      for (const key of Object.keys(fxRatesByDate)) {
        if (key > baselineKey) continue;
        if (bestKey === null || key > bestKey) bestKey = key;
      }
      if (bestKey) {
        const match = fxRatesByDate[bestKey]?.find(
          (rate) => rate.char_code === currency
        );
        if (match) return match.rate;
      }
      return latestRatesByCurrency.get(currency)?.rate ?? null;
    };

    const baselineNetAt = (baselineKey: string): number | null => {
      let net = 0;
      let missingRate = false;
      chartItems.forEach((item) => {
        const startKey = getItemStartKey(item, accountingStartDate);
        if (startKey && baselineKey < startKey) return;
        const currency = (item.currency_code ?? "RUB").toUpperCase();
        const rate = getRateForBaseline(baselineKey, currency);
        if (rate === null) {
          missingRate = true;
          return;
        }
        const currentCurrencyCents = getItemPrimaryValueCents(item);
        const deltaSinceBaseline = sumDeltaRange(
          actualDeltas,
          item.id,
          baselineKey,
          todayKey
        );
        const baselineCurrencyCents =
          currentCurrencyCents - deltaSinceBaseline;
        const rubCents = Math.round(
          (Math.abs(baselineCurrencyCents) / 100) * rate * 100
        );
        const kind = resolveItemEffectiveKind(item, baselineCurrencyCents);
        if (kind === "LIABILITY") net -= rubCents;
        else net += rubCents;
      });
      return missingRate ? null : net;
    };

    const buildDelta = (baselineKey: string) => {
      const baseline = baselineNetAt(baselineKey);
      if (baseline === null) return { deltaCents: null, percent: null };
      const deltaCents = netTotal - baseline;
      const percent =
        baseline !== 0 ? (deltaCents / Math.abs(baseline)) * 100 : null;
      return {
        deltaCents,
        percent:
          percent !== null && Number.isFinite(percent) ? percent : null,
      };
    };

    const month = buildDelta(calendarMonthBaselineKey);
    const year = buildDelta(calendarYearBaselineKey);
    return {
      monthDeltaCents: month.deltaCents,
      monthPercent: month.percent,
      yearDeltaCents: year.deltaCents,
      yearPercent: year.percent,
    };
  }, [
    accountingStartDate,
    actualDeltas,
    calendarMonthBaselineKey,
    calendarYearBaselineKey,
    chartItems,
    fxRatesByDate,
    latestRatesByCurrency,
    loading,
    netTotal,
    resolveItemEffectiveKind,
    todayKey,
    txsLoaded,
  ]);

  const assetSegments = useMemo((): AssetStructureSegment[] => {
    const byType = new Map<string, number>();
    activeItems.forEach((item) => {
      if (resolveItemEffectiveKind(item, item.balance_currency_cents ?? undefined) !== "ASSET") return;
      const value = itemRubCentsById.get(item.id) ?? 0;
      if (value <= 0) return;
      byType.set(item.type_code, (byType.get(item.type_code) ?? 0) + value);
    });
    const rows = Array.from(byType.entries())
      .map(([typeCode, value]) => ({
        label: ITEM_TYPE_LABELS[typeCode] ?? typeCode,
        value,
      }))
      .sort((a, b) => b.value - a.value);
    const total = rows.reduce((s, x) => s + x.value, 0);
    if (total <= 0) return [];
    return rows.map((row, index) => ({
      label: row.label,
      value: row.value,
      percent: row.value / total,
      color: DONUT_COLORS[index % DONUT_COLORS.length],
    }));
  }, [
    activeItems,
    itemRubCentsById,
    resolveItemEffectiveKind,
  ]);

  const liabilitySegments = useMemo((): AssetStructureSegment[] => {
    const byType = new Map<string, number>();
    activeItems.forEach((item) => {
      if (resolveItemEffectiveKind(item, item.balance_currency_cents ?? undefined) !== "LIABILITY") return;
      const value = itemRubCentsById.get(item.id) ?? 0;
      if (value <= 0) return;
      byType.set(item.type_code, (byType.get(item.type_code) ?? 0) + value);
    });
    const rows = Array.from(byType.entries())
      .map(([typeCode, value]) => ({
        label: LIABILITY_TYPES.find((t) => t.code === typeCode)?.label
          ?? ITEM_TYPE_LABELS[typeCode]
          ?? typeCode,
        value,
      }))
      .sort((a, b) => b.value - a.value);
    const total = rows.reduce((s, x) => s + x.value, 0);
    if (total <= 0) return [];
    return rows.map((row, index) => ({
      label: row.label,
      value: row.value,
      percent: row.value / total,
      color: DONUT_COLORS[index % DONUT_COLORS.length],
    }));
  }, [
    activeItems,
    itemRubCentsById,
    resolveItemEffectiveKind,
  ]);

  const periodStartNetTotal = useMemo(() => {
    const row = dailyRows.find((daily) => daily.date === periodStartKey);
    return row?.totalRubCents ?? null;
  }, [dailyRows, periodStartKey]);

  const periodEndNetTotal = useMemo(() => {
    const row = dailyRows.find((daily) => daily.date === periodEndKey);
    if (row?.totalRubCents != null) return row.totalRubCents;
    // Если конец периода = сегодня и план выключен — фактический net из API-проекции.
    if (!showPlan && periodEndKey >= todayKey) return netTotal;
    return row?.totalRubCents ?? null;
  }, [dailyRows, netTotal, periodEndKey, showPlan, todayKey]);

  const forecastRow = useMemo(
    () => dailyRows.find((daily) => daily.date === forecastDateKey) ?? null,
    [dailyRows, forecastDateKey]
  );

  const forecastNetTotal = forecastRow?.totalRubCents ?? null;
  const forecastAssets = forecastRow?.assetsRubCents ?? null;
  const forecastLiabilities = forecastRow?.liabilitiesRubCents ?? null;

  const planNetDelta =
    forecastNetTotal != null ? forecastNetTotal - netTotal : 0;
  const planAssetsDelta =
    forecastAssets != null ? forecastAssets - totalAssets : 0;
  const planLiabilitiesDelta =
    forecastLiabilities != null ? forecastLiabilities - totalLiabilities : 0;

  const netWorthBudgetDelta =
    incomeBudgetGaps.netWorthBudgetDelta + expenseBudgetGaps.netWorthBudgetDelta;

  // Чистые активы всегда показывают факт — слои F/B/P только у cashflow.
  const displayNetTotal = netTotal;
  const displayAssets = totalAssets;
  const displayLiabilities = totalLiabilities;

  const netTotalChangePercent = useMemo(() => {
    if (loading) return null;
    if (periodStartNetTotal === null || periodStartNetTotal === 0) return null;
    if (periodEndNetTotal === null) return null;
    const delta = periodEndNetTotal - periodStartNetTotal;
    const percent = (delta / Math.abs(periodStartNetTotal)) * 100;
    if (!Number.isFinite(percent)) return null;
    return percent;
  }, [loading, periodEndNetTotal, periodStartNetTotal]);

  const netTotalChangeLabel = isCurrentMonthPeriod
    ? "С 1 числа месяца"
    : "За период";
  const activityLoading = loading || !txsLoaded;

  const openPeriodDialog = useCallback(() => {
    setPeriodDialogOpen(true);
  }, []);

  const applyPeriodRange = useCallback(
    (range: { startKey: string; endKey: string }) => {
      if (!range.startKey || !range.endKey) return;
      setPeriodStartKey(range.startKey);
      setPeriodEndKey(range.endKey);
    },
    []
  );

  const applyForecastDate = useCallback(
    (range: { startKey: string; endKey: string }) => {
      if (!range.endKey) return;
      setForecastDateKey(range.endKey);
    },
    []
  );

  const chartData = useMemo(
    () =>
      dailyRows.map((row) => ({
        date: row.date,
        value: (row.totalRubCents ?? 0) / 100,
        totalRubCents: row.totalRubCents,
      })),
    [dailyRows]
  );

  const width = chartSize.width;
  const height = chartSize.height;
  const padding = { top: 8, right: 8, bottom: 8, left: 8 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  const values = chartData.map((point) => point.value);
  const minValue = values.length ? Math.min(...values) : 0;
  const maxValue = values.length ? Math.max(...values) : 0;
  const rangePadding = Math.max((maxValue - minValue) * 0.12, 1);
  const paddedMin = minValue - rangePadding;
  const paddedMax = maxValue + rangePadding;
  const ticks = buildTicks(paddedMin, paddedMax);
  const chartMin = ticks[0];
  const chartMax = ticks[ticks.length - 1];

  const points: ChartPoint[] = chartData.map((point, index) => {
    const progress = chartData.length <= 1 ? 0 : index / (chartData.length - 1);
    const x = padding.left + innerWidth * progress;
    const valueRatio = (point.value - chartMin) / (chartMax - chartMin || 1);
    const y = padding.top + innerHeight - innerHeight * valueRatio;
    return { x, y, value: point.value };
  });

  const baselineValue = chartMin;
  const baselineRatio = (baselineValue - chartMin) / (chartMax - chartMin || 1);
  const baselineY = padding.top + innerHeight - innerHeight * baselineRatio;
  const futureStartIndex = chartData.findIndex((point) => point.date > todayKey);
  const pastPoints =
    futureStartIndex === -1 ? points : points.slice(0, Math.max(futureStartIndex, 0));
  const futurePoints =
    futureStartIndex === -1 ? [] : points.slice(Math.max(futureStartIndex - 1, 0));
  const pastLinePath = buildLinePath(pastPoints);
  const futureLinePath = buildLinePath(futurePoints);
  const pastAreaPath = buildAreaPath(pastPoints, baselineY);
  const futureAreaPath = buildAreaPath(futurePoints, baselineY);

  useEffect(() => {
    if (!chartRef.current) return;
    const element = chartRef.current;

    const updateSize = () => {
      const rect = element.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.round(rect.width));
      const nextHeight = Math.max(1, Math.round(rect.height));
      setChartSize((prev) => {
        if (prev.width === nextWidth && prev.height === nextHeight) return prev;
        return { width: nextWidth, height: nextHeight };
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  const refreshDashboard = useCallback(async () => {
    const [
      itemsR,
      fxR,
      categoriesR,
      budgetsR,
      progressR,
      txR,
      periodR,
      comparisonR,
      plannedDueR,
    ] = await Promise.allSettled([
      fetchItems({ includeArchived: true }),
      fetchFxRates(),
      fetchCategories({ includeArchived: false }),
      fetchBudgets(),
      fetchBudgetProgress(),
      fetchDashboardTransactions(feedStartKey),
      fetchDashboardCashflow(periodStartKey, periodEndKey, false),
      fetchDashboardCashflow(twelveMonthStartKey, twelveMonthEndKey, true),
      fetchPlannedDueSummary({
        limit: TODAY_PLANNED_VISIBLE,
        today: todayDateKey(displayTimezone),
        displayTimezone,
      }),
    ]);
    if (itemsR.status === "fulfilled") setItems(itemsR.value);
    if (fxR.status === "fulfilled") setFxRates(fxR.value);
    if (categoriesR.status === "fulfilled") setCategoryNodes(categoriesR.value);
    if (budgetsR.status === "fulfilled") setBudgets(budgetsR.value);
    if (progressR.status === "fulfilled") {
      setBudgetProgress(progressR.value);
      setBudgetsProgressLoading(false);
    }
    if (txR.status === "fulfilled") {
      setTxs(txR.value);
      setTxWindowStartKey(feedStartKey);
      setTxsLoaded(true);
    }
    if (periodR.status === "fulfilled") {
      setPeriodCashflow(periodR.value);
      setCashflowLoading(false);
    }
    if (comparisonR.status === "fulfilled") {
      setComparisonCashflow(comparisonR.value);
      setComparisonReady(true);
    }
    if (plannedDueR.status === "fulfilled") {
      setPlannedDueSummary(plannedDueR.value);
      setPlannedDueLoaded(true);
    }
    setLoading(false);
    setAdvisorNonce((n) => n + 1);
  }, [
    displayTimezone,
    feedStartKey,
    periodEndKey,
    periodStartKey,
    twelveMonthEndKey,
    twelveMonthStartKey,
  ]);

  usePullToRefresh(refreshDashboard);

  const mobileCashflowPeriodLabel = formatMobileCashflowPeriod(
    periodStartKey,
    periodEndKey
  );

  const refreshAdvisorTip = useCallback(() => {
    // Сразу включаем «магию», не дожидаясь эффекта — иначе кадр без анимации.
    advisorLoadingStartedAtRef.current = Date.now();
    setAiBriefLoading(true);
    setAdvisorNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (loading || cashflowLoading) return;
    const previousTips = previousAdvisorTipsRef.current.slice(-5);
    const focusHint = ADVISOR_FOCUS_HINTS[Math.abs(advisorNonce) % ADVISOR_FOCUS_HINTS.length]!;
    const localBrief = buildLocalDashboardBrief({
      netWorthCents: netTotal,
      incomeCents: incomeBreakdown.total,
      expenseCents: expenseBreakdown.total,
      periodLabel: mobileCashflowPeriodLabel,
      nonce: advisorNonce,
      previousTips,
    });
    // Не подменяем текст локальным заранее — иначе совет «прыгает» дважды (локальный → ИИ).
    const requestId = ++advisorRequestIdRef.current;
    if (!advisorLoadingStartedAtRef.current) {
      advisorLoadingStartedAtRef.current = Date.now();
    }
    setAiBriefLoading(true);

    const centsToRub = (cents: number) => Math.round(cents) / 100;
    const payload = {
      net_worth_rub: centsToRub(netTotal),
      assets_rub: centsToRub(totalAssets),
      liabilities_rub: centsToRub(totalLiabilities),
      income_rub: centsToRub(incomeBreakdown.total),
      expense_rub: centsToRub(expenseBreakdown.total),
      period_label: mobileCashflowPeriodLabel,
      previous_tips: previousTips,
      focus_hint: focusHint,
    };

    let cancelled = false;
    let finishTimer: number | null = null;
    const MIN_MAGIC_MS = 900;

    const revealTip = (text: string) => {
      if (cancelled || requestId !== advisorRequestIdRef.current) return;
      const elapsed = Date.now() - (advisorLoadingStartedAtRef.current || Date.now());
      const wait = Math.max(0, MIN_MAGIC_MS - elapsed);
      finishTimer = window.setTimeout(() => {
        if (cancelled || requestId !== advisorRequestIdRef.current) return;
        setAiBriefText(text);
        previousAdvisorTipsRef.current = [...previousTips, text].slice(-8);
        advisorLoadingStartedAtRef.current = 0;
        setAiBriefLoading(false);
      }, wait);
    };

    fetchAiDashboardBrief(payload)
      .then((res) => {
        revealTip((res.text || "").trim() || localBrief);
      })
      .catch(() => {
        revealTip(localBrief);
      });
    return () => {
      cancelled = true;
      if (finishTimer != null) window.clearTimeout(finishTimer);
    };
  }, [
    loading,
    cashflowLoading,
    netTotal,
    totalAssets,
    totalLiabilities,
    incomeBreakdown.total,
    expenseBreakdown.total,
    mobileCashflowPeriodLabel,
    advisorNonce,
  ]);

  const mobileCashflowRows = (direction: "INCOME" | "EXPENSE") => {
    const groups = direction === "INCOME" ? incomeBucketGroups : expenseBucketGroups;
    const gapMap =
      direction === "INCOME"
        ? incomeBudgetGaps.gapByLabel
        : expenseBudgetGaps.gapByLabel;
    return (groups[0]?.categories ?? [])
      .map((row) => ({
        ...row,
        bucket: "actual" as const,
        planned: row.planned ?? 0,
        overdue: row.overdue ?? 0,
        budgetGap: row.budgetGap ?? gapMap.get(row.label) ?? 0,
      }))
      .filter(
        (row) =>
          cashflowAmountForLayers(
            row.value,
            row.planned,
            row.overdue,
            row.budgetGap,
            cashflowLayers
          ) > 0
      )
      .sort((a, b) => {
        // При смене слоёв (факт / планы / бюджеты) пересортировываем по убыванию.
        const amountA = cashflowAmountForLayers(
          a.value,
          a.planned,
          a.overdue,
          a.budgetGap,
          cashflowLayers
        );
        const amountB = cashflowAmountForLayers(
          b.value,
          b.planned,
          b.overdue,
          b.budgetGap,
          cashflowLayers
        );
        return amountB - amountA;
      });
  };

  const renderMobileCategoryRows = (direction: "income" | "expense") => {
    const apiDirection = direction === "income" ? "INCOME" : "EXPENSE";
    const rows = mobileCashflowRows(apiDirection);
    const excluded = excludedCashflowLabels[direction];
    const amountColor = direction === "income" ? GREEN : RED;
    if (cashflowLoading) {
      return (
        <div className="flex flex-col gap-3">
          {[0, 1].map((row) => (
            <div key={row} className="flex items-center gap-2">
              <MobileNumberSkeleton className="size-4 shrink-0" />
              <MobileNumberSkeleton className="h-4 w-28" />
              <MobileNumberSkeleton className="ml-auto h-[18px] w-16" />
            </div>
          ))}
        </div>
      );
    }
    if (rows.length === 0) {
      return <p className="text-sm leading-4 text-white/55">Нет операций</p>;
    }
    const planLayerOn = cashflowLayers.planned || cashflowLayers.overdue;
    const bucket = planLayerOn && cashflowLayers.fact
      ? ("fact_plan" as const)
      : planLayerOn && !cashflowLayers.fact
        ? ("planned" as const)
        : ("actual" as const);
    return (
      <div className="flex flex-col">
        {rows.map((row) => {
          const isExcluded = Boolean(excluded[row.label]);
          const isUncategorized = row.label === UNCATEGORIZED_LABEL;
          const categoryId =
            categoryLookup.pathToId.get(makeCategoryPathKey(row.label)) ?? null;
          const configuredIconName = CATEGORY_ICON_NAME_BY_L1[row.label];
          const FallbackIcon =
            (configuredIconName ? CATEGORY_ICON_BY_NAME[configuredIconName] : undefined) ??
            topLevelIconByLabel.get(row.label) ??
            CATEGORY_ICON_FALLBACK;
          const displayAmount = cashflowAmountForLayers(
            row.value,
            row.planned,
            row.overdue,
            row.budgetGap ?? 0,
            cashflowLayers
          );
          const amountLabel =
            direction === "expense"
              ? `−${formatRub(displayAmount)}`
              : formatRub(displayAmount);
          const href = buildCashflowTransactionsHref({
            direction: apiDirection,
            bucket,
            periodStartKey,
            periodEndKey,
            categoryL1: isUncategorized ? null : row.label,
            uncategorized: isUncategorized,
          });
          return (
            <CashflowCategorySwipeRow
              key={`${row.bucket}-${row.label}`}
              href={href}
              isExcluded={isExcluded}
              onExcludeToggle={() =>
                toggleExcludedCashflowCategory(direction, row.label)
              }
            >
              <span
                className={cn(
                  "shrink-0 transition-opacity duration-300 motion-reduce:transition-none",
                  isExcluded ? "opacity-45" : "opacity-100"
                )}
              >
                {categoryId != null ? (
                  <CategoryIconImage
                    categoryId={categoryId}
                    categoryLookup={categoryLookup}
                    apiBase={API_BASE}
                    size={28}
                    className="size-7"
                    fallbackIconColor={ACCENT}
                  />
                ) : (
                  <span style={{ color: ACCENT }}>
                    <FallbackIcon className="size-7" strokeWidth={1.75} />
                  </span>
                )}
              </span>
              <span className="flex min-w-0 flex-1">
                <span className="relative inline-grid min-w-0 max-w-full">
                  <span className="col-start-1 row-start-1 truncate text-sm leading-4 text-white/55">
                    {row.label}
                  </span>
                  <CashflowStrike on={isExcluded} />
                </span>
              </span>
              <span className="sr-only">
                {isExcluded
                  ? ", не в сумме. Свайп влево или кнопка «Вернуть» — вернуть в сумму. Нажмите — открыть транзакции"
                  : ". Свайп влево или кнопка «Исключить» — исключить из суммы. Нажмите — открыть транзакции"}
              </span>
              <span className="relative shrink-0">
                <span
                  className={cn(
                    "transition-[color,opacity] duration-300 motion-reduce:transition-none",
                    isExcluded ? "opacity-55" : "opacity-100"
                  )}
                >
                  <span
                    className="text-base font-medium leading-[18px] tabular-nums"
                    style={{ color: amountColor }}
                  >
                    {amountLabel}
                  </span>
                </span>
                <CashflowStrike on={isExcluded} delay />
              </span>
            </CashflowCategorySwipeRow>
          );
        })}
      </div>
    );
  };

  const renderMobileCashflowCard = (direction: "income" | "expense") => {
    const expanded = cashflowExpanded[direction];
    const fullTotal =
      direction === "income" ? displayIncomeCashflow.total : displayExpenseCashflow.total;
    const rows = mobileCashflowRows(direction === "income" ? "INCOME" : "EXPENSE");
    const excluded = excludedCashflowLabels[direction];
    const excludedLabels = new Set(
      rows.filter((row) => excluded[row.label]).map((row) => row.label)
    );
    const excludedSum = rows.reduce(
      (sum, row) => (excludedLabels.has(row.label) ? sum + row.value : sum),
      0
    );
    const excludedPlannedSum = rows.reduce(
      (sum, row) =>
        excludedLabels.has(row.label) ? sum + (row.planned ?? 0) : sum,
      0
    );
    const excludedOverdueSum = rows.reduce(
      (sum, row) =>
        excludedLabels.has(row.label) ? sum + (row.overdue ?? 0) : sum,
      0
    );
    const excludedBudgetSum = rows.reduce(
      (sum, row) =>
        excludedLabels.has(row.label) ? sum + (row.budgetGap ?? 0) : sum,
      0
    );
    const factTotal = Math.max(0, fullTotal - excludedSum);
    const plannedFull =
      direction === "income"
        ? (periodCashflow?.planned_income_rub_cents ?? 0)
        : (periodCashflow?.planned_expense_rub_cents ?? 0);
    // planned_* в ответе уже включают просрочку: для слоёв делим их обратно.
    const overdueFull =
      direction === "income"
        ? (periodCashflow?.overdue_planned_income_rub_cents ?? 0)
        : (periodCashflow?.overdue_planned_expense_rub_cents ?? 0);
    const currentPlanFull = Math.max(0, plannedFull - overdueFull);
    const planTotal = Math.max(0, currentPlanFull - excludedPlannedSum);
    const overdueTotal = Math.max(0, overdueFull - excludedOverdueSum);
    const budgetFull =
      direction === "income"
        ? incomeBudgetGaps.incomeGapTotal
        : expenseBudgetGaps.expenseGapTotal;
    const budgetTotal = Math.max(0, budgetFull - excludedBudgetSum);
    const total = cashflowAmountForLayers(
      factTotal,
      planTotal,
      overdueTotal,
      budgetTotal,
      cashflowLayers
    );
    const sign = direction === "income" ? "+" : "−";
    const signColor = direction === "income" ? GREEN : RED;
    const headerBg = direction === "income" ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
    const excludedNote =
      !cashflowLoading && excludedLabels.size > 0
        ? excludedCategoryNote(excludedLabels.size)
        : null;
    return (
      <MobileCardPress className="overflow-hidden rounded-[10px]">
        <div
          className="flex items-center gap-3 px-6 py-[18px]"
          style={{ backgroundColor: headerBg }}
        >
          <button
            type="button"
            onClick={() => toggleCashflowExpand(direction)}
            className={cn(
              "flex min-w-0 flex-1 gap-3 text-left",
              excludedNote ? "items-start" : "items-center"
            )}
            aria-expanded={expanded}
          >
            <span className="text-[28px] font-semibold leading-7" style={{ color: signColor }}>
              {sign}
            </span>
            <span className="min-w-0 flex-1">
              {cashflowLoading ? (
                <MobileNumberSkeleton className="h-7 w-28" />
              ) : (
                <span
                  className="block truncate text-[28px] font-semibold leading-7 tabular-nums"
                  style={{ color: signColor }}
                >
                  {formatRub(total)}
                </span>
              )}
              {excludedNote ? (
                <span className="mt-1 block truncate text-xs leading-4 text-white/70">
                  {excludedNote}
                </span>
              ) : null}
            </span>
          </button>
          <button
            type="button"
            onClick={() => toggleCashflowExpand(direction)}
            aria-label={expanded ? "Свернуть категории" : "Показать категории"}
            className="grid size-9 shrink-0 place-items-center text-white/85"
          >
            {expanded ? (
              <ArrowUp className="size-5" strokeWidth={2} />
            ) : (
              <ArrowDown className="size-5" strokeWidth={2} />
            )}
          </button>
        </div>
        {expanded ? (
          <div className="px-6 py-[18px]" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
            {renderMobileCategoryRows(direction)}
          </div>
        ) : null}
      </MobileCardPress>
    );
  };

  return (
    <>
      <main
        className={cn(
          "min-h-0 text-white/85",
          isDesktop && cn(CONTENT_WIDTH_CLASS, "px-2 pb-10")
        )}
      >
        <MobileProfileHeader showSearch={false} />

        <div className="flex flex-col gap-8 pt-4">
          <MobileWidgetStack
            storageKey="finapp.dashboard.mobileWidgets"
            columns={isDesktop ? 2 : 1}
            items={{
              advisor: (
          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <button
                  type="button"
                  aria-label="Моргнуть"
                  className="relative size-11 shrink-0 touch-manipulation"
                  onClick={() => {
                    if (
                      typeof window !== "undefined" &&
                      window.matchMedia("(prefers-reduced-motion: reduce)").matches
                    ) {
                      return;
                    }
                    advisorRobotBlinkTimersRef.current.forEach((id) =>
                      window.clearTimeout(id)
                    );
                    advisorRobotBlinkTimersRef.current = [];
                    // Двойное моргание: open ↔ closed без fade — иначе «мерцает» яркость.
                    const schedule = (ms: number, closed: boolean) => {
                      advisorRobotBlinkTimersRef.current.push(
                        window.setTimeout(() => setAdvisorRobotEyesClosed(closed), ms)
                      );
                    };
                    setAdvisorRobotEyesClosed(true);
                    schedule(90, false);
                    schedule(200, true);
                    schedule(290, false);
                  }}
                >
                  <Image
                    src={AI_ASSISTANT_ICON_PATH}
                    width={44}
                    height={44}
                    className={cn(
                      "size-11 object-contain",
                      advisorRobotEyesClosed && "invisible"
                    )}
                    alt=""
                    draggable={false}
                    unoptimized
                    priority
                  />
                  <Image
                    src={AI_ASSISTANT_CLOSED_PATH}
                    width={44}
                    height={44}
                    className={cn(
                      "pointer-events-none absolute inset-0 size-11 object-contain",
                      !advisorRobotEyesClosed && "invisible"
                    )}
                    alt=""
                    draggable={false}
                    unoptimized
                    priority
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <WidgetDragHandle id="advisor">
                    <h2 className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
                      ИИ-помощник
                    </h2>
                  </WidgetDragHandle>
                </div>
              </div>
              <MobileAdvisorRefreshButton
                loading={aiBriefLoading}
                onClick={() => {
                  if (aiBriefLoading) return;
                  refreshAdvisorTip();
                }}
              />
            </div>
            <MobileCardPress className="overflow-hidden rounded-[10px]">
              <div className="px-6 py-[18px]" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
                {aiBriefLoading ? (
                  <div className="ai-advisor-magic" aria-hidden>
                    <span className="ai-advisor-magic-line w-[88%]" />
                    <span className="ai-advisor-magic-line w-[70%]" />
                    <span className="ai-advisor-magic-line w-[52%]" />
                  </div>
                ) : (
                  <p
                    key={aiBriefText || "empty"}
                    className="ai-advisor-tip-enter text-base font-normal leading-6 text-white/90"
                  >
                    {aiBriefText || "Финатик готовит совет…"}
                  </p>
                )}
              </div>
            </MobileCardPress>
          </section>
              ),
              payments: (
                <PlannedPaymentsWidget
                  loading={!plannedDueLoaded}
                  todayRows={plannedPayments.todayRows}
                  todayTotal={plannedPayments.todayTotal}
                  overdueRows={plannedPayments.overdueRows}
                  overdueCount={plannedPayments.overdueCount}
                  categoryLookup={categoryLookup}
                />
              ),
              assets: (
          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Image src="/images/dashboard-widgets/net-worth.png" width={44} height={44} className="size-11 shrink-0" alt="" draggable={false} unoptimized />
                <div className="min-w-0 flex-1">
                  <WidgetDragHandle id="assets">
                    <h2 className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
                      Чистые активы
                    </h2>
                  </WidgetDragHandle>
                  <p className="mt-1 text-sm leading-4 text-white/55">
                    на текущий момент
                  </p>
                </div>
              </div>
            </div>
            <MobileCardPress className="overflow-hidden rounded-[10px]">
            <button
              type="button"
              onClick={() => {
                setMobileDetailExpanded(false);
                setMobileDetail("structure");
              }}
              className="w-full text-left"
              aria-label="Открыть структуру активов и обязательств"
            >
              <div
                className="px-6 py-[18px]"
                style={{ backgroundColor: "#4B4197" }}
              >
                <NetWorthDynamicsRow
                  summary={
                    loading ? (
                      <MobileNumberSkeleton className="h-8 w-44" />
                    ) : (
                      formatSignedRub(displayNetTotal)
                    )
                  }
                  summaryClassName="truncate text-[28px] font-semibold leading-8 tracking-[-0.6px] tabular-nums text-white/85"
                  metrics={[
                    {
                      label: "Изменение чистых активов с начала месяца",
                      sinceKey: calendarMonthStartKey,
                      percent: netWorthDynamics.monthPercent,
                      loading: activityLoading,
                    },
                    {
                      label: "Изменение чистых активов с начала года",
                      sinceKey: calendarYearStartKey,
                      percent: netWorthDynamics.yearPercent,
                      loading: activityLoading,
                    },
                  ]}
                  groupAriaLabel="Динамика чистых активов"
                />
              </div>
              <div
                className="flex gap-4 px-6 py-[18px]"
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                <div className="min-w-0 flex-1">
                  <span className="block text-sm leading-4 text-white/55">Активы</span>
                  {loading ? (
                    <MobileNumberSkeleton className="mt-1 h-[18px] w-24" />
                  ) : (
                    <span className="mt-1 block text-base font-medium leading-[18px] tabular-nums text-white/90">
                      {formatRub(displayAssets)}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-sm leading-4 text-white/55">Обязательства</span>
                  {loading ? (
                    <MobileNumberSkeleton className="mt-1 h-[18px] w-20" />
                  ) : (
                    <span className="mt-1 block text-base font-medium leading-[18px] tabular-nums text-white/90">
                      {formatLiabilityRub(displayLiabilities)}
                    </span>
                  )}
                </div>
              </div>
            </button>
            </MobileCardPress>
          </section>

              ),
              cashflow: (
          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Image src="/images/dashboard-widgets/cashflow.png" width={44} height={44} className="size-11 shrink-0" alt="" draggable={false} unoptimized />
                <div className="min-w-0 flex-1">
                  <WidgetDragHandle id="cashflow">
                    <h2 className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
                      Доходы и расходы
                    </h2>
                  </WidgetDragHandle>
                  <button
                    type="button"
                    onClick={openPeriodDialog}
                    className="mt-1 block max-w-full truncate text-left text-sm leading-4 text-white/55 transition-opacity active:opacity-70"
                    aria-label="Выбрать отчётный период"
                  >
                    {mobileCashflowPeriodLabel.startsWith("За ") ? (
                      <>
                        За{" "}
                        <span className="font-semibold" style={{ color: ACCENT }}>
                          {mobileCashflowPeriodLabel.slice(3)}
                        </span>
                      </>
                    ) : (
                      <span className="font-semibold" style={{ color: ACCENT }}>
                        {mobileCashflowPeriodLabel}
                      </span>
                    )}
                  </button>
                </div>
              </div>
              <WidgetFilterButton
                active={cashflowFilterActive}
                onClick={() => setCashflowFilterOpen(true)}
                ariaLabel="Фильтр сумм виджета: факт, текущий и просроченный план, бюджеты"
              />
            </div>
            {renderMobileCashflowCard("income")}
            {renderMobileCashflowCard("expense")}
          </section>

              ),
              budgets: (
          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Image src="/images/dashboard-widgets/goals.png" width={44} height={44} className="size-11 shrink-0" alt="" draggable={false} unoptimized />
                <WidgetDragHandle id="budgets" className="min-w-0 flex-1">
                  <h2 className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
                    Бюджеты
                  </h2>
                </WidgetDragHandle>
              </div>
              <WidgetFilterButton
                active={budgetFilterActive}
                onClick={() => setBudgetFilterOpen(true)}
                ariaLabel="Фильтр периодов бюджетов: недельные, месячные, годовые"
              />
            </div>
            {loading ? (
              <div className="flex flex-col">
                {[0, 1].map((row) => (
                  <div key={row} className="flex items-center gap-2.5 py-2">
                    <MobileNumberSkeleton className="size-7 shrink-0" />
                    <MobileNumberSkeleton className="h-4 w-28" />
                    <span className="ml-auto flex flex-col items-end gap-1">
                      <MobileNumberSkeleton className="h-[18px] w-28" />
                      <MobileNumberSkeleton className="h-1.5 w-28" />
                    </span>
                  </div>
                ))}
              </div>
            ) : filteredBudgets.length === 0 ? (
              <p className="py-2 text-sm leading-4 text-white/55">
                {activeBudgets.length === 0
                  ? "Бюджетов пока нет"
                  : "Нет бюджетов за выбранный период"}
              </p>
            ) : (
              <div className="flex flex-col">
                {[...filteredBudgets]
                  .sort((a, b) => {
                    if (b.amount !== a.amount) return b.amount - a.amount;
                    return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
                  })
                  .map((budget) => {
                    const summary = budgetSummaryById.get(budget.id) ?? {
                      amount: 0,
                      progress: 0,
                      rangeLabel: "",
                      endLabel: "",
                    };
                    const ratio =
                      budget.amount > 0
                        ? summary.amount / budget.amount
                        : summary.amount > 0
                          ? Number.POSITIVE_INFINITY
                          : 0;
                    const isIncomeBudget =
                      categoryLookup.idToScope?.get(budget.category_id) === "INCOME";
                    const progressColor = getGoalProgressColor(
                      Number.isFinite(ratio) ? ratio : 1,
                      isIncomeBudget
                    );
                    return (
                      <Link
                        key={budget.id}
                        href={`/budgets/${budget.id}`}
                        className="flex items-center gap-2.5 py-2 transition-opacity active:opacity-70"
                      >
                        <CategoryIconImage
                          categoryId={budget.category_id}
                          categoryLookup={categoryLookup}
                          apiBase={API_BASE}
                          size={28}
                          className="size-7 shrink-0 rounded-[6px] object-contain"
                          fallbackIconColor={ACCENT}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm leading-4 text-white/85">
                            {budget.name}
                          </span>
                          {summary.endLabel ? (
                            <span className="mt-0.5 block truncate text-sm leading-4 text-white/55">
                              {summary.endLabel}
                            </span>
                          ) : null}
                        </span>
                        <span className="flex w-[8.5rem] shrink-0 flex-col items-stretch gap-1">
                          {budgetsProgressLoading ? (
                            <>
                              <MobileNumberSkeleton className="ml-auto h-[18px] w-28" />
                              <MobileNumberSkeleton className="h-1.5 w-full" />
                            </>
                          ) : (
                            <>
                              <span className="text-right text-base font-medium leading-[18px] tabular-nums text-white/90">
                                {formatRub(summary.amount)} / {formatRub(budget.amount)}
                              </span>
                              <GoalProgressBar
                                progress={summary.progress}
                                color={progressColor}
                                showPercent={false}
                                overageColor={
                                  isIncomeBudget ? GREEN_TRANSACTION : BURGUNDY
                                }
                                trackClassName="h-1.5"
                              />
                            </>
                          )}
                        </span>
                      </Link>
                    );
                  })}
                {budgetPeriodFilter.size === 1 ? (
                  <div
                    className="flex items-center gap-2.5 rounded-[9px] px-2.5 py-2"
                    style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                  >
                    <Image
                      src="/images/dashboard-widgets/goals.png"
                      width={28}
                      height={28}
                      className="size-7 shrink-0 rounded-[6px] object-contain"
                      alt=""
                      draggable={false}
                      unoptimized
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm leading-4 text-white/85">
                        Итого
                      </span>
                    </span>
                    <span className="flex min-w-[8.5rem] shrink-0 flex-col items-stretch gap-1">
                      {budgetsProgressLoading ? (
                        <>
                          <MobileNumberSkeleton className="ml-auto h-[18px] w-28" />
                          <MobileNumberSkeleton className="h-1.5 w-full" />
                        </>
                      ) : (
                        <>
                          <span className="whitespace-nowrap text-right text-base font-medium leading-[18px] tabular-nums text-white/90">
                            {formatRub(filteredBudgetsTotal.spent)} / {formatRub(filteredBudgetsTotal.planned)}
                          </span>
                          <GoalProgressBar
                            progress={filteredBudgetsTotal.progress}
                            color={getGoalProgressColor(
                              Number.isFinite(filteredBudgetsTotal.progress)
                                ? filteredBudgetsTotal.progress
                                : 1,
                              filteredBudgetsTotal.isIncome
                            )}
                            showPercent={false}
                            overageColor={
                              filteredBudgetsTotal.isIncome
                                ? GREEN_TRANSACTION
                                : BURGUNDY
                            }
                            trackClassName="h-1.5"
                          />
                        </>
                      )}
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </section>
              ),
            }}
          />

        </div>
      </main>

    <Dialog open={mobileDetail !== null} onOpenChange={(open) => !open && setMobileDetail(null)}>
      <DialogContent
        title="Детализация"
        containerClassName="p-0"
        contentWrapperClassName="justify-end py-0"
        className="mt-auto mb-0 h-[82dvh] max-h-[82dvh] w-full max-w-none gap-4 overflow-y-auto rounded-b-none rounded-t-3xl border-x-0 border-b-0 border-t border-white/10 bg-[#1C1B2E] p-5 pb-7 text-slate-50 sm:my-auto sm:h-auto sm:max-h-[85vh] sm:max-w-md sm:rounded-xl"
        overlayClassName="bg-black/55"
      >
        <div className="mx-auto -mt-2 h-1.5 w-10 rounded-full bg-slate-600" />
        <DialogTitle className="pr-10 text-xl">Активы и обязательства</DialogTitle>

        <div className="space-y-5">
          <div className={`${assetCardSurfaceClass} p-3`} style={{ backgroundColor: MODAL_BG }}>
            <div className="mb-3 flex items-center justify-between"><span className="font-medium">Активы</span><span className="font-semibold text-emerald-400">{formatRub(totalAssets)}</span></div>
            <div className="space-y-3">{assetSegments.length === 0 ? <p className="text-sm text-slate-400">Активов пока нет</p> : assetSegments.slice(0, mobileDetailExpanded ? assetSegments.length : 4).map((segment) => <div key={segment.label} className="flex items-center gap-2 text-sm"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: segment.color }} /><span className="flex-1 truncate">{segment.label}</span><span className="font-medium">{formatRub(segment.value)}</span><span className="w-10 text-right text-xs text-slate-400">{formatPercent(segment.percent * 100)}%</span></div>)}</div>
          </div>
          <div className={`${assetCardSurfaceClass} p-3`} style={{ backgroundColor: MODAL_BG }}>
            <div className="mb-3 flex items-center justify-between"><span className="font-medium">Обязательства</span><span className="font-semibold text-rose-400">{formatLiabilityRub(totalLiabilities)}</span></div>
            <div className="space-y-3">{liabilitySegments.length === 0 ? <p className="text-sm text-slate-400">Обязательств нет</p> : liabilitySegments.slice(0, mobileDetailExpanded ? liabilitySegments.length : 4).map((segment) => <div key={segment.label} className="flex items-center gap-2 text-sm"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: segment.color }} /><span className="flex-1 truncate">{segment.label}</span><span className="font-medium">{formatRub(segment.value)}</span><span className="w-10 text-right text-xs text-slate-400">{formatPercent(segment.percent * 100)}%</span></div>)}</div>
          </div>
          {(assetSegments.length > 4 || liabilitySegments.length > 4) && <button type="button" onClick={() => setMobileDetailExpanded((value) => !value)} className="w-full rounded-xl bg-[rgba(93,95,215,0.22)] py-3 text-sm font-medium text-violet-200">{mobileDetailExpanded ? "Свернуть список" : "Показать все категории"}</button>}
          <Link href="/assets" className="flex items-center justify-center gap-2 rounded-xl bg-[#7F5CFF] py-3.5 text-sm font-semibold text-white">Открыть активы <ArrowRight className="h-4 w-4" strokeWidth={1.5} /></Link>
        </div>
      </DialogContent>
    </Dialog>

    <PeriodRangeSheet
      open={periodDialogOpen}
      onOpenChange={setPeriodDialogOpen}
      title="Отчётный период"
      startKey={periodStartKey}
      endKey={periodEndKey}
      onApply={applyPeriodRange}
    />

    <PeriodRangeSheet
      open={forecastDialogOpen}
      onOpenChange={setForecastDialogOpen}
      title="Прогноз на дату"
      startKey={forecastDateKey}
      endKey={forecastDateKey}
      onApply={applyForecastDate}
    />

    <WidgetFilterDialog
      open={cashflowFilterOpen}
      onOpenChange={setCashflowFilterOpen}
      title="Слои сумм"
      options={CASHFLOW_LAYER_FILTER_OPTIONS}
      selectedKeys={cashflowFilterSelectedKeys}
      onToggleKey={toggleCashflowFilterKey}
    />

    <WidgetFilterDialog
      open={budgetFilterOpen}
      onOpenChange={setBudgetFilterOpen}
      title="Период бюджетов"
      options={BUDGET_PERIOD_FILTER_OPTIONS}
      selectedKeys={budgetFilterSelectedKeys}
      onToggleKey={toggleBudgetFilterKey}
    />

    </>
  );
}
