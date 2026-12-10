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
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn("text-left transition-opacity active:opacity-70", className)}
      style={{ color: ACTIVE_TEXT_DARK }}
    >
      {children}
    </button>
  );
}
