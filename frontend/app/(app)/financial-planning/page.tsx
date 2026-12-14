"use client";

import { Plus, Sparkles } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";

import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { EmptyState } from "@/components/empty-state";
import { FormModal } from "@/components/form-modal";
import { MobileAddPlanWizard } from "@/components/mobile-add-plan-wizard";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import {
  PlanCard,
  PlanDesktopCardSkeleton,
  PlanMobileCardSkeleton,
  PlanSummaryCard,
  PlanSummaryCardSkeleton,
  type PlanMetricFilter,
} from "@/components/plan-card";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/form-field";
import { useSidebar } from "@/components/ui/sidebar-context";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  createPlan,
  fetchPlans,
  type PlanDirection,
  PlanOut,
} from "@/lib/api";
import {
  ACCENT,
  ACCENT_FILL_LIGHT,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { cn } from "@/lib/utils";
import { openAssistantWithPrompt } from "@/lib/assistant-prompt";
import { useOnboarding } from "@/components/onboarding-context";

export default function FinancialPlanningPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const { isCollapsed, isDesktop } = useSidebar();
  const { activeStep, isWizardOpen } = useOnboarding();
  const showOnboardingPlanCta = isWizardOpen && activeStep?.key === "planning";

  const [plans, setPlans] = useState<PlanOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [planName, setPlanName] = useState("");
  const [planDirection, setPlanDirection] = useState<PlanDirection>("EXPENSE");
  const [planComment, setPlanComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const plansData = await fetchPlans();
      setPlans(plansData);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить планы платежей");
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(load);

  const totals = useMemo(() => {
    return plans.reduce(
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
  }, [plans]);

  const openSummaryTransactions = (
    filter: Exclude<PlanMetricFilter, "total">
  ) => {
    const params = new URLSearchParams();
    params.set("preset", "plan");
    params.set("plan_filter", filter);
    router.push(`/transactions?${params.toString()}`);
  };

  const handleCreateManual = async (e: FormEvent) => {
    e.preventDefault();
    const name = planName.trim();
    if (!name) {
      setFormError("Укажите название плана платежей");
      return;
    }
    setIsSubmitting(true);
    setFormError(null);
    try {
      const created = await createPlan({
        name,
        direction: planDirection,
        comment: planComment.trim() || null,
        source: "MANUAL",
      });
      setCreateOpen(false);
      setPlanName("");
      setPlanDirection("EXPENSE");
      setPlanComment("");
      await load();
      router.push(`/financial-planning/${created.id}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Ошибка создания");
    } finally {
      setIsSubmitting(false);
    }
  };

  const cardVariant = isDesktop ? "desktop" : "mobile";

  return (
    <div className="flex-1 min-w-0">
      <div
        className={CONTENT_WIDTH_CLASS}
        style={{ paddingTop: isDesktop ? "30px" : 0 }}
      >
        <div
          className={cn(
            isDesktop ? cn(isCollapsed ? "md:px-6" : "md:px-8", "pb-24") : null
          )}
        >
          {!isDesktop ? (
            <MobileProfileHeader
              onAdd={() => setCreateOpen(true)}
              addAriaLabel="Пустой план платежей"
            />
          ) : (
            <h1 className="mb-4 text-2xl font-semibold" style={{ color: ACTIVE_TEXT_DARK }}>
              Планы платежей
            </h1>
          )}

          {error ? (
            <p className="mb-3 text-sm" style={{ color: RED }}>
              {error}
            </p>
          ) : null}

          {showOnboardingPlanCta ? (
            <div
              className="mb-4 overflow-hidden rounded-[10px] p-4"
              style={{ backgroundColor: ACCENT_FILL_LIGHT }}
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

          {isDesktop ? (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="rounded-[9px] text-sm font-normal"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-4 w-4 mr-2" />
                Пустой план платежей
              </Button>
            </div>
          ) : null}

          {loading ? (
            <div
              className={cn("flex flex-col gap-3", !isDesktop ? "mt-8" : null)}
              aria-busy
              aria-label="Загрузка планов платежей"
            >
              <PlanSummaryCardSkeleton variant={cardVariant} />
              {(isDesktop ? [1, 2, 3, 4] : [1, 2, 3]).map((idx) =>
                isDesktop ? (
                  <PlanDesktopCardSkeleton key={idx} />
                ) : (
                  <PlanMobileCardSkeleton key={idx} />
                )
              )}
            </div>
          ) : plans.length === 0 ? (
            <div className={cn(!isDesktop && "mt-8")}>
              <EmptyState message="Пока нет планов платежей. Создайте через ИИ: зарплата, аренда, кредит…" />
            </div>
          ) : (
            <div className={cn("flex flex-col gap-3", !isDesktop ? "mt-8" : null)}>
              <PlanSummaryCard
                planned={totals.planned}
                realized={totals.realized}
                dueAmount={totals.due}
                realizedCount={totals.realizedCount}
                overdue={totals.overdue}
                upcoming={totals.upcoming}
                overdueAmount={totals.overdueAmount}
                upcomingAmount={totals.upcomingAmount}
                variant={cardVariant}
                onMetricClick={openSummaryTransactions}
              />

              {plans.map((plan) => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  variant={cardVariant}
                  onOpen={(p) => router.push(`/financial-planning/${p.id}`)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {!isDesktop ? (
        <MobileAddPlanWizard
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onSuccess={async (created, meta) => {
            await load();
            if (meta?.openAssistant) return;
            router.push(`/financial-planning/${created.id}`);
          }}
        />
      ) : (
        <FormModal
          open={createOpen}
          onOpenChange={setCreateOpen}
          title="Новый план платежей"
          onSubmit={handleCreateManual}
          onCancel={() => setCreateOpen(false)}
          submitLabel="Создать"
          loading={isSubmitting}
          formError={formError}
        >
          <SelectField
            label="Тип"
            value={planDirection}
            onValueChange={(value) =>
              setPlanDirection(value === "INCOME" ? "INCOME" : "EXPENSE")
            }
            options={[
              { value: "EXPENSE", label: "Расход" },
              { value: "INCOME", label: "Доход" },
            ]}
          />
          <TextField
            label="Название"
            value={planName}
            onChange={(e) => setPlanName(e.target.value)}
            placeholder="Например: Аренда квартиры"
            autoFocus
          />
          <TextField
            label="Комментарий"
            value={planComment}
            onChange={(e) => setPlanComment(e.target.value)}
            placeholder="Необязательно — чтобы потом было понятнее"
          />
          <p className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Плановые операции удобнее добавить через ИИ после создания.
          </p>
        </FormModal>
      )}
    </div>
  );
}
