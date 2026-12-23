/**
 * Учёт открытых плановых операций в прогнозе (FIN-242).
 *
 * Открытый план (PLANNED без REALIZED/SKIPPED) — ещё ожидаемое обязательство:
 * в периоде, содержащем сегодня, и в будущих периодах он учитывается один раз,
 * в прошлые периоды не подмешивается. «Сегодня» — по выбранному поясу
 * отображения (календарные сутки 00:00–24:00).
 */

import { getPeriodKey, type ReportPeriodGranularity } from "@/lib/report-period-utils";

type ForecastTx = {
  transaction_type: string;
  status: string;
};

/** Открытый план: ещё не реализован и не закрыт без платежа. */
export function isOpenPlannedTransaction(tx: ForecastTx): boolean {
  return (
    tx.transaction_type === "PLANNED" &&
    tx.status !== "REALIZED" &&
    tx.status !== "SKIPPED"
  );
}

/**
 * Период графика, в который попадает просроченный открытый план:
 * период, содержащий сегодня; если его нет в графике — первый будущий период;
 * для полностью прошлого графика — null (в прошлые периоды не подмешиваем).
 */
export function resolveOverduePlanForecastPeriodKey(
  chartPeriodKeys: string[],
  todayKey: string,
  granularity: ReportPeriodGranularity
): string | null {
  const todayPeriodKey = getPeriodKey(todayKey, granularity);
  if (chartPeriodKeys.includes(todayPeriodKey)) return todayPeriodKey;
  // Ключи периодов сравниваются лексикографически = хронологически
  // для day / week / month / year.
  return chartPeriodKeys.find((key) => key > todayPeriodKey) ?? null;
}

/**
 * Ключ периода прогнозного графика для открытого плана или null,
 * если в этом графике он не учитывается.
 */
export function resolveOpenPlanForecastPeriodKey(params: {
  planDateKey: string;
  todayKey: string;
  granularity: ReportPeriodGranularity;
  chartPeriodKeys: string[];
}): string | null {
  const { planDateKey, todayKey, granularity, chartPeriodKeys } = params;
  if (!planDateKey) return null;
  if (planDateKey < todayKey) {
    return resolveOverduePlanForecastPeriodKey(
      chartPeriodKeys,
      todayKey,
      granularity
    );
  }
  const periodKey = getPeriodKey(planDateKey, granularity);
  return chartPeriodKeys.includes(periodKey) ? periodKey : null;
}

/**
 * День, к которому относится открытый план в прогнозе остатка:
 * просроченный план уменьшает остаток с сегодняшнего дня, а не задним числом
 * (историческая часть графика остаётся фактической).
 */
export function resolveOpenPlanBalanceDateKey(
  planDateKey: string,
  todayKey: string
): string {
  if (!planDateKey) return planDateKey;
  return planDateKey < todayKey ? todayKey : planDateKey;
}
