"use client";

import React from "react";
import type { CSSProperties } from "react";
import { MoreVertical, Pencil, Trash2, Archive, TrendingUp, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ItemOut, CounterpartyOut, API_BASE, MarketPriceOut } from "@/lib/api";
import { getEffectiveItemKind, formatAmount, getItemPhotoUrl } from "@/lib/item-utils";
import { getItemTypeLabel } from "@/lib/item-types";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import { useImagePreloader } from "@/hooks/use-image-preloader";
import {
  MODAL_BG,
  BACKGROUND_DT,
  GREEN_TRANSACTION,
  RED,
  PLACEHOLDER_COLOR_DARK,
  ACTIVE_TEXT_DARK,
  ACCENT2,
  ACCENT,
  ACCENT_FILL_LIGHT,
} from "@/lib/colors";
import { User, Building2 } from "lucide-react";
import { assetIconPath } from "@/lib/image-paths";
import { TYPE_ICON_BY_CODE } from "@/lib/asset-icons";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { CardIcon } from "@/components/card-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { SynonymChipsRow } from "@/components/synonym-chip";
import { TableRow, TableCell } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { LinkedBrokerageAccountsMeta } from "@/components/linked-brokerage-accounts-meta";
import {
  CheckpointDaysBadge,
  type CheckpointDaysInfo,
} from "@/components/checkpoint-days-badge";

const MOEX_TYPE_CODES = ["securities", "bonds", "etf", "bpif", "pif"];
const isCryptoItem = (item: ItemOut) => item.type_code === "crypto";

/** Кредитные обязательства: consumer_loan, mortgage, car_loan, education_loan, installment, microloan */
const CREDIT_LIABILITY_TYPE_CODES = new Set([
  "consumer_loan",
  "mortgage",
  "car_loan",
  "education_loan",
  "installment",
  "microloan",
]);

/** Недвижимость, Транспорт, Имущество — показываем "Рыночная стоимость" вместо "Баланс" */
const MARKET_VALUE_TYPE_CODES = new Set([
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
]);

function getMoexUnitPriceCents(
  item: ItemOut,
  price: MarketPriceOut | null
): number | null {
  if (!price) return null;
  if (price.price_cents != null) {
    if (item.type_code === "bonds")
      return price.price_cents + (price.accint_cents ?? 0);
    return price.price_cents;
  }
  if (price.price_percent_bp != null && item.face_value_cents != null) {
    const base = Math.round(
      (item.face_value_cents * price.price_percent_bp) / 10000
    );
    return base + (price.accint_cents ?? 0);
  }
  return null;
}

interface AssetCardProps {
  item: ItemOut;
  /** card — компактная карточка в сетке; row — на всю ширину, блоки по горизонтали; tableRow — одна строка таблицы (иконка, название, сумма) */
  layout?: "card" | "row" | "tableRow";
  accountingStartDate: string | null;
  rate?: number | null;
  rubEquivalent?: number | null;
  /** Подпись над значением в рублях (например «Балансовая стоимость», «Рыночная стоимость») */
  primaryValueLabel?: string | null;
  counterparty?: CounterpartyOut | null;
  /** Для строки банка у привязанных брокерских счетов (логотип как у карточки). */
  counterpartiesById?: ReadonlyMap<number, CounterpartyOut>;
  moexMarketPrice?: MarketPriceOut | null;
  onEdit?: (item: ItemOut) => void;
  onDelete?: (item: ItemOut) => void;
  onArchive?: (item: ItemOut) => void;
  onClose?: (item: ItemOut) => void;
  /** Для рыночных активов (instrument_id): открыть модалку «Купить/продать актив» */
  onBuySell?: (item: ItemOut) => void;
  getItemDisplayBalanceCents: (item: ItemOut) => number;
  onReady?: () => void;
  /** При клике по карточке (не по меню) — переход на детальную страницу */
  onNavigate?: (item: ItemOut) => void;
  /** Показывать рублёвый эквивалент (по умолчанию true). На мобильной для валютных активов — тоже true. */
  showRubEquivalent?: boolean;
  /** Для мобильной версии: точки основной стоимости за последние 30 дней (рубли, копейки) — рисуется мини-график справа. */
  dailyPrimaryValueRubCents?: { date: string; valueRubCents: number }[];
  /** Для мобильной версии при небалансовой основной стоимости: сумма доходов и расходов по активу в валюте актива за весь период (копейки/центы). */
  totalIncomeCents?: number | null;
  totalExpenseCents?: number | null;
  /** Банковские карты, привязанные к этому счёту — чипы внизу карточки. */
  linkedCards?: ItemOut[];
  /** Последняя контрольная точка по этому активу/обязательству. */
  latestCheckpoint?: CheckpointDaysInfo | null;
}

// Simplified industry icon mapping (can be expanded if needed)
const COUNTERPARTY_LEGAL_FALLBACK_ICON = Building2;

function formatRate(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

function formatShortDate(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!year || !month || !day) return dateKey;
  const paddedDay = String(day).padStart(2, "0");
  const paddedMonth = String(month).padStart(2, "0");
  return `${paddedDay}.${paddedMonth}.${year}`;
}

/** Как в карточке («Количество»): число + «л.». */
function formatMoexPositionLotsShort(lots: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(lots)} л.`;
}

const REPAYMENT_FREQUENCY_LABELS: Record<string, string> = {
  DAILY: "Ежедневно",
  WEEKLY: "Еженедельно",
  MONTHLY: "Ежемесячно",
  REGULAR: "Регулярно",
};

const REPAYMENT_TYPE_LABELS: Record<string, string> = {
  ANNUITY: "Аннуитетный",
  DIFFERENTIATED: "Дифференцированный",
};

/** Мини-график основной стоимости за 30 дней (как на дэшборде): area + line. */
function buildMiniChartPath(
  points: { x: number; y: number; value: number }[],
  baselineY: number
): { linePath: string; areaPath: string } {
  if (points.length === 0) return { linePath: "", areaPath: "" };
  const lineParts = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i++) {
    lineParts.push(`L ${points[i].x} ${points[i].y}`);
  }
  const linePath = lineParts.join(" ");
  const areaPath = linePath
    ? `${linePath} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`
    : "";
  return { linePath, areaPath };
}

/** Чипы привязанных карт (десктоп): сумма в формате CurrencyChip. */
function LinkedAccountCardsChips({
  cards,
  onNavigate,
  getBalanceCents,
}: {
  cards: ItemOut[];
  onNavigate?: (item: ItemOut) => void;
  getBalanceCents?: (item: ItemOut) => number;
}) {
  if (!cards.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5 self-start w-full min-w-0">
      {cards.map((card) => {
        const cents = getBalanceCents?.(card) ?? card.current_value_rub ?? 0;
        const code = (card.currency_code || "RUB").toUpperCase();
        return (
          <button
            key={card.id}
            type="button"
            className={cn(CHIP_SHELL_CLASS, "max-w-full tabular-nums")}
            style={{ backgroundColor: ACCENT, color: ACTIVE_TEXT_DARK }}
            onClick={(e) => {
              e.stopPropagation();
              onNavigate?.(card);
            }}
            aria-label={card.name}
            title={card.name}
          >
            <span className="min-w-0 truncate normal-case">
              {formatAmount(Math.abs(cents))} {code}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export type LinkedCardRadius = "bottom" | "none";

export const linkedCardRadiusClass: Record<LinkedCardRadius, string> = {
  bottom: "rounded-b-[10px] rounded-t-none",
  none: "rounded-none",
};

/**
 * Мобильный стэк привязанных карт — как TransactionMobileSplitGroup:
 * тап по карточке — экран актива; тап по подложке — раскрыть/свернуть карты.
 */
export function MobileAssetLinkedCardsStack({
  linkedCards,
  children,
  renderCard,
}: {
  linkedCards: ItemOut[];
  children: React.ReactNode;
  renderCard: (
    card: ItemOut,
    index: number,
    total: number,
    radius: LinkedCardRadius
  ) => React.ReactNode;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const toggle = () => setExpanded((open) => !open);

  if (!linkedCards.length) {
    return <>{children}</>;
  }

  return (
    <div>
      {children}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={expanded ? "Скрыть привязанные карты" : "Показать привязанные карты"}
        className={cn(
          "mx-4 h-3 cursor-pointer touch-manipulation",
          !expanded && "rounded-b-[10px]"
        )}
        style={{ backgroundColor: MODAL_BG }}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        }}
      />
      <div
        className={cn(
          "mx-4 grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
          expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        )}
      >
        <div className="overflow-hidden" inert={expanded ? undefined : true}>
          {linkedCards.map((card, index) =>
            renderCard(
              card,
              index,
              linkedCards.length,
              index === linkedCards.length - 1 ? "bottom" : "none"
            )
          )}
        </div>
      </div>
    </div>
  );
}

export function AssetCardMiniChart({
  series,
  itemId,
  strokeColor,
}: {
  series: { date: string; valueRubCents: number }[];
  itemId: number;
  strokeColor: string;
}) {
  if (series.length <= 1) return null;
  const width = 72;
  const height = 40;
  const padding = { top: 4, right: 4, bottom: 4, left: 4 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const values = series.map((p) => p.valueRubCents / 100);
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const range = Math.max(maxV - minV, 1);
  const paddedMin = minV - range * 0.1;
  const paddedMax = maxV + range * 0.1;
  const valueToRatio = (v: number) => (v - paddedMin) / (paddedMax - paddedMin || 1);
  const points = series.map((p, i) => {
    const progress = series.length <= 1 ? 0 : i / (series.length - 1);
    const x = padding.left + innerWidth * progress;
    const y = padding.top + innerHeight - innerHeight * valueToRatio(p.valueRubCents / 100);
    return { x, y, value: p.valueRubCents / 100 };
  });
  const baselineY = padding.top + innerHeight;
  const { linePath, areaPath } = buildMiniChartPath(points, baselineY);
  const gradientId = `asset-mini-chart-${itemId}`;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-10 w-[72px] shrink-0"
      aria-hidden
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.35" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
      {linePath && (
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function AssetCard({
  item,
  layout = "card",
  accountingStartDate,
  rate,
  rubEquivalent,
  primaryValueLabel,
  counterparty,
  counterpartiesById,
  moexMarketPrice,
  onEdit,
  onDelete,
  onArchive,
  onClose,
  onBuySell,
  getItemDisplayBalanceCents,
  onReady,
  onNavigate,
  showRubEquivalent = true,
  dailyPrimaryValueRubCents,
  totalIncomeCents,
  totalExpenseCents,
  linkedCards = [],
  latestCheckpoint = null,
}: AssetCardProps) {
  const isArchived = Boolean(item.archived_at);
  const isClosed = Boolean(item.closed_at);
  const isDeleted = isArchived;
  const kind = getEffectiveItemKind(item, item.current_value_rub);
  const isAsset = kind === "ASSET";
  const stripeColor = isAsset ? GREEN_TRANSACTION : RED;
  const amountColor = isDeleted ? PLACEHOLDER_COLOR_DARK : isAsset ? ACTIVE_TEXT_DARK : RED;
  const typeLabel = getItemTypeLabel(item);
  const currencyCode = item.currency_code || "";
  const TypeIcon = TYPE_ICON_BY_CODE[item.type_code];
  const isMoexItem = MOEX_TYPE_CODES.includes(item.type_code);
  const useMarketValueLabel = MARKET_VALUE_TYPE_CODES.has(item.type_code);
  const isCreditLiability = CREDIT_LIABILITY_TYPE_CODES.has(item.type_code);
  const useCreditPrincipalLabel = isCreditLiability;
  const valueLabel =
    primaryValueLabel ??
    (useCreditPrincipalLabel ? "Остаток основного долга" : useMarketValueLabel ? "Рыночная стоимость" : "Баланс");

  const displayBalanceCents = getItemDisplayBalanceCents(item);
  const hasNegativeBalance = isAsset && displayBalanceCents < 0;
  const ps = item.plan_settings;
  const showBalanceAndRate =
    ((currencyCode && currencyCode !== "RUB") || isMoexItem) && !isDeleted;
  const isMarketOrCryptoCard = (isMoexItem || isCryptoItem(item)) && Boolean(item.instrument_id) && !isDeleted;
  const moexUnitPriceCents = isMoexItem
    ? getMoexUnitPriceCents(item, moexMarketPrice ?? null)
    : null;
  const cryptoUnitPriceCents =
    isCryptoItem(item) && (item.quantity_units ?? 0) > 0 && displayBalanceCents !== 0
      ? Math.round(displayBalanceCents / (item.quantity_units ?? 1))
      : null;
  
  const historyStatus =
    item.history_status ??
    (accountingStartDate && item.open_date
      ? item.open_date > accountingStartDate
        ? "NEW"
        : "HISTORICAL"
      : null);
  
  const openDateLabel = item.open_date
    ? formatShortDate(item.open_date)
    : "";

  // Priority: 1. User uploaded photo, 2. 3D icon, 3. 2D icon
  const [iconFormat, setIconFormat] = React.useState<"png" | null>("png");
  const icon3dPath = assetIconPath(item.type_code, iconFormat, item.card_kind);
  const hasPhoto = getItemPhotoUrl(item, API_BASE);

  // Counterparty: дефолтные — только статика; добавленные — API → person/legal → Lucide
  const {
    currentSrc: counterpartyCurrentSrc,
    onError: counterpartyOnError,
    showFallbackIcon: showCounterpartyIcon,
  } = useCounterpartyImage(counterparty ?? null, API_BASE);
  const CounterpartyFallbackIcon = counterparty
    ? (counterparty.entity_type === "PERSON" ? User : COUNTERPARTY_LEGAL_FALLBACK_ICON)
    : null;

  const mainImageUrl = hasPhoto || icon3dPath || null;
  const counterpartyLogoUrlForPreloader =
    counterparty && counterpartyCurrentSrc && !showCounterpartyIcon
      ? counterpartyCurrentSrc
      : null;

  const { isReady: isCardReady, imageRefs, setImageRef, handleImageLoad, handleImageError } = useImagePreloader({
    imageUrls: [mainImageUrl, counterpartyLogoUrlForPreloader],
    cacheCheckDelay: 0,
  });

  const mainImageRef = imageRefs[0];
  const counterpartyLogoRef = imageRefs[1];
  const hasCalledOnReady = React.useRef(false);
  const menuJustClosedRef = React.useRef(false);

  // Вызываем onReady один раз, когда карточка готова
  React.useEffect(() => {
    if (isCardReady && onReady && !hasCalledOnReady.current) {
      hasCalledOnReady.current = true;
      onReady();
    }
  }, [isCardReady, onReady]);

  // Сбрасываем флаг при изменении item
  React.useEffect(() => {
    hasCalledOnReady.current = false;
  }, [item.id]);

  const cardBg = isDeleted ? BACKGROUND_DT : MODAL_BG;
  const textColor = isDeleted ? PLACEHOLDER_COLOR_DARK : ACTIVE_TEXT_DARK;
  const badgeColor = isDeleted ? PLACEHOLDER_COLOR_DARK : undefined;

  const tableRowFallbackIcon = (counterparty && CounterpartyFallbackIcon) || TypeIcon || null;

  const hasMenuActions = Boolean(
    (onEdit && !isArchived && !isClosed) ||
      (onBuySell && item.instrument_id && !isArchived && !isClosed) ||
      (onClose && !isArchived && !isClosed) ||
      (onArchive && !isArchived) ||
      onDelete
  );
  const menuDropdown =
    item.type_code !== "counterparty_settlements" &&
    layout !== "tableRow" &&
    hasMenuActions && (
    <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu
        onOpenChange={(open) => {
          if (!open) {
            menuJustClosedRef.current = true;
            setTimeout(() => {
              menuJustClosedRef.current = false;
            }, 150);
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <div onClick={(e) => e.stopPropagation()}>
            <IconButton aria-label="Открыть меню действий">
              <MoreVertical />
            </IconButton>
          </div>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-56"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {onEdit && !isArchived && !isClosed && (
            <DropdownMenuItem onClick={() => onEdit(item)}>
              <Pencil className="mr-2 h-4 w-4" />
              Редактировать
            </DropdownMenuItem>
          )}
          {onBuySell && item.instrument_id && !isArchived && !isClosed && (
            <DropdownMenuItem onClick={() => onBuySell(item)}>
              <TrendingUp className="mr-2 h-4 w-4" />
              Купить/продать актив
            </DropdownMenuItem>
          )}
          {onClose && !isArchived && !isClosed && (
            <DropdownMenuItem onClick={() => onClose(item)}>
              <Archive className="mr-2 h-4 w-4" />
              Закрыть
            </DropdownMenuItem>
          )}
          {onArchive && !isArchived && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onArchive(item)}>
                <Archive className="mr-2 h-4 w-4" />
                Архивировать
              </DropdownMenuItem>
            </>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => onDelete(item)}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Удалить
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  if (layout === "tableRow") {
    return (
      <TableRow
        className={cn(
          "border-b border-border bg-transparent hover:bg-transparent [&:last-child]:border-b",
          onNavigate && "cursor-pointer"
        )}
        onClick={() => onNavigate?.(item)}
        role={onNavigate ? "button" : undefined}
      >
        <TableCell className="w-14 py-2 pl-2 pr-2 align-top">
          {/* Иконка по высоте суммы+названия (~48px), без чипов карт. */}
          <div className="flex h-12 w-12 items-center justify-center shrink-0">
            {hasPhoto ? (
              <CardIcon
                src={hasPhoto}
                alt={item.name}
                size={48}
                shadow={false}
                objectFit="cover"
                imgRef={(el) => setImageRef(0, el)}
                onLoad={() => handleImageLoad(0)}
                onError={() => handleImageError(0)}
              />
            ) : counterparty && counterpartyCurrentSrc && !showCounterpartyIcon ? (
              <CardIcon
                src={counterpartyCurrentSrc}
                alt=""
                fallbackIcon={CounterpartyFallbackIcon ?? undefined}
                size={48}
                shadow={false}
                objectFit="contain"
                fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                imgRef={(el) => setImageRef(1, el)}
                onLoad={() => handleImageLoad(1)}
                onError={() => {
                  counterpartyOnError();
                  handleImageError(1);
                }}
              />
            ) : icon3dPath ? (
              <CardIcon
                src={icon3dPath}
                alt=""
                fallbackIcon={TypeIcon ?? undefined}
                size={48}
                shadow={false}
                objectFit="contain"
                fallbackIconColor={ACCENT}
                imgRef={(el) => setImageRef(0, el)}
                onLoad={() => handleImageLoad(0)}
                onError={() => {
                  setIconFormat(null);
                  handleImageError(0);
                }}
              />
            ) : tableRowFallbackIcon ? (
              <CardIcon
                src={null}
                alt=""
                fallbackIcon={tableRowFallbackIcon}
                size={48}
                shadow={false}
                fallbackIconColor={ACCENT}
              />
            ) : null}
          </div>
        </TableCell>
        <TableCell className="min-w-0 py-2 pl-2 pr-2 align-top">
          <div className="flex flex-col gap-1">
            <div className="flex items-stretch gap-2">
              <div className="flex min-h-12 min-w-0 flex-1 flex-col justify-center gap-0.5">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                      style={{ color: amountColor }}
                    >
                      {isAsset
                        ? hasNegativeBalance
                          ? `-${formatAmount(Math.abs(displayBalanceCents))}`
                          : formatAmount(displayBalanceCents)
                        : `-${formatAmount(Math.abs(displayBalanceCents))}`}
                    </span>
                    <CurrencyChip code={currencyCode || "RUB"} />
                  </span>
                  {showRubEquivalent && currencyCode && currencyCode !== "RUB" ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="text-sm font-medium tabular-nums"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        {rubEquivalent != null
                          ? isAsset
                            ? hasNegativeBalance
                              ? `-${formatAmount(Math.abs(rubEquivalent))}`
                              : formatAmount(rubEquivalent)
                            : `-${formatAmount(Math.abs(rubEquivalent))}`
                          : "—"}
                      </span>
                      <CurrencyChip code="RUB" />
                    </span>
                  ) : null}
                </div>
                <span
                  className="text-base font-normal break-words whitespace-normal line-clamp-2"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {item.name}
                </span>
              </div>
              {dailyPrimaryValueRubCents != null &&
              dailyPrimaryValueRubCents.length > 1 ? (
                <div className="flex w-[72px] shrink-0 items-center justify-end">
                  <AssetCardMiniChart
                    series={dailyPrimaryValueRubCents}
                    itemId={item.id}
                    strokeColor={ACCENT}
                  />
                </div>
              ) : null}
              {latestCheckpoint ? (
                <div
                  className="flex shrink-0 items-center self-stretch"
                  onClick={(e) => e.stopPropagation()}
                >
                  <CheckpointDaysBadge checkpoint={latestCheckpoint} />
                </div>
              ) : null}
            </div>
            {item.synonyms && item.synonyms.length > 0 ? (
              <SynonymChipsRow
                synonyms={item.synonyms}
                className="self-start"
              />
            ) : null}
            <LinkedBrokerageAccountsMeta
              links={item.linked_brokerage_accounts}
              counterpartiesById={counterpartiesById}
              align="left"
              className="self-start w-full min-w-0"
            />
          </div>
        </TableCell>
      </TableRow>
    );
  }

  if (layout === "row") {
    return (
      <div
        className="relative rounded-lg overflow-hidden w-full"
        style={{
          backgroundColor: cardBg,
          opacity: isCardReady ? 1 : 0,
          transition: "opacity 0.2s ease-in-out",
        }}
      >
        <div
          className="absolute left-0 top-0 bottom-0 w-[7px] rounded-l-md"
          style={{ backgroundColor: stripeColor }}
        />
        <div
          className={`flex flex-row items-center gap-4 py-3 pr-3 pl-5 ${onNavigate ? "cursor-pointer" : ""}`}
          onClick={() => {
            if (menuJustClosedRef.current) return;
            onNavigate?.(item);
          }}
          role={onNavigate ? "button" : undefined}
        >
          <div className="flex h-14 w-14 shrink-0 items-center justify-center">
            {hasPhoto ? (
              <CardIcon
                src={hasPhoto}
                alt={item.name}
                size={56}
                shadow
                objectFit="cover"
                imgRef={(el) => setImageRef(0, el)}
                onLoad={() => handleImageLoad(0)}
                onError={() => handleImageError(0)}
              />
            ) : icon3dPath ? (
              <CardIcon
                src={icon3dPath}
                alt=""
                fallbackIcon={TypeIcon ?? undefined}
                size={56}
                shadow
                objectFit="contain"
                fallbackIconColor={ACCENT}
                imgRef={(el) => setImageRef(0, el)}
                onLoad={() => handleImageLoad(0)}
                onError={() => {
                  setIconFormat(null);
                  handleImageError(0);
                }}
              />
            ) : TypeIcon ? (
              <CardIcon
                src={null}
                alt=""
                fallbackIcon={TypeIcon}
                size={56}
                shadow
                fallbackIconColor={ACCENT}
              />
            ) : null}
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              {currencyCode ? (
                <CurrencyChip
                  code={currencyCode}
                  style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined}
                />
              ) : null}
              <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {typeLabel}
              </span>
            </div>
            <h3 className="text-2xl font-medium truncate" style={{ color: textColor }}>
              {item.name}
            </h3>
            <LinkedBrokerageAccountsMeta
              links={item.linked_brokerage_accounts}
              counterpartiesById={counterpartiesById}
              align="left"
              className="mt-0.5 w-full min-w-0"
            />
            <LinkedAccountCardsChips
              cards={linkedCards}
              onNavigate={onNavigate}
              getBalanceCents={getItemDisplayBalanceCents}
            />
            {counterparty && CounterpartyFallbackIcon && (
              <div className="flex items-center gap-2">
                <div className="relative h-5 w-5 shrink-0 flex items-center justify-center">
                  <CardIcon
                    src={counterpartyCurrentSrc && !showCounterpartyIcon ? counterpartyCurrentSrc : null}
                    alt={buildCounterpartyDisplayName(counterparty)}
                    fallbackIcon={CounterpartyFallbackIcon}
                    size={20}
                    shadow={false}
                    objectFit="contain"
                    fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                    imgRef={(el) => setImageRef(1, el)}
                    onLoad={() => handleImageLoad(1)}
                    onError={() => {
                      counterpartyOnError();
                      handleImageError(1);
                    }}
                  />
                </div>
                <span className="text-sm font-normal truncate" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  {buildCounterpartyDisplayName(counterparty)}
                </span>
              </div>
            )}
          </div>
          {/* Стоимость: при showRubEquivalent — рубли и под ними валюта актива; иначе только сальдо в валюте актива. */}
          <div className="flex flex-col items-end shrink-0 text-right min-w-0 gap-0.5">
            {showRubEquivalent ? (
              <>
                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                  {hasNegativeBalance && !(currencyCode && currencyCode !== "RUB") && (
                    <AlertCircle className="h-5 w-5 shrink-0" style={{ color: RED }} aria-label="Отрицательное сальдо" />
                  )}
                  <span
                    className="text-2xl font-medium tabular-nums"
                    style={{ color: amountColor }}
                  >
                    {rubEquivalent != null
                      ? isAsset
                        ? hasNegativeBalance
                          ? `-${formatAmount(Math.abs(rubEquivalent))}`
                          : formatAmount(rubEquivalent)
                        : `-${formatAmount(Math.abs(rubEquivalent))}`
                      : "-"}
                  </span>
                  <CurrencyChip code="RUB" />
                </div>
                {currencyCode && currencyCode !== "RUB" && (
                  <div className="flex items-center justify-end gap-1.5 flex-wrap">
                    {hasNegativeBalance && (
                      <AlertCircle className="h-5 w-5 shrink-0" style={{ color: RED }} aria-label="Отрицательное сальдо" />
                    )}
                    <span
                      className="text-2xl font-medium tabular-nums"
                      style={{ color: amountColor }}
                    >
                      {isAsset
                        ? hasNegativeBalance
                          ? `-${formatAmount(Math.abs(displayBalanceCents))}`
                          : formatAmount(displayBalanceCents)
                        : `-${formatAmount(Math.abs(displayBalanceCents))}`}
                    </span>
                    <CurrencyChip
                      code={currencyCode}
                      style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined}
                    />
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                {hasNegativeBalance && (
                  <AlertCircle className="h-5 w-5 shrink-0" style={{ color: RED }} aria-label="Отрицательное сальдо" />
                )}
                <span
                  className="text-2xl font-medium tabular-nums"
                  style={{ color: amountColor }}
                >
                  {isAsset
                    ? hasNegativeBalance
                      ? `-${formatAmount(Math.abs(displayBalanceCents))}`
                      : formatAmount(displayBalanceCents)
                    : `-${formatAmount(Math.abs(displayBalanceCents))}`}
                </span>
                <CurrencyChip
                  code={currencyCode || "RUB"}
                  style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined}
                />
              </div>
            )}
            {isMoexItem && item.instrument_id && item.position_lots != null ? (
              <span
                className="text-lg font-normal tabular-nums w-full text-right mt-0.5"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {formatMoexPositionLotsShort(item.position_lots)}
              </span>
            ) : null}
            {latestCheckpoint ? (
              <div
                className="mt-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <CheckpointDaysBadge checkpoint={latestCheckpoint} />
              </div>
            ) : null}
          </div>
          {menuDropdown}
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative rounded-lg overflow-hidden"
      style={{
        backgroundColor: cardBg,
        opacity: isCardReady ? 1 : 0,
        transition: "opacity 0.2s ease-in-out",
      }}
    >
      {/* Left stripe */}
      <div
        className="absolute left-0 top-0 bottom-0 w-[7px] rounded-l-md"
        style={{ backgroundColor: stripeColor }}
      />

      <div
        className={`pt-[12px] pr-[12px] pb-[12px] pl-[19px] ${onNavigate ? "cursor-pointer" : ""}`}
        onClick={() => {
          if (menuJustClosedRef.current) return;
          onNavigate?.(item);
        }}
        role={onNavigate ? "button" : undefined}
      >
        {/* Header: иконка + основная информация + кнопка меню */}
        <div className="flex items-start justify-between mb-3 gap-3">
          {/* Icon — единый CardIcon, без фона и обводки, с тенью: фото → 3D → 2D */}
          <div className="flex h-[100px] w-[100px] shrink-0 items-center justify-center">
            {hasPhoto ? (
              <CardIcon
                src={hasPhoto}
                alt={item.name}
                size={100}
                shadow
                objectFit="cover"
                imgRef={(el) => setImageRef(0, el)}
                onLoad={() => handleImageLoad(0)}
                onError={() => handleImageError(0)}
              />
            ) : icon3dPath ? (
              <CardIcon
                src={icon3dPath}
                alt=""
                fallbackIcon={TypeIcon ?? undefined}
                size={100}
                shadow
                objectFit="contain"
                fallbackIconColor={ACCENT}
                imgRef={(el) => setImageRef(0, el)}
                onLoad={() => handleImageLoad(0)}
                onError={() => {
                  setIconFormat(null);
                  handleImageError(0);
                }}
              />
            ) : TypeIcon ? (
              <CardIcon
                src={null}
                alt=""
                fallbackIcon={TypeIcon}
                size={100}
                shadow
                fallbackIconColor={ACCENT}
              />
            ) : null}
          </div>

          {/* Info */}
          <div className="flex flex-col items-center justify-center flex-1 min-w-0">
            <div className="mb-1 flex max-w-full flex-wrap items-center justify-center gap-2 break-words">
              {currencyCode ? (
                <CurrencyChip
                  code={currencyCode}
                  style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined}
                />
              ) : null}
              <span
                className="text-sm font-normal"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {typeLabel}
              </span>
            </div>
            <h3
              className="text-2xl font-medium mb-1 text-center break-words max-w-full"
              style={{ color: textColor }}
            >
              {item.name}
            </h3>
            <LinkedBrokerageAccountsMeta
              links={item.linked_brokerage_accounts}
              counterpartiesById={counterpartiesById}
              align="center"
              className="mb-1 w-full"
            />
            {linkedCards.length > 0 ? (
              <div className="mb-1 flex w-full justify-center">
                <LinkedAccountCardsChips
                  cards={linkedCards}
                  onNavigate={onNavigate}
                  getBalanceCents={getItemDisplayBalanceCents}
                />
              </div>
            ) : null}
            {counterparty && CounterpartyFallbackIcon && (
              <div className="flex items-center gap-2 mb-1 justify-center">
                <div className="relative h-5 w-5 shrink-0 flex items-center justify-center">
                  <CardIcon
                    src={counterpartyCurrentSrc && !showCounterpartyIcon ? counterpartyCurrentSrc : null}
                    alt={buildCounterpartyDisplayName(counterparty)}
                    fallbackIcon={CounterpartyFallbackIcon}
                    size={20}
                    shadow={false}
                    objectFit="contain"
                    fallbackIconColor={PLACEHOLDER_COLOR_DARK}
                    imgRef={(el) => setImageRef(1, el)}
                    onLoad={() => handleImageLoad(1)}
                    onError={() => {
                      counterpartyOnError();
                      handleImageError(1);
                    }}
                  />
                </div>
                <span
                  className="text-sm font-normal text-center"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {buildCounterpartyDisplayName(counterparty)}
                </span>
              </div>
            )}
            {latestCheckpoint ? (
              <div
                className="mt-1 flex justify-center"
                onClick={(e) => e.stopPropagation()}
              >
                <CheckpointDaysBadge checkpoint={latestCheckpoint} />
              </div>
            ) : null}
          </div>

          {menuDropdown}
        </div>

        {/* Deposit details */}
        {item.type_code === "deposit" && (
          (item.deposit_term_days != null || item.deposit_end_date != null || item.interest_rate != null) && (
            <div className="flex items-center justify-center gap-4 mt-3">
              <div className="flex flex-col items-center gap-0.5 flex-1">
                {item.deposit_term_days != null && (
                  <div className="flex items-baseline gap-2 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Срок:
                    </span>
                    <span className="text-[18px] font-normal" style={{ color: textColor }}>
                      {item.deposit_term_days}
                    </span>
                  </div>
                )}
                {item.deposit_end_date != null && (
                  <div className="flex items-baseline gap-2 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Закроется:
                    </span>
                    <span className="text-[18px] font-normal" style={{ color: textColor }}>
                      {formatShortDate(item.deposit_end_date)}
                    </span>
                  </div>
                )}
              </div>
              {item.interest_rate != null && (
                <div className="flex flex-col items-center gap-0.5 text-center flex-1">
                  <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    Ставка
                  </span>
                  <span className="text-2xl font-medium" style={{ color: textColor }}>
                    {new Intl.NumberFormat("ru-RU", {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }).format(item.interest_rate)}%
                  </span>
                </div>
              )}
            </div>
          )
        )}

        {/* Savings account: ставка по центру */}
        {item.type_code === "savings_account" && item.interest_rate != null && (
          <div className="flex items-center justify-center mt-3">
            <div className="flex flex-col items-center gap-0.5 text-center">
              <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Ставка
              </span>
              <span className="text-2xl font-medium" style={{ color: textColor }}>
                {new Intl.NumberFormat("ru-RU", {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }).format(item.interest_rate)}%
              </span>
            </div>
          </div>
        )}

        {/* Кредитные обязательства: срок, дата окончания, ставка (как вклад); затем частота, тип, сумма */}
        {isCreditLiability &&
          (item.deposit_term_days != null ||
            ps?.loan_end_date != null ||
            item.interest_rate != null ||
            ps?.repayment_frequency != null ||
            ps?.repayment_type != null ||
            (ps?.payment_amount_rub != null && ps.payment_amount_rub > 0)) && (
          <div className="mt-3 space-y-3">
            {(item.deposit_term_days != null || ps?.loan_end_date != null || item.interest_rate != null) && (
              <div className="flex items-center justify-center gap-4">
                {item.deposit_term_days != null && (
                  <div className="flex flex-col items-center gap-0.5 flex-1 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Срок
                    </span>
                    <span className="text-[18px] font-normal" style={{ color: textColor }}>
                      {item.deposit_term_days}
                    </span>
                  </div>
                )}
                {ps?.loan_end_date != null && (
                  <div className="flex flex-col items-center gap-0.5 flex-1 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Дата окончания
                    </span>
                    <span className="text-[18px] font-normal" style={{ color: textColor }}>
                      {formatShortDate(ps.loan_end_date)}
                    </span>
                  </div>
                )}
                {item.interest_rate != null && (
                  <div className="flex flex-col items-center gap-0.5 flex-1 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Ставка
                    </span>
                    <span className="text-2xl font-medium" style={{ color: textColor }}>
                      {new Intl.NumberFormat("ru-RU", {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      }).format(item.interest_rate)}%
                    </span>
                  </div>
                )}
              </div>
            )}
            {(ps?.repayment_frequency != null || ps?.repayment_type != null || (ps?.payment_amount_rub != null && ps.payment_amount_rub > 0)) && (
              <div className="flex items-center justify-center gap-4">
                {ps?.repayment_frequency != null && (
                  <div className="flex flex-col items-center gap-0.5 flex-1 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Частота выплат
                    </span>
                    <span className="text-[18px] font-normal" style={{ color: textColor }}>
                      {REPAYMENT_FREQUENCY_LABELS[ps.repayment_frequency] ?? ps.repayment_frequency}
                    </span>
                  </div>
                )}
                {ps?.repayment_type != null && (
                  <div className="flex flex-col items-center gap-0.5 flex-1 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Тип выплат
                    </span>
                    <span className="text-[18px] font-normal" style={{ color: textColor }}>
                      {REPAYMENT_TYPE_LABELS[ps.repayment_type] ?? ps.repayment_type}
                    </span>
                  </div>
                )}
                {ps?.payment_amount_rub != null && ps.payment_amount_rub > 0 && (
                  <div className="flex flex-col items-center gap-0.5 flex-1 text-center">
                    <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Сумма платежа
                    </span>
                    <span className="text-[18px] font-normal" style={{ color: textColor }}>
                      {formatAmount(ps.payment_amount_rub)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Рыночные активы и крипта: количество и текущая цена в валюте актива */}
        {isMarketOrCryptoCard && (
          <div className="flex items-center justify-center gap-6 mt-3 flex-wrap">
            <div className="flex flex-col items-center gap-0.5 text-center">
              <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Количество
              </span>
              <span className="text-lg font-normal" style={{ color: textColor }}>
                {isMoexItem
                  ? item.position_lots != null
                    ? `${new Intl.NumberFormat("ru-RU").format(item.position_lots)} л.`
                    : "-"
                  : item.quantity_units != null
                    ? new Intl.NumberFormat("ru-RU", {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 8,
                      }).format(item.quantity_units)
                    : "-"}
              </span>
            </div>
            <div className="flex flex-col items-center gap-0.5 text-center">
              <span className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Цена за ед.
              </span>
              <div className="flex items-center gap-1.5">
                {isMoexItem ? (
                  moexUnitPriceCents != null ? (
                    <>
                      <span className="text-lg font-normal" style={{ color: textColor }}>
                        {formatAmount(moexUnitPriceCents)}
                      </span>
                      <CurrencyChip code={currencyCode || "RUB"} style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined} />
                    </>
                  ) : (
                    <span className="text-lg font-normal" style={{ color: textColor }}>-</span>
                  )
                ) : cryptoUnitPriceCents != null ? (
                  <>
                    <span className="text-lg font-normal" style={{ color: textColor }}>
                      {formatAmount(cryptoUnitPriceCents)}
                    </span>
                    <CurrencyChip code={currencyCode || "USD"} style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined} />
                  </>
                ) : (
                  <span className="text-lg font-normal" style={{ color: textColor }}>-</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Financial info: 2 строки — заголовки (общая высота = макс из трёх), затем суммы на одной линии */}
        <div className="grid grid-cols-3 gap-x-4 gap-y-1 mt-3 justify-items-center">
          {showBalanceAndRate ? (
            <>
              {/* Строка заголовков: высота ряда = макс из трёх, текст по центру по вертикали */}
              <div
                className="flex min-h-0 w-full flex-col items-center justify-center text-center"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                <span className="text-sm font-normal">
                  {isMoexItem ? "Кол-во" : valueLabel}
                </span>
              </div>
              <div
                className="flex min-h-0 w-full flex-col items-center justify-center text-center"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                <span className="text-sm font-normal">
                  {isMoexItem ? "Цена" : "Курс"}
                </span>
              </div>
              <div
                className="flex min-h-0 w-full flex-col items-center justify-center text-center"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                <span className="text-sm font-normal">
                  {valueLabel}
                </span>
              </div>
              {/* Строка сумм: одна линия */}
              <div className="flex h-9 w-full items-center justify-center gap-1.5 text-xl font-normal" style={{ color: isMoexItem ? textColor : amountColor }}>
                {hasNegativeBalance && <AlertCircle className="h-5 w-5 shrink-0" style={{ color: RED }} aria-label="Отрицательное сальдо" />}
                {isMoexItem
                  ? item.position_lots != null
                    ? new Intl.NumberFormat("ru-RU").format(item.position_lots)
                    : "-"
                  : (
                    <>
                      {formatAmount(displayBalanceCents)}
                      <CurrencyChip
                        code={currencyCode || "RUB"}
                        style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined}
                      />
                    </>
                  )}
              </div>
              <div className="flex h-9 w-full items-center justify-center text-xl font-normal" style={{ color: textColor }}>
                {isMoexItem
                  ? moexUnitPriceCents != null
                    ? formatAmount(moexUnitPriceCents)
                    : "-"
                  : rate
                  ? formatRate(rate)
                  : "-"}
              </div>
              <div className="flex h-9 w-full items-center justify-center gap-1.5">
                <span
                  className="text-2xl font-medium"
                  style={{ color: amountColor }}
                >
                  {rubEquivalent ? formatAmount(rubEquivalent) : "-"}
                </span>
                {rubEquivalent ? <CurrencyChip code="RUB" /> : null}
              </div>
            </>
          ) : (
            <>
              <div
                className="col-span-3 flex min-h-0 w-full flex-col items-center justify-center text-center"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                <span className="text-sm font-normal">
                  {valueLabel}
                </span>
              </div>
              <div className="col-span-3 flex h-9 w-full items-center justify-center gap-1.5">
                {hasNegativeBalance && <AlertCircle className="h-5 w-5 shrink-0" style={{ color: RED }} aria-label="Отрицательное сальдо" />}
                <span
                  className="text-2xl font-medium"
                  style={{ color: amountColor }}
                >
                  {formatAmount(displayBalanceCents)}
                </span>
                <CurrencyChip
                  code={currencyCode || "RUB"}
                  style={badgeColor ? { color: badgeColor, backgroundColor: `${badgeColor}20` } : undefined}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
