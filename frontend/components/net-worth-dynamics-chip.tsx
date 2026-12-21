"use client";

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
