"use client";

import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { FilterResetButton } from "@/components/filter-reset-button";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { usePullToRefreshScrollTarget } from "@/components/mobile-pull-to-refresh";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { formatFilterDateChipLabel } from "@/lib/date-chip-label";
import { REPORT_ICON_PATHS, type ReportId } from "@/lib/report-registry";
import { cn } from "@/lib/utils";

/** Ширина контента отчётов на десктопе — как у ИИ-чата (не расширяется). */
export const REPORT_CONTENT_WIDTH_CLASS =
  "w-full max-w-[900px] mx-auto transition-[max-width] duration-300 ease-out";

export const REPORT_MUTED = PLACEHOLDER_COLOR_DARK;
export const REPORT_TEXT = ACTIVE_TEXT_DARK;
export const REPORT_CARD_BG = ACCENT_FILL_LIGHT_SOLID;
export const REPORT_TABLE_HEADER_BG = "#0F1026";

/** 3D-иконка для чипа быстрых фильтров — та же, что у раздела в панели фильтров. */
export function ReportFilterChipIcon({ src }: { src: string }) {
  return (
    <Image
      src={src}
      alt=""
      width={16}
      height={16}
      unoptimized
      draggable={false}
      className="size-4 object-contain"
    />
  );
}

/** Короткая подпись периода для чипа — как в фильтре транзакций. */
export function formatReportPeriodChipLabel(
  startKey: string,
  endKey: string
): string {
  return formatFilterDateChipLabel(startKey, endKey);
}

/** Короткий диапазон дат: 01.12.25 – 31.12.25 */
export function formatReportPeriodShort(startKey: string, endKey: string): string {
  const fmt = (key: string) => {
    const [y, m, d] = key.split("-");
    if (!y || !m || !d) return key;
    return `${d}.${m}.${y.slice(2)}`;
  };
  if (!startKey && !endKey) return "";
  if (startKey === endKey || !endKey) return fmt(startKey);
  return `${fmt(startKey)} – ${fmt(endKey)}`;
}

export function ReportIconBadge({
  report,
  size = 56,
  className,
  style,
}: {
  report: ReportId;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{
        width: size,
        height: size,
        ...style,
      }}
    >
      <img
        src={REPORT_ICON_PATHS[report]}
        alt=""
        width={size}
        height={size}
        draggable={false}
        className="h-full w-full object-contain select-none"
      />
    </span>
  );
}

/** Высота градиента исчезновения у краёв прокручиваемой области (как в ИИ-чате). */
const REPORT_SCROLL_FADE_PX = 28;
const REPORT_SCROLL_FADE_STYLE: CSSProperties = {
  WebkitMaskImage: `linear-gradient(to bottom, transparent 0%, #000 ${REPORT_SCROLL_FADE_PX}px, #000 calc(100% - ${REPORT_SCROLL_FADE_PX}px), transparent 100%)`,
  maskImage: `linear-gradient(to bottom, transparent 0%, #000 ${REPORT_SCROLL_FADE_PX}px, #000 calc(100% - ${REPORT_SCROLL_FADE_PX}px), transparent 100%)`,
};

/**
 * Прокручиваемая область страниц отчётов: шапка профиля остаётся над скроллом,
 * контент плавно исчезает у верхнего и нижнего края (как лента ИИ-чата).
 */
export function ReportScrollArea({
  header,
  children,
  className,
}: {
  header?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { isDesktop } = useSidebar();
  const scrollRef = usePullToRefreshScrollTarget<HTMLDivElement>();

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {header ? (
        <div className={cn(REPORT_CONTENT_WIDTH_CLASS, "shrink-0")}>{header}</div>
      ) : null}
      <div
        ref={scrollRef}
        data-app-scroll-container
        className={cn(
          "scrollbar-app min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-none px-4 pt-7 md:px-0",
          className
        )}
        style={{
          ...REPORT_SCROLL_FADE_STYLE,
          paddingBottom: isDesktop
            ? 32
            : "calc(7.25rem + env(safe-area-inset-bottom, 0px))",
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Общая оболочка страницы отчёта: шапка профиля как на остальных экранах
 * и прокручиваемая контентная колонка с градиентом исчезновения.
 */
export function ReportPage({
  title,
  description,
  filterBar,
  children,
}: {
  report: ReportId;
  title: string;
  description: string;
  /** Быстрые фильтры/переключатели отчёта (открывают панель фильтров). */
  filterBar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ReportScrollArea
      header={
        <MobileProfileHeader
          showSearch={false}
          className="mx-0 bg-transparent"
        />
      }
    >
      <main className={cn(REPORT_CONTENT_WIDTH_CLASS, "flex min-w-0 flex-col")}>
        <h1 className="sr-only">{title}</h1>
        <p className="sr-only">{description}</p>
        {filterBar ? <div className="mb-6 min-w-0">{filterBar}</div> : null}
        <div className="flex min-w-0 flex-col gap-4 md:gap-5">{children}</div>
      </main>
    </ReportScrollArea>
  );
}

/** Открыть панель фильтров отчёта: сайдбар на десктопе (если свёрнута) или шторка на мобилке. */
export function useOpenReportFilters() {
  const { isDesktop, isFilterPanelCollapsed, toggleFilterPanel, openFilters } =
    useSidebar();
  return useCallback(() => {
    if (isDesktop) {
      if (isFilterPanelCollapsed) toggleFilterPanel();
      return;
    }
    openFilters();
  }, [isDesktop, isFilterPanelCollapsed, toggleFilterPanel, openFilters]);
}

/**
 * Панель фильтров отчёта в той же механике, что на страницах активов/транзакций:
 * на десктопе — в панели фильтров сайдбара, на мобилке — в шторке фильтров.
 */
const emptySubscribe = () => () => {};

export function ReportFilterPortal({
  active,
  onReset,
  children,
}: {
  active: boolean;
  onReset: () => void;
  children: ReactNode;
}) {
  const { isDesktop, filtersSlotId, setMobileFiltersOnReset } = useSidebar();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  useEffect(() => {
    if (isDesktop || !active) {
      setMobileFiltersOnReset(null);
      return;
    }
    setMobileFiltersOnReset(onReset);
    return () => setMobileFiltersOnReset(null);
  }, [isDesktop, active, onReset, setMobileFiltersOnReset]);

  if (!mounted || typeof document === "undefined") return null;
  const el = document.getElementById(filtersSlotId);
  if (!el) return null;
  return createPortal(
    <div className="flex min-h-0 flex-col gap-3">
      {isDesktop && active ? <FilterResetButton onClick={onReset} /> : null}
      <div className="space-y-7 pb-4">{children}</div>
    </div>,
    el
  );
}

/** Карточка-панель отчёта. */
export function ReportPanel({
  children,
  className,
  style,
  padded = false,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  padded?: boolean;
}) {
  return (
    <section
      className={cn(
        "relative min-w-0 overflow-hidden rounded-[10px]",
        padded && "p-4 sm:p-6",
        className
      )}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID, ...style }}
    >
      {children}
    </section>
  );
}

/** Чип выбора периода для полосы быстрых фильтров отчёта — как в фильтре транзакций. */
export function ReportPeriodChip({
  startKey,
  endKey,
  label,
  active = false,
  onClick,
  icon,
}: {
  startKey?: string;
  endKey?: string;
  label?: string;
  active?: boolean;
  onClick: () => void;
  icon?: ReactNode;
}) {
  const text =
    label ||
    formatReportPeriodChipLabel(startKey ?? "", endKey ?? "");
  return (
    <QuickFilterChip
      label={text}
      active={active}
      showChevron
      onClick={onClick}
      ariaLabel="Фильтр по датам"
      icon={icon}
    />
  );
}

export function ReportGroupLabel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn("block text-sm font-medium leading-5", className)}
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      {children}
    </span>
  );
}

export function ReportTypeBadge({
  children,
  tone = "default",
  className,
}: {
  children: ReactNode;
  tone?: "default" | "income" | "expense" | "accent";
  className?: string;
}) {
  const toneStyle =
    tone === "income"
      ? { backgroundColor: "rgba(52,211,153,0.14)", color: GREEN }
      : tone === "expense"
        ? { backgroundColor: "rgba(251,76,79,0.14)", color: RED }
        : tone === "accent"
          ? { backgroundColor: "rgba(127,92,255,0.18)", color: "#B7A8FF" }
          : { backgroundColor: "rgba(255,255,255,0.07)", color: ACTIVE_TEXT_DARK };
  return (
    <span
      className={cn(
        "inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-xs font-medium tabular-nums",
        className
      )}
      style={toneStyle}
    >
      {children}
    </span>
  );
}

/** Заголовок чтения графика (как на графике стоимости актива). */
export function ReportChartReadout({
  dateLabel,
  sublabel,
  right,
}: {
  dateLabel: string;
  sublabel?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div
      className="mb-2 flex min-h-[44px] min-w-0 items-start justify-between gap-3"
      aria-live="polite"
    >
      <div className="min-w-0">
        <div
          className="truncate text-base font-medium leading-6"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {dateLabel}
        </div>
        {sublabel ? (
          <div
            className="mt-0.5 truncate text-sm leading-5"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {sublabel}
          </div>
        ) : null}
      </div>
      {right ? (
        <div
          className="min-w-0 shrink-0 text-right text-base font-semibold leading-6 tabular-nums"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {right}
        </div>
      ) : null}
    </div>
  );
}

export function ReportChartLegend({
  items,
  className,
}: {
  items: { label: string; color: string; dashed?: boolean }[];
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5", className)}
    >
      {items.map((item) => (
        <span
          key={item.label}
          className="inline-flex items-center gap-1.5 text-sm leading-5"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {item.dashed ? (
            <span
              aria-hidden
              className="inline-block h-0 w-4 border-t-2 border-dashed"
              style={{ borderColor: item.color }}
            />
          ) : (
            <span
              aria-hidden
              className="inline-block h-3.5 w-1 rounded-full"
              style={{ backgroundColor: item.color }}
            />
          )}
          {item.label}
        </span>
      ))}
    </div>
  );
}

export function ReportChartHint({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn("mt-1.5 text-sm leading-5", className)}
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      {children}
    </p>
  );
}

/** Компактное пустое состояние внутри панели отчёта. */
export function ReportEmptyState({
  report,
  title,
  description,
  action,
  className,
}: {
  report?: ReportId;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-5 py-10 text-center sm:py-12",
        className
      )}
    >
      {report ? <ReportIconBadge report={report} size={56} /> : null}
      <div className="max-w-md">
        <p
          className="text-base font-medium leading-6 sm:text-lg"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {title}
        </p>
        {description ? (
          <p
            className="mt-2 text-sm leading-5 sm:text-base sm:leading-6"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

/** Метрика-плитка для сводок отчёта. */
export function ReportStatTile({
  label,
  value,
  tone = "default",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  tone?: "default" | "income" | "expense" | "accent";
  className?: string;
}) {
  const valueColor =
    tone === "income"
      ? GREEN
      : tone === "expense"
        ? RED
        : tone === "accent"
          ? "#B7A8FF"
          : ACTIVE_TEXT_DARK;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1 rounded-[9px] px-3 py-2",
        className
      )}
      style={{ backgroundColor: BACKGROUND_DT }}
    >
      <span
        className="truncate text-xs font-medium leading-4 sm:text-sm"
        style={{ color: PLACEHOLDER_COLOR_DARK }}
      >
        {label}
      </span>
      <span
        className="min-w-0 break-words text-base font-medium leading-5 tabular-nums"
        style={{ color: valueColor }}
      >
        {value}
      </span>
    </div>
  );
}

/** Текстовая кнопка/ссылка отчёта. */
export function ReportGhostButton({
  children,
  onClick,
  className,
  ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[9px] px-3 text-sm font-medium transition-colors hover:bg-white/10 active:scale-95",
        className
      )}
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      {children}
    </button>
  );
}

/** Скелетон графика. */
export function ReportChartSkeleton({
  className,
  heightClass = "h-[260px] sm:h-[340px]",
}: {
  className?: string;
  heightClass?: string;
}) {
  return (
    <div
      className={cn("relative w-full min-w-0 animate-pulse rounded-lg", heightClass, className)}
      aria-hidden
      style={{ backgroundColor: "rgba(255,255,255,0.05)" }}
    >
      <div className="absolute inset-x-4 bottom-7 top-10 flex items-end gap-2">
        {[42, 64, 36, 78, 54, 86, 48, 70, 58, 92, 62, 76].map((h, i) => (
          <div
            key={i}
            className="flex-1 rounded-t-[4px]"
            style={{ height: `${h}%`, backgroundColor: "rgba(255,255,255,0.07)" }}
          />
        ))}
      </div>
      <div className="absolute inset-x-4 bottom-3 flex justify-between">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-2 w-10 rounded"
            style={{ backgroundColor: "rgba(255,255,255,0.08)" }}
          />
        ))}
      </div>
    </div>
  );
}

export const REPORT_ACCENT = ACCENT;
