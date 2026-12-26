"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useState } from "react";

import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { PlanCommentField } from "@/components/mobile-plan-fields";
import { MobileSearchField } from "@/components/mobile-search-field";
import {
  updatePlanSnapshot,
  type PlanSnapshotOut,
} from "@/lib/api";
import { calendarIconPath } from "@/lib/image-paths";
import { snapshotReasonTitle } from "@/lib/plan-snapshot-labels";

export type PlanSnapshotFieldId = "label" | "comment";

const FIELD_META: Record<
  PlanSnapshotFieldId,
  { title: string; description: string; editLabel: string }
> = {
  label: {
    title: "Название среза",
    description: "Как назвать этот срез, чтобы потом быстро узнать его.",
    editLabel: "Название",
  },
  comment: {
    title: "Комментарий",
    description: "Заметка о срезе: зачем зафиксировали, что важно помнить.",
    editLabel: "Комментарий",
  },
};

export function MobilePlanSnapshotFieldEditor({
  open,
  field,
  snapshot,
  onClose,
  onSaved,
}: {
  open: boolean;
  field: PlanSnapshotFieldId | null;
  snapshot: PlanSnapshotOut | null;
  onClose: () => void;
  onSaved: (snapshot: PlanSnapshotOut) => void | Promise<void>;
}) {
  const [label, setLabel] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);

  const reasonHint = snapshot
    ? snapshotReasonTitle(snapshot.reason, {
        periodType: snapshot.period_type,
        periodKey: snapshot.period_key,
      })
    : "Срез плана";

  useEffect(() => {
    if (!open || !snapshot || !field) return;
    setLabel(snapshot.label?.trim() || reasonHint);
    setComment(snapshot.comment ?? "");
    setError(null);
    setSaving(false);
  }, [open, snapshot, field, reasonHint]);

  if (!field || !snapshot) return null;

  const meta = FIELD_META[field];

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const trimmed = label.trim();
      const nextLabel = !trimmed || trimmed === reasonHint ? null : trimmed;
      const updated = await updatePlanSnapshot(
        snapshot.id,
        field === "label"
          ? { label: nextLabel }
          : { comment: comment.trim() || null }
      );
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
      primaryLabel={saving ? "Сохранение…" : "Сохранить"}
      onPrimary={() => void save()}
      primaryBusy={saving}
    >
      {field === "label" ? (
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
      ) : null}
      {field === "comment" ? (
        <PlanCommentField value={comment} onChange={setComment} />
      ) : null}
    </MobileFieldFlowShell>
  );
}
