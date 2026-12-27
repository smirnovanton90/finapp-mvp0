"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { AssetCard } from "@/components/asset-card";
import { useAccountingStart } from "@/components/accounting-start-context";
import { CategoryCard } from "@/components/category-card";
import { CounterpartyMobileCard } from "@/components/counterparty-mobile-card";
import { GoalCard } from "@/components/goal-card";
import { PlanCard } from "@/components/plan-card";
import { TransactionMobileCard } from "@/components/transaction-mobile-card";
import { useDisplayTimezone } from "@/components/timezone-context";
import { useBaseCurrency } from "@/components/base-currency-context";
import { Table, TableBody } from "@/components/ui/table";
import {
  API_BASE,
  type AiEntityCard,
  type BalanceCheckpointWithItemOut,
  type BudgetOut,
  type BudgetProgress,
  type CounterpartyOut,
  type FxRateOut,
  type ItemOut,
  type PlanOut,
  type TransactionOut,
} from "@/lib/api";
import {
  loadAiChatBalanceCheckpoints,
  loadAiChatBudgetProgress,
  loadAiChatBudgets,
  loadAiChatCategories,
  loadAiChatCounterparties,
  loadAiChatFxRates,
  loadAiChatItem,
  loadAiChatItems,
  loadAiChatPlan,
  loadAiChatTransaction,
} from "@/lib/ai-chat-card-data";
import { cachedRequest } from "@/lib/request-cache";
import { BANK_CARD_TYPE_CODES, getPrimaryValueLabel } from "@/lib/asset-item-form-constants";
import {
  buildCategoryDescendants,
  buildCategoryLookup,
  findCategoryNode,
  type CategoryNode,
} from "@/lib/categories";
import { MODAL_BG } from "@/lib/colors";
import { getItemPrimaryValueCents } from "@/lib/item-utils";
import { daysAgoInTimezone } from "@/lib/timezone";

const CARD_LIMIT = 5;
const CATEGORY_PLACEHOLDER = "-";

type CreatedCardRef = {
  kind: string;
  id: number;
};

type LoadedCards = {
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  categories: CategoryNode[];
  transactionsById: Map<number, TransactionOut>;
  plansById: Map<number, PlanOut>;
  goalsById: Map<number, BudgetOut>;
  progressById: Map<number, BudgetProgress>;
  rateByCode: Record<string, number>;
  checkpoints: BalanceCheckpointWithItemOut[];
};

function cardRefs(cards: AiEntityCard[] | undefined): CreatedCardRef[] {
  if (!cards?.length || cards.length > CARD_LIMIT) return [];
  const refs: CreatedCardRef[] = [];
  for (const card of cards) {
    const raw = card.payload?.id;
    const id = typeof raw === "number" ? raw : Number(raw);
    if (!card.kind || !Number.isFinite(id) || id <= 0) continue;
    refs.push({ kind: card.kind, id });
  }
  return refs.length > CARD_LIMIT ? [] : refs;
}

function isBankCardItem(item: { type_code?: string | null }): boolean {
  return item.type_code === "bank_card" || BANK_CARD_TYPE_CODES.includes(item.type_code ?? "");
}

function primaryValueRubCents(
  item: ItemOut,
  rateByCode: Record<string, number>,
  baseCurrency: string
): number | null {
  const kind = item.primary_value_kind ?? "BALANCE";
  if (kind === "MARKET" && item.latest_market_value_rub != null) {
    return item.latest_market_value_rub;
  }
  const currency = (item.currency_code ?? "RUB").toUpperCase();
  if (currency !== baseCurrency && kind === "BALANCE") {
    if (item.balance_rub_cents != null) return item.balance_rub_cents;
    return item.current_value_rub;
  }
  const amount = Math.abs(getItemPrimaryValueCents(item));
  if (currency === baseCurrency) return amount;
  const fromRate = currency === "RUB" ? 1 : rateByCode[currency];
  const baseRate = baseCurrency === "RUB" ? 1 : rateByCode[baseCurrency];
  if (!fromRate || !baseRate || fromRate <= 0 || baseRate <= 0) return null;
  return Math.round((amount * fromRate) / baseRate);
}

function categoryPathLabel(lookup: ReturnType<typeof buildCategoryLookup>, categoryId: number | null) {
  if (!categoryId) return "-";
  const parts = lookup.idToPath.get(categoryId) ?? [];
  const label = parts
    .map((part) => part?.trim())
    .filter((part) => part && part !== CATEGORY_PLACEHOLDER)
    .join(" / ");
  return label || "-";
}

/** Данные карточек переживают переоткрытие чата, чтобы не было скачков высоты. */
const createdCardsCache = new Map<string, LoadedCards>();

function createdCardsKey(refs: CreatedCardRef[]) {
  return refs.map((ref) => `${ref.kind}:${ref.id}`).join(",");
}

async function fetchCreatedCardsData(refs: CreatedCardRef[]): Promise<LoadedCards> {
  const kinds = new Set(refs.map((ref) => ref.kind));
  const needItems = kinds.has("item") || kinds.has("transaction");
  const needCategories = kinds.has("transaction") || kinds.has("goal") || kinds.has("category");
  const needCounterparties = kinds.has("item") || kinds.has("transaction") || kinds.has("counterparty");
  const itemIds = refs.filter((ref) => ref.kind === "item").map((ref) => ref.id);
  const transactionRefs = refs.filter((ref) => ref.kind === "transaction");
  const planRefs = refs.filter((ref) => ref.kind === "plan");

  const [
    items,
    counterparties,
    categories,
    rates,
    checkpoints,
    goals,
    progress,
    transactions,
    plans,
  ] = await Promise.all([
    needItems ? loadAiChatItems() : Promise.resolve([] as ItemOut[]),
    needCounterparties
      ? loadAiChatCounterparties()
      : Promise.resolve([] as CounterpartyOut[]),
    needCategories ? loadAiChatCategories() : Promise.resolve([] as CategoryNode[]),
    needItems ? loadAiChatFxRates() : Promise.resolve([] as FxRateOut[]),
    itemIds.length
      ? loadAiChatBalanceCheckpoints(itemIds)
      : Promise.resolve([] as BalanceCheckpointWithItemOut[]),
    kinds.has("goal") ? loadAiChatBudgets() : Promise.resolve([] as BudgetOut[]),
    kinds.has("goal")
      ? loadAiChatBudgetProgress()
      : Promise.resolve([] as BudgetProgress[]),
    Promise.all(
      transactionRefs.map((ref) =>
        loadAiChatTransaction(ref.id).catch(() => null)
      )
    ),
    Promise.all(planRefs.map((ref) => loadAiChatPlan(ref.id).catch(() => null))),
  ]);

  const itemsById = new Map(items.map((item) => [item.id, item]));
  if (kinds.has("item")) {
    await Promise.all(
      itemIds
        .filter((id) => !itemsById.has(id))
        .map(async (id) => {
          try {
            itemsById.set(id, await loadAiChatItem(id));
          } catch {
            /* сущность могли удалить */
          }
        })
    );
  }

  const rateByCode: Record<string, number> = { RUB: 1 };
  rates.forEach((rate) => {
    rateByCode[rate.char_code] = rate.rate;
  });
  return {
    itemsById,
    counterpartiesById: new Map(counterparties.map((row) => [row.id, row])),
    categories,
    transactionsById: new Map(
      transactions.filter((row): row is TransactionOut => row != null).map((row) => [row.id, row])
    ),
    plansById: new Map(plans.filter((row): row is PlanOut => row != null).map((row) => [row.id, row])),
    goalsById: new Map(goals.map((goal) => [goal.id, goal])),
    progressById: new Map(progress.map((row) => [row.goal_id, row])),
    rateByCode,
    checkpoints,
  };
}

function getCreatedCardsData(refs: CreatedCardRef[]): Promise<LoadedCards> {
  const key = createdCardsKey(refs);
  const cached = createdCardsCache.get(key);
  if (cached) return Promise.resolve(cached);
  return cachedRequest(
    `ai-chat:created-cards:${key}`,
    async () => {
      const data = await fetchCreatedCardsData(refs);
      createdCardsCache.set(key, data);
      return data;
    },
    10_000
  );
}

/** Прогревает данные карточек до показа ленты, чтобы карточки не появлялись скачком. */
export async function preloadAiChatCreatedCards(cards: AiEntityCard[] | undefined) {
  const refs = cardRefs(cards);
  if (!refs.length) return;
  try {
    await getCreatedCardsData(refs);
  } catch {
    /* ошибки игнорируем — компонент повторит загрузку сам */
  }
}

/** Карточки созданных сущностей в том же виде, что в общих списках. */
export function AiChatCreatedCards({ cards }: { cards: AiEntityCard[] | undefined }) {
  const refs = useMemo(() => cardRefs(cards), [cards]);
  const router = useRouter();
  const { accountingStartDate } = useAccountingStart();
  const { timezone } = useDisplayTimezone();
  const { baseCurrency } = useBaseCurrency();
  const refsKey = createdCardsKey(refs);
  const [loadedState, setLoadedState] = useState<{
    key: string;
    data: LoadedCards;
  } | null>(() => {
    const cached = createdCardsCache.get(refsKey);
    return cached ? { key: refsKey, data: cached } : null;
  });
  const loaded =
    loadedState?.key === refsKey
      ? loadedState.data
      : createdCardsCache.get(refsKey) ?? null;

  useEffect(() => {
    if (!refs.length) return;
    if (createdCardsCache.has(refsKey)) return;
    let cancelled = false;
    void getCreatedCardsData(refs)
      .then((loadedData) => {
        if (cancelled) return;
        setLoadedState({ key: refsKey, data: loadedData });
      })
      .catch(() => {
        if (!cancelled && !createdCardsCache.has(refsKey)) setLoadedState(null);
      });

    return () => {
      cancelled = true;
    };
  }, [refs, refsKey]);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(loaded?.categories ?? []),
    [loaded?.categories]
  );
  const categoryDescendants = useMemo(
    () => buildCategoryDescendants(loaded?.categories ?? []),
    [loaded?.categories]
  );

  if (!refs.length || !loaded) return null;

  const itemName = (id: number | null | undefined) => {
    if (!id) return "-";
    return loaded.itemsById.get(id)?.name ?? `#${id}`;
  };
  const getItemCounterparty = (id: number | null | undefined) => {
    if (!id) return null;
    const cpId = loaded.itemsById.get(id)?.counterparty_id;
    if (!cpId) return null;
    return loaded.counterpartiesById.get(cpId) ?? null;
  };
  const getCategoryLines = (categoryId: number | null): [string, string, string] => {
    const parts = categoryId ? categoryLookup.idToPath.get(categoryId) ?? [] : [];
    return [
      parts[0] || CATEGORY_PLACEHOLDER,
      parts[1] || CATEGORY_PLACEHOLDER,
      parts[2] || CATEGORY_PLACEHOLDER,
    ];
  };
  const getRateToBase = (code: string | null | undefined): number | null => {
    const from = (code ?? "RUB").toUpperCase();
    if (from === baseCurrency) return 1;
    const fromRate = from === "RUB" ? 1 : loaded.rateByCode[from];
    const baseRate =
      baseCurrency === "RUB" ? 1 : loaded.rateByCode[baseCurrency];
    if (
      fromRate == null ||
      baseRate == null ||
      fromRate <= 0 ||
      baseRate <= 0
    ) {
      return null;
    }
    return fromRate / baseRate;
  };
  const getRubEquivalentCents = (tx: TransactionOut, code: string) => {
    const rate = getRateToBase(code);
    if (rate == null) return null;
    return Math.round(tx.amount * rate);
  };
  const getItemDisplayBalanceCents = (item: ItemOut) => {
    if (isBankCardItem(item) && item.card_account_id) {
      const linked = loaded.itemsById.get(item.card_account_id);
      if (linked) {
        return getItemPrimaryValueCents(linked, loaded.rateByCode[linked.currency_code ?? "RUB"]);
      }
    }
    return getItemPrimaryValueCents(item, loaded.rateByCode[item.currency_code ?? "RUB"]);
  };
  const latestCheckpoint = (itemId: number) => {
    let newest: BalanceCheckpointWithItemOut | null = null;
    for (const checkpoint of loaded.checkpoints) {
      if (checkpoint.item_id !== itemId) continue;
      if (!newest || newest.checkpoint_at < checkpoint.checkpoint_at) newest = checkpoint;
    }
    if (!newest) return null;
    return {
      status: newest.status,
      daysAgo: daysAgoInTimezone(newest.checkpoint_at, timezone),
    };
  };

  return (
    <div className="flex flex-col gap-3 pt-1">
      {refs.map((ref) => {
        if (ref.kind === "item") {
          const item = loaded.itemsById.get(ref.id);
          if (!item) return null;
          const counterparty =
            item.counterparty_id != null
              ? loaded.counterpartiesById.get(item.counterparty_id) ?? null
              : null;
          return (
            <div
              key={`item-${ref.id}`}
              className="w-full overflow-hidden rounded-[10px] p-4"
              style={{ backgroundColor: MODAL_BG }}
            >
              <Table className="table-fixed w-full border-separate border-spacing-0 [&_tr]:border-b-0">
                <TableBody className="[&_tr]:bg-transparent [&_tr:hover]:bg-transparent">
                  <AssetCard
                    item={item}
                    layout="tableRow"
                    accountingStartDate={accountingStartDate}
                    rate={getRateToBase(item.currency_code)}
                    rubEquivalent={primaryValueRubCents(item, loaded.rateByCode, baseCurrency)}
                    showRubEquivalent={(item.currency_code ?? "RUB").toUpperCase() !== baseCurrency}
                    primaryValueLabel={getPrimaryValueLabel(item.primary_value_kind)}
                    counterparty={counterparty}
                    counterpartiesById={loaded.counterpartiesById}
                    getItemDisplayBalanceCents={getItemDisplayBalanceCents}
                    latestCheckpoint={latestCheckpoint(item.id)}
                    onNavigate={(next) => router.push(`/assets/${next.id}`)}
                  />
                </TableBody>
              </Table>
            </div>
          );
        }

        if (ref.kind === "transaction") {
          const tx = loaded.transactionsById.get(ref.id);
          if (!tx) return null;
          return (
            <TransactionMobileCard
              key={`transaction-${ref.id}`}
              tx={tx}
              counterparty={
                tx.counterparty_id ? loaded.counterpartiesById.get(tx.counterparty_id) ?? null : null
              }
              itemName={itemName}
              categoryLookup={categoryLookup}
              getCategoryLines={getCategoryLines}
              itemsById={loaded.itemsById}
              getItemCounterparty={getItemCounterparty}
              apiBase={API_BASE}
              getRubEquivalentCents={getRubEquivalentCents}
              dateContext="list"
            />
          );
        }

        if (ref.kind === "plan") {
          const plan = loaded.plansById.get(ref.id);
          if (!plan) return null;
          return (
            <PlanCard
              key={`plan-${ref.id}`}
              plan={plan}
              variant="mobile"
              onOpen={(next) => router.push(`/financial-planning/${next.id}`)}
            />
          );
        }

        if (ref.kind === "goal") {
          const goal = loaded.goalsById.get(ref.id);
          if (!goal) return null;
          const progress = loaded.progressById.get(goal.id);
          const amount = progress?.amount_cents ?? progress?.rub_cents ?? 0;
          const amountBase = progress?.rub_cents ?? amount;
          const scope = categoryLookup.idToScope?.get(goal.category_id);
          return (
            <GoalCard
              key={`goal-${ref.id}`}
              goal={goal}
              isIncomeGoal={scope === "INCOME"}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              categoryPathLabel={categoryPathLabel(categoryLookup, goal.category_id)}
              categoryDescendants={categoryDescendants}
              txs={[]}
              history={loaded.progressById.get(goal.id)?.history ?? []}
              currentAmount={amount}
              currentAmountBase={amountBase}
              currentProgress={goal.amount > 0 ? amount / goal.amount : 0}
              onOpen={(next) => router.push(`/budgets/${next.id}`)}
              variant="mobile"
            />
          );
        }

        if (ref.kind === "category") {
          const node = findCategoryNode(loaded.categories, ref.id);
          if (!node) return null;
          const path = categoryLookup.idToPath.get(node.id) ?? [];
          const depth = Math.max(0, path.length - 1);
          return (
            <CategoryCard
              key={`category-${ref.id}`}
              node={{ ...node, children: [] }}
              depth={depth}
              parentName={depth > 0 ? path[depth - 1] ?? null : null}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              variant="mobile"
              onOpen={(next) => router.push(`/categories/${next.id}`)}
            />
          );
        }

        if (ref.kind === "counterparty") {
          const counterparty = loaded.counterpartiesById.get(ref.id);
          if (!counterparty) return null;
          return (
            <CounterpartyMobileCard
              key={`counterparty-${ref.id}`}
              counterparty={counterparty}
              onNavigate={(next) => router.push(`/counterparties/${next.id}`)}
            />
          );
        }

        return null;
      })}
    </div>
  );
}
