"use client";

import { useToastErrorState } from "@/hooks/use-toast-error-state";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { MobileFieldFlowShell } from "@/components/mobile-field-flow-shell";
import { PlanCommentField } from "@/components/mobile-plan-fields";
import { MobileSearchField } from "@/components/mobile-search-field";
import {
  updatePlanSnapshot,
  type PlanSnapshotOut,
} from "@/lib/api";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { calendarIconPath } from "@/lib/image-paths";
import { snapshotReasonTitle } from "@/lib/plan-snapshot-labels";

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

export function MobilePlanSnapshotEditScreen({
  open,
  snapshot,
  onClose,
  onSaved,
}: {
  open: boolean;
  snapshot: PlanSnapshotOut | null;
  onClose: () => void;
  onSaved: (snapshot: PlanSnapshotOut) => void | Promise<void>;
}) {
  const [label, setLabel] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useToastErrorState();
  const [saving, setSaving] = useState(false);
  const initializedId = useRef<number | null>(null);

  const reasonHint = snapshot
    ? snapshotReasonTitle(snapshot.reason, {
        periodType: snapshot.period_type,
        periodKey: snapshot.period_key,
      })
    : "Срез плана";

  useEffect(() => {
    if (!open || !snapshot) {
      if (!open) initializedId.current = null;
      return;
    }
    if (initializedId.current === snapshot.id) return;
    initializedId.current = snapshot.id;
    setLabel(snapshot.label?.trim() || reasonHint);
    setComment(snapshot.comment ?? "");
    setError(null);
    setSaving(false);
  }, [open, snapshot, reasonHint]);

  if (!snapshot) return null;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const trimmed = label.trim();
      const nextLabel =
        !trimmed || trimmed === reasonHint ? null : trimmed;
      const updated = await updatePlanSnapshot(snapshot.id, {
        label: nextLabel,
        comment: comment.trim() || null,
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
      ariaLabel="Редактировать срез плана"
      title="Редактировать"
      description="Измените название и комментарий среза."
      error={error}
      onClose={onClose}
      onBack={onClose}
      primaryLabel={saving ? "Сохранение…" : "Сохранить"}
      onPrimary={() => void save()}
      primaryBusy={saving}
    >
      <div className="grid min-w-0 w-full max-w-full gap-5">
        <FieldBlock label="Название">
          <MobileSearchField
            value={label}
            onChange={setLabel}
            autoFocus={false}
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
          />
        </FieldBlock>

        <FieldBlock label="Комментарий">
          <PlanCommentField value={comment} onChange={setComment} />
        </FieldBlock>
      </div>
    </MobileFieldFlowShell>
  );
}
