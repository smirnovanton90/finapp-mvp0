"use client";

import type { AiTokenUsageOut } from "@/lib/api";
import { ACCENT, RED } from "@/lib/colors";

/** Полоска использованной доли лимита в ряду кнопок поля ввода. */
export function AiChatTokenRemainder({ usage }: { usage: AiTokenUsageOut | null }) {
  if (!usage || usage.quota_tokens <= 0) {
    return null;
  }

  const usedRatio = Math.min(1, Math.max(0, usage.platform_used_tokens / usage.quota_tokens));
  const usedPercent = usage.quota_exhausted
    ? 100
    : Math.min(99, Math.round(usedRatio * 100));
  const low = usage.quota_exhausted || usedRatio >= 0.9;
  const tone = low ? RED : ACCENT;
  const label = usage.quota_exhausted
    ? "Лимит использован на 100%"
    : `Лимит использован на ${usedPercent}%`;
  const fill = usage.quota_exhausted
    ? 100
    : Math.max(usedRatio > 0 ? 2 : 0, usedRatio * 100);

  return (
    <div
      className="flex h-[36px] min-w-0 flex-1 items-center px-1"
      aria-live="polite"
    >
      <div
        className="h-[3px] w-full overflow-hidden rounded-full"
        style={{ backgroundColor: "rgba(108, 93, 215, 0.22)" }}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={usage.quota_exhausted ? 100 : usedPercent}
        aria-label={label}
      >
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{
            width: `${fill}%`,
            backgroundColor: tone,
          }}
        />
      </div>
    </div>
  );
}
