"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { CategoryIconImage } from "@/components/category-icon-image";
import { DetailActionsBar } from "@/components/detail-actions-bar";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobileGoalEditScreen } from "@/components/mobile-goal-edit-screen";
import { MobileGoalFieldEditor } from "@/components/mobile-goal-field-editor";
import { type GoalFieldId } from "@/components/mobile-goal-fields";
import { TappableField } from "@/components/mobile-tappable-field";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { IconButton } from "@/components/ui/icon-button";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  API_BASE,
  deleteBudget,
  fetchCategories,
  fetchBudgetProgress,
  fetchBudgets,
  type EntitySource,
  type BudgetOut,
  type BudgetProgress,
} from "@/lib/api";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BURGUNDY,
  GREEN_TRANSACTION,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  formatGoalDateDayMonth,
  getCurrentGoalPeriodRange,
  GOAL_PERIOD_LABELS,
} from "@/lib/goal-period";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import {
  TX_DETAIL_HEADER_GRADIENT_EXPENSE,
  TX_DETAIL_HEADER_GRADIENT_INCOME,
} from "@/lib/gradients";
import { deleteIconPath, editIconPath, transactionsNavIconPath } from "@/lib/image-paths";
import { formatAmount } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";
const MUTED = "rgba(255,255,255,0.55)";

const GOAL_SOURCE_LABELS: Record<EntitySource, string> = {
  MANUAL: "создано вручную",
  AI: "создано ИИ",
  IMPORTED: "импортировано",
};

function heroDateTimeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  const dayMonth = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const time = date.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dayMonth}, ${time}`;
}

export default function BudgetDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { isDesktop } = useSidebar();
  const { accountingStartDate } = useAccountingStart();
  const goalId = Number(params?.id);

  const [goal, setGoal] = useState<BudgetOut | null>(null);
  const [progress, setProgress] = useState<BudgetProgress | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editScreenOpen, setEditScreenOpen] = useState(false);
  const [editingField, setEditingField] = useState<GoalFieldId | null>(null);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const load = useCallback(async (silent = false) => {
    if (!Number.isFinite(goalId)) {
      setError("Бюджет не найден");
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [goalsData, categoriesData, progressData] = await Promise.all([
        fetchBudgets({ include_deleted: true }),
        fetchCategories(),
        fetchBudgetProgress({ include_deleted: true, include_history: true }),
      ]);
      const found = goalsData.find((item) => item.id === goalId) ?? null;
      if (!found) {
        setGoal(null);
        setError("Бюджет не найден");
        return;
      }
      setGoal(found);
      setCategoryNodes(categoriesData);
      setProgress(progressData.find((row) => row.goal_id === goalId) ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось загрузить бюджет");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [goalId]);

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(() => load(true));

  const isIncomeGoal =
    goal != null && categoryLookup.idToScope?.get(goal.category_id) === "INCOME";
  const currentAmount = progress?.rub_cents ?? 0;
  const currentProgress =
    goal && goal.amount > 0
      ? currentAmount / goal.amount
      : goal && currentAmount > 0
        ? Number.POSITIVE_INFINITY
        : 0;
  const currentBarColor = getGoalProgressColor(
    Number.isFinite(currentProgress) ? currentProgress : 1,
    isIncomeGoal
  );
  const currentRange = goal ? getCurrentGoalPeriodRange(goal) : null;
  const categoryPath = goal
    ? (categoryLookup.idToPath.get(goal.category_id) ?? [])
        .map((part) => part?.trim())
        .filter((part) => part && part !== "-")
    : [];
  const categoryLeaf = [...categoryPath].reverse().find(Boolean) ?? "Без категории";
  const categoryParents = categoryPath.slice(0, -1);
  const heroGradient = isIncomeGoal
    ? TX_DETAIL_HEADER_GRADIENT_INCOME
    : TX_DETAIL_HEADER_GRADIENT_EXPENSE;
  const headerBg = isIncomeGoal ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const amountTone = isIncomeGoal ? "income" : "expense";
  const isDeleted = Boolean(goal?.deleted_at);
  const periodLabel = goal ? GOAL_PERIOD_LABELS[goal.period] : "";
  const history = progress?.history ?? [];

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К бюджетам">
      <Link href="/budgets" className="text-white/90 hover:text-white active:scale-90">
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

  const openFieldEdit = (field: GoalFieldId) => {
    if (isDeleted) return;
    setEditScreenOpen(false);
    setEditingField(field);
  };

  const confirmDelete = async () => {
    if (!goal || actionBusy) return;
    setActionBusy(true);
    try {
      await deleteBudget(goal.id);
      setDeleteOpen(false);
      router.push("/budgets");
    } finally {
      setActionBusy(false);
    }
  };

  const actionsBar =
    goal && !isDeleted ? (
      <DetailActionsBar
        actions={[
          {
            key: "edit",
            label: "Изменить",
            ariaLabel: "Редактировать",
            iconSrc: editIconPath(),
            iconPx: 30,
            disabled: actionBusy,
            onClick: () => {
              if (isDesktop) {
                router.push(`/budgets?edit=${goal.id}`);
                return;
              }
              setEditingField(null);
              setEditScreenOpen(true);
            },
          },
          {
            key: "delete",
            label: "Удалить",
            ariaLabel: deleteOpen ? "Скрыть подтверждение удаления" : "Удалить",
            iconSrc: deleteIconPath(),
            disabled: actionBusy,
            onClick: () => setDeleteOpen((open) => !open),
          },
        ]}
        confirmOpen={deleteOpen}
        onConfirmOpenChange={setDeleteOpen}
        confirmMessage="Бюджет будет перемещен в раздел удалённых."
        onConfirm={() => void confirmDelete()}
        confirmBusy={actionBusy}
      />
    ) : null;

  if (error && !goal) {
    return (
      <main className={`${CONTENT_WIDTH_CLASS} py-12 text-center`} style={{ color: RED }}>
        {error}
        <div className="mt-4 flex justify-center">{backButton}</div>
      </main>
    );
  }

  if (loading || !goal) {
    return <AppLoadingScreen />;
  }

  const canEditFields = !isDesktop && !isDeleted;

  const transactionsHref = (() => {
    const params = new URLSearchParams();
    params.set("category_id", String(goal.category_id));
    params.set("openFilters", "1");
    if (currentRange) {
      params.set("date_from", currentRange.startKey);
      params.set("date_to", currentRange.endKey);
    }
    return `/transactions?${params.toString()}`;
  })();

  const categoryCard = (
    <section
      className={cn(surfaceClass, "flex flex-col gap-2 px-4 py-3")}
      style={{ backgroundColor: headerBg }}
    >
      <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        Категория
      </h2>
      <TappableField
        ariaLabel="Изменить категорию"
        disabled={!canEditFields}
        onClick={canEditFields ? () => openFieldEdit("category") : undefined}
        className="flex w-full items-center gap-3"
      >
        <CategoryIconImage
          categoryId={goal.category_id}
          categoryLookup={categoryLookup}
          apiBase={API_BASE}
          size={36}
          className="size-9 shrink-0 rounded-[8px] object-contain"
          fallbackIconColor={ACTIVE_TEXT_DARK}
        />
        <div className="min-w-0 flex-1">
          {categoryParents.length > 0 ? (
            <p className="truncate text-xs font-medium leading-4" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {categoryParents.join(" / ")}
            </p>
          ) : null}
          <p
            className={cn(
              "truncate text-base font-semibold",
              categoryParents.length > 0 ? "mt-0.5 leading-5" : "leading-[18px]"
            )}
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {categoryLeaf}
          </p>
        </div>
      </TappableField>
    </section>
  );

  const paramsCard = (
    <section
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        Параметры
      </h2>
      <TappableField
        ariaLabel="Изменить период"
        disabled={!canEditFields}
        onClick={canEditFields ? () => openFieldEdit("period") : undefined}
        className="flex w-full items-center justify-between gap-3"
      >
        <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
          Частота
        </span>
        <span className="text-base font-medium leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
          {periodLabel}
        </span>
      </TappableField>
      {currentRange ? (
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-sm font-normal leading-4" style={{ color: MUTED }}>
            Текущий лимит
          </span>
          <span className="text-base font-medium leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
            до {formatGoalDateDayMonth(currentRange.endKey)}
          </span>
        </div>
      ) : null}
    </section>
  );

  const heroProgressBar = (
    <GoalProgressBar
      progress={currentProgress}
      color={currentBarColor}
      mutedColor={MUTED}
      overageColor={isIncomeGoal ? GREEN_TRANSACTION : BURGUNDY}
      className={cn(isDesktop ? "mt-5 max-w-[420px]" : "mt-4 max-w-[340px]")}
    />
  );

  const historyCard =
    history.length > 0 ? (
      <section
        className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          Предыдущие периоды
        </h2>
        <div className="space-y-3">
          {history.map((period) => {
            const ratio =
              goal.amount > 0
                ? period.rub_cents / goal.amount
                : period.rub_cents > 0
                  ? Number.POSITIVE_INFINITY
                  : 0;
            const barColor = getGoalProgressColor(
              Number.isFinite(ratio) ? ratio : 1,
              isIncomeGoal
            );
            return (
              <div key={`${period.start_date}-${period.end_date}`} className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-sm font-normal">
                  <span style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    {formatGoalDateDayMonth(period.start_date)} —{" "}
                    {formatGoalDateDayMonth(period.end_date)}
                  </span>
                  <span style={{ color: ACTIVE_TEXT_DARK }}>
                    {formatAmount(period.rub_cents)} / {formatAmount(goal.amount)}
                  </span>
                </div>
                <GoalProgressBar
                  progress={ratio}
                  color={barColor}
                  showPercent={false}
                  overageColor={isIncomeGoal ? GREEN_TRANSACTION : BURGUNDY}
                  trackClassName="h-1.5"
                />
              </div>
            );
          })}
        </div>
      </section>
    ) : null;

  const transactionsNav = (
    <Link
      href={transactionsHref}
      className={cn(
        surfaceClass,
        "asset-tx-nav-shimmer",
        "flex w-full items-center gap-3 px-4 py-4 active:opacity-90"
      )}
    >
      <Image
        src={transactionsNavIconPath()}
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7 shrink-0 object-contain"
        aria-hidden
      />
      <h3
        className="min-w-0 flex-1 truncate text-lg font-medium"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        Транзакции
      </h3>
      <ChevronRight
        className="size-5 shrink-0"
        strokeWidth={2}
        style={{ color: PLACEHOLDER_COLOR_DARK }}
        aria-hidden
      />
    </Link>
  );

  const metaFooter = (
    <div className="flex flex-col gap-1.5 px-1 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
      <div>Создан {heroDateTimeLabel(goal.created_at)}</div>
      {goal.source ? (
        <div>Источник: {GOAL_SOURCE_LABELS[goal.source] ?? goal.source}</div>
      ) : null}
      {goal.deleted_at ? <div>Удалён {heroDateTimeLabel(goal.deleted_at)}</div> : null}
    </div>
  );

  const heroIcon = (
    <CategoryIconImage
      categoryId={goal.category_id}
      categoryLookup={categoryLookup}
      apiBase={API_BASE}
      size={isDesktop ? 88 : 72}
      className={cn(
        "object-contain",
        isDesktop ? "size-[88px]" : "size-[72px]"
      )}
      fallbackIconColor={ACCENT}
    />
  );

  if (!isDesktop) {
    return (
      <main className="w-full max-w-none min-h-screen px-0 pb-28 pt-0">
        <div className="relative mx-auto flex w-full flex-col">
          <div
            data-screen-header
            className="relative flex w-screen max-w-none flex-col gap-5 px-4 pb-10 ml-[calc(-50vw+50%)]"
            style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 28px)" }}
          >
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 z-0 overflow-hidden"
              style={{
                bottom: "-72px",
                background: heroGradient,
              }}
            />
            <div className="relative z-10 flex min-h-9 items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
            </div>
            <div className="relative z-10 flex flex-col items-center px-2 text-center">
              <div className="grid h-20 w-20 place-items-center overflow-hidden">{heroIcon}</div>
              <TappableField
                ariaLabel="Изменить название"
                disabled={!canEditFields}
                onClick={canEditFields ? () => openFieldEdit("name") : undefined}
              >
                <h1
                  className="mt-3 max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {goal.name}
                </h1>
              </TappableField>
              <div className="mt-3 flex items-center justify-center gap-1.5">
                <span
                  className="text-[28px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                  style={{ color: currentBarColor }}
                >
                  {formatAmount(currentAmount)}
                </span>
                <span className="text-base font-medium" style={{ color: MUTED }}>
                  /
                </span>
                <TappableField
                  ariaLabel="Изменить сумму бюджета"
                  disabled={!canEditFields}
                  onClick={canEditFields ? () => openFieldEdit("amount") : undefined}
                  className="inline-flex items-center gap-1.5"
                >
                  <span
                    className="text-[28px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    {formatAmount(goal.amount)}
                  </span>
                  <CurrencyChip code="RUB" tone={amountTone} />
                </TappableField>
              </div>
              {heroProgressBar}
            </div>
          </div>

          <div className="relative z-10 -mt-4 flex w-full flex-col gap-6 px-4">
            {actionsBar}
            {transactionsNav}
            {categoryCard}
            {paramsCard}
            {historyCard}
            {metaFooter}
          </div>
        </div>
        <MobileGoalEditScreen
          open={editScreenOpen}
          goal={goal}
          categoryNodes={categoryNodes}
          accountingStartDate={accountingStartDate}
          onClose={() => setEditScreenOpen(false)}
          onSaved={async (updated) => {
            setGoal(updated);
            await load(true);
          }}
          onCategoriesChanged={async () => {
            const cats = await fetchCategories();
            setCategoryNodes(cats);
          }}
        />
        <MobileGoalFieldEditor
          open={editingField != null}
          field={editingField}
          goal={goal}
          categoryNodes={categoryNodes}
          accountingStartDate={accountingStartDate}
          onClose={() => setEditingField(null)}
          onSaved={async (updated) => {
            setGoal(updated);
            await load(true);
          }}
          onCategoriesChanged={async () => {
            const cats = await fetchCategories();
            setCategoryNodes(cats);
          }}
        />
      </main>
    );
  }

  return (
    <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          {backButton}
        </div>

        <div className="flex flex-col items-center text-center">
          <div className="grid h-24 w-24 place-items-center overflow-hidden">{heroIcon}</div>
          <h1 className="mt-4 text-2xl font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {goal.name}
          </h1>
          <div className="mt-5 flex items-center gap-1.5">
            <span className="text-3xl font-semibold tabular-nums" style={{ color: currentBarColor }}>
              {formatAmount(currentAmount)}
            </span>
            <span className="text-lg font-medium" style={{ color: MUTED }}>
              /
            </span>
            <span className="text-3xl font-semibold tabular-nums" style={{ color: ACTIVE_TEXT_DARK }}>
              {formatAmount(goal.amount)}
            </span>
            <CurrencyChip code="RUB" tone={amountTone} />
          </div>
          {heroProgressBar}
        </div>

        {actionsBar}
        {transactionsNav}
        {categoryCard}
        {paramsCard}
        {historyCard}
        {metaFooter}
      </div>
    </main>
  );
}
