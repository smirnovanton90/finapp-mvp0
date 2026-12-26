import type { FxRateOut } from "@/lib/api";

export type RatesByDate = Record<string, FxRateOut[]>;

export function normalizeCurrencyCode(
  code: string | null | undefined,
  fallback = "RUB"
): string {
  const normalized = (code || "").trim().toUpperCase();
  return normalized.length === 3 ? normalized : fallback;
}

export type RateLookup = (currencyCode: string) => number | null | undefined;

/**
 * Пересчёт суммы между валютами через курс к рублю (RUB за 1 единицу).
 * Суммы — в минорных единицах (копейки/центы).
 */
export function convertMinorBetweenCurrencies(
  amountMinor: number,
  fromCurrency: string | null | undefined,
  toCurrency: string | null | undefined,
  getRateToRub: RateLookup
): number | null {
  const from = normalizeCurrencyCode(fromCurrency);
  const to = normalizeCurrencyCode(toCurrency);
  if (from === to) return amountMinor;
  const fromRate = from === "RUB" ? 1 : getRateToRub(from);
  const toRate = to === "RUB" ? 1 : getRateToRub(to);
  if (
    fromRate == null ||
    toRate == null ||
    !(fromRate > 0) ||
    !(toRate > 0)
  ) {
    return null;
  }
  return Math.round((amountMinor * fromRate) / toRate);
}

export function convertMinorToBase(
  amountMinor: number,
  fromCurrency: string | null | undefined,
  baseCurrency: string | null | undefined,
  getRateToRub: RateLookup
): number | null {
  return convertMinorBetweenCurrencies(
    amountMinor,
    fromCurrency,
    baseCurrency,
    getRateToRub
  );
}

function findRateInList(
  rates: FxRateOut[] | undefined,
  currencyCode: string
): number | null {
  if (!Array.isArray(rates)) return null;
  const match = rates.find(
    (rate) =>
      (rate.char_code || "").toUpperCase() === currencyCode && rate.rate > 0
  );
  return match ? match.rate : null;
}

/**
 * Курс валюты к рублю на дату из загруженных курсов.
 * Если на дату курса нет, берётся ближайшая доступная дата:
 * сначала последняя на/до даты, затем ближайшая после.
 */
export function getCurrencyRateForDate(
  ratesByDate: RatesByDate,
  dateKey: string,
  currencyCode: string | null | undefined,
  options?: {
    todayKey?: string;
    latestRatesByCurrency?: Map<string, { dateKey: string; rate: number }>;
    sortedDateKeys?: string[];
    allowLatestFallback?: boolean;
  }
): number | null {
  const code = normalizeCurrencyCode(currencyCode);
  if (code === "RUB") return 1;
  const todayKey = options?.todayKey;
  if (todayKey && dateKey > todayKey) {
    const latest = options?.latestRatesByCurrency?.get(code);
    if (latest && latest.rate > 0) return latest.rate;
  }
  const exact = findRateInList(ratesByDate[dateKey], code);
  if (exact != null) return exact;

  const sortedKeys = options?.sortedDateKeys ?? Object.keys(ratesByDate).sort();

  // Ближайшая дата до запрошенной.
  let lo = 0;
  let hi = sortedKeys.length - 1;
  let beforeIndex = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (sortedKeys[mid] < dateKey) {
      beforeIndex = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  for (let i = beforeIndex; i >= 0; i -= 1) {
    const rate = findRateInList(ratesByDate[sortedKeys[i]], code);
    if (rate != null) return rate;
  }
  // Если курса до даты нет — ближайшая дата после.
  const afterStart = beforeIndex + 1;
  for (let i = afterStart; i < sortedKeys.length; i += 1) {
    const rate = findRateInList(ratesByDate[sortedKeys[i]], code);
    if (rate != null) return rate;
  }
  if (options?.allowLatestFallback !== false) {
    const latest = options?.latestRatesByCurrency?.get(code);
    if (latest && latest.rate > 0) return latest.rate;
  }
  return null;
}

export function buildLatestRatesByCurrency(
  ratesByDate: RatesByDate,
  todayKey?: string
): Map<string, { dateKey: string; rate: number }> {
  const latest = new Map<string, { dateKey: string; rate: number }>();
  Object.entries(ratesByDate).forEach(([dateKey, rates]) => {
    if (todayKey && dateKey > todayKey) return;
    rates?.forEach((rate) => {
      const code = (rate.char_code || "").toUpperCase();
      if (!code || !(rate.rate > 0)) return;
      const prev = latest.get(code);
      if (!prev || dateKey > prev.dateKey) {
        latest.set(code, { dateKey, rate: rate.rate });
      }
    });
  });
  return latest;
}

export function buildRateMapFromLatest(rates: FxRateOut[]): Record<string, number> {
  const map: Record<string, number> = { RUB: 1 };
  rates.forEach((rate) => {
    const code = (rate.char_code || "").toUpperCase();
    if (code && rate.rate > 0) map[code] = rate.rate;
  });
  return map;
}
