"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useState } from "react";

import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  PLAN_FIELD_META,
  PlanCommentField,
  PlanDirectionField,
  PlanNameField,
  type PlanFieldId,
} from "@/components/mobile-plan-fields";
import { updatePlan, type PlanDirection, type PlanOut } from "@/lib/api";

export function MobilePlanFieldEditor({
  open,
  field,
  plan,
  onClose,
  onSaved,
}: {
  open: boolean;
  field: PlanFieldId | null;
  plan: PlanOut | null;
  onClose: () => void;
  onSaved: (plan: PlanOut) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [direction, setDirection] = useState<PlanDirection>("EXPENSE");
  const [comment, setComment] = useState("");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !plan || !field) return;
    setName(plan.name);
    setDirection(plan.direction === "INCOME" ? "INCOME" : "EXPENSE");
    setComment(plan.comment ?? "");
    setError(null);
    setSaving(false);
  }, [open, plan, field]);

  if (!field || !plan) return null;

  const meta = PLAN_FIELD_META[field];

  const validate = (): string | null => {
    if (field === "name" && !name.trim()) return "Укажите название плана платежей.";
    if (field === "direction" && direction !== "INCOME" && direction !== "EXPENSE") {
      return "Выберите тип плана платежей.";
    }
    return null;
  };

  const save = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updatePlan(plan.id, {
        name: field === "name" ? name.trim() : plan.name,
        comment:
          field === "comment" ? comment.trim() || null : plan.comment ?? null,
        direction: field === "direction" ? direction : plan.direction,
      });
      await onSaved(updated);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить.");
    } finally {
      setSaving(false);
    }
  };

  return (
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
      {field === "direction" ? (
        <PlanDirectionField value={direction} onChange={setDirection} />
      ) : null}
      {field === "name" ? (
        <PlanNameField
          value={name}
          onChange={setName}
          direction={direction}
          onSubmit={() => void save()}
        />
      ) : null}
      {field === "comment" ? (
        <PlanCommentField value={comment} onChange={setComment} />
      ) : null}
    </MobileFieldFlowShell>
  );
}
