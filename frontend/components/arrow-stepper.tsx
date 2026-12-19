"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  getMobileSearchFieldStyle,
  MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
} from "@/components/mobile-search-field";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

type ArrowStepperProps = {
  label: string;
  onPrev: () => void;
  onNext: () => void;
  prevLabel: string;
  nextLabel: string;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  disabled?: boolean;
  onLabelClick?: () => void;
  labelTitle?: string;
  className?: string;
};

/** Поле со стрелками влево и вправо, как выбор месяца в календаре. */
export function ArrowStepper({
  label,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
  prevDisabled = false,
  nextDisabled = false,
  disabled = false,
  onLabelClick,
  labelTitle,
  className,
}: ArrowStepperProps) {
  const labelClassName =
    "min-w-0 flex-1 truncate px-1 text-center text-base font-normal";

  return (
    <div
      className={cn(
        "flex w-full items-center gap-1 rounded-[9px] px-1",
        MOBILE_FIELD_CONTROL_MIN_HEIGHT_CLASS,
        disabled && "opacity-60",
        className
      )}
      style={getMobileSearchFieldStyle(false, true)}
    >
      <button
        type="button"
        onClick={onPrev}
        disabled={disabled || prevDisabled}
        className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10 disabled:opacity-40"
        aria-label={prevLabel}
      >
        <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
      </button>
      {onLabelClick ? (
        <button
          type="button"
          onClick={onLabelClick}
          disabled={disabled}
          className={labelClassName}
          style={{ color: ACTIVE_TEXT_DARK }}
          title={labelTitle}
        >
          {label}
        </button>
      ) : (
        <div className={labelClassName} style={{ color: ACTIVE_TEXT_DARK }}>
          {label}
        </div>
      )}
      <button
        type="button"
        onClick={onNext}
        disabled={disabled || nextDisabled}
        className="grid size-10 shrink-0 place-items-center rounded-[9px] text-white/80 transition-colors active:bg-white/10 disabled:opacity-40"
        aria-label={nextLabel}
      >
        <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
      </button>
    </div>
  );
}
