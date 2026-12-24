"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchItemTransactionCounts, type ItemOut } from "@/lib/api";
import { sortItemsByTransactionCount } from "@/lib/item-utils";

let pendingCounts: Promise<Map<number, number>> | null = null;

function loadItemTransactionCounts(): Promise<Map<number, number>> {
  if (!pendingCounts) {
    pendingCounts = fetchItemTransactionCounts()
      .then((raw) => {
        const next = new Map<number, number>();
        Object.entries(raw ?? {}).forEach(([id, count]) => {
          const numericId = Number(id);
          const numericCount = Number(count);
          if (Number.isFinite(numericId) && Number.isFinite(numericCount)) {
            next.set(numericId, numericCount);
          }
        });
        return next;
      })
      .finally(() => {
        pendingCounts = null;
      });
  }
  return pendingCounts;
}

/**
 * Глобальное количество транзакций по каждому активу/обязательству.
 * Тот же источник, что используют экраны активов и транзакций, чтобы все
 * селекторы активов сортировались одинаково.
 */
export function useItemTransactionCounts(enabled = true) {
  const [counts, setCounts] = useState<Map<number, number>>(() => new Map());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadItemTransactionCounts()
      .then((next) => {
        if (active) setCounts(next);
      })
      .catch(() => {
        // Без счётчиков селектор остаётся в алфавитном порядке.
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  return counts;
}

/** Единый порядок активов для всех селекторов: по количеству транзакций. */
export function useSortedItemsByTransactionCount(
  items: ItemOut[],
  enabled = true
) {
  const counts = useItemTransactionCounts(enabled);
  const sortedItems = useMemo(
    () => sortItemsByTransactionCount(items, counts),
    [items, counts]
  );
  const getCount = useMemo(
    () => (itemId: number) => counts.get(itemId) ?? 0,
    [counts]
  );
  return { items: sortedItems, counts, getCount };
}
