"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AiChatComposerInput } from "@/components/ai-chat-composer-input";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import {
  PLAN_FIELD_META,
  PlanCommentField,
  PlanDirectionField,
  PlanNameField,
} from "@/components/mobile-plan-fields";
import { PlanCard } from "@/components/plan-card";
import { MobileTransactionPickerScreen } from "@/components/mobile-transaction-picker-screen";
import {
  AI_CHAT_ACCEPT,
  AI_CHAT_MAX_FILES,
  isAiChatImageFile,
  makePendingAiChatFile,
  revokePendingAiChatFile,
  revokePendingAiChatFiles,
  validateAiChatFile,
  type PendingAiChatFile,
} from "@/lib/ai-chat-attachments";
import {
  availableAiModels,
  providerForModel,
} from "@/lib/ai-chat-providers";
import {
  buildPlanCreatedAssistantPrompt,
  openAssistantWithHandoff,
} from "@/lib/assistant-prompt";
import {
  attachTransactionsToPlan,
  createPlan,
  fetchAiDeepseekConnection,
  fetchAiYandexConnection,
  isAiConnectionReady,
  type AiConnectionOut,
  type PlanDirection,
  type PlanOut,
  type TransactionOut,
} from "@/lib/api";
import { ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

const STEPS = ["direction", "name", "comment", "confirm"] as const;

const CONFIRM_META = {
  title: "Проверьте план платежей",
  description: "Опишите, какие транзакции нужно добавить в план платежей — или создайте пустой.",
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

  const [aiDraft, setAiDraft] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingAiChatFile[]>([]);
  const [connection, setConnection] = useState<AiConnectionOut | null>(null);
  const [yandexConnection, setYandexConnection] = useState<AiConnectionOut | null>(
    null
  );
  const [model, setModel] = useState("deepseek-chat");

  const step = STEPS[Math.min(stepIndex, STEPS.length - 1)] ?? "direction";
  const meta = step === "confirm" ? CONFIRM_META : PLAN_FIELD_META[step];

  const modelOptions = useMemo(
    () =>
      availableAiModels({
        deepseek: isAiConnectionReady(connection),
        yandex: isAiConnectionReady(yandexConnection),
      }),
    [connection, yandexConnection]
  );

  const selectedProvider = useMemo(() => providerForModel(model), [model]);
  const selectedProviderReady =
    selectedProvider === "yandex"
      ? isAiConnectionReady(yandexConnection)
      : isAiConnectionReady(connection);
  const hasAiInput = Boolean(aiDraft.trim() || pendingFiles.length > 0);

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
    setAiDraft("");
    setPendingFiles((prev) => {
      revokePendingAiChatFiles(prev);
      return [];
    });
  }, [open]);

  useEffect(() => {
    if (!open || step !== "confirm") return;
    let cancelled = false;
    void (async () => {
      try {
        const [conn, yandex] = await Promise.all([
          fetchAiDeepseekConnection(),
          fetchAiYandexConnection().catch(() => null as AiConnectionOut | null),
        ]);
        if (cancelled) return;
        setConnection(conn);
        setYandexConnection(yandex);
        setModel((prev) => {
          if (isAiConnectionReady(conn) && conn.default_model) return conn.default_model;
          if (isAiConnectionReady(yandex) && yandex.default_model)
            return yandex.default_model;
          return prev;
        });
      } catch {
        /* композер останется disabled */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, step]);

  useEffect(() => {
    if (!modelOptions.length) return;
    if (!modelOptions.some((m) => m.value === model)) {
      setModel(modelOptions[0].value);
    }
  }, [modelOptions, model]);

  const addPendingFiles = useCallback((files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    setPendingFiles((prev) => {
      const next = [...prev];
      const errors: string[] = [];
      for (const file of list) {
        if (next.length >= AI_CHAT_MAX_FILES) {
          errors.push(`Не больше ${AI_CHAT_MAX_FILES} файлов`);
          break;
        }
        const err = validateAiChatFile(file);
        if (err) {
          errors.push(err);
          continue;
        }
        const duplicate = next.some(
          (p) =>
            p.file.name === file.name &&
            p.file.size === file.size &&
            p.file.lastModified === file.lastModified
        );
        if (duplicate) continue;
        next.push(makePendingAiChatFile(file));
      }
      if (errors.length) setError(errors[0]);
      return next;
    });
  }, []);

  const removePendingFile = useCallback((id: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) revokePendingAiChatFile(target);
      return prev.filter((p) => p.id !== id);
    });
  }, []);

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
    if (!hasAiInput) {
      setError("Опишите транзакции или приложите файл.");
      return;
    }
    if (!selectedProviderReady) {
      setError("AI сейчас недоступен. Свой ключ можно сохранить в личном кабинете.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const created = await createPlanRecord();
      const files = pendingFiles.map((p) => p.file);
      const prompt = buildPlanCreatedAssistantPrompt(created, aiDraft);
      await onSuccess(created, { openAssistant: true });
      setPendingFiles([]);
      openAssistantWithHandoff(router, {
        prompt,
        files,
        autoSend: true,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось создать план платежей.");
    } finally {
      setSaving(false);
    }
  };

  const goNext = async () => {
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

    // На confirm: если есть запрос к ИИ — создаём и уходим в диалог.
    if (hasAiInput) {
      await finishWithAssistant();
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
      ? hasAiInput
        ? "Создать и открыть ИИ"
        : "Создать план платежей"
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
          <button
            type="button"
            className="rounded-lg px-4 py-3 text-left text-sm font-medium transition-opacity active:opacity-80"
            style={{
              backgroundColor: "rgba(93,95,215,0.18)",
              color: ACCENT,
            }}
            onClick={() => setAttachPickerOpen(true)}
          >
            {pendingAttach.length > 0
              ? `Выбрано транзакций: ${pendingAttach.length} · изменить`
              : "Прикрепить существующие транзакции"}
          </button>
          <div className="flex flex-col gap-2">
            <p
              className="text-center text-sm leading-5"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              Опишите, какие транзакции нужно добавить в план платежей
            </p>
            <AiChatComposerInput
              value={aiDraft}
              onChange={setAiDraft}
              placeholder="Текст, голос или файл…"
              disabled={!selectedProviderReady || saving}
              sending={saving}
              canSend={hasAiInput && !saving}
              model={model}
              models={
                modelOptions.length
                  ? modelOptions.map((m) => ({
                      value: m.value,
                      label: m.label,
                      provider: m.provider,
                    }))
                  : [{ value: model, label: model }]
              }
              onModelChange={setModel}
              onAddModel={() => {
                onClose();
                router.push("/cabinet#ai-settings");
              }}
              pendingFiles={pendingFiles.map((p) => ({
                id: p.id,
                name: p.file.name,
                isImage: isAiChatImageFile(p.file),
                previewUrl: p.previewUrl,
              }))}
              onRemoveFile={removePendingFile}
              accept={AI_CHAT_ACCEPT}
              onFilesSelected={addPendingFiles}
              onSend={() => void finishWithAssistant()}
              onVoiceError={setError}
            />
            {!selectedProviderReady ? (
              <p
                className="text-center text-xs leading-4"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                AI сейчас недоступен. Можно создать план платежей без запроса. Свой ключ
                сохраняется в кабинете.
              </p>
            ) : null}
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
