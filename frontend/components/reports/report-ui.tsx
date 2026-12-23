"use client";

import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { FilterResetButton } from "@/components/filter-reset-button";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import { REPORT_ICON_PATHS, type ReportId } from "@/lib/report-registry";
import { cn } from "@/lib/utils";

export const REPORT_MUTED = PLACEHOLDER_COLOR_DARK;
export const REPORT_TEXT = ACTIVE_TEXT_DARK;
export const REPORT_CARD_BG = MODAL_BG;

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

/**
 * Общая оболочка страницы отчёта: мобильная шапка профиля, заголовок с 3D-иконкой
 * и контентная колонка. Внутренние отступы mobile задаёт layout приложения.
 */
export function ReportPage({
  report,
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
  const { isDesktop } = useSidebar();

  return (
    <main
      className={cn(
        CONTENT_WIDTH_CLASS,
        "flex min-w-0 flex-col md:min-h-0 md:pb-8 md:pt-2"
      )}
    >
      {isDesktop ? (
        <header className="mb-5 flex items-start gap-4">
          <Link
            href="/reports"
            aria-label="Ко всем отчётам"
            className="mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF]/70"
            style={{ backgroundColor: "rgba(255,255,255,0.06)" }}
          >
            <ChevronLeft className="size-5" strokeWidth={1.5} />
          </Link>
          <div className="flex min-w-0 items-center gap-4">
            <ReportIconBadge report={report} size={56} />
            <div className="min-w-0">
              <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.01em] text-white/95">
                {title}
              </h1>
              <p
                className="mt-1.5 max-w-[62ch] text-sm leading-snug"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {description}
              </p>
            </div>
          </div>
        </header>
      ) : (
        <>
          <MobileProfileHeader showSearch={false} />
          <header className="flex flex-col gap-3 pb-1 pt-2">
            <Link
              href="/reports"
              className="inline-flex h-9 w-fit items-center gap-1 rounded-[10px] pl-1.5 pr-3 text-sm font-medium text-white/75 transition-colors active:scale-95"
              style={{ backgroundColor: "rgba(255,255,255,0.06)" }}
            >
              <ChevronLeft className="size-4" strokeWidth={1.5} />
              Отчёты
            </Link>
            <div className="flex items-start gap-3">
              <ReportIconBadge report={report} size={48} />
              <div className="min-w-0">
                <h1 className="text-[20px] font-semibold leading-tight text-white/95">
                  {title}
                </h1>
                <p
                  className="mt-1 text-[13px] leading-snug"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {description}
                </p>
              </div>
            </div>
          </header>
        </>
      )}
      {filterBar ? <div className="mb-2 min-w-0">{filterBar}</div> : null}
      <div className="flex min-w-0 flex-col gap-4 md:gap-5">{children}</div>
    </main>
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
      style={{ backgroundColor: MODAL_BG, ...style }}
    >
      {children}
    </section>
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
      className={cn("block text-xs font-medium leading-4", className)}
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
        "inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-[11px] font-medium tabular-nums",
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
          className="truncate text-sm leading-5"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {dateLabel}
        </div>
        {sublabel ? (
          <div
            className="mt-0.5 truncate text-xs leading-4"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {sublabel}
          </div>
        ) : null}
      </div>
      {right ? (
        <div
          className="min-w-0 shrink-0 text-right text-sm leading-5 tabular-nums"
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
          className="inline-flex items-center gap-1.5 text-xs leading-4"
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
              className="inline-block size-2 rounded-full"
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
      className={cn("mt-1 text-xs leading-4", className)}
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
          className="text-[15px] font-medium leading-snug"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {title}
        </p>
        {description ? (
          <p
            className="mt-1.5 text-sm leading-snug"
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
        className="truncate text-[11px] font-medium leading-4"
        style={{ color: PLACEHOLDER_COLOR_DARK }}
      >
        {label}
      </span>
      <span
        className="min-w-0 break-words text-sm font-medium leading-5 tabular-nums"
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
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-xs font-medium transition-colors hover:bg-white/10 active:scale-95",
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
