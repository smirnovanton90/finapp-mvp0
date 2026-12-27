import type { PlanSnapshotPeriodType } from "@/lib/api";
import { getPeriodKey, parseDateKey, toDateKey } from "@/lib/report-period-utils";

export type PlanFactPeriodSelection = {
  kind: "week" | "month" | "months" | "year";
  startKey: string;
  endKey: string;
  periodType: PlanSnapshotPeriodType;
  periodKey: string;
  snapshotPeriodType: PlanSnapshotPeriodType;
  snapshotPeriodKey: string;
};

export function getMonthRangeFor(date: Date) {
  return {
    startKey: toDateKey(new Date(date.getFullYear(), date.getMonth(), 1)),
    endKey: toDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0)),
  };
}

export function getYearRangeFor(date: Date) {
  const year = date.getFullYear();
  return {
    startKey: `${year}-01-01`,
    endKey: `${year}-12-31`,
  };
}

export function getIsoWeekRangeFor(date: Date) {
  const offset = (date.getDay() + 6) % 7;
  const monday = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - offset
  );
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6
  );
  return { startKey: toDateKey(monday), endKey: toDateKey(sunday) };
}

/**
 * Ограничение периода план-факта: только полная неделя (пн–вс),
 * один полный месяц, несколько полных месяцев или полный год.
 */
export function resolvePlanFactPeriod(
  startKey: string,
  endKey: string
): PlanFactPeriodSelection | null {
  if (!startKey || !endKey) return null;
  const [rawStart, rawEnd] =
    startKey <= endKey ? [startKey, endKey] : [endKey, startKey];
  const startDate = parseDateKey(rawStart);
  const endDate = parseDateKey(rawEnd);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return null;
  }

  const startMonthKey = toDateKey(
    new Date(startDate.getFullYear(), startDate.getMonth(), 1)
  );
  const endMonthEndKey = toDateKey(
    new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0)
  );
  if (rawStart === startMonthKey && rawEnd === endMonthEndKey) {
    const startMonth = rawStart.slice(0, 7);
    const endMonth = rawEnd.slice(0, 7);
    if (startMonth === endMonth) {
      return {
        kind: "month",
        startKey: rawStart,
        endKey: rawEnd,
        periodType: "MONTHLY",
        periodKey: startMonth,
        snapshotPeriodType: "MONTHLY",
        snapshotPeriodKey: startMonth,
      };
    }
    if (
      startDate.getMonth() === 0 &&
      endDate.getMonth() === 11 &&
      startDate.getFullYear() === endDate.getFullYear()
    ) {
      const year = String(startDate.getFullYear());
      return {
        kind: "year",
        startKey: rawStart,
        endKey: rawEnd,
        periodType: "YEARLY",
        periodKey: year,
        snapshotPeriodType: "YEARLY",
        snapshotPeriodKey: year,
      };
    }
    return {
      kind: "months",
      startKey: rawStart,
      endKey: rawEnd,
      periodType: "MONTHLY",
      periodKey: `${startMonth}..${endMonth}`,
      snapshotPeriodType: "MONTHLY",
      snapshotPeriodKey: startMonth,
    };
  }

  if (startDate.getDay() === 1 && endDate.getDay() === 0) {
    const diffDays = Math.round(
      (Date.UTC(
        endDate.getFullYear(),
        endDate.getMonth(),
        endDate.getDate()
      ) -
        Date.UTC(
          startDate.getFullYear(),
          startDate.getMonth(),
          startDate.getDate()
        )) /
        86400000
    );
    const weekKey = getPeriodKey(rawStart, "week");
    if (diffDays === 6 && getPeriodKey(rawEnd, "week") === weekKey) {
      return {
        kind: "week",
        startKey: rawStart,
        endKey: rawEnd,
        periodType: "WEEKLY",
        periodKey: weekKey,
        snapshotPeriodType: "WEEKLY",
        snapshotPeriodKey: weekKey,
      };
    }
  }

  return null;
}

export function normalizePlanFactRange(
  range: { startKey: string; endKey: string },
  today: Date = new Date()
): PlanFactPeriodSelection | null {
  if (!range.startKey) return null;
  const endKey = range.endKey || range.startKey;
  let resolved = resolvePlanFactPeriod(range.startKey, endKey);
  if (!resolved) {
    const fallbackMonth = getMonthRangeFor(parseDateKey(range.startKey));
    resolved = resolvePlanFactPeriod(fallbackMonth.startKey, fallbackMonth.endKey);
  }
  if (!resolved) return null;
  if (resolved.startKey > toDateKey(today)) {
    if (resolved.kind === "week") {
      const currentWeek = getIsoWeekRangeFor(today);
      resolved = resolvePlanFactPeriod(currentWeek.startKey, currentWeek.endKey);
    } else if (resolved.kind === "year") {
      const year = String(today.getFullYear());
      resolved = resolvePlanFactPeriod(`${year}-01-01`, `${year}-12-31`);
    } else {
      const currentMonth = getMonthRangeFor(today);
      resolved = resolvePlanFactPeriod(
        currentMonth.startKey,
        currentMonth.endKey
      );
    }
  }
  return resolved;
}
