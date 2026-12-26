"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useToast } from "@/components/ui/toast";
import { MobileAppOverlayFrame } from "@/components/mobile-app-overlay-frame";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { useMobileWizardOpen } from "@/components/mobile-wizard-open-context";
import { useMobileOverlayScrollLock } from "@/hooks/use-mobile-overlay-scroll-lock";
import { useMobileSheetSlide } from "@/hooks/use-mobile-sheet-slide";
import { ACCENT, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_GLASS_BUTTON_STYLE,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { cn } from "@/lib/utils";

export type MobileFieldFlowMode = "create" | "edit-field";

/** Единый заголовок шага мобильных визардов (по центру, 28px + опциональное описание). */
export function MobileWizardStepHeader({
  title,
  description,
}: {
  title?: string;
  description?: string;
}) {
  if (!title && !description) return null;
  return (
    <div className="mb-6 text-center">
      {title ? (
        <h1
          className="text-[28px] font-medium leading-tight tracking-[-0.3px]"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {title}
        </h1>
      ) : null}
      {description ? (
        <p
          className="mx-auto mt-3 max-w-[300px] text-sm leading-5"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}

/** Точки прогресса: текущий этап — чуть шире. */
function DotProgress({
  totalSteps,
  currentStep,
  accent = ACCENT,
  label,
}: {
  totalSteps: number;
  currentStep: number; // 0-based
  accent?: string;
  label?: string;
}) {
  if (totalSteps <= 0) return null;
  const safeIndex = Math.min(Math.max(currentStep, 0), totalSteps - 1);
  return (
    <div
      className="flex w-full items-center justify-center gap-1.5"
      role="progressbar"
      aria-valuenow={safeIndex + 1}
      aria-valuemin={1}
      aria-valuemax={totalSteps}
      aria-valuetext={label ? `${label}, ${safeIndex + 1} из ${totalSteps}` : `${safeIndex + 1} из ${totalSteps}`}
    >
      {Array.from({ length: totalSteps }, (_, i) => {
        const isActive = i === safeIndex;
        return (
          <span
            key={i}
            className="shrink-0 rounded-full transition-all duration-300 ease-out"
            style={{
              height: 6,
              width: isActive ? 18 : 6,
              backgroundColor: isActive ? accent : "rgba(255,255,255,0.28)",
            }}
          />
        );
      })}
    </div>
  );
}

export function MobileFieldFlowShell({
  open,
  mode,
  ariaLabel,
  title,
  description,
  progress,
  accent = ACCENT,
  error,
  onClose,
  onBack,
  showBack = true,
  primaryLabel,
  onPrimary,
  primaryDisabled,
  primaryBusy,
  hideFooter,
  children,
  contentClassName,
  headerExtra,
  stepKey,
  stepMotion = "forward",
}: {
  open: boolean;
  mode: MobileFieldFlowMode;
  ariaLabel: string;
  title?: string;
  description?: string;
  /** Create progress: 0-based current step index + total. Hidden in edit-field. */
  progress?: { current: number; total: number; label?: string };
  accent?: string;
  error?: string | null;
  onClose: () => void;
  onBack?: () => void;
  showBack?: boolean;
  primaryLabel: string;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  primaryBusy?: boolean;
  hideFooter?: boolean;
  children: React.ReactNode;
  contentClassName?: string;
  headerExtra?: React.ReactNode;
  /** Ключ шага — при смене перезапускает анимацию свайпа. */
  stepKey?: string | number;
  /** Направление анимации: вперёд = слева←справа, назад = справа←слева. */
  stepMotion?: "forward" | "back";
}) {
  const mobileWizard = useMobileWizardOpen();
  const setMobileWizardOpen = mobileWizard?.setMobileWizardOpen;
  const toast = useToast();
  const lastShownErrorRef = useRef<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const { shouldRender, panelClassName, durationMs } = useMobileSheetSlide(open);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (error && error !== lastShownErrorRef.current) {
      lastShownErrorRef.current = error;
      toast.error({ title: "Ошибка", text: error });
    }
    if (!error) {
      lastShownErrorRef.current = null;
    }
  }, [error, toast]);

  // Только открытая шторка держит wizard-open; закрытые инстансы не сбрасывают чужой true.
  useEffect(() => {
    if (!shouldRender) return;
    setMobileWizardOpen?.(true);
    return () => setMobileWizardOpen?.(false);
  }, [shouldRender, setMobileWizardOpen]);

  useMobileOverlayScrollLock(shouldRender);

  if (!shouldRender || !mounted || typeof document === "undefined") return null;

  const showProgress = mode === "create" && progress && progress.total > 0;
  const backHandler = onBack ?? onClose;

  const content = (
    <MobileAppOverlayFrame
      ariaLabel={ariaLabel}
      panelClassName={panelClassName}
      durationMs={durationMs}
      onBackdropClick={onClose}
    >
      <header className="relative flex shrink-0 items-start gap-3 p-5 pb-2">
        <div className="min-w-0 flex-1 pt-1.5">
          {headerExtra ?? null}
        </div>
        <IconButton
          type="button"
          aria-label="Закрыть"
          onClick={onClose}
          appearance="default"
        >
          <Image
            src="/images/chat-controls/close.png"
            alt=""
            width={20}
            height={20}
            unoptimized
            className="size-5 object-contain"
          />
        </IconButton>
      </header>

      <div
        className="scrollbar-dropdown min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
        style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-y" }}
      >
        <div
          className={cn(
            "flex min-h-full min-w-0 flex-col justify-center px-5 py-6 [&_button]:text-base [&_input]:text-base [&_input::placeholder]:text-base",
            contentClassName
          )}
        >
          <div
            key={stepKey ?? "step"}
            className={cn(
              "min-w-0 w-full max-w-full",
              stepKey != null &&
                (stepMotion === "back" ? "wizard-step-back" : "wizard-step-enter")
            )}
          >
            {(title || description) && (
              <MobileWizardStepHeader title={title} description={description} />
            )}
            {children}
          </div>
        </div>
      </div>

      {!hideFooter ? (
        <footer
          className="shrink-0 px-5 pt-3"
          style={{
            paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
            backgroundColor: "var(--mobile-overlay-surface, #000000)",
          }}
        >
          {showProgress ? (
            <div className="mb-3">
              <DotProgress
                totalSteps={progress.total}
                currentStep={progress.current}
                accent={accent}
                label={progress.label ?? title}
              />
            </div>
          ) : null}
          <div className={cn("flex gap-2", !showBack && "w-full")}>
            {showBack ? (
              <MobileTapScale className="block w-[30%] shrink-0">
                <Button
                  type="button"
                  variant="glass"
                  className={cn(MOBILE_SHEET_BUTTON_CLASS, "w-full px-3")}
                  style={MOBILE_SHEET_GLASS_BUTTON_STYLE}
                  onClick={backHandler}
                >
                  Назад
                </Button>
              </MobileTapScale>
            ) : null}
            <MobileTapScale className="block min-w-0 flex-1">
              <Button
                type="button"
                variant="authPrimary"
                className={cn(MOBILE_SHEET_BUTTON_CLASS, "w-full min-w-0")}
                style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
                disabled={primaryDisabled || primaryBusy}
                onClick={onPrimary}
              >
                {primaryBusy ? "Сохранение…" : primaryLabel}
              </Button>
            </MobileTapScale>
          </div>
        </footer>
      ) : null}
    </MobileAppOverlayFrame>
  );

  return createPortal(content, document.body);
}

export function MobileFieldChoiceButton({
  selected,
  onClick,
  title,
  description,
  icon,
  accent,
  disabled = false,
}: {
  selected?: boolean;
  onClick: () => void;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  /** Цвет активной заливки (как у чипов направления на экране транзакций). */
  accent?: string;
  disabled?: boolean;
}) {
  const selectedStyle = accent
    ? ({
        background: accent,
        "--auth-primary-bg": accent,
        "--auth-primary-bg-hover": accent,
      } as React.CSSProperties)
    : MOBILE_SHEET_PRIMARY_BUTTON_STYLE;

  return (
    <Button
      type="button"
      variant={selected ? "authPrimary" : "glass"}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        MOBILE_SHEET_BUTTON_CLASS,
        "h-auto w-full justify-start gap-3 px-4 py-3 text-left whitespace-normal",
        selected && "text-white"
      )}
      style={selected ? selectedStyle : MOBILE_SHEET_GLASS_BUTTON_STYLE}
    >
      {icon ? <span className="flex size-9 shrink-0 items-center justify-center">{icon}</span> : null}
      <span className="min-w-0 flex-1">
        <span
          className="block text-base font-medium"
          style={{ color: selected ? "#fff" : ACTIVE_TEXT_DARK }}
        >
          {title}
        </span>
        {description ? (
          <span
            className="mt-0.5 block text-sm font-normal"
            style={{ color: selected ? "rgba(255,255,255,0.82)" : PLACEHOLDER_COLOR_DARK }}
          >
            {description}
          </span>
        ) : null}
      </span>
    </Button>
  );
}

export const MOBILE_FIELD_INPUT_CLASS =
  "h-14 w-full rounded-lg border-0 bg-white/[0.06] px-4 text-base outline-none placeholder:text-white/45";

export const MOBILE_FIELD_INPUT_STYLE: React.CSSProperties = {
  color: ACTIVE_TEXT_DARK,
};
