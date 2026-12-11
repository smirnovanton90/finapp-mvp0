"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { TxAmountField, TxDateTimeFields } from "@/components/mobile-transaction-fields";
import { FormField } from "@/components/ui/form-field";
import { TimezoneSelector } from "@/components/timezone-selector";
import { CurrencyChip } from "@/components/currency-chip";
import {
  createBalanceCheckpoint,
  fetchItemBalanceAt,
  updateBalanceCheckpoint,
  type BalanceCheckpointOut,
} from "@/lib/api";
import { ACTIVE_TEXT_DARK, GREEN, PLACEHOLDER_COLOR_DARK, RED } from "@/lib/colors";
import {
  formatCentsForInput,
  formatRubInput,
  normalizeRubOnBlur,
  parseRubToCents,
} from "@/lib/format-rub";
import { formatAmount } from "@/lib/item-utils";
import { checkpointIconPath } from "@/lib/image-paths";
import {
  formatInstantDateTimeFriendly,
  instantWallClock,
  nowInTimezone,
  zonedWallTimeToUtc,
} from "@/lib/timezone";

type StepId = "datetime" | "amount" | "confirm";

const STEPS: StepId[] = ["datetime", "amount", "confirm"];

const STEP_META: Record<StepId, { title: string; description?: string; editLabel: string }> = {
  datetime: {
    title: "Когда зафиксировать баланс?",
    description: "Дата, время и часовой пояс контрольной точки",
    editLabel: "Дата и время",
  },
  amount: {
    title: "Какой баланс должен быть?",
    description: "Фактическая сумма на выбранный момент",
    editLabel: "Сумма",
  },
  confirm: {
    title: "Проверьте контрольную точку",
    editLabel: "Подтверждение",
  },
};

function buildCheckpointWall(dateStr: string, timeStr: string) {
  const t = timeStr && /^\d{1,2}:\d{2}$/.test(timeStr.trim()) ? timeStr.trim() : "00:00";
  const [h = "0", m = "0"] = t.split(":");
  return `${dateStr}T${h.padStart(2, "0")}:${m.padStart(2, "0")}:00`;
}

function MatchHint({
  computedLoading,
  computedCents,
  statedCents,
  currencyCode,
}: {
  computedLoading: boolean;
  computedCents: number | null;
  statedCents: number;
  currencyCode: string;
}) {
  if (computedLoading) {
    return (
      <p className="text-center text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        Считаем расчётный баланс…
      </p>
    );
  }
  if (computedCents == null) return null;
  const matches = Number.isFinite(statedCents) && statedCents === computedCents;
  return (
    <div
      className="rounded-[9px] px-3 py-2.5 text-center text-sm"
      style={{
        backgroundColor: matches ? "rgba(52, 211, 153, 0.08)" : "rgba(251, 76, 79, 0.08)",
        color: matches ? GREEN : RED,
      }}
    >
      {matches ? (
        "Совпадает с расчётной суммой"
      ) : (
        <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
          Не совпадает с расчётной —
          <span className="tabular-nums" style={{ color: ACTIVE_TEXT_DARK }}>
            {formatAmount(computedCents)}
          </span>
          <CurrencyChip code={currencyCode} />
        </span>
      )}
    </div>
  );
}

export function MobileAddCheckpointWizard({
  open,
  onClose,
  onSuccess,
  itemId,
  currencyCode,
  displayTimezone,
  editCheckpoint = null,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
  itemId: number;
  currencyCode: string;
  displayTimezone: string;
  editCheckpoint?: BalanceCheckpointOut | null;
}) {
  const isEdit = editCheckpoint != null;
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMotion, setStepMotion] = useState<"forward" | "back">("forward");
  const [dateStr, setDateStr] = useState("");
  const [timeStr, setTimeStr] = useState("");
  const [timezone, setTimezone] = useState(displayTimezone);
  const [amountStr, setAmountStr] = useState("");
  const [computedCents, setComputedCents] = useState<number | null>(null);
  const [computedLoading, setComputedLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const step = STEPS[Math.min(stepIndex, STEPS.length - 1)] ?? "datetime";
  const meta = STEP_META[step];

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setStepMotion("forward");
    setError(null);
    setSaving(false);
    if (editCheckpoint) {
      const wall = instantWallClock(
        editCheckpoint.checkpoint_at,
        editCheckpoint.timezone || displayTimezone
      );
      setDateStr(wall.dateKey);
      setTimeStr(wall.time);
      setTimezone(editCheckpoint.timezone || displayTimezone);
      setAmountStr(formatCentsForInput(editCheckpoint.stated_balance_cents));
      setComputedCents(editCheckpoint.computed_balance_cents);
    } else {
      const now = nowInTimezone(displayTimezone);
      setDateStr(now.dateKey);
      setTimeStr(now.time);
      setTimezone(displayTimezone);
      setAmountStr("");
      setComputedCents(null);
    }
  }, [open, editCheckpoint, displayTimezone]);

  useEffect(() => {
    if (!open || !itemId || !dateStr) return;
    const at = zonedWallTimeToUtc(buildCheckpointWall(dateStr, timeStr), timezone).toISOString();
    let cancelled = false;
    setComputedLoading(true);
    fetchItemBalanceAt(itemId, at)
      .then((r) => {
        if (!cancelled) setComputedCents(r.computed_balance_cents);
      })
      .catch(() => {
        if (!cancelled) setComputedCents(null);
      })
      .finally(() => {
        if (!cancelled) setComputedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, itemId, dateStr, timeStr, timezone]);

  const statedCents = useMemo(() => parseRubToCents(amountStr), [amountStr]);
  const matches =
    Number.isFinite(statedCents) &&
    computedCents != null &&
    statedCents === computedCents;
  const previewInstant =
    dateStr &&
    zonedWallTimeToUtc(buildCheckpointWall(dateStr, timeStr), timezone).toISOString();

  const validateForm = (): string | null => {
    if (!dateStr) return "Укажите дату.";
    if (!timeStr || !/^\d{1,2}:\d{2}$/.test(timeStr.trim())) return "Укажите время.";
    const cents = parseRubToCents(amountStr);
    if (!Number.isFinite(cents)) return "Введите корректную сумму.";
    return null;
  };

  const validateCurrent = (): string | null => {
    if (isEdit) return validateForm();
    if (step === "datetime") {
      if (!dateStr) return "Укажите дату.";
      if (!timeStr || !/^\d{1,2}:\d{2}$/.test(timeStr.trim())) return "Укажите время.";
    }
    if (step === "amount") {
      const cents = parseRubToCents(amountStr);
      if (!Number.isFinite(cents)) return "Введите корректную сумму.";
    }
    if (step === "confirm") return validateForm();
    return null;
  };

  const goBack = () => {
    setError(null);
    if (isEdit || stepIndex === 0) {
      onClose();
      return;
    }
    setStepMotion("back");
    setStepIndex((i) => i - 1);
  };

  const save = async () => {
    const cents = parseRubToCents(amountStr);
    if (!Number.isFinite(cents)) {
      setError("Введите корректную сумму.");
      return;
    }
    const at = buildCheckpointWall(dateStr, timeStr);
    setSaving(true);
    try {
      if (editCheckpoint) {
        await updateBalanceCheckpoint(itemId, editCheckpoint.id, {
          checkpoint_at: at,
          timezone,
          stated_balance_cents: cents,
          source: "MANUAL",
        });
      } else {
        await createBalanceCheckpoint(itemId, {
          checkpoint_at: at,
          timezone,
          stated_balance_cents: cents,
        });
      }
      await onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить контрольную точку.");
    } finally {
      setSaving(false);
    }
  };

  const goNext = async () => {
    const validationError = validateCurrent();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    if (isEdit) {
      await save();
      return;
    }
    if (stepIndex < STEPS.length - 1) {
      setStepMotion("forward");
      setStepIndex((i) => i + 1);
      return;
    }
    await save();
  };

  const fieldsBlock = (
    <div className="flex flex-col gap-4">
      <FormField label="Дата и время" required>
        <TxDateTimeFields
          date={dateStr}
          time={timeStr}
          onDateChange={setDateStr}
          onTimeChange={setTimeStr}
        />
      </FormField>
      <FormField label="Часовой пояс">
        <TimezoneSelector value={timezone} onChange={setTimezone} />
      </FormField>
      <FormField label="Сумма" required>
        <TxAmountField
          value={amountStr}
          onChange={(next) => setAmountStr(formatRubInput(next))}
          currencyCode={currencyCode}
          autoFocus={false}
        />
      </FormField>
      <MatchHint
        computedLoading={computedLoading}
        computedCents={computedCents}
        statedCents={Number.isFinite(statedCents) ? statedCents : NaN}
        currencyCode={currencyCode}
      />
    </div>
  );

  if (isEdit) {
    return (
      <MobileFieldFlowShell
        open={open}
        mode="edit-field"
        ariaLabel="Редактирование контрольной точки"
        title="Контрольная точка"
        description="Измените дату, время или сумму"
        error={error}
        onClose={onClose}
        onBack={onClose}
        primaryLabel={saving ? "Сохранение…" : "Сохранить"}
        onPrimary={() => {
          setAmountStr((prev) => normalizeRubOnBlur(prev));
          void goNext();
        }}
        primaryBusy={saving}
        primaryDisabled={saving}
      >
        {fieldsBlock}
      </MobileFieldFlowShell>
    );
  }

  return (
    <MobileFieldFlowShell
      open={open}
      mode="create"
      ariaLabel="Добавление контрольной точки"
      title={meta.title}
      description={meta.description}
      progress={{ current: stepIndex, total: STEPS.length, label: meta.editLabel }}
      stepKey={step}
      stepMotion={stepMotion}
      error={error}
      onClose={onClose}
      onBack={goBack}
      primaryLabel={
        step === "confirm" ? (saving ? "Сохранение…" : "Добавить") : "Далее"
      }
      onPrimary={() => void goNext()}
      primaryBusy={saving}
      primaryDisabled={saving}
    >
      {step === "datetime" ? (
        <div className="flex flex-col gap-4">
          <TxDateTimeFields
            date={dateStr}
            time={timeStr}
            onDateChange={setDateStr}
            onTimeChange={setTimeStr}
          />
          <FormField label="Часовой пояс">
            <TimezoneSelector value={timezone} onChange={setTimezone} />
          </FormField>
        </div>
      ) : null}

      {step === "amount" ? (
        <div className="flex flex-col gap-4">
          <TxAmountField
            value={amountStr}
            onChange={(next) => setAmountStr(formatRubInput(next))}
            currencyCode={currencyCode}
            onSubmit={() => {
              setAmountStr((prev) => normalizeRubOnBlur(prev));
              void goNext();
            }}
          />
          <MatchHint
            computedLoading={computedLoading}
            computedCents={computedCents}
            statedCents={Number.isFinite(statedCents) ? statedCents : NaN}
            currencyCode={currencyCode}
          />
        </div>
      ) : null}

      {step === "confirm" ? (
        <div className="mx-auto flex w-full max-w-[340px] flex-col items-center gap-4">
          <Image
            src={checkpointIconPath(matches ? "OK" : "MISMATCH")}
            alt=""
            width={56}
            height={56}
            unoptimized
            className="size-14 object-contain"
          />
          <div
            className="w-full space-y-3 rounded-[10px] px-4 py-3"
            style={{ backgroundColor: "#14152F" }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Когда
              </span>
              <span className="text-sm tabular-nums" style={{ color: ACTIVE_TEXT_DARK }}>
                {previewInstant
                  ? formatInstantDateTimeFriendly(previewInstant, timezone)
                  : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Должно быть
              </span>
              <span
                className="inline-flex items-center gap-1.5 text-sm tabular-nums"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {Number.isFinite(statedCents) ? formatAmount(statedCents) : "—"}
                <CurrencyChip code={currencyCode} />
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Расчётное
              </span>
              <span
                className="inline-flex items-center gap-1.5 text-sm tabular-nums"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {computedCents != null ? formatAmount(computedCents) : "—"}
                <CurrencyChip code={currencyCode} />
              </span>
            </div>
            <p
              className="pt-1 text-center text-sm font-medium"
              style={{ color: matches ? GREEN : RED }}
            >
              {computedLoading
                ? "Сверяем…"
                : matches
                  ? "Совпадает с расчётной суммой"
                  : "Не совпадает с расчётной суммой"}
            </p>
          </div>
        </div>
      ) : null}
    </MobileFieldFlowShell>
  );
}
