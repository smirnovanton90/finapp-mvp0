"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { CategoryIconImage } from "@/components/category-icon-image";
import { ConfirmModal } from "@/components/confirm-modal";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobileFieldEditChooser } from "@/components/mobile-field-edit-chooser";
import { MobileGoalFieldEditor } from "@/components/mobile-goal-field-editor";
import {
  GOAL_FIELD_META,
  type GoalFieldId,
} from "@/components/mobile-goal-fields";
import { TappableField } from "@/components/mobile-tappable-field";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  API_BASE,
  deleteGoal,
  fetchCategories,
  fetchGoalProgress,
  fetchGoals,
  type EntitySource,
  type GoalOut,
  type GoalProgress,
} from "@/lib/api";
import { buildCategoryLookup, type CategoryNode } from "@/lib/categories";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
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
import { deleteIconPath, editIconPath } from "@/lib/image-paths";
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

function MobileSkeleton() {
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
              background:
                "linear-gradient(180deg, #000000 0%, #0a0a12 28%, #12121e 52%, #050508 78%, #000000 100%)",
            }}
          />
          <div className="relative z-10 flex items-center justify-center">
            <div className="absolute left-0 top-1/2 -translate-y-1/2">
              <Skeleton className="size-9 rounded-lg" />
            </div>
            <Skeleton className="h-4 w-36 rounded-[4px]" />
          </div>
          <div className="relative z-10 flex flex-col items-center px-2">
            <Skeleton circle className="size-20" />
            <Skeleton className="mt-3 h-6 w-44 rounded-[4px]" />
            <Skeleton className="mt-3 h-7 w-40 rounded-[4px]" />
            <Skeleton className="mt-2.5 h-4 w-28 rounded-[4px]" />
          </div>
        </div>
        <div className="relative z-10 -mt-4 flex w-full flex-col gap-6 px-4">
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-28 w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
      </div>
    </main>
  );
}

export default function GoalDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { isDesktop } = useSidebar();
  const { accountingStartDate } = useAccountingStart();
  const goalId = Number(params?.id);

  const [goal, setGoal] = useState<GoalOut | null>(null);
  const [progress, setProgress] = useState<GoalProgress | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editChooserOpen, setEditChooserOpen] = useState(false);
  const [editingField, setEditingField] = useState<GoalFieldId | null>(null);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  const load = useCallback(async (silent = false) => {
    if (!Number.isFinite(goalId)) {
      setError("Цель не найдена");
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [goalsData, categoriesData, progressData] = await Promise.all([
        fetchGoals({ include_deleted: true }),
        fetchCategories(),
        fetchGoalProgress({ include_deleted: true, include_history: true }),
      ]);
      const found = goalsData.find((item) => item.id === goalId) ?? null;
      if (!found) {
        setGoal(null);
        setError("Цель не найдена");
        return;
      }
      setGoal(found);
      setCategoryNodes(categoriesData);
      setProgress(progressData.find((row) => row.goal_id === goalId) ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось загрузить цель");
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
    goal && goal.amount > 0 ? Math.min(currentAmount / goal.amount, 1) : 0;
  const currentBarColor = getGoalProgressColor(
    goal && goal.amount > 0 ? currentAmount / goal.amount : 0,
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
    <IconButton variant="ghost" size="icon" asChild aria-label="К целям">
      <Link href="/goals" className="text-white/90 hover:text-white active:scale-90">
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
    setEditChooserOpen(false);
    setEditingField(field);
  };

  const headerEditDelete = goal ? (
    <div className="flex items-center gap-1">
      {!isDeleted ? (
        <IconButton
          type="button"
          aria-label="Редактировать"
          disabled={actionBusy}
          onClick={() => {
            if (isDesktop) {
              router.push(`/goals?edit=${goal.id}`);
              return;
            }
            setEditChooserOpen(true);
          }}
        >
          <Image
            src={editIconPath()}
            width={20}
            height={20}
            alt=""
            unoptimized
            className="size-5 object-contain"
          />
        </IconButton>
      ) : null}
      <IconButton
        type="button"
        aria-label="Удалить"
        disabled={actionBusy || isDeleted}
        onClick={() => {
          if (actionBusy || isDeleted) return;
          setDeleteOpen(true);
        }}
      >
        <Image
          src={deleteIconPath()}
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 object-contain"
        />
      </IconButton>
    </div>
  ) : null;

  const deleteModal = goal ? (
    <ConfirmModal
      open={deleteOpen}
      onOpenChange={setDeleteOpen}
      title="Удалить цель?"
      description="Цель будет перемещена в раздел удалённых."
      confirmLabel="Удалить"
      variant="destructive"
      loading={actionBusy}
      onConfirm={async () => {
        setActionBusy(true);
        try {
          await deleteGoal(goal.id);
          router.push("/goals");
        } finally {
          setActionBusy(false);
        }
      }}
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
    return isDesktop ? (
      <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)}>
        <div className="mx-auto max-w-3xl space-y-6">
          <Skeleton className="size-9 rounded-lg" />
          <div className="flex flex-col items-center">
            <Skeleton circle className="size-24" />
            <Skeleton className="mt-4 h-7 w-48 rounded-[4px]" />
            <Skeleton className="mt-5 h-9 w-40 rounded-[4px]" />
          </div>
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-28 w-full rounded-lg" />
        </div>
      </main>
    ) : (
      <MobileSkeleton />
    );
  }

  const canEditFields = !isDesktop && !isDeleted;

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
            const ratio = goal.amount > 0 ? period.rub_cents / goal.amount : 0;
            const barColor = getGoalProgressColor(ratio, isIncomeGoal);
            const progressValue = Math.min(Math.max(ratio, 0), 1);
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
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${progressValue * 100}%`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    ) : null;

  const metaFooter = (
    <div className="flex flex-col gap-1.5 px-1 text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
      <div>Создана {heroDateTimeLabel(goal.created_at)}</div>
      {goal.source ? (
        <div>Источник: {GOAL_SOURCE_LABELS[goal.source] ?? goal.source}</div>
      ) : null}
      {goal.deleted_at ? <div>Удалена {heroDateTimeLabel(goal.deleted_at)}</div> : null}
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
            <div className="relative z-10 flex items-center justify-center">
              <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              <div className="absolute right-0 top-1/2 -translate-y-1/2">{headerEditDelete}</div>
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
                  ariaLabel="Изменить сумму цели"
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
            {categoryCard}
            {paramsCard}
            {historyCard}
            {metaFooter}
          </div>
        </div>
        {deleteModal}
        <MobileFieldEditChooser
          open={editChooserOpen}
          options={[
            {
              id: "name",
              label: GOAL_FIELD_META.name.editLabel,
              valueLabel: goal.name,
            },
            {
              id: "amount",
              label: GOAL_FIELD_META.amount.editLabel,
              valueLabel: formatAmount(goal.amount),
            },
            {
              id: "period",
              label: GOAL_FIELD_META.period.editLabel,
              valueLabel: periodLabel,
            },
            {
              id: "category",
              label: GOAL_FIELD_META.category.editLabel,
              valueLabel: categoryLeaf,
            },
          ]}
          onClose={() => setEditChooserOpen(false)}
          onSelect={(id) => openFieldEdit(id as GoalFieldId)}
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
          {headerEditDelete}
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

        {categoryCard}
        {paramsCard}
        {historyCard}
        {metaFooter}
      </div>
      {deleteModal}
    </main>
  );
}
