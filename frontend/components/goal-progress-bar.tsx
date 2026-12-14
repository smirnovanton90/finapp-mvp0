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
};

export function GoalProgressBar({
  progress,
  color,
  showPercent = true,
  percentPlacement = "below",
  className,
  trackClassName,
  mutedColor = "rgba(255,255,255,0.55)",
}: GoalProgressBarProps) {
  const clamped = Math.min(Math.max(progress, 0), 1);
  const progressPct = Math.round(clamped * 100);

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
      aria-valuemax={100}
      aria-label="Прогресс бюджета"
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out"
        style={{
          width: `${clamped * 100}%`,
          background: `linear-gradient(90deg, ${color}b8 0%, ${color} 55%, ${color}ee 100%)`,
          boxShadow: `0 0 10px ${color}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
        }}
      />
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
          className="shrink-0 text-sm font-normal leading-4 tabular-nums"
          style={{ color: mutedColor }}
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
        style={{ color: mutedColor }}
      >
        {progressPct}%
      </div>
    </div>
  );
}
