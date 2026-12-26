"use client";

import { useEffect, useMemo, useState } from "react";

import { useBaseCurrency } from "@/components/base-currency-context";
import { CurrencyChip } from "@/components/currency-chip";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { useToast } from "@/components/ui/toast";
import { fetchCurrencies, type CurrencyOut } from "@/lib/api";
import { buildCurrencyList } from "@/lib/currency-options";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";

/**
 * Чип базовой валюты в шапке. По клику открывает выбор валюты,
 * при выборе другой валюты сохраняет её в профиле и сразу переключает приложение.
 */
export function BaseCurrencyChipPicker() {
  const { baseCurrency, setBaseCurrency } = useBaseCurrency();
  const toast = useToast();
  const [currencies, setCurrencies] = useState<CurrencyOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchCurrencies()
      .then((list) => {
        if (!active) return;
        setCurrencies(list);
      })
      .catch(() => {
        if (active) setCurrencies([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const options = useMemo(
    () => buildCurrencyList(currencies, [baseCurrency]),
    [currencies, baseCurrency]
  );

  const selected = useMemo(
    () =>
      options.find(
        (currency) =>
          currency.iso_char_code.toUpperCase() === baseCurrency.toUpperCase()
      ) ?? null,
    [options, baseCurrency]
  );

  return (
    <MobileSearchSelectOverlay
      value={selected}
      options={options}
      getOptionLabel={(currency) =>
        `${currency.name} ${currency.eng_name} ${currency.iso_char_code}`
      }
      getOptionKey={(currency) => currency.iso_char_code}
      onSelect={(currency) => {
        const nextCode = currency.iso_char_code.toUpperCase();
        if (nextCode === baseCurrency.toUpperCase()) return;
        setSaving(true);
        void setBaseCurrency(nextCode)
          .catch(() => {
            toast.error({
              title: "Не удалось сменить базовую валюту",
              text: "Попробуйте ещё раз.",
            });
          })
          .finally(() => {
            setSaving(false);
          });
      }}
      placeholder="Валюта"
      searchPlaceholder="Базовая валюта"
      ariaLabel="Базовая валюта"
      emptyMessage={loading ? "Загрузка…" : "Нет валют"}
      noResultsMessage="Ничего не найдено"
      disabled={saving}
      renderOption={(currency) => (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <CurrencyChip code={currency.iso_char_code} />
          <span
            className="min-w-0 flex-1 truncate text-base font-medium"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {currency.name}
          </span>
        </span>
      )}
      renderTrigger={({ openOverlay, disabled }) => (
        <button
          type="button"
          disabled={disabled}
          aria-label="Выбрать базовую валюту"
          onClick={(event) => {
            event.stopPropagation();
            openOverlay();
          }}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-[9px] transition-colors active:scale-95 disabled:pointer-events-none disabled:opacity-60"
        >
          <CurrencyChip code={baseCurrency} className="shrink-0" />
        </button>
      )}
    />
  );
}
