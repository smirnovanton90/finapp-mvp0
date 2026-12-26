import type { CurrencyOut } from "@/lib/api";

const PRIMARY_CURRENCY_ORDER = ["RUB", "USD", "EUR", "CNY", "JPY"];

const RUB_CURRENCY: CurrencyOut = {
  iso_char_code: "RUB",
  iso_num_code: "643",
  nominal: 1,
  name: "Российский рубль",
  eng_name: "Russian ruble",
};

function normalizeCurrencyCodeForList(code: string | null | undefined): string {
  return (code || "").trim().toUpperCase();
}

/**
 * Список валют для селектора: без дублей, с RUB и текущим значением,
 * сначала основные валюты (RUB, USD, EUR, CNY, JPY), остальные — по названию.
 */
export function buildCurrencyList(
  currencies: CurrencyOut[],
  ensureCodes: Array<string | null | undefined> = []
): CurrencyOut[] {
  const unique = new Map<string, CurrencyOut>();
  currencies.forEach((currency) => {
    const code = normalizeCurrencyCodeForList(currency.iso_char_code);
    if (!code) return;
    unique.set(code, { ...currency, iso_char_code: code });
  });
  if (!unique.has("RUB")) unique.set("RUB", RUB_CURRENCY);
  ensureCodes.forEach((rawCode) => {
    const code = normalizeCurrencyCodeForList(rawCode);
    if (!code || unique.has(code)) return;
    unique.set(code, {
      iso_char_code: code,
      iso_num_code: "",
      nominal: 1,
      name: code,
      eng_name: code,
    });
  });

  return [...unique.values()].sort((a, b) => {
    const aIndex = PRIMARY_CURRENCY_ORDER.indexOf(a.iso_char_code);
    const bIndex = PRIMARY_CURRENCY_ORDER.indexOf(b.iso_char_code);
    if (aIndex >= 0 || bIndex >= 0) {
      return (
        (aIndex < 0 ? PRIMARY_CURRENCY_ORDER.length : aIndex) -
        (bIndex < 0 ? PRIMARY_CURRENCY_ORDER.length : bIndex)
      );
    }
    return a.name.localeCompare(b.name, "ru", { sensitivity: "base" });
  });
}
