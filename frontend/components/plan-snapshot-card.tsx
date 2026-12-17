"use client";

import { CalendarIcon } from "@/components/calendar-icon";
import { CommentChip } from "@/components/comment-chip";
import { Skeleton } from "@/components/ui/skeleton";
import type { PlanSnapshotListItem } from "@/lib/api";
import {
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
};

export function PlanSnapshotCard({ snapshot, onOpen }: PlanSnapshotCardProps) {
  const title = formatSnapshotCardTitle(snapshot);
  const when = formatSnapshotAsOf(snapshot.as_of);
  const comment = snapshot.comment?.trim() || "";

  return (
    <article
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen ? () => onOpen(snapshot) : undefined}
      onKeyDown={
        onOpen
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(snapshot);
              }
            }
          : undefined
      }
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-[10px] text-left",
        onOpen && "cursor-pointer active:scale-[0.99] transition-transform"
      )}
    >
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ backgroundColor: TX_HEADER_PLANNED_BG }}
      >
        <CalendarIcon size={36} className="size-9" />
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
