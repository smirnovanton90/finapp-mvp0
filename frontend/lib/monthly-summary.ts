import type {
  MonthlySummaryBudgetOut,
  MonthlySummaryCategoryChangeOut,
  MonthlySummaryOut,
} from "@/lib/api";
import {
  buildCashflowTransactionsHref,
  type CashflowTransactionsHrefParams,
} from "@/lib/cashflow-buckets";
import { formatAmount } from "@/lib/item-utils";

const MONTH_NAMES_RU = [
  "январь",
  "февраль",
  "март",
  "апрель",
  "май",
  "июнь",
  "июль",
  "август",
  "сентябрь",
  "октябрь",
  "ноябрь",
  "декабрь",
];

export function parseMonthKey(monthKey: string): {
  year: number;
  month: number;
} | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || month < 1 || month > 12) return null;
  return { year, month };
}

export function previousMonthKey(monthKey: string): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  const year = parsed.month === 1 ? parsed.year - 1 : parsed.year;
  const month = parsed.month === 1 ? 12 : parsed.month - 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function buildFallbackClosedMonths(
  todayKey: string,
  count = 24
): { month: string; label: string }[] {
  const parsed = parseMonthKey(todayKey.slice(0, 7));
  if (!parsed) return [];
  let year = parsed.year;
  let month = parsed.month - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  const options: { month: string; label: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    options.push({ month: key, label: formatMonthLabelRu(key) });
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
  }
  return options;
}

export function formatMonthLabelRu(monthKey: string): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  const name = MONTH_NAMES_RU[parsed.month - 1] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${parsed.year}`;
}

export function formatMonthGenitiveRu(monthKey: string): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  const name = MONTH_NAMES_RU[parsed.month - 1] ?? "";
  const genitiveNames = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
  ];
  return `${genitiveNames[parsed.month - 1] ?? name} ${parsed.year}`;
}

export function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!year || !month || !day) return dateKey;
  const date = new Date(year, month - 1, day + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatSignedAmount(valueInCents: number): string {
  if (valueInCents === 0) return formatAmount(0);
  const abs = formatAmount(Math.abs(valueInCents));
  return valueInCents > 0 ? `+${abs}` : `−${abs}`;
}

export function formatSignedMoney(valueInCents: number): string {
  return `${formatSignedAmount(valueInCents)} ₽`;
}

export function formatSavingsRate(percent: number | null): string | null {
  if (percent === null || !Number.isFinite(percent)) return null;
  const formatted = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(percent);
  return `${formatted}%`;
}

export function formatShortDateRu(dateKey: string): string {
  const [year, month, day] = dateKey.split("-");
  if (!year || !month || !day) return dateKey;
  return `${day}.${month}.${year}`;
}

export function formatComparisonRangeRu(summary: MonthlySummaryOut): string {
  if (!summary.comparison_is_partial) {
    const label = formatMonthLabelRu(summary.comparison_month);
    return `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  }
  const start = summary.comparison_start_date;
  const end = summary.comparison_end_date;
  const [, sm, sd] = start.split("-");
  const [, em, ed] = end.split("-");
  const monthLabel = formatMonthGenitiveRu(summary.comparison_month);
  if (!sm || !sd || !em || !ed) return monthLabel;
  if (start === end) return `${Number(sd)} ${monthLabel}`;
  if (sm === em) {
    return `${Number(sd)}–${Number(ed)} ${monthLabel}`;
  }
  return `${Number(sd)}.${sm} – ${Number(ed)}.${em} ${monthLabel.split(" ")[1] ?? ""}`.trim();
}

function actualTransactionsHref(
  direction: "INCOME" | "EXPENSE",
  summary: MonthlySummaryOut,
  filters?: Pick<
    CashflowTransactionsHrefParams,
    "categoryId" | "uncategorized"
  >
) {
  return buildCashflowTransactionsHref({
    direction,
    bucket: "actual",
    periodStartKey: summary.start_date,
    periodEndKey: summary.end_date,
    ...(filters ?? {}),
  });
}

export function buildMonthlySummaryLinks(summary: MonthlySummaryOut) {
  const openingDate = shiftDateKey(summary.start_date, -1);
  return {
    income: actualTransactionsHref("INCOME", summary),
    expense: actualTransactionsHref("EXPENSE", summary),
    savings: `/reports/income-expense-structure?date_from=${summary.start_date}&date_to=${summary.end_date}`,
    netWorth: `/reports/capital-change-factors?date_from=${openingDate}&date_to=${summary.end_date}`,
    openingNetWorth: `/reports/capital-structure?date=${openingDate}`,
    closingNetWorth: `/reports/capital-structure?date=${summary.end_date}`,
    cashflow: `/reports/cashflow-sankey?date_from=${summary.start_date}&date_to=${summary.end_date}`,
    largestPurchase: summary.largest_purchase
      ? `/transactions/${summary.largest_purchase.transaction_id}`
      : null,
    budgetsHome: "/budgets",
  };
}

export function categoryChangeHref(
  summary: MonthlySummaryOut,
  change: MonthlySummaryCategoryChangeOut
): string {
  return actualTransactionsHref(change.direction, summary, {
    ...(change.category_id == null
      ? { uncategorized: true }
      : { categoryId: change.category_id }),
  });
}

export function budgetDetailHref(
  summary: MonthlySummaryOut,
  budget: MonthlySummaryBudgetOut
): string {
  return actualTransactionsHref(budget.direction, summary, {
    categoryId: budget.category_id,
  });
}
