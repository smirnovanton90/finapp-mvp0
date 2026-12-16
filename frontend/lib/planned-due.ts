import { transactionDateKey } from "@/lib/timezone";

export type PlannedDueFilter = "overdue" | "not_overdue";

type PlannedDueTx = {
  transaction_type: string;
  status: string;
  is_split_parent?: boolean;
  realizing_actual_id?: number | null;
  transaction_date: string;
  timezone?: string | null;
};

/** Открытая плановая операция: просрочена или ещё впереди (включая сегодня). */
export function plannedDueBucket(
  tx: PlannedDueTx,
  todayKey: string,
  displayTimezone?: string | null
): "overdue" | "upcoming" | null {
  if (tx.is_split_parent) return null;
  if (tx.transaction_type !== "PLANNED") return null;
  if (
    tx.status === "REALIZED" ||
    tx.status === "SKIPPED" ||
    tx.realizing_actual_id != null
  ) {
    return null;
  }
  const dateKey = transactionDateKey(tx.transaction_date, tx.timezone, displayTimezone);
  if (!dateKey) return null;
  return dateKey < todayKey ? "overdue" : "upcoming";
}
