"use client";

import { Check } from "lucide-react";

import { CalendarIcon } from "@/components/calendar-icon";
import { CommentChip } from "@/components/comment-chip";
import { Skeleton } from "@/components/ui/skeleton";
import type { PlanSnapshotListItem } from "@/lib/api";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  TX_HEADER_PLANNED_BG,
} from "@/lib/colors";
import {
  formatSnapshotAsOf,
  formatSnapshotCardTitle,
} from "@/lib/plan-snapshot-labels";
import { cn } from "@/lib/utils";

const MUTED = "rgba(255,255,255,0.55)";

type PlanSnapshotCardProps = {
  snapshot: PlanSnapshotListItem;
  onOpen?: (snapshot: PlanSnapshotListItem) => void;
  /** Режим выбора для сравнения двух срезов. */
  selectable?: boolean;
  selected?: boolean;
  selectionOrder?: 1 | 2 | null;
  selectionDisabled?: boolean;
  onToggleSelect?: (snapshot: PlanSnapshotListItem) => void;
};

export function PlanSnapshotCard({
  snapshot,
  onOpen,
  selectable = false,
  selected = false,
  selectionOrder = null,
  selectionDisabled = false,
  onToggleSelect,
}: PlanSnapshotCardProps) {
  const title = formatSnapshotCardTitle(snapshot);
  const when = formatSnapshotAsOf(snapshot.as_of);
  const comment = snapshot.comment?.trim() || "";
  const interactive = selectable ? Boolean(onToggleSelect) : Boolean(onOpen);
  const canActivate = selectable
    ? Boolean(onToggleSelect) && (selected || !selectionDisabled)
    : Boolean(onOpen);

  const activate = () => {
    if (selectable) {
      if (!onToggleSelect || (!selected && selectionDisabled)) return;
      onToggleSelect(snapshot);
      return;
    }
    onOpen?.(snapshot);
  };

  return (
    <article
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-pressed={selectable ? selected : undefined}
      aria-disabled={selectable && selectionDisabled && !selected ? true : undefined}
      onClick={canActivate ? activate : undefined}
      onKeyDown={
        canActivate
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                activate();
              }
            }
          : undefined
      }
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-[10px] text-left transition-[transform,opacity,box-shadow]",
        interactive && canActivate && "cursor-pointer active:scale-[0.99]",
        selectable && selectionDisabled && !selected && "opacity-45",
        selected && "ring-2 ring-[rgba(127,92,255,0.85)]"
      )}
    >
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ backgroundColor: TX_HEADER_PLANNED_BG }}
      >
        {selectable ? (
          <span
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-full border-2",
              selected ? "border-transparent text-white" : "border-white/35"
            )}
            style={{ backgroundColor: selected ? ACCENT : "transparent" }}
            aria-hidden
          >
            {selected ? (
              selectionOrder != null ? (
                <span className="text-sm font-semibold leading-none">
                  {selectionOrder}
                </span>
              ) : (
                <Check className="size-4" strokeWidth={2.5} />
              )
            ) : null}
          </span>
        ) : (
          <CalendarIcon size={36} className="size-9" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-normal leading-4" style={{ color: MUTED }}>
            {when}
          </p>
          <p
            className="mt-0.5 truncate text-base font-semibold leading-[18px]"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {title}
          </p>
        </div>
      </div>

      {comment ? (
        <div
          className="flex flex-col gap-3 px-4 py-3"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <CommentChip text={comment} />
        </div>
      ) : null}
    </article>
  );
}

export function PlanSnapshotCardSkeleton() {
  return (
    <div className="flex w-full flex-col overflow-hidden rounded-[10px]">
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ backgroundColor: TX_HEADER_PLANNED_BG }}
      >
        <Skeleton className="size-9 shrink-0" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
    </div>
  );
}
