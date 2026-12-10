"use client";

import type { CSSProperties, ReactNode } from "react";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { API_BASE, type CounterpartyOut, type ItemOut } from "@/lib/api";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { formatAmount, getItemPrimaryValueCents } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

/** Строка списка в оверлее поиска — без подложки, на чёрном фоне. */
export function mobileSearchOptionRowStyle(
  extra?: CSSProperties
): CSSProperties {
  return {
    backgroundColor: "transparent",
    color: ACTIVE_TEXT_DARK,
    ...extra,
  };
}

/** @deprecated Используйте mobileSearchOptionRowStyle. */
export const mobileSearchOptionCardStyle = mobileSearchOptionRowStyle;

export const MOBILE_SEARCH_OPTION_ROW_CLASS =
  "flex min-h-12 w-full items-center gap-3 px-1 py-2.5 text-left";

/** @deprecated Используйте MOBILE_SEARCH_OPTION_ROW_CLASS. */
export const MOBILE_SEARCH_OPTION_CARD_CLASS = MOBILE_SEARCH_OPTION_ROW_CLASS;

/** Обёртка содержимого строки поиска без подложки. */
export function MobileSearchOptionCard({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={cn(MOBILE_SEARCH_OPTION_ROW_CLASS, className)}
      style={mobileSearchOptionRowStyle(style)}
    >
      {children}
    </div>
  );
}

/**
 * Строка актива/обязательства в поиске: иконка, название, текущая стоимость в валюте актива.
 */
export function MobileAssetSearchOption({
  item,
  counterparty = null,
  getBalanceCents,
  apiBase = API_BASE,
}: {
  item: ItemOut;
  counterparty?: CounterpartyOut | null;
  /** Если не передан — берётся primary value в валюте актива. */
  getBalanceCents?: (item: ItemOut) => number;
  apiBase?: string;
}) {
  const cents = getBalanceCents?.(item) ?? getItemPrimaryValueCents(item);
  const amount = Number.isFinite(cents) ? formatAmount(cents) : "—";

  return (
    <>
      <AssetItemIcon
        item={item}
        counterparty={counterparty}
        apiBase={apiBase}
        size={30}
        fallbackIconColor={ACTIVE_TEXT_DARK}
      />
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}</span>
      <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
        <span className="text-sm font-medium">{amount}</span>
        <CurrencyChip code={item.currency_code} />
      </span>
    </>
  );
}
