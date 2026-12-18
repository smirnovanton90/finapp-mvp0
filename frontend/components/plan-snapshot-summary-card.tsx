"use client";

import { PlanSnapshotPeriodFilter } from "@/components/plan-snapshot-period-filter";
import type { PlanSnapshotPeriodType } from "@/lib/api";

type PlanSnapshotSummaryCardProps = {
  periodType: PlanSnapshotPeriodType;
  periodKey: string;
  onPeriodTypeChange: (next: PlanSnapshotPeriodType) => void;
  onPeriodKeyChange: (next: string) => void;
};

/** Карточка просмотра периода на деталке среза (общий фильтр). */
export function PlanSnapshotSummaryCard({
  periodType,
  periodKey,
  onPeriodTypeChange,
  onPeriodKeyChange,
}: PlanSnapshotSummaryCardProps) {
  return (
    <PlanSnapshotPeriodFilter
      periodType={periodType}
      periodKey={periodKey}
      onPeriodTypeChange={onPeriodTypeChange}
      onPeriodKeyChange={onPeriodKeyChange}
    />
  );
}
