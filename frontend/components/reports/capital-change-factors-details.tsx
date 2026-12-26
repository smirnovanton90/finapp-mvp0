"use client";

import Image from "next/image";
import Link from "next/link";
import { AssetItemIcon } from "@/components/asset-item-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import type {
  CapitalChangeFactorOut,
  CapitalChangeFactorsOut,
  CapitalChangeObjectOut,
  CounterpartyOut,
  ItemOut,
} from "@/lib/api";
import {
  CAPITAL_CHANGE_FACTOR_COLORS,
  formatSignedRubCents,
  getVisibleFactorCards,
} from "@/lib/capital-change-factors";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  GREEN,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { formatAmount } from "@/lib/item-utils";

const FACTOR_ICON_SRC: Record<string, string> = {
  income: "/images/transaction-kind/income.png",
  expenses: "/images/transaction-kind/expense.png",
  debt_interest: "/images/transaction-kind/expense.png",
  coupons: "/images/transaction-kind/income.png",
  dividends: "/images/transaction-kind/income.png",
  market_revaluation: "/images/dashboard-widgets/net-worth.png",
  currency_revaluation: "/icons-3d/transfer-arrow.png",
  adjustments: "/images/ui/edit.png",
  transfers: "/images/navigation/transactions.png",
  accounting_composition: "/images/navigation/assets.png",
  unexplained: "/images/ui/filter.png",
};

function factorColorGradient(color: string) {
  return `linear-gradient(90deg, ${color}73 0%, ${color}A8 52%, ${color}D9 100%)`;
}

function objectColorGradient(color: string) {
  return `linear-gradient(90deg, ${color}59 0%, ${color}80 55%, ${color}99 100%)`;
}

function BaseCurrencyChip({ className }: { className?: string }) {
  const { baseCurrency } = useBaseCurrency();
  return <CurrencyChip code={baseCurrency} className={className} />;
}

function addDaysKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!year || !month || !day) return dateKey;
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  const nextYear = date.getFullYear();
  const nextMonth = String(date.getMonth() + 1).padStart(2, "0");
  const nextDay = String(date.getDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

function buildOperationsTransactionsHref(
  operations: CapitalChangeObjectOut["operations"],
  dateFromKey: string,
  dateToKey: string
) {
  const transactionOps = operations.filter(
    (operation) => operation.transaction_id != null
  );
  if (transactionOps.length === 0) return null;
  const ids = Array.from(
    new Set(
      transactionOps
        .map((operation) => operation.transaction_id)
        .filter((id): id is number => id != null)
    )
  );
  if (ids.length > 0 && ids.length <= 100) {
    const qs = new URLSearchParams({
      preset: "ids",
      ids: ids.join(","),
    });
    return `/transactions?${qs.toString()}`;
  }
  const periodStartKey = addDaysKey(dateFromKey, 1);
  const directions = new Set(
    transactionOps
      .map((operation) => operation.direction)
      .filter(
        (direction): direction is "INCOME" | "EXPENSE" =>
          direction === "INCOME" || direction === "EXPENSE"
      )
  );
  const categoryIds = new Set(
    transactionOps
      .map((operation) => operation.category_id)
      .filter((id): id is number => id != null)
  );
  if (directions.size === 1) {
    const direction = Array.from(directions)[0]!;
    const qs = new URLSearchParams({
      preset: "cashflow",
      direction,
      bucket: "actual",
      date_from: periodStartKey,
      date_to: dateToKey,
    });
    if (categoryIds.size === 1) {
      qs.set("category_id", String(Array.from(categoryIds)[0]));
    }
    return `/transactions?${qs.toString()}`;
  }
  const qs = new URLSearchParams({
    date_from: periodStartKey,
    date_to: dateToKey,
  });
  return `/transactions?${qs.toString()}`;
}

function buildFactorTransactionsHref(
  factor: CapitalChangeFactorOut,
  dateFromKey: string,
  dateToKey: string
) {
  if (
    factor.key === "accounting_composition" ||
    factor.key === "transfers"
  ) {
    return null;
  }
  const operations = factor.objects.flatMap((object) => object.operations);
  return buildOperationsTransactionsHref(operations, dateFromKey, dateToKey);
}

function buildObjectTransactionsHref(
  object: CapitalChangeObjectOut,
  dateFromKey: string,
  dateToKey: string
) {
  return buildOperationsTransactionsHref(
    object.operations,
    dateFromKey,
    dateToKey
  );
}

function ObjectPlate({
  object,
  factor,
  apiBase,
  itemsById,
  counterpartiesById,
  transactionsHref = null,
}: {
  object: CapitalChangeObjectOut;
  factor: CapitalChangeFactorOut;
  apiBase: string;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  transactionsHref?: string | null;
}) {
  const sourceItem =
    object.item_id != null ? itemsById.get(object.item_id) : undefined;
  const counterparty = sourceItem?.counterparty_id
    ? counterpartiesById.get(sourceItem.counterparty_id) ?? null
    : null;
  const factorColor =
    CAPITAL_CHANGE_FACTOR_COLORS[factor.key] ?? GREEN;
  const content = (
    <>
      {sourceItem ? (
        <AssetItemIcon
          item={sourceItem}
          counterparty={counterparty}
          apiBase={apiBase}
          size={36}
          className="size-9 shrink-0"
          fallbackIconColor={ACTIVE_TEXT_DARK}
        />
      ) : (
        <span
          className="h-6 w-1 shrink-0 rounded-full"
          style={{ backgroundColor: factorColor }}
          aria-hidden
        />
      )}
      <span
        className="min-w-0 flex-1 overflow-hidden"
        style={{
          WebkitMaskImage:
            "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
          maskImage:
            "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
        }}
      >
        <span
          className="block overflow-hidden whitespace-nowrap text-base font-semibold leading-5 sm:text-lg"
          style={{ color: ACTIVE_TEXT_DARK }}
          title={object.name}
        >
          {object.name}
        </span>
      </span>
      <span className="flex shrink-0 flex-nowrap items-center justify-end gap-x-1 sm:gap-x-1.5">
        <span
          className="whitespace-nowrap text-base font-semibold leading-tight tabular-nums"
          style={{ color: "rgba(255,255,255,0.95)" }}
        >
          {formatSignedRubCents(object.amount_rub_cents, formatAmount)}
        </span>
        <BaseCurrencyChip className="shrink-0" />
      </span>
    </>
  );
  if (transactionsHref) {
    return (
      <Link
        href={transactionsHref}
        className="flex min-w-0 items-center gap-2 rounded-[10px] px-4 py-3 text-left transition-[filter] hover:brightness-110 active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 sm:gap-3"
        style={{ background: objectColorGradient(factorColor) }}
      >
        {content}
      </Link>
    );
  }
  return (
    <div
      className="flex min-w-0 items-center gap-2 rounded-[10px] px-4 py-3 sm:gap-3"
      style={{ background: objectColorGradient(factorColor) }}
    >
      {content}
    </div>
  );
}

function FactorCard({
  factor,
  expanded,
  onToggle,
  transactionsHref,
  apiBase,
  itemsById,
  counterpartiesById,
  dateFromKey,
  dateToKey,
}: {
  factor: CapitalChangeFactorOut;
  expanded: boolean;
  onToggle: () => void;
  transactionsHref: string | null;
  apiBase: string;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  dateFromKey: string;
  dateToKey: string;
}) {
  const color =
    CAPITAL_CHANGE_FACTOR_COLORS[factor.key] ??
    CAPITAL_CHANGE_FACTOR_COLORS.adjustments!;
  const gradient = factorColorGradient(color);
  const iconSrc = FACTOR_ICON_SRC[factor.key];
  const valueColor =
    factor.key === "unexplained" ? ORANGE : "rgba(255,255,255,0.95)";

  const headerContent = (
    <>
      <span
        className="h-9 w-1 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden
      />
      {iconSrc ? (
        <Image
          src={iconSrc}
          alt=""
          width={28}
          height={28}
          unoptimized
          draggable={false}
          className="size-6 shrink-0 object-contain sm:size-7"
        />
      ) : null}
      <span
        className="min-w-0 flex-1 overflow-hidden"
        style={{
          WebkitMaskImage:
            "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
          maskImage:
            "linear-gradient(to right, #000 calc(100% - 20px), transparent 100%)",
        }}
      >
        <span
          className="block overflow-hidden whitespace-nowrap text-base font-medium leading-tight sm:text-lg"
          style={{ color: "rgba(255,255,255,0.95)" }}
          title={factor.label}
        >
          {factor.label}
        </span>
        <span
          className="mt-0.5 block truncate text-sm leading-5 text-white/70"
          title={factor.description}
        >
          {factor.description}
        </span>
      </span>
      <span className="flex shrink-0 flex-nowrap items-center justify-end gap-x-1 sm:gap-x-1.5">
        <span
          className="whitespace-nowrap text-base font-semibold leading-tight tabular-nums sm:text-xl md:text-2xl"
          style={{ color: valueColor }}
        >
          {formatSignedRubCents(factor.amount_rub_cents, formatAmount)}
        </span>
        <BaseCurrencyChip className="shrink-0" />
      </span>
    </>
  );

  return (
    <div className="min-w-0 overflow-hidden rounded-[10px]">
      {transactionsHref ? (
        <Link
          href={transactionsHref}
          className="flex min-w-0 items-center gap-2 px-4 py-3 text-left transition-[filter] hover:brightness-110 active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 sm:gap-3"
          style={{ background: gradient }}
        >
          {headerContent}
        </Link>
      ) : (
        <div
          className="flex min-w-0 items-center gap-1 px-4 py-3 sm:gap-2"
          style={{ background: gradient }}
        >
          <button
            type="button"
            aria-expanded={expanded}
            onClick={onToggle}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] text-left transition-transform active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:gap-3"
          >
            {headerContent}
          </button>
          <button
            type="button"
            aria-label={expanded ? "Свернуть фактор" : "Раскрыть фактор"}
            aria-expanded={expanded}
            onClick={(event) => {
              event.stopPropagation();
              onToggle();
            }}
            className="grid size-9 shrink-0 place-items-center rounded-[9px] active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <Image
              src="/images/navigation/expand.png"
              width={20}
              height={20}
              alt=""
              unoptimized
              draggable={false}
              className={`size-5 shrink-0 object-contain transition-transform ${
                expanded ? "rotate-180" : ""
              }`}
              aria-hidden
            />
          </button>
        </div>
      )}
      {!transactionsHref && expanded ? (
        <div
          className="flex min-w-0 flex-col gap-3 px-4 py-3"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          {factor.objects.length > 0 ? (
            factor.objects.map((object) => (
              <ObjectPlate
                key={`${object.item_id ?? object.name}`}
                object={object}
                factor={factor}
                apiBase={apiBase}
                itemsById={itemsById}
                counterpartiesById={counterpartiesById}
                transactionsHref={
                  factor.key === "accounting_composition" ||
                  factor.key === "transfers"
                    ? buildObjectTransactionsHref(
                        object,
                        dateFromKey,
                        dateToKey
                      )
                    : null
                }
              />
            ))
          ) : (
            <p
              className="rounded-[9px] px-3 py-3 text-sm leading-5"
              style={{
                backgroundColor: BACKGROUND_DT,
                color: PLACEHOLDER_COLOR_DARK,
              }}
            >
              Нет объектов по этому фактору.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function CapitalChangeFactorsDetails({
  report,
  expandedFactorKey,
  onToggleFactor,
  apiBase,
  itemsById,
  counterpartiesById,
  dateFromKey,
  dateToKey,
}: {
  report: CapitalChangeFactorsOut;
  expandedFactorKey: string | null;
  onToggleFactor: (factorKey: string | null) => void;
  apiBase: string;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  dateFromKey: string;
  dateToKey: string;
}) {
  const factors = getVisibleFactorCards(report);
  if (factors.length === 0) {
    return (
      <div
        className="flex flex-col items-center gap-2 rounded-[10px] px-4 py-6 text-center"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <p
          className="text-base font-medium leading-6 sm:text-lg"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          Капитал за период не изменился
        </p>
        <p
          className="max-w-md text-sm leading-5 sm:text-base"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          На выбранные даты чистый капитал совпадает, а операций,
          переоценки или корректировок за период нет.
        </p>
      </div>
    );
  }
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-label="Факторы изменения капитала"
    >
      {factors.map((factor) => (
        <FactorCard
          key={factor.key}
          factor={factor}
          expanded={expandedFactorKey === factor.key}
          onToggle={() =>
            onToggleFactor(
              expandedFactorKey === factor.key ? null : factor.key
            )
          }
          transactionsHref={buildFactorTransactionsHref(
            factor,
            dateFromKey,
            dateToKey
          )}
          apiBase={apiBase}
          itemsById={itemsById}
          counterpartiesById={counterpartiesById}
          dateFromKey={dateFromKey}
          dateToKey={dateToKey}
        />
      ))}
    </section>
  );
}
