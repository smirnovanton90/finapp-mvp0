"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import {
  getMobileSearchFieldStyle,
  MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
} from "@/components/mobile-search-field";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import type { PlanSnapshotPeriodType } from "@/lib/api";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { REPORT_SETTINGS_PANEL_STYLE } from "@/lib/gradients";
import {
  formatPeriodLabel,
  periodBoundsFromKey,
  periodKeyFromDate,
  shiftPeriodKey,
} from "@/lib/plan-snapshot-summary";
import { cn } from "@/lib/utils";

const PERIOD_OPTIONS: { value: PlanSnapshotPeriodType; label: string }[] = [
  { value: "WEEKLY", label: "Неделя" },
  { value: "MONTHLY", label: "Месяц" },
  { value: "YEARLY", label: "Год" },
];

type PlanSnapshotPeriodFilterProps = {
  periodType: PlanSnapshotPeriodType;
  periodKey: string;
  onPeriodTypeChange: (next: PlanSnapshotPeriodType) => void;
  onPeriodKeyChange: (next: string) => void;
};

/** Фильтр «Просмотр периода»: неделя / месяц / год + стрелки. */
export function PlanSnapshotPeriodFilter({
  periodType,
  periodKey,
  onPeriodTypeChange,
  onPeriodKeyChange,
}: PlanSnapshotPeriodFilterProps) {
  const handlePeriodTypeChange = (next: PlanSnapshotPeriodType) => {
    const { start } = periodBoundsFromKey(periodType, periodKey);
    onPeriodTypeChange(next);
    onPeriodKeyChange(periodKeyFromDate(start, next));
  };

  const shiftPeriod = (delta: number) => {
    onPeriodKeyChange(shiftPeriodKey(periodType, periodKey, delta));
  };

  const periodLabelText = formatPeriodLabel(periodType, periodKey);

  return (
    <section
      className="relative w-full overflow-hidden rounded-lg outline-none"
      style={REPORT_SETTINGS_PANEL_STYLE}
    >
      <div className="flex flex-col gap-3 px-4 py-4">
        <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Просмотр периода
        </h2>

        <div className="flex flex-wrap gap-2">
          {PERIOD_OPTIONS.map((option) => (
            <QuickFilterChip
              key={option.value}
              label={option.label}
              active={periodType === option.value}
              onClick={() => handlePeriodTypeChange(option.value)}
              iconSrc="/images/ui/calendar.png"
            />
          ))}
        </div>

        <div
          className={cn(
            "flex w-full items-center gap-1 rounded-[9px] px-1",
            MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS
          )}
          style={getMobileSearchFieldStyle(false, true)}
        >
          <button
            type="button"
            onClick={() => shiftPeriod(-1)}
            className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10"
            aria-label="Предыдущий период"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
          </button>
          <div
            className="min-w-0 flex-1 truncate px-1 text-center text-base font-normal"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {periodLabelText}
          </div>
          <button
            type="button"
            onClick={() => shiftPeriod(1)}
            className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10"
            aria-label="Следующий период"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </section>
  );
}
