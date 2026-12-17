"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";

import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { EmptyState } from "@/components/empty-state";
import { FilterResetButton } from "@/components/filter-reset-button";
import { MobileAddPlanWizard } from "@/components/mobile-add-plan-wizard";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { PlanningMobileFiltersForm } from "@/components/planning-mobile-filters-form";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import {
  PlanCard,
  PlanMobileCardSkeleton,
  PlanSummaryCard,
  PlanSummaryCardSkeleton,
  type PlanMetricFilter,
} from "@/components/plan-card";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar-context";
import { DIRECTION_CHIP_ACTIVE_COLORS } from "@/components/mobile-filter-chips";
import { usePageFiltersReset } from "@/hooks/use-page-filters-reset";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  API_BASE,
  fetchAllTransactionsPaged,
  fetchCategories,
  fetchCounterparties,
  fetchItems,
  fetchPlans,
  type CounterpartyOut,
  type ItemOut,
  type PlanDirection,
  type PlanOut,
  type TransactionDirection,
  type TransactionOut,
} from "@/lib/api";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import { parseRubToCents } from "@/lib/format-rub";
import {
  clearPageFilters,
  loadPageFilters,
  savePageFilters,
} from "@/lib/page-filters-persistence";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { cn } from "@/lib/utils";
import { openAssistantWithPrompt } from "@/lib/assistant-prompt";
import { useOnboarding } from "@/components/onboarding-context";

const PLANNING_FILTERS_KEY = "finapp.filters.financial-planning";
const PLANNING_FILTERS_VERSION = 1;

type PersistedPlanningFilters = {
  v: number;
  name?: string;
  directions?: PlanDirection[];
  amountFrom?: string;
  amountTo?: string;
  itemIds?: number[];
  categoryKeys?: string[];
  counterpartyIds?: number[];
  comment?: string;
  onlyWithOverdue?: boolean;
  showActive?: boolean;
  showDeleted?: boolean;
};

const CATEGORY_PLACEHOLDER = "-";

function normalizeCategoryValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
  return trimmed;
}

export default function FinancialPlanningPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const { activeStep, isWizardOpen } = useOnboarding();
  const { filtersSlotId, openFilters } = useSidebar();
  const showOnboardingPlanCta = isWizardOpen && activeStep?.key === "planning";

  const [plans, setPlans] = useState<PlanOut[]>([]);
  const [items, setItems] = useState<ItemOut[]>([]);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [planTxs, setPlanTxs] = useState<TransactionOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [selectedDirections, setSelectedDirections] = useState<Set<TransactionDirection>>(
    () => new Set()
  );
  const [filterAmountFrom, setFilterAmountFrom] = useState("");
  const [filterAmountTo, setFilterAmountTo] = useState("");
  const [selectedItemFilterIds, setSelectedItemFilterIds] = useState<Set<number>>(
    () => new Set()
  );
  const [selectedCategoryFilterKeys, setSelectedCategoryFilterKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedCounterpartyFilterIds, setSelectedCounterpartyFilterIds] = useState<
    Set<number>
  >(() => new Set());
  const [commentFilter, setCommentFilter] = useState("");
  const [onlyWithOverdue, setOnlyWithOverdue] = useState(false);
  const [showActivePlans, setShowActivePlans] = useState(true);
  const [showDeletedPlans, setShowDeletedPlans] = useState(false);
  const [filtersHydrated, setFiltersHydrated] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!session) {
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [plansData, itemsData, categoriesData, counterpartiesData] = await Promise.all([
        fetchPlans(),
        fetchItems(),
        fetchCategories(),
        fetchCounterparties(),
      ]);
      setPlans(plansData);
      setItems(itemsData);
      setCategoryNodes(categoriesData);
      setCounterparties(counterpartiesData);

      const planIds = plansData.map((p) => p.id);
      if (planIds.length === 0) {
        setPlanTxs([]);
      } else {
        try {
          const txs = await fetchAllTransactionsPaged({ plan_ids: planIds });
          setPlanTxs(txs);
        } catch {
          setPlanTxs([]);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить планы платежей");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(() => load(true));

  useEffect(() => {
    const saved = loadPageFilters<PersistedPlanningFilters>(
      PLANNING_FILTERS_KEY,
      PLANNING_FILTERS_VERSION
    );
    if (saved) {
      setFilterName(saved.name ?? "");
      setSelectedDirections(new Set(saved.directions ?? []));
      setFilterAmountFrom(saved.amountFrom ?? "");
      setFilterAmountTo(saved.amountTo ?? "");
      setSelectedItemFilterIds(new Set(saved.itemIds ?? []));
      setSelectedCategoryFilterKeys(new Set(saved.categoryKeys ?? []));
      setSelectedCounterpartyFilterIds(new Set(saved.counterpartyIds ?? []));
      setCommentFilter(saved.comment ?? "");
      setOnlyWithOverdue(Boolean(saved.onlyWithOverdue));
      setShowActivePlans(saved.showActive !== false);
      setShowDeletedPlans(Boolean(saved.showDeleted));
      if ((saved.name ?? "").trim()) setMobileSearchOpen(true);
    }
    setFiltersHydrated(true);
  }, []);

  const hasAnyFilter =
    Boolean(filterName.trim()) ||
    selectedDirections.size > 0 ||
    Boolean(filterAmountFrom.trim()) ||
    Boolean(filterAmountTo.trim()) ||
    selectedItemFilterIds.size > 0 ||
    selectedCategoryFilterKeys.size > 0 ||
    selectedCounterpartyFilterIds.size > 0 ||
    Boolean(commentFilter.trim()) ||
    onlyWithOverdue ||
    !showActivePlans ||
    showDeletedPlans;

  useEffect(() => {
    if (!filtersHydrated) return;
    if (!hasAnyFilter) {
      clearPageFilters(PLANNING_FILTERS_KEY);
      return;
    }
    const payload: PersistedPlanningFilters = {
      v: PLANNING_FILTERS_VERSION,
      name: filterName,
      directions: Array.from(selectedDirections).filter(
        (d): d is PlanDirection => d === "INCOME" || d === "EXPENSE"
      ),
      amountFrom: filterAmountFrom,
      amountTo: filterAmountTo,
      itemIds: Array.from(selectedItemFilterIds),
      categoryKeys: Array.from(selectedCategoryFilterKeys),
      counterpartyIds: Array.from(selectedCounterpartyFilterIds),
      comment: commentFilter,
      onlyWithOverdue,
      showActive: showActivePlans,
      showDeleted: showDeletedPlans,
    };
    savePageFilters(PLANNING_FILTERS_KEY, payload);
  }, [
    filtersHydrated,
    hasAnyFilter,
    filterName,
    selectedDirections,
    filterAmountFrom,
    filterAmountTo,
    selectedItemFilterIds,
    selectedCategoryFilterKeys,
    selectedCounterpartyFilterIds,
    commentFilter,
    onlyWithOverdue,
    showActivePlans,
    showDeletedPlans,
  ]);

  const resetAllFilters = useCallback(() => {
    setFilterName("");
    setSelectedDirections(new Set());
    setFilterAmountFrom("");
    setFilterAmountTo("");
    setSelectedItemFilterIds(new Set());
    setSelectedCategoryFilterKeys(new Set());
    setSelectedCounterpartyFilterIds(new Set());
    setCommentFilter("");
    setOnlyWithOverdue(false);
    setShowActivePlans(true);
    setShowDeletedPlans(false);
    setMobileSearchOpen(false);
    clearPageFilters(PLANNING_FILTERS_KEY);
  }, []);

  usePageFiltersReset(hasAnyFilter ? resetAllFilters : null);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const counterpartiesById = useMemo(() => {
    const map = new Map<number, CounterpartyOut>();
    for (const cp of counterparties) map.set(cp.id, cp);
    return map;
  }, [counterparties]);

  const getCounterpartyForItemId = useCallback(
    (itemId: number) => {
      const item = items.find((i) => i.id === itemId);
      if (!item?.counterparty_id) return null;
      return counterpartiesById.get(item.counterparty_id) ?? null;
    },
    [items, counterpartiesById]
  );

  const planMembership = useMemo(() => {
    const itemIdsByPlan = new Map<number, Set<number>>();
    const categoryIdsByPlan = new Map<number, Set<number>>();
    const categoryKeysByPlan = new Map<number, Set<string>>();
    const counterpartyIdsByPlan = new Map<number, Set<number>>();
    const itemTxCounts = new Map<number, number>();
    const counterpartyTxCounts = new Map<number, number>();

    for (const tx of planTxs) {
      const planId = tx.plan_id;
      if (planId == null) continue;

      let itemSet = itemIdsByPlan.get(planId);
      if (!itemSet) {
        itemSet = new Set();
        itemIdsByPlan.set(planId, itemSet);
      }
      itemSet.add(tx.primary_item_id);
      itemTxCounts.set(
        tx.primary_item_id,
        (itemTxCounts.get(tx.primary_item_id) ?? 0) + 1
      );

      if (tx.category_id != null) {
        let catSet = categoryIdsByPlan.get(planId);
        if (!catSet) {
          catSet = new Set();
          categoryIdsByPlan.set(planId, catSet);
        }
        catSet.add(tx.category_id);

        const path = categoryLookup.idToPath.get(tx.category_id) ?? [];
        const key = makeCategoryPathKey(
          normalizeCategoryValue(path[0] ?? ""),
          normalizeCategoryValue(path[1] ?? ""),
          normalizeCategoryValue(path[2] ?? "")
        );
        if (key) {
          let keySet = categoryKeysByPlan.get(planId);
          if (!keySet) {
            keySet = new Set();
            categoryKeysByPlan.set(planId, keySet);
          }
          keySet.add(key);
        }
      }

      if (tx.counterparty_id != null) {
        let cpSet = counterpartyIdsByPlan.get(planId);
        if (!cpSet) {
          cpSet = new Set();
          counterpartyIdsByPlan.set(planId, cpSet);
        }
        cpSet.add(tx.counterparty_id);
        counterpartyTxCounts.set(
          tx.counterparty_id,
          (counterpartyTxCounts.get(tx.counterparty_id) ?? 0) + 1
        );
      }
    }

    return {
      itemIdsByPlan,
      categoryIdsByPlan,
      categoryKeysByPlan,
      counterpartyIdsByPlan,
      itemTxCounts,
      counterpartyTxCounts,
    };
  }, [planTxs, categoryLookup.idToPath]);

  const visiblePlans = useMemo(() => {
    const nameNorm = filterName.trim().toLowerCase();
    const commentNorm = commentFilter.trim().toLowerCase();
    const amountFromCents = filterAmountFrom.trim()
      ? parseRubToCents(filterAmountFrom)
      : NaN;
    const amountToCents = filterAmountTo.trim() ? parseRubToCents(filterAmountTo) : NaN;
    const planDirections = new Set(
      [...selectedDirections].filter((d): d is PlanDirection => d === "INCOME" || d === "EXPENSE")
    );

    return plans.filter((plan) => {
      const isDeleted = Boolean(plan.deleted_at);
      if (isDeleted && !showDeletedPlans) return false;
      if (!isDeleted && !showActivePlans) return false;

      if (nameNorm && !plan.name.toLowerCase().includes(nameNorm)) return false;
      if (
        commentNorm &&
        !(plan.comment ?? "").toLowerCase().includes(commentNorm)
      ) {
        return false;
      }
      if (planDirections.size > 0 && !planDirections.has(plan.direction)) return false;
      if (
        Number.isFinite(amountFromCents) &&
        plan.planned_amount_minor < amountFromCents
      ) {
        return false;
      }
      if (
        Number.isFinite(amountToCents) &&
        plan.planned_amount_minor > amountToCents
      ) {
        return false;
      }
      if (onlyWithOverdue && plan.overdue_count <= 0) return false;

      if (selectedItemFilterIds.size > 0) {
        const itemIds = planMembership.itemIdsByPlan.get(plan.id);
        if (!itemIds || ![...selectedItemFilterIds].some((id) => itemIds.has(id))) {
          return false;
        }
      }

      if (selectedCategoryFilterKeys.size > 0) {
        const keys = planMembership.categoryKeysByPlan.get(plan.id);
        if (
          !keys ||
          ![...selectedCategoryFilterKeys].some((key) => keys.has(key))
        ) {
          return false;
        }
      }

      if (selectedCounterpartyFilterIds.size > 0) {
        const cpIds = planMembership.counterpartyIdsByPlan.get(plan.id);
        if (
          !cpIds ||
          ![...selectedCounterpartyFilterIds].some((id) => cpIds.has(id))
        ) {
          return false;
        }
      }

      return true;
    });
  }, [
    plans,
    filterName,
    commentFilter,
    filterAmountFrom,
    filterAmountTo,
    selectedDirections,
    onlyWithOverdue,
    showActivePlans,
    showDeletedPlans,
    selectedItemFilterIds,
    selectedCategoryFilterKeys,
    selectedCounterpartyFilterIds,
    planMembership,
  ]);

  const totals = useMemo(() => {
    return visiblePlans.reduce(
      (acc, plan) => {
        acc.planned += plan.planned_amount_minor;
        acc.realized += plan.realized_amount_minor;
        acc.due += plan.due_amount_minor ?? 0;
        acc.overdue += plan.overdue_count;
        acc.upcoming += plan.upcoming_count;
        acc.overdueAmount += plan.overdue_amount_minor ?? 0;
        acc.upcomingAmount += plan.upcoming_amount_minor ?? 0;
        acc.realizedCount += plan.realized_count;
        return acc;
      },
      {
        planned: 0,
        realized: 0,
        due: 0,
        overdue: 0,
        upcoming: 0,
        overdueAmount: 0,
        upcomingAmount: 0,
        realizedCount: 0,
      }
    );
  }, [visiblePlans]);

  const openSummaryTransactions = (
    filter: Exclude<PlanMetricFilter, "total">
  ) => {
    const params = new URLSearchParams();
    params.set("preset", "plan");
    params.set("plan_filter", filter);
    router.push(`/transactions?${params.toString()}`);
  };

  const toggleQuickDirection = (value: PlanDirection) => {
    const next = new Set(selectedDirections);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setSelectedDirections(next);
  };

  return (
    <div className="flex-1 min-w-0">
      {mounted &&
        typeof document !== "undefined" &&
        (() => {
          const el = document.getElementById(filtersSlotId);
          return el
            ? createPortal(
                <div className="space-y-4 py-2">
                  {hasAnyFilter ? (
                    <FilterResetButton onClick={resetAllFilters} />
                  ) : null}
                  <PlanningMobileFiltersForm
                    selectedDirections={selectedDirections}
                    setSelectedDirections={setSelectedDirections}
                    filterAmountFrom={filterAmountFrom}
                    setFilterAmountFrom={setFilterAmountFrom}
                    filterAmountTo={filterAmountTo}
                    setFilterAmountTo={setFilterAmountTo}
                    items={items}
                    selectedItemFilterIds={selectedItemFilterIds}
                    setSelectedItemFilterIds={setSelectedItemFilterIds}
                    itemTxCounts={planMembership.itemTxCounts}
                    getCounterpartyForItemId={getCounterpartyForItemId}
                    apiBase={API_BASE}
                    categoryNodes={categoryNodes}
                    selectedCategoryFilterKeys={selectedCategoryFilterKeys}
                    setSelectedCategoryFilterKeys={setSelectedCategoryFilterKeys}
                    normalizeCategoryValue={normalizeCategoryValue}
                    counterparties={counterparties}
                    selectedCounterpartyFilterIds={selectedCounterpartyFilterIds}
                    setSelectedCounterpartyFilterIds={setSelectedCounterpartyFilterIds}
                    counterpartyTxCounts={planMembership.counterpartyTxCounts}
                    commentFilter={commentFilter}
                    setCommentFilter={setCommentFilter}
                    onlyWithOverdue={onlyWithOverdue}
                    setOnlyWithOverdue={setOnlyWithOverdue}
                    showActivePlans={showActivePlans}
                    setShowActivePlans={setShowActivePlans}
                    showDeletedPlans={showDeletedPlans}
                    setShowDeletedPlans={setShowDeletedPlans}
                  />
                </div>,
                el
              )
            : null;
        })()}

      <div className={cn(CONTENT_WIDTH_CLASS, "pt-0")}>
        <MobileProfileHeader
          searchOpen={mobileSearchOpen}
          onToggleSearch={() => {
            setMobileSearchOpen((open) => {
              if (open) setFilterName("");
              return !open;
            });
          }}
          searchValue={filterName}
          onSearchChange={setFilterName}
          searchAriaLabel="Поиск планов платежей"
          onAdd={() => setCreateOpen(true)}
          addAriaLabel="Пустой план платежей"
        />
        <SimpleMobileFilterBar
          filtersActive={hasAnyFilter}
          onOpenFilters={openFilters}
        >
          <QuickFilterChip
            label="Доход"
            active={selectedDirections.has("INCOME")}
            activeColor={DIRECTION_CHIP_ACTIVE_COLORS.INCOME}
            onClick={() => toggleQuickDirection("INCOME")}
          />
          <QuickFilterChip
            label="Расход"
            active={selectedDirections.has("EXPENSE")}
            activeColor={DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE}
            onClick={() => toggleQuickDirection("EXPENSE")}
          />
          <QuickFilterChip
            label="Просрочено"
            active={onlyWithOverdue}
            activeColor={RED}
            onClick={() => setOnlyWithOverdue((v) => !v)}
          />
        </SimpleMobileFilterBar>

        {error ? (
          <p className="mb-3 text-sm" style={{ color: RED }}>
            {error}
          </p>
        ) : null}

        {showOnboardingPlanCta ? (
          <div
            className="mb-4 overflow-hidden rounded-[10px] p-4"
            style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
          >
            <p className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
              Сделаем план платежей?
            </p>
            <p className="mt-1 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              После активов и факта удобно спланировать регулярные операции через ИИ —
              зарплату, аренду, платежи по кредиту.
            </p>
            <Button
              className="mt-3 rounded-[9px] border-0 text-sm font-normal"
              style={{ backgroundColor: ACCENT, color: "white" }}
              onClick={() =>
                openAssistantWithPrompt(
                  router,
                  "Я на шаге онбординга «Планы платежей». Давай создадим первый план платежей: зарплата, аренда или платежи по активам. Уточни детали и создай план с PLANNED-транзакциями."
                )
              }
            >
              <Sparkles className="mr-2 h-4 w-4" />
              Спланировать через ИИ
            </Button>
          </div>
        ) : null}

        {loading ? (
          <div
            className="mt-8 flex flex-col gap-3"
            aria-busy
            aria-label="Загрузка планов платежей"
          >
            <PlanSummaryCardSkeleton variant="mobile" />
            {[1, 2, 3].map((idx) => (
              <PlanMobileCardSkeleton key={idx} />
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="mt-8">
            <EmptyState message="Пока нет планов платежей. Создайте через ИИ: зарплата, аренда, кредит…" />
          </div>
        ) : visiblePlans.length === 0 ? (
          <div className="mt-8">
            <EmptyState message="Нет планов по выбранным фильтрам." />
          </div>
        ) : (
          <div className="mt-8 flex flex-col gap-3">
            <PlanSummaryCard
              planned={totals.planned}
              realized={totals.realized}
              dueAmount={totals.due}
              realizedCount={totals.realizedCount}
              overdue={totals.overdue}
              upcoming={totals.upcoming}
              overdueAmount={totals.overdueAmount}
              upcomingAmount={totals.upcomingAmount}
              variant="mobile"
              onMetricClick={openSummaryTransactions}
            />

            {visiblePlans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                variant="mobile"
                onOpen={(p) => router.push(`/financial-planning/${p.id}`)}
              />
            ))}
          </div>
        )}
      </div>

      <MobileAddPlanWizard
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSuccess={async (created, meta) => {
          await load();
          if (meta?.openAssistant) return;
          router.push(`/financial-planning/${created.id}`);
        }}
      />
    </div>
  );
}
