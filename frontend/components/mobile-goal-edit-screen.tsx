"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CreateCategoryModal } from "@/components/create-category-modal";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  GoalAmountField,
  GoalCategoryField,
  GoalCurrencyField,
  GoalDatesField,
  GoalNameField,
  GoalPeriodField,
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
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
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

function FieldBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-2">
      <p className="text-sm font-medium" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        {label}
      </p>
      <div className="min-w-0 max-w-full">{children}</div>
    </div>
  );
}

export function MobileGoalEditScreen({
  open,
  goal,
  categoryNodes,
  currencies,
  accountingStartDate,
  onClose,
  onSaved,
  onCategoriesChanged,
}: {
  open: boolean;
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
  const initializedGoalId = useRef<number | null>(null);

  const categoryLookup = useMemo(() => buildCategoryLookup(categoryNodes), [categoryNodes]);

  useEffect(() => {
    if (!open || !goal) {
      if (!open) initializedGoalId.current = null;
      return;
    }
    if (initializedGoalId.current === goal.id) return;
    initializedGoalId.current = goal.id;
    setName(goal.name);
    setPeriod(goal.period);
    setCustomStartDate(goal.custom_start_date ?? "");
    setCustomEndDate(goal.custom_end_date ?? "");
    setCurrencyCode((goal.currency_code ?? "RUB").toUpperCase());
    setAmountStr(formatCentsForInput(goal.amount));
    setSelectedPath(pathFromGoal(goal, categoryLookup));
    setError(null);
    setSaving(false);
  }, [open, goal, categoryLookup]);

  if (!goal) return null;

  const resolveCategoryId = (path: { l1: string; l2: string; l3: string } | null) => {
    if (!path) return null;
    const key = makeCategoryPathKey(
      normalizeCategoryValue(path.l1),
      normalizeCategoryValue(path.l2),
      normalizeCategoryValue(path.l3)
    );
    return categoryLookup.pathToId.get(key) ?? null;
  };

  const save = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Укажите название бюджета.");
      return;
    }

    const amountCents = parseRubToCents(normalizeRubOnBlur(amountStr));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      setError("Укажите сумму бюджета.");
      return;
    }

    const categoryId = resolveCategoryId(selectedPath);
    if (!categoryId) {
      setError("Выберите категорию.");
      return;
    }

    if (period === "CUSTOM") {
      if (!customStartDate || !customEndDate) {
        setError("Укажите период для бюджета.");
        return;
      }
      if (customEndDate < customStartDate) {
        setError("Дата окончания не может быть раньше даты начала.");
        return;
      }
      if (accountingStartDate && customStartDate < accountingStartDate) {
        setError("Дата начала бюджета не может быть раньше даты начала учета.");
        return;
      }
    }

    const payload: GoalCreate = {
      name: trimmedName,
      period,
      category_id: categoryId,
      amount: amountCents,
      currency_code: currencyCode,
      custom_start_date: period === "CUSTOM" ? customStartDate : null,
      custom_end_date: period === "CUSTOM" ? customEndDate : null,
    };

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
        ariaLabel="Редактировать бюджет"
        title="Редактировать"
        description="Измените нужные поля — механика как при создании."
        error={error}
        onClose={onClose}
        onBack={onClose}
        primaryLabel="Сохранить"
        onPrimary={() => void save()}
        primaryBusy={saving}
        contentClassName="!justify-start"
      >
        <div className="grid min-w-0 w-full max-w-full gap-5">
          <FieldBlock label="Название">
            <GoalNameField value={name} onChange={setName} autoFocus={false} />
          </FieldBlock>

          <FieldBlock label="Период">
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
          </FieldBlock>

          {period === "CUSTOM" ? (
            <FieldBlock label="Даты периода">
              <GoalDatesField
                startDate={customStartDate}
                endDate={customEndDate}
                onStartChange={setCustomStartDate}
                onEndChange={setCustomEndDate}
                minDate={accountingStartDate}
              />
            </FieldBlock>
          ) : null}

          <FieldBlock label="Категория">
            <GoalCategoryField
              categoryNodes={categoryNodes}
              selectedPath={selectedPath}
              onChange={setSelectedPath}
              onAddCategory={() => setCreateCategoryOpen(true)}
              disabled={saving}
            />
          </FieldBlock>

          <FieldBlock label="Валюта">
            <GoalCurrencyField
              currencies={currencies}
              value={currencyCode}
              onChange={setCurrencyCode}
              disabled={saving}
            />
          </FieldBlock>

          <FieldBlock label="Сумма">
            <GoalAmountField
              value={amountStr}
              onChange={setAmountStr}
              autoFocus={false}
              currencyCode={currencyCode}
              onSubmit={() => setAmountStr((prev) => normalizeRubOnBlur(prev))}
            />
          </FieldBlock>
        </div>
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
