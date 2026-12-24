import type { CapitalChangeFactorsOut } from "@/lib/api";

export const CAPITAL_CHANGE_FACTOR_COLORS: Record<string, string> = {
  opening: "#7F5CFF",
  closing: "#6C5DD7",
  income: "#34D399",
  expenses: "#FB4C4F",
  debt_interest: "#F08A5D",
  coupons: "#2FC7A3",
  dividends: "#4FA8DC",
  market_revaluation: "#A79AFF",
  currency_revaluation: "#F2B84B",
  adjustments: "#B06AB3",
  transfers: "#5B8DEF",
  accounting_composition: "#4FA8DC",
  unexplained: "#FF8D28",
};

export const CAPITAL_CHANGE_FACTOR_SHORT_LINES: Record<
  string,
  [string] | [string, string]
> = {
  opening: ["Начало"],
  closing: ["Итог"],
  income: ["Доходы"],
  expenses: ["Расходы"],
  debt_interest: ["Проценты", "по долгам"],
  coupons: ["Купоны"],
  dividends: ["Дивиденды"],
  market_revaluation: ["Рыночная", "переоценка"],
  currency_revaluation: ["Валютная", "переоценка"],
  adjustments: ["Корректировки"],
  transfers: ["Переводы"],
  accounting_composition: ["Состав", "учёта"],
  unexplained: ["Необъяснено"],
};

export function formatCompactRubCents(valueInCents: number) {
  const rub = Math.abs(valueInCents) / 100;
  const compact = (value: number, maximumFractionDigits: number) =>
    new Intl.NumberFormat("ru-RU", {
      maximumFractionDigits,
    }).format(value);
  const sign = valueInCents < 0 ? "−" : "";
  if (rub >= 1_000_000_000) {
    return `${sign}${compact(rub / 1_000_000_000, 1)} млрд`;
  }
  if (rub >= 1_000_000) {
    return `${sign}${compact(rub / 1_000_000, 1)} млн`;
  }
  if (rub >= 100_000) {
    return `${sign}${compact(rub / 1_000, 0)} тыс`;
  }
  return `${sign}${compact(rub, 0)}`;
}

export function formatSignedRubCents(
  valueInCents: number,
  formatter: (value: number) => string
) {
  if (valueInCents === 0) return formatter(0);
  const abs = formatter(Math.abs(valueInCents));
  return valueInCents > 0 ? `+${abs}` : `−${abs}`;
}

export function formatReportDateRu(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!year || !month || !day) return dateKey;
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      year: "numeric",
    })
    .replace(/\s*г\.?\s*$/i, "");
}

export function formatShortDateRu(dateKey: string) {
  const [year, month, day] = dateKey.split("-");
  if (!year || !month || !day) return dateKey;
  return `${day}.${month}.${year.slice(2)}`;
}

export function getNonZeroFactors(report: CapitalChangeFactorsOut) {
  return report.factors.filter(
    (factor) =>
      factor.amount_rub_cents !== 0 || factor.objects.length > 0
  );
}

export function getVisibleFactorCards(report: CapitalChangeFactorsOut) {
  return report.factors.filter(
    (factor) =>
      factor.amount_rub_cents !== 0 || factor.objects.length > 0
  );
}
