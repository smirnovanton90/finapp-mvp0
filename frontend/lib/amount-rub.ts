/**
 * Сумма транзакции хранится в минорных единицах валюты счёта (копейки, центы).
 * В итогах в базовой валюте её нужно пересчитать по курсу на дату операции.
 * RUB-курс равен 1. Без курса валютную сумму нельзя прибавлять к итогу.
 */
export function minorToRubCents(
  amountMinor: number,
  currencyCode: string | null | undefined,
  rate: number | null | undefined
): number | null {
  const code = (currencyCode || "RUB").toUpperCase();
  if (code === "RUB") return amountMinor;
  if (rate == null || !(rate > 0)) return null;
  return Math.round((amountMinor / 100) * rate * 100);
}

/**
 * Пересчёт суммы из валюты счёта в базовую валюту по курсам к рублю на дату.
 * getRateToRub(code) должен возвращать RUB за 1 единицу валюты на нужную дату.
 */
export function minorToBaseCents(
  amountMinor: number,
  currencyCode: string | null | undefined,
  baseCurrency: string | null | undefined,
  getRateToRub: (code: string) => number | null | undefined
): number | null {
  const from = (currencyCode || "RUB").toUpperCase();
  const base = (baseCurrency || "RUB").toUpperCase();
  if (from === base) return amountMinor;
  const fromRate = from === "RUB" ? 1 : getRateToRub(from);
  const baseRate = base === "RUB" ? 1 : getRateToRub(base);
  if (
    fromRate == null ||
    baseRate == null ||
    !(fromRate > 0) ||
    !(baseRate > 0)
  ) {
    return null;
  }
  return Math.round((amountMinor * fromRate) / baseRate);
}
