"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { PlanCommentField } from "@/components/mobile-plan-fields";
import { MobileSearchField } from "@/components/mobile-search-field";
import {
  ACTIVE_TEXT_DARK,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { calendarIconPath, commentIconPath } from "@/lib/image-paths";

type CreateStep = "label" | "extras" | "comment";

export type PlanSnapshotCreatePayload = {
  label: string | null;
  comment: string | null;
};

export function MobilePlanSnapshotLabelEditor({
  open,
  mode,
  initialLabel = "",
  reasonHint,
  onClose,
  onSubmit,
  onCreate,
}: {
  open: boolean;
  mode: "create" | "rename";
  initialLabel?: string;
  /** Подсказка типа среза, если название пустое (для rename). */
  reasonHint?: string;
  onClose: () => void;
  /** Rename: только название. */
  onSubmit?: (label: string | null) => Promise<void>;
  /** Create: название + комментарий. */
  onCreate?: (payload: PlanSnapshotCreatePayload) => Promise<void>;
}) {
  const [label, setLabel] = useState("");
  const [comment, setComment] = useState("");
  const [commentIncluded, setCommentIncluded] = useState(false);
  const [step, setStep] = useState<CreateStep>("label");
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLabel(initialLabel);
    setComment("");
    setCommentIncluded(false);
    setStep("label");
    setStepMotion("forward");
    setError(null);
    setSaving(false);
  }, [open, initialLabel]);

  const isCreate = mode === "create";

  const goForward = (next: CreateStep) => {
    setError(null);
    setStepMotion("forward");
    setStep(next);
  };

  const goBackStep = (next: CreateStep) => {
    setError(null);
    setStepMotion("back");
    setStep(next);
  };

  const createSnapshot = async () => {
    if (saving) return;
    if (!onCreate) {
      setError("Не задан обработчик создания среза.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onCreate({
        label: label.trim() || null,
        comment: commentIncluded ? comment.trim() || null : null,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить.");
    } finally {
      setSaving(false);
    }
  };

  const renameSnapshot = async () => {
    if (saving) return;
    if (!onSubmit) {
      setError("Не задан обработчик сохранения названия.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(label.trim() || null);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить.");
    } finally {
      setSaving(false);
    }
  };

  if (!isCreate) {
    return (
      <MobileFieldFlowShell
        open={open}
        mode="edit-field"
        ariaLabel="Название среза"
        title="Название среза"
        description={
          reasonHint
            ? `Сейчас это название среза. Очистите поле — вернётся «${reasonHint}».`
            : "Измените название среза."
        }
        error={error}
        onClose={onClose}
        onBack={onClose}
        primaryLabel={saving ? "Сохранение…" : "Сохранить"}
        onPrimary={() => void renameSnapshot()}
        primaryBusy={saving}
      >
        <MobileSearchField
          value={label}
          onChange={setLabel}
          autoFocus
          showSearchIcon={false}
          leading={
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={calendarIconPath()}
              alt=""
              width={20}
              height={20}
              className="size-5 object-contain"
            />
          }
          placeholder="Например: До повышения аренды"
          aria-label="Название среза"
          clearAriaLabel="Очистить название"
          onKeyDown={(e) => {
            if (e.key === "Enter") void renameSnapshot();
          }}
        />
      </MobileFieldFlowShell>
    );
  }

  const progressCurrent = step === "label" ? 0 : 1;
  const title =
    step === "label"
      ? "Новый срез плана"
      : step === "extras"
        ? "Дополнительно"
        : "Комментарий";
  const description =
    step === "label"
      ? "Зафиксируем текущие планы, операции и лимиты. Название можно задать сейчас или позже."
      : step === "extras"
        ? "Необязательно — можно сразу зафиксировать срез."
        : "Необязательно — можно пропустить.";

  const primaryLabel =
    step === "label"
      ? "Далее"
      : step === "comment"
        ? comment.trim()
          ? "Готово"
          : "Пропустить"
        : saving
          ? "Фиксация…"
          : "Зафиксировать";

  const handleBack = () => {
    if (step === "comment") {
      goBackStep("extras");
      return;
    }
    if (step === "extras") {
      goBackStep("label");
      return;
    }
    onClose();
  };

  const handlePrimary = () => {
    if (step === "label") {
      goForward("extras");
      return;
    }
    if (step === "comment") {
      setCommentIncluded(true);
      goBackStep("extras");
      return;
    }
    void createSnapshot();
  };

  return (
    <MobileFieldFlowShell
      open={open}
      mode="create"
      ariaLabel="Новый срез плана"
      title={title}
      description={description}
      error={error}
      onClose={onClose}
      onBack={handleBack}
      primaryLabel={primaryLabel}
      onPrimary={handlePrimary}
      primaryBusy={saving}
      progress={{ current: progressCurrent, total: 2, label: title }}
      stepKey={step}
      stepMotion={stepMotion}
    >
      {step === "label" ? (
        <MobileSearchField
          value={label}
          onChange={setLabel}
          autoFocus
          showSearchIcon={false}
          leading={
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={calendarIconPath()}
              alt=""
              width={20}
              height={20}
              className="size-5 object-contain"
            />
          }
          placeholder="Например: До повышения аренды"
          aria-label="Название среза"
          clearAriaLabel="Очистить название"
          onKeyDown={(e) => {
            if (e.key === "Enter") goForward("extras");
          }}
        />
      ) : null}

      {step === "extras" ? (
        <div className="flex w-full items-stretch overflow-hidden rounded-lg" style={{ backgroundColor: MODAL_BG }}>
          <button
            type="button"
            onClick={() => {
              setCommentIncluded(true);
              goForward("comment");
            }}
            className="flex min-h-14 flex-1 items-center gap-3 px-4 py-3 text-left active:opacity-80"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={commentIconPath()}
              alt=""
              width={20}
              height={20}
              className="size-5 shrink-0 object-contain"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                {commentIncluded ? "Комментарий" : "Добавить комментарий"}
              </span>
              {commentIncluded ? (
                <span
                  className="mt-0.5 block truncate text-sm"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {comment.trim() || "Не заполнено"}
                </span>
              ) : null}
            </span>
          </button>
          {commentIncluded ? (
            <button
              type="button"
              aria-label="Очистить комментарий"
              onClick={() => {
                setComment("");
                setCommentIncluded(false);
              }}
              className="flex w-12 shrink-0 items-center justify-center active:opacity-70"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              <X className="size-4" strokeWidth={1.5} />
            </button>
          ) : null}
        </div>
      ) : null}

      {step === "comment" ? (
        <PlanCommentField value={comment} onChange={setComment} />
      ) : null}
    </MobileFieldFlowShell>
  );
}
