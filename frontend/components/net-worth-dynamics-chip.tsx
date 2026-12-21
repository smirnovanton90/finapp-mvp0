"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { GREEN, GREEN_FILL, RED, RED_FILL } from "@/lib/colors";
import { cn } from "@/lib/utils";

const CHIP_MONTH_SHORT_RU = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
];

export function formatChangePercent(percent: number | null) {
  if (percent === null) return "-";
  const sign = percent >= 0 ? "+" : "-";
  const formatted = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(percent));
  return `${sign}${formatted}%`;
}

export function formatDynamicsPeriodStart(dateKey: string) {
  const [, month, day] = dateKey.split("-");
  const monthIndex = Number(month) - 1;
  const monthLabel = CHIP_MONTH_SHORT_RU[monthIndex] ?? month;
  return `${Number(day)} ${monthLabel}`;
}

/**
 * Чип динамики чистых активов: процент прироста (зелёный/красный, жирный)
 * и дата начала периода в формате «с 1 янв».
 */
export function NetWorthDynamicsChip({
  label,
  sinceKey,
  percent,
  loading = false,
  className,
}: {
  label: string;
  sinceKey: string;
  percent: number | null;
  loading?: boolean;
  className?: string;
}) {
  const hasValue = !loading && percent !== null;
  const isPositive = hasValue && percent !== null && percent >= 0;
  const sinceLabel = formatDynamicsPeriodStart(sinceKey);
  const text = loading
    ? "…"
    : hasValue
      ? `${formatChangePercent(percent)} с ${sinceLabel}`
      : "—";
  const valueColor = !hasValue
    ? "rgba(255, 255, 255, 0.8)"
    : isPositive
      ? GREEN
      : RED;
  return (
    <span
      className={cn(CHIP_SHELL_CLASS, "tabular-nums", className)}
      style={{
        backgroundColor: hasValue
          ? isPositive
            ? GREEN_FILL
            : RED_FILL
          : "rgba(148, 163, 184, 0.25)",
        color: "rgba(255, 255, 255, 0.75)",
      }}
      title={label}
      aria-label={`${label}: ${text}`}
    >
      {loading ? (
        "…"
      ) : hasValue ? (
        <>
          <span className="font-semibold" style={{ color: valueColor }}>
            {formatChangePercent(percent)}
          </span>
          <span>с {sinceLabel}</span>
        </>
      ) : (
        "—"
      )}
    </span>
  );
}

export type NetWorthDynamicsMetric = {
  label: string;
  sinceKey: string;
  percent: number | null;
  loading?: boolean;
};

const CHIPS_ROW_GAP_PX = 6;

/**
 * Строка «сумма + чипы динамики».
 * Пока сумма и оба чипа помещаются в одну строку — чипы идут рядом.
 * Если не помещаются — чипы выстраиваются друг над другом у правого края.
 */
export function NetWorthDynamicsRow({
  summary,
  summaryClassName,
  summaryStyle,
  metrics,
  groupAriaLabel,
  chipClassName,
  className,
}: {
  summary: ReactNode;
  summaryClassName?: string;
  summaryStyle?: CSSProperties;
  metrics: NetWorthDynamicsMetric[];
  groupAriaLabel?: string;
  chipClassName?: string;
  className?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);

  const measure = useCallback(() => {
    const row = rowRef.current;
    const summaryEl = summaryRef.current;
    const chipsEl = chipsRef.current;
    if (!row || !summaryEl) return;
    const rowWidth = row.clientWidth;
    const chipWidth = Array.from(chipsEl?.children ?? []).reduce(
      (total, child, index) =>
        total +
        (child as HTMLElement).offsetWidth +
        (index > 0 ? CHIPS_ROW_GAP_PX : 0),
      0
    );
    if (chipWidth === 0) {
      setStacked(false);
      return;
    }
    const rowGap = parseFloat(getComputedStyle(row).columnGap || "0") || 0;
    // Ширина самого текста/скелетона, а не flex-контейнера:
    // scrollWidth у не переполненного flex-элемента равен доступной ширине.
    const summaryRange = document.createRange();
    summaryRange.selectNodeContents(summaryEl);
    const summaryWidth = summaryRange.getBoundingClientRect().width;
    setStacked(summaryWidth + rowGap + chipWidth > rowWidth + 0.5);
  }, []);

  useLayoutEffect(() => {
    measure();
  });

  useEffect(() => {
    measure();
    const row = rowRef.current;
    const chips = chipsRef.current;
    const observer = new ResizeObserver(() => measure());
    if (row) observer.observe(row);
    if (chips) observer.observe(chips);
    window.addEventListener("resize", measure);
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    return () => {
      cancelled = true;
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  return (
    <div
      ref={rowRef}
      className={cn(
        "flex items-center justify-between gap-3",
        className
      )}
    >
      <div
        ref={summaryRef}
        className={cn("min-w-0 flex-1", summaryClassName)}
        style={summaryStyle}
      >
        {summary}
      </div>
      {metrics.length > 0 ? (
        <div
          ref={chipsRef}
          className={cn(
            "flex shrink-0 gap-1.5",
            stacked ? "flex-col items-end gap-1" : "flex-row items-center"
          )}
          role="group"
          aria-label={groupAriaLabel}
        >
          {metrics.map((metric, index) => (
            <NetWorthDynamicsChip
              key={`${metric.label}-${index}`}
              label={metric.label}
              sinceKey={metric.sinceKey}
              percent={metric.percent}
              loading={metric.loading}
              className={chipClassName}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
