"use client";

import React from "react";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Mobile tap target for a detail-card value that opens field edit. */
export function TappableField({
  onClick,
  disabled,
  ariaLabel,
  className,
  children,
}: {
  onClick?: () => void;
  disabled?: boolean;
  ariaLabel: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (!onClick || disabled) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      data-no-pull-refresh
      className={cn(
        "cursor-pointer touch-manipulation text-left transition-opacity active:opacity-70",
        className
      )}
      style={{ color: ACTIVE_TEXT_DARK }}
      onClick={(event) => {
        event.preventDefault();
        onClick();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onClick();
        }
      }}
    >
      {children}
    </div>
  );
}
