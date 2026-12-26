"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useState } from "react";
import { CreateCategoryModal } from "@/components/create-category-modal";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  GOAL_FIELD_META,
  GoalAmountField,
  GoalCategoryField,
  GoalCurrencyField,
  GoalDatesField,
  GoalNameField,
  GoalPeriodField,
  type GoalFieldId,
} from "@/components/mobile-goal-fields";
import {
  updateGoal,
  type CurrencyOut,
  type GoalCreate,
  type GoalOut,
  type GoalPeriod,
} from "@/lib/api";
import {
  buildCategoryLookup,
  makeCategoryPathKey,
  type CategoryNode,
} from "@/lib/categories";
import { formatCentsForInput, normalizeRubOnBlur, parseRubToCents } from "@/lib/format-rub";

const CATEGORY_PLACEHOLDER = "-";

function normalizeCategoryValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === CATEGORY_PLACEHOLDER) return "";
  return trimmed;
}

function pathFromGoal(goal: GoalOut, lookup: ReturnType<typeof buildCategoryLookup>) {
  const path = lookup.idToPath.get(goal.category_id) ?? [];
  return {
    l1: path[0] ?? "",
    l2: path[1] ?? CATEGORY_PLACEHOLDER,
    l3: path[2] ?? CATEGORY_PLACEHOLDER,
  };
}

export function MobileGoalFieldEditor({
  open,
  field,
  goal,
  categoryNodes,
  currencies,
  accountingStartDate,
  onClose,
  onSaved,
  onCategoriesChanged,
}: {
  open: boolean;
  field: GoalFieldId | null;
  goal: GoalOut | null;
  categoryNodes: CategoryNode[];
  currencies: CurrencyOut[];
  accountingStartDate?: string | null;
  onClose: () => void;
  onSaved: (goal: GoalOut) => void | Promise<void>;
  onCategoriesChanged?: () => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [period, setPeriod] = useState<GoalPeriod>("MONTHLY");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [currencyCode, setCurrencyCode] = useState("RUB");
  const [amountStr, setAmountStr] = useState("");
  const [selectedPath, setSelectedPath] = useState<{ l1: string; l2: string; l3: string } | null>(null);
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);

  useEffect(() => {
    if (!open || !goal || !field) return;
    setName(goal.name);
    setPeriod(goal.period);
    setCustomStartDate(goal.custom_start_date ?? "");
    setCustomEndDate(goal.custom_end_date ?? "");
    setCurrencyCode((goal.currency_code ?? "RUB").toUpperCase());
    setAmountStr(formatCentsForInput(goal.amount));
    setSelectedPath(pathFromGoal(goal, categoryLookup));
    setError(null);
    setSaving(false);
  }, [open, goal, field, categoryLookup]);

  if (!field || !goal) return null;

  const meta = GOAL_FIELD_META[field];
  const activeField: GoalFieldId =
    field === "period" && period === "CUSTOM" ? "period" : field;

  const resolveCategoryId = (path: { l1: string; l2: string; l3: string } | null) => {
    if (!path) return null;
    const key = makeCategoryPathKey(
      normalizeCategoryValue(path.l1),
      normalizeCategoryValue(path.l2),
      normalizeCategoryValue(path.l3)
    );
    return categoryLookup.pathToId.get(key) ?? null;
  };

  const buildPayload = (): GoalCreate | null => {
    const categoryId =
      field === "category" ? resolveCategoryId(selectedPath) : goal.category_id;
    if (!categoryId) return null;

    const nextPeriod = field === "period" || field === "dates" ? period : goal.period;
    const nextName = field === "name" ? name.trim() : goal.name;
    const amountCents =
      field === "amount" ? parseRubToCents(amountStr) : goal.amount;

    let start = goal.custom_start_date ?? null;
    let end = goal.custom_end_date ?? null;
    if (field === "period") {
      if (nextPeriod !== "CUSTOM") {
        start = null;
        end = null;
      } else {
        start = customStartDate || null;
        end = customEndDate || null;
      }
    }
    if (field === "dates") {
      start = customStartDate || null;
      end = customEndDate || null;
    }

    return {
      name: nextName,
      period: nextPeriod,
      category_id: categoryId,
      amount: amountCents,
      currency_code: currencyCode,
      custom_start_date: nextPeriod === "CUSTOM" ? start : null,
      custom_end_date: nextPeriod === "CUSTOM" ? end : null,
    };
  };

  const validate = (): string | null => {
    if (field === "name" && !name.trim()) return "Укажите название бюджета.";
    if (field === "amount") {
      const cents = parseRubToCents(amountStr);
      if (!Number.isFinite(cents) || cents <= 0) return "Укажите сумму бюджета.";
    }
    if (field === "category" && !resolveCategoryId(selectedPath)) return "Выберите категорию.";
    if (field === "currency" && !currencyCode) return "Выберите валюту бюджета.";
    if (field === "period" && period === "CUSTOM") {
      if (!customStartDate || !customEndDate) return "Укажите период для бюджета.";
    }
    if (field === "dates" || (field === "period" && period === "CUSTOM")) {
      if (!customStartDate || !customEndDate) return "Укажите период для бюджета.";
      if (customEndDate < customStartDate) return "Дата окончания не может быть раньше даты начала.";
      if (accountingStartDate && customStartDate < accountingStartDate) {
        return "Дата начала бюджета не может быть раньше даты начала учета.";
      }
    }
    return null;
  };

  const save = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }
    const payload = buildPayload();
    if (!payload || !Number.isFinite(payload.amount) || payload.amount <= 0) {
      setError("Проверьте данные бюджета.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updateGoal(goal.id, payload);
      await onSaved(updated);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <MobileFieldFlowShell
        open={open}
        mode="edit-field"
        ariaLabel={`Изменить: ${meta.editLabel}`}
        title={meta.title}
        description={meta.description}
        error={error}
        onClose={onClose}
        onBack={onClose}
        primaryLabel="Сохранить"
        onPrimary={() => void save()}
        primaryBusy={saving}
      >
        {activeField === "name" && (
          <GoalNameField value={name} onChange={setName} onSubmit={() => void save()} />
        )}
        {field === "period" && (
          <div className="flex flex-col gap-4">
            <GoalPeriodField
              value={period}
              onChange={(next) => {
                setPeriod(next);
                if (next !== "CUSTOM") {
                  setCustomStartDate("");
                  setCustomEndDate("");
                }
              }}
            />
            {period === "CUSTOM" ? (
              <GoalDatesField
                startDate={customStartDate}
                endDate={customEndDate}
                onStartChange={setCustomStartDate}
                onEndChange={setCustomEndDate}
                minDate={accountingStartDate}
              />
            ) : null}
          </div>
        )}
        {field === "dates" && (
          <GoalDatesField
            startDate={customStartDate}
            endDate={customEndDate}
            onStartChange={setCustomStartDate}
            onEndChange={setCustomEndDate}
            minDate={accountingStartDate}
          />
        )}
        {field === "category" && (
          <GoalCategoryField
            categoryNodes={categoryNodes}
            selectedPath={selectedPath}
            onChange={setSelectedPath}
            onAddCategory={() => setCreateCategoryOpen(true)}
            disabled={saving}
          />
        )}
        {field === "currency" && (
          <GoalCurrencyField
            currencies={currencies}
            value={currencyCode}
            onChange={setCurrencyCode}
            disabled={saving}
          />
        )}
        {field === "amount" && (
          <GoalAmountField
            value={amountStr}
            onChange={setAmountStr}
            currencyCode={currencyCode}
            onSubmit={() => {
              setAmountStr((prev) => normalizeRubOnBlur(prev));
              void save();
            }}
          />
        )}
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
