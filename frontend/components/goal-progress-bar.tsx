import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type GoalProgressBarProps = {
  progress: number;
  color: string;
  /** Показать процент под баром (по умолчанию true). */
  showPercent?: boolean;
  /** Процент справа от бара, как раньше на карточке. */
  percentPlacement?: "below" | "end";
  className?: string;
  trackClassName?: string;
  mutedColor?: string;
  /**
   * Цвет доли сверх 100%. Если задан и progress > 1,
   * бар заполняется целиком: база (до лимита) + превышение.
   */
  overageColor?: string;
  /**
   * Общая шкала для сравнения строк: доли от одного max.
   * planRatio — длина «плана», factRatio — заливка факта (обе 0…∞, клип по треку).
   */
  sharedScale?: {
    planRatio: number;
    factRatio: number;
  };
};

function fillGradient(color: string) {
  return `linear-gradient(90deg, ${color}b8 0%, ${color} 55%, ${color}ee 100%)`;
}

export function GoalProgressBar({
  progress,
  color,
  showPercent = true,
  percentPlacement = "below",
  className,
  trackClassName,
  mutedColor = "rgba(255,255,255,0.55)",
  overageColor,
  sharedScale,
}: GoalProgressBarProps) {
  /** Infinity = факт при нулевом плане: вся заливка — цвет перерасхода. */
  const noPlanOverage = !Number.isFinite(progress) && progress > 0;
  const safeProgress = noPlanOverage ? Number.POSITIVE_INFINITY : Math.max(progress, 0);
  const progressPct = noPlanOverage ? 100 : Math.round(safeProgress * 100);
  const ariaMax = Math.max(100, progressPct);

  let trackInner: ReactNode;
  let percentColor = mutedColor;

  if (sharedScale) {
    const planR = Math.max(0, sharedScale.planRatio);
    const factR = Math.max(0, sharedScale.factRatio);
    const planW = Math.min(planR, 1);
    const factW = Math.min(factR, 1);
    const withinPlan = Math.min(factW, planW);
    const overStart = planW;
    const overW = factW > planW ? factW - planW : 0;
    const overColor = overageColor || color;
    if (overW > 0 && overageColor) percentColor = overageColor;

    trackInner = (
      <>
        {/* Конверт плана на общей шкале */}
        {planW > 0 ? (
          <div
            className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out"
            style={{
              width: `${planW * 100}%`,
              background: "rgba(255,255,255,0.08)",
              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)",
            }}
          />
        ) : null}
        {withinPlan > 0 ? (
          <div
            className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out"
            style={{
              width: `${withinPlan * 100}%`,
              background: fillGradient(color),
              boxShadow: `0 0 10px ${color}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
            }}
          />
        ) : null}
        {overW > 0 ? (
          <div
            className="absolute inset-y-0 transition-[left,width] duration-500 ease-out"
            style={{
              left: `${overStart * 100}%`,
              width: `${overW * 100}%`,
              background: fillGradient(overColor),
              boxShadow: `0 0 10px ${overColor}55, inset 0 1px 0 rgba(255,255,255,0.18)`,
            }}
          />
        ) : null}
      </>
    );
  } else {
    const hasOverage =
      Boolean(overageColor) && (noPlanOverage || safeProgress > 1);
    const baseWidth = noPlanOverage
      ? 0
      : hasOverage
        ? 1 / safeProgress
        : Math.min(safeProgress, 1);
    const overageWidth = noPlanOverage ? 1 : hasOverage ? 1 - baseWidth : 0;
    if (hasOverage && overageColor) percentColor = overageColor;

    trackInner = hasOverage ? (
      <>
        {baseWidth > 0 ? (
          <div
            className="absolute inset-y-0 left-0 transition-[width] duration-500 ease-out"
            style={{
              width: `${baseWidth * 100}%`,
              background: fillGradient(color),
              boxShadow: `0 0 10px ${color}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
            }}
          />
        ) : null}
        <div
          className="absolute inset-y-0 transition-[left,width] duration-500 ease-out"
          style={{
            left: `${baseWidth * 100}%`,
            width: `${overageWidth * 100}%`,
            background: fillGradient(overageColor!),
            boxShadow: `0 0 10px ${overageColor}55, inset 0 1px 0 rgba(255,255,255,0.18)`,
          }}
        />
      </>
    ) : (
      <div
        className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out"
        style={{
          width: `${baseWidth * 100}%`,
          background: fillGradient(color),
          boxShadow: `0 0 10px ${color}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
        }}
      />
    );
  }

  const track = (
    <div
      className={cn(
        "relative h-5 w-full min-w-0 flex-1 overflow-hidden rounded-full",
        trackClassName
      )}
      style={{
        background:
          "linear-gradient(180deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.04) 100%)",
        boxShadow: "inset 0 1px 2px rgba(0,0,0,0.35)",
      }}
      role="progressbar"
      aria-valuenow={progressPct}
      aria-valuemin={0}
      aria-valuemax={ariaMax}
      aria-label="Прогресс бюджета"
    >
      {trackInner}
    </div>
  );

  if (!showPercent) {
    return <div className={cn("w-full", className)}>{track}</div>;
  }

  if (percentPlacement === "end") {
    return (
      <div className={cn("flex w-full items-center gap-2", className)}>
        {track}
        <span
          className="w-10 shrink-0 text-right text-sm font-normal leading-4 tabular-nums"
          style={{ color: percentColor }}
        >
          {progressPct}%
        </span>
      </div>
    );
  }

  return (
    <div className={cn("w-full", className)}>
      {track}
      <div
        className="mt-2 text-center text-xs font-medium tabular-nums tracking-wide"
        style={{ color: percentColor }}
      >
        {progressPct}%
      </div>
    </div>
  );
}
