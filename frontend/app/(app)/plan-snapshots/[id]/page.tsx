"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AppLoadingScreen } from "@/components/app-loading-screen";
import { BaseCurrencyChipPicker } from "@/components/base-currency-chip-picker";
import { CalendarIcon } from "@/components/calendar-icon";
import { DetailActionsBar } from "@/components/detail-actions-bar";
import { useBaseCurrency } from "@/components/base-currency-context";
import { MobilePlanSnapshotEditScreen } from "@/components/mobile-plan-snapshot-edit-screen";
import {
  MobilePlanSnapshotFieldEditor,
  type PlanSnapshotFieldId,
} from "@/components/mobile-plan-snapshot-field-editor";
import { PlanSnapshotBudgetCard } from "@/components/plan-snapshot-budget-card";
import { PlanSnapshotCollapsibleSection } from "@/components/plan-snapshot-collapsible-section";
import { PlanSnapshotPlanCard } from "@/components/plan-snapshot-plan-card";
import { PlanSnapshotSummaryCard } from "@/components/plan-snapshot-summary-card";
import { TappableField } from "@/components/mobile-tappable-field";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { IconButton } from "@/components/ui/icon-button";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import {
  API_BASE,
  deletePlanSnapshot,
  fetchCategories,
  fetchPlanSnapshot,
  type PlanSnapshotOut,
  type PlanSnapshotPeriodType,
} from "@/lib/api";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  detailBodyClass,
  detailHeaderContentClass,
  detailHeaderGradientClass,
  detailHeaderGradientStyle,
  detailHeaderPaddingTop,
  detailHeaderShellClass,
  detailPageMainClass,
} from "@/lib/detail-header-layout";
import {
  headerGradientWithoutBlackBase,
  TX_DETAIL_HEADER_GRADIENT_PLANNED,
} from "@/lib/gradients";
import { commentIconPath, deleteIconPath, editIconPath } from "@/lib/image-paths";
import {
  formatSnapshotHeroDate,
  formatSnapshotCardTitle,
} from "@/lib/plan-snapshot-labels";
import {
  budgetAmountForViewPeriod,
  budgetStoredAmountForViewPeriod,
  computeSnapshotPeriodSummary,
  isDateInPeriod,
  periodKeyFromDate,
} from "@/lib/plan-snapshot-summary";

const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";
const MUTED = "rgba(255,255,255,0.55)";

export default function PlanSnapshotDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { isDesktop: viewportIsDesktop } = useSidebar();
  const { baseCurrency } = useBaseCurrency();
  const isDesktop = false;
  const snapshotId = Number(params?.id);

  const [snapshot, setSnapshot] = useState<PlanSnapshotOut | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editingField, setEditingField] = useState<PlanSnapshotFieldId | null>(
    null
  );
  const [periodType, setPeriodType] = useState<PlanSnapshotPeriodType>("MONTHLY");
  const [periodKey, setPeriodKey] = useState(() =>
    periodKeyFromDate(new Date(), "MONTHLY")
  );
  const [plansExpanded, setPlansExpanded] = useState(false);
  const [orphansExpanded, setOrphansExpanded] = useState(false);
  const [budgetsExpanded, setBudgetsExpanded] = useState(false);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const load = useCallback(
    async (silent = false) => {
      if (!Number.isFinite(snapshotId)) {
        toast.error({
          title: "Срез плана не найден",
          text: "Проверьте ссылку или выберите срез из списка.",
        });
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      setLoadFailed(false);
      try {
        const [snap, categories] = await Promise.all([
          fetchPlanSnapshot(snapshotId),
          fetchCategories().catch(() => [] as CategoryNode[]),
        ]);
        setSnapshot(snap);
        setCategoryNodes(categories);
      } catch (e) {
        setSnapshot(null);
        setLoadFailed(true);
        toast.error({
          title: "Не удалось загрузить срез",
          text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
        });
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [snapshotId, toast]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const snapshotAsOf = snapshot?.as_of;
  const loadedSnapshotId = snapshot?.id;
  useEffect(() => {
    if (loadedSnapshotId == null || !snapshotAsOf) return;
    const raw = snapshotAsOf.slice(0, 10);
    const parsed = new Date(`${raw}T12:00:00`);
    const seed = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    setPeriodType("MONTHLY");
    setPeriodKey(periodKeyFromDate(seed, "MONTHLY"));
  }, [loadedSnapshotId, snapshotAsOf]);

  usePullToRefresh(() => load(true));

  const openEdit = () => {
    if (!snapshot) return;
    setDeleteOpen(false);
    setEditingField(null);
    setEditOpen(true);
  };

  const openFieldEdit = (field: PlanSnapshotFieldId) => {
    if (!snapshot) return;
    setEditOpen(false);
    setEditingField(field);
  };

  const confirmDelete = async () => {
    if (!snapshot || actionBusy) return;
    setActionBusy(true);
    try {
      await deletePlanSnapshot(snapshot.id);
      setDeleteOpen(false);
      toast.success({ title: "Срез удалён", text: "Срез плана удалён." });
      router.push("/plan-snapshots");
    } catch (e) {
      toast.error({
        title: "Не удалось удалить срез",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К срезам плана">
      <Link href="/plan-snapshots" className="text-white/90 hover:text-white active:scale-90">
        <Image
          src="/images/navigation/expand.png"
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 rotate-90"
        />
      </Link>
    </IconButton>
  );

  if (loadFailed && !snapshot) {
    return (
      <main className={`${CONTENT_WIDTH_CLASS} py-12 text-center`} style={{ color: ACTIVE_TEXT_DARK }}>
        <p className="text-lg font-medium">Не удалось открыть срез плана</p>
        <p className="mt-2 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Вернитесь к списку срезов и попробуйте снова.
        </p>
        <div className="mt-4 flex justify-center">{backButton}</div>
      </main>
    );
  }

  if (loading || !snapshot) {
    return <AppLoadingScreen />;
  }

  const title = formatSnapshotCardTitle(snapshot);
  const sections = snapshot.payload?.sections ?? {};
  const plans = (sections.plans ?? []).filter(
    (plan) => plan.direction !== "TRANSFER"
  );
  const plannedParents = (sections.planned_transactions ?? [])
    .filter((tx) => tx.parent_id == null)
    .filter((tx) => tx.direction === "INCOME" || tx.direction === "EXPENSE")
    .filter((tx) => isDateInPeriod(tx.date, periodType, periodKey))
    .slice()
    .sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id - b.id);
  const visiblePlanIds = new Set(plans.map((plan) => plan.id));
  const plannedByPlanId = new Map<number, typeof plannedParents>();
  const orphanIncome: typeof plannedParents = [];
  const orphanExpense: typeof plannedParents = [];
  for (const tx of plannedParents) {
    if (tx.plan_id == null) {
      if (tx.direction === "INCOME") orphanIncome.push(tx);
      else orphanExpense.push(tx);
      continue;
    }
    // Операции планов-переводов на этом экране не показываем.
    if (!visiblePlanIds.has(tx.plan_id)) continue;
    const list = plannedByPlanId.get(tx.plan_id) ?? [];
    list.push(tx);
    plannedByPlanId.set(tx.plan_id, list);
  }
  const visiblePlans = plans.filter((plan) => (plannedByPlanId.get(plan.id)?.length ?? 0) > 0);
  const asOfDateKey = snapshot.as_of.slice(0, 10);
  const budgets = (sections.budgets ?? [])
    .map((budget) => {
      const amountBase = budgetAmountForViewPeriod(budget, periodType, periodKey);
      const amountStored = budgetStoredAmountForViewPeriod(budget, periodType, periodKey);
      if (amountBase == null || amountStored == null) return null;
      return { ...budget, amount_rub: amountStored, amount_base: amountBase };
    })
    .filter((budget): budget is NonNullable<typeof budget> => budget != null);

  const actionsBar = (
    <DetailActionsBar
      actions={[
        {
          key: "edit",
          label: "Изменить",
          ariaLabel: "Редактировать срез",
          iconSrc: editIconPath(),
          iconPx: 30,
          onClick: openEdit,
        },
        {
          key: "delete",
          label: "Удалить",
          ariaLabel: deleteOpen ? "Скрыть подтверждение удаления" : "Удалить срез",
          iconSrc: deleteIconPath(),
          disabled: actionBusy,
          onClick: () => setDeleteOpen((open) => !open),
        },
      ]}
      confirmOpen={deleteOpen}
      onConfirmOpenChange={setDeleteOpen}
      confirmMessage="Срез плана будет удалён. Сравнение и отчёты по нему станут недоступны."
      onConfirm={() => void confirmDelete()}
      confirmBusy={actionBusy}
    />
  );

  const openPlan = (planId: number) => {
    if (planId > 0) router.push(`/financial-planning/${planId}`);
  };
  const openTransaction = (txId: number) => {
    if (txId > 0) router.push(`/transactions/${txId}`);
  };
  const openBudget = (budgetId: number) => {
    if (budgetId > 0) router.push(`/budgets/${budgetId}`);
  };

  const periodSummary = computeSnapshotPeriodSummary(snapshot, periodType, periodKey, {
    categoryScopeById: categoryLookup.idToScope,
  });

  const plansSection = (
    <PlanSnapshotCollapsibleSection
      title="Планы платежей"
      incomeByCurrency={periodSummary.plannedIncomeByCurrency}
      expenseByCurrency={periodSummary.plannedExpenseByCurrency}
      expanded={plansExpanded}
      onExpandedChange={setPlansExpanded}
    >
      {visiblePlans.length === 0 ? (
        <p className="px-1 text-sm leading-5" style={{ color: MUTED }}>
          В выбранном периоде нет планов платежей.
        </p>
      ) : (
        visiblePlans.map((plan) => (
          <PlanSnapshotPlanCard
            key={plan.id}
            plan={plan}
            transactions={plannedByPlanId.get(plan.id) ?? []}
            asOfDateKey={asOfDateKey}
            categoryLookup={categoryLookup}
            apiBase={API_BASE}
            onOpenPlan={(item) => openPlan(item.id)}
            onOpenTransaction={(tx) => openTransaction(tx.id)}
          />
        ))
      )}
    </PlanSnapshotCollapsibleSection>
  );

  const orphansSection = (
    <PlanSnapshotCollapsibleSection
      title="Платежи без плана"
      incomeByCurrency={periodSummary.orphanIncomeByCurrency}
      expenseByCurrency={periodSummary.orphanExpenseByCurrency}
      expanded={orphansExpanded}
      onExpandedChange={setOrphansExpanded}
    >
      {orphanIncome.length === 0 && orphanExpense.length === 0 ? (
        <p className="px-1 text-sm leading-5" style={{ color: MUTED }}>
          В выбранном периоде нет платежей без плана.
        </p>
      ) : (
        <>
          {orphanIncome.length > 0 ? (
            <PlanSnapshotPlanCard
              key="orphan-income"
              plan={{
                id: -1,
                name: "Доходы",
                direction: "INCOME",
                comment: null,
              }}
              transactions={orphanIncome}
              asOfDateKey={asOfDateKey}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              onOpenTransaction={(tx) => openTransaction(tx.id)}
            />
          ) : null}
          {orphanExpense.length > 0 ? (
            <PlanSnapshotPlanCard
              key="orphan-expense"
              plan={{
                id: -2,
                name: "Расходы",
                direction: "EXPENSE",
                comment: null,
              }}
              transactions={orphanExpense}
              asOfDateKey={asOfDateKey}
              categoryLookup={categoryLookup}
              apiBase={API_BASE}
              onOpenTransaction={(tx) => openTransaction(tx.id)}
            />
          ) : null}
        </>
      )}
    </PlanSnapshotCollapsibleSection>
  );

  const budgetsSection = (
    <PlanSnapshotCollapsibleSection
      title="Бюджеты"
      incomeByCurrency={{ [baseCurrency]: periodSummary.budgetsIncomeRub }}
      expenseByCurrency={{ [baseCurrency]: periodSummary.budgetsExpenseRub }}
      expanded={budgetsExpanded}
      onExpandedChange={setBudgetsExpanded}
    >
      {(sections.budgets ?? []).length === 0 ? (
        <p className="px-1 text-sm leading-5" style={{ color: MUTED }}>
          В срезе нет бюджетов.
        </p>
      ) : budgets.length === 0 ? (
        <p className="px-1 text-sm leading-5" style={{ color: MUTED }}>
          В выбранном периоде нет бюджетов.
        </p>
      ) : (
        budgets.map((budget) => (
          <PlanSnapshotBudgetCard
            key={budget.id}
            budget={budget}
            categoryLookup={categoryLookup}
            apiBase={API_BASE}
            onOpen={(item) => openBudget(item.id)}
          />
        ))
      )}
    </PlanSnapshotCollapsibleSection>
  );

  const commentText = snapshot.comment?.trim() || "";
  const commentCard = (
    <TappableField
      ariaLabel="Изменить комментарий"
      onClick={() => openFieldEdit("comment")}
      className="w-full"
    >
      <section
        className={`${surfaceClass} flex items-center gap-3 px-4 py-4`}
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID, color: ACTIVE_TEXT_DARK }}
      >
        <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
          <Image
            src={commentIconPath()}
            alt=""
            width={36}
            height={36}
            unoptimized
            className="size-9 object-contain"
          />
        </div>
        <span className="min-w-0 break-words text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {commentText || "Добавить комментарий"}
        </span>
      </section>
    </TappableField>
  );

  const metaFooter = (
    <div
      className="flex flex-col gap-1.5 px-1 text-center text-sm"
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      <div>Зафиксирован {formatSnapshotHeroDate(snapshot.created_at)}</div>
    </div>
  );

  const heroGradient = viewportIsDesktop
    ? headerGradientWithoutBlackBase(TX_DETAIL_HEADER_GRADIENT_PLANNED)
    : TX_DETAIL_HEADER_GRADIENT_PLANNED;

  return (
    <main className={detailPageMainClass(viewportIsDesktop)}>
      <div className="relative mx-auto flex w-full flex-col">
        <div
          data-screen-header
          className={detailHeaderShellClass(viewportIsDesktop)}
          style={{ paddingTop: detailHeaderPaddingTop(viewportIsDesktop) }}
        >
          <div
            aria-hidden
            className={detailHeaderGradientClass(false)}
            style={{
              ...detailHeaderGradientStyle(viewportIsDesktop, false),
              background: heroGradient,
            }}
          />
          <div className={detailHeaderContentClass(viewportIsDesktop)}>
            <div className="pointer-events-auto relative z-10 flex items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              <div className="absolute right-0 top-1/2 -translate-y-1/2">
                <BaseCurrencyChipPicker />
              </div>
              <div
                className="px-12 text-center text-sm"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {formatSnapshotHeroDate(snapshot.as_of)}
              </div>
            </div>
            <div className="pointer-events-auto relative z-10 flex flex-col items-center px-2 text-center">
              <div className="grid h-20 w-20 place-items-center overflow-hidden">
                <CalendarIcon size={80} className="size-20" />
              </div>
              <TappableField
                ariaLabel="Изменить название"
                onClick={() => openFieldEdit("label")}
              >
                <h1
                  className="mt-3 max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {title}
                </h1>
              </TappableField>
            </div>
          </div>
        </div>

        <div className={detailBodyClass(viewportIsDesktop, "gap-4")}>
          {actionsBar}
          {commentCard}
          <PlanSnapshotSummaryCard
            periodType={periodType}
            periodKey={periodKey}
            onPeriodTypeChange={setPeriodType}
            onPeriodKeyChange={setPeriodKey}
          />
          {plansSection}
          {orphansSection}
          {budgetsSection}
          {metaFooter}
        </div>
      </div>

      <MobilePlanSnapshotEditScreen
        open={editOpen}
        snapshot={snapshot}
        onClose={() => setEditOpen(false)}
        onSaved={(updated) => setSnapshot(updated)}
      />
      <MobilePlanSnapshotFieldEditor
        open={editingField != null}
        field={editingField}
        snapshot={snapshot}
        onClose={() => setEditingField(null)}
        onSaved={(updated) => setSnapshot(updated)}
      />
    </main>
  );
}
