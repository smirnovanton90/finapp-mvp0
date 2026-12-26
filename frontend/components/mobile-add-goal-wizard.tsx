"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useState } from "react";
import { useBaseCurrency } from "@/components/base-currency-context";
import { CreateCategoryModal } from "@/components/create-category-modal";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  GOAL_CONFIRM_META,
  GOAL_FIELD_META,
  GoalAmountField,
  GoalCategoryField,
  GoalConfirmPreview,
  GoalCurrencyField,
  GoalDatesField,
  GoalNameField,
  GoalPeriodField,
  type GoalWizardStepId,
} from "@/components/mobile-goal-fields";
import {
  createGoal,
  fetchFxRatesBatch,
  type CurrencyOut,
  type FxRateOut,
  type GoalCreate,
  type GoalOut,
  type GoalPeriod,
} from "@/lib/api";
import { convertMinorBetweenCurrencies, getCurrencyRateForDate } from "@/lib/currency";
import { todayDateKey } from "@/lib/timezone";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import { normalizeRubOnBlur, parseRubToCents } from "@/lib/format-rub";
import { useWizardSelectionPause } from "@/hooks/use-wizard-selection-pause";

const CATEGORY_PLACEHOLDER = "-";

function buildSteps(period: GoalPeriod): GoalWizardStepId[] {
  if (period === "CUSTOM") {
    return ["name", "period", "dates", "category", "currency", "amount", "confirm"];
  }
  return ["name", "period", "category", "currency", "amount", "confirm"];
}

function normalizeCategoryValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
  return trimmed;
}

export function MobileAddGoalWizard({
  open,
  onClose,
  onSuccess,
  categoryNodes,
  currencies,
  accountingStartDate,
  onCategoriesChanged,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (goal: GoalOut) => void | Promise<void>;
  categoryNodes: CategoryNode[];
  currencies: CurrencyOut[];
  accountingStartDate?: string | null;
  onCategoriesChanged?: () => void | Promise<void>;
}) {
  const { baseCurrency } = useBaseCurrency();
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [name, setName] = useState("");
  const [period, setPeriod] = useState<GoalPeriod>("MONTHLY");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [currencyCode, setCurrencyCode] = useState((baseCurrency || "RUB").toUpperCase());
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>({});
  const [amountStr, setAmountStr] = useState("");
  const [selectedPath, setSelectedPath] = useState<{ l1: string; l2: string; l3: string } | null>(null);
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const pauseThen = useWizardSelectionPause();

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);
  const steps = useMemo(() => buildSteps(period), [period]);
  const step = steps[Math.min(stepIndex, steps.length - 1)] ?? "name";
  const meta = step === "confirm" ? GOAL_CONFIRM_META : GOAL_FIELD_META[step];

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setStepMotion("forward");
    setName("");
    setPeriod("MONTHLY");
    setCustomStartDate("");
    setCustomEndDate("");
    setCurrencyCode((baseCurrency || "RUB").toUpperCase());
    setAmountStr("");
    setSelectedPath(null);
    setError(null);
    setSaving(false);
  }, [open, baseCurrency]);

  useEffect(() => {
    if (stepIndex >= steps.length) setStepIndex(Math.max(0, steps.length - 1));
  }, [stepIndex, steps.length]);

  useEffect(() => {
    if (!open) return;
    const code = currencyCode.toUpperCase();
    if (code === (baseCurrency || "RUB").toUpperCase()) {
      setFxRatesByDate({});
      return;
    }
    let cancelled = false;
    fetchFxRatesBatch([todayDateKey()])
      .then((rates) => {
        if (!cancelled) setFxRatesByDate(rates ?? {});
      })
      .catch(() => {
        if (!cancelled) setFxRatesByDate({});
      });
    return () => {
      cancelled = true;
    };
  }, [open, currencyCode, baseCurrency]);

  const resolveCategoryId = () => {
    if (!selectedPath) return null;
    const key = makeCategoryPathKey(
      normalizeCategoryValue(selectedPath.l1),
      normalizeCategoryValue(selectedPath.l2),
      normalizeCategoryValue(selectedPath.l3)
    );
    return categoryLookup.pathToId.get(key) ?? null;
  };

  const categoryId = resolveCategoryId();
  const amountCents = parseRubToCents(amountStr);
  const categoryPathLabel = selectedPath
    ? [selectedPath.l1, selectedPath.l2, selectedPath.l3].filter(Boolean).join(" / ")
    : "";
  const isIncomeGoal =
    categoryId != null && categoryLookup.idToScope?.get(categoryId) === "INCOME";

  const previewBaseAmount =
    Number.isFinite(amountCents) && amountCents > 0
      ? currencyCode.toUpperCase() === (baseCurrency || "RUB").toUpperCase()
        ? amountCents
        : (() => {
            const dateKey = todayDateKey();
            return convertMinorBetweenCurrencies(
              amountCents,
              currencyCode.toUpperCase(),
              baseCurrency,
              (code) => getCurrencyRateForDate(fxRatesByDate, dateKey, code)
            );
          })()
      : null;
  const previewGoal: GoalOut | null =
    categoryId != null && Number.isFinite(amountCents) && amountCents > 0
      ? {
          id: -1,
          name: name.trim() || "Бюджет",
          period,
          custom_start_date: period === "CUSTOM" ? customStartDate || null : null,
          custom_end_date: period === "CUSTOM" ? customEndDate || null : null,
          category_id: categoryId,
          amount: amountCents,
          amount_rub: amountCents,
          amount_base: previewBaseAmount ?? undefined,
          currency_code: currencyCode,
          base_currency: baseCurrency,
          created_at: new Date().toISOString(),
          deleted_at: null,
          source: "MANUAL",
        }
      : null;

  const validateCurrent = (): string | null => {
    if (step === "name" && !name.trim()) return "Укажите название бюджета.";
    if (step === "dates") {
      if (!customStartDate || !customEndDate) return "Укажите период для бюджета.";
      if (customEndDate < customStartDate) return "Дата окончания не может быть раньше даты начала.";
      if (accountingStartDate && customStartDate < accountingStartDate) {
        return "Дата начала бюджета не может быть раньше даты начала учета.";
      }
    }
    if (step === "category" && !resolveCategoryId()) return "Выберите категорию.";
    if (step === "currency" && !currencyCode) return "Выберите валюту бюджета.";
    if (step === "amount") {
      const cents = parseRubToCents(amountStr);
      if (!Number.isFinite(cents) || cents <= 0) return "Укажите сумму бюджета.";
    }
    if (step === "confirm" && !previewGoal) return "Проверьте данные бюджета.";
    return null;
  };

  const goBack = () => {
    setError(null);
    if (stepIndex === 0) {
      onClose();
      return;
    }
    setStepMotion("back");
    setStepIndex((i) => i - 1);
  };

  const advanceAfterSelect = () => {
    setError(null);
    pauseThen(() => {
      setStepMotion("forward");
      setStepIndex((i) => i + 1);
    });
  };

  const goNext = async () => {
    const validationError = validateCurrent();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    if (stepIndex < steps.length - 1) {
      setStepMotion("forward");
      setStepIndex((i) => i + 1);
      return;
    }

    if (!previewGoal) {
      setError("Проверьте данные бюджета.");
      return;
    }

    const payload: GoalCreate = {
      name: previewGoal.name,
      period: previewGoal.period,
      category_id: previewGoal.category_id,
      amount: previewGoal.amount,
      currency_code: currencyCode,
      custom_start_date: previewGoal.custom_start_date,
      custom_end_date: previewGoal.custom_end_date,
    };

    setSaving(true);
    try {
      const created = await createGoal(payload);
      await onSuccess(created);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось добавить бюджет.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <MobileFieldFlowShell
        open={open}
        mode="create"
        ariaLabel="Добавление бюджета"
        title={meta.title}
        description={meta.description}
        progress={{ current: stepIndex, total: steps.length, label: meta.editLabel }}
        stepKey={step}
        stepMotion={stepMotion}
        error={error}
        onClose={onClose}
        onBack={goBack}
        primaryLabel={step === "confirm" ? "Добавить бюджет" : "Далее"}
        onPrimary={() => void goNext()}
        primaryBusy={saving}
      >
        {step === "name" && (
          <GoalNameField value={name} onChange={setName} onSubmit={() => void goNext()} />
        )}
        {step === "period" && (
          <GoalPeriodField
            value={period}
            onChange={(next) => {
              setPeriod(next);
              if (next !== "CUSTOM") {
                setCustomStartDate("");
                setCustomEndDate("");
              }
              advanceAfterSelect();
            }}
          />
        )}
        {step === "dates" && (
          <GoalDatesField
            startDate={customStartDate}
            endDate={customEndDate}
            onStartChange={setCustomStartDate}
            onEndChange={setCustomEndDate}
            onEndComplete={(next) => {
              if (customStartDate && next && next >= customStartDate) {
                advanceAfterSelect();
              }
            }}
            minDate={accountingStartDate}
          />
        )}
        {step === "category" && (
          <GoalCategoryField
            categoryNodes={categoryNodes}
            selectedPath={selectedPath}
            onChange={(path) => {
              setSelectedPath(path);
              if (path) advanceAfterSelect();
            }}
            onAddCategory={() => setCreateCategoryOpen(true)}
            disabled={saving}
          />
        )}
        {step === "currency" && (
          <GoalCurrencyField
            currencies={currencies}
            value={currencyCode}
            onChange={(code) => {
              setCurrencyCode(code);
              advanceAfterSelect();
            }}
          />
        )}
        {step === "amount" && (
          <GoalAmountField
            value={amountStr}
            onChange={setAmountStr}
            currencyCode={currencyCode}
            onSubmit={() => {
              setAmountStr((prev) => normalizeRubOnBlur(prev));
              void goNext();
            }}
          />
        )}
        {step === "confirm" && previewGoal ? (
          <GoalConfirmPreview
            goal={previewGoal}
            categoryLookup={categoryLookup}
            categoryPathLabel={categoryPathLabel}
            isIncomeGoal={isIncomeGoal}
          />
        ) : null}
      </MobileFieldFlowShell>

      <CreateCategoryModal
        open={createCategoryOpen}
        onOpenChange={setCreateCategoryOpen}
        onSuccess={async () => {
          await onCategoriesChanged?.();
          setCreateCategoryOpen(false);
        }}
      />
    </>
  );
}
