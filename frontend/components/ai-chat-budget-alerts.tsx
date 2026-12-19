"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { AiChatViewLink, CHAT_CARD_LIMIT } from "@/components/ai-chat-card-limit";
import { GoalCard } from "@/components/goal-card";
import {
  API_BASE,
  fetchBudgetProgress,
  fetchBudgets,
  fetchCategories,
  type AiEntityCard,
  type BudgetOut,
  type BudgetProgress,
} from "@/lib/api";
import {
  buildCategoryDescendants,
  buildCategoryLookup,
  type CategoryNode,
} from "@/lib/categories";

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

export function AiChatBudgetAlerts({ ids }: { ids: number[] }) {
  const router = useRouter();
  const [goals, setGoals] = useState<BudgetOut[]>([]);
  const [progressById, setProgressById] = useState<Map<number, BudgetProgress>>(new Map());
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const idsKey = ids.join(",");
  const overLimit = ids.length > CHAT_CARD_LIMIT;

  useEffect(() => {
    let cancelled = false;
    if (overLimit) return;
    void (async () => {
      try {
        const [nextGoals, progress, nextCategories] = await Promise.all([
          fetchBudgets({ include_deleted: true }),
          fetchBudgetProgress({ include_deleted: true, include_history: true }),
          fetchCategories(),
        ]);
        if (cancelled) return;
        setGoals(nextGoals);
        setProgressById(new Map(progress.map((row) => [row.goal_id, row])));
        setCategories(nextCategories);
      } catch {
        if (!cancelled) setGoals([]);
      }
    })();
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
        const amount = progressById.get(goal.id)?.rub_cents ?? 0;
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
            currentProgress={goal.amount > 0 ? amount / goal.amount : 0}
            onOpen={(next) => router.push(`/budgets/${next.id}`)}
            variant="mobile"
          />
        );
      })}
    </div>
  );
}
