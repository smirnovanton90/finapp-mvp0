"use client";

import { useMemo } from "react";

import { AssetCurrencyField } from "@/components/mobile-asset-fields";
import { CurrencyChip } from "@/components/currency-chip";
import { SelectField } from "@/components/ui/form-field";
import type { CurrencyOut } from "@/lib/api";
import { buildCurrencyList } from "@/lib/currency-options";

type CurrencySelectFieldProps = {
  currencies: CurrencyOut[];
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  label?: string;
  placeholder?: string;
  /** На мобильной используется тот же полноэкранный выбор валюты, что и в формах активов. */
  mobile?: boolean;
  /** Показывать вторую строку с кодом и английским названием в мобильном выборе. */
  showOptionSubtitle?: boolean;
};

/**
 * Единый селектор валюты для форм: на десктопе — SelectField с чипом и названием
 * (как в модалке актива), на мобильной — полноэкранный поиск (AssetCurrencyField).
 */
export function CurrencySelectField({
  currencies,
  value,
  onChange,
  disabled = false,
  label = "",
  placeholder = "Выберите валюту",
  mobile = false,
  showOptionSubtitle = true,
}: CurrencySelectFieldProps) {
  const options = useMemo(
    () =>
      buildCurrencyList(currencies, [value]).map((currency) => ({
        value: currency.iso_char_code,
        label: (
          <span className="inline-flex items-center gap-2">
            <CurrencyChip code={currency.iso_char_code} className="shrink-0" />
            <span>{currency.name}</span>
          </span>
        ),
      })),
    [currencies, value]
  );

  if (mobile) {
    return (
      <AssetCurrencyField
        currencies={currencies}
        value={value}
        onChange={onChange}
        disabled={disabled}
        showOptionSubtitle={showOptionSubtitle}
      />
    );
  }

  return (
    <SelectField
      label={label}
      value={value}
      onValueChange={onChange}
      options={options}
      placeholder={placeholder}
      disabled={disabled}
    />
  );
}
