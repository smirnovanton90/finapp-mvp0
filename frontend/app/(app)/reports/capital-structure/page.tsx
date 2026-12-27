"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSession } from "next-auth/react";
import { useAccountingStart } from "@/components/accounting-start-context";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { FilterSectionTitle } from "@/components/filter-section-title";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { PeriodRangeSheet } from "@/components/period-range-sheet";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import {
  WidgetFilterDialog,
  type WidgetFilterOption,
} from "@/components/widget-filter-dialog";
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
  API_BASE,
  fetchCapitalStructure,
  fetchCounterparties,
  fetchItems,
  type CapitalStructureGroupOut,
  type CapitalStructureItemOut,
  type CapitalStructureOut,
  type CounterpartyOut,
  type ItemOut,
} from "@/lib/api";
import {
  ASSET_TYPES,
  LIABILITY_TYPES,
} from "@/lib/asset-item-form-constants";
import { TYPE_ICON_BY_CODE } from "@/lib/asset-type-icons";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { CASHFLOW_LAYER_FILTER_OPTIONS } from "@/lib/dashboard-layers";
import { formatFilterDateChipValue } from "@/lib/date-chip-label";
import {
  ASSET_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
type CapitalStructureSide = "ASSET" | "LIABILITY";
import { formatAmount } from "@/lib/item-utils";
import { ITEM_TYPE_LABELS } from "@/lib/item-types";
import { todayDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";

const ASSET_PALETTE = [
  "#4FA8DC",
  "#55C2A3",
  "#7F5CFF",
  "#F2B84B",
  "#E07B9A",
  "#5B8DEF",
  "#45B8B0",
  "#C792EA",
  "#F08A5D",
  "#8BC34A",
  "#67B7DC",
  "#D9B25C",
];

const LIABILITY_PALETTE = [
  "#C95B7E",
  "#F08A5D",
  "#B06AB3",
  "#E25D5D",
  "#D9A441",
  "#8B6FD8",
  "#B85C9E",
  "#E77A6A",
  "#6C8FD9",
  "#C9A227",
  "#D9798C",
  "#9B7EDE",
];

const DONUT_CENTER = 120;
const DONUT_OUTER_RADIUS = 104;
const DONUT_INNER_RADIUS = 72;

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

const BUDGET_GROUP_TYPE_CODE = "budget_gap";

type GroupWithColor = CapitalStructureGroupOut & { color: string };

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatFullDateLabel(dateKey: string) {
  const date = parseDateKey(dateKey);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      year: "numeric",
    })
    .replace(/\s*г\.?\s*$/i, "");
}

function pluralObjects(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "объект";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "объекта";
  }
  return "объектов";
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

function getTypeLabel(typeCode: string) {
  if (typeCode === BUDGET_GROUP_TYPE_CODE) return "Бюджеты";
  return ITEM_TYPE_LABELS[typeCode] ?? typeCode;
}

function preferredPaletteIndex(kind: "ASSET" | "LIABILITY", typeCode: string) {
  const list = kind === "ASSET" ? ASSET_TYPES : LIABILITY_TYPES;
  const found = list.findIndex((option) => option.code === typeCode);
  if (found >= 0) return found;
  if (typeCode === "bank_card_credit") return kind === "ASSET" ? 3 : 2;
  if (typeCode === "bank_card_debit") return kind === "ASSET" ? 2 : 3;
  let hash = 0;
  for (let index = 0; index < typeCode.length; index += 1) {
    hash = (hash * 31 + typeCode.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function assignGroupColors(
  sourceGroups: CapitalStructureGroupOut[],
  kind: "ASSET" | "LIABILITY"
): GroupWithColor[] {
  const palette = kind === "ASSET" ? ASSET_PALETTE : LIABILITY_PALETTE;
  const groups = [...sourceGroups]
    .filter((group) => group.total_rub_cents > 0)
    .sort(
      (a, b) =>
        b.total_rub_cents - a.total_rub_cents ||
        a.type_code.localeCompare(b.type_code)
    );
  const used = new Set<number>();
  return groups.map((group, groupIndex) => {
    let slot =
      preferredPaletteIndex(kind, group.type_code) % palette.length;
    let tries = 0;
    while (used.has(slot) && tries < palette.length) {
      slot = (slot + 1) % palette.length;
      tries += 1;
    }
    let color: string;
    if (tries >= palette.length) {
      const hue =
        (groupIndex * 137.508 + (kind === "ASSET" ? 190 : 330)) % 360;
      color = `hsl(${hue} 62% 64%)`;
    } else {
      used.add(slot);
      color = palette[slot]!;
    }
    return { ...group, color };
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
  const [outerStartX, outerStartY] = polarPoint(
    DONUT_OUTER_RADIUS,
    startAngle
  );
  const [outerEndX, outerEndY] = polarPoint(DONUT_OUTER_RADIUS, endAngle);
  const [innerEndX, innerEndY] = polarPoint(
    DONUT_INNER_RADIUS,
    endAngle
  );
  const [innerStartX, innerStartY] = polarPoint(
    DONUT_INNER_RADIUS,
    startAngle
  );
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
  group: GroupWithColor;
  path: string;
};

function buildDonutSlices(
  groups: GroupWithColor[],
  totalRubCents: number
): DonutSlice[] {
  if (totalRubCents <= 0 || groups.length === 0) return [];
  if (groups.length === 1) {
    return [
      {
        group: groups[0]!,
        path: fullDonutPath(),
      },
    ];
  }
  let cursor = -Math.PI / 2;
  return groups.map((group) => {
    const share = group.total_rub_cents / totalRubCents;
    const start = cursor;
    const end = cursor + share * Math.PI * 2;
    cursor = end;
    return { group, path: donutSlicePath(start, end) };
  });
}

function GroupPlate({
  kind,
  kindGenitiveLabel,
  group,
  totalRubCents,
  selected,
  onToggle,
  onHover,
  itemsById,
  counterpartiesById,
}: {
  kind: "ASSET" | "LIABILITY";
  kindGenitiveLabel: string;
  group: GroupWithColor;
  totalRubCents: number;
  selected: boolean;
  onToggle: () => void;
  onHover: (typeCode: string | null) => void;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
}) {
  const { baseCurrency } = useBaseCurrency();
  const label = getTypeLabel(group.type_code);
  const share = formatSharePercent(group.total_rub_cents, totalRubCents);
  const gradient =
    kind === "ASSET" ? ASSET_SECTION_GRADIENT : LIABILITY_SECTION_GRADIENT;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={selected}
        aria-label={`${label}: ${formatAmount(group.total_rub_cents)} ${baseCurrency}, ${share} от ${kindGenitiveLabel}`}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onToggle();
          }
        }}
        onMouseEnter={() => onHover(group.type_code)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(group.type_code)}
        onBlur={() => onHover(null)}
        className="w-full cursor-pointer rounded-lg px-4 py-3 text-left transition-transform active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        style={{ background: gradient }}
      >
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span
            className="h-6 w-1 shrink-0 rounded-full"
            style={{ backgroundColor: group.color }}
            aria-hidden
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
              className="block overflow-hidden whitespace-nowrap text-lg font-medium leading-tight sm:text-xl"
              style={{ color: "rgba(255,255,255,0.95)" }}
              title={label}
            >
              {label}
            </span>
          </span>
          <div className="flex shrink-0 flex-nowrap items-center justify-end gap-x-1 sm:gap-x-1.5">
            <span
              className="whitespace-nowrap text-base font-semibold leading-tight tabular-nums sm:text-xl md:text-2xl"
              style={{ color: "rgba(255,255,255,0.95)" }}
            >
              {formatAmount(group.total_rub_cents)}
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
            <IconButton
              type="button"
              className="max-[359px]:hidden"
              aria-label={
                selected
                  ? `Свернуть ${label.toLowerCase()}`
                  : `Раскрыть ${label.toLowerCase()}`
              }
              aria-expanded={selected}
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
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
          </div>
        </div>
      </div>
      {selected ? (
        <div className="flex flex-col gap-2 pt-1">
          {group.items.map((item) => {
            const sourceItem = itemsById.get(item.id);
            const counterpartyId =
              item.counterparty_id ?? sourceItem?.counterparty_id ?? null;
            const counterparty = counterpartyId
              ? counterpartiesById.get(counterpartyId) ?? null
              : null;
            return (
              <ItemDetailsRow
                key={item.id}
                item={item}
                groupTotalRubCents={group.total_rub_cents}
                sourceItem={sourceItem}
                counterparty={counterparty}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function CapitalDonut({
  kindLabel,
  kindGenitiveLabel,
  totalRubCents,
  groups,
  selectedTypeCode,
  hoveredTypeCode,
  onSelectGroup,
  onHoverGroup,
}: {
  kindLabel: string;
  kindGenitiveLabel: string;
  totalRubCents: number;
  groups: GroupWithColor[];
  selectedTypeCode: string | null;
  hoveredTypeCode: string | null;
  onSelectGroup: (typeCode: string) => void;
  onHoverGroup: (typeCode: string | null) => void;
}) {
  const { baseCurrency } = useBaseCurrency();
  const slices = useMemo(
    () => buildDonutSlices(groups, totalRubCents),
    [groups, totalRubCents]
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
        aria-label={`Круговая диаграмма: ${kindLabel}`}
      >
        {slices.length > 0 ? (
          slices.map(({ group, path }) => {
            const selected = selectedTypeCode === group.type_code;
            const hovered = hoveredTypeCode === group.type_code;
            const label = getTypeLabel(group.type_code);
            const shareLabel = formatSharePercent(
              group.total_rub_cents,
              totalRubCents
            );
            return (
              <path
                key={group.type_code}
                d={path}
                fill={group.color}
                fillRule="evenodd"
                fillOpacity={selected ? 1 : hovered ? 0.94 : 0.78}
                stroke={
                  selected
                    ? "rgba(255,255,255,0.9)"
                    : hovered
                      ? "rgba(255,255,255,0.45)"
                      : group.color
                }
                strokeWidth={selected ? 1.75 : hovered ? 1 : 0.75}
                strokeLinejoin="round"
                className="cursor-pointer outline-none transition-[fill-opacity] duration-150 focus-visible:stroke-white"
                tabIndex={0}
                role="button"
                aria-pressed={selected}
                aria-label={`${label}: ${formatAmount(group.total_rub_cents)} ${baseCurrency}, ${shareLabel} от ${kindGenitiveLabel}`}
                onClick={() => onSelectGroup(group.type_code)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectGroup(group.type_code);
                  }
                }}
                onMouseEnter={() => onHoverGroup(group.type_code)}
                onMouseLeave={() => onHoverGroup(null)}
                onFocus={() => onHoverGroup(group.type_code)}
                onBlur={() => onHoverGroup(null)}
              >
                <title>{`${label}: ${formatAmount(group.total_rub_cents)} ${baseCurrency} (${shareLabel})`}</title>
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

function ItemDetailsRow({
  item,
  groupTotalRubCents,
  sourceItem,
  counterparty,
}: {
  item: CapitalStructureItemOut;
  groupTotalRubCents: number;
  sourceItem: ItemOut | undefined;
  counterparty: CounterpartyOut | null;
}) {
  const FallbackIcon = TYPE_ICON_BY_CODE[item.type_code];
  const valueRubCents = item.value_rub_cents ?? 0;
  const valueCurrencyCents = item.value_currency_cents ?? valueRubCents;
  const currencyCode = item.currency_code ?? "RUB";
  const className =
    "block rounded-[10px] px-4 py-3 text-left transition-[transform,filter] hover:brightness-110 active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50";
  const content = (
    <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
      <div
        className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        {sourceItem ? (
          <AssetItemIcon
            item={sourceItem}
            counterparty={counterparty}
            apiBase={API_BASE}
            size={28}
            className="size-7 rounded-md object-contain"
            fallbackIconColor={ACTIVE_TEXT_DARK}
            alt={item.name}
          />
        ) : FallbackIcon ? (
          <FallbackIcon className="size-5" />
        ) : (
          <span
            className="size-2 rounded-full"
            style={{ backgroundColor: PLACEHOLDER_COLOR_DARK }}
          />
        )}
      </div>
      <div
        className="min-w-0 flex-1 overflow-hidden"
        style={{
          WebkitMaskImage:
            "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
          maskImage:
            "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
        }}
      >
        <span
          className="block overflow-hidden whitespace-nowrap text-base font-medium"
          style={{ color: ACTIVE_TEXT_DARK }}
          title={item.name}
        >
          {item.name}
        </span>
      </div>
      <div
        className="flex min-w-0 shrink flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-base font-medium tabular-nums"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        <span className="whitespace-nowrap">
          {formatAmount(valueCurrencyCents)}
        </span>
        {currencyCode ? (
          <CurrencyChip code={currencyCode} className="shrink-0" />
        ) : null}
        <span
          className={cn(CHIP_SHELL_CLASS, "tabular-nums")}
          style={{
            backgroundColor: "rgba(148, 163, 184, 0.22)",
            color: "rgba(255, 255, 255, 0.75)",
          }}
          title="Доля внутри вида"
        >
          <span
            className="font-semibold"
            style={{ color: "rgba(255, 255, 255, 0.75)" }}
          >
            {formatSharePercent(valueRubCents, groupTotalRubCents)}
          </span>
        </span>
      </div>
    </div>
  );
  if (item.id < 0) {
    return (
      <div className={className} style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
        {content}
      </div>
    );
  }
  return (
    <Link
      href={`/assets/${item.id}`}
      className={className}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      {content}
    </Link>
  );
}

function CapitalStructureSideCard({
  kind,
  side,
  itemsById,
  counterpartiesById,
  selectedTypeCode,
  onSelectTypeCode,
  hideHeading = false,
}: {
  kind: "ASSET" | "LIABILITY";
  side: CapitalStructureOut["assets"];
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  selectedTypeCode: string | null;
  onSelectTypeCode: (typeCode: string | null) => void;
  hideHeading?: boolean;
}) {
  const [hoveredTypeCode, setHoveredTypeCode] = useState<string | null>(null);
  const groups = useMemo(
    () => assignGroupColors(side.groups, kind),
    [kind, side.groups]
  );
  const total = side.total_rub_cents;
  const kindLabel = kind === "ASSET" ? "Активы" : "Обязательства";
  const kindGenitiveLabel = kind === "ASSET" ? "активов" : "обязательств";
  const sideAccent = kind === "ASSET" ? "#4FA8DC" : "#C95B7E";

  const toggleGroup = useCallback(
    (typeCode: string) => {
      onSelectTypeCode(selectedTypeCode === typeCode ? null : typeCode);
    },
    [onSelectTypeCode, selectedTypeCode]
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
            {kindLabel}
          </h2>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col gap-4 @[680px]:flex-row @[680px]:items-start @[680px]:gap-6">
        <div className="flex min-w-0 justify-center @[680px]:w-[260px] @[680px]:shrink-0 @[860px]:w-[300px]">
          <CapitalDonut
            kindLabel={kindLabel}
            kindGenitiveLabel={kindGenitiveLabel}
            totalRubCents={total}
            groups={groups}
            selectedTypeCode={selectedTypeCode}
            hoveredTypeCode={hoveredTypeCode}
            onSelectGroup={toggleGroup}
            onHoverGroup={setHoveredTypeCode}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {groups.length > 0 ? (
            <div
              className="flex min-w-0 flex-col gap-3"
              aria-label={`Виды: ${kindLabel}`}
            >
              {groups.map((group) => (
                <GroupPlate
                  key={group.type_code}
                  kind={kind}
                  kindGenitiveLabel={kindGenitiveLabel}
                  group={group}
                  totalRubCents={total}
                  selected={selectedTypeCode === group.type_code}
                  onToggle={() => toggleGroup(group.type_code)}
                  onHover={setHoveredTypeCode}
                  itemsById={itemsById}
                  counterpartiesById={counterpartiesById}
                />
              ))}
            </div>
          ) : (
            <div className="max-w-sm text-center @[680px]:text-left">
              <p
                className="text-base font-medium leading-5"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {kind === "ASSET"
                  ? "На эту дату активов нет"
                  : "На эту дату обязательств нет"}
              </p>
              <p
                className="mt-1.5 text-sm leading-5"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {kind === "ASSET"
                  ? "Когда появятся активы, здесь появится их структура по видам."
                  : "Когда появятся обязательства, здесь появится их структура по видам."}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function CapitalStructureSkeleton() {
  return (
    <div
      className="flex min-w-0 flex-col gap-4 md:gap-5"
      aria-hidden
    >
      <Skeleton className="h-11 w-full rounded-lg md:hidden" />
      <div className="flex flex-col gap-6">
        {[0, 1].map((sideIndex) => (
          <div
            key={sideIndex}
            className="@container flex min-w-0 flex-col gap-3"
          >
            <Skeleton className="h-5 w-28 rounded-md" />
            <div className="flex min-w-0 flex-col gap-4 @[680px]:flex-row @[680px]:items-start @[680px]:gap-6">
              <div className="flex justify-center @[680px]:w-[260px] @[680px]:shrink-0 @[860px]:w-[300px]">
                <Skeleton className="aspect-square w-[280px] max-w-full rounded-full" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {[0, 1, 2].map((row) => (
                  <Skeleton
                    key={row}
                    className="h-[64px] w-full rounded-lg"
                  />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CapitalStructurePage() {
  const toast = useToast();
  const { data: session } = useSession();
  const { openFilters, isDesktop } = useSidebar();
  const { accountingStartDate } = useAccountingStart();
  const [dateKey, setDateKey] = useState(() => todayDateKey());
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [mobileSide, setMobileSide] = useState<CapitalStructureSide>("ASSET");
  const [items, setItems] = useState<ItemOut[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [snapshotState, setSnapshotState] = useState<{
    key: string;
    data: CapitalStructureOut;
  } | null>(null);
  const [errorState, setErrorState] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [selectedAssetType, setSelectedAssetType] = useState<string | null>(
    null
  );
  const [selectedLiabilityType, setSelectedLiabilityType] = useState<
    string | null
  >(null);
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
    setSelectedAssetType(null);
    setSelectedLiabilityType(null);
  }, []);

  const todayKey = todayDateKey();
  const reportDateLabel = formatFullDateLabel(dateKey);
  const layersKey = `${reportLayers.fact ? 1 : 0}${reportLayers.planned ? 1 : 0}${reportLayers.overdue ? 1 : 0}${reportLayers.budgets ? 1 : 0}`;
  const queryKey = `${dateKey}|${layersKey}`;
  const snapshot = snapshotState?.data ?? null;
  const currentError =
    errorState && errorState.key === queryKey ? errorState.message : null;
  const loading =
    !session || (!currentError && snapshotState?.key !== queryKey);

  const loadReport = useCallback(async () => {
    const [itemsData, counterpartiesData, snapshotData] = await Promise.all([
      fetchItems({ includeClosed: true, includeArchived: true }).catch(
        () => [] as ItemOut[]
      ),
      fetchCounterparties().catch(() => [] as CounterpartyOut[]),
      fetchCapitalStructure(dateKey, reportLayers),
    ]);
    return {
      items: itemsData,
      counterparties: counterpartiesData,
      snapshot: snapshotData,
    };
  }, [dateKey, reportLayers]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    loadReport()
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setCounterparties(result.counterparties);
        setSnapshotState({ key: queryKey, data: result.snapshot });
        setErrorState(null);
      })
      .catch((e: unknown) => {
        if (!active) return;
        const message =
          e instanceof Error && e.message
            ? e.message
            : "Не удалось загрузить структуру капитала.";
        setSnapshotState(null);
        setErrorState({ key: queryKey, message });
        toast.error({ title: "Не удалось построить отчёт", text: message });
      });
    return () => {
      active = false;
    };
  }, [session, loadReport, queryKey, toast]);

  usePullToRefresh(async () => {
    if (!session) return;
    try {
      const result = await loadReport();
      setItems(result.items);
      setCounterparties(result.counterparties);
      setSnapshotState({ key: queryKey, data: result.snapshot });
      setErrorState(null);
    } catch (e: unknown) {
      const message =
        e instanceof Error && e.message
          ? e.message
          : "Не удалось загрузить структуру капитала.";
      setErrorState({ key: queryKey, message });
      toast.error({ title: "Не удалось построить отчёт", text: message });
    }
  });

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const counterpartiesById = useMemo(
    () => new Map(counterparties.map((item) => [item.id, item])),
    [counterparties]
  );

  const isEmpty = Boolean(
    snapshot &&
      snapshot.assets.total_rub_cents <= 0 &&
      snapshot.liabilities.total_rub_cents <= 0
  );
  const dateBeforeAccountingStart = Boolean(
    accountingStartDate && dateKey < accountingStartDate
  );

  const unvaluedWarningKey =
    snapshot && !loading && !currentError && snapshot.unvalued_items.length > 0
      ? `${queryKey}|${snapshot.unvalued_items.length}`
      : null;
  useEffect(() => {
    if (!unvaluedWarningKey || !snapshot) return;
    const count = snapshot.unvalued_items.length;
    toast.warning({
      title: "Часть объектов не оценена",
      text: `Не удалось оценить ${count} ${pluralObjects(count)} на выбранную дату — они не вошли в круги.`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unvaluedWarningKey, toast]);
  const dateChanged = dateKey !== todayKey;
  const hasAnyFilter = dateChanged || reportLayersFilterActive;

  const applyDateKey = useCallback((nextDateKey: string) => {
    if (!nextDateKey) return;
    setDateKey(nextDateKey);
    setSelectedAssetType(null);
    setSelectedLiabilityType(null);
  }, []);

  const resetDate = useCallback(() => {
    applyDateKey(todayDateKey());
  }, [applyDateKey]);

  const resetAllFilters = useCallback(() => {
    applyDateKey(todayDateKey());
    setReportLayers(DEFAULT_REPORT_LAYERS);
  }, [applyDateKey]);

  const quickFilterBar = (
    <SimpleMobileFilterBar
      filtersActive={hasAnyFilter}
      onOpenFilters={openFilters}
    >
      <ReportPeriodChip
        startKey={dateKey}
        endKey={dateKey}
        label={`На ${formatFilterDateChipValue(dateKey)}`}
        active={dateChanged}
        onClick={() => setDateSheetOpen(true)}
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
        title="Дата"
        iconSrc="/images/assistant-prompts/scheduled.png"
        showReset={dateChanged}
        onReset={resetDate}
      >
        <div className="flex flex-wrap gap-2">
          <QuickFilterChip
            label="Сегодня"
            active={!dateChanged}
            onClick={resetDate}
            iconSrc="/images/assistant-prompts/scheduled.png"
          />
          <ReportPeriodChip
            startKey={dateKey}
            endKey={dateKey}
            label={`На ${formatFilterDateChipValue(dateKey)}`}
            active={dateChanged}
            onClick={() => setDateSheetOpen(true)}
            icon={
              <ReportFilterChipIcon src="/images/assistant-prompts/scheduled.png" />
            }
          />
        </div>
      </FilterSectionTitle>

      <FilterSectionTitle
        title="Слои"
        iconSrc="/images/ui/filter.png"
        showReset={reportLayersFilterActive}
        onReset={() => {
          setReportLayers(DEFAULT_REPORT_LAYERS);
          setSelectedAssetType(null);
          setSelectedLiabilityType(null);
        }}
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
    </>
  );

  return (
    <>
      <ReportPage
        report="capital-structure"
        title="Структура капитала"
        description="Активы и обязательства по видам на выбранную дату: доли и чистый капитал"
        filterBar={quickFilterBar}
      >
        {loading ? <CapitalStructureSkeleton /> : null}

        {!loading && currentError ? (
          <ReportPanel>
            <ReportEmptyState
              report="capital-structure"
              title="Отчёт недоступен"
              description="Попробуйте обновить страницу или выбрать другую дату."
            />
          </ReportPanel>
        ) : null}

        {!loading && !currentError && snapshot && isEmpty ? (
          <ReportPanel>
            <ReportEmptyState
              report="capital-structure"
              title="Нет данных на выбранную дату"
              description={
                dateBeforeAccountingStart && accountingStartDate
                  ? `Выбранная дата раньше начала учёта (${formatFullDateLabel(accountingStartDate)}). Выберите другую дату.`
                  : `На ${reportDateLabel} нет активов и обязательств. Выберите другую дату или добавьте активы.`
              }
              action={
                hasAnyFilter ? (
                  <ReportGhostButton
                    onClick={resetAllFilters}
                    className="px-3 text-white/85"
                  >
                    Вернуться к сегодня
                  </ReportGhostButton>
                ) : undefined
              }
            />
          </ReportPanel>
        ) : null}

        {!loading && !currentError && snapshot && !isEmpty ? (
          <div className="flex min-w-0 flex-col gap-4 md:gap-5">
            {!isDesktop ? (
              <div
                className="flex min-w-0 gap-2 rounded-[10px] p-1"
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                role="tablist"
                aria-label="Структура капитала"
              >
                {(["ASSET", "LIABILITY"] as const).map((side) => {
                  const active = mobileSide === side;
                  const sideLabel =
                    side === "ASSET" ? "Активы" : "Обязательства";
                  const sideAccent =
                    side === "ASSET" ? "#4FA8DC" : "#C95B7E";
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
                          ? side === "ASSET"
                            ? ASSET_SECTION_GRADIENT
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
                <CapitalStructureSideCard
                  kind="ASSET"
                  side={snapshot.assets}
                  itemsById={itemsById}
                  counterpartiesById={counterpartiesById}
                  selectedTypeCode={selectedAssetType}
                  onSelectTypeCode={setSelectedAssetType}
                />
                <CapitalStructureSideCard
                  kind="LIABILITY"
                  side={snapshot.liabilities}
                  itemsById={itemsById}
                  counterpartiesById={counterpartiesById}
                  selectedTypeCode={selectedLiabilityType}
                  onSelectTypeCode={setSelectedLiabilityType}
                />
              </div>
            ) : mobileSide === "ASSET" ? (
              <CapitalStructureSideCard
                kind="ASSET"
                side={snapshot.assets}
                itemsById={itemsById}
                counterpartiesById={counterpartiesById}
                selectedTypeCode={selectedAssetType}
                onSelectTypeCode={setSelectedAssetType}
                hideHeading
              />
            ) : (
              <CapitalStructureSideCard
                kind="LIABILITY"
                side={snapshot.liabilities}
                itemsById={itemsById}
                counterpartiesById={counterpartiesById}
                selectedTypeCode={selectedLiabilityType}
                onSelectTypeCode={setSelectedLiabilityType}
                hideHeading
              />
            )}
          </div>
        ) : null}
      </ReportPage>

      <ReportFilterPortal active={hasAnyFilter} onReset={resetAllFilters}>
        {settingsForm}
      </ReportFilterPortal>

      <PeriodRangeSheet
        open={dateSheetOpen}
        onOpenChange={setDateSheetOpen}
        startKey={dateKey}
        endKey={dateKey}
        onApply={(range) => {
          if (range.startKey) applyDateKey(range.startKey);
        }}
        title="На дату"
        selectionMode="single"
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
