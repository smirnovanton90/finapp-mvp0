"use client";

import type { AiTokenUsageOut } from "@/lib/api";
import { ACCENT, PLACEHOLDER_COLOR_DARK, RED } from "@/lib/colors";

function formatCredits(micro: number): string {
  const value = Math.max(0, (micro || 0) / 1_000_000);
  return value.toLocaleString("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/** Полоска использованной доли месячного лимита кредитов. */
export function AiChatTokenRemainder({ usage }: { usage: AiTokenUsageOut | null }) {
  if (!usage || usage.monthly_limit_credits_micro <= 0) {
    return null;
  }

  const limit = usage.monthly_limit_credits_micro;
  // Считаем все фактически израсходованные кредиты (ключ приложения + свой ключ).
  const spent = Math.max(0, usage.used_credits_micro || 0);
  const usedRatio = Math.min(1, spent / limit);
  const limitReached = usage.quota_exhausted || spent >= limit;
  const usedPercent = limitReached
    ? 100
    : Math.min(99, Math.round(usedRatio * 100));
  const low = limitReached || usedRatio >= 0.9;
  const tone = low ? RED : ACCENT;
  const label = limitReached
    ? "Месячный лимит кредитов использован на 100%"
    : `Месячный лимит кредитов использован на ${usedPercent}%`;
  const title = `Израсходовано ${formatCredits(spent)} из ${formatCredits(limit)} кредитов`;
  const fill = limitReached
    ? 100
    : Math.max(usedRatio > 0 ? 2 : 0, usedRatio * 100);

  return (
    <div
      className="flex h-[36px] min-w-0 flex-1 items-center gap-2 px-1"
      aria-live="polite"
      title={title}
    >
      <div
        className="h-[3px] min-w-0 flex-1 overflow-hidden rounded-full"
        style={{ backgroundColor: "rgba(108, 93, 215, 0.22)" }}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={limitReached ? 100 : usedPercent}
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
      <span
        className="shrink-0 text-[11px] font-normal leading-none tabular-nums"
        style={{ color: low ? RED : PLACEHOLDER_COLOR_DARK }}
      >
        {formatCredits(spent)} / {formatCredits(limit)} кр.
      </span>
    </div>
  );
}
