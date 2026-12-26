"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { todayDateKey } from "@/lib/timezone";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useBaseCurrency } from "@/components/base-currency-context";
import { CurrencySelectField } from "@/components/currency-select-field";
import { Gauge } from "lucide-react";

import { ConfirmModal } from "@/components/confirm-modal";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { CreateCategoryModal } from "@/components/create-category-modal";
import { CreateCounterpartyModal } from "@/components/create-counterparty-modal";
import { Badge } from "@/components/ui/badge";
import { buildCategoryPaths, CategorySelector } from "@/components/category-selector";
import { FormModal } from "@/components/form-modal";
import { MobileAddGoalWizard } from "@/components/mobile-add-goal-wizard";
import { TextField, DateField, SelectField } from "@/components/ui/form-field";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/empty-state";
import {
  buildCategoryDescendants,
  buildCategoryLookup,
  buildCategoryMaps,
  CategoryNode,
  makeCategoryPathKey,
} from "@/lib/categories";
import type { CategoryScope } from "@/lib/categories";
import {
  API_BASE,
  createBudget,
  deleteBudget,
  fetchCategories,
  fetchBudgets,
  fetchBudgetProgress,
  fetchAllTransactionsPaged,
  fetchCounterparties,
  fetchCurrencies,
  BudgetCreate,
  BudgetOut,
  BudgetPeriod,
  BudgetProgress,
  CurrencyOut,
  TransactionOut,
  updateBudget,
} from "@/lib/api";
import { useOnboarding } from "@/components/onboarding-context";
import { FilterResetButton } from "@/components/filter-reset-button";
import {
  GoalsMobileFiltersForm,
  type BudgetDirectionFilter,
} from "@/components/goals-mobile-filters-form";
import { DIRECTION_CHIP_ACTIVE_COLORS } from "@/components/mobile-filter-chips";
import { FILTER_CHIP_ICON_SRC, QuickFilterChip } from "@/components/quick-filter-chip";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { usePageFiltersReset } from "@/hooks/use-page-filters-reset";
import { loadPageFilters, savePageFilters } from "@/lib/page-filters-persistence";
import { GoalCard, GoalMobileCardSkeleton } from "@/components/goal-card";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import { formatRubInput, normalizeRubOnBlur, parseRubToCents, formatCentsForInput } from "@/lib/format-rub";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { matchesCreatorFilter } from "@/lib/entity-source";

const CATEGORY_PLACEHOLDER = "-";
const GOALS_FILTERS_STORAGE_KEY = "finatik.goals.filters";
const GOALS_FILTERS_VERSION = 1;

type PersistedGoalsFilters = {
  v: number;
  name: string;
  amountFrom: string;
  amountTo: string;
  direction?: BudgetDirectionFilter[];
  period: BudgetPeriod[];
  categoryIds: number[];
  counterpartyIds: number[];
  comment: string;
  status: string[];
  creator?: string[];
};
const CATEGORY_PATH_SEPARATOR = " / ";

type CategoryPathOption = {
  l1: string;
  l2: string;
  l3: string;
  label: string;
  searchKey: string;
};

function formatDateLabel(dateKey: string) {
  const [year, month, day] = dateKey.split("-");
  return `${day}.${month}.${year}`;
}

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTodayKey() {
  return todayDateKey();
}

function normalizeCategory(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
}

function formatCategoryPath(l1: string, l2: string, l3: string) {
  const parts = [l1, l2, l3]
    .map((value) => value?.trim())
    .filter((value) => value && value !== CATEGORY_PLACEHOLDER);
  return parts.join(CATEGORY_PATH_SEPARATOR);
}

/** Факт по целям: только ACTUAL. Реализованные PLANNED не входят. */
function isRealizedTransaction(tx: TransactionOut) {
  return tx.transaction_type === "ACTUAL";
}

function getWeekStart(date: Date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - diff);
  return start;
}

function getRangeLabel(startKey: string, endKey: string) {
  return `${formatDateLabel(startKey)} - ${formatDateLabel(endKey)}`;
}

function getGoalRange(goal: BudgetOut, today: Date) {
  if (goal.period === "CUSTOM") {
    if (!goal.custom_start_date || !goal.custom_end_date) return null;
    return {
      startKey: goal.custom_start_date,
      endKey: goal.custom_end_date,
      rangeLabel: getRangeLabel(goal.custom_start_date, goal.custom_end_date),
    };
  }
  if (goal.period === "WEEKLY") {
    const start = getWeekStart(today);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return {
      startKey: toDateKey(start),
      endKey: toDateKey(end),
      rangeLabel: getRangeLabel(toDateKey(start), toDateKey(end)),
    };
  }
  if (goal.period === "MONTHLY") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return {
      startKey: toDateKey(start),
      endKey: toDateKey(end),
      rangeLabel: getRangeLabel(toDateKey(start), toDateKey(end)),
    };
  }
  const start = new Date(today.getFullYear(), 0, 1);
  const end = new Date(today.getFullYear(), 11, 31);
  return {
    startKey: toDateKey(start),
    endKey: toDateKey(end),
    rangeLabel: getRangeLabel(toDateKey(start), toDateKey(end)),
  };
}

export default function BudgetsPage() {
  const toast = useToast();
  const { data: session } = useSession();
  const { accountingStartDate } = useAccountingStart();
  const { activeStep, isWizardOpen } = useOnboarding();
  const { isCollapsed, filtersSlotId, isDesktop, openFilters } = useSidebar();
  const { baseCurrency } = useBaseCurrency();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [createCounterpartyOpen, setCreateCounterpartyOpen] = useState(false);
  const [createCounterpartyDraftName, setCreateCounterpartyDraftName] = useState("");

  const [goals, setGoals] = useState<BudgetOut[]>([]);
  const [txs, setTxs] = useState<TransactionOut[]>([]);
  const [goalProgress, setGoalProgress] = useState<BudgetProgress[]>([]);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyOut[]>([]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [counterparties, setCounterparties] = useState<import("@/lib/api").CounterpartyOut[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterName, setFilterName] = useState("");
  const [filterDirection, setFilterDirection] = useState<Set<BudgetDirectionFilter>>(new Set());
  const [filterAmountFrom, setFilterAmountFrom] = useState("");
  const [filterAmountTo, setFilterAmountTo] = useState("");
  const [filterPeriod, setFilterPeriod] = useState<Set<BudgetPeriod>>(new Set());
  const [filterCategoryIds, setFilterCategoryIds] = useState<number[]>([]);
  const [filterCounterpartyIds, setFilterCounterpartyIds] = useState<number[]>([]);
  const [filterComment, setFilterComment] = useState("");
  const [filterStatus, setFilterStatus] = useState<Set<string>>(new Set(["active"]));
  const [creatorFilter, setCreatorFilter] = useState<Set<string>>(new Set());

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useToastErrorState();
  const [editingGoal, setEditingGoal] = useState<BudgetOut | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<BudgetOut | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [goalName, setGoalName] = useState("");
  const [period, setPeriod] = useState<BudgetPeriod>("MONTHLY");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [currencyCode, setCurrencyCode] = useState(baseCurrency);
  const [selectedCategoryPath, setSelectedCategoryPath] = useState<{
    l1: string;
    l2: string;
    l3: string;
  } | null>(null);
  const onboardingAppliedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isWizardOpen) {
      onboardingAppliedRef.current = null;
    }
  }, [isWizardOpen]);

  const categoryMaps = useMemo(
    () => buildCategoryMaps(categoryNodes),
    [categoryNodes]
  );

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );
  const categoryDescendants = useMemo(
    () => buildCategoryDescendants(categoryNodes),
    [categoryNodes]
  );

  const categoryPaths = useMemo(
    () => buildCategoryPaths(categoryNodes),
    [categoryNodes]
  );

  const activeGoals = useMemo(
    () => goals.filter((goal) => !goal.deleted_at),
    [goals]
  );
  const deletedGoals = useMemo(
    () => goals.filter((goal) => goal.deleted_at),
    [goals]
  );

  const visibleGoals = useMemo(() => {
    const nameNorm = filterName.trim().toLowerCase();
    const amountFromCents = filterAmountFrom.trim() ? parseRubToCents(filterAmountFrom) : NaN;
    const amountToCents = filterAmountTo.trim() ? parseRubToCents(filterAmountTo) : NaN;
    const showActive = filterStatus.has("active");
    const showDeleted = filterStatus.has("deleted");

    return goals.filter((goal) => {
      if (nameNorm && !goal.name.toLowerCase().includes(nameNorm)) return false;
      // BudgetOut не содержит комментария/описания: filterComment пока не влияет на выдачу.
      const amountForFilter = goal.amount_base ?? goal.amount;
      if (Number.isFinite(amountFromCents) && amountForFilter < amountFromCents) return false;
      if (Number.isFinite(amountToCents) && amountForFilter > amountToCents) return false;
      if (filterDirection.size > 0) {
        const scope = categoryLookup.idToScope?.get(goal.category_id);
        const direction: BudgetDirectionFilter = scope === "INCOME" ? "INCOME" : "EXPENSE";
        if (!filterDirection.has(direction)) return false;
      }
      if (filterPeriod.size > 0 && !filterPeriod.has(goal.period)) return false;
      if (filterCategoryIds.length > 0 && !filterCategoryIds.includes(goal.category_id)) return false;
      const isDeleted = Boolean(goal.deleted_at);
      if (isDeleted && !showDeleted) return false;
      if (!isDeleted && !showActive) return false;
      if (!matchesCreatorFilter(goal.source, creatorFilter)) return false;

      if (filterCounterpartyIds.length > 0) {
        const categoryIds = categoryDescendants.get(goal.category_id) ?? new Set([goal.category_id]);
        const scope = categoryLookup.idToScope?.get(goal.category_id);
        const direction = scope === "INCOME" ? "INCOME" : "EXPENSE";
        const hasMatch = txs.some(
          (tx) =>
            tx.direction === direction &&
            isRealizedTransaction(tx) &&
            tx.category_id != null &&
            categoryIds.has(tx.category_id) &&
            tx.counterparty_id != null &&
            filterCounterpartyIds.includes(tx.counterparty_id)
        );
        if (!hasMatch) return false;
      }
      return true;
    });
  }, [
    goals,
    filterName,
    filterDirection,
    filterAmountFrom,
    filterAmountTo,
    filterPeriod,
    filterCategoryIds,
    filterCounterpartyIds,
    filterStatus,
    creatorFilter,
    categoryDescendants,
    categoryLookup.idToScope,
    txs,
  ]);

  const goalSummaryById = useMemo(() => {
    const progressById = new Map(goalProgress.map((row) => [row.goal_id, row]));
    const now = new Date();
    const map = new Map<
      number,
      {
        amount: number;
        amountBase: number;
        progress: number;
        rangeLabel: string | null;
        isIncome: boolean;
        history: BudgetProgress["history"];
      }
    >();

    goals.forEach((goal) => {
      const range = getGoalRange(goal, now);
      const scope: CategoryScope | undefined = categoryLookup.idToScope?.get(goal.category_id);
      const isIncome = scope === "INCOME";
      const progressRow = progressById.get(goal.id);
      const amount = progressRow?.amount_cents ?? progressRow?.rub_cents ?? 0;
      const amountBase = progressRow?.rub_cents ?? amount;
      const progress = goal.amount > 0 ? amount / goal.amount : 0;
      map.set(goal.id, {
        amount,
        amountBase,
        progress,
        rangeLabel: range?.rangeLabel ?? null,
        isIncome,
        history: progressRow?.history ?? [],
      });
    });
    return map;
  }, [categoryLookup.idToScope, goalProgress, goals]);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [goalsData, categoriesData, counterpartiesData, progressData, currenciesData] = await Promise.all([
        fetchBudgets({ include_deleted: true }),
        fetchCategories(),
        fetchCounterparties(),
        fetchBudgetProgress({ include_deleted: true, include_history: true }),
        fetchCurrencies().catch(() => [] as CurrencyOut[]),
      ]);
      setGoals(goalsData);
      setCategoryNodes(categoriesData);
      setCounterparties(counterpartiesData);
      setGoalProgress(progressData);
      setCurrencies(currenciesData);
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast.error({
        title: "Не удалось загрузить бюджеты",
        text: err?.message ?? "Попробуйте обновить страницу.",
      });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!session) return;
    loadAll();
  }, [session, loadAll]);

  usePullToRefresh(() => loadAll(true));

  useEffect(() => {
    if (!session || filterCounterpartyIds.length === 0 || txs.length > 0) return;
    let cancelled = false;
    fetchAllTransactionsPaged({ counterparty_ids: filterCounterpartyIds })
      .then((data) => {
        if (!cancelled) setTxs(data);
      })
      .catch(() => {
        if (!cancelled) setTxs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [session, filterCounterpartyIds.join(","), txs.length]);

  useEffect(() => {
    if (period !== "CUSTOM") return;
    const today = getTodayKey();
    if (!customStartDate) setCustomStartDate(today);
    if (!customEndDate) setCustomEndDate(today);
  }, [period, customEndDate, customStartDate]);

  const normalizeCategoryValue = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
    return trimmed;
  };

  const resolveCategoryId = (l1: string, l2: string, l3: string) => {
    const key = makeCategoryPathKey(
      normalizeCategoryValue(l1),
      normalizeCategoryValue(l2),
      normalizeCategoryValue(l3)
    );
    return categoryLookup.pathToId.get(key) ?? null;
  };

  const formatCategoryLabel = (categoryId: number | null) => {
    if (!categoryId) return "-";
    const parts = categoryLookup.idToPath.get(categoryId) ?? [];
    const label = parts
      .map((part) => part?.trim())
      .filter((part) => part && part !== CATEGORY_PLACEHOLDER)
      .join(" / ");
    return label || "-";
  };

  const applyCategorySelection = (l1: string, l2: string, l3: string) => {
    if (!l1 || (l1 === CATEGORY_PLACEHOLDER && !l2 && !l3)) {
      setSelectedCategoryPath(null);
    } else {
      setSelectedCategoryPath({ l1, l2, l3 });
    }
  };

  const cat1 = selectedCategoryPath?.l1 || "";
  const cat2 = selectedCategoryPath?.l2 || "";
  const cat3 = selectedCategoryPath?.l3 || "";

  const resetForm = () => {
    setGoalName("");
    setPeriod("MONTHLY");
    setCustomStartDate("");
    setCustomEndDate("");
    setAmountStr("");
    setCurrencyCode((baseCurrency || "RUB").toUpperCase());
    setFormError(null);
    setSelectedCategoryPath(null);
  };

  useEffect(() => {
    if (!isDialogOpen) return;
    if (!editingGoal) {
      resetForm();
      return;
    }

    setGoalName(editingGoal.name);
    setPeriod(editingGoal.period);
    setCustomStartDate(editingGoal.custom_start_date ?? "");
    setCustomEndDate(editingGoal.custom_end_date ?? "");
    setAmountStr(formatCentsForInput(editingGoal.amount));
    setCurrencyCode((editingGoal.currency_code ?? baseCurrency ?? "RUB").toUpperCase());
    const path = categoryLookup.idToPath.get(editingGoal.category_id) ?? [];
    const nextL1 = path[0] ?? "";
    const nextL2 = path[1] ?? CATEGORY_PLACEHOLDER;
    const nextL3 = path[2] ?? CATEGORY_PLACEHOLDER;
    applyCategorySelection(nextL1, nextL2, nextL3);
    setFormError(null);
  }, [categoryLookup.idToPath, editingGoal, isDialogOpen, categoryMaps.l1.length, baseCurrency]);

  useEffect(() => {
    if (!isWizardOpen || activeStep?.key !== "limits") return;
    if (onboardingAppliedRef.current === "limits") return;
    if (categoryMaps.l1.length === 0) return;
    onboardingAppliedRef.current = "limits";
    setEditingGoal(null);
    setIsDialogOpen(true);
  }, [activeStep?.key, categoryMaps, isWizardOpen]);

  const openCreateDialog = () => {
    setEditingGoal(null);
    setIsDialogOpen(true);
  };

  const openEditDialog = (goal: BudgetOut) => {
    if (!isDesktop) {
      router.push(`/budgets/${goal.id}`);
      return;
    }
    setEditingGoal(goal);
    setIsDialogOpen(true);
  };

  useEffect(() => {
    const editId = searchParams.get("edit");
    if (!editId || loading || goals.length === 0) return;
    const id = Number(editId);
    if (!Number.isFinite(id)) return;
    const target = goals.find((goal) => goal.id === id && !goal.deleted_at);
    if (!target) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("edit");
    if (!isDesktop) {
      router.replace(`/budgets/${target.id}`);
      return;
    }
    openEditDialog(target);
    const next = params.toString() ? `/budgets?${params}` : "/budgets";
    router.replace(next);
  }, [goals, loading, router, searchParams, isDesktop]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const trimmedName = goalName.trim();
    if (!trimmedName) {
      setFormError("Укажите название бюджета.");
      return;
    }

    const amountCents = parseRubToCents(amountStr);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      setFormError("Укажите сумму бюджета.");
      return;
    }

    const categoryId = resolveCategoryId(cat1, cat2, cat3);
    if (!categoryId) {
      setFormError("Выберите категорию (доходов или расходов).");
      return;
    }

    if (period === "CUSTOM") {
      if (!customStartDate || !customEndDate) {
        setFormError("Укажите период для бюджета.");
        return;
      }
      if (customEndDate < customStartDate) {
        setFormError("Дата окончания не может быть раньше даты начала.");
        return;
      }
      if (accountingStartDate && customStartDate < accountingStartDate) {
        setFormError("Дата начала бюджета не может быть раньше даты начала учета.");
        return;
      }
    }

    const payload: BudgetCreate = {
      name: trimmedName,
      period,
      category_id: categoryId,
      amount: amountCents,
      currency_code: currencyCode,
      custom_start_date: period === "CUSTOM" ? customStartDate : null,
      custom_end_date: period === "CUSTOM" ? customEndDate : null,
    };

    setIsSubmitting(true);
    try {
      if (editingGoal) {
        await updateBudget(editingGoal.id, payload);
      } else {
        await createBudget(payload);
      }
      await loadAll();
      setIsDialogOpen(false);
      setEditingGoal(null);
    } catch (e: unknown) {
      const err = e as { message?: string };
      setFormError(
        err?.message ??
          "Не удалось сохранить бюджет. Проверьте данные и попробуйте снова."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteGoal = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteBudget(deleteTarget.id);
      await loadAll();
      setDeleteTarget(null);
      toast.success({ title: "Бюджет удалён", text: "Бюджет перемещён в раздел удалённых." });
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast.error({
        title: "Не удалось удалить бюджет",
        text: err?.message ?? "Попробуйте обновить страницу.",
      });
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const [filtersHydrated, setFiltersHydrated] = useState(false);

  useEffect(() => {
    const saved = loadPageFilters<PersistedGoalsFilters>(
      GOALS_FILTERS_STORAGE_KEY,
      GOALS_FILTERS_VERSION
    );
    if (saved) {
      setFilterName(saved.name ?? "");
      setFilterDirection(new Set(saved.direction ?? []));
      setFilterAmountFrom(saved.amountFrom ?? "");
      setFilterAmountTo(saved.amountTo ?? "");
      setFilterPeriod(new Set(saved.period ?? []));
      setFilterCategoryIds(saved.categoryIds ?? []);
      setFilterCounterpartyIds(saved.counterpartyIds ?? []);
      setFilterComment(saved.comment ?? "");
      setFilterStatus(new Set(saved.status?.length ? saved.status : ["active"]));
      setCreatorFilter(new Set(saved.creator ?? []));
    }
    setFiltersHydrated(true);
  }, []);

  useEffect(() => {
    if (!filtersHydrated) return;
    const payload: PersistedGoalsFilters = {
      v: GOALS_FILTERS_VERSION,
      name: filterName,
      direction: Array.from(filterDirection),
      amountFrom: filterAmountFrom,
      amountTo: filterAmountTo,
      period: Array.from(filterPeriod),
      categoryIds: filterCategoryIds,
      counterpartyIds: filterCounterpartyIds,
      comment: filterComment,
      status: Array.from(filterStatus),
      creator: Array.from(creatorFilter),
    };
    savePageFilters(GOALS_FILTERS_STORAGE_KEY, payload);
  }, [
    filtersHydrated,
    filterName,
    filterDirection,
    filterAmountFrom,
    filterAmountTo,
    filterPeriod,
    filterCategoryIds,
    filterCounterpartyIds,
    filterComment,
    filterStatus,
    creatorFilter,
  ]);

  const hasAnyGoalsFilter =
    Boolean(filterName.trim()) ||
    filterDirection.size > 0 ||
    Boolean(filterAmountFrom.trim()) ||
    Boolean(filterAmountTo.trim()) ||
    filterPeriod.size > 0 ||
    filterCategoryIds.length > 0 ||
    filterCounterpartyIds.length > 0 ||
    Boolean(filterComment.trim()) ||
    !(filterStatus.size === 1 && filterStatus.has("active")) ||
    creatorFilter.size > 0;

  const resetAllGoalsFilters = useCallback(() => {
    setFilterName("");
    setFilterDirection(new Set());
    setFilterAmountFrom("");
    setFilterAmountTo("");
    setFilterPeriod(new Set());
    setFilterCategoryIds([]);
    setFilterCounterpartyIds([]);
    setFilterComment("");
    setFilterStatus(new Set(["active"]));
    setCreatorFilter(new Set());
  }, []);

  usePageFiltersReset(hasAnyGoalsFilter ? resetAllGoalsFilters : null);

  const toggleQuickDirection = (value: BudgetDirectionFilter) => {
    const next = new Set(filterDirection);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setFilterDirection(next);
  };

  const toggleQuickPeriod = (value: BudgetPeriod) => {
    const next = new Set(filterPeriod);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setFilterPeriod(next);
  };

  return (
    <main className={cn("min-h-0 pb-2 md:min-h-screen md:pb-8", isCollapsed ? "pl-0" : "pl-0")}>
      <MobileAddGoalWizard
        open={isDialogOpen && editingGoal === null}
        onClose={() => {
          setIsDialogOpen(false);
          setFormError(null);
        }}
        onSuccess={async () => {
          await loadAll();
        }}
        categoryNodes={categoryNodes}
        currencies={currencies}
        accountingStartDate={accountingStartDate}
        onCategoriesChanged={async () => {
          const cats = await fetchCategories();
          setCategoryNodes(cats);
        }}
      />

      <FormModal
        open={isDialogOpen && editingGoal !== null}
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) {
            setEditingGoal(null);
            setFormError(null);
          }
        }}
        title="Изменить бюджет"
        icon={<Gauge className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} />}
        formError={formError}
        onSubmit={handleSubmit}
        onCancel={() => {
          setIsDialogOpen(false);
          setEditingGoal(null);
          setFormError(null);
        }}
        submitLabel={isSubmitting ? "Сохраняем..." : "Сохранить"}
        loading={isSubmitting}
        size="medium"
      >
        <TextField
          label="Название бюджета"
          value={goalName}
          onChange={(e) => setGoalName(e.target.value)}
          placeholder="Например, Рестораны или Зарплата"
        />

        <SelectField
          label="Период бюджета"
          value={period}
          onValueChange={(value) => setPeriod(value as BudgetPeriod)}
          options={[
            { value: "MONTHLY", label: "Ежемесячный" },
            { value: "WEEKLY", label: "Еженедельный" },
            { value: "YEARLY", label: "Ежегодный" },
            { value: "CUSTOM", label: "Произвольный период" },
          ]}
          placeholder="Выберите период"
        />

        {period === "CUSTOM" && (
          <div className="grid gap-4 md:grid-cols-2">
            <DateField
              label="Дата начала"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              min={accountingStartDate ?? undefined}
            />
            <DateField
              label="Дата окончания"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              min={accountingStartDate ?? undefined}
            />
          </div>
        )}

        <div className="grid gap-2">
          <Label style={{ color: ACTIVE_TEXT_DARK }}>Категория (доходов или расходов)</Label>
          <CategorySelector
            categoryNodes={categoryNodes}
            selectedPath={selectedCategoryPath}
            onChange={(path) => {
              if (path) {
                applyCategorySelection(path.l1, path.l2, path.l3);
              } else {
                applyCategorySelection("", "", "");
              }
            }}
            placeholder="Выберите категорию"
            disabled={isSubmitting}
            onAddCategory={() => setCreateCategoryOpen(true)}
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <CurrencySelectField
            label="Валюта бюджета"
            currencies={currencies}
            value={currencyCode}
            onChange={setCurrencyCode}
            disabled={isSubmitting}
          />
          <TextField
            label="Сумма бюджета"
            currencyCode={currencyCode}
            value={amountStr}
            onChange={(e) => setAmountStr(formatRubInput(e.target.value))}
            onBlur={() => setAmountStr((prev) => normalizeRubOnBlur(prev))}
            inputMode="decimal"
            placeholder="Например, 10 000,00"
          />
        </div>
      </FormModal>

      <CreateCategoryModal
        open={createCategoryOpen}
        onOpenChange={setCreateCategoryOpen}
        onSuccess={async (created) => {
          await loadAll();
          try {
            applyCategorySelection(created.name, "", "");
          } catch {
            // ignore
          }
        }}
        categoryNodes={categoryNodes}
      />
      <CreateCounterpartyModal
        open={createCounterpartyOpen}
        onOpenChange={(next) => {
          setCreateCounterpartyOpen(next);
          if (!next) setCreateCounterpartyDraftName("");
        }}
        initialName={createCounterpartyDraftName || undefined}
        onSuccess={async (created) => {
          await loadAll();
          setFilterCounterpartyIds((prev) =>
            prev.includes(created.id) ? prev : [...prev, created.id]
          );
        }}
      />
      <ConfirmModal
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Удалить бюджет?"
        description="Бюджет будет перемещен в раздел удаленных."
        confirmLabel="Удалить"
        variant="destructive"
        loading={isDeleting}
        onConfirm={handleDeleteGoal}
      />

      {mounted && typeof document !== "undefined" && (() => {
        const el = document.getElementById(filtersSlotId);
        return el ? createPortal(
          <div className="space-y-4 py-2">
            {hasAnyGoalsFilter ? <FilterResetButton onClick={resetAllGoalsFilters} /> : null}
            <GoalsMobileFiltersForm
              filterName={filterName}
              setFilterName={setFilterName}
              filterDirection={filterDirection}
              setFilterDirection={setFilterDirection}
              filterAmountFrom={filterAmountFrom}
              setFilterAmountFrom={setFilterAmountFrom}
              filterAmountTo={filterAmountTo}
              setFilterAmountTo={setFilterAmountTo}
              filterPeriod={filterPeriod}
              setFilterPeriod={setFilterPeriod}
              categoryNodes={categoryNodes}
              filterCategoryIds={filterCategoryIds}
              setFilterCategoryIds={setFilterCategoryIds}
              counterparties={counterparties}
              filterCounterpartyIds={filterCounterpartyIds}
              setFilterCounterpartyIds={setFilterCounterpartyIds}
              filterComment={filterComment}
              setFilterComment={setFilterComment}
              filterStatus={filterStatus}
              setFilterStatus={setFilterStatus}
              apiBase={API_BASE}
              creatorFilter={creatorFilter}
              setCreatorFilter={setCreatorFilter}
            />
          </div>,
          el
        ) : null;
      })()}

      <div className="flex-1 min-w-0">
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
            searchAriaLabel="Поиск бюджетов"
            onAdd={openCreateDialog}
            addAriaLabel="Добавить бюджет"
          />
          <SimpleMobileFilterBar
            filtersActive={hasAnyGoalsFilter}
            onOpenFilters={openFilters}
          >
            <QuickFilterChip
              label="Доход"
              active={filterDirection.has("INCOME")}
              activeColor={DIRECTION_CHIP_ACTIVE_COLORS.INCOME}
              onClick={() => toggleQuickDirection("INCOME")}
              iconSrc={FILTER_CHIP_ICON_SRC.income}
            />
            <QuickFilterChip
              label="Расход"
              active={filterDirection.has("EXPENSE")}
              activeColor={DIRECTION_CHIP_ACTIVE_COLORS.EXPENSE}
              onClick={() => toggleQuickDirection("EXPENSE")}
              iconSrc={FILTER_CHIP_ICON_SRC.expense}
            />
            <QuickFilterChip
              label="Месяц"
              ariaLabel="Ежемесячный"
              active={filterPeriod.has("MONTHLY")}
              onClick={() => toggleQuickPeriod("MONTHLY")}
              iconSrc={FILTER_CHIP_ICON_SRC.period}
            />
            <QuickFilterChip
              label="Год"
              ariaLabel="Ежегодный"
              active={filterPeriod.has("YEARLY")}
              onClick={() => toggleQuickPeriod("YEARLY")}
              iconSrc={FILTER_CHIP_ICON_SRC.period}
            />
            <QuickFilterChip
              label="Мои"
              active={creatorFilter.size === 1 && creatorFilter.has("mine")}
              onClick={() =>
                setCreatorFilter((prev) =>
                  prev.size === 1 && prev.has("mine") ? new Set() : new Set(["mine"])
                )
              }
              iconSrc={FILTER_CHIP_ICON_SRC.creator}
            />
            <QuickFilterChip
              label="Финатик"
              active={creatorFilter.size === 1 && creatorFilter.has("finatik")}
              onClick={() =>
                setCreatorFilter((prev) =>
                  prev.size === 1 && prev.has("finatik") ? new Set() : new Set(["finatik"])
                )
              }
              iconSrc={FILTER_CHIP_ICON_SRC.finatik}
            />
          </SimpleMobileFilterBar>
          {loading ? (
            <div className="mt-8 flex flex-col gap-3" aria-busy aria-label="Загрузка бюджетов">
              {[1, 2, 3].map((idx) => (
                <GoalMobileCardSkeleton key={idx} />
              ))}
            </div>
          ) : visibleGoals.length === 0 ? (
            <div className="mt-8">
              <EmptyState message="Пока нет бюджетов. Добавьте лимит по категории на период." />
            </div>
          ) : (
            <div className="relative z-[2] mt-8 flex flex-col gap-3">
              {visibleGoals.map((goal) => {
                const summary = goalSummaryById.get(goal.id) ?? {
                  amount: 0,
                  amountBase: 0,
                  progress: 0,
                  rangeLabel: null,
                  isIncome: false,
                  history: [],
                };
                return (
                  <GoalCard
                    key={goal.id}
                    goal={goal}
                    isIncomeGoal={summary.isIncome}
                    categoryLookup={categoryLookup}
                    apiBase={API_BASE}
                    categoryPathLabel={formatCategoryLabel(goal.category_id)}
                    categoryDescendants={categoryDescendants}
                    txs={txs}
                    history={summary.history}
                    currentAmount={summary.amount}
                    currentAmountBase={summary.amountBase}
                    currentProgress={summary.progress}
                    onEdit={goal.deleted_at ? undefined : openEditDialog}
                    onDelete={(g) => setDeleteTarget(g)}
                    onOpen={(g) => router.push(`/budgets/${g.id}`)}
                    variant="mobile"
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
