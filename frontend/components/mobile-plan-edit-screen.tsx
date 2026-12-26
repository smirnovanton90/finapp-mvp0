"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  PlanCommentField,
  PlanDirectionField,
  PlanNameField,
} from "@/components/mobile-plan-fields";
import { updatePlan, type PlanDirection, type PlanOut } from "@/lib/api";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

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

export function MobilePlanEditScreen({
  open,
  plan,
  onClose,
  onSaved,
}: {
  open: boolean;
  plan: PlanOut | null;
  onClose: () => void;
  onSaved: (plan: PlanOut) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [direction, setDirection] = useState<PlanDirection>("EXPENSE");
  const [comment, setComment] = useState("");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const initializedPlanId = useRef<number | null>(null);

  useEffect(() => {
    if (!open || !plan) {
      if (!open) initializedPlanId.current = null;
      return;
    }
    if (initializedPlanId.current === plan.id) return;
    initializedPlanId.current = plan.id;
    setName(plan.name);
    setDirection(plan.direction === "INCOME" ? "INCOME" : "EXPENSE");
    setComment(plan.comment ?? "");
    setError(null);
    setSaving(false);
  }, [open, plan]);

  if (!plan) return null;

  const save = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Укажите название плана платежей.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updatePlan(plan.id, {
        name: trimmedName,
        comment: comment.trim() || null,
        direction,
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
      ariaLabel="Редактировать план платежей"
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
        <FieldBlock label="Тип">
          <PlanDirectionField value={direction} onChange={setDirection} />
        </FieldBlock>

        <FieldBlock label="Название">
          <PlanNameField
            value={name}
            onChange={setName}
            direction={direction}
            autoFocus={false}
          />
        </FieldBlock>

        <FieldBlock label="Комментарий">
          <PlanCommentField value={comment} onChange={setComment} />
        </FieldBlock>
      </div>
    </MobileFieldFlowShell>
  );
}
