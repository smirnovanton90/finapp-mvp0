"use client";

import { useEffect, useMemo, useState } from "react";

import { AiChatViewLink, CHAT_CARD_LIMIT } from "@/components/ai-chat-card-limit";
import { useBaseCurrency } from "@/components/base-currency-context";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import {
  API_BASE,
  fetchAllTransactionsPaged,
  fetchCategories,
  fetchCounterparties,
  fetchFxRates,
  fetchItems,
  type AiEntityCard,
  type CounterpartyOut,
  type ItemOut,
  type TransactionOut,
} from "@/lib/api";
import {
  buildCategoryLookup,
  type CategoryNode,
} from "@/lib/categories";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";

const CATEGORY_PLACEHOLDER = "-";

export type PlannedPaymentPayload = {
  today: number[];
  overdue: number[];
};

function idsFrom(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const ids: number[] = [];
  for (const entry of value) {
    const raw =
      entry && typeof entry === "object"
        ? (entry as Record<string, unknown>).id
        : entry;
    const id = typeof raw === "number" ? raw : Number(raw);
    if (Number.isFinite(id) && id > 0) ids.push(id);
  }
  return ids;
}

export function plannedPaymentsPayload(
  cards: AiEntityCard[] | undefined
): PlannedPaymentPayload | null {
  const card = cards?.find((entry) => entry.kind === "planned_payments");
  if (!card?.payload) return null;
  const today = idsFrom(card.payload.today);
  const overdue = idsFrom(card.payload.overdue);
  if (!today.length && !overdue.length) return null;
  return { today, overdue };
}

export function upcomingPaymentsPayload(
  cards: AiEntityCard[] | undefined
): { ids: number[]; horizonDays: number } | null {
  const card = cards?.find((entry) => entry.kind === "upcoming_payments");
  if (!card?.payload) return null;
  const ids = idsFrom(card.payload.items);
  if (!ids.length) return null;
  const raw = card.payload.horizon_days;
  const horizonDays = typeof raw === "number" ? raw : Number(raw);
  return {
    ids,
    horizonDays: Number.isFinite(horizonDays) && horizonDays > 0 ? horizonDays : 3,
  };
}

function PlannedPaymentBlock({
  title,
  ids,
  transactionsById,
  itemsById,
  counterpartiesById,
  categories,
  getRubEquivalentCents,
}: {
  title: string;
  ids: number[];
  transactionsById: Map<number, TransactionOut>;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  categories: CategoryNode[];
  getRubEquivalentCents: (tx: TransactionOut, currencyCode: string) => number | null;
}) {
  const categoryLookup = useMemo(() => buildCategoryLookup(categories), [categories]);
  if (!ids.length) return null;

  const itemName = (id: number | null | undefined) => {
    if (!id) return "-";
    return itemsById.get(id)?.name ?? `#${id}`;
  };
  const getItemCounterparty = (id: number | null | undefined) => {
    if (!id) return null;
    const counterpartyId = itemsById.get(id)?.counterparty_id;
    if (!counterpartyId) return null;
    return counterpartiesById.get(counterpartyId) ?? null;
  };
  const getCategoryLines = (categoryId: number | null): [string, string, string] => {
    const parts = categoryId ? categoryLookup.idToPath.get(categoryId) ?? [] : [];
    return [
      parts[0] || CATEGORY_PLACEHOLDER,
      parts[1] || CATEGORY_PLACEHOLDER,
      parts[2] || CATEGORY_PLACEHOLDER,
    ];
  };

  return (
    <div className="space-y-2">
      <p className="text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        {title}
      </p>
      <div className="flex flex-col gap-3">
        {ids.map((id) => {
          const tx = transactionsById.get(id);
          if (!tx) return null;
          return (
            <TransactionMobileCard
              key={id}
              tx={tx}
              counterparty={
                tx.counterparty_id
                  ? counterpartiesById.get(tx.counterparty_id) ?? null
                  : null
              }
              itemName={itemName}
              categoryLookup={categoryLookup}
              getCategoryLines={getCategoryLines}
              itemsById={itemsById}
              getItemCounterparty={getItemCounterparty}
              apiBase={API_BASE}
              getRubEquivalentCents={getRubEquivalentCents}
              dateContext="standalone"
            />
          );
        })}
      </div>
    </div>
  );
}

type PlannedPaymentsCache = {
  transactionsById: Map<number, TransactionOut>;
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  categories: CategoryNode[];
  rateByCode: Record<string, number>;
};

function buildRateByCode(rates: Awaited<ReturnType<typeof fetchFxRates>>): Record<string, number> {
  const map: Record<string, number> = { RUB: 1 };
  rates.forEach((rate) => {
    map[rate.char_code] = rate.rate;
  });
  return map;
}

const plannedPaymentsCache = new Map<string, PlannedPaymentsCache>();

/** Прогревает данные плановых платежей до показа ленты. */
export async function preloadAiChatPlannedPayments(payload: PlannedPaymentPayload) {
  const ids = [...payload.today, ...payload.overdue];
  const idsKey = ids.join(",");
  if (!idsKey || ids.length > CHAT_CARD_LIMIT || plannedPaymentsCache.has(idsKey)) return;
  const loadIds = ids.filter((id) => Number.isFinite(id) && id > 0);
  if (!loadIds.length) return;
  try {
    const [transactions, items, counterparties, categories, rates] = await Promise.all([
      fetchAllTransactionsPaged({ ids: loadIds, transaction_type: ["PLANNED"] }),
      fetchItems({ includeArchived: true, includeClosed: true }),
      fetchCounterparties({ include_deleted: true }),
      fetchCategories(),
      fetchFxRates(),
    ]);
    plannedPaymentsCache.set(idsKey, {
      transactionsById: new Map(transactions.map((row) => [row.id, row])),
      itemsById: new Map(items.map((item) => [item.id, item])),
      counterpartiesById: new Map(counterparties.map((row) => [row.id, row])),
      categories,
      rateByCode: buildRateByCode(rates),
    });
  } catch {
    /* ошибки игнорируем */
  }
}

export function AiChatPlannedPaymentsList({
  payload,
  todayTitle = "Сегодня",
}: {
  payload: PlannedPaymentPayload;
  todayTitle?: string;
}) {
  const ids = useMemo(
    () => [...payload.today, ...payload.overdue],
    [payload]
  );
  const idsKey = ids.join(",");
  const overLimit = ids.length > CHAT_CARD_LIMIT;
  const [transactionsById, setTransactionsById] = useState<Map<number, TransactionOut>>(
    () => plannedPaymentsCache.get(idsKey)?.transactionsById ?? new Map()
  );
  const [itemsById, setItemsById] = useState<Map<number, ItemOut>>(
    () => plannedPaymentsCache.get(idsKey)?.itemsById ?? new Map()
  );
  const [counterpartiesById, setCounterpartiesById] = useState<Map<number, CounterpartyOut>>(
    () => plannedPaymentsCache.get(idsKey)?.counterpartiesById ?? new Map()
  );
  const [categories, setCategories] = useState<CategoryNode[]>(
    () => plannedPaymentsCache.get(idsKey)?.categories ?? []
  );
  const [rateByCode, setRateByCode] = useState<Record<string, number>>(
    () => plannedPaymentsCache.get(idsKey)?.rateByCode ?? { RUB: 1 }
  );
  const { baseCurrency } = useBaseCurrency();

  useEffect(() => {
    let cancelled = false;
    if (overLimit || !idsKey) return;
    const loadIds = idsKey
      .split(",")
      .map((value) => Number(value))
      .filter((id) => Number.isFinite(id) && id > 0);
    if (!loadIds.length) return;
    void (async () => {
      try {
        const [transactions, items, counterparties, nextCategories, rates] = await Promise.all([
          fetchAllTransactionsPaged({ ids: loadIds, transaction_type: ["PLANNED"] }),
          fetchItems({ includeArchived: true, includeClosed: true }),
          fetchCounterparties({ include_deleted: true }),
          fetchCategories(),
          fetchFxRates(),
        ]);
        if (cancelled) return;
        const next: PlannedPaymentsCache = {
          transactionsById: new Map(transactions.map((row) => [row.id, row])),
          itemsById: new Map(items.map((item) => [item.id, item])),
          counterpartiesById: new Map(counterparties.map((row) => [row.id, row])),
          categories: nextCategories,
          rateByCode: buildRateByCode(rates),
        };
        plannedPaymentsCache.set(idsKey, next);
        setTransactionsById(next.transactionsById);
        setItemsById(next.itemsById);
        setCounterpartiesById(next.counterpartiesById);
        setCategories(next.categories);
        setRateByCode(next.rateByCode);
      } catch {
        if (!cancelled && !plannedPaymentsCache.has(idsKey)) {
          setTransactionsById(new Map());
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [idsKey, overLimit]);

  if (overLimit) {
    return (
      <AiChatViewLink href={`/transactions?preset=ids&ids=${idsKey}`} />
    );
  }

  const getRubEquivalentCents = (tx: TransactionOut, code: string) => {
    const normalized = code.toUpperCase();
    if (normalized === baseCurrency) return tx.amount;
    const fromRate = normalized === "RUB" ? 1 : rateByCode[normalized];
    const baseRate = baseCurrency === "RUB" ? 1 : rateByCode[baseCurrency];
    if (!fromRate || !baseRate || fromRate <= 0 || baseRate <= 0) return null;
    return Math.round((tx.amount * fromRate) / baseRate);
  };

  return (
    <div className="space-y-3 pt-1">
      <PlannedPaymentBlock
        title={todayTitle}
        ids={payload.today}
        transactionsById={transactionsById}
        itemsById={itemsById}
        counterpartiesById={counterpartiesById}
        categories={categories}
        getRubEquivalentCents={getRubEquivalentCents}
      />
      <PlannedPaymentBlock
        title="Просрочено"
        ids={payload.overdue}
        transactionsById={transactionsById}
        itemsById={itemsById}
        counterpartiesById={counterpartiesById}
        categories={categories}
        getRubEquivalentCents={getRubEquivalentCents}
      />
    </div>
  );
}

export function AiChatUpcomingPaymentsList({
  ids,
  horizonDays,
}: {
  ids: number[];
  horizonDays: number;
}) {
  const title =
    horizonDays === 1 ? "Завтра" : `Через 1–${horizonDays} дня`;
  return (
    <AiChatPlannedPaymentsList
      payload={{ today: ids, overdue: [] }}
      todayTitle={title}
    />
  );
}
