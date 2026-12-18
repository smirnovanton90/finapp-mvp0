"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useMobileOverlayScrollLock } from "@/hooks/use-mobile-overlay-scroll-lock";
import { startAiChatOnboarding } from "@/lib/api";
import { ACCENT, ACTIVE_TEXT_DARK } from "@/lib/colors";
import { REPORT_SETTINGS_PANEL_STYLE } from "@/lib/gradients";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { cn } from "@/lib/utils";

import {
  AdviceDemoStage,
  AnalyticsStage,
  BudgetsStage,
  CAPITAL_ACTIONS,
  CAPITAL_ITEMS,
  CapitalStage,
  ChatDemoStage,
  FinaleStage,
  PlannedPaymentsStage,
  onboardingCopy,
} from "./onboarding-demos";

const LAST_STEP = 7;

function todayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function StepDots({ step, titleId }: { step: number; titleId: string }) {
  return (
    <div
      className="flex items-center justify-center gap-1.5"
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={LAST_STEP + 1}
      aria-valuenow={step + 1}
      aria-labelledby={titleId}
    >
      {Array.from({ length: LAST_STEP + 1 }, (_, index) => {
        const active = index === step;
        return (
          <span
            key={index}
            className="rounded-full transition-[width,background-color] duration-300 ease-out motion-reduce:transition-none"
            style={{
              height: 7,
              width: active ? 22 : 7,
              backgroundColor: active ? ACCENT : "rgba(255,255,255,0.28)",
            }}
          />
        );
      })}
    </div>
  );
}

const STEPS: { title: string; body: string; stage: ReactNode; stageAbove?: boolean }[] = [
  {
    ...onboardingCopy.intro,
    stage: null,
  },
  {
    ...onboardingCopy.capital,
    stage: null,
    stageAbove: true,
  },
  {
    title: onboardingCopy.accounting.title,
    body: onboardingCopy.accounting.body + " " + onboardingCopy.accounting.receipts,
    stage: <ChatDemoStage />,
    stageAbove: true,
  },
  {
    ...onboardingCopy.analytics,
    stage: <AnalyticsStage />,
    stageAbove: true,
  },
  {
    ...onboardingCopy.payments,
    stage: <PlannedPaymentsStage />,
    stageAbove: true,
  },
  {
    ...onboardingCopy.budgets,
    stage: null,
    stageAbove: true,
  },
  {
    ...onboardingCopy.advice,
    stage: <AdviceDemoStage />,
    stageAbove: true,
  },
  {
    ...onboardingCopy.finale,
    stage: <FinaleStage />,
    stageAbove: true,
  },
];

// The portal needs document.body and must be absent during server rendering and hydration.
const subscribeToMount = () => () => {};

export function FirstLoadOnboarding() {
  const router = useRouter();
  const { setAccountingStartDate, setPendingDateConfirmation } = useAccountingStart();
  const [step, setStep] = useState(0);
  const mounted = useSyncExternalStore(subscribeToMount, () => true, () => false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warping, setWarping] = useState(false);
  const [arriving, setArriving] = useState(false);
  const [vortexOrigin, setVortexOrigin] = useState({ x: 50, y: 42 });
  const [capitalRevealed, setCapitalRevealed] = useState(0);
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const warpTimer = useRef<number | null>(null);
  const current = STEPS[step];
  const capitalStep = 1;
  const budgetsStep = 5;

  useMobileOverlayScrollLock(true);

  useEffect(() => {
    return () => {
      if (warpTimer.current !== null) window.clearTimeout(warpTimer.current);
    };
  }, []);

  const stopWarp = useCallback(() => {
    if (warpTimer.current !== null) {
      window.clearTimeout(warpTimer.current);
      warpTimer.current = null;
    }
    setWarping(false);
    setArriving(false);
  }, []);

  const finish = useCallback(
    async (destination: "assistant" | "app") => {
      if (saving) return;
      if (warpTimer.current !== null) {
        window.clearTimeout(warpTimer.current);
        warpTimer.current = null;
      }
      setSaving(true);
      setError(null);
      setPendingDateConfirmation(false);
      try {
        await setAccountingStartDate(todayKey(), { skipLoading: true });
        if (destination === "assistant") {
          try {
            await startAiChatOnboarding();
          } catch {
            // Чат всё равно открываем: первое сообщение напишет Финатик.
          }
          router.push("/assistant");
          return;
        }
        router.push("/dashboard");
      } catch {
        setSaving(false);
        setError("Не удалось открыть кабинет. Попробуйте ещё раз.");
      }
    },
    [router, saving, setAccountingStartDate, setPendingDateConfirmation]
  );

  const goBack = useCallback(() => {
    stopWarp();
    if (step === capitalStep && capitalRevealed > 0) {
      setCapitalRevealed((value) => value - 1);
      return;
    }
    setStep((value) => Math.max(0, value - 1));
  }, [capitalRevealed, capitalStep, step, stopWarp]);

  const onPrimary = useCallback(() => {
    if (step === 0) {
      if (warping) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduced) {
        const root = rootRef.current;
        const mark = markRef.current;
        if (root && mark) {
          const field = root.getBoundingClientRect();
          const icon = mark.getBoundingClientRect();
          if (field.width > 0 && field.height > 0) {
            setVortexOrigin({
              x: ((icon.left + icon.width / 2 - field.left) / field.width) * 100,
              y: ((icon.top + icon.height / 2 - field.top) / field.height) * 100,
            });
          }
        }
        setArriving(false);
        setWarping(true);
        warpTimer.current = window.setTimeout(() => {
          warpTimer.current = null;
          setCapitalRevealed(0);
          setStep(capitalStep);
          setArriving(true);
        }, 540);
        return;
      }
      setCapitalRevealed(0);
    }
    stopWarp();
    if (step === capitalStep && capitalRevealed < CAPITAL_ITEMS.length) {
      setCapitalRevealed((value) => value + 1);
      return;
    }
    if (step < LAST_STEP) {
      setStep((value) => value + 1);
      return;
    }
    void finish("assistant");
  }, [capitalRevealed, capitalStep, finish, step, stopWarp, warping]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") onPrimary();
      if (event.key === "ArrowLeft") goBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goBack, onPrimary]);

  if (!mounted) return null;

  const capitalAction = step === capitalStep ? CAPITAL_ACTIONS[capitalRevealed] : null;
  const primaryLabel = saving
    ? "Открываю…"
    : step === 0
      ? "Начать"
      : capitalAction
        ? capitalAction
        : step === LAST_STEP
          ? "Начнём"
          : "Дальше";
  const showPrimaryChevron =
    step > 0 && step < LAST_STEP && !(step === capitalStep && capitalRevealed < CAPITAL_ITEMS.length);

  return createPortal(
    <div
      ref={rootRef}
      className={cn(
        "onboarding-root fixed inset-0 z-[130] flex items-stretch justify-center bg-black md:items-center",
        warping && "is-warping"
      )}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      style={
        {
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        } as CSSProperties
      }
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="onboarding-vortex"
          style={
            {
              "--vortex-x": `${vortexOrigin.x}%`,
              "--vortex-y": `${vortexOrigin.y}%`,
            } as CSSProperties
          }
          onAnimationEnd={(event) => {
            if (event.animationName !== "onboarding-vortex-warp") return;
            if (event.target !== event.currentTarget) return;
            setWarping(false);
            setArriving(false);
          }}
        >
          <div className="onboarding-wash-a" />
          <div className="onboarding-wash-b" />
          <div className="onboarding-wash-c" />
        </div>
      </div>
      <div className="relative flex h-full min-h-0 w-full max-w-[440px] flex-col px-5 pt-4 md:h-[min(844px,100%)]">
        <header className="flex h-11 shrink-0 items-center gap-2">
          {step > 0 ? (
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 active:scale-95 motion-reduce:transform-none"
              aria-label="Назад"
              onClick={goBack}
            >
              <Image
                src="/images/navigation/expand.png"
                width={28}
                height={28}
                alt=""
                unoptimized
                className="size-7 rotate-90"
              />
            </button>
          ) : (
            <span className="size-11" aria-hidden />
          )}
          <button
            type="button"
            className="ml-auto flex size-11 items-center justify-center rounded-lg disabled:opacity-50"
            aria-label="Пропустить"
            disabled={saving}
            onClick={() => void finish("app")}
          >
            <Image
              src="/images/chat-controls/close.png"
              width={28}
              height={28}
              alt=""
              unoptimized
              className="size-7"
            />
          </button>
        </header>

        <div
          key={step}
          className={cn(
            "flex min-h-0 flex-1 flex-col pt-4",
            arriving
              ? "onboarding-arrive"
              : "animate-in fade-in duration-300 motion-reduce:animate-none"
          )}
        >
          {step === 0 ? (
            <div className="onboarding-hero flex flex-1 flex-col items-center justify-center pb-6 text-center">
              <div ref={markRef} className="onboarding-hero-mark">
                <BrandIcon alt="" className="size-24" priority />
              </div>
              <div className="onboarding-hero-copy">
                <h1
                  id={titleId}
                  className="mt-8 text-[40px] font-semibold leading-[1.125]"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {current.title}
                </h1>
                <p
                  className="mt-3 max-w-[22rem] text-lg leading-[1.125]"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Ваш личный
                  <br />
                  <span style={{ color: ACCENT }}>ИИ-ассистент</span> по финансам
                </p>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              {current.stageAbove ? (
                <div className="flex min-h-0 flex-1 flex-col justify-center py-2">
                  {step === capitalStep ? (
                    <CapitalStage revealedCount={capitalRevealed} />
                  ) : step === budgetsStep ? (
                    <BudgetsStage />
                  ) : (
                    current.stage
                  )}
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col justify-end py-2">
                  {current.stage}
                </div>
              )}
            </div>
          )}
        </div>

        <footer
          className="-mx-5 shrink-0 rounded-t-[24px] border-t border-white/10 px-5 pb-4 pt-5"
          style={{
            ...REPORT_SETTINGS_PANEL_STYLE,
            boxShadow: "0 -18px 48px rgba(0, 0, 0, 0.45)",
          }}
        >
          {step > 0 ? (
            <div className="mb-5">
              <h1
                id={titleId}
                className="text-[28px] font-medium leading-[1.125]"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {current.title}
              </h1>
              <p className="mt-3 text-base leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
                {current.body}
              </p>
            </div>
          ) : null}
          {error ? (
            <p className="mb-3 text-sm" style={{ color: "#FB4C4F" }} role="alert">
              {error}
            </p>
          ) : null}
          <Button
            type="button"
            variant="authPrimary"
            className={cn(MOBILE_SHEET_BUTTON_CLASS, "w-full")}
            style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
            disabled={saving}
            onClick={onPrimary}
          >
            {primaryLabel}
            {showPrimaryChevron ? <ChevronRight className="size-4" strokeWidth={1.5} /> : null}
          </Button>
          <div className="pt-4">
            <StepDots step={step} titleId={titleId} />
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}
