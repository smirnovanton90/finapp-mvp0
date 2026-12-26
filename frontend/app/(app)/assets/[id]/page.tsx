"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import NextImage from "next/image";
import {
  ArrowLeft,
  TrendingUp,
  Camera,
  Upload,
  MoreVertical,
  Pencil,
  Archive,
  Trash2,
  User,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Plus,
  MessageSquare,
  Calendar,
} from "lucide-react";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { DetailActionsBar, type DetailAction } from "@/components/detail-actions-bar";
import { Button } from "@/components/ui/button";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { IconButton } from "@/components/ui/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  fetchItem,
  fetchItems,
  fetchItemCosts,
  fetchItemMarketValues,
  fetchItemCostHistory,
  fetchItemBalanceCheckpoints,
  deleteBalanceCheckpoint,
  fetchAllTransactionsPaged,
  fetchTransactionsPage,
  fetchCounterparties,
  fetchCounterpartyTransactionCounts,
  fetchCategories,
  fetchFxRatesBatch,
  fetchCurrencies,
  fetchItemTransactionCounts,
  uploadItemPhoto,
  updateItem,
  updateItemActualization,
  archiveItem,
  closeItem,
  updateItemClosedAt,
  API_BASE,
  ItemOut,
  CurrencyOut,
  ItemCostsOut,
  ItemMarketValueOut,
  ItemCostHistoryOut,
  BalanceCheckpointOut,
  checkpointSourceLabel,
  CounterpartyOut,
  PrimaryValueKind,
  TransactionOut,
  FxRateOut,
  type EntitySource,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  detailBodyClass,
  detailHeaderContentClass,
  detailHeaderGradientClass,
  detailHeaderGradientStyle,
  detailHeaderPaddingTop,
  detailHeaderShellClass,
  detailPageMainClass,
} from "@/lib/detail-header-layout";
import { getItemTypeLabel } from "@/lib/item-types";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { formatAmount, getItemPhotoUrl, getItemPrimaryValueCents, getEffectiveItemKind } from "@/lib/item-utils";
import {
  BANK_CARD_TYPE_CODES,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_DIM,
  ALLOWED_PHOTO_TYPES,
  AUTO_PLAN_INTEREST_TYPES,
  AUTO_PLAN_LOAN_TYPES,
  formatSize,
  getTodayDateKey,
} from "@/lib/asset-item-form-constants";
import { ACCENT, ACCENT2, ACCENT_FILL_LIGHT_SOLID, ACTIVE_TEXT_DARK, GREEN, RED, PLACEHOLDER_COLOR_DARK, BACKGROUND_DT, MODAL_BG, GREEN_FILL, RED_FILL, TX_HEADER_TRANSFER_BG } from "@/lib/colors";
import {
  ASSET_DETAIL_HEADER_GRADIENT_TX,
  LIABILITY_DETAIL_HEADER_GRADIENT_TX,
  headerGradientWithoutBlackBase,
  PINK_GRADIENT,
} from "@/lib/gradients";
import { TYPE_ICON_BY_CODE } from "@/lib/asset-icons";
import { addIconPath, assetIconPath, assetSectionIconPath, checkpointIconPath, checkpointsSectionIconPath, closeIconPath, deleteIconPath, editIconPath, refreshIconPath, transactionKindIconPath, transactionTypeIconPath, transactionsNavIconPath } from "@/lib/image-paths";
import {
  DetailHeaderPhotoBackdrop,
  DetailHeaderPhotoStage,
} from "@/components/detail-header-photo";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { convertMinorBetweenCurrencies } from "@/lib/currency";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { SynonymChipsRow } from "@/components/synonym-chip";
import { LinkedBrokerageAccountsMeta } from "@/components/linked-brokerage-accounts-meta";
import { CategoryIconImage } from "@/components/category-icon-image";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import { dateKeyInTimezone, formatInstantDateTimeFriendly, formatInstantDateTimeLabel, formatTransactionDateLabel, formatTransactionTimeLabel, timeInTimezone, todayDateKey } from "@/lib/timezone";
import { useDisplayTimezone } from "@/components/timezone-context";
import { SegmentedSelector } from "@/components/ui/segmented-selector";
import { BuySellAssetModal } from "@/components/buy-sell-asset-modal";
import { EditMarketValueModal } from "@/components/edit-market-value-modal";
import { MobileEditMarketValueScreen } from "@/components/mobile-edit-market-value-screen";
import { AddEditItemFormModal } from "@/components/add-edit-item-form-modal";
import { MobileAssetFieldEditor } from "@/components/mobile-asset-field-editor";
import { type AssetFieldId } from "@/components/mobile-asset-fields";
import { MobileAssetEditScreen } from "@/components/mobile-asset-edit-screen";
import { TappableField } from "@/components/mobile-tappable-field";
import { MobileBottomSheet } from "@/components/mobile-bottom-sheet";
import { MobileAddCheckpointWizard } from "@/components/mobile-add-checkpoint-wizard";
import { FormModal } from "@/components/form-modal";
import { Label } from "@/components/ui/label";
import { AuthInput } from "@/components/ui/auth-input";
import { DateField } from "@/components/ui/form-field";
import { ArrowStepper } from "@/components/arrow-stepper";
import {
  ACTUALIZATION_FREQUENCY_OPTIONS,
  actualizationFrequencyLabel,
  normalizeActualizationFrequency,
  shiftActualizationFrequency,
} from "@/lib/actualization";
import { CardIcon } from "@/components/card-icon";
import { Tooltip } from "@/components/ui/tooltip";
import { downsamplePoints } from "@/lib/downsample";
import { AssetCostChartCanvas } from "@/components/asset-cost-chart-canvas";
import { ConfirmModal } from "@/components/confirm-modal";
import { useMobileOverlayScrollLock } from "@/hooks/use-mobile-overlay-scroll-lock";
import { useMobileSheetSlide } from "@/hooks/use-mobile-sheet-slide";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  toTxDateKey,
  capitalTransferBucket,
  getTxDeltaForItem,
  getRateForDate,
  isMoexItem,
  isCryptoItem,
  formatRub,
} from "@/lib/asset-dynamics-utils";

type ChartPoint = { x: number; y: number; value: number };

function buildLinePath(points: ChartPoint[]) {
  if (points.length === 0) return "";
  const path = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i += 1) path.push(`L ${points[i].x} ${points[i].y}`);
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
  for (let value = minTick; value <= maxTick + step / 2; value += step) ticks.push(value);
  return ticks;
}

function formatChartDate(date: Date) {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear()).slice(-2);
  return `${day}.${month}.${year}`;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysBetween(startKey: string, endKey: string): number {
  const [sy, sm, sd] = startKey.split("-").map(Number);
  const [ey, em, ed] = endKey.split("-").map(Number);
  const start = Date.UTC(sy || 0, (sm || 1) - 1, sd || 1);
  const end = Date.UTC(ey || 0, (em || 1) - 1, ed || 1);
  const diff = Math.max(0, end - start);
  return Math.floor(diff / MS_PER_DAY) + 1;
}

/** Подложка карточек: как на деталях транзакции. */
const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";

const ITEM_SOURCE_LABELS: Record<EntitySource, string> = {
  MANUAL: "Вручную",
  AI: "Финатик",
  IMPORTED: "Импорт",
};

function formatOpenDateFriendly(openDate: string): string {
  const date = new Date(`${openDate}T12:00:00`);
  if (Number.isNaN(date.getTime())) return openDate;
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      ...(sameYear ? {} : { year: "numeric" }),
    })
    .replace(/\s*г\.?\s*$/i, "");
}

/** Блок: сумма и чип валюты после неё (значение в копейках/центах валюты актива). */
function AmountWithCurrency({
  valueCents,
  currencyCode,
  className = "",
  amountStyle,
}: {
  valueCents: number;
  currencyCode: string | null | undefined;
  className?: string;
  amountStyle?: React.CSSProperties;
}) {
  const code = currencyCode ?? "RUB";
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="tabular-nums" style={amountStyle}>
        {formatAmount(valueCents)}
      </span>
      <CurrencyChip code={code} className="shrink-0" />
    </div>
  );
}

const INTEREST_PAYOUT_LABELS: Record<string, string> = {
  END_OF_TERM: "В конце срока",
  MONTHLY: "Ежемесячно",
};

type DetailYields = {
  dateStart: string;
  dateEnd: string;
  daysCount: number;
  annualFactor: number;
  avgDailyRub: number;
  avgDailyCurrency: number | null;
  incomeFromAsset: number;
  expenseForAsset: number;
  incomeFromAssetInCurrency: number | null;
  expenseForAssetInCurrency: number | null;
  investedCents: number;
  currentMarketValueCents: number | null;
  yieldAssetAnnualRub: number | null;
  yieldAssetAnnualCurrency: number | null;
  yieldInvestmentsAnnualRub: number | null;
  yieldInvestmentsAnnualCurrency: number | null;
  hasMarketPrimary: boolean;
  fxProfitRub: number | null;
  incomeRubCents: number;
  expenseRubCents: number;
  investedRubCents: number;
  sellValueRubCents: number | null;
};

function formatPeriodDay(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  return y && m && d ? `${d}.${m}.${y}` : dateKey;
}

function YieldBreakdownRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        {label}
      </span>
      <div className="shrink-0 text-right text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        {children}
      </div>
    </div>
  );
}

function YieldAmount({
  cents,
  currencyCode,
}: {
  cents: number | null;
  currencyCode: string;
}) {
  if (cents == null) {
    return <span>—</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="tabular-nums">{formatAmount(cents)}</span>
      <CurrencyChip code={currencyCode} className="shrink-0" />
    </span>
  );
}

function formatAnnualRateChipLabel(rate: number): string {
  const body = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: Number.isInteger(rate) ? 0 : 1,
    maximumFractionDigits: 1,
  }).format(rate);
  return `${body}% годовых`;
}

function formatYieldPercent(value: number): string {
  const body = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value * 100);
  return `${value > 0 ? "+" : ""}${body}%`;
}

function formatPlanDate(value: string): string {
  const date = new Date(value.includes("T") ? value : `${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatLoanEndSummary(item: ItemOut): string | null {
  if (!(AUTO_PLAN_LOAN_TYPES as readonly string[]).includes(item.type_code)) return null;
  if (!item.deposit_end_date) return null;
  return `до ${formatPlanDate(item.deposit_end_date)}`;
}

const ASSET_INCOME_PLATE_GRADIENT =
  "linear-gradient(135deg, #1B3A32 0%, #16352F 38%, #14152F 100%)";
const ASSET_EXPENSE_PLATE_GRADIENT =
  "linear-gradient(135deg, #3A1F28 0%, #2C1C2A 38%, #14152F 100%)";

function MobileAssetNavLink({
  href,
  shimmerClass,
  background,
  iconSrc,
  label,
  meta,
}: {
  href: string;
  shimmerClass?: string;
  background?: string;
  iconSrc: string;
  label: string;
  meta?: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        surfaceClass,
        shimmerClass,
        "flex w-full items-center gap-3 px-4 py-4 active:opacity-90"
      )}
      style={
        shimmerClass
          ? undefined
          : background
            ? { backgroundImage: background }
            : { backgroundColor: MODAL_BG }
      }
    >
      <NextImage
        src={iconSrc}
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7 shrink-0 object-contain"
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <h3
          className="text-lg font-medium leading-snug"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {label}
        </h3>
        {meta ? <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">{meta}</div> : null}
      </div>
      <ChevronRight
        className="size-5 shrink-0"
        strokeWidth={2}
        style={{ color: PLACEHOLDER_COLOR_DARK }}
        aria-hidden
      />
    </Link>
  );
}

function DetailMetricValue({ children }: { children: ReactNode }) {
  return (
    <span className="text-base font-medium tabular-nums" style={{ color: ACTIVE_TEXT_DARK }}>
      {children}
    </span>
  );
}

function YieldPercentValue({ value }: { value: number }) {
  return (
    <span
      className="text-[22px] font-semibold leading-7 tabular-nums"
      style={
        value >= 0
          ? {
              background: PINK_GRADIENT,
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }
          : { color: RED }
      }
    >
      {formatYieldPercent(value)}
    </span>
  );
}

function MobileAssetDetailCards({
  item,
  yields,
}: {
  item: ItemOut;
  yields: DetailYields | null;
}) {
  const { baseCurrency } = useBaseCurrency();
  const currencyCode = (item.currency_code ?? "RUB").toUpperCase();
  const isCurrencyAsset = currencyCode !== baseCurrency;
  const rentRub = yields?.yieldAssetAnnualRub ?? null;
  const rentCur = isCurrencyAsset ? (yields?.yieldAssetAnnualCurrency ?? null) : null;
  const invRub = yields?.yieldInvestmentsAnnualRub ?? null;
  const invCur = isCurrencyAsset ? (yields?.yieldInvestmentsAnnualCurrency ?? null) : null;
  const showRent = rentRub != null || rentCur != null;
  const showInv = invRub != null || invCur != null;

  const isInterestAsset = (AUTO_PLAN_INTEREST_TYPES as readonly string[]).includes(item.type_code);
  const payoutLabel = item.interest_payout_order
    ? (INTEREST_PAYOUT_LABELS[item.interest_payout_order] ?? null)
    : null;

  const isLoanType = (AUTO_PLAN_LOAN_TYPES as readonly string[]).includes(item.type_code);
  const loanRows: { label: string; value: ReactNode }[] = [];
  if (isLoanType && item.deposit_term_days != null) {
    loanRows.push({
      label: "Срок",
      value: <DetailMetricValue>{item.deposit_term_days} мес.</DetailMetricValue>,
    });
  }

  const showInterestPayoutCard = isInterestAsset && payoutLabel != null;

  const [rentCalcOpen, setRentCalcOpen] = useState(false);
  const [invCalcOpen, setInvCalcOpen] = useState(false);

  if (!showRent && !showInv && !showInterestPayoutCard && loanRows.length === 0) return null;

  const detailPlate = (
    title: string,
    value: ReactNode,
    key?: string,
    breakdown?: ReactNode
  ) => (
    <section
      key={key ?? title}
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <h2 className="truncate text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        {title}
      </h2>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{value}</div>
      {breakdown}
    </section>
  );

  const yieldPlate = (
    title: string,
    values: ReactNode,
    calcOpen: boolean,
    onToggleCalc: () => void,
    breakdown: ReactNode
  ) => (
    <section
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {title}
        </h2>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
          {values}
        </div>
      </div>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 text-left active:opacity-80"
        aria-expanded={calcOpen}
        onClick={onToggleCalc}
      >
        <span className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {calcOpen ? "Скрыть расчет" : "Показать расчет"}
        </span>
        {calcOpen ? (
          <ChevronUp className="size-4 shrink-0" strokeWidth={2} style={{ color: PLACEHOLDER_COLOR_DARK }} />
        ) : (
          <ChevronDown className="size-4 shrink-0" strokeWidth={2} style={{ color: PLACEHOLDER_COLOR_DARK }} />
        )}
      </button>
      {calcOpen ? breakdown : null}
    </section>
  );

  const periodLabel = yields
    ? `${formatPeriodDay(yields.dateStart)} — ${formatPeriodDay(yields.dateEnd)} · ${yields.daysCount} дн.`
    : null;
  const annualLabel = yields && yields.daysCount > 0
    ? `365 / ${yields.daysCount}`
    : null;

  const rentBreakdown = yields && showRent ? (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
      <p className="text-xs leading-snug" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        (Доход − Расход{yields.fxProfitRub ? " + Курсовые разницы" : ""}) / Среднедневная стоимость × {annualLabel}
      </p>
      {rentRub != null ? (
        <div className="flex flex-col gap-1.5">
          {isCurrencyAsset ? (
            <span className="text-xs font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>{baseCurrency}</span>
          ) : null}
          <YieldBreakdownRow label="Доход">
            <YieldAmount cents={yields.incomeRubCents} currencyCode={baseCurrency} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Расход">
            <YieldAmount cents={yields.expenseRubCents} currencyCode={baseCurrency} />
          </YieldBreakdownRow>
          {yields.fxProfitRub != null && yields.fxProfitRub !== 0 ? (
            <YieldBreakdownRow label="Курсовые разницы">
              <YieldAmount cents={yields.fxProfitRub} currencyCode={baseCurrency} />
            </YieldBreakdownRow>
          ) : null}
          <YieldBreakdownRow label="Среднедневная стоимость">
            <YieldAmount cents={Math.round(yields.avgDailyRub * 100)} currencyCode={baseCurrency} />
          </YieldBreakdownRow>
        </div>
      ) : null}
      {rentCur != null && yields.incomeFromAssetInCurrency != null && yields.expenseForAssetInCurrency != null && yields.avgDailyCurrency != null ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>{currencyCode}</span>
          <YieldBreakdownRow label="Доход">
            <YieldAmount cents={Math.round(yields.incomeFromAssetInCurrency * 100)} currencyCode={currencyCode} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Расход">
            <YieldAmount cents={Math.round(yields.expenseForAssetInCurrency * 100)} currencyCode={currencyCode} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Среднедневная стоимость">
            <YieldAmount cents={Math.round(yields.avgDailyCurrency * 100)} currencyCode={currencyCode} />
          </YieldBreakdownRow>
        </div>
      ) : null}
      {periodLabel ? (
        <YieldBreakdownRow label="Период">
          <span className="tabular-nums">{periodLabel}</span>
        </YieldBreakdownRow>
      ) : null}
      {rentRub != null && yields.avgDailyRub > 0 && yields.daysCount > 0 ? (
        <p className="break-words text-xs leading-snug tabular-nums" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          (({formatAmount(yields.incomeRubCents)} − {formatAmount(yields.expenseRubCents)}
          {yields.fxProfitRub ? ` + ${formatAmount(yields.fxProfitRub)}` : ""}) / {formatAmount(Math.round(yields.avgDailyRub * 100))}) × 365 / {yields.daysCount} = {formatYieldPercent(rentRub)}
        </p>
      ) : null}
    </div>
  ) : null;

  const invBreakdown = yields && showInv ? (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
      <p className="text-xs leading-snug" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        ((Доход − Расход) + (Стоимость продажи − Вложения)) / Вложения × {annualLabel}
      </p>
      {invRub != null ? (
        <div className="flex flex-col gap-1.5">
          {isCurrencyAsset ? (
            <span className="text-xs font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>{baseCurrency}</span>
          ) : null}
          <YieldBreakdownRow label="Доход">
            <YieldAmount cents={yields.incomeRubCents} currencyCode={baseCurrency} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Расход">
            <YieldAmount cents={yields.expenseRubCents} currencyCode={baseCurrency} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Стоимость продажи">
            <YieldAmount cents={yields.sellValueRubCents} currencyCode={baseCurrency} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Вложения">
            <YieldAmount cents={yields.investedRubCents} currencyCode={baseCurrency} />
          </YieldBreakdownRow>
        </div>
      ) : null}
      {invCur != null && yields.incomeFromAssetInCurrency != null && yields.expenseForAssetInCurrency != null ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>{currencyCode}</span>
          <YieldBreakdownRow label="Доход">
            <YieldAmount cents={Math.round(yields.incomeFromAssetInCurrency * 100)} currencyCode={currencyCode} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Расход">
            <YieldAmount cents={Math.round(yields.expenseForAssetInCurrency * 100)} currencyCode={currencyCode} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Стоимость продажи">
            <YieldAmount cents={yields.currentMarketValueCents} currencyCode={currencyCode} />
          </YieldBreakdownRow>
          <YieldBreakdownRow label="Вложения">
            <YieldAmount cents={yields.investedCents} currencyCode={currencyCode} />
          </YieldBreakdownRow>
        </div>
      ) : null}
      {periodLabel ? (
        <YieldBreakdownRow label="Период">
          <span className="tabular-nums">{periodLabel}</span>
        </YieldBreakdownRow>
      ) : null}
      {invRub != null && yields.investedRubCents > 0 && yields.daysCount > 0 ? (
        <p className="break-words text-xs leading-snug tabular-nums" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          (({formatAmount(yields.incomeRubCents)} − {formatAmount(yields.expenseRubCents)}) + ({yields.sellValueRubCents != null ? formatAmount(yields.sellValueRubCents) : "—"} − {formatAmount(yields.investedRubCents)})) / {formatAmount(yields.investedRubCents)} × 365 / {yields.daysCount} = {formatYieldPercent(invRub)}
        </p>
      ) : null}
    </div>
  ) : null;

  return (
    <>
      {showRent
        ? yieldPlate(
            "Рентабельность",
            <>
              {rentRub != null ? <YieldPercentValue value={rentRub} /> : null}
              {rentCur != null ? <YieldPercentValue value={rentCur} /> : null}
            </>,
            rentCalcOpen,
            () => setRentCalcOpen((open) => !open),
            rentBreakdown
          )
        : null}
      {showInv
        ? yieldPlate(
            "Доходность вложений",
            <>
              {invRub != null ? <YieldPercentValue value={invRub} /> : null}
              {invCur != null ? <YieldPercentValue value={invCur} /> : null}
            </>,
            invCalcOpen,
            () => setInvCalcOpen((open) => !open),
            invBreakdown
          )
        : null}
      {showInterestPayoutCard
        ? detailPlate("Выплата процентов", <DetailMetricValue>{payoutLabel}</DetailMetricValue>)
        : null}
      {loanRows.map((row) => detailPlate(row.label, row.value, row.label))}
    </>
  );
}

export default function AssetDetailPage() {
  const params = useParams();
  const router = useRouter();
  const toast = useToast();
  const { isDesktop: viewportIsDesktop } = useSidebar();
  const { baseCurrency } = useBaseCurrency();
  /** Карточка актива: на desktop тот же UI, что на mobile. */
  const isDesktop = false;
  const id = params?.id != null ? Number(params.id) : NaN;
  const [item, setItem] = useState<ItemOut | null>(null);
  const [costs, setCosts] = useState<ItemCostsOut | null>(null);
  const [marketValues, setMarketValues] = useState<ItemMarketValueOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [savingFrequency, setSavingFrequency] = useState(false);
  const [costHistoryOpen, setCostHistoryOpen] = useState<"balance" | "acquisition" | "invested" | "market" | null>(null);
  const [pendingPrimaryKind, setPendingPrimaryKind] = useState<PrimaryValueKind | null>(null);
  const [confirmingPrimary, setConfirmingPrimary] = useState(false);
  const primaryConfirmSheetOpen = !viewportIsDesktop && pendingPrimaryKind != null;
  const primaryConfirmSheet = useMobileSheetSlide(primaryConfirmSheetOpen, 320, "bottom");
  useMobileOverlayScrollLock(primaryConfirmSheet.shouldRender);
  const costHistoryInitializedForItemIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!item) return;
    if (costHistoryInitializedForItemIdRef.current !== item.id) {
      costHistoryInitializedForItemIdRef.current = item.id;
      const kind = item.primary_value_kind ?? "BALANCE";
      setCostHistoryOpen(
        kind === "MARKET" ? "market" : kind === "ACQUISITION" ? "acquisition" : kind === "INVESTED" ? "invested" : "balance"
      );
    }
  }, [item]);
  const [costRowHover, setCostRowHover] = useState<"balance" | "acquisition" | "invested" | "market" | null>(null);
  const [buySellModalOpen, setBuySellModalOpen] = useState(false);
  const [editMarketValueModalOpen, setEditMarketValueModalOpen] = useState(false);
  const [allItems, setAllItems] = useState<ItemOut[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [itemTxCounts, setItemTxCounts] = useState<Map<number, number>>(new Map());
  const [counterpartyTxCounts, setCounterpartyTxCounts] = useState<Map<number, number>>(new Map());
  const [quantityHistoryTx, setQuantityHistoryTx] = useState<TransactionOut[]>([]);
  const [loadingQuantityHistory, setLoadingQuantityHistory] = useState(false);
  const [quantityHistoryFailed, setQuantityHistoryFailed] = useState(false);
  const [costHistoryData, setCostHistoryData] = useState<ItemCostHistoryOut | null>(null);
  const [loadingCostHistory, setLoadingCostHistory] = useState(false);
  const [dynamicsTxs, setDynamicsTxs] = useState<TransactionOut[]>([]);
  /** Есть плановые по активу (включая будущие даты — для плашки «Плановые операции»). */
  const [hasPlannedOpsForAsset, setHasPlannedOpsForAsset] = useState(false);
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>({});
  const [loadingDynamics, setLoadingDynamics] = useState(false);
  const [dynamicsRefreshKey, setDynamicsRefreshKey] = useState(0);
  const silentDynamicsRefreshRef = useRef(false);
  const [iconFormat, setIconFormat] = useState<"png" | null>("png");
  const [itemPhotoUploading, setItemPhotoUploading] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editScreenOpen, setEditScreenOpen] = useState(false);
  const [editingField, setEditingField] = useState<AssetFieldId | null>(null);
  const [currencies, setCurrencies] = useState<CurrencyOut[]>([]);
  const itemPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [costChartCurrency, setCostChartCurrency] = useState<"RUB" | "CURRENCY">("RUB");
  // Для инвалютного актива по умолчанию показываем график в валюте счёта (стабильная сумма), RUB пересчитывается по курсу на дату.
  const [quantityBlockOpen, setQuantityBlockOpen] = useState(false);
  const qtyChartContainerRef = useRef<HTMLDivElement | null>(null);
  const qtyChartSvgRef = useRef<SVGSVGElement | null>(null);
  const qtyChartTooltipRef = useRef<HTMLDivElement | null>(null);
  const [qtyChartSize, setQtyChartSize] = useState({ width: 720, height: 280 });
  const [qtyChartHoverIndex, setQtyChartHoverIndex] = useState<number | null>(null);
  const [qtyChartTooltipLeft, setQtyChartTooltipLeft] = useState<number | null>(null);
  const [qtyChartContainerReady, setQtyChartContainerReady] = useState(false);
  const [rentabilityOpen, setRentabilityOpen] = useState<"income" | "expense" | null>(null);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [checkpoints, setCheckpoints] = useState<BalanceCheckpointOut[]>([]);
  /** Мобильная шторка контрольных точек. */
  const [mobileListSheet, setMobileListSheet] = useState<"checkpoints" | null>(null);
  /** Сколько КТ показывать в мобильном блоке (старт 3, «Показать ещё» +5). */
  const [mobileCheckpointVisibleCount, setMobileCheckpointVisibleCount] = useState(3);
  /** Раскрытая карточка КТ на мобильном (кнопки редактировать / удалить). */
  const [mobileCheckpointExpandedId, setMobileCheckpointExpandedId] = useState<number | null>(null);
  /** Раскрытие остальных стоимостей под основной карточкой (как split / привязанные карты). */
  const [mobileCostValuesExpanded, setMobileCostValuesExpanded] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [checkpointWizardOpen, setCheckpointWizardOpen] = useState(false);
  const [checkpointEditId, setCheckpointEditId] = useState<number | null>(null);
  const { timezone: displayTimezone } = useDisplayTimezone();
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closeDate, setCloseDate] = useState(() => getTodayDateKey());
  const [closeDialogError, setCloseDialogError] = useToastErrorState();
  const [editClosedAtOpen, setEditClosedAtOpen] = useState(false);
  const [editClosedAtDate, setEditClosedAtDate] = useState("");
  const [editClosedAtError, setEditClosedAtError] = useToastErrorState();
  const [savingClosedAt, setSavingClosedAt] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!Number.isFinite(id)) return;
    if (!silent) setLoading(true);
    setLoadFailed(false);
    setQuantityHistoryFailed(false);
    try {
      const itemRes = await fetchItem(id);
      setItem(itemRes);
      const [costsRes, marketRes] = await Promise.all([
        fetchItemCosts(id),
        fetchItemMarketValues(id),
      ]);
      setCosts(costsRes);
      setMarketValues(marketRes);
      if ((itemRes.primary_value_kind ?? "BALANCE") === "BALANCE") {
        try {
          const list = await fetchItemBalanceCheckpoints(itemRes.id);
          setCheckpoints(list);
        } catch {
          setCheckpoints([]);
        }
      } else {
        setCheckpoints([]);
      }
      if (itemRes.instrument_id) {
        setLoadingQuantityHistory(true);
        try {
          const [pageRelated, pageByItems] = await Promise.all([
            fetchTransactionsPage({ related_item_ids: [itemRes.id], limit: 200 }),
            fetchTransactionsPage({ item_ids: [itemRes.id], limit: 200 }),
          ]);
          const byId = new Map<number, TransactionOut>();
          [...pageRelated.items, ...pageByItems.items].forEach((tx) => byId.set(tx.id, tx));
          const list = Array.from(byId.values()).filter(
            (tx) =>
              (tx.asset_link_type === "ASSET_PURCHASE" || tx.asset_link_type === "ASSET_SALE" || tx.direction === "TRANSFER") &&
              ((tx.related_item_id === itemRes.id && (tx.primary_quantity_lots != null || tx.primary_quantity_units != null)) ||
                (tx.counterparty_item_id === itemRes.id && (tx.counterparty_quantity_lots != null || tx.counterparty_quantity_units != null)) ||
                (tx.primary_item_id === itemRes.id && (tx.primary_quantity_lots != null || tx.primary_quantity_units != null)))
          );
          setQuantityHistoryTx(list);
        } catch (e: unknown) {
          setQuantityHistoryTx([]);
          setQuantityHistoryFailed(true);
          toast.error({
            title: "Не удалось загрузить историю операций",
            text: (e as Error)?.message ?? "Попробуйте обновить страницу.",
          });
        } finally {
          setLoadingQuantityHistory(false);
        }
      } else {
        setQuantityHistoryTx([]);
      }
    } catch (e: any) {
      setLoadFailed(true);
      toast.error({
        title: "Не удалось загрузить актив",
        text: e?.message ?? "Попробуйте обновить страницу.",
      });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id, toast]);

  const askConfirm = useCallback((title: string, message: string): Promise<boolean> => {
    if (typeof window === "undefined") {
      // SSR / safety fallback: don't block, just resolve false
      return Promise.resolve(false);
    }
    // Простое системное подтверждение только для детальной страницы
    const ok = window.confirm(message ? `${title}\n\n${message}` : title);
    return Promise.resolve(ok);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadItemsAndCounterparties = useCallback(async () => {
    try {
      const [itemsRes, cpRes, itemCounts, cpCounts] = await Promise.all([
        fetchItems(),
        fetchCounterparties(),
        fetchItemTransactionCounts().catch(() => ({}) as Record<string, number>),
        fetchCounterpartyTransactionCounts().catch(() => ({}) as Record<string, number>),
      ]);
      setAllItems(itemsRes);
      setCounterparties(cpRes);
      const itemMap = new Map<number, number>();
      Object.entries(itemCounts).forEach(([key, count]) => itemMap.set(Number(key), count));
      setItemTxCounts(itemMap);
      const cpMap = new Map<number, number>();
      Object.entries(cpCounts).forEach(([key, count]) => cpMap.set(Number(key), count));
      setCounterpartyTxCounts(cpMap);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if ((buySellModalOpen && item?.instrument_id) || editScreenOpen) {
      loadItemsAndCounterparties();
    }
  }, [buySellModalOpen, item?.instrument_id, editScreenOpen, loadItemsAndCounterparties]);

  useEffect(() => {
    const needsCounterparties =
      item?.counterparty_id != null ||
      (item?.linked_brokerage_accounts?.some((l) => l.bank_counterparty_id != null) ?? false);
    if (!needsCounterparties) return;
    if (counterparties.length > 0) return;
    loadItemsAndCounterparties();
  }, [
    item?.counterparty_id,
    item?.linked_brokerage_accounts,
    counterparties.length,
    loadItemsAndCounterparties,
  ]);

  const refetchCostHistory = useCallback(async (silent = false) => {
    if (!item?.id || !item?.open_date) return;
    if (!silent) setLoadingCostHistory(true);
    try {
      const dateFrom = item.open_date ?? undefined;
      const dateTo = item.closed_at ? item.closed_at.slice(0, 10) : todayDateKey(displayTimezone);
      const data = await fetchItemCostHistory(item.id, {
        date_from: dateFrom,
        date_to: dateTo,
        max_points: 200,
      });
      setCostHistoryData(data);
    } catch {
      setCostHistoryData(null);
    } finally {
      if (!silent) setLoadingCostHistory(false);
    }
  }, [item?.id, item?.open_date, item?.closed_at, displayTimezone]);

  usePullToRefresh(async () => {
    silentDynamicsRefreshRef.current = true;
    setDynamicsRefreshKey((key) => key + 1);
    await Promise.all([load(true), loadItemsAndCounterparties(), refetchCostHistory(true)]);
  });

  /** Границы графика стоимости: от даты появления актива до текущего дня. */
  const mobileCostPeriodBounds = useMemo((): [string, string] => {
    const end = item?.closed_at ? item.closed_at.slice(0, 10) : todayDateKey(displayTimezone);
    const start = item?.open_date ?? end;
    return [start, end];
  }, [item?.open_date, item?.closed_at, displayTimezone]);

  const openCheckpointModal = useCallback((editId: number | null) => {
    setCheckpointEditId(editId);
    setCheckpointWizardOpen(true);
  }, []);

  const deleteCheckpoint = useCallback(async (checkpointId: number) => {
    if (!item?.id) return;
    try {
      await deleteBalanceCheckpoint(item.id, checkpointId);
      const list = await fetchItemBalanceCheckpoints(item.id);
      setCheckpoints(list);
      refetchCostHistory();
    } catch {
      // ignore
    }
  }, [item?.id, refetchCostHistory]);

  useEffect(() => {
    if (!item?.id || !item?.open_date) {
      setCostHistoryData(null);
      return;
    }
    let cancelled = false;
    setLoadingCostHistory(true);
    const dateFrom = item.open_date ?? undefined;
    const dateTo = item.closed_at ? item.closed_at.slice(0, 10) : todayDateKey(displayTimezone);
    fetchItemCostHistory(item.id, {
      date_from: dateFrom,
      date_to: dateTo,
      max_points: 200,
    })
      .then((data) => {
        if (!cancelled) setCostHistoryData(data);
      })
      .catch(() => {
        if (!cancelled) setCostHistoryData(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingCostHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [item?.id, item?.open_date, item?.closed_at, displayTimezone]);

  useEffect(() => {
    if (!item?.id) {
      silentDynamicsRefreshRef.current = false;
      setDynamicsTxs([]);
      setHasPlannedOpsForAsset(false);
      setFxRatesByDate({});
      return;
    }
    let cancelled = false;
    const itemId = item.id;
    const openDate = item.open_date;
    const silent = silentDynamicsRefreshRef.current;

    const loadDynamics = () => {
      if (cancelled) return;
      if (!silent) setLoadingDynamics(true);
      const dateEnd = todayDateKey();
      const dateStart = openDate ?? dateEnd;
      const txFilters = {
        include_deleted: true as const,
        date_from: dateStart,
        date_to: dateEnd,
      };
      // Плановые часто в будущем — для плашки не режем date_to.
      const plannedFilters = {
        transaction_type: ["PLANNED" as const],
        date_from: dateStart,
      };
      Promise.all([
        // Операции, где актив участвует как счёт / related / назначение перевода.
        Promise.all([
          fetchAllTransactionsPaged({ ...txFilters, item_ids: [itemId] }),
          fetchAllTransactionsPaged({ ...txFilters, related_item_ids: [itemId] }),
          fetchAllTransactionsPaged({
            ...txFilters,
            transfer_destination_item_ids: [itemId],
          }),
        ]).then((chunks) => {
          const byId = new Map<number, (typeof chunks)[0][number]>();
          chunks.flat().forEach((tx) => byId.set(tx.id, tx));
          return Array.from(byId.values());
        }),
        Promise.all([
          fetchAllTransactionsPaged({ ...plannedFilters, item_ids: [itemId] }),
          fetchAllTransactionsPaged({ ...plannedFilters, related_item_ids: [itemId] }),
          fetchAllTransactionsPaged({
            ...plannedFilters,
            transfer_destination_item_ids: [itemId],
          }),
        ]).then((chunks) => {
          const byId = new Map<number, (typeof chunks)[0][number]>();
          chunks.flat().forEach((tx) => {
            if (tx.deleted_at == null) byId.set(tx.id, tx);
          });
          return byId.size > 0;
        }),
        fetchCategories(),
        fetchItems(),
        fetchCounterparties(),
      ])
        .then(([txs, hasPlanned, cats, itemsRes, cpRes]) => {
          if (cancelled) return;
          setDynamicsTxs(txs);
          setHasPlannedOpsForAsset(hasPlanned);
          setCategories(cats ?? []);
          setAllItems(itemsRes ?? []);
          setCounterparties(cpRes ?? []);
          const dateSet = new Set<string>([dateStart, dateEnd]);
          txs.forEach((tx) => {
            const d = toTxDateKey(tx.transaction_date, tx.timezone);
            if (d && d > dateStart && d <= dateEnd) dateSet.add(d);
          });
          const dates = Array.from(dateSet).sort();
          if (dates.length === 0) return Promise.resolve(undefined);
          return fetchFxRatesBatch(dates).then((rates) => {
            if (!cancelled) setFxRatesByDate(rates ?? {});
          });
        })
        .catch(() => {
          if (!cancelled) {
            setDynamicsTxs([]);
            setHasPlannedOpsForAsset(false);
            setFxRatesByDate({});
          }
        })
        .finally(() => {
          if (!cancelled) {
            silentDynamicsRefreshRef.current = false;
            setLoadingDynamics(false);
          }
        });
    };

    // Не стартуем тяжёлые memos/fetch в тот же тик, что первый скролл.
    const ric = window.requestIdleCallback?.bind(window);
    let idleId: number | undefined;
    let timeoutId: number | undefined;
    if (silent) {
      loadDynamics();
    } else if (ric) {
      idleId = ric(() => loadDynamics(), { timeout: 2000 });
    } else {
      timeoutId = window.setTimeout(loadDynamics, 400);
    }

    return () => {
      cancelled = true;
      if (idleId != null) window.cancelIdleCallback?.(idleId);
      if (timeoutId != null) window.clearTimeout(timeoutId);
    };
  }, [item?.id, item?.open_date, dynamicsRefreshKey]);

  // Курсы на даты cost-history. fxRatesByDate НЕ в deps — иначе каждый setState
  // перезапускает эффект и каскадом пересчитывает всю страницу (фриз при скролле).
  const fxRatesByDateRef = useRef(fxRatesByDate);
  fxRatesByDateRef.current = fxRatesByDate;
  const fxRequestedDatesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    fxRequestedDatesRef.current.clear();
  }, [item?.id, baseCurrency]);

  useEffect(() => {
    if (!item?.id || !costHistoryData?.points?.length) return;
    const currencyCode = (item.currency_code ?? "RUB").toUpperCase();
    if (currencyCode === baseCurrency) return;

    const existing = new Set([
      ...Object.keys(fxRatesByDateRef.current),
      ...fxRequestedDatesRef.current,
    ]);
    const missingDates = costHistoryData.points
      .map((p) => p.date)
      .filter((d) => d && !existing.has(d));
    if (missingDates.length === 0) return;

    missingDates.forEach((d) => fxRequestedDatesRef.current.add(d));
    let cancelled = false;
    fetchFxRatesBatch(missingDates).then((rates) => {
      if (cancelled || !rates || Object.keys(rates).length === 0) return;
      setFxRatesByDate((prev) => ({ ...prev, ...rates }));
    });
    return () => {
      cancelled = true;
    };
  }, [item?.id, item?.currency_code, costHistoryData?.points, baseCurrency]);

  const todayKey = todayDateKey(displayTimezone);
  /** Конечная дата периода: для закрытого актива — дата закрытия, иначе сегодня (для графика, рентабельности, доходности). */
  const effectiveEndDate = item?.closed_at ? item.closed_at.slice(0, 10) : todayKey;
  const sortedFxRateDateKeys = useMemo(() => Object.keys(fxRatesByDate).sort(), [fxRatesByDate]);
  const categoryLookup = useMemo(() => buildCategoryLookup(categories), [categories]);
  const itemsById = useMemo(() => {
    const map = new Map<number, ItemOut>();
    allItems.forEach((it) => map.set(it.id, it));
    if (item) map.set(item.id, item);
    return map;
  }, [allItems, item]);
  /** Банковские карты, привязанные к текущему счёту. */
  const linkedCards = useMemo(() => {
    if (!item?.id) return [] as ItemOut[];
    return allItems
      .filter(
        (it) =>
          !it.closed_at &&
          !it.archived_at &&
          it.card_account_id === item.id &&
          (it.type_code === "bank_card" || BANK_CARD_TYPE_CODES.includes(it.type_code ?? ""))
      )
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }, [allItems, item?.id]);
  /**
   * Динамика грузит операции актива с include_deleted (для истории),
   * но для расчётов динамики/потоков/сальдо удалённые операции учитывать нельзя.
   */
  const dynamicsTxsActive = useMemo(
    () => dynamicsTxs.filter((tx) => tx.deleted_at == null),
    [dynamicsTxs]
  );
  const incomeTxsForAsset = useMemo(() => {
    if (!item?.id) return [];
    return dynamicsTxsActive
      .filter((tx) => tx.related_item_id === item.id && tx.asset_link_type === "ASSET_INCOME")
      .sort((a, b) => (toTxDateKey(b.transaction_date)).localeCompare(toTxDateKey(a.transaction_date)));
  }, [item?.id, dynamicsTxsActive]);
  const expenseTxsForAsset = useMemo(() => {
    if (!item?.id) return [];
    return dynamicsTxsActive
      .filter((tx) => tx.related_item_id === item.id && tx.asset_link_type === "ASSET_EXPENSE")
      .sort((a, b) => (toTxDateKey(b.transaction_date)).localeCompare(toTxDateKey(a.transaction_date)));
  }, [item?.id, dynamicsTxsActive]);
  /** Транзакции, влияющие на остаток актива/обязательства (primary/counterparty/card). */
  const txsForAssetBalance = useMemo(() => {
    if (!item?.id) return [];
    return dynamicsTxsActive
      .filter((tx) => getTxDeltaForItem(tx, item.id, item.kind, item.currency_code) !== null)
      .sort((a, b) => {
        const dateCmp = toTxDateKey(b.transaction_date).localeCompare(toTxDateKey(a.transaction_date));
        if (dateCmp !== 0) return dateCmp;
        return (b.created_at ?? "").localeCompare(a.created_at ?? "");
      });
  }, [item?.id, item?.kind, item?.currency_code, dynamicsTxsActive]);
  const showPlannedNavCard = hasPlannedOpsForAsset;
  const checkpointsSortedDesc = useMemo(
    () => [...checkpoints].sort((a, b) => b.checkpoint_at.localeCompare(a.checkpoint_at)),
    [checkpoints]
  );
  // Only traded instruments include purchases in the investment drill-down.
  const includePurchases = item?.instrument_id != null && (isMoexItem(item) || isCryptoItem(item));
  const investmentAmount = costs ? costs.invested_rub - (includePurchases ? 0 : costs.acquisition_rub) : 0;
  const hasInvestment = investmentAmount !== 0 || dynamicsTxsActive.some(
    (tx) => !!item && !tx.is_split_parent && tx.related_item_id === item.id && tx.asset_link_type === "ASSET_INVESTMENT"
  );

  /** Дата и время транзакции в текущем поясе. Полночь без отдельного времени. */
  function formatTxDateCell(transactionDate: string | null | undefined, txTimezone?: string | null) {
    if (!transactionDate?.trim()) return "—";
    const raw = transactionDate.trim();
    const dateKey = toTxDateKey(raw, txTimezone);
    if (!dateKey) return "—";
    const [y, m, d] = dateKey.split("-");
    const dateLabel = y && m && d ? `${d}.${m}.${y}` : raw;
    const timeLabel = formatTransactionTimeLabel(raw, txTimezone);
    if (!timeLabel) return dateLabel;
    return (
      <>
        {dateLabel}
        <br />
        <span className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK, fontWeight: 400 }}>{timeLabel}</span>
      </>
    );
  }
  const latestRatesByCurrency = useMemo(() => {
    const map = new Map<string, { dateKey: string; rate: number }>();
    Object.entries(fxRatesByDate).forEach(([dateKey, rates]) => {
      rates.forEach((r) => {
        if (r.rate > 0 && (!map.has(r.char_code) || dateKey > map.get(r.char_code)!.dateKey)) {
          map.set(r.char_code, { dateKey, rate: r.rate });
        }
      });
    });
    return map;
  }, [fxRatesByDate]);

  const getRateToBaseForDate = useCallback(
    (dateKey: string, currencyCodeParam?: string | null): number | null => {
      const from = (currencyCodeParam ?? item?.currency_code ?? "RUB").toUpperCase();
      if (from === baseCurrency) return 1;
      const rFrom = getRateForDate(
        fxRatesByDate,
        dateKey,
        from,
        latestRatesByCurrency,
        todayKey,
        sortedFxRateDateKeys
      );
      if (rFrom == null) return null;
      if (baseCurrency === "RUB") return rFrom;
      const rBase = getRateForDate(
        fxRatesByDate,
        dateKey,
        baseCurrency,
        latestRatesByCurrency,
        todayKey,
        sortedFxRateDateKeys
      );
      if (rBase == null || rBase <= 0) return null;
      return rFrom / rBase;
    },
    [
      item?.currency_code,
      baseCurrency,
      fxRatesByDate,
      latestRatesByCurrency,
      todayKey,
      sortedFxRateDateKeys,
    ]
  );

  // Динамика по периоду (дата начала = дата появления актива, конец = дата закрытия или сегодня). Отдельно для балансовой и рыночной стоимости — для плашек в соответствующих разделах.
  const dynamicsByMode = useMemo(() => {
    if (!item || !costs) return { balance: null as unknown as ReturnType<typeof buildOne>, market: null as unknown as ReturnType<typeof buildOne>, primary: null as unknown as ReturnType<typeof buildOne> };
    const it = item;
    const c = costs;
    const dateStart = it.open_date ?? todayKey;
    const dateEnd = effectiveEndDate;
    const currencyCode = (it.currency_code ?? "RUB").toUpperCase();
    const points = costHistoryData?.points ?? [];
    const startPoint = points.find((p) => p.date === dateStart) ?? points.filter((p) => p.date <= dateStart).pop() ?? null;
    const endPoint = points.find((p) => p.date === dateEnd) ?? points.filter((p) => p.date <= dateEnd).pop() ?? null;

    const getRate = (dateKey: string): number | null =>
      getRateToBaseForDate(dateKey, currencyCode);

    const isMarketOrCrypto = isMoexItem(it) || isCryptoItem(it);

    const txsInRange = (() => {
      const included = dynamicsTxsActive.filter((tx) => {
        const d = toTxDateKey(tx.transaction_date);
        if (d <= dateStart || d > dateEnd) return false;
        const delta = getTxDeltaForItem(tx, it.id, it.kind, it.currency_code);
        if (delta !== null) return true;
        if (isMarketOrCrypto && tx.related_item_id === it.id) return true;
        return false;
      });
      return included
        .map((tx) => {
          const res = getTxDeltaForItem(tx, it.id, it.kind, it.currency_code);
          if (res !== null) return { tx, deltaCents: res.deltaCents, inCurrency: res.inCurrency };
          if (isMarketOrCrypto && tx.related_item_id === it.id) {
            const inCurrency = currencyCode !== baseCurrency;
            return { tx, deltaCents: tx.amount ?? 0, inCurrency };
          }
          return { tx, deltaCents: 0, inCurrency: false };
        })
        .sort((a, b) => toTxDateKey(a.tx.transaction_date, a.tx.timezone).localeCompare(toTxDateKey(b.tx.transaction_date, b.tx.timezone)));
    })();

    let totalIncomeRub = 0;
    let totalExpenseRub = 0;
    let totalIncomeCur = 0;
    let totalExpenseCur = 0;
    let totalTransferRub = 0;
    let totalTransferCur = 0;
    let totalSaleRub = 0;
    let totalSaleCur = 0;
    const isCrypto = isCryptoItem(it);
    txsInRange.forEach(({ tx, deltaCents, inCurrency }) => {
      const d = toTxDateKey(tx.transaction_date, tx.timezone);
      const rate = currencyCode !== baseCurrency ? getRate(d) : null;
      let curUnits: number | null = null;
      let rubCents: number;
      if (currencyCode === baseCurrency) {
        rubCents = deltaCents;
      } else {
        if (inCurrency) {
          curUnits = deltaCents / 100;
          rubCents = rate != null ? Math.round(curUnits * rate * 100) : 0;
        } else {
          curUnits = rate != null ? (deltaCents / 100) / rate : null;
          rubCents = curUnits != null && rate != null ? Math.round(curUnits * rate * 100) : 0;
        }
      }
      if (tx.direction === "TRANSFER") {
        const bucket = capitalTransferBucket(tx, it.id, it.primary_value_kind, isMarketOrCrypto);
        if (bucket === "skip") return;
        if (bucket === "purchase") {
          totalExpenseRub += Math.abs(rubCents);
          if (curUnits != null) totalExpenseCur += Math.abs(curUnits);
          return;
        }
        if (bucket === "sale") {
          totalSaleRub += Math.abs(rubCents);
          if (curUnits != null) totalSaleCur += Math.abs(curUnits);
          return;
        }
        totalTransferRub += rubCents;
        if (curUnits != null) totalTransferCur += curUnits;
        return;
      }
      if (tx.direction === "INCOME") {
        totalIncomeRub += rubCents;
        if (curUnits != null) totalIncomeCur += curUnits;
        if (isMarketOrCrypto && tx.related_item_id === it.id && tx.asset_link_type === "ASSET_SALE") {
          totalSaleRub += rubCents;
          if (curUnits != null) totalSaleCur += curUnits;
        }
        return;
      }
      if (tx.direction === "EXPENSE") {
        totalExpenseRub += Math.abs(rubCents);
        if (curUnits != null) totalExpenseCur += Math.abs(curUnits);
      }
    });

    const displayFlowRub = totalExpenseRub - totalIncomeRub + totalTransferRub;
    const displayFlowCur = totalExpenseCur - totalIncomeCur + totalTransferCur;
    const netFlowRub = displayFlowRub;
    const netFlowCur = displayFlowCur;
    // Поток в рублях в том же знаке, что в плашках: Доходы (+), Расходы (−), Переводы (±). Тогда На начало + chipFlowRub + courseDiffRub = На конец.
    const chipFlowRub = totalIncomeRub - totalExpenseRub + totalTransferRub;

    let totalBuyQty = 0;
    let totalSellQty = 0;
    if (isMarketOrCrypto) {
      const getTxQty = (tx: TransactionOut) => {
        if (tx.related_item_id === it.id) return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
        if (tx.counterparty_item_id === it.id || tx.counterparty_card_item_id === it.id) return isCrypto ? (tx.counterparty_quantity_units ?? 0) : (tx.counterparty_quantity_lots ?? 0);
        if (tx.primary_item_id === it.id || tx.primary_card_item_id === it.id) return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
        return 0;
      };
      const getIsBuy = (tx: TransactionOut) => {
        if (tx.related_item_id === it.id) return tx.asset_link_type === "ASSET_PURCHASE";
        if (tx.counterparty_item_id === it.id || tx.counterparty_card_item_id === it.id) return true;
        return false;
      };
      txsInRange.forEach(({ tx }) => {
        const qty = getTxQty(tx);
        if (getIsBuy(tx)) totalBuyQty += qty;
        else totalSellQty += qty;
      });
    }

    function buildOne(primaryValueKind: PrimaryValueKind) {
      const isBalanceMode = primaryValueKind !== "MARKET";
      const isMarketMode = primaryValueKind === "MARKET";
      const valueFromPoint = (p: { market: number | null; balance: number }) =>
        isBalanceMode ? (p.balance ?? 0) : (isMarketOrCrypto ? (p.market ?? p.balance ?? 0) : (p.market ?? p.balance ?? 0));

      let initialRubCents: number | null;
      let initialCurCents: number;
      let finalRubCents: number | null;
      let finalCurCents: number;
      let qtyStart: number | null = null;
      let qtyEnd: number | null = null;

      if (startPoint) {
        const valCur = valueFromPoint(startPoint);
        initialCurCents = valCur;
        const rate = currencyCode !== baseCurrency ? getRate(dateStart) : null;
        initialRubCents =
          currencyCode === baseCurrency
            ? valCur
            : rate != null
              ? Math.round((valCur / 100) * rate * 100)
              : null;
        const pt = startPoint as { market_quantity_units?: number | null };
        if (isMarketOrCrypto && pt.market_quantity_units != null) qtyStart = pt.market_quantity_units;
      } else {
        initialRubCents = 0;
        initialCurCents = 0;
      }

      if (endPoint) {
        const valCur = valueFromPoint(endPoint);
        finalCurCents = valCur;
        const rate = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
        finalRubCents =
          currencyCode === baseCurrency
            ? valCur
            : rate != null
              ? Math.round((valCur / 100) * rate * 100)
              : null;
        const pt = endPoint as { market_quantity_units?: number | null };
        if (isMarketOrCrypto && pt.market_quantity_units != null) qtyEnd = pt.market_quantity_units;
        else if (isMarketOrCrypto) {
          if (it.type_code === "crypto" && it.quantity_units != null) qtyEnd = it.quantity_units;
          else if (it.position_lots != null) qtyEnd = it.position_lots;
        }
      } else {
        if (isMarketOrCrypto) {
          // c.market — в валюте актива (копейки/центы)
          finalCurCents = c.market ?? 0;
          const rate = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
          finalRubCents =
            c.market_value_rub ??
            (currencyCode !== baseCurrency && rate != null
              ? Math.round((finalCurCents / 100) * rate * 100)
              : (c.market ?? 0));
          if (it.type_code === "crypto" && it.quantity_units != null) qtyEnd = it.quantity_units;
          else if (it.position_lots != null) qtyEnd = it.position_lots;
        } else {
          // c.balance_currency_cents — в валюте актива (копейки/центы)
          finalCurCents = c.balance_currency_cents ?? 0;
          const rate = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
          finalRubCents =
            currencyCode === baseCurrency
              ? finalCurCents
              : rate != null
                ? Math.round((finalCurCents / 100) * rate * 100)
                : null;
        }
      }

      if (isMarketOrCrypto && qtyEnd == null && qtyStart != null) {
        qtyEnd = qtyStart + totalBuyQty - totalSellQty;
      }

      const effectiveKind = getEffectiveItemKind(it, finalCurCents);
      const signedInitialRub = effectiveKind === "LIABILITY" ? -(initialRubCents ?? 0) : (initialRubCents ?? 0);
      const signedFinalRub = effectiveKind === "LIABILITY" ? -(finalRubCents ?? 0) : (finalRubCents ?? 0);
      const totalNonFlowRub = signedFinalRub - signedInitialRub - chipFlowRub;
      const profitLossFromPriceCur =
        currencyCode !== baseCurrency
          ? (finalCurCents - initialCurCents) / 100 - netFlowCur
          : null;
      const rateEnd = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
      let courseDiffRub: number;
      let profitLossFromPriceRub: number;
      if (currencyCode !== baseCurrency) {
        if (isMarketMode && profitLossFromPriceCur != null && rateEnd != null) {
          profitLossFromPriceRub = Math.round(profitLossFromPriceCur * 100 * rateEnd);
          courseDiffRub = totalNonFlowRub - profitLossFromPriceRub;
        } else {
          courseDiffRub = totalNonFlowRub;
          profitLossFromPriceRub = totalNonFlowRub;
        }
      } else {
        courseDiffRub = 0;
        profitLossFromPriceRub = totalNonFlowRub;
      }
      const capitalFlowRub = totalSaleRub - totalExpenseRub + totalTransferRub;
      const capitalFlowCur = totalSaleCur - totalExpenseCur + totalTransferCur;
      const priceChangeRub = signedFinalRub - signedInitialRub - capitalFlowRub;
      const priceChangeCur =
        currencyCode !== baseCurrency
          ? (finalCurCents - initialCurCents) / 100 - capitalFlowCur
          : priceChangeRub / 100;

      const rowGrowthPercent =
        initialRubCents != null && initialRubCents !== 0
          ? (effectiveKind === "LIABILITY"
            ? (Math.abs(signedFinalRub) - Math.abs(signedInitialRub)) / Math.abs(signedInitialRub) * 100
            : (signedFinalRub - signedInitialRub) / Math.abs(signedInitialRub) * 100)
          : null;

      return {
        dateStart,
        dateEnd,
        initialRubCents,
        initialCurCents,
        finalRubCents,
        finalCurCents,
        qtyStart,
        qtyEnd,
        netFlowRub,
        courseDiffRub,
        profitLossFromPriceRub,
        profitLossFromPriceCur,
        priceChangeRub,
        priceChangeCur,
        totalIncomeRub,
        totalExpenseRub,
        totalIncomeCur,
        totalExpenseCur,
        totalSaleRub,
        totalSaleCur,
        totalTransferRub,
        totalTransferCur,
        totalBuyQty,
        totalSellQty,
        rowGrowthPercent,
        effectiveKind,
        currencyCode,
        isMarketOrCrypto,
        isBalanceMode,
        isMarketMode,
      };
    }

    const primaryKind = (it.primary_value_kind ?? "BALANCE") as PrimaryValueKind;
    return {
      balance: buildOne("BALANCE"),
      market: buildOne("MARKET"),
      primary: buildOne(primaryKind),
    };
  }, [item, costs, costHistoryData, dynamicsTxsActive, fxRatesByDate, latestRatesByCurrency, sortedFxRateDateKeys, todayKey, effectiveEndDate, baseCurrency, getRateToBaseForDate]);

  const dynamics = dynamicsByMode.primary;
  const dynamicsBalance = dynamicsByMode.balance;
  const dynamicsMarket = dynamicsByMode.market;

  const handleEditClick = useCallback(() => {
    if (!item) return;
    if (!isDesktop) {
      setEditScreenOpen(true);
      if (currencies.length === 0) {
        void fetchCurrencies()
          .then(setCurrencies)
          .catch(() => undefined);
      }
      return;
    }
    setEditModalOpen(true);
  }, [item, isDesktop, currencies.length]);

  const openAssetFieldEdit = useCallback((field: AssetFieldId) => {
    if (!item || item.archived_at || item.closed_at) return;
    setEditScreenOpen(false);
    if (field === "currency" && currencies.length === 0) {
      void fetchCurrencies()
        .then(setCurrencies)
        .catch(() => undefined);
    }
    setEditingField(field);
  }, [item, currencies.length]);

  const handleBuySellClick = useCallback(() => {
    if (!item?.instrument_id) return;
    setBuySellModalOpen(true);
  }, [item?.instrument_id]);

  const handleArchiveClick = useCallback(async () => {
    if (!item) return;
    const kindLabel =
      getEffectiveItemKind(item, item.current_value_rub ?? 0) === "LIABILITY"
        ? "обязательство"
        : "актив";
    const ok = await askConfirm(
      `Вы уверены, что хотите удалить ${kindLabel}?`,
      ""
    );
    if (!ok) return;
    setLoading(true);
    try {
      await archiveItem(item.id);
      await load();
      toast.success({ title: "Актив архивирован", text: `${item.name} перемещён в архив.` });
    } catch (e: any) {
      toast.error({
        title: "Не удалось архивировать актив",
        text: e?.message ?? "Попробуйте ещё раз.",
      });
    } finally {
      setLoading(false);
    }
  }, [item, askConfirm, load, toast]);

  const handleCloseClick = useCallback(() => {
    if (!item) return;
    setCloseDate(getTodayDateKey());
    setCloseDialogError(null);
    setCloseDialogOpen(true);
  }, [item, setCloseDialogError]);

  const handleConfirmClose = useCallback(async () => {
    if (!item) return;
    setLoading(true);
    setCloseDialogError(null);
    try {
      await closeItem(item.id, { closing_date: closeDate });
      await load();
      setCloseDialogOpen(false);
      toast.success({ title: "Актив закрыт", text: `${item.name} закрыт.` });
    } catch (e: any) {
      setCloseDialogError(e?.message ?? "Не удалось закрыть актив");
    } finally {
      setLoading(false);
    }
  }, [item, closeDate, load, toast, setCloseDialogError]);

  const handleEditClosedAtOpen = useCallback(() => {
    if (!item?.closed_at) {
      setEditClosedAtDate(getTodayDateKey());
    } else {
      const d = item.closed_at.slice(0, 10);
      setEditClosedAtDate(d);
    }
    setEditClosedAtOpen(true);
  }, [item?.closed_at]);

  const handleEditClosedAtSave = useCallback(async () => {
    if (!item) return;
    setSavingClosedAt(true);
    setEditClosedAtError(null);
    try {
      const updated = await updateItemClosedAt(item.id, editClosedAtDate);
      setItem(updated);
      setEditClosedAtOpen(false);
      toast.success({ title: "Дата закрытия сохранена", text: "Изменения сохранены." });
    } catch (e: any) {
      setEditClosedAtError(e?.message ?? "Не удалось сохранить дату закрытия");
    } finally {
      setSavingClosedAt(false);
    }
  }, [item, editClosedAtDate, toast, setEditClosedAtError]);

  const handleItemPhotoChange = useCallback(
    (file: File | null) => {
      if (!item) return;
      if (!file) return;

      if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(file.type)) {
        toast.error({
          title: "Не удалось загрузить фотографию",
          text: "Разрешены PNG, JPG или WEBP.",
        });
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        toast.error({
          title: "Не удалось загрузить фотографию",
          text: `Размер фотографии не больше ${formatSize(MAX_PHOTO_BYTES)}.`,
        });
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        if (image.width > MAX_PHOTO_DIM || image.height > MAX_PHOTO_DIM) {
          toast.error({
            title: "Не удалось загрузить фотографию",
            text: `Разрешение не больше ${MAX_PHOTO_DIM}px.`,
          });
          return;
        }
        setItemPhotoUploading(true);
        uploadItemPhoto(item.id, file)
          .then((updated) => {
            setItem(updated);
            toast.success({ title: "Фотография загружена", text: "Фотография актива обновлена." });
          })
          .catch((e: any) => {
            toast.error({
              title: "Не удалось загрузить фотографию",
              text: e?.message ?? "Попробуйте ещё раз.",
            });
          })
          .finally(() => {
            setItemPhotoUploading(false);
          });
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        toast.error({
          title: "Не удалось загрузить фотографию",
          text: "Не удалось прочитать изображение.",
        });
      };
      image.src = objectUrl;
    },
    [item, toast]
  );

  const counterpartiesById = useMemo(() => {
    const map = new Map<number, CounterpartyOut>();
    counterparties.forEach((c) => map.set(c.id, c));
    return map;
  }, [counterparties]);

  const itemCounterparty: CounterpartyOut | null =
    item?.counterparty_id != null ? counterpartiesById.get(item.counterparty_id) ?? null : null;

  const {
    currentSrc: counterpartyCurrentSrc,
    onError: counterpartyOnError,
    showFallbackIcon: showCounterpartyIcon,
  } = useCounterpartyImage(itemCounterparty, API_BASE);

  const CounterpartyFallbackIcon = itemCounterparty
    ? itemCounterparty.entity_type === "PERSON"
      ? User
      : Building2
    : null;

  useEffect(() => {
    setMobileCheckpointVisibleCount(3);
    setMobileCostValuesExpanded(false);
  }, [item?.id]);

  // Сброс скролла при открытии страницы (после отрисовки), чтобы контент не оставался «под верхним краем».
  useLayoutEffect(() => {
    if (isDesktop) return;
    const raf = requestAnimationFrame(() => {
      const el = document.querySelector("[data-app-scroll-container]");
      if (el && "scrollTo" in el) (el as HTMLElement).scrollTo(0, 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [isDesktop]);

  // На мобильной — динамика по выбранному периоду (Н/М/Г) для блоков под графиком в шторке.
  const dynamicsByModeMobilePeriod = useMemo(() => {
    if (isDesktop || !item || !costs) return null;
    const [rangeStart, rangeEnd] = mobileCostPeriodBounds;
    const it = item;
    const c = costs;
    const dateStart = rangeStart;
    const dateEnd = rangeEnd;
    const currencyCode = (it.currency_code ?? "RUB").toUpperCase();
    const points = costHistoryData?.points ?? [];
    const startPoint = points.find((p) => p.date === dateStart) ?? points.filter((p) => p.date <= dateStart).pop() ?? null;
    const endPoint = points.find((p) => p.date === dateEnd) ?? points.filter((p) => p.date <= dateEnd).pop() ?? null;

    const getRate = (dateKey: string): number | null =>
      getRateToBaseForDate(dateKey, currencyCode);

    const isMarketOrCrypto = isMoexItem(it) || isCryptoItem(it);

    const txsInRange = (() => {
      const included = dynamicsTxsActive.filter((tx) => {
        const d = toTxDateKey(tx.transaction_date);
        if (d <= dateStart || d > dateEnd) return false;
        const delta = getTxDeltaForItem(tx, it.id, it.kind, it.currency_code);
        if (delta !== null) return true;
        if (isMarketOrCrypto && tx.related_item_id === it.id) return true;
        return false;
      });
      return included
        .map((tx) => {
          const res = getTxDeltaForItem(tx, it.id, it.kind, it.currency_code);
          if (res !== null) return { tx, deltaCents: res.deltaCents, inCurrency: res.inCurrency };
          if (isMarketOrCrypto && tx.related_item_id === it.id) {
            const inCurrency = currencyCode !== baseCurrency;
            return { tx, deltaCents: tx.amount ?? 0, inCurrency };
          }
          return { tx, deltaCents: 0, inCurrency: false };
        })
        .sort((a, b) => toTxDateKey(a.tx.transaction_date).localeCompare(toTxDateKey(b.tx.transaction_date)));
    })();

    let totalIncomeRub = 0;
    let totalExpenseRub = 0;
    let totalIncomeCur = 0;
    let totalExpenseCur = 0;
    let totalTransferRub = 0;
    let totalTransferCur = 0;
    let totalSaleRub = 0;
    let totalSaleCur = 0;
    const isCrypto = isCryptoItem(it);
    txsInRange.forEach(({ tx, deltaCents, inCurrency }) => {
      const d = toTxDateKey(tx.transaction_date);
      const rate = currencyCode !== baseCurrency ? getRate(d) : null;
      let curUnits: number | null = null;
      let rubCents: number;
      if (currencyCode === baseCurrency) {
        rubCents = deltaCents;
      } else {
        if (inCurrency) {
          curUnits = deltaCents / 100;
          rubCents = rate != null ? Math.round(curUnits * rate * 100) : 0;
        } else {
          curUnits = rate != null ? (deltaCents / 100) / rate : null;
          rubCents = curUnits != null && rate != null ? Math.round(curUnits * rate * 100) : 0;
        }
      }
      if (tx.direction === "TRANSFER") {
        const bucket = capitalTransferBucket(tx, it.id, it.primary_value_kind, isMarketOrCrypto);
        if (bucket === "skip") return;
        if (bucket === "purchase") {
          totalExpenseRub += Math.abs(rubCents);
          if (curUnits != null) totalExpenseCur += Math.abs(curUnits);
          return;
        }
        if (bucket === "sale") {
          totalSaleRub += Math.abs(rubCents);
          if (curUnits != null) totalSaleCur += Math.abs(curUnits);
          return;
        }
        totalTransferRub += rubCents;
        if (curUnits != null) totalTransferCur += curUnits;
        return;
      }
      if (tx.direction === "INCOME") {
        totalIncomeRub += rubCents;
        if (curUnits != null) totalIncomeCur += curUnits;
        if (isMarketOrCrypto && tx.related_item_id === it.id && tx.asset_link_type === "ASSET_SALE") {
          totalSaleRub += rubCents;
          if (curUnits != null) totalSaleCur += curUnits;
        }
        return;
      }
      if (tx.direction === "EXPENSE") {
        totalExpenseRub += Math.abs(rubCents);
        if (curUnits != null) totalExpenseCur += Math.abs(curUnits);
      }
    });

    const displayFlowRub = totalExpenseRub - totalIncomeRub + totalTransferRub;
    const displayFlowCur = totalExpenseCur - totalIncomeCur + totalTransferCur;
    const netFlowRub = displayFlowRub;
    const netFlowCur = displayFlowCur;
    const chipFlowRub = totalIncomeRub - totalExpenseRub + totalTransferRub;

    let totalBuyQty = 0;
    let totalSellQty = 0;
    if (isMarketOrCrypto) {
      const getTxQty = (tx: TransactionOut) => {
        if (tx.related_item_id === it.id) return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
        if (tx.counterparty_item_id === it.id || tx.counterparty_card_item_id === it.id) return isCrypto ? (tx.counterparty_quantity_units ?? 0) : (tx.counterparty_quantity_lots ?? 0);
        if (tx.primary_item_id === it.id || tx.primary_card_item_id === it.id) return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
        return 0;
      };
      const getIsBuy = (tx: TransactionOut) => {
        if (tx.related_item_id === it.id) return tx.asset_link_type === "ASSET_PURCHASE";
        if (tx.counterparty_item_id === it.id || tx.counterparty_card_item_id === it.id) return true;
        return false;
      };
      txsInRange.forEach(({ tx }) => {
        const qty = getTxQty(tx);
        if (getIsBuy(tx)) totalBuyQty += qty;
        else totalSellQty += qty;
      });
    }

    function buildOne(primaryValueKind: PrimaryValueKind) {
      const isBalanceMode = primaryValueKind !== "MARKET";
      const isMarketMode = primaryValueKind === "MARKET";
      const valueFromPoint = (p: { market: number | null; balance: number }) =>
        isBalanceMode ? (p.balance ?? 0) : (isMarketOrCrypto ? (p.market ?? p.balance ?? 0) : (p.market ?? p.balance ?? 0));

      let initialRubCents: number | null;
      let initialCurCents: number;
      let finalRubCents: number | null;
      let finalCurCents: number;
      let qtyStart: number | null = null;
      let qtyEnd: number | null = null;

      if (startPoint) {
        const valCur = valueFromPoint(startPoint);
        initialCurCents = valCur;
        const rate = currencyCode !== baseCurrency ? getRate(dateStart) : null;
        initialRubCents =
          currencyCode === baseCurrency
            ? valCur
            : rate != null
              ? Math.round((valCur / 100) * rate * 100)
              : null;
        const pt = startPoint as { market_quantity_units?: number | null };
        if (isMarketOrCrypto && pt.market_quantity_units != null) qtyStart = pt.market_quantity_units;
      } else {
        initialRubCents = 0;
        initialCurCents = 0;
      }

      if (endPoint) {
        const valCur = valueFromPoint(endPoint);
        finalCurCents = valCur;
        const rate = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
        finalRubCents =
          currencyCode === baseCurrency
            ? valCur
            : rate != null
              ? Math.round((valCur / 100) * rate * 100)
              : null;
        const pt = endPoint as { market_quantity_units?: number | null };
        if (isMarketOrCrypto && pt.market_quantity_units != null) qtyEnd = pt.market_quantity_units;
        else if (isMarketOrCrypto) {
          if (it.type_code === "crypto" && it.quantity_units != null) qtyEnd = it.quantity_units;
          else if (it.position_lots != null) qtyEnd = it.position_lots;
        }
      } else {
        if (isMarketOrCrypto) {
          finalCurCents = c.market ?? 0;
          const rate = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
          finalRubCents =
            c.market_value_rub ??
            (currencyCode !== baseCurrency && rate != null
              ? Math.round((finalCurCents / 100) * rate * 100)
              : (c.market ?? 0));
          if (it.type_code === "crypto" && it.quantity_units != null) qtyEnd = it.quantity_units;
          else if (it.position_lots != null) qtyEnd = it.position_lots;
        } else {
          finalCurCents = c.balance_currency_cents ?? 0;
          const rate = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
          finalRubCents =
            currencyCode === baseCurrency
              ? finalCurCents
              : rate != null
                ? Math.round((finalCurCents / 100) * rate * 100)
                : null;
        }
      }

      if (isMarketOrCrypto && qtyEnd == null && qtyStart != null) {
        qtyEnd = qtyStart + totalBuyQty - totalSellQty;
      }

      const effectiveKind = getEffectiveItemKind(it, finalCurCents);
      const signedInitialRub = effectiveKind === "LIABILITY" ? -(initialRubCents ?? 0) : (initialRubCents ?? 0);
      const signedFinalRub = effectiveKind === "LIABILITY" ? -(finalRubCents ?? 0) : (finalRubCents ?? 0);
      const totalNonFlowRub = signedFinalRub - signedInitialRub - chipFlowRub;
      const profitLossFromPriceCur =
        currencyCode !== baseCurrency
          ? (finalCurCents - initialCurCents) / 100 - netFlowCur
          : null;
      const rateEnd = currencyCode !== baseCurrency ? getRate(dateEnd) : null;
      let courseDiffRub: number;
      let profitLossFromPriceRub: number;
      if (currencyCode !== baseCurrency) {
        if (isMarketMode && profitLossFromPriceCur != null && rateEnd != null) {
          profitLossFromPriceRub = Math.round(profitLossFromPriceCur * 100 * rateEnd);
          courseDiffRub = totalNonFlowRub - profitLossFromPriceRub;
        } else {
          courseDiffRub = totalNonFlowRub;
          profitLossFromPriceRub = totalNonFlowRub;
        }
      } else {
        courseDiffRub = 0;
        profitLossFromPriceRub = totalNonFlowRub;
      }
      const capitalFlowRub = totalSaleRub - totalExpenseRub + totalTransferRub;
      const capitalFlowCur = totalSaleCur - totalExpenseCur + totalTransferCur;
      const priceChangeRub = signedFinalRub - signedInitialRub - capitalFlowRub;
      const priceChangeCur =
        currencyCode !== baseCurrency
          ? (finalCurCents - initialCurCents) / 100 - capitalFlowCur
          : priceChangeRub / 100;

      const rowGrowthPercent =
        initialRubCents != null && initialRubCents !== 0
          ? (effectiveKind === "LIABILITY"
            ? (Math.abs(signedFinalRub) - Math.abs(signedInitialRub)) / Math.abs(signedInitialRub) * 100
            : (signedFinalRub - signedInitialRub) / Math.abs(signedInitialRub) * 100)
          : null;

      return {
        dateStart,
        dateEnd,
        initialRubCents,
        initialCurCents,
        finalRubCents,
        finalCurCents,
        qtyStart,
        qtyEnd,
        netFlowRub,
        courseDiffRub,
        profitLossFromPriceRub,
        profitLossFromPriceCur,
        priceChangeRub,
        priceChangeCur,
        totalIncomeRub,
        totalExpenseRub,
        totalIncomeCur,
        totalExpenseCur,
        totalSaleRub,
        totalSaleCur,
        totalTransferRub,
        totalTransferCur,
        totalBuyQty,
        totalSellQty,
        rowGrowthPercent,
        effectiveKind,
        currencyCode,
        isMarketOrCrypto,
        isBalanceMode,
        isMarketMode,
      };
    }

    const primaryKind = (it.primary_value_kind ?? "BALANCE") as PrimaryValueKind;
    return {
      balance: buildOne("BALANCE"),
      market: buildOne("MARKET"),
      primary: buildOne(primaryKind),
    };
  }, [isDesktop, item, costs, costHistoryData, dynamicsTxsActive, fxRatesByDate, latestRatesByCurrency, sortedFxRateDateKeys, todayKey, mobileCostPeriodBounds, baseCurrency, getRateToBaseForDate]);

  const getRateForDateKey = useCallback(
    (dateKey: string): number | null =>
      getRateToBaseForDate(dateKey, item?.currency_code),
    [getRateToBaseForDate, item?.currency_code]
  );

  const getCounterpartyForItemId = useCallback(
    (itemId: number | null | undefined) => {
      if (itemId == null) return null;
      const it = allItems.find((i) => i.id === itemId);
      if (!it?.counterparty_id) return null;
      return counterpartiesById.get(it.counterparty_id) ?? null;
    },
    [allItems, counterpartiesById]
  );

  const itemNameById = useCallback(
    (id: number | null | undefined) => {
      if (id == null) return "";
      return itemsById.get(id)?.name ?? "";
    },
    [itemsById]
  );

  const getCategoryLines = useCallback(
    (categoryId: number | null): [string, string, string] => {
      const path = categoryId != null ? categoryLookup.idToPath.get(categoryId) ?? [] : [];
      return [path[0] ?? "-", path[1] ?? "-", path[2] ?? "-"];
    },
    [categoryLookup]
  );

  const itemCounterpartyLogoUrl = useCallback(
    (id: number | null | undefined) => {
      if (!id) return null;
      const it = allItems.find((i) => i.id === id);
      if (!it?.counterparty_id) return null;
      const cp = counterpartiesById.get(it.counterparty_id);
      if (!cp) return null;
      return cp.entity_type === "PERSON" ? cp.photo_url ?? null : cp.logo_url ?? null;
    },
    [allItems, counterpartiesById]
  );

  const itemCounterpartyName = useCallback(
    (id: number | null | undefined) => {
      if (!id) return "";
      const it = allItems.find((i) => i.id === id);
      if (!it?.counterparty_id) return "";
      const cp = counterpartiesById.get(it.counterparty_id);
      if (!cp) return "";
      return buildCounterpartyDisplayName(cp);
    },
    [allItems, counterpartiesById]
  );

  /** Только фактические/реализованные транзакции для блока «Количество» (плановые не показываем). */
  const quantityHistoryTxActual = useMemo(
    () => quantityHistoryTx.filter((tx) => tx.transaction_type === "ACTUAL"),
    [quantityHistoryTx]
  );

  const quantityHistoryRows = useMemo(() => {
    const openDate = item?.open_date ?? "";
    const fromOpen = openDate
      ? quantityHistoryTxActual.filter((tx) => (tx.transaction_date || "").slice(0, 10) >= openDate)
      : quantityHistoryTxActual;
    const sorted = [...fromOpen].sort((a, b) => {
      const dateA = a.transaction_date || "";
      const dateB = b.transaction_date || "";
      const d = dateA.localeCompare(dateB);
      if (d !== 0) return d;
      return (a.id ?? 0) - (b.id ?? 0);
    });
    const isCrypto = item?.type_code === "crypto";
    const itemId = item?.id;
    const getTxQty = (tx: TransactionOut) => {
      if (itemId == null) return 0;
      if (tx.related_item_id === itemId) {
        return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
      }
      if (tx.counterparty_item_id === itemId) {
        return isCrypto ? (tx.counterparty_quantity_units ?? 0) : (tx.counterparty_quantity_lots ?? 0);
      }
      if (tx.primary_item_id === itemId) {
        return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
      }
      return 0;
    };
    const getIsBuy = (tx: TransactionOut) => {
      if (itemId == null) return false;
      if (tx.related_item_id === itemId) return tx.asset_link_type === "ASSET_PURCHASE";
      if (tx.counterparty_item_id === itemId) return true;
      return false;
    };
    let totalBuy = 0;
    let totalSell = 0;
    sorted.forEach((tx) => {
      const qty = getTxQty(tx);
      if (getIsBuy(tx)) totalBuy += qty;
      else totalSell += qty;
    });
    const current = isCrypto ? (item?.quantity_units ?? 0) : (item?.position_lots ?? 0);
    const startQty = current - totalBuy + totalSell;
    let balance = startQty;
    let costBasis = 0;
    if (item?.history_status === "HISTORICAL" && startQty > 0) {
      const points = costHistoryData?.points ?? [];
      const startPoint = openDate
        ? points.find((p) => p.date === openDate) ?? points[0]
        : points[0];
      const startAcquisitionCents = startPoint?.acquisition ?? 0;
      if (startAcquisitionCents > 0) {
        costBasis = startAcquisitionCents;
      } else if ((item?.acquisitionCents ?? 0) > 0 && current > 0) {
        // Фолбэк, если история стоимости ещё не прогрузилась.
        costBasis = Math.round((item.acquisitionCents! / current) * startQty);
      }
    }
    return sorted.map((tx) => {
      const qty = getTxQty(tx);
      const isBuy = getIsBuy(tx);
      const costCents = tx.amount ?? 0;
      const priceCents = qty > 0 ? Math.round(costCents / qty) : null;
      if (isBuy) {
        costBasis += costCents;
      } else if (qty > 0 && balance > 0) {
        const avgBefore = costBasis / balance;
        costBasis = Math.max(0, Math.round(costBasis - avgBefore * qty));
      }
      const delta = isBuy ? qty : -qty;
      balance += delta;
      const avgBuyPriceAfterCents = balance > 0 ? Math.round(costBasis / balance) : null;
      return {
        tx,
        type: isBuy ? "Покупка" as const : "Продажа" as const,
        delta,
        balanceAfter: balance,
        priceCents,
        avgBuyPriceAfterCents,
      };
    });
  }, [quantityHistoryTxActual, item?.id, item?.open_date, item?.position_lots, item?.quantity_units, item?.type_code, item?.history_status, item?.acquisitionCents, costHistoryData?.points]);

  const quantitySummary = useMemo(() => {
    const openDate = item?.open_date ?? "";
    const fromOpen = openDate
      ? quantityHistoryTxActual.filter((tx) => (tx.transaction_date || "").slice(0, 10) >= openDate)
      : quantityHistoryTxActual;
    const isCrypto = item?.type_code === "crypto";
    const itemId = item?.id;
    const getTxQty = (tx: TransactionOut) => {
      if (itemId == null) return 0;
      if (tx.related_item_id === itemId) {
        return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
      }
      if (tx.counterparty_item_id === itemId) {
        return isCrypto ? (tx.counterparty_quantity_units ?? 0) : (tx.counterparty_quantity_lots ?? 0);
      }
      if (tx.primary_item_id === itemId) {
        return isCrypto ? (tx.primary_quantity_units ?? 0) : (tx.primary_quantity_lots ?? 0);
      }
      return 0;
    };
    const getIsBuy = (tx: TransactionOut) => {
      if (itemId == null) return false;
      if (tx.related_item_id === itemId) return tx.asset_link_type === "ASSET_PURCHASE";
      if (tx.counterparty_item_id === itemId) return true;
      return false;
    };
    let totalBuy = 0;
    let totalSell = 0;
    fromOpen.forEach((tx) => {
      const qty = getTxQty(tx);
      if (getIsBuy(tx)) totalBuy += qty;
      else totalSell += qty;
    });
    const current = isCrypto ? (item?.quantity_units ?? 0) : (item?.position_lots ?? 0);
    const startQty = current - totalBuy + totalSell;
    return { startQty, totalBuy, totalSell, current };
  }, [quantityHistoryTxActual, item?.id, item?.open_date, item?.position_lots, item?.quantity_units, item?.type_code]);

  const qtyChartSeries = useMemo(() => {
    if (!costHistoryData?.points.length) return [];
    return costHistoryData.points
      .filter((p) => p.market_quantity_units != null)
      .map((p) => ({ date: p.date, value: p.market_quantity_units! }));
  }, [costHistoryData]);

  /** Точки графика стоимости за весь срок жизни актива. */
  const costHistoryPointsForChart = useMemo(() => {
    const points = costHistoryData?.points ?? [];
    const [start, end] = mobileCostPeriodBounds;
    return downsamplePoints(
      points.filter((p) => p.date >= start && p.date <= end),
      180
    );
  }, [costHistoryData?.points, mobileCostPeriodBounds]);

  const costChartSeriesByKey = useMemo(() => {
    const points = costHistoryPointsForChart;
    const build = (key: "balance" | "acquisition" | "invested" | "market") => {
      if (!points.length) return [];
      const raw = points.map((p) => {
        let valueRub: number;
        if (key === "market" && p.market_price_rub != null && p.market_quantity_units != null) {
          valueRub = (p.market_price_rub * p.market_quantity_units) / 100;
        } else {
          valueRub = ((p as unknown as Record<string, number | null>)[key] ?? 0) / 100;
        }
        const hasValue = key === "market"
          ? (p.market_price_rub != null && p.market_quantity_units != null) || p.market != null
          : (p as unknown as Record<string, number | null>)[key] != null;
        const base = { date: p.date, valueRub, hasValue };
        if (key === "market") {
          return {
            ...base,
            marketQuantityUnits: p.market_quantity_units ?? undefined,
            marketPriceRub: p.market_price_rub ?? undefined,
          };
        }
        return base;
      });
      if (key === "market") {
        const firstWithValue = raw.find((p) => p.hasValue && p.valueRub > 0);
        const fillValue = firstWithValue?.valueRub ?? 0;
        return raw.map((p) =>
          !p.hasValue && fillValue > 0 ? { ...p, valueRub: fillValue } : p
        );
      }
      return raw;
    };
    return {
      balance: build("balance"),
      acquisition: build("acquisition"),
      invested: build("invested"),
      market: build("market"),
    };
  }, [costHistoryPointsForChart]);

  const costChartDisplaySeriesByKey = useMemo(() => {
    const toDisplay = (series: typeof costChartSeriesByKey.balance) => {
      if (!item?.currency_code || item.currency_code.toUpperCase() === baseCurrency) return series;
      if (costChartCurrency === "CURRENCY") return series;
      const assetLatest =
        latestRatesByCurrency.get((item.currency_code ?? "").toUpperCase())?.rate ?? null;
      const baseLatest =
        baseCurrency === "RUB"
          ? 1
          : latestRatesByCurrency.get(baseCurrency)?.rate ?? null;
      const latestRateToBase =
        assetLatest != null &&
        baseLatest != null &&
        assetLatest > 0 &&
        baseLatest > 0
          ? assetLatest / baseLatest
          : null;
      return series.map((p) => {
        const rate = getRateForDateKey(p.date) ?? latestRateToBase;
        const valueInRub =
          rate != null && rate > 0
            ? p.valueRub * rate
            : latestRateToBase != null
              ? p.valueRub * latestRateToBase
              : p.valueRub;
        return { ...p, valueRub: valueInRub };
      });
    };
    return {
      balance: toDisplay(costChartSeriesByKey.balance),
      acquisition: toDisplay(costChartSeriesByKey.acquisition),
      invested: toDisplay(costChartSeriesByKey.invested),
      market: toDisplay(costChartSeriesByKey.market),
    };
  }, [costChartSeriesByKey, costChartCurrency, item?.currency_code, getRateForDateKey, latestRatesByCurrency, baseCurrency]);

  useEffect(() => {
    setCostChartCurrency(
      item?.currency_code && item.currency_code.toUpperCase() !== baseCurrency
        ? "CURRENCY"
        : "RUB"
    );
  }, [item?.currency_code, baseCurrency]);


  /** График количества без правой колонки значений — не наследуем right:120 от графика стоимости. */
  const qtyChartPadding = useMemo(
    () => ({ top: 24, right: 8, bottom: 44, left: 0 }),
    []
  );
  const qtyChartGeometry = useMemo(() => {
    if (qtyChartSeries.length === 0) return null;
    const width = qtyChartSize.width;
    const height = qtyChartSize.height;
    const padding = qtyChartPadding;
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = height - padding.top - padding.bottom;
    const values = qtyChartSeries.map((p) => p.value);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const rangePadding = Math.max(Math.max(maxVal, Math.abs(minVal)) * 0.12, 1);
    const paddedMin = minVal < 0 ? minVal - rangePadding : 0;
    const paddedMax = maxVal + rangePadding;
    const ticks = buildTicks(paddedMin, paddedMax);
    const chartMin = ticks[0] ?? 0;
    const chartMax = ticks[ticks.length - 1] ?? 1;
    const valueToRatio = (v: number) => (v - chartMin) / (chartMax - chartMin || 1);
    const zeroRatio = Math.max(0, Math.min(1, valueToRatio(0)));
    const baselineY = padding.top + innerHeight - innerHeight * zeroRatio;
    const points: ChartPoint[] = qtyChartSeries.map((p, i) => {
      const progress = qtyChartSeries.length <= 1 ? 0 : i / (qtyChartSeries.length - 1);
      const x = padding.left + innerWidth * progress;
      const y = padding.top + innerHeight - innerHeight * valueToRatio(p.value);
      return { x, y, value: p.value };
    });
    const dayMarks: { label: string; x: number }[] = [];
    const step = Math.max(1, Math.ceil(qtyChartSeries.length / 7));
    for (let i = 0; i < qtyChartSeries.length; i += step) {
      const p = qtyChartSeries[i];
      if (!p) continue;
      const progress = qtyChartSeries.length <= 1 ? 0 : i / (qtyChartSeries.length - 1);
      dayMarks.push({ label: formatChartDate(new Date(p.date)), x: padding.left + innerWidth * progress });
    }
    if (qtyChartSeries.length > 0 && dayMarks.length > 0) {
      const lastX = padding.left + innerWidth;
      if (Math.abs((dayMarks[dayMarks.length - 1]?.x ?? 0) - lastX) > 2) {
        const last = qtyChartSeries[qtyChartSeries.length - 1]!;
        dayMarks.push({ label: formatChartDate(new Date(last.date)), x: lastX });
      }
    }
    return { width, height, padding, innerWidth, innerHeight, points, linePath: buildLinePath(points), areaPath: buildAreaPath(points, baselineY), baselineY, ticks, dayMarks, valueToRatio, chartMin, chartMax };
  }, [qtyChartSeries, qtyChartSize, qtyChartPadding]);

  const qtyChartDividers = useMemo(() => {
    if (!qtyChartGeometry || qtyChartSeries.length <= 1) return [];
    const divs: { x: number; type: "month" | "year" }[] = [];
    const n = qtyChartSeries.length;
    const { padding, innerWidth } = qtyChartGeometry;
    for (let i = 1; i < n; i++) {
      const prevDate = qtyChartSeries[i - 1]!.date;
      const currDate = qtyChartSeries[i]!.date;
      const prevYear = parseInt(prevDate.slice(0, 4), 10);
      const prevMonth = parseInt(prevDate.slice(5, 7), 10);
      const currYear = parseInt(currDate.slice(0, 4), 10);
      const currMonth = parseInt(currDate.slice(5, 7), 10);
      const progress = (n - 1) > 0 ? i / (n - 1) : 0;
      const x = padding.left + innerWidth * progress;
      if (currYear !== prevYear) divs.push({ x, type: "year" });
      else if (currMonth !== prevMonth) divs.push({ x, type: "month" });
    }
    return divs;
  }, [qtyChartGeometry, qtyChartSeries]);

  const qtyChartHoverPoint = useMemo(() => {
    if (qtyChartHoverIndex == null || !qtyChartGeometry || qtyChartSeries.length === 0) return null;
    const progress = qtyChartSeries.length <= 1 ? 0 : qtyChartHoverIndex / (qtyChartSeries.length - 1);
    const x = qtyChartGeometry.padding.left + qtyChartGeometry.innerWidth * progress;
    const value = qtyChartSeries[qtyChartHoverIndex]!.value;
    const y = qtyChartGeometry.padding.top + qtyChartGeometry.innerHeight - qtyChartGeometry.innerHeight * qtyChartGeometry.valueToRatio(value);
    return { x, y, value };
  }, [qtyChartHoverIndex, qtyChartSeries, qtyChartGeometry]);

  const profitability = useMemo(() => {
    if (!item || !costHistoryData?.points?.length) return null;

    const dateStart = item.open_date ?? todayKey;
    const dateEnd = effectiveEndDate;
    if (!dateStart || !dateEnd) return null;

    const primaryKind = (item.primary_value_kind ?? "BALANCE") as PrimaryValueKind | "BALANCE";
    const pointsInRange = costHistoryData.points.filter(
      (p) => p.date >= dateStart && p.date <= dateEnd
    );
    if (pointsInRange.length === 0) return null;

    // API: для не-RUB актива все поля точки (balance, acquisition, invested, market) — в центах валюты актива.
    // Для расчёта рентабельности в рублях знаменатель — среднедневная стоимость в рублёвых эквивалентах (по курсу на дату точки).
    const itemCurrency = (item.currency_code ?? "RUB").toUpperCase();
    const isCurrencyAsset = itemCurrency !== baseCurrency;
    const selectValueInRub = (p: (typeof costHistoryData.points)[number]): number => {
      let raw = 0;
      if (primaryKind === "MARKET") {
        raw = p.market ?? p.balance ?? 0;
      } else if (primaryKind === "ACQUISITION") {
        raw = p.acquisition ?? 0;
      } else if (primaryKind === "INVESTED") {
        raw = p.invested ?? 0;
      } else {
        raw = p.balance ?? 0;
      }
      if (isCurrencyAsset && raw !== 0) {
        const rate = getRateForDateKey(p.date);
        return (raw / 100) * (rate ?? 0);
      }
      return raw / 100;
    };

    const values = pointsInRange.map((p) => selectValueInRub(p));
    const sumValues = values.reduce((acc, v) => acc + v, 0);
    const avgDailyRub = values.length > 0 ? sumValues / values.length : 0;

    // Среднедневная стоимость в валюте актива: по тому же виду стоимости (balance/market/acquisition/invested), что и для рублёвой средней.
    let avgDailyCurrency: number | null = null;
    if (isCurrencyAsset) {
      const selectValueInCurrency = (p: (typeof costHistoryData.points)[number]): number | null => {
        let raw = 0;
        if (primaryKind === "MARKET") {
          raw = p.market ?? p.balance ?? 0;
        } else if (primaryKind === "ACQUISITION") {
          raw = p.acquisition ?? 0;
        } else if (primaryKind === "INVESTED") {
          raw = p.invested ?? 0;
        } else {
          raw = p.balance ?? 0;
        }
        return raw !== 0 ? raw / 100 : null;
      };
      const valuesCurrency = pointsInRange.map(selectValueInCurrency).filter((v): v is number => v != null);
      avgDailyCurrency = valuesCurrency.length > 0 ? valuesCurrency.reduce((a, b) => a + b, 0) / valuesCurrency.length : null;
    }

    const daysCount = daysBetween(dateStart, dateEnd);
    const annualFactor = daysCount > 0 ? 365 / daysCount : 0;

    const itemId = item.id;
    const txs = dynamicsTxsActive.filter((tx) => {
      const dKey = toTxDateKey(tx.transaction_date);
      if (!dKey || dKey < dateStart || dKey > dateEnd) return false;
      if (tx.related_item_id !== itemId) return false;
      if (tx.transaction_type !== "ACTUAL") return false;
      return Boolean(tx.asset_link_type);
    });

    // costs.income_rub / costs.expense_rub — в рублях (копейки); для валюты актива пересчитываем по курсу на дату конца периода
    const incomeRubCents = costs?.income_rub ?? 0;
    const expenseRubCents = costs?.expense_rub ?? 0;
    const rateEndOfPeriod = isCurrencyAsset ? getRateForDateKey(dateEnd) : null;
    let incomeAssetCents = incomeRubCents;
    let expenseAssetCents = expenseRubCents;
    if (isCurrencyAsset && rateEndOfPeriod && rateEndOfPeriod > 0) {
      incomeAssetCents = Math.round(incomeRubCents / rateEndOfPeriod);
      expenseAssetCents = Math.round(expenseRubCents / rateEndOfPeriod);
    }

    let incomeFromSaleCents = 0;
    let expenseAcquisitionCents = 0;
    let investmentInAssetCents = 0;
    txs.forEach((tx) => {
      const amt = tx.amount ?? 0;
      switch (tx.asset_link_type) {
        case "ASSET_SALE":
          incomeFromSaleCents += amt;
          break;
        case "ASSET_PURCHASE":
          expenseAcquisitionCents += amt;
          break;
        case "ASSET_INVESTMENT":
          investmentInAssetCents += amt;
          break;
        default:
          break;
      }
    });

    // Рентабельность актива
    let incomeFromAssetInCurrency: number | null = null;
    let expenseForAssetInCurrency: number | null = null;
    if (isCurrencyAsset && rateEndOfPeriod && rateEndOfPeriod > 0) {
      incomeFromAssetInCurrency = incomeAssetCents / 100;
      expenseForAssetInCurrency = expenseAssetCents / 100;
    }

    let yieldAssetAnnualRub: number | null = null;
    const fxProfitRubCents = dynamics?.courseDiffRub ?? 0;
    if (avgDailyRub > 0 && annualFactor > 0) {
      const numeratorRub = (incomeRubCents - expenseRubCents + fxProfitRubCents) / 100;
      yieldAssetAnnualRub = (numeratorRub / avgDailyRub) * annualFactor;
    }
    let yieldAssetAnnualCurrency: number | null = null;
    if (
      isCurrencyAsset &&
      avgDailyCurrency != null &&
      avgDailyCurrency > 0 &&
      annualFactor > 0 &&
      incomeFromAssetInCurrency != null &&
      expenseForAssetInCurrency != null
    ) {
      yieldAssetAnnualCurrency =
        ((incomeFromAssetInCurrency - expenseForAssetInCurrency) / avgDailyCurrency) * annualFactor;
    }

    // Стоимости: API отдаёт acquisition_rub, invested_rub в рублях; для расчёта доходности переводим в валюту актива
    // acquisition_rub / invested_rub в API уже в валюте актива.
    const acquisitionCents = costs?.acquisition_rub ?? 0;
    const investedCents = costs?.invested_rub ?? 0;

    const hasMarketPrimary = primaryKind === "MARKET";

    // Стоимость продажи: рыночная (market_rub — в валюте актива) → сумма продаж → балансовая
    let sellValueCentsAsset: number | null = null;
    if (costs) {
      if (costs.market_rub != null) {
        sellValueCentsAsset = costs.market_rub;
      } else if (incomeFromSaleCents !== 0) {
        sellValueCentsAsset = incomeFromSaleCents;
      } else {
        sellValueCentsAsset = costs.balance_currency_cents ?? null;
      }
    }

    // Доходность вложений в актив в валюте актива:
    // ((Доход − Расход) + (Стоимость продажи − Вложения)) / Вложения × (365 / дней)
    let yieldInvestmentsAnnualCurrency: number | null = null;
    if (investedCents > 0 && annualFactor > 0 && sellValueCentsAsset != null) {
      const profitCurrency =
        (incomeAssetCents - expenseAssetCents) +
        (sellValueCentsAsset - investedCents);
      yieldInvestmentsAnnualCurrency =
        (profitCurrency / investedCents) * annualFactor;
    }

    // Доходность вложений в актив в рублях
    let yieldInvestmentsAnnualRub: number | null = null;
    if (annualFactor > 0 && sellValueCentsAsset != null) {
      if (!isCurrencyAsset) {
        if (investedCents > 0) {
          const profitRub =
            (incomeRubCents - expenseRubCents) +
            (sellValueCentsAsset - investedCents);
          yieldInvestmentsAnnualRub =
            (profitRub / investedCents) * annualFactor;
        }
      } else if (rateEndOfPeriod && rateEndOfPeriod > 0) {
        const toRub = (cents: number) =>
          Math.round((cents / 100) * rateEndOfPeriod * 100);
        const investedRubCentsCalc = toRub(investedCents);
        const sellRubCentsCalc =
          costs?.market_value_rub ?? toRub(sellValueCentsAsset);
        if (investedRubCentsCalc > 0 && sellRubCentsCalc != null) {
          const profitRub =
            (incomeRubCents - expenseRubCents) +
            (sellRubCentsCalc - investedRubCentsCalc);
          yieldInvestmentsAnnualRub =
            (profitRub / investedRubCentsCalc) * annualFactor;
        }
      }
    }

    const revaluationProfitRub = dynamics?.profitLossFromPriceRub ?? null;
    const fxProfitRub = dynamics?.courseDiffRub ?? null;

    const investedRubCentsForYield = !isCurrencyAsset
      ? investedCents
      : rateEndOfPeriod && rateEndOfPeriod > 0
        ? Math.round((investedCents / 100) * rateEndOfPeriod * 100)
        : investedCents;
    const sellValueRubCents =
      costs?.market_value_rub ??
      (sellValueCentsAsset != null && isCurrencyAsset && rateEndOfPeriod && rateEndOfPeriod > 0
        ? Math.round((sellValueCentsAsset / 100) * rateEndOfPeriod * 100)
        : sellValueCentsAsset);

    return {
      dateStart,
      dateEnd,
      daysCount,
      annualFactor,
      primaryKind,
      avgDailyRub,
      avgDailyCurrency,
      incomeFromAsset: incomeAssetCents,
      incomeFromSale: incomeFromSaleCents,
      expenseForAsset: expenseAssetCents,
      expenseAcquisition: expenseAcquisitionCents,
      incomeFromAssetInCurrency: incomeFromAssetInCurrency ?? null,
      expenseForAssetInCurrency: expenseForAssetInCurrency ?? null,
      investmentInAsset: investmentInAssetCents,
      yieldAssetAnnualRub,
      yieldAssetAnnualCurrency,
      acquisitionCents,
      investedCents,
      hasMarketPrimary,
      currentMarketValueCents: sellValueCentsAsset,
      yieldInvestmentsAnnualRub,
      yieldInvestmentsAnnualCurrency,
      revaluationProfitRub,
      fxProfitRub,
      incomeRubCents,
      expenseRubCents,
      investedRubCents: investedRubCentsForYield,
      sellValueRubCents,
    };
  }, [item, todayKey, effectiveEndDate, costHistoryData, dynamicsTxsActive, dynamics, costs, getRateForDateKey, baseCurrency]);

  /** Показатели рентабельности и доходности вложений для размещения справа от параметров актива в шапке */
  const profitabilityCardsInHeader = useMemo(() => {
    if (!costs || !profitability) return null;
    const currencyCode = (item?.currency_code ?? "RUB").toUpperCase();
    const isCurrencyAsset = currencyCode !== baseCurrency;
    const fmt = (n: number) => new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    const pctFmt = (n: number) => new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n * 100);
    const gradientStyle = { background: PINK_GRADIENT, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" } as React.CSSProperties;
    const rentHasRub = profitability.yieldAssetAnnualRub != null;
    const rentHasCur = isCurrencyAsset && profitability.yieldAssetAnnualCurrency != null;
    const invHasRub = profitability.yieldInvestmentsAnnualRub != null;
    const invHasCur = isCurrencyAsset && profitability.yieldInvestmentsAnnualCurrency != null;
    const showRent = rentHasRub || rentHasCur;
    const showInv = invHasRub || invHasCur;
    if (!showRent && !showInv) return null;
    const rentRubNumerator = (profitability.incomeFromAsset - profitability.expenseForAsset) / 100 + (profitability.fxProfitRub ?? 0) / 100;
    const rentRubTooltip = (
      <div className="space-y-1.5 text-left">
        <div className="font-medium">Рентабельность ({baseCurrency})</div>
        <div>Формула: (Доход − Расход + Курсовые разницы) / Среднедневная стоимость × (365 / дней)</div>
        <div>Доход: {formatAmount(profitability.incomeFromAsset)} {baseCurrency}</div>
        <div>Расход: {formatAmount(profitability.expenseForAsset)} {baseCurrency}</div>
        {profitability.fxProfitRub != null && profitability.fxProfitRub !== 0 && (
          <div>Курсовые разницы: {formatAmount(profitability.fxProfitRub)} {baseCurrency}</div>
        )}
        <div>Среднедневная стоимость: {formatAmount(Math.round(profitability.avgDailyRub * 100))} {baseCurrency}</div>
        <div>Период: {profitability.dateStart} — {profitability.dateEnd} ({profitability.daysCount} дн.)</div>
        <div className="pt-0.5 border-t border-white/10">
          Расчёт: ({fmt(rentRubNumerator)} / {fmt(profitability.avgDailyRub)}) × {fmt(profitability.annualFactor)} = {profitability.yieldAssetAnnualRub! > 0 ? "+" : ""}{pctFmt(profitability.yieldAssetAnnualRub!)}%
        </div>
      </div>
    );
    const rentCurTooltip = profitability.incomeFromAssetInCurrency != null && profitability.expenseForAssetInCurrency != null && profitability.avgDailyCurrency != null ? (
      <div className="space-y-1.5 text-left">
        <div className="font-medium">Рентабельность ({currencyCode})</div>
        <div>Формула: (Доход − Расход) / Среднедневная стоимость × (365 / дней)</div>
        <div>Доход: {fmt(profitability.incomeFromAssetInCurrency)} {currencyCode}</div>
        <div>Расход: {fmt(profitability.expenseForAssetInCurrency)} {currencyCode}</div>
        <div>Среднедневная стоимость: {fmt(profitability.avgDailyCurrency)} {currencyCode}</div>
        <div>Период: {profitability.dateStart} — {profitability.dateEnd} ({profitability.daysCount} дн.)</div>
        <div className="pt-0.5 border-t border-white/10">
          Расчёт: ({fmt(profitability.incomeFromAssetInCurrency - profitability.expenseForAssetInCurrency)} / {fmt(profitability.avgDailyCurrency)}) × {fmt(profitability.annualFactor)} = {profitability.yieldAssetAnnualCurrency! > 0 ? "+" : ""}{pctFmt(profitability.yieldAssetAnnualCurrency!)}%
        </div>
      </div>
    ) : null;
    const invRubTooltip = (
      <div className="space-y-1.5 text-left">
        <div className="font-medium">Доходность вложений ({baseCurrency})</div>
        <div>Формула: ((Доход − Расход) + (Стоимость продажи − Вложения)) / Вложения × (365 / дней)</div>
        <div>Доход: {formatAmount(profitability.incomeFromAsset)} {baseCurrency}</div>
        <div>Расход: {formatAmount(profitability.expenseForAsset)} {baseCurrency}</div>
        <div>Стоимость продажи: {profitability.currentMarketValueCents != null ? formatAmount(profitability.currentMarketValueCents) : "—"}</div>
        <div>Вложения: {formatAmount(profitability.investedCents)}</div>
        <div>Период: {profitability.dateStart} — {profitability.dateEnd} ({profitability.daysCount} дн.)</div>
      </div>
    );
    const invCurTooltip = isCurrencyAsset && profitability.yieldInvestmentsAnnualCurrency != null ? (
      <div className="space-y-1.5 text-left">
        <div className="font-medium">Доходность вложений ({currencyCode})</div>
        <div>Формула: ((Доход − Расход) + (Стоимость продажи − Вложения)) / Вложения × (365 / дней)</div>
        <div>Доход: {profitability.incomeFromAssetInCurrency != null ? fmt(profitability.incomeFromAssetInCurrency) : "—"} {currencyCode}</div>
        <div>Расход: {profitability.expenseForAssetInCurrency != null ? fmt(profitability.expenseForAssetInCurrency) : "—"} {currencyCode}</div>
        <div>Стоимость продажи: {profitability.currentMarketValueCents != null ? fmt(profitability.currentMarketValueCents / 100) : "—"} {currencyCode}</div>
        <div>Вложения: {fmt(profitability.investedCents / 100)} {currencyCode}</div>
        <div>Период: {profitability.dateStart} — {profitability.dateEnd} ({profitability.daysCount} дн.)</div>
      </div>
    ) : null;
    const PctCard = ({ value, tooltip, code }: { value: number; tooltip: React.ReactNode; code: string }) => (
      <div className="flex flex-row items-center gap-2">
        <Tooltip content={tooltip} side="bottom">
          <span
            className="tabular-nums italic text-4xl font-semibold cursor-help whitespace-nowrap"
            style={value >= 0 ? gradientStyle : { color: RED }}
          >
            {value > 0 ? "+" : ""}{pctFmt(value)}%
          </span>
        </Tooltip>
        <CurrencyChip code={code} className="shrink-0" />
      </div>
    );
    return (
      <div className={`flex flex-col gap-3 ${showRent && showInv ? "sm:flex-row" : ""}`}>
        {showRent && (
          <div className="flex flex-col items-center gap-2">
            <div className="flex flex-col items-center gap-2">
              {rentHasRub && <PctCard value={profitability.yieldAssetAnnualRub!} tooltip={rentRubTooltip} code={baseCurrency} />}
              {rentHasCur && <PctCard value={profitability.yieldAssetAnnualCurrency!} tooltip={rentCurTooltip ?? ""} code={item?.currency_code ?? "RUB"} />}
            </div>
          </div>
        )}
        {showInv && (
          <div className="flex flex-col items-center gap-2">
            <div className="flex flex-col items-center gap-2">
              {invHasRub && <PctCard value={profitability.yieldInvestmentsAnnualRub!} tooltip={invRubTooltip} code={baseCurrency} />}
              {invHasCur && <PctCard value={profitability.yieldInvestmentsAnnualCurrency!} tooltip={invCurTooltip ?? ""} code={item?.currency_code ?? "RUB"} />}
            </div>
          </div>
        )}
      </div>
    );
  }, [costs, profitability, item, baseCurrency]);

  useEffect(() => {
    if (!qtyChartContainerReady || !qtyChartContainerRef.current) return;
    const element = qtyChartContainerRef.current;
    const updateSize = () => {
      const rect = element.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.round(rect.width));
      const nextHeight = Math.max(1, Math.round(rect.height));
      setQtyChartSize((prev) => {
        if (prev.width === nextWidth && prev.height === nextHeight) return prev;
        return { width: nextWidth, height: nextHeight };
      });
    };
    updateSize();
    const obs = new ResizeObserver(updateSize);
    obs.observe(element);
    return () => obs.disconnect();
  }, [qtyChartContainerReady, quantityBlockOpen]);

  useEffect(() => {
    if (!qtyChartHoverPoint?.x || qtyChartHoverIndex == null) { setQtyChartTooltipLeft(null); return; }
    const half = 100;
    const clamped = Math.max(half, Math.min(qtyChartHoverPoint.x, qtyChartSize.width - half));
    setQtyChartTooltipLeft(clamped);
  }, [qtyChartHoverPoint?.x, qtyChartHoverIndex, qtyChartSize.width]);

  const handleQtyChartPointerMove = useCallback(
    (event: React.MouseEvent<SVGSVGElement>) => {
      if (!qtyChartSvgRef.current || qtyChartSeries.length === 0) return;
      if (qtyChartSeries.length === 1) { setQtyChartHoverIndex(0); return; }
      const ctm = qtyChartSvgRef.current.getScreenCTM();
      if (!ctm) return;
      let svgX = 0;
      if (typeof DOMPoint !== "undefined") {
        svgX = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse()).x;
      } else {
        const point = qtyChartSvgRef.current.createSVGPoint();
        point.x = event.clientX; point.y = event.clientY;
        svgX = point.matrixTransform(ctm.inverse()).x;
      }
      const padding = qtyChartPadding;
      const innerWidth = qtyChartSize.width - padding.left - padding.right;
      const clampedX = Math.min(Math.max(svgX, padding.left), qtyChartSize.width - padding.right);
      const progress = (clampedX - padding.left) / innerWidth;
      const index = Math.round(progress * (qtyChartSeries.length - 1));
      setQtyChartHoverIndex(Math.min(Math.max(index, 0), qtyChartSeries.length - 1));
    },
    [qtyChartSeries.length, qtyChartSize, qtyChartPadding]
  );

  const buildItemCreatePayload = useCallback(
    (overrides: { primary_value_kind?: PrimaryValueKind }) => {
      if (!item) return null;
      const payload: Parameters<typeof updateItem>[1] = {
        kind: item.kind,
        type_code: item.type_code,
        name: item.name,
        currency_code: item.currency_code ?? "RUB",
        open_date: item.open_date,
        initial_balance_minor: item.initial_balance_minor,
        counterparty_id: item.counterparty_id ?? null,
        opening_counterparty_item_id: item.opening_counterparty_item_id ?? null,
        account_last7: item.account_last7 ?? null,
        contract_number: item.contract_number ?? null,
        card_last4: item.card_last4 ?? null,
        card_account_id: item.card_account_id ?? null,
        card_kind: item.card_kind ?? null,
        credit_limit: item.credit_limit ?? null,
        deposit_term_days: item.deposit_term_days ?? null,
        interest_rate: item.interest_rate ?? null,
        interest_payout_order: item.interest_payout_order ?? null,
        interest_capitalization: item.interest_capitalization ?? null,
        interest_payout_account_id: item.interest_payout_account_id ?? null,
        instrument_id: item.instrument_id ?? null,
        instrument_board_id: item.instrument_board_id ?? null,
        position_lots: item.position_lots ?? null,
        synonyms: item.synonyms ?? [],
        primary_value_kind: overrides.primary_value_kind ?? item.primary_value_kind ?? null,
      };
      return payload;
    },
    [item]
  );

  const handleActualizationFrequencyChange = async (value: string) => {
    if (!item || item.archived_at || item.closed_at) return;
    const next = normalizeActualizationFrequency(value);
    if (normalizeActualizationFrequency(item.actualization_frequency) === next) return;
    setSavingFrequency(true);
    try {
      const updated = await updateItemActualization(item.id, next);
      setItem(updated);
    } catch (e: unknown) {
      toast.error({
        title: "Не удалось сохранить частоту актуализации",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setSavingFrequency(false);
    }
  };

  const handlePrimaryValueKindChange = async (value: PrimaryValueKind): Promise<boolean> => {
    if (!item) return false;
    const payload = buildItemCreatePayload({ primary_value_kind: value });
    if (!payload) return false;
    try {
      const updated = await updateItem(item.id, payload);
      setItem(updated);
      try {
        const [freshItem, freshCosts] = await Promise.all([
          fetchItem(item.id),
          fetchItemCosts(item.id),
        ]);
        setItem(freshItem);
        setCosts(freshCosts);
      } catch {
        // Сохранение уже прошло; обновлённое значение из PATCH остаётся в состоянии.
      }
      return true;
    } catch (e: unknown) {
      toast.error({
        title: "Не удалось сохранить основную стоимость",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
      return false;
    }
  };

  const costChartCheckpointsByDate = useMemo(() => {
    const map = new Map<string, Array<{ id: number; checkpoint_at: string; status: "OK" | "MISMATCH"; stated_balance_cents: number; computed_balance_cents: number }>>();
    for (const cp of checkpoints) {
      const dateKey = dateKeyInTimezone(new Date(cp.checkpoint_at), displayTimezone);
      if (!map.has(dateKey)) map.set(dateKey, []);
      map.get(dateKey)!.push({
        id: cp.id,
        checkpoint_at: cp.checkpoint_at,
        status: cp.status === "OK" ? "OK" : "MISMATCH",
        stated_balance_cents: cp.stated_balance_cents,
        computed_balance_cents: cp.computed_balance_cents,
      });
    }
    return map;
  }, [checkpoints, displayTimezone]);

  if (loading && !item) {
    return <AppLoadingScreen />;
  }

  if (loadFailed && !item) {
    return (
      <main className={`min-h-screen px-8 py-8 box-border ${CONTENT_WIDTH_CLASS}`}>
        <div className="w-full">
          <p className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            Не удалось открыть актив
          </p>
          <p className="mt-2 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Вернитесь к списку активов и попробуйте снова.
          </p>
          <Button variant="outline" className="mt-4" asChild>
            <Link href="/assets">К активам</Link>
          </Button>
        </div>
      </main>
    );
  }

  if (!item) {
    return (
      <main className={`min-h-screen px-8 py-8 box-border ${CONTENT_WIDTH_CLASS}`}>
        <div className="w-full">
          <p style={{ color: PLACEHOLDER_COLOR_DARK }}>Актив не найден.</p>
          <Button variant="outline" className="mt-4" asChild>
            <Link href="/assets">К активам</Link>
          </Button>
        </div>
      </main>
    );
  }

  const TypeIcon = TYPE_ICON_BY_CODE[item.type_code];
  const photoUrl = getItemPhotoUrl(item, API_BASE);
  const icon3dPath = assetIconPath(item.type_code, iconFormat, item.card_kind);
  const isArchived = Boolean(item.archived_at);
  const isClosed = Boolean(item.closed_at);
  const openDateLabel =
    item.open_date
      ? new Date(`${item.open_date}T00:00:00`).toLocaleDateString("ru-RU", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })
      : "";
  const effectiveKind = getEffectiveItemKind(item, item.current_value_rub ?? 0);
  const isLiability = effectiveKind === "LIABILITY";
  // Форма как у TX (мягкое пятно → чёрный), палитра как у заголовков активов/пассивов.
  const heroGradientRaw = isLiability
    ? LIABILITY_DETAIL_HEADER_GRADIENT_TX
    : ASSET_DETAIL_HEADER_GRADIENT_TX;
  /** На десктопе без чёрной подложки — только цветные пятна поверх фона приложения. */
  const heroGradient = viewportIsDesktop
    ? headerGradientWithoutBlackBase(heroGradientRaw)
    : heroGradientRaw;
  const canEditAsset = !isArchived && !isClosed;
  const itemSourceLabel = item.source
    ? ITEM_SOURCE_LABELS[item.source] ?? item.source
    : null;
  const metaFooter = (
    <div
      className="flex flex-col gap-1.5 px-1 text-center text-sm"
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      <div>
        Создан {formatInstantDateTimeFriendly(item.created_at, displayTimezone)}
      </div>
      {itemSourceLabel ? <div>Источник: {itemSourceLabel}</div> : null}
      {item.open_date ? (
        <div>Дата появления: {formatOpenDateFriendly(item.open_date)}</div>
      ) : null}
    </div>
  );

  const actualizationFrequency = normalizeActualizationFrequency(item.actualization_frequency);
  const actualizationFrequencyIndex = ACTUALIZATION_FREQUENCY_OPTIONS.findIndex(
    (option) => option.value === actualizationFrequency
  );
  const actualizationFrequencyControl = (
    <div className="mb-3">
      {canEditAsset ? (
        <div className="grid min-w-0 gap-2">
          <Label
            style={{ color: ACTIVE_TEXT_DARK }}
            className="flex min-h-6 flex-wrap items-center gap-x-1.5 gap-y-0"
          >
            Частота актуализации
          </Label>
          <ArrowStepper
            label={actualizationFrequencyLabel(actualizationFrequency)}
            prevLabel="Чаще"
            nextLabel="Реже"
            prevDisabled={actualizationFrequencyIndex <= 0}
            nextDisabled={
              actualizationFrequencyIndex >= ACTUALIZATION_FREQUENCY_OPTIONS.length - 1
            }
            disabled={savingFrequency}
            onPrev={() => {
              void handleActualizationFrequencyChange(
                shiftActualizationFrequency(actualizationFrequency, -1)
              );
            }}
            onNext={() => {
              void handleActualizationFrequencyChange(
                shiftActualizationFrequency(actualizationFrequency, 1)
              );
            }}
          />
        </div>
      ) : (
        <p className="text-sm">
          <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Частота актуализации: </span>
          <span style={{ color: ACTIVE_TEXT_DARK }}>
            {actualizationFrequencyLabel(item.actualization_frequency)}
          </span>
        </p>
      )}
    </div>
  );

  const confirmDeleteAsset = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await archiveItem(item.id);
      setDeleteConfirmOpen(false);
      await load();
      toast.success({ title: "Актив архивирован", text: `${item.name} перемещён в архив.` });
    } catch (e: any) {
      toast.error({
        title: "Не удалось архивировать актив",
        text: e?.message ?? "Попробуйте ещё раз.",
      });
      setDeleteConfirmOpen(false);
    } finally {
      setActionBusy(false);
    }
  };

  const squareActions: DetailAction[] = [];
  if (!isArchived) {
    if (canEditAsset) {
      squareActions.push({
        key: "edit",
        label: "Изменить",
        ariaLabel: "Редактировать",
        iconSrc: editIconPath(),
        iconPx: 30,
        disabled: actionBusy,
        onClick: () => {
          setDeleteConfirmOpen(false);
          handleEditClick();
        },
      });
      if (item.instrument_id) {
        squareActions.push({
          key: "buy-sell",
          label: "Купить/продать",
          ariaLabel: "Купить или продать актив",
          Icon: TrendingUp,
          disabled: actionBusy,
          onClick: () => {
            setDeleteConfirmOpen(false);
            handleBuySellClick();
          },
        });
      }
      if (
        (item.primary_value_kind ?? "BALANCE") === "MARKET" &&
        !item.instrument_id &&
        !isClosed
      ) {
        squareActions.push({
          key: "update-market",
          label: "Обновить",
          ariaLabel: "Обновить рыночную стоимость",
          iconSrc: refreshIconPath(),
          disabled: actionBusy,
          onClick: () => {
            setDeleteConfirmOpen(false);
            setEditMarketValueModalOpen(true);
          },
        });
      }
      squareActions.push({
        key: "close",
        label: "Закрыть",
        ariaLabel: "Закрыть актив",
        iconSrc: closeIconPath(),
        iconPx: 34,
        disabled: actionBusy,
        onClick: () => {
          setDeleteConfirmOpen(false);
          handleCloseClick();
        },
      });
    } else if (isClosed) {
      squareActions.push({
        key: "edit-closed-at",
        label: "Дата закрытия",
        ariaLabel: "Изменить дату закрытия",
        Icon: Calendar,
        disabled: actionBusy,
        onClick: () => {
          setDeleteConfirmOpen(false);
          handleEditClosedAtOpen();
        },
      });
    }
    squareActions.push({
      key: "delete",
      label: "Удалить",
      ariaLabel: deleteConfirmOpen ? "Скрыть подтверждение удаления" : "Удалить",
      iconSrc: deleteIconPath(),
      disabled: actionBusy,
      onClick: () => setDeleteConfirmOpen((open) => !open),
    });
  }

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К активам и обязательствам">
      <Link href="/assets" className="text-white/90 hover:text-white active:scale-90">
        <NextImage
          src="/images/navigation/expand.png"
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 rotate-90"
        />
      </Link>
    </IconButton>
  );

  const actionsBar =
    !isDesktop && squareActions.length > 0 ? (
      <DetailActionsBar
        actions={squareActions}
        confirmOpen={deleteConfirmOpen}
        onConfirmOpenChange={setDeleteConfirmOpen}
        confirmMessage={`Вы уверены, что хотите удалить ${isLiability ? "обязательство" : "актив"}?`}
        onConfirm={() => void confirmDeleteAsset()}
        confirmBusy={actionBusy}
      />
    ) : null;

  type CostSectionRowKey = "balance" | "market" | "acquisition" | "invested";
  const renderCostSectionExpandedContent = (opts: {
    rowKey: CostSectionRowKey;
    isMobileOverlay: boolean;
  }) => {
    const { rowKey, isMobileOverlay } = opts;
    const series = costChartSeriesByKey[rowKey];
    const displaySeries = costChartDisplaySeriesByKey[rowKey];
    return (
      <div className="min-w-0" style={{ backgroundColor: "transparent" }}>
        {item.currency_code && item.currency_code.toUpperCase() !== baseCurrency ? (
          <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
            <SegmentedSelector
              options={[{ value: "RUB", label: baseCurrency }, { value: "CURRENCY", label: item.currency_code }]}
              value={costChartCurrency}
              onChange={(v) => setCostChartCurrency(v === "RUB" || v === "CURRENCY" ? v : "RUB")}
              segmentWidth="auto"
              className="w-fit shrink-0"
            />
          </div>
        ) : null}
        {loadingCostHistory ? (
          <Skeleton className={`w-full ${isMobileOverlay ? "h-[260px]" : "h-[200px]"} rounded-[9px]`} />
        ) : series.length === 0 ? (
          <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Нет данных за период.</p>
        ) : (
          <AssetCostChartCanvas
            series={series}
            displaySeries={displaySeries}
            rowKey={rowKey}
            currencyMode={costChartCurrency}
            currencyCode={item.currency_code ?? "RUB"}
            isMobileOverlay={isMobileOverlay}
            checkpointsByDate={rowKey === "balance" ? costChartCheckpointsByDate : undefined}
            getRateForDateKey={getRateForDateKey}
            timeLabel={(iso) => timeInTimezone(new Date(iso), displayTimezone)}
          />
        )}
      </div>
    );
  };

  const renderQuantityChart = () => {
    const isCrypto = item.type_code === "crypto";
    if (loadingCostHistory) {
      return <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Загрузка...</p>;
    }
    if (qtyChartSeries.length === 0) {
      return <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Нет данных за период.</p>;
    }
    if (!qtyChartGeometry) return null;
    return (
      <div
        ref={(el) => { qtyChartContainerRef.current = el; setQtyChartContainerReady(!!el); }}
        className="relative w-full min-w-0"
        style={{ aspectRatio: `${qtyChartSize.width}/${qtyChartSize.height}` }}
      >
        {qtyChartHoverPoint != null && qtyChartHoverIndex != null && qtyChartSeries[qtyChartHoverIndex] && (
          <div
            ref={qtyChartTooltipRef}
            className="pointer-events-none absolute z-20 whitespace-nowrap rounded-[9px] px-4 py-3 text-[14px] font-normal text-right"
            style={{ left: qtyChartTooltipLeft != null ? `${qtyChartTooltipLeft}px` : `${qtyChartHoverPoint.x}px`, top: 0, transform: "translate(-50%, 0)", backgroundColor: MODAL_BG }}
          >
            <div className="whitespace-nowrap" style={{ color: PLACEHOLDER_COLOR_DARK }}>{formatChartDate(new Date(qtyChartSeries[qtyChartHoverIndex]!.date))}</div>
            <div className="mt-2 flex items-center justify-between gap-3" style={{ color: ACTIVE_TEXT_DARK }}>
              <span>Количество</span>
              <span className="tabular-nums">
                {isCrypto
                  ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 10 }).format(qtyChartSeries[qtyChartHoverIndex]!.value)
                  : new Intl.NumberFormat("ru-RU").format(qtyChartSeries[qtyChartHoverIndex]!.value) + " л."}
              </span>
            </div>
          </div>
        )}
        <svg ref={qtyChartSvgRef} viewBox={`0 0 ${qtyChartGeometry.width} ${qtyChartGeometry.height}`} className="h-full w-full cursor-pointer" style={{ overflow: "visible" }} onMouseMove={handleQtyChartPointerMove} onMouseLeave={() => setQtyChartHoverIndex(null)}>
          <defs>
            <linearGradient id="qty-chart-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ACCENT} stopOpacity={0.35} />
              <stop offset="100%" stopColor={ACCENT} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={qtyChartGeometry.areaPath} fill="url(#qty-chart-area)" />
          <path d={qtyChartGeometry.linePath} fill="none" stroke={ACCENT} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          {qtyChartDividers.map((div, idx) => (
            <line key={`qdiv-${idx}-${div.x}`} x1={div.x} x2={div.x} y1={qtyChartGeometry.padding.top} y2={qtyChartGeometry.padding.top + qtyChartGeometry.innerHeight} stroke={PLACEHOLDER_COLOR_DARK} strokeWidth={div.type === "year" ? 1.5 : 1} strokeOpacity={div.type === "year" ? 0.9 : 0.5} />
          ))}
          <line x1={qtyChartGeometry.padding.left} x2={qtyChartGeometry.width - qtyChartGeometry.padding.right} y1={qtyChartGeometry.baselineY} y2={qtyChartGeometry.baselineY} stroke={PLACEHOLDER_COLOR_DARK} strokeWidth={1} strokeDasharray="4 4" strokeOpacity={0.7} />
          {qtyChartHoverPoint && (
            <>
              <line x1={qtyChartHoverPoint.x} x2={qtyChartHoverPoint.x} y1={qtyChartGeometry.padding.top} y2={qtyChartGeometry.padding.top + qtyChartGeometry.innerHeight} stroke={PLACEHOLDER_COLOR_DARK} strokeDasharray="4 6" />
              <circle cx={qtyChartHoverPoint.x} cy={qtyChartHoverPoint.y} r={6} fill={ACCENT} stroke="#fff" strokeWidth={2} />
            </>
          )}
          {qtyChartGeometry.dayMarks.map((mark, idx) => (
            <text key={idx} x={mark.x} y={qtyChartGeometry.height - 12} textAnchor={idx === 0 ? "start" : idx === qtyChartGeometry.dayMarks.length - 1 ? "end" : "middle"} fontSize={14} fill={ACTIVE_TEXT_DARK}>{mark.label}</text>
          ))}
        </svg>
      </div>
    );
  };

  const renderMobileQuantityDetails = () => {
    const isCrypto = item.type_code === "crypto";
    const formatQtyAbs = (value: number) => {
      const text = isCrypto
        ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 10 }).format(Math.abs(value))
        : new Intl.NumberFormat("ru-RU").format(Math.abs(value));
      return isCrypto ? text : `${text} л.`;
    };
    const formatSignedQty = (value: number) =>
      value > 0 ? `+${formatQtyAbs(value)}` : value < 0 ? `−${formatQtyAbs(value)}` : formatQtyAbs(0);
    const amountStyle = { color: ACTIVE_TEXT_DARK, fontSize: "0.875rem", fontWeight: 500 } as const;
    const startShown = item.history_status === "HISTORICAL" && quantitySummary.startQty !== 0;
    const empty =
      quantityHistoryRows.length === 0 &&
      (item.history_status === "HISTORICAL" ? quantitySummary.startQty : 0) === 0;
    const summary = [
      { title: "На начало", value: item.history_status === "HISTORICAL" ? quantitySummary.startQty : 0 },
      { title: "Куплено", value: quantitySummary.totalBuy },
      { title: "Продано", value: quantitySummary.totalSell },
      { title: "Сейчас", value: quantitySummary.current },
    ];
    return (
      <div className="flex flex-col gap-4">
        {renderQuantityChart()}
        {quantityHistoryFailed ? (
          <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            История операций недоступна
          </p>
        ) : loadingQuantityHistory ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full rounded-[9px]" />
            <Skeleton className="h-4 w-[85%] rounded-[9px]" />
            <Skeleton className="h-4 w-full rounded-[9px]" />
            <Skeleton className="h-4 w-[75%] rounded-[9px]" />
          </div>
        ) : empty ? (
          <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Нет операций покупки и продажи</p>
        ) : (
          <div className="flex flex-col">
            {startShown ? (
              <div className="flex items-center justify-between gap-3 border-b border-white/10 py-2.5">
                <div className="min-w-0">
                  <div className="text-xs tabular-nums" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    {item.open_date
                      ? new Date(item.open_date).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" })
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Начальное количество</div>
                </div>
                <span className="shrink-0 text-sm font-medium tabular-nums" style={{ color: ACTIVE_TEXT_DARK }}>
                  {formatQtyAbs(quantitySummary.startQty)}
                </span>
              </div>
            ) : null}
            {quantityHistoryRows.map(({ tx, type, delta, balanceAfter, priceCents, avgBuyPriceAfterCents }) => {
              const amountColor = type === "Покупка" ? GREEN : RED;
              return (
                <div key={tx.id} className="flex flex-col gap-1.5 border-b border-white/10 py-2.5 last:border-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs tabular-nums" style={{ color: PLACEHOLDER_COLOR_DARK }}>{formatTxDateCell(tx.transaction_date)}</div>
                      <div className="mt-0.5 text-sm" style={{ color: amountColor }}>{type}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-medium tabular-nums" style={{ color: amountColor }}>{formatSignedQty(delta)}</div>
                      <div className="text-xs tabular-nums" style={{ color: PLACEHOLDER_COLOR_DARK }}>ост. {formatQtyAbs(balanceAfter)}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>Цена операции</span>
                    {priceCents != null ? (
                      <AmountWithCurrency valueCents={priceCents} currencyCode={item.currency_code ?? "RUB"} className="shrink-0" amountStyle={amountStyle} />
                    ) : (
                      <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>—</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>Ср. цена покупки</span>
                    {avgBuyPriceAfterCents != null ? (
                      <AmountWithCurrency valueCents={avgBuyPriceAfterCents} currencyCode={item.currency_code ?? "RUB"} className="shrink-0" amountStyle={amountStyle} />
                    ) : (
                      <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>—</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!quantityHistoryFailed && !loadingQuantityHistory ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {summary.map((row) => (
              <div key={row.title} className="min-w-0">
                <div className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>{row.title}</div>
                <div className="mt-0.5 text-sm font-medium tabular-nums" style={{ color: ACTIVE_TEXT_DARK }}>{formatQtyAbs(row.value)}</div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <main className={detailPageMainClass(viewportIsDesktop)}>
      <div className="flex w-full min-w-0 flex-col">
        {/* Шапка: full-bleed градиент на всю область контента */}
        <div
            data-screen-header
            className={detailHeaderShellClass(viewportIsDesktop)}
            style={{ paddingTop: detailHeaderPaddingTop(viewportIsDesktop) }}
          >
            <div
              aria-hidden
              className={detailHeaderGradientClass(Boolean(photoUrl), viewportIsDesktop)}
              style={detailHeaderGradientStyle(viewportIsDesktop, Boolean(photoUrl))}
            >
              {photoUrl ? (
                <DetailHeaderPhotoBackdrop
                  src={photoUrl}
                  isDesktop={viewportIsDesktop}
                />
              ) : null}
              {!photoUrl || viewportIsDesktop ? (
                <div className="absolute inset-0" style={{ background: heroGradient }} />
              ) : null}
            </div>
            <div className={detailHeaderContentClass(viewportIsDesktop)}>
            <div className="pointer-events-auto relative z-10 flex min-h-9 items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              {openDateLabel ? (
                <TappableField
                  ariaLabel="Изменить дату появления"
                  disabled={!canEditAsset}
                  onClick={canEditAsset ? () => openAssetFieldEdit("openDate") : undefined}
                  className="px-12 text-center text-sm"
                >
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>{openDateLabel}</span>
                </TappableField>
              ) : (
                <div className="h-9 px-12" aria-hidden />
              )}
            </div>
            {photoUrl ? (
              <DetailHeaderPhotoStage
                src={photoUrl}
                isDesktop={viewportIsDesktop}
                editable
                ariaLabel="Изменить фотографию"
                onClick={() => itemPhotoInputRef.current?.click()}
              />
            ) : null}
            <div
              className={cn(
                "pointer-events-auto relative z-10 flex flex-col items-center text-center px-2",
                photoUrl && "gap-5"
              )}
            >
              {!photoUrl ? (
                <button
                  type="button"
                  className="relative grid h-20 w-20 place-items-center overflow-hidden rounded-lg active:opacity-90"
                  onClick={() => itemPhotoInputRef.current?.click()}
                  aria-label="Добавить фотографию"
                >
                  {icon3dPath ? (
                    <img
                      src={icon3dPath}
                      alt=""
                      className="h-full w-full object-contain"
                      onError={() => setIconFormat(null)}
                    />
                  ) : TypeIcon ? (
                    <div className="flex h-full w-full items-center justify-center" style={{ color: ACCENT }}>
                      <TypeIcon className="h-12 w-12" strokeWidth={1.5} />
                    </div>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-[rgba(93,95,215,0.22)]">
                      <Camera className="h-8 w-8" style={{ color: PLACEHOLDER_COLOR_DARK }} />
                    </div>
                  )}
                </button>
              ) : null}
              <input
                ref={itemPhotoInputRef}
                type="file"
                accept={ALLOWED_PHOTO_TYPES.join(",")}
                className="hidden"
                disabled={itemPhotoUploading}
                onChange={(e) => handleItemPhotoChange(e.target.files?.[0] ?? null)}
              />
              <div className={cn("flex w-full flex-col items-center", !photoUrl && "mt-3", photoUrl && "pt-2")}>
              <TappableField
                ariaLabel="Изменить название"
                disabled={!canEditAsset}
                onClick={canEditAsset ? () => openAssetFieldEdit("name") : undefined}
              >
                <h1
                  className="max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {item.name}
                </h1>
              </TappableField>
              <div className="mt-1 flex max-w-full flex-wrap items-center justify-center gap-2">
                <span
                  className="text-sm font-normal"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {getItemTypeLabel(item)}
                </span>
                {item.interest_rate != null ? (
                  <span
                    className={CHIP_SHELL_CLASS}
                    style={{ backgroundColor: ACCENT, color: ACTIVE_TEXT_DARK }}
                  >
                    {formatAnnualRateChipLabel(item.interest_rate)}
                  </span>
                ) : null}
              </div>
              {(() => {
                const loanPlanSummary = formatLoanEndSummary(item);
                if (!loanPlanSummary) return null;
                return (
                  <span
                    className="mt-1 max-w-[20rem] text-sm font-normal leading-snug"
                    style={{ color: PLACEHOLDER_COLOR_DARK }}
                  >
                    {loanPlanSummary}
                  </span>
                );
              })()}
              <LinkedBrokerageAccountsMeta
                links={item.linked_brokerage_accounts}
                counterpartiesById={counterpartiesById}
                align="center"
                className="mt-2.5"
              />
              {item.counterparty_id && !itemCounterparty && (
                <div className="mt-2 flex items-center gap-1.5">
                  <Skeleton className="h-5 w-5 shrink-0 rounded-full" circle />
                  <Skeleton className="h-4 w-24 rounded-[9px]" />
                </div>
              )}
              {itemCounterparty && CounterpartyFallbackIcon && (
                <div className="mt-2 flex items-center gap-1.5">
                  <div className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                    <CardIcon
                      src={counterpartyCurrentSrc && !showCounterpartyIcon ? counterpartyCurrentSrc : null}
                      alt={buildCounterpartyDisplayName(itemCounterparty)}
                      fallbackIcon={CounterpartyFallbackIcon}
                      size={20}
                      shadow={false}
                      objectFit="contain"
                      fallbackIconColor="rgba(255,255,255,0.7)"
                      onError={counterpartyOnError}
                    />
                  </div>
                  <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    {buildCounterpartyDisplayName(itemCounterparty)}
                  </span>
                </div>
              )}
              {item.synonyms && item.synonyms.length > 0 && (
                <SynonymChipsRow
                  synonyms={item.synonyms}
                  className="mt-2.5 justify-center"
                />
              )}
              </div>
            </div>
            </div>
          </div>

        {/* Мобильные блоки: контрольные точки, стоимость, доходы/расходы, транзакции */}
        {!isDesktop && (() => {
          const primaryKind = (item.primary_value_kind ?? "BALANCE") as PrimaryValueKind;
          const isBalancePrimary = primaryKind === "BALANCE";
          const costRows = costs
            ? ([
                { kind: "BALANCE" as PrimaryValueKind, key: "balance" as const, label: "Балансовая стоимость", valueCents: costs.balance_currency_cents },
                { kind: "MARKET" as PrimaryValueKind, key: "market" as const, label: "Рыночная стоимость", valueCents: costs.market_rub },
                { kind: "ACQUISITION" as PrimaryValueKind, key: "acquisition" as const, label: "Стоимость приобретения", valueCents: costs.acquisition_rub },
                { kind: "INVESTED" as PrimaryValueKind, key: "invested" as const, label: "Стоимость вложенных средств", valueCents: costs.invested_rub },
              ] as const)
            : [];
          const primaryRow = costRows.find((r) => r.kind === primaryKind) ?? costRows[0];
          const assetCurrency = (item.currency_code ?? "RUB").toUpperCase();
          const showRubEquivalent = assetCurrency !== baseCurrency;
          const rubCentsForKind = (
            kind: PrimaryValueKind,
            valueCents: number | null
          ): number | null => {
            if (!showRubEquivalent || !costs || valueCents == null) return null;
            if (kind === "BALANCE") {
              return costs.balance_rub_cents ?? item.balance_rub_cents ?? item.current_value_rub ?? null;
            }
            if (kind === "MARKET") {
              if (costs.market_value_rub != null) return costs.market_value_rub;
              if (item.latest_market_value_rub != null) return item.latest_market_value_rub;
            }
            const rate = getRateForDateKey(todayKey);
            if (rate == null || rate <= 0) return null;
            return Math.round(valueCents * rate);
          };
          const renderRubEquivalent = (cents: number | null) =>
            showRubEquivalent ? (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="text-sm font-medium tabular-nums"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {cents != null ? formatAmount(cents) : "—"}
                </span>
                <CurrencyChip code={baseCurrency} className="shrink-0" />
              </span>
            ) : null;
          const requestPrimaryChange = (kind: PrimaryValueKind) => {
            if (kind !== primaryRow.kind) setPendingPrimaryKind(kind);
          };
          const checkpointsPreview = checkpointsSortedDesc.slice(0, mobileCheckpointVisibleCount);
          const hasMoreCheckpoints = checkpointsSortedDesc.length > mobileCheckpointVisibleCount;

          return (
            <div className={detailBodyClass(viewportIsDesktop, "min-w-0 gap-4")}>
              {actionsBar}
              {!costs || !primaryRow ? (
                <Skeleton className="h-[72px] w-full rounded-[9px]" />
              ) : (
                (() => {
                  const secondaryRows = costRows.filter((row) => row.kind !== primaryRow.kind);
                  return (
                    <div className="w-full min-w-0">
                      <div
                        className="relative z-10 w-full rounded-[9px] p-[2px]"
                        style={{ backgroundImage: PINK_GRADIENT }}
                      >
                        <div
                          className="flex flex-col gap-3 overflow-hidden rounded-[9px] px-4 py-3"
                          style={{
                            backgroundImage: [
                              "linear-gradient(90deg, rgba(36, 145, 255, 0.28) 0%, rgba(108, 93, 215, 0.32) 45%, rgba(179, 63, 119, 0.28) 100%)",
                              `linear-gradient(${BACKGROUND_DT}, ${BACKGROUND_DT})`,
                            ].join(","),
                          }}
                        >
                          <span
                            className="truncate text-lg font-medium"
                            style={{ color: ACTIVE_TEXT_DARK }}
                          >
                            {primaryRow.label}
                          </span>
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            {primaryRow.valueCents != null ? (
                              <>
                                <span className="inline-flex items-center gap-2">
                                  <span
                                    className="text-[28px] font-semibold leading-7 tabular-nums"
                                    style={{ color: ACTIVE_TEXT_DARK }}
                                  >
                                    {formatAmount(primaryRow.valueCents)}
                                  </span>
                                  <CurrencyChip
                                    code={item.currency_code ?? "RUB"}
                                    className="shrink-0"
                                  />
                                </span>
                                {renderRubEquivalent(rubCentsForKind(primaryRow.kind, primaryRow.valueCents))}
                              </>
                            ) : (
                              <span
                                className="text-[28px] font-semibold leading-7"
                                style={{ color: ACTIVE_TEXT_DARK }}
                              >
                                —
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {secondaryRows.length > 0 ? (
                        <>
                          <button
                            type="button"
                            aria-expanded={mobileCostValuesExpanded}
                            aria-label={
                              mobileCostValuesExpanded
                                ? "Скрыть остальные стоимости"
                                : "Показать остальные стоимости"
                            }
                            className={cn(
                              "relative z-0 mx-3 flex w-[calc(100%-1.5rem)] items-center justify-between gap-3 px-4 py-3 text-left active:opacity-90",
                              !mobileCostValuesExpanded && "rounded-b-[10px]"
                            )}
                            style={{ backgroundColor: MODAL_BG }}
                            onClick={() => setMobileCostValuesExpanded((open) => !open)}
                          >
                            <span className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                              Другие стоимости
                            </span>
                            {mobileCostValuesExpanded ? (
                              <ChevronUp className="size-4 shrink-0" strokeWidth={2} style={{ color: PLACEHOLDER_COLOR_DARK }} />
                            ) : (
                              <ChevronDown className="size-4 shrink-0" strokeWidth={2} style={{ color: PLACEHOLDER_COLOR_DARK }} />
                            )}
                          </button>
                          <div
                            className={cn(
                              "relative z-0 mx-3 grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
                              mobileCostValuesExpanded
                                ? "grid-rows-[1fr]"
                                : "grid-rows-[0fr]"
                            )}
                          >
                            <div
                              className="overflow-hidden"
                              inert={mobileCostValuesExpanded ? undefined : true}
                            >
                              {secondaryRows.map((row, index) => {
                                const isLast = index === secondaryRows.length - 1;
                                return (
                                  <button
                                    key={row.key}
                                    type="button"
                                    className={cn(
                                      "flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:opacity-90",
                                      isLast ? "rounded-b-[10px]" : "rounded-none"
                                    )}
                                    style={{ backgroundColor: MODAL_BG }}
                                    onClick={() => requestPrimaryChange(row.kind)}
                                  >
                                    <span
                                      className="min-w-0 text-sm leading-snug"
                                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                                    >
                                      {row.label}
                                    </span>
                                    {row.valueCents != null ? (
                                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
                                        <span className="inline-flex items-center gap-2">
                                          <span
                                            className="tabular-nums"
                                            style={{
                                              color: ACTIVE_TEXT_DARK,
                                              fontSize: "1rem",
                                              fontWeight: 500,
                                            }}
                                          >
                                            {formatAmount(row.valueCents)}
                                          </span>
                                          <CurrencyChip
                                            code={item.currency_code ?? "RUB"}
                                            className="shrink-0"
                                          />
                                        </span>
                                        {renderRubEquivalent(rubCentsForKind(row.kind, row.valueCents))}
                                      </div>
                                    ) : (
                                      <span
                                        className="shrink-0 text-base font-medium"
                                        style={{ color: ACTIVE_TEXT_DARK }}
                                      >
                                        —
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </>
                      ) : null}
                    </div>
                  );
                })()
              )}

              {costs && primaryRow ? (
                <section
                  className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
                  style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="min-w-0 truncate text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                      {primaryRow.label}
                    </h2>
                    {primaryRow.key === "market" && !item.instrument_id && !isArchived && !isClosed ? (
                      <button
                        type="button"
                        aria-label="Добавить стоимость"
                        className="grid size-9 shrink-0 place-items-center rounded-[4px] transition-transform active:scale-90"
                        style={{ backgroundColor: ACCENT }}
                        onClick={() => setEditMarketValueModalOpen(true)}
                      >
                        <NextImage
                          src={addIconPath()}
                          alt=""
                          width={22}
                          height={22}
                          unoptimized
                          className="size-[22px] object-contain"
                          draggable={false}
                        />
                      </button>
                    ) : null}
                  </div>
                  {renderCostSectionExpandedContent({
                    rowKey: primaryRow.key,
                    isMobileOverlay: !viewportIsDesktop,
                  })}
                </section>
              ) : null}

              {isBalancePrimary && (
                <div className={cn(surfaceClass, "px-4 py-4")} style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3
                      className="flex min-w-0 items-center gap-2 truncate text-lg font-medium"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      <NextImage
                        src={checkpointsSectionIconPath()}
                        alt=""
                        width={28}
                        height={28}
                        unoptimized
                        className="size-7 shrink-0 object-contain"
                        aria-hidden
                      />
                      Контрольные точки
                    </h3>
                    <button
                      type="button"
                      aria-label="Добавить контрольную точку"
                      className="grid size-9 shrink-0 place-items-center rounded-[4px] transition-transform active:scale-90"
                      style={{ backgroundColor: ACCENT }}
                      onClick={() => openCheckpointModal(null)}
                    >
                      <NextImage
                        src={addIconPath()}
                        alt=""
                        width={22}
                        height={22}
                        unoptimized
                        className="size-[22px] object-contain"
                        draggable={false}
                      />
                    </button>
                  </div>
                  {actualizationFrequencyControl}
                  {checkpointsPreview.length === 0 ? (
                    <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Нет контрольных точек.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {checkpointsPreview.map((cp) => {
                        const dateTimeLabel = formatInstantDateTimeFriendly(cp.checkpoint_at, displayTimezone);
                        const isOk = cp.status === "OK";
                        const isExpanded = mobileCheckpointExpandedId === cp.id;
                        const deviationCents = cp.computed_balance_cents - cp.stated_balance_cents;
                        const deviationText =
                          (deviationCents > 0 ? "+" : "") + formatAmount(deviationCents);
                        const amountStyle = {
                          color: ACTIVE_TEXT_DARK,
                          fontWeight: 500,
                          fontSize: "0.875rem",
                        } as React.CSSProperties;
                        return (
                          <div
                            key={cp.id}
                            className="w-full overflow-hidden rounded-[9px]"
                            style={{ backgroundColor: isOk ? GREEN_FILL : RED_FILL }}
                          >
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 px-3 py-2.5 text-left active:opacity-90"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setMobileCheckpointExpandedId((prev) =>
                                  prev === cp.id ? null : cp.id
                                )
                              }
                            >
                              <NextImage
                                src={checkpointIconPath(isOk ? "OK" : "MISMATCH")}
                                alt=""
                                width={22}
                                height={22}
                                unoptimized
                                className="size-[22px] shrink-0 object-contain"
                                aria-hidden
                              />
                              <span
                                className="min-w-0 truncate text-base font-medium tabular-nums"
                                style={{ color: ACTIVE_TEXT_DARK }}
                              >
                                {dateTimeLabel}
                              </span>
                              {!isOk ? (
                                <div className="ml-auto flex shrink-0 items-center gap-2">
                                  <span className="tabular-nums text-sm font-medium" style={amountStyle}>
                                    {deviationText}
                                  </span>
                                  <CurrencyChip
                                    code={item.currency_code ?? "RUB"}
                                    className="shrink-0"
                                  />
                                </div>
                              ) : null}
                            </button>
                            {isExpanded ? (
                              <div className="flex flex-col gap-2 px-3 pb-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                                    Расчётное сальдо
                                  </span>
                                  <AmountWithCurrency
                                    valueCents={cp.computed_balance_cents}
                                    currencyCode={item.currency_code ?? "RUB"}
                                    className="shrink-0"
                                    amountStyle={amountStyle}
                                  />
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                                    Должно быть
                                  </span>
                                  <AmountWithCurrency
                                    valueCents={cp.stated_balance_cents}
                                    currencyCode={item.currency_code ?? "RUB"}
                                    className="shrink-0"
                                    amountStyle={amountStyle}
                                  />
                                </div>
                                <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    className="inline-flex h-9 items-center gap-1.5 rounded-[9px] px-2.5 active:scale-95"
                                    style={{
                                      backgroundColor: ACCENT_FILL_LIGHT_SOLID,
                                      color: ACTIVE_TEXT_DARK,
                                    }}
                                    onClick={() => openCheckpointModal(cp.id)}
                                  >
                                    <NextImage
                                      src={editIconPath()}
                                      alt=""
                                      width={20}
                                      height={20}
                                      unoptimized
                                      className="size-5 object-contain"
                                    />
                                    <span className="text-sm font-medium">Редактировать</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="inline-flex h-9 items-center gap-1.5 rounded-[9px] px-2.5 active:scale-95"
                                    style={{
                                      backgroundColor: ACCENT_FILL_LIGHT_SOLID,
                                      color: ACTIVE_TEXT_DARK,
                                    }}
                                    onClick={() => deleteCheckpoint(cp.id)}
                                  >
                                    <NextImage
                                      src={deleteIconPath()}
                                      alt=""
                                      width={18}
                                      height={18}
                                      unoptimized
                                      className="size-[18px] object-contain"
                                    />
                                    <span className="text-sm font-medium">Удалить</span>
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {hasMoreCheckpoints && (
                    <div className="pt-2">
                      <Button
                        type="button"
                        variant="glass"
                        className="w-full rounded-[9px] border-0"
                        style={
                          {
                            "--glass-bg": "rgba(108, 93, 215, 0.22)",
                            "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
                          } as React.CSSProperties
                        }
                        onClick={() => setMobileCheckpointVisibleCount((n) => n + 5)}
                      >
                        Показать ещё
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {txsForAssetBalance.length > 0 ? (
                <MobileAssetNavLink
                  href={`/transactions?item_id=${item.id}&openFilters=1`}
                  shimmerClass="asset-tx-nav-shimmer"
                  iconSrc={transactionsNavIconPath()}
                  label="Транзакции"
                />
              ) : null}

              {showPlannedNavCard ? (
                <MobileAssetNavLink
                  href={`/transactions?item_id=${item.id}&preset=planned&openFilters=1`}
                  shimmerClass="asset-plan-nav-shimmer"
                  iconSrc={transactionTypeIconPath("PLANNED")}
                  label="Плановые операции"
                />
              ) : null}

              {costs && incomeTxsForAsset.length > 0 && (
                <MobileAssetNavLink
                  href={`/transactions?preset=asset-flow&asset_id=${item.id}&flow=income&openFilters=1`}
                  background={ASSET_INCOME_PLATE_GRADIENT}
                  iconSrc={transactionKindIconPath("income")}
                  label={`Доходы, связанные с ${isLiability ? "пассивом" : "активом"}`}
                  meta={
                    <AmountWithCurrency
                      valueCents={costs.income_rub ?? 0}
                      currencyCode={baseCurrency}
                      amountStyle={{ color: GREEN, fontSize: "0.875rem", fontWeight: 500 }}
                    />
                  }
                />
              )}

              {costs && expenseTxsForAsset.length > 0 && (
                <MobileAssetNavLink
                  href={`/transactions?preset=asset-flow&asset_id=${item.id}&flow=expense&openFilters=1`}
                  background={ASSET_EXPENSE_PLATE_GRADIENT}
                  iconSrc={transactionKindIconPath("expense")}
                  label={`Расходы, связанные с ${isLiability ? "пассивом" : "активом"}`}
                  meta={
                    <AmountWithCurrency
                      valueCents={-(costs.expense_rub ?? 0)}
                      currencyCode={baseCurrency}
                      amountStyle={{ color: RED, fontSize: "0.875rem", fontWeight: 500 }}
                    />
                  }
                />
              )}

              {hasInvestment && (
                <MobileAssetNavLink
                  href={`/transactions?preset=asset-flow&asset_id=${item.id}&flow=investment&openFilters=1`}
                  iconSrc={assetSectionIconPath("investment_assets")}
                  label={`Вложения в ${isLiability ? "пассив" : "актив"}`}
                  meta={
                    <AmountWithCurrency
                      valueCents={investmentAmount}
                      currencyCode={item.currency_code ?? "RUB"}
                      amountStyle={{ color: ACTIVE_TEXT_DARK, fontSize: "0.875rem", fontWeight: 500 }}
                    />
                  }
                />
              )}

              <MobileAssetDetailCards item={item} yields={profitability} />

              {(isMoexItem(item) || isCryptoItem(item)) ? (() => {
                const isCrypto = item.type_code === "crypto";
                const currentQty = isCrypto ? (item.quantity_units ?? 0) : (item.position_lots ?? 0);
                const qtyLabel = isCrypto
                  ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 10 }).format(currentQty)
                  : `${new Intl.NumberFormat("ru-RU").format(currentQty)} л.`;
                return (
                  <section className="flex flex-col gap-3">
                    <h2 className="px-1 text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                      История покупок/продаж
                    </h2>
                    <div className="overflow-hidden rounded-[10px]">
                      <div
                        className="flex items-center gap-3 px-6 py-[18px]"
                        style={{ backgroundColor: TX_HEADER_TRANSFER_BG }}
                      >
                        <button
                          type="button"
                          onClick={() => setQuantityBlockOpen((open) => !open)}
                          className="flex min-w-0 flex-1 items-center text-left"
                          aria-expanded={quantityBlockOpen}
                        >
                          <span
                            className="min-w-0 flex-1 truncate text-[28px] font-semibold leading-7 tabular-nums"
                            style={{ color: ACTIVE_TEXT_DARK }}
                          >
                            {qtyLabel}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setQuantityBlockOpen((open) => !open)}
                          aria-label={quantityBlockOpen ? "Свернуть историю покупок и продаж" : "Показать историю покупок и продаж"}
                          className="grid size-9 shrink-0 place-items-center text-white/85"
                        >
                          {quantityBlockOpen ? (
                            <ChevronUp className="size-5" strokeWidth={2} />
                          ) : (
                            <ChevronDown className="size-5" strokeWidth={2} />
                          )}
                        </button>
                      </div>
                      {quantityBlockOpen ? (
                        <div className="px-6 py-[18px]" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
                          {renderMobileQuantityDetails()}
                        </div>
                      ) : null}
                    </div>
                  </section>
                );
              })() : null}

              {linkedCards.length > 0 ? (
                <section
                  className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
                  style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                >
                  <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
                    Привязанные карты
                  </h2>
                  <div className="flex flex-col gap-2">
                    {linkedCards.map((card) => {
                      const cardIconSrc = assetIconPath(card.type_code, "png", card.card_kind);
                      return (
                        <Link
                          key={card.id}
                          href={`/assets/${card.id}`}
                          className="flex min-h-[60px] items-center gap-3 active:opacity-90"
                        >
                          <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
                            {cardIconSrc ? (
                              <img
                                src={cardIconSrc}
                                alt=""
                                className="size-9 object-contain"
                              />
                            ) : null}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                              {getItemTypeLabel(card)}
                            </div>
                            <div
                              className="truncate text-base font-medium"
                              style={{ color: ACTIVE_TEXT_DARK }}
                            >
                              {card.name}
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {!isBalancePrimary && (
                <div className={cn(surfaceClass, "px-4 py-4")} style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
                  <div className="[&>div]:mb-0">{actualizationFrequencyControl}</div>
                </div>
              )}

              {metaFooter}
            </div>
          );
        })()}

        {isDesktop && (
          <div className="flex flex-wrap items-center justify-start gap-2 -ml-2">
            <IconButton variant="ghost" size="icon" asChild aria-label="К активам и обязательствам">
              <Link href="/assets">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </IconButton>
          </div>
        )}

        <div className="flex flex-col gap-4">
        {isDesktop && (
        <div className="flex flex-row items-center gap-4">
            <div className="relative flex-shrink-0">
              <div
                className="relative w-[200px] h-[200px] rounded-lg overflow-hidden cursor-pointer group"
                onClick={() => itemPhotoInputRef.current?.click()}
              >
                {photoUrl ? (
                  <img src={photoUrl} alt="" className="w-full h-full object-cover" />
                ) : icon3dPath ? (
                  <img
                    src={icon3dPath}
                    alt=""
                    className="w-full h-full object-contain"
                    onError={() => setIconFormat(null)}
                  />
                ) : TypeIcon ? (
                  <div className="w-full h-full flex items-center justify-center" style={{ color: ACCENT }}>
                    <TypeIcon className="w-24 h-24" strokeWidth={1.5} />
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-[rgba(93,95,215,0.22)]">
                    <Camera className="w-12 h-12" style={{ color: PLACEHOLDER_COLOR_DARK }} />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                  <Upload className="w-8 h-8 text-white" />
                </div>
              </div>
              <input
                ref={itemPhotoInputRef}
                type="file"
                accept={ALLOWED_PHOTO_TYPES.join(",")}
                className="hidden"
                disabled={itemPhotoUploading}
                onChange={(e) => handleItemPhotoChange(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="flex items-center justify-between gap-4 flex-1 min-w-0">
              <div className="flex flex-col items-center justify-center flex-1 min-w-0">
                <h2
                  className="text-2xl font-medium mb-1 text-center break-words max-w-full"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {item.name}
                </h2>
                <div className="mb-1 flex max-w-full flex-wrap items-center justify-center gap-2 break-words">
                  <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    {getItemTypeLabel(item)}
                  </span>
                  {item.currency_code && (
                    <CurrencyChip code={item.currency_code} />
                  )}
                </div>
                <LinkedBrokerageAccountsMeta
                  links={item.linked_brokerage_accounts}
                  counterpartiesById={counterpartiesById}
                  align="center"
                  className="mt-0.5 mb-1"
                />
                {linkedCards.length > 0 ? (
                  <div className="mb-1 flex w-full flex-wrap justify-center gap-1.5">
                    {linkedCards.map((card) => {
                      const cardCents = getItemPrimaryValueCents(card) ?? card.current_value_rub ?? 0;
                      const cardCurrency = (card.currency_code ?? item.currency_code ?? "RUB").toUpperCase();
                      return (
                        <button
                          key={card.id}
                          type="button"
                          className="inline-flex max-w-full items-center truncate rounded-md px-2 py-1 text-sm tabular-nums"
                          style={{ backgroundColor: ACCENT, color: ACTIVE_TEXT_DARK }}
                          onClick={() => router.push(`/assets/${card.id}`)}
                          aria-label={card.name}
                          title={card.name}
                        >
                          <span className="min-w-0 truncate">
                            {formatAmount(Math.abs(cardCents))} {cardCurrency}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {itemCounterparty && CounterpartyFallbackIcon && (
                  <div className="flex items-center gap-2 mb-1 justify-center">
                    <div className="relative h-5 w-5 shrink-0 flex items-center justify-center">
                      <CardIcon
                        src={counterpartyCurrentSrc && !showCounterpartyIcon ? counterpartyCurrentSrc : null}
                        alt={buildCounterpartyDisplayName(itemCounterparty)}
                        fallbackIcon={CounterpartyFallbackIcon}
                        size={20}
                        shadow={false}
                        objectFit="contain"
                        fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                        onError={counterpartyOnError}
                      />
                    </div>
                    <span
                      className="text-sm font-normal text-center"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      {buildCounterpartyDisplayName(itemCounterparty)}
                    </span>
                  </div>
                )}
              {openDateLabel && (
                <p className="text-sm mt-1 text-center">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Дата появления: </span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>{openDateLabel}</span>
                </p>
              )}
              {isClosed && (
                <p className="text-sm mt-1 text-center">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Дата закрытия: </span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>
                    {item.closed_at
                      ? (() => {
                          const dateStr = item.closed_at.slice(0, 10);
                          const [y, m, d] = dateStr.split("-");
                          return `${d}.${m}.${y}`;
                        })()
                      : new Date().toLocaleDateString("ru-RU", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        })}
                  </span>
                </p>
              )}
              {item.contract_number && (
                <p className="text-sm mt-1 text-center">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Номер договора: </span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>{item.contract_number}</span>
                </p>
              )}
              {item.account_last7 && (
                <p className="text-sm mt-1 text-center">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Последние 4 цифры счёта: </span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>****{item.account_last7}</span>
                </p>
              )}
              {item.deposit_term_days != null && (
                <p className="text-sm mt-1 text-center">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Срок вклада, дней: </span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>{item.deposit_term_days}</span>
                </p>
              )}
              {item.interest_rate != null && (
                <p className="text-sm mt-1 text-center">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Процентная ставка: </span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>{item.interest_rate}%</span>
                </p>
              )}
              {item.synonyms && item.synonyms.length > 0 && (
                <SynonymChipsRow
                  synonyms={item.synonyms}
                  className="mt-2 justify-center"
                />
              )}
              </div>
              <div className="flex-1 min-w-0 flex items-center justify-center">
                {profitabilityCardsInHeader && (
                  <div className="flex flex-col justify-center">
                    {profitabilityCardsInHeader}
                  </div>
                )}
              </div>
              <div className="shrink-0">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <div>
                      <IconButton aria-label="Открыть меню действий">
                        <MoreVertical />
                      </IconButton>
                    </div>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {!isArchived && !isClosed && (
                      <DropdownMenuItem onClick={handleEditClick}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Редактировать
                      </DropdownMenuItem>
                    )}
                    {item.instrument_id && !isArchived && !isClosed && (
                      <DropdownMenuItem onClick={handleBuySellClick}>
                        <TrendingUp className="mr-2 h-4 w-4" />
                        Купить/продать актив
                      </DropdownMenuItem>
                    )}
                    {!isArchived && !isClosed && (
                      <DropdownMenuItem onClick={handleCloseClick}>
                        <Archive className="mr-2 h-4 w-4" />
                        Закрыть
                      </DropdownMenuItem>
                    )}
                    {isClosed && (
                      <DropdownMenuItem onClick={handleEditClosedAtOpen}>
                        <Calendar className="mr-2 h-4 w-4" />
                        Изменить дату закрытия
                      </DropdownMenuItem>
                    )}
                    {!isArchived && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={handleArchiveClick}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Удалить
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
        )}

        {isDesktop && (isMoexItem(item) || isCryptoItem(item)) && (() => {
          const isCrypto = item.type_code === "crypto";
          const currentQty = isCrypto ? (item.quantity_units ?? 0) : (item.position_lots ?? 0);
          const qtyLabel = isCrypto
            ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 10 }).format(currentQty)
            : new Intl.NumberFormat("ru-RU").format(currentQty) + " л.";
          return (
            <div className="relative rounded-lg overflow-hidden border-0 outline-none" style={{ backgroundColor: MODAL_BG }}>
              <div className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4 min-w-0">
                  <h3 className="text-2xl font-medium min-w-0" style={{ color: ACTIVE_TEXT_DARK }}>
                    История покупок/продаж
                  </h3>
                  {item.instrument_id && !isArchived && !isClosed && (
                    <Button
                      type="button"
                      size="sm"
                      className="rounded-[9px] border-0 flex items-center justify-center transition-colors hover:opacity-90 text-sm font-normal shrink-0"
                      style={{ backgroundColor: ACCENT }}
                      onClick={() => setBuySellModalOpen(true)}
                    >
                      <TrendingUp className="h-4 w-4 mr-2" style={{ color: "white", opacity: 0.85 }} />
                      <span style={{ color: "white", opacity: 0.85 }}>Купить/продать актив</span>
                    </Button>
                  )}
                </div>
                <div className="w-full">
                  <div className="rounded-[9px] overflow-hidden" style={{ backgroundColor: BACKGROUND_DT }}>
                    <div
                      className={`flex w-full items-center gap-2 py-3 px-3 cursor-pointer transition-colors hover:opacity-90 ${quantityBlockOpen ? "rounded-t-[9px] border-b border-white/10" : ""}`}
                      onClick={() => setQuantityBlockOpen((v) => !v)}
                    >
                      <IconButton
                        aria-label={quantityBlockOpen ? "Свернуть" : "Развернуть"}
                        onClick={(e) => { e.stopPropagation(); setQuantityBlockOpen((v) => !v); }}
                      >
                        {quantityBlockOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </IconButton>
                      <span className="text-sm shrink-0" style={{ color: ACTIVE_TEXT_DARK }}>История покупок/продаж</span>
                      <div className="flex-1 min-w-0" />
                      <div className="text-2xl font-medium shrink-0 text-right" style={{ color: ACTIVE_TEXT_DARK }}>
                        {qtyLabel}
                      </div>
                    </div>
                    {quantityBlockOpen && (
                      <div className="p-4 pt-0" style={{ backgroundColor: "transparent" }}>
                        {renderQuantityChart()}

                        {quantityHistoryFailed ? (
                          <p className="text-sm mt-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                            История операций недоступна
                          </p>
                        ) : loadingQuantityHistory ? (
                          !isDesktop ? (
                            <div className="mt-4 space-y-2">
                              <Skeleton className="h-4 w-full rounded-[9px]" />
                              <Skeleton className="h-4 w-[85%] rounded-[9px]" />
                              <Skeleton className="h-4 w-full rounded-[9px]" />
                              <Skeleton className="h-4 w-[75%] rounded-[9px]" />
                            </div>
                          ) : (
                            <p className="text-sm mt-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>Загрузка...</p>
                          )
                        ) : (
                          <>
                            <div className="mt-3">
                              <div className="min-w-0">
                                {quantityHistoryRows.length === 0 && (item.history_status === "HISTORICAL" ? quantitySummary.startQty : 0) === 0 ? (
                                  <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Нет операций покупки и продажи</p>
                                ) : (
                                  <table className="w-full text-left border-collapse text-sm" style={{ color: ACTIVE_TEXT_DARK }}>
                                    <thead>
                                      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                        <th className="py-1.5 pr-4 font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>Дата</th>
                                        <th className="py-1.5 pr-4 font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>Операция</th>
                                        <th className="py-1.5 pr-4 text-right font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>Количество</th>
                                        <th className="py-1.5 pr-4 text-right font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>Цена операции</th>
                                        <th className="py-1.5 pr-4 text-right font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>Ср. цена покупки</th>
                                        <th className="py-1.5 text-right font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>Остаток</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {quantitySummary.startQty !== 0 && item.history_status === "HISTORICAL" && (() => {
                                        const openDateLabel = item.open_date
                                          ? new Date(item.open_date).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" })
                                          : "—";
                                        return (
                                          <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                            <td className="py-1.5 pr-4 align-middle" style={{ color: ACTIVE_TEXT_DARK }}>{openDateLabel}</td>
                                            <td className="py-1.5 pr-4 align-middle" style={{ color: PLACEHOLDER_COLOR_DARK }}>Начальное количество</td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums align-middle" style={{ color: ACTIVE_TEXT_DARK }}>
                                              {isCrypto
                                                ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 10 }).format(quantitySummary.startQty)
                                                : new Intl.NumberFormat("ru-RU").format(quantitySummary.startQty)}
                                            </td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums align-middle" style={{ color: PLACEHOLDER_COLOR_DARK }}>—</td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums align-middle" style={{ color: PLACEHOLDER_COLOR_DARK }}>—</td>
                                            <td className="py-1.5 text-right tabular-nums align-middle" style={{ color: ACTIVE_TEXT_DARK }}>
                                              {isCrypto
                                                ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 10 }).format(quantitySummary.startQty)
                                                : new Intl.NumberFormat("ru-RU").format(quantitySummary.startQty)}
                                            </td>
                                          </tr>
                                        );
                                      })()}
                                      {quantityHistoryRows.map(({ tx, type, delta, balanceAfter, priceCents, avgBuyPriceAfterCents }) => {
                                        const amountColor = type === "Покупка" ? GREEN : RED;
                                        return (
                                          <tr key={tx.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                            <td className="py-1.5 pr-4 align-middle" style={{ color: ACTIVE_TEXT_DARK }}>{formatTxDateCell(tx.transaction_date)}</td>
                                            <td className="py-1.5 pr-4 align-middle" style={{ color: amountColor }}>{type}</td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums align-middle" style={{ color: amountColor }}>
                                              {delta > 0 ? `+${isCrypto ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 10 }).format(delta) : new Intl.NumberFormat("ru-RU").format(delta)}` : (isCrypto ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 10 }).format(delta) : new Intl.NumberFormat("ru-RU").format(delta))}
                                            </td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums align-middle" style={{ color: ACTIVE_TEXT_DARK }}>
                                              {priceCents != null ? (
                                                <AmountWithCurrency valueCents={priceCents} currencyCode={item.currency_code ?? "RUB"} className="justify-end" />
                                              ) : "—"}
                                            </td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums align-middle" style={{ color: ACTIVE_TEXT_DARK }}>
                                              {avgBuyPriceAfterCents != null ? (
                                                <AmountWithCurrency valueCents={avgBuyPriceAfterCents} currencyCode={item.currency_code ?? "RUB"} className="justify-end" />
                                              ) : "—"}
                                            </td>
                                            <td className="py-1.5 text-right tabular-nums align-middle" style={{ color: ACTIVE_TEXT_DARK }}>
                                              {isCrypto
                                                ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 10 }).format(balanceAfter)
                                                : new Intl.NumberFormat("ru-RU").format(balanceAfter)}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-4 mt-4">
                              {(() => {
                                const SummaryBlock = ({ title, value }: { title: string; value: number }) => (
                                  <div className="flex flex-1 min-w-[120px] flex-col gap-1.5 rounded-lg px-3 py-2" style={{ backgroundColor: "rgba(255,255,255,0.06)" }}>
                                    <div className="text-xs text-center" style={{ color: PLACEHOLDER_COLOR_DARK }}>{title}</div>
                                    <div className="rounded-md px-2 py-1 flex justify-center text-sm tabular-nums" style={{ backgroundColor: BACKGROUND_DT, color: ACTIVE_TEXT_DARK }}>
                                      {new Intl.NumberFormat("ru-RU").format(value)}
                                    </div>
                                  </div>
                                );
                                return (
                                  <>
                                    <SummaryBlock title="Количество на начало" value={item.history_status === "HISTORICAL" ? quantitySummary.startQty : 0} />
                                    <SummaryBlock title="Всего куплено" value={quantitySummary.totalBuy} />
                                    <SummaryBlock title="Всего продано" value={quantitySummary.totalSell} />
                                    <SummaryBlock title="Количество на текущую дату" value={quantitySummary.current} />
                                  </>
                                );
                              })()}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {isDesktop && (
        <div className={`relative rounded-lg overflow-hidden border-0 outline-none ${!isDesktop ? "w-full min-w-0" : ""}`} style={{ backgroundColor: MODAL_BG }}>
          <div className={`p-6 ${!isDesktop ? "min-w-0" : ""}`}>
            <h3 className="text-2xl font-medium mb-4" style={{ color: ACTIVE_TEXT_DARK }}>Стоимость</h3>
            {costs && (
              <div className="flex flex-col gap-2">
                {/* valueCents — в валюте актива (рубли в копейках или иностранная валюта в центах) */}
                {([
                  { key: "balance" as const, kind: "BALANCE" as PrimaryValueKind, label: "Балансовая стоимость", valueCents: costs.balance_currency_cents, extra: item.currency_code && item.currency_code.toUpperCase() !== baseCurrency ? { rub: costs.balance_rub_cents } : null },
                  { key: "market" as const, kind: "MARKET" as PrimaryValueKind, label: "Рыночная стоимость", valueCents: costs.market_rub, extra: item.currency_code && item.currency_code.toUpperCase() !== baseCurrency && costs.market_value_rub != null ? { rub: costs.market_value_rub } : null },
                  { key: "acquisition" as const, kind: "ACQUISITION" as PrimaryValueKind, label: "Стоимость приобретения", valueCents: costs.acquisition_rub, extra: null },
                  { key: "invested" as const, kind: "INVESTED" as PrimaryValueKind, label: "Стоимость вложенных средств", valueCents: costs.invested_rub, extra: null },
                ] as const).map(({ key, kind, label, valueCents, extra }) => {
                  const isPrimary = (item.primary_value_kind ?? "BALANCE") === kind;
                  const isHovered = costRowHover === key;
                  const isExpanded = costHistoryOpen === key;
                  const isZero = valueCents == null || valueCents === 0;
                  return (
                    <div
                      key={key}
                      className="w-full"
                      onMouseEnter={() => setCostRowHover(key)}
                      onMouseLeave={() => setCostRowHover(null)}
                    >
                      <div
                        className={`rounded-[9px]${isPrimary ? " p-[2px]" : ""}`}
                        style={isPrimary ? { backgroundImage: PINK_GRADIENT } : undefined}
                      >
                        <div
                          className="rounded-[9px] overflow-hidden"
                          style={{ backgroundColor: BACKGROUND_DT }}
                        >
                          <div
                            className={`flex w-full items-center gap-2 py-3 px-3 cursor-pointer transition-colors hover:opacity-90 ${isExpanded ? "rounded-t-[9px] border-b border-white/10" : ""}`}
                            onClick={() => setCostHistoryOpen((v) => (v === key ? null : key))}
                          >
                          <IconButton
                            aria-label={isExpanded ? "Свернуть" : "Развернуть"}
                            onClick={(e) => { e.stopPropagation(); setCostHistoryOpen((v) => (v === key ? null : key)); }}
                          >
                            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </IconButton>
                          <span className="text-sm shrink-0" style={{ color: ACTIVE_TEXT_DARK }}>{label}</span>
                          {isPrimary && (
                            <span className="h-8 flex items-center rounded-[9px] px-2 text-sm font-normal shrink-0" style={{ backgroundColor: ACCENT2, color: "#fff" }}>Основная</span>
                          )}
                          {!isPrimary && isHovered && (
                            <span
                              className="h-8 flex items-center rounded-[9px] px-2 text-sm font-normal shrink-0 cursor-pointer hover:opacity-90"
                              style={{ backgroundColor: ACCENT2, color: "#fff" }}
                              onClick={(e) => { e.stopPropagation(); handlePrimaryValueKindChange(kind); }}
                            >
                              Сделать основной
                            </span>
                          )}
                          <div className="flex-1 min-w-0" />
                          <div className="text-2xl font-medium shrink-0 text-right">
                            {valueCents != null ? (
                              item.currency_code && item.currency_code.toUpperCase() !== baseCurrency && extra?.rub != null ? (
                                <div className="flex flex-col items-end gap-0.5">
                                  <AmountWithCurrency valueCents={extra.rub} currencyCode={baseCurrency} amountStyle={isPrimary ? { background: PINK_GRADIENT, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" } : { color: ACTIVE_TEXT_DARK }} />
                                  <AmountWithCurrency valueCents={valueCents} currencyCode={item.currency_code} amountStyle={isPrimary ? { background: PINK_GRADIENT, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" } : { color: ACTIVE_TEXT_DARK }} />
                                </div>
                              ) : (
                                <AmountWithCurrency valueCents={valueCents} currencyCode={item.currency_code ?? "RUB"} amountStyle={isPrimary ? { background: PINK_GRADIENT, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" } : { color: ACTIVE_TEXT_DARK }} />
                              )
                            ) : (
                              <span style={{ color: ACTIVE_TEXT_DARK }}>—</span>
                            )}
                          </div>
                        </div>
                        {isExpanded && costHistoryOpen === key && renderCostSectionExpandedContent({ rowKey: key, isMobileOverlay: false })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </div>
        </div>
        )}

        {isDesktop && (item && (item.primary_value_kind ?? "BALANCE") === "BALANCE" && (
          <div className="relative rounded-lg overflow-hidden border-0 outline-none mt-6" style={{ backgroundColor: MODAL_BG }}>
            <div className="p-6">
              <div className="flex items-center justify-between gap-4 mb-4">
                <h3 className="text-2xl font-medium shrink-0 flex items-center gap-2" style={{ color: ACTIVE_TEXT_DARK }}>
                <NextImage
                  src={checkpointsSectionIconPath()}
                  alt=""
                  width={28}
                  height={28}
                  unoptimized
                  className="size-7 shrink-0 object-contain"
                  aria-hidden
                />
                Контрольные точки
              </h3>
                <Button
                  type="button"
                  className="rounded-[9px] border-0 flex items-center justify-center transition-colors hover:opacity-90 text-sm font-normal shrink-0"
                  style={{ backgroundColor: ACCENT }}
                  onClick={() => openCheckpointModal(null)}
                >
                  <Plus className="h-4 w-4 mr-2" style={{ color: "white", opacity: 0.85 }} />
                  <span style={{ color: "white", opacity: 0.85 }}>Добавить</span>
                </Button>
              </div>
              {actualizationFrequencyControl}
              {checkpoints.length === 0 ? (
                <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Нет контрольных точек.</p>
              ) : (
                <div className="rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr style={{ color: PLACEHOLDER_COLOR_DARK, backgroundColor: BACKGROUND_DT }}>
                        <th className="pl-6 pr-4 py-3 text-sm font-medium">Дата и время</th>
                        <th className="px-4 py-3 text-sm font-medium">Расчётное сальдо</th>
                        <th className="px-4 py-3 text-sm font-medium">Должно быть</th>
                        <th className="px-4 py-3 text-sm font-medium">Статус</th>
                        <th className="px-4 py-3 text-sm font-medium">Источник</th>
                        <th className="px-6 py-3 text-sm font-medium text-right" aria-label="Действия" />
                      </tr>
                    </thead>
                    <tbody>
                      {checkpoints.map((cp) => {
                        const dateTimeLabel = formatInstantDateTimeLabel(cp.checkpoint_at, displayTimezone);
                        return (
                          <tr key={cp.id} className="border-t border-white/10" style={{ backgroundColor: MODAL_BG }}>
                            <td className="pl-6 pr-4 py-2 text-sm" style={{ color: ACTIVE_TEXT_DARK }}>{dateTimeLabel}</td>
                            <td className="px-4 py-2 text-sm">
                              <AmountWithCurrency valueCents={cp.computed_balance_cents} currencyCode={item.currency_code ?? "RUB"} />
                            </td>
                            <td className="px-4 py-2 text-sm">
                              <AmountWithCurrency valueCents={cp.stated_balance_cents} currencyCode={item.currency_code ?? "RUB"} />
                            </td>
                            <td className="px-4 py-2 text-sm">
                              <span
                                className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium"
                                style={{
                                  backgroundColor: cp.status === "OK" ? "rgba(34, 197, 94, 0.2)" : "rgba(239, 68, 68, 0.2)",
                                  color: cp.status === "OK" ? GREEN : RED,
                                }}
                              >
                                {cp.status === "OK" ? "ОК" : "Расхождение"}
                              </span>
                            </td>
                            <td className="px-4 py-2 text-sm">
                              <span
                                className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium"
                                style={{
                                  backgroundColor: "rgba(148, 163, 184, 0.2)",
                                  color: PLACEHOLDER_COLOR_DARK,
                                }}
                              >
                                {checkpointSourceLabel(cp.source)}
                              </span>
                            </td>
                            <td className="px-6 py-2 text-sm text-right">
                              <div className="flex items-center justify-end gap-1">
                                <IconButton aria-label="Редактировать" onClick={() => openCheckpointModal(cp.id)}>
                                  <Pencil className="h-4 w-4" />
                                </IconButton>
                                <IconButton aria-label="Удалить" onClick={() => deleteCheckpoint(cp.id)}>
                                  <Trash2 className="h-4 w-4" style={{ color: RED }} />
                                </IconButton>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ))}

        {isDesktop && costs && (incomeTxsForAsset.length > 0 || expenseTxsForAsset.length > 0) && (
          <div className="relative rounded-lg overflow-hidden border-0 outline-none mt-6" style={{ backgroundColor: MODAL_BG }}>
            <div className="p-6">
              <h3 className="text-2xl font-medium mb-4" style={{ color: ACTIVE_TEXT_DARK }}>Доходы и расходы</h3>
              <div className="flex flex-col gap-2">
                {(["income", "expense"] as const).map((key) => {
                  const label = key === "income" ? "Доход" : "Расход";
                  const rubTotalCents = key === "income" ? costs.income_rub : costs.expense_rub;
                  const isExpanded = rentabilityOpen === key;
                  const currencyCode = (item.currency_code ?? "RUB").toUpperCase();
                  const isCurrencyAsset = currencyCode !== baseCurrency;
                  const rate = isCurrencyAsset ? getRateForDateKey(todayKey) : null;
                  const assetTotalCents =
                    isCurrencyAsset && rate != null && rate > 0 ? Math.round(rubTotalCents / rate) : null;
                  const txs = key === "income" ? incomeTxsForAsset : expenseTxsForAsset;
                  if (txs.length === 0) return null;
                  const amountColor = key === "income" ? GREEN : RED;
                  return (
                    <div key={key} className="w-full">
                      <div
                        className="rounded-[9px] overflow-hidden"
                        style={{
                          backgroundColor: BACKGROUND_DT,
                          borderLeftWidth: 7,
                          borderLeftStyle: "solid",
                          borderLeftColor: amountColor,
                        }}
                      >
                        <div
                          className={`flex w-full items-center gap-2 py-3 px-3 cursor-pointer transition-colors hover:opacity-90 ${isExpanded ? "rounded-t-[9px] border-b border-white/10" : ""}`}
                          onClick={() => setRentabilityOpen((v) => (v === key ? null : key))}
                          style={{
                            backgroundImage: `linear-gradient(90deg, ${amountColor}22, transparent 50%)`,
                          }}
                        >
                          <IconButton
                            aria-label={isExpanded ? "Свернуть" : "Развернуть"}
                            onClick={(e) => { e.stopPropagation(); setRentabilityOpen((v) => (v === key ? null : key)); }}
                          >
                            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </IconButton>
                          <span className="text-sm shrink-0" style={{ color: ACTIVE_TEXT_DARK }}>{label}</span>
                          <div className="flex-1 min-w-0" />
                          <div className="text-2xl font-medium shrink-0 text-right" style={{ color: amountColor }}>
                            {isCurrencyAsset && assetTotalCents != null ? (
                              <div className="flex flex-col items-end gap-0.5">
                                <AmountWithCurrency valueCents={key === "expense" ? -rubTotalCents : rubTotalCents} currencyCode={baseCurrency} amountStyle={{ color: amountColor }} />
                                <AmountWithCurrency valueCents={key === "expense" ? -assetTotalCents : assetTotalCents} currencyCode={item.currency_code} amountStyle={{ color: amountColor }} />
                              </div>
                            ) : (
                              <AmountWithCurrency valueCents={key === "expense" ? -rubTotalCents : rubTotalCents} currencyCode={baseCurrency} amountStyle={{ color: amountColor }} />
                            )}
                          </div>
                        </div>
                        {isExpanded && (
                          <div className="p-4 pt-0" style={{ backgroundColor: "transparent" }}>
                            {loadingDynamics ? (
                              !isDesktop ? (
                                <div className="space-y-2">
                                  <Skeleton className="h-4 w-full rounded-[9px]" />
                                  <Skeleton className="h-4 w-[83%] rounded-[9px]" />
                                  <Skeleton className="h-4 w-full rounded-[9px]" />
                                </div>
                              ) : (
                                <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Загрузка...</p>
                              )
                            ) : (
                              <table className="w-full text-left border-collapse text-sm" style={{ color: ACTIVE_TEXT_DARK }}>
                                <tbody>
                                  {txs.map((tx) => {
                                    const d = toTxDateKey(tx.transaction_date, tx.timezone);
                                    const primaryItem = itemsById.get(tx.primary_item_id) ?? null;
                                    const txCurrency = (primaryItem?.currency_code ?? "RUB").toUpperCase();
                                    const getRateAtDate = (code: string) =>
                                      getRateForDate(
                                        fxRatesByDate,
                                        d,
                                        code,
                                        latestRatesByCurrency,
                                        todayKey,
                                        sortedFxRateDateKeys
                                      );
                                    const baseCentsTx =
                                      convertMinorBetweenCurrencies(
                                        tx.amount ?? 0,
                                        txCurrency,
                                        baseCurrency,
                                        getRateAtDate
                                      ) ?? 0;
                                    const assetCentsTx = isCurrencyAsset
                                      ? convertMinorBetweenCurrencies(
                                          tx.amount ?? 0,
                                          txCurrency,
                                          currencyCode,
                                          getRateAtDate
                                        )
                                      : null;
                                    const currencyUnits =
                                      isCurrencyAsset && assetCentsTx != null
                                        ? assetCentsTx / 100
                                        : null;
                                    const rateAsset = isCurrencyAsset
                                      ? getRateForDate(
                                          fxRatesByDate,
                                          d,
                                          currencyCode,
                                          latestRatesByCurrency,
                                          todayKey,
                                          sortedFxRateDateKeys
                                        )
                                      : null;
                                    const rubCentsTx = baseCentsTx;
                                    const categoryPath = tx.category_id != null ? (categoryLookup.idToPath.get(tx.category_id) ?? []) : [];
                                    const categoryLabel = categoryPath.length > 0 ? categoryPath[categoryPath.length - 1]! : "–";
                                    return (
                                      <tr key={tx.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                        <td className="py-1.5 pr-4 align-middle" style={{ color: ACTIVE_TEXT_DARK }}>{formatTxDateCell(tx.transaction_date, tx.timezone)}</td>
                                        <td className="py-1.5 pr-4 align-middle">
                                          {tx.category_id != null ? (
                                            <div className="flex items-center gap-2">
                                              <CategoryIconImage
                                                categoryId={tx.category_id}
                                                categoryLookup={categoryLookup}
                                                apiBase={API_BASE}
                                                size={18}
                                                className="h-4 w-4 rounded-sm object-contain shrink-0"
                                                fallbackIconColor={ACTIVE_TEXT_DARK}
                                              />
                                              <span style={{ color: ACTIVE_TEXT_DARK }}>{categoryLabel}</span>
                                            </div>
                                          ) : <span style={{ color: PLACEHOLDER_COLOR_DARK }}>–</span>}
                                        </td>
                                        <td className="py-1.5 pr-4 align-middle">
                                          {tx.comment?.trim() ? (
                                            <div className="flex items-center gap-1.5" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                                              <MessageSquare className="h-3.5 w-3.5 shrink-0" style={{ color: PLACEHOLDER_COLOR_DARK }} />
                                              <span className="text-xs">{tx.comment.trim()}</span>
                                            </div>
                                          ) : <span style={{ color: PLACEHOLDER_COLOR_DARK }}>–</span>}
                                        </td>
                                        {isCurrencyAsset && (
                                          <>
                                            <td className="py-1.5 pr-4 align-middle w-0 min-w-[120px]">
                                              <div className="flex w-full items-center justify-end gap-2 tabular-nums">
                                                <span style={{ color: amountColor }}>{currencyUnits != null ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(key === "expense" ? -currencyUnits : currencyUnits) : "–"}</span>
                                                <CurrencyChip code={currencyCode} />
                                              </div>
                                            </td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums align-middle" style={{ color: PLACEHOLDER_COLOR_DARK }}>{rateAsset != null ? new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(rateAsset) : "–"}</td>
                                          </>
                                        )}
                                        <td className="py-1.5 pr-4 align-middle w-0 min-w-[120px]">
                                          <div className="flex w-full items-center justify-end gap-2 tabular-nums">
                                            <span style={{ color: amountColor }}>{formatRub(key === "expense" ? -rubCentsTx : rubCentsTx)}</span>
                                            <CurrencyChip code={baseCurrency} />
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {item && editModalOpen && isDesktop && (
          <AddEditItemFormModal
            open={true}
            onOpenChange={(next) => {
              if (!next) setEditModalOpen(false);
            }}
            onSuccess={(updated) => {
              setItem(updated);
              setEditModalOpen(false);
              load();
            }}
            editingItem={item}
            onClearEditingItem={() => {}}
            initialCreateOptions={null}
            askConfirm={askConfirm}
          />
        )}

        {!isDesktop && item ? (
          <>
            <MobileAssetEditScreen
              open={editScreenOpen}
              item={item}
              currencies={currencies}
              counterparties={counterparties}
              items={allItems}
              marketValues={marketValues}
              itemTxCounts={itemTxCounts}
              counterpartyTxCounts={counterpartyTxCounts}
              onClose={() => setEditScreenOpen(false)}
              onSaved={async (updated) => {
                setItem(updated);
                await load();
              }}
            />
            <MobileAssetFieldEditor
              open={editingField != null}
              field={editingField}
              item={item}
              currencies={currencies}
              onClose={() => setEditingField(null)}
              onSaved={async (updated) => {
                setItem(updated);
                await load();
              }}
            />
          </>
        ) : null}

        <FormModal
          open={closeDialogOpen}
          onOpenChange={(open) => {
            if (!open) {
              setCloseDialogOpen(false);
              setCloseDialogError(null);
            }
          }}
          title="Закрытие актива"
          icon={<Archive className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} />}
          formError={closeDialogError}
          onSubmit={(e) => {
            e.preventDefault();
            handleConfirmClose();
          }}
          onCancel={() => {
            setCloseDialogOpen(false);
            setCloseDialogError(null);
          }}
          submitLabel={loading ? "Закрываем..." : "Закрыть"}
          cancelLabel="Отмена"
          loading={loading}
          disabled={!closeDate}
        >
          <DateField
            label="Дата закрытия"
            required
            value={closeDate}
            onChange={(e) => setCloseDate(e.target.value)}
          />
        </FormModal>

        <FormModal
          open={editClosedAtOpen}
          onOpenChange={(open) => {
            if (!open) {
              setEditClosedAtOpen(false);
              setEditClosedAtError(null);
            }
          }}
          title="Редактирование даты закрытия"
          icon={<Calendar className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} />}
          formError={editClosedAtError}
          onSubmit={(e) => {
            e.preventDefault();
            handleEditClosedAtSave();
          }}
          onCancel={() => {
            setEditClosedAtOpen(false);
            setEditClosedAtError(null);
          }}
          submitLabel={savingClosedAt ? "Сохранение..." : "Сохранить"}
          cancelLabel="Отмена"
          loading={savingClosedAt}
          disabled={!editClosedAtDate}
        >
          <DateField
            label="Дата закрытия"
            required
            value={editClosedAtDate}
            onChange={(e) => setEditClosedAtDate(e.target.value)}
          />
        </FormModal>

        {item.instrument_id && (
          <BuySellAssetModal
            open={buySellModalOpen}
            onOpenChange={setBuySellModalOpen}
            asset={item}
            items={allItems}
            getCounterpartyForItemId={getCounterpartyForItemId}
            getBankLogoUrl={itemCounterpartyLogoUrl}
            getBankName={itemCounterpartyName}
            getItemBalance={getItemPrimaryValueCents}
            onSuccess={async () => { await load(); await refetchCostHistory(); }}
          />
        )}
        {!item.instrument_id && isDesktop ? (
          <EditMarketValueModal
            open={editMarketValueModalOpen}
            onOpenChange={setEditMarketValueModalOpen}
            item={item}
            marketValues={marketValues}
            getRateForDate={getRateForDateKey}
            onSuccess={async () => {
              await load();
              await refetchCostHistory();
            }}
          />
        ) : null}
        {!item.instrument_id && !isDesktop ? (
          <MobileEditMarketValueScreen
            open={editMarketValueModalOpen}
            item={item}
            marketValues={marketValues}
            getRateForDate={getRateForDateKey}
            onClose={() => setEditMarketValueModalOpen(false)}
            onSuccess={async () => {
              await load();
              await refetchCostHistory();
            }}
          />
        ) : null}

        {item?.id ? (
          <MobileAddCheckpointWizard
            open={checkpointWizardOpen}
            onClose={() => {
              setCheckpointWizardOpen(false);
              setCheckpointEditId(null);
            }}
            itemId={item.id}
            currencyCode={item.currency_code ?? "RUB"}
            displayTimezone={displayTimezone}
            editCheckpoint={
              checkpointEditId != null
                ? checkpoints.find((c) => c.id === checkpointEditId) ?? null
                : null
            }
            onSuccess={async () => {
              const list = await fetchItemBalanceCheckpoints(item.id);
              setCheckpoints(list);
              refetchCostHistory();
              setMobileCheckpointExpandedId(null);
            }}
          />
        ) : null}
      </div>
      </div>

      {viewportIsDesktop ? (
        <ConfirmModal
          open={pendingPrimaryKind != null}
          onOpenChange={(open) => {
            if (!open) setPendingPrimaryKind(null);
          }}
          title="Сделать основной?"
          description="Вы хотите сделать эту стоимость основной?"
          confirmLabel="Да"
          variant="primary"
          onConfirm={async () => {
            if (pendingPrimaryKind) {
              await handlePrimaryValueKindChange(pendingPrimaryKind);
            }
          }}
        />
      ) : null}

      {typeof document !== "undefined" && primaryConfirmSheet.shouldRender
        ? createPortal(
            <div className="fixed inset-0 z-[80]" role="dialog" aria-modal aria-labelledby="primary-cost-confirm-title">
              <button
                type="button"
                className={cn(
                  "absolute inset-0 bg-black/50 transition-opacity",
                  primaryConfirmSheet.entered ? "opacity-100" : "opacity-0"
                )}
                style={{ transitionDuration: `${primaryConfirmSheet.durationMs}ms` }}
                aria-label="Закрыть"
                disabled={confirmingPrimary}
                onClick={() => {
                  if (!confirmingPrimary) setPendingPrimaryKind(null);
                }}
              />
              <div
                className={cn(
                  "absolute inset-x-0 bottom-0 flex flex-col rounded-t-2xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-xl transition-transform ease-out",
                  primaryConfirmSheet.panelClassName
                )}
                style={{
                  backgroundColor: "#1C1B2E",
                  transitionDuration: `${primaryConfirmSheet.durationMs}ms`,
                }}
              >
                <div className="mx-auto h-1 w-10 rounded-full bg-white/25" aria-hidden />
                <h2
                  id="primary-cost-confirm-title"
                  className="pt-4 text-center text-lg font-medium"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Сделать основной?
                </h2>
                <p className="mt-2 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Вы хотите сделать эту стоимость основной?
                </p>
                <div className="mt-5 flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="authPrimary"
                    className="h-11 w-full rounded-[9px] border-0 text-sm font-medium"
                    style={
                      {
                        "--auth-primary-bg":
                          "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
                        "--auth-primary-bg-hover":
                          "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
                      } as React.CSSProperties
                    }
                    disabled={confirmingPrimary}
                    onClick={async () => {
                      if (!pendingPrimaryKind || confirmingPrimary) return;
                      setConfirmingPrimary(true);
                      try {
                        const saved = await handlePrimaryValueKindChange(pendingPrimaryKind);
                        if (saved) setPendingPrimaryKind(null);
                      } finally {
                        setConfirmingPrimary(false);
                      }
                    }}
                  >
                    {confirmingPrimary ? "Сохранение…" : "Да"}
                  </Button>
                  <Button
                    type="button"
                    variant="glass"
                    className="h-11 w-full rounded-[9px] border-0 text-sm font-medium"
                    style={
                      {
                        "--glass-bg": "rgba(108, 93, 215, 0.22)",
                        "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
                      } as React.CSSProperties
                    }
                    disabled={confirmingPrimary}
                    onClick={() => setPendingPrimaryKind(null)}
                  >
                    Отмена
                  </Button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}

      {typeof document !== "undefined" && !isDesktop && mobileListSheet === "checkpoints" && createPortal(
        <MobileBottomSheet
          title="Контрольные точки"
          onClose={() => setMobileListSheet(null)}
          headerRight={
            <Button
              type="button"
              className="rounded-[9px] border-0 h-8 px-3 text-sm font-normal"
              style={{ backgroundColor: ACCENT, color: "white" }}
              onClick={() => {
                setMobileListSheet(null);
                openCheckpointModal(null);
              }}
            >
              <Plus className="h-4 w-4 mr-1" />
              Добавить
            </Button>
          }
        >
          <div className="px-4 pb-8 pt-2 flex flex-col gap-2">
            {checkpointsSortedDesc.length === 0 ? (
              <p className="text-sm py-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>Нет контрольных точек.</p>
            ) : (
              checkpointsSortedDesc.map((cp) => {
                const dateTimeLabel = formatInstantDateTimeFriendly(cp.checkpoint_at, displayTimezone);
                return (
                  <div
                    key={cp.id}
                    className="rounded-[9px] px-3 py-3"
                    style={{ backgroundColor: BACKGROUND_DT }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs mb-2" style={{ color: PLACEHOLDER_COLOR_DARK }}>{dateTimeLabel}</div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Должно быть</span>
                          <AmountWithCurrency valueCents={cp.stated_balance_cents} currencyCode={item.currency_code ?? "RUB"} />
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>Расчётное</span>
                          <AmountWithCurrency valueCents={cp.computed_balance_cents} currencyCode={item.currency_code ?? "RUB"} />
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <span
                            className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium"
                            style={{
                              backgroundColor: cp.status === "OK" ? "rgba(34, 197, 94, 0.2)" : "rgba(239, 68, 68, 0.2)",
                              color: cp.status === "OK" ? GREEN : RED,
                            }}
                          >
                            {cp.status === "OK" ? "ОК" : "Расхождение"}
                          </span>
                          <span
                            className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium"
                            style={{ backgroundColor: "rgba(148, 163, 184, 0.2)", color: PLACEHOLDER_COLOR_DARK }}
                          >
                            {checkpointSourceLabel(cp.source)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <IconButton
                          aria-label="Редактировать"
                          onClick={() => {
                            setMobileListSheet(null);
                            openCheckpointModal(cp.id);
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </IconButton>
                        <IconButton aria-label="Удалить" onClick={() => deleteCheckpoint(cp.id)}>
                          <Trash2 className="h-4 w-4" style={{ color: RED }} />
                        </IconButton>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </MobileBottomSheet>,
        document.body
      )}

    </main>
  );
}
