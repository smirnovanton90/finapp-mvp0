"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  MobileFieldChoiceButton,
  MobileFieldFlowShell,
} from "@/components/mobile-field-flow-shell";
import {
  PLAN_FIELD_META,
  PlanCommentField,
  PlanDirectionField,
  PlanNameField,
} from "@/components/mobile-plan-fields";
import { PlanCard } from "@/components/plan-card";
import { MobileTransactionPickerScreen } from "@/components/mobile-transaction-picker-screen";
import {
  buildPlanCreatedAssistantPrompt,
  openAssistantWithHandoff,
} from "@/lib/assistant-prompt";
import {
  attachTransactionsToPlan,
  createPlan,
  type PlanDirection,
  type PlanOut,
  type TransactionOut,
} from "@/lib/api";
import { addIconPath, AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";

const STEPS = ["direction", "name", "comment", "confirm"] as const;

const CONFIRM_META = {
  title: "Проверьте план платежей",
  description:
    "Добавьте платежи в чате с Финатиком, прикрепите существующие транзакции — или создайте пустой.",
  editLabel: "Подтверждение",
} as const;

function PlanConfirmPreview({
  name,
  direction,
  comment,
}: {
  name: string;
  direction: PlanDirection;
  comment: string;
}) {
  const previewPlan: PlanOut = {
    id: -1,
    name: name.trim() || "План платежей",
    comment: comment.trim() || null,
    direction,
    source: "MANUAL",
    photo_url: null,
    photo_updated_at: null,
    deleted_at: null,
    closed_at: null,
    created_at: new Date().toISOString(),
    total_count: 0,
    realized_count: 0,
    overdue_count: 0,
    upcoming_count: 0,
    planned_amount_minor: 0,
    due_amount_minor: 0,
    overdue_amount_minor: 0,
    upcoming_amount_minor: 0,
    realized_amount_minor: 0,
    first_transaction_date: null,
    last_transaction_date: null,
  };

  return <PlanCard plan={previewPlan} variant="mobile" />;
}

export type MobileAddPlanWizardSuccessMeta = {
  /** План создан и сразу уходим в ассистента — не навигировать на карточку плана. */
  openAssistant?: boolean;
};

export function MobileAddPlanWizard({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (
    plan: PlanOut,
    meta?: MobileAddPlanWizardSuccessMeta
  ) => void | Promise<void>;
}) {
  const router = useRouter();
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [direction, setDirection] = useState<PlanDirection | null>(null);
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const [attachPickerOpen, setAttachPickerOpen] = useState(false);
  const [pendingAttach, setPendingAttach] = useState<TransactionOut[]>([]);

  const step = STEPS[Math.min(stepIndex, STEPS.length - 1)] ?? "direction";
  const meta = step === "confirm" ? CONFIRM_META : PLAN_FIELD_META[step];

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setStepMotion("forward");
    setDirection(null);
    setName("");
    setComment("");
    setError(null);
    setSaving(false);
    setAttachPickerOpen(false);
    setPendingAttach([]);
  }, [open]);

  const goBack = () => {
    setError(null);
    if (stepIndex === 0) {
      onClose();
      return;
    }
    setStepMotion("back");
    setStepIndex((i) => i - 1);
  };

  const advance = () => {
    setError(null);
    setStepMotion("forward");
    setStepIndex((i) => Math.min(i + 1, STEPS.length - 1));
  };

  const createPlanRecord = async () => {
    if (!direction) {
      throw new Error("Выберите тип плана платежей.");
    }
    const created = await createPlan({
      name: name.trim(),
      direction,
      comment: comment.trim() || null,
      source: "MANUAL",
    });
    if (pendingAttach.length > 0) {
      const attached = await attachTransactionsToPlan(
        created.id,
        pendingAttach.map((tx) => tx.id)
      );
      return attached.plan;
    }
    return created;
  };

  const finishWithAssistant = async () => {
    if (!direction) {
      setError("Выберите тип плана платежей.");
      return;
    }
    if (saving) return;

    setSaving(true);
    setError(null);
    try {
      const created = await createPlanRecord();
      const prompt = buildPlanCreatedAssistantPrompt(created);
      await onSuccess(created, { openAssistant: true });
      openAssistantWithHandoff(router, {
        prompt,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось создать план платежей.");
    } finally {
      setSaving(false);
    }
  };

  const goNext = async () => {
    if (saving) return;
    if (step === "direction" && !direction) {
      setError("Выберите тип плана платежей.");
      return;
    }
    if (step === "name" && !name.trim()) {
      setError("Укажите название плана платежей.");
      return;
    }
    setError(null);
    if (stepIndex < STEPS.length - 1) {
      advance();
      return;
    }

    if (!direction) {
      setError("Выберите тип плана платежей.");
      return;
    }

    setSaving(true);
    try {
      const created = await createPlanRecord();
      await onSuccess(created);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось создать план платежей.");
    } finally {
      setSaving(false);
    }
  };

  const primaryLabel =
    step === "confirm"
      ? "Создать план платежей"
      : step === "comment" && !comment.trim()
        ? "Пропустить"
        : "Далее";

  return (
    <>
    <MobileFieldFlowShell
      open={open && !attachPickerOpen}
      mode="create"
      ariaLabel="Добавление плана платежей"
      title={meta.title}
      description={meta.description}
      progress={{ current: stepIndex, total: STEPS.length, label: meta.editLabel }}
      stepKey={step}
      stepMotion={stepMotion}
      error={error}
      onClose={onClose}
      onBack={goBack}
      primaryLabel={primaryLabel}
      onPrimary={() => void goNext()}
      primaryBusy={saving}
      primaryDisabled={step === "direction" && !direction}
    >
      {step === "direction" ? (
        <PlanDirectionField
          value={direction}
          onChange={(value) => {
            setDirection(value);
            advance();
          }}
        />
      ) : null}
      {step === "name" ? (
        <PlanNameField
          value={name}
          onChange={setName}
          onSubmit={() => void goNext()}
          direction={direction}
        />
      ) : null}
      {step === "comment" ? (
        <PlanCommentField value={comment} onChange={setComment} />
      ) : null}
      {step === "confirm" && direction ? (
        <div className="flex flex-col gap-4">
          <PlanConfirmPreview name={name} direction={direction} comment={comment} />
          <div className="flex flex-col gap-2">
            <MobileFieldChoiceButton
              disabled={saving}
              title="Прикрепить существующие транзакции"
              icon={
                <Image
                  src={addIconPath()}
                  alt=""
                  width={32}
                  height={32}
                  unoptimized
                  className="size-8 object-contain"
                />
              }
              description={
                pendingAttach.length > 0
                  ? `Выбрано транзакций: ${pendingAttach.length} · нажмите, чтобы изменить`
                  : undefined
              }
              onClick={() => setAttachPickerOpen(true)}
            />
            <MobileFieldChoiceButton
              disabled={saving}
              title="Добавить платежи в чате с Финатиком"
              icon={
                <Image
                  src={AI_ASSISTANT_ICON_PATH}
                  alt=""
                  width={32}
                  height={32}
                  unoptimized
                  className="size-8 object-contain"
                />
              }
              onClick={() => void finishWithAssistant()}
            />
          </div>
        </div>
      ) : null}
    </MobileFieldFlowShell>
    <MobileTransactionPickerScreen
      open={attachPickerOpen}
      mode="multi"
      title="Прикрепить транзакции"
      description="Выберите операции, которые сразу привяжутся к новому плану платежей."
      primaryLabel="Готово"
      preset={{
        planMissing: true,
        initialSelected: pendingAttach,
        directions: direction
          ? [direction === "INCOME" ? "INCOME" : "EXPENSE", "TRANSFER"]
          : undefined,
      }}
      onClose={() => setAttachPickerOpen(false)}
      onConfirm={(selected) => {
        setPendingAttach(selected);
      }}
    />
    </>
  );
}
