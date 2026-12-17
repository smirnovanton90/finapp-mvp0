"use client";

import { useEffect, useState } from "react";

import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { MobileSearchField } from "@/components/mobile-search-field";
import { calendarIconPath } from "@/lib/image-paths";

export function MobilePlanSnapshotLabelEditor({
  open,
  mode,
  initialLabel = "",
  reasonHint,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: "create" | "rename";
  initialLabel?: string;
  /** Подсказка типа среза, если название пустое (для rename). */
  reasonHint?: string;
  onClose: () => void;
  onSubmit: (label: string | null) => Promise<void>;
}) {
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLabel(initialLabel);
    setError(null);
    setSaving(false);
  }, [open, initialLabel]);

  const isCreate = mode === "create";
  const title = isCreate ? "Новый срез плана" : "Название среза";
  const description = isCreate
    ? "Зафиксируем текущие планы, операции и лимиты. Название можно задать сейчас или позже."
    : reasonHint
      ? `Сейчас это название среза. Очистите поле — вернётся «${reasonHint}».`
      : "Измените название среза.";
  const primaryLabel = isCreate
    ? saving
      ? "Фиксация…"
      : "Зафиксировать"
    : saving
      ? "Сохранение…"
      : "Сохранить";

  const save = async () => {
    if (saving) return;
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

  return (
    <MobileFieldFlowShell
      open={open}
      mode={isCreate ? "create" : "edit-field"}
      ariaLabel={title}
      title={title}
      description={description}
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel={primaryLabel}
      onPrimary={() => void save()}
      primaryBusy={saving}
      progress={isCreate ? { current: 0, total: 1, label: title } : undefined}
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
          if (e.key === "Enter") void save();
        }}
      />
    </MobileFieldFlowShell>
  );
}
