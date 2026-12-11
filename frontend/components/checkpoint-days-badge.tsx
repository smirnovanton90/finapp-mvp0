"use client";

import Image from "next/image";
import type { CheckpointStatus } from "@/lib/api";
import { ACTIVE_TEXT_DARK, GREEN_FILL, RED_FILL } from "@/lib/colors";
import { checkpointIconPath } from "@/lib/image-paths";

export type CheckpointDaysInfo = {
  status: CheckpointStatus;
  daysAgo: number;
};

/** Иконка последней контрольной точки + «N д.» на подложке. */
export function CheckpointDaysBadge({
  checkpoint,
}: {
  checkpoint: CheckpointDaysInfo;
}) {
  const ok = checkpoint.status === "OK";
  return (
    <div
      className="flex shrink-0 items-center gap-1.5 self-center rounded-[10px] px-2.5 py-1.5"
      style={{ backgroundColor: ok ? GREEN_FILL : RED_FILL }}
      title={
        ok
          ? `Контрольная точка совпала · ${checkpoint.daysAgo} д.`
          : `Контрольная точка не совпала · ${checkpoint.daysAgo} д.`
      }
      aria-label={
        ok
          ? `Контрольная точка совпала, ${checkpoint.daysAgo} д. назад`
          : `Контрольная точка не совпала, ${checkpoint.daysAgo} д. назад`
      }
    >
      <Image
        src={checkpointIconPath(ok ? "OK" : "MISMATCH")}
        alt=""
        width={22}
        height={22}
        unoptimized
        className="size-[22px] shrink-0 object-contain"
      />
      <span
        className="text-sm font-medium tabular-nums leading-4"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        {checkpoint.daysAgo} д.
      </span>
    </div>
  );
}
