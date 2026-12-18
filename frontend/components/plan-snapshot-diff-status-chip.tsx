"use client";

import { SelectionChip } from "@/components/selection-chip";
import {
  BACKGROUND_DT,
  GREEN,
  GREEN_FILL,
  ORANGE,
  ORANGE_FILL,
  RED,
  RED_FILL,
} from "@/lib/colors";
import { cn } from "@/lib/utils";

export type PlanSnapshotDiffStatus = "added" | "removed" | "changed";

/** Стиль статуса диффа: чип как CurrencyChip + мягкая заливка фона строки. */
export const DIFF_STATUS_STYLE: Record<
  PlanSnapshotDiffStatus,
  {
    color: string;
    bg: string;
    chipBg: string;
    label: string;
    ring: string;
  }
> = {
  added: {
    color: GREEN,
    bg: GREEN_FILL,
    chipBg: GREEN,
    label: "Добавлено",
    ring: "ring-2 ring-[rgba(52,211,153,0.55)]",
  },
  removed: {
    color: RED,
    bg: RED_FILL,
    chipBg: RED,
    label: "Удалено",
    ring: "ring-2 ring-[rgba(251,76,79,0.55)]",
  },
  changed: {
    color: ORANGE,
    bg: ORANGE_FILL,
    chipBg: ORANGE,
    label: "Изменено",
    ring: "ring-2 ring-[rgba(255,141,40,0.55)]",
  },
};

type PlanSnapshotDiffStatusChipProps = {
  status: PlanSnapshotDiffStatus;
  className?: string;
};

/** Чип «Добавлено / Изменено / Удалено» — та же геометрия, что у CurrencyChip. */
export function PlanSnapshotDiffStatusChip({
  status,
  className,
}: PlanSnapshotDiffStatusChipProps) {
  const style = DIFF_STATUS_STYLE[status];
  return (
    <SelectionChip
      label={style.label}
      className={cn("shrink-0", className)}
      style={{
        backgroundColor: style.chipBg,
        color: BACKGROUND_DT,
      }}
    />
  );
}
