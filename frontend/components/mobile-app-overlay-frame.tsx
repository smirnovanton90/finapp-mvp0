"use client";

import type { CSSProperties, ReactNode } from "react";

import { useIsDesktop } from "@/hooks/use-media-query";
import { MODAL_BG } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Ширина desktop-модалки для визардов/селекторов. */
export const MOBILE_APP_OVERLAY_DESKTOP_MAX_WIDTH_PX = 480;

const SURFACE_CSS_VAR = "--mobile-overlay-surface";

type MobileAppOverlayFrameProps = {
  children: ReactNode;
  ariaLabel: string;
  /** Классы анимации панели (translate и т.п.). */
  panelClassName?: string;
  durationMs?: number;
  zIndex?: number;
  /** Клик по затемнению (обычно закрытие). */
  onBackdropClick?: () => void;
  role?: "dialog" | "alertdialog";
  className?: string;
  style?: CSSProperties;
};

function isSheetClosed(panelClassName?: string): boolean {
  if (!panelClassName) return false;
  return (
    panelClassName.includes("-translate-y-full") ||
    panelClassName.includes("translate-y-full")
  );
}

/**
 * Оверлеи визардов/селекторов/редакторов:
 * - мобилка: fullscreen на чёрном;
 * - десктоп: центрированная модалка (MODAL_BG), как FormModal — dim сзади,
 *   фиксированная ширина, высота по контенту до ~90vh.
 */
export function MobileAppOverlayFrame({
  children,
  ariaLabel,
  panelClassName,
  durationMs,
  zIndex = 120,
  onBackdropClick,
  role = "dialog",
  className,
  style,
}: MobileAppOverlayFrameProps) {
  const isDesktop = useIsDesktop();
  const transitionStyle =
    durationMs != null
      ? ({ transitionDuration: `${durationMs}ms` } as CSSProperties)
      : undefined;

  if (isDesktop) {
    const closed = isSheetClosed(panelClassName);
    return (
      <div
        className="fixed inset-0 flex items-center justify-center p-6"
        style={{ zIndex }}
      >
        <div
          aria-hidden
          className={cn(
            "absolute inset-0 bg-black/55 transition-opacity ease-out motion-reduce:transition-none",
            closed ? "opacity-0" : "opacity-100"
          )}
          style={transitionStyle}
          onClick={onBackdropClick}
        />
        <div
          className={cn(
            "relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-[10px] border border-white/10 shadow-[0_16px_48px_rgba(0,0,0,0.45)] transition-[transform,opacity] ease-out motion-reduce:transition-none",
            closed
              ? "translate-y-3 scale-[0.98] opacity-0"
              : "translate-y-0 scale-100 opacity-100",
            className
          )}
          style={
            {
              maxWidth: MOBILE_APP_OVERLAY_DESKTOP_MAX_WIDTH_PX,
              backgroundColor: MODAL_BG,
              [SURFACE_CSS_VAR]: MODAL_BG,
              ...transitionStyle,
              ...style,
            } as CSSProperties
          }
          role={role}
          aria-modal
          aria-label={ariaLabel}
        >
          {children}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "fixed inset-0 flex flex-col bg-black transition-transform ease-out motion-reduce:transition-none",
        panelClassName,
        className
      )}
      style={
        {
          zIndex,
          paddingTop: "env(safe-area-inset-top, 0px)",
          [SURFACE_CSS_VAR]: "#000000",
          ...transitionStyle,
          ...style,
        } as CSSProperties
      }
      role={role}
      aria-modal
      aria-label={ariaLabel}
    >
      {children}
    </div>
  );
}
