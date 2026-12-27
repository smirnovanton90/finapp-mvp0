"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { AiChatViewLink, CHAT_CARD_LIMIT } from "@/components/ai-chat-card-limit";
import { GoalCard } from "@/components/goal-card";
import {
  API_BASE,
  type AiEntityCard,
  type BudgetOut,
  type BudgetProgress,
} from "@/lib/api";
import {
  loadAiChatBudgetProgress,
  loadAiChatBudgets,
  loadAiChatCategories,
} from "@/lib/ai-chat-card-data";
import {
  buildCategoryDescendants,
  buildCategoryLookup,
  type CategoryNode,
} from "@/lib/categories";
import { cachedRequest } from "@/lib/request-cache";

const CATEGORY_PLACEHOLDER = "-";

export function budgetAlertIds(cards: AiEntityCard[] | undefined): number[] | null {
  const card = cards?.find((entry) => entry.kind === "budget_alerts");
  const raw = card?.payload?.ids;
  if (!Array.isArray(raw)) return null;
  const ids = raw
    .map((value) => (typeof value === "number" ? value : Number(value)))
    .filter((id) => Number.isFinite(id) && id > 0);
  return ids.length ? ids : null;
}

function categoryPathLabel(
  lookup: ReturnType<typeof buildCategoryLookup>,
  categoryId: number | null
) {
  if (!categoryId) return "-";
  const parts = lookup.idToPath.get(categoryId) ?? [];
  const label = parts
    .map((part) => part?.trim())
    .filter((part) => part && part !== CATEGORY_PLACEHOLDER)
    .join(" / ");
  return label || "-";
}

type BudgetAlertsCache = {
  goals: BudgetOut[];
  progressById: Map<number, BudgetProgress>;
  categories: CategoryNode[];
};

const budgetAlertsCache = new Map<string, BudgetAlertsCache>();

function getBudgetAlertsData(idsKey: string): Promise<BudgetAlertsCache> {
  return cachedRequest(
    `ai-chat:budget-alerts:${idsKey}`,
    async () => {
      const [goals, progress, categories] = await Promise.all([
        loadAiChatBudgets(),
        loadAiChatBudgetProgress(),
        loadAiChatCategories(),
      ]);
      return {
        goals,
        progressById: new Map(progress.map((row) => [row.goal_id, row])),
        categories,
      };
    },
    10_000
  );
}

/** Прогревает данные бюджетных алертов до показа ленты. */
export async function preloadAiChatBudgetAlerts(ids: number[]) {
  const idsKey = ids.join(",");
  if (ids.length > CHAT_CARD_LIMIT || budgetAlertsCache.has(idsKey)) return;
  try {
    budgetAlertsCache.set(idsKey, await getBudgetAlertsData(idsKey));
  } catch {
    /* ошибки игнорируем */
  }
}

export function AiChatBudgetAlerts({ ids }: { ids: number[] }) {
  const router = useRouter();
  const idsKey = ids.join(",");
  const overLimit = ids.length > CHAT_CARD_LIMIT;
  const [goals, setGoals] = useState<BudgetOut[]>(
    () => budgetAlertsCache.get(idsKey)?.goals ?? []
  );
  const [progressById, setProgressById] = useState<Map<number, BudgetProgress>>(
    () => budgetAlertsCache.get(idsKey)?.progressById ?? new Map()
  );
  const [categories, setCategories] = useState<CategoryNode[]>(
    () => budgetAlertsCache.get(idsKey)?.categories ?? []
  );

  useEffect(() => {
    if (overLimit) return;
    const apply = (next: BudgetAlertsCache) => {
      setGoals(next.goals);
      setProgressById(next.progressById);
      setCategories(next.categories);
    };
    const cached = budgetAlertsCache.get(idsKey);
    if (cached) {
      apply(cached);
      return;
    }
    let cancelled = false;
    void getBudgetAlertsData(idsKey)
      .then((next) => {
        if (cancelled) return;
        budgetAlertsCache.set(idsKey, next);
        apply(next);
      })
      .catch(() => {
        if (!cancelled && !budgetAlertsCache.has(idsKey)) setGoals([]);
      });
    return () => {
      cancelled = true;
    };
  }, [idsKey, overLimit]);

  const categoryLookup = useMemo(() => buildCategoryLookup(categories), [categories]);
  const categoryDescendants = useMemo(
    () => buildCategoryDescendants(categories),
    [categories]
  );
  const goalsById = useMemo(() => new Map(goals.map((goal) => [goal.id, goal])), [goals]);

  if (overLimit) {
    return <AiChatViewLink href="/budgets" />;
  }

  return (
    <div className="flex flex-col gap-3 pt-1">
      {ids.map((id) => {
        const goal = goalsById.get(id);
        if (!goal) return null;
        const progress = progressById.get(goal.id);
        const amount = progress?.amount_cents ?? progress?.rub_cents ?? 0;
        const amountBase = progress?.rub_cents ?? amount;
        const scope = categoryLookup.idToScope?.get(goal.category_id);
        return (
          <GoalCard
            key={goal.id}
            goal={goal}
            isIncomeGoal={scope === "INCOME"}
            categoryLookup={categoryLookup}
            apiBase={API_BASE}
            categoryPathLabel={categoryPathLabel(categoryLookup, goal.category_id)}
            categoryDescendants={categoryDescendants}
            txs={[]}
            history={progressById.get(goal.id)?.history ?? []}
            currentAmount={amount}
            currentAmountBase={amountBase}
            currentProgress={goal.amount > 0 ? amount / goal.amount : 0}
            onOpen={(next) => router.push(`/budgets/${next.id}`)}
            variant="mobile"
          />
        );
      })}
    </div>
  );
}
