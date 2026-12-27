import {
  fetchAllTransactionsPaged,
  fetchBalanceCheckpointsForItems,
  fetchBudgetProgress,
  fetchBudgets,
  fetchCategories,
  fetchCounterparties,
  fetchFxRates,
  fetchItem,
  fetchItems,
  fetchPlan,
  fetchTransaction,
  type BalanceCheckpointWithItemOut,
  type BudgetOut,
  type BudgetProgress,
  type CategoryNode,
  type CounterpartyOut,
  type FxRateOut,
  type ItemOut,
  type PlanOut,
  type TransactionOut,
} from "@/lib/api";
import { cachedRequest } from "@/lib/request-cache";

const DATA_TTL_MS = 15_000;
const FX_TTL_MS = 60_000;

export function loadAiChatItems(): Promise<ItemOut[]> {
  return cachedRequest(
    "ai-chat:items",
    () =>
      fetchItems({
        includeArchived: true,
        includeClosed: true,
        fresh: true,
      }),
    DATA_TTL_MS
  );
}

export function loadAiChatItem(id: number): Promise<ItemOut> {
  return cachedRequest(
    `ai-chat:item:${id}`,
    () => fetchItem(id),
    DATA_TTL_MS
  );
}

export function loadAiChatCounterparties(): Promise<CounterpartyOut[]> {
  return cachedRequest(
    "ai-chat:counterparties",
    () => fetchCounterparties({ include_deleted: true, fresh: true }),
    DATA_TTL_MS
  );
}

export function loadAiChatCategories(): Promise<CategoryNode[]> {
  return cachedRequest(
    "ai-chat:categories",
    () => fetchCategories({ fresh: true }),
    DATA_TTL_MS
  );
}

export function loadAiChatFxRates(): Promise<FxRateOut[]> {
  return cachedRequest("ai-chat:fx-rates", () => fetchFxRates(), FX_TTL_MS);
}

export function loadAiChatBudgets(): Promise<BudgetOut[]> {
  return cachedRequest(
    "ai-chat:budgets",
    () => fetchBudgets({ include_deleted: true }),
    DATA_TTL_MS
  );
}

export function loadAiChatBudgetProgress(): Promise<BudgetProgress[]> {
  return cachedRequest(
    "ai-chat:budget-progress",
    () => fetchBudgetProgress({ include_deleted: true, include_history: true }),
    DATA_TTL_MS
  );
}

export function loadAiChatBalanceCheckpoints(
  itemIds: number[]
): Promise<BalanceCheckpointWithItemOut[]> {
  const ids = [...new Set(itemIds)].sort((a, b) => a - b);
  return cachedRequest(
    `ai-chat:balance-checkpoints:${ids.join(",")}`,
    () => fetchBalanceCheckpointsForItems(ids),
    DATA_TTL_MS
  );
}

export function loadAiChatTransaction(id: number): Promise<TransactionOut> {
  return cachedRequest(
    `ai-chat:transaction:${id}`,
    () => fetchTransaction(id),
    DATA_TTL_MS
  );
}

export function loadAiChatPlan(id: number): Promise<PlanOut> {
  return cachedRequest(`ai-chat:plan:${id}`, () => fetchPlan(id), DATA_TTL_MS);
}

export function loadAiChatPlannedTransactions(
  ids: number[]
): Promise<TransactionOut[]> {
  const key = [...new Set(ids)].sort((a, b) => a - b).join(",");
  return cachedRequest(
    `ai-chat:planned-transactions:${key}`,
    () =>
      fetchAllTransactionsPaged({
        ids,
        transaction_type: ["PLANNED"],
      }),
    DATA_TTL_MS
  );
}
