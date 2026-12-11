"use client";

import type { CSSProperties } from "react";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

const PLACEHOLDER = "-";

/** Справа текст мягко уходит в прозрачность — длинные пути не раздувают триггер. */
const FADE_MASK: CSSProperties = {
  WebkitMaskImage:
    "linear-gradient(to right, #000 0%, #000 calc(100% - 28px), transparent 100%)",
  maskImage:
    "linear-gradient(to right, #000 0%, #000 calc(100% - 28px), transparent 100%)",
};

/**
 * Как в карточке деталей транзакции: сверху родители через « / », снизу лист.
 */
export function CategoryPathStack({
  levels,
  className,
  compact = false,
}: {
  levels: Array<string | null | undefined>;
  className?: string;
  /** Более плотный вариант для триггера/коротких строк. */
  compact?: boolean;
}) {
  const cleaned = levels
    .map((part) => part?.trim() ?? "")
    .filter((part) => part && part !== PLACEHOLDER);
  const leaf = cleaned[cleaned.length - 1] ?? "";
  const parents = cleaned.slice(0, -1);

  if (!leaf) return null;

  return (
    <div className={cn("min-w-0 flex-1 overflow-hidden", className)}>
      {parents.length > 0 ? (
        <p
          className={cn(
            "overflow-hidden whitespace-nowrap font-medium",
            compact ? "text-[11px] leading-[14px]" : "text-xs leading-4"
          )}
          style={{ color: PLACEHOLDER_COLOR_DARK, ...FADE_MASK }}
        >
          {parents.join(" / ")}
        </p>
      ) : null}
      <p
        className={cn(
          "font-semibold",
          compact
            ? "overflow-hidden whitespace-nowrap text-sm leading-4"
            : "truncate text-base",
          parents.length > 0
            ? compact
              ? "mt-0.5 leading-4"
              : "mt-0.5 leading-5"
            : compact
              ? "leading-4"
              : "leading-[18px]"
        )}
        style={{
          color: ACTIVE_TEXT_DARK,
          ...(compact ? FADE_MASK : null),
        }}
      >
        {leaf}
      </p>
    </div>
  );
}
