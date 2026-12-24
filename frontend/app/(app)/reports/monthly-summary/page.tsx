"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ChevronRight } from "lucide-react";
import { useDisplayTimezone } from "@/components/timezone-context";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useMobileOverlayScrollLock } from "@/hooks/use-mobile-overlay-scroll-lock";
import { ReportIconBadge } from "@/components/reports/report-ui";
import { MonthlySummaryStage } from "@/components/reports/monthly-summary-stages";
import {
  API_BASE,
  fetchCategories,
  fetchMonthlySummary,
  fetchMonthlySummaryStatus,
  markMonthlySummaryViewed,
  type CategoryNode,
  type MonthlySummaryOut,
  type MonthlySummaryStatusOut,
} from "@/lib/api";
import { buildCategoryLookup } from "@/lib/categories";
import { ACCENT, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { REPORT_SETTINGS_PANEL_STYLE } from "@/lib/gradients";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import {
  buildFallbackClosedMonths,
  formatMonthLabelRu,
  parseMonthKey,
  previousMonthKey,
} from "@/lib/monthly-summary";
import { todayDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";

const TOTAL_STEPS = 5;

const STEP_COPY: { title: string; body: string }[] = [
  {
    title: "Обзор месяца",
    body: "Доходы, расходы, накопления, капитал и бюджеты за месяц — коротко и по шагам.",
  },
  {
    title: "Доходы и расходы",
    body: "Сколько пришло и ушло, что изменилось по категориям и какая покупка стала крупнейшей.",
  },
  {
    title: "Чистый капитал",
    body: "Как изменился капитал за месяц и что произошло с активами и обязательствами.",
  },
  {
    title: "Бюджеты",
    body: "Исполнение месячных бюджетов и превышения лимитов.",
  },
  {
    title: "Краткое резюме",
    body: "Только подтверждённые цифры и факты за выбранный месяц.",
  },
];

const subscribeToMount = () => () => {};

function StepDots({
  step,
  titleId,
}: {
  step: number;
  titleId: string;
}) {
  return (
    <div
      className="flex items-center justify-center gap-1.5"
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={TOTAL_STEPS}
      aria-valuenow={step + 1}
      aria-labelledby={titleId}
    >
      {Array.from({ length: TOTAL_STEPS }, (_, index) => {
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

function StageSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-3" aria-hidden>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="h-[118px] animate-pulse rounded-[10px]"
            style={{ backgroundColor: "rgba(255,255,255,0.06)" }}
          />
        ))}
      </div>
      <div
        className="h-[86px] animate-pulse rounded-[10px]"
        style={{ backgroundColor: "rgba(255,255,255,0.05)" }}
      />
    </div>
  );
}

export default function MonthlySummaryPage() {
  const mounted = useSyncExternalStore(subscribeToMount, () => true, () => false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const { timezone: displayTimezone } = useDisplayTimezone();
  const titleId = useId();
  const markedMonthsRef = useRef<Set<string>>(new Set());

  const fallbackMonth = useMemo(() => {
    const todayKey = todayDateKey(displayTimezone);
    return previousMonthKey(todayKey.slice(0, 7));
  }, [displayTimezone]);

  const monthParam = searchParams.get("month")?.trim() ?? "";
  const initialMonth =
    parseMonthKey(monthParam) ? monthParam : fallbackMonth;
  const [month, setMonth] = useState(initialMonth);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<MonthlySummaryStatusOut | null>(null);
  const [reportState, setReportState] = useState<{
    key: string;
    data: MonthlySummaryOut | null;
    error: string | null;
  } | null>(null);
  const [categoryNodes, setCategoryNodes] = useState<CategoryNode[]>([]);
  const [retryNonce, setRetryNonce] = useState(0);

  useMobileOverlayScrollLock(mounted);

  useEffect(() => {
    if (monthParam && parseMonthKey(monthParam) && monthParam !== month) {
      setMonth(monthParam);
    }
    // Реагируем только на внешнее изменение query-параметра месяца.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthParam]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    fetchMonthlySummaryStatus()
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        // Список месяцев — вспомогательный; отчёт всё равно строится по month.
      });
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    fetchCategories({ includeArchived: false })
      .then((nodes) => {
        if (active) setCategoryNodes(nodes);
      })
      .catch(() => {
        if (active) setCategoryNodes([]);
      });
    return () => {
      active = false;
    };
  }, [session]);

  const categoryLookup = useMemo(
    () => buildCategoryLookup(categoryNodes),
    [categoryNodes]
  );

  useEffect(() => {
    if (!session || !month) return;
    let active = true;
    fetchMonthlySummary(month)
      .then((data) => {
        if (!active) return;
        setReportState({ key: month, data, error: null });
        if (!markedMonthsRef.current.has(data.month)) {
          markedMonthsRef.current.add(data.month);
          void markMonthlySummaryViewed(data.month)
            .then((nextStatus) => {
              if (active) setStatus(nextStatus);
            })
            .catch(() => {
              markedMonthsRef.current.delete(data.month);
            });
        }
      })
      .catch((e: unknown) => {
        if (!active) return;
        setReportState({
          key: month,
          data: null,
          error:
            e instanceof Error && e.message
              ? e.message
              : "Не удалось загрузить итоги месяца.",
        });
      });
    return () => {
      active = false;
    };
  }, [session, month, retryNonce]);

  const currentState = reportState?.key === month ? reportState : null;
  const report = currentState?.data ?? null;
  const error = currentState?.error ?? null;
  const loading = Boolean(session) && !currentState;

  const fallbackMonths = useMemo(
    () => buildFallbackClosedMonths(todayDateKey(displayTimezone)),
    [displayTimezone]
  );
  const monthOptions = useMemo(() => {
    const options =
      status?.months && status.months.length > 0
        ? status.months
        : fallbackMonths;
    if (options.some((option) => option.month === month)) return options;
    return [
      { month, label: report?.month_label ?? formatMonthLabelRu(month) },
      ...options,
    ];
  }, [fallbackMonths, month, status, report?.month_label]);

  const monthLabel = report?.month_label ?? formatMonthLabelRu(month);
  const currentCopy = STEP_COPY[step] ?? STEP_COPY[0]!;
  const footerTitle =
    step === 0
      ? report
        ? `Итоги за ${monthLabel.toLowerCase()}`
        : "Итоги месяца"
      : currentCopy.title;
  const footerBody =
    step === 0 && !report
      ? "Загружаем доходы, расходы, накопления, капитал и бюджеты за выбранный месяц."
      : currentCopy.body;

  const closeReport = useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/reports");
  }, [router]);

  const handleMonthChange = useCallback(
    (nextMonth: string) => {
      if (!parseMonthKey(nextMonth) || nextMonth === month) return;
      setMonth(nextMonth);
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(searchParams.toString());
        params.set("month", nextMonth);
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}?${params.toString()}`
        );
      }
    },
    [month, searchParams]
  );

  const goBack = useCallback(() => {
    if (step > 0) {
      setStep((value) => Math.max(0, value - 1));
      return;
    }
    closeReport();
  }, [closeReport, step]);

  const onPrimary = useCallback(() => {
    if (step < TOTAL_STEPS - 1) {
      setStep((value) => Math.min(TOTAL_STEPS - 1, value + 1));
      return;
    }
    closeReport();
  }, [closeReport, step]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeReport();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeReport]);

  if (!mounted) return null;

  const primaryLabel =
    loading && step === 0
      ? "Загрузка…"
      : step === TOTAL_STEPS - 1
        ? "Готово"
        : "Дальше";
  const primaryDisabled = Boolean(loading);

  return createPortal(
    <div
      className="onboarding-root fixed inset-0 z-[130] flex items-stretch justify-center bg-black md:items-center"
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
        <div className="onboarding-wash-orbit" />
        <div className="onboarding-wash-a" />
        <div className="onboarding-wash-b" />
        <div className="onboarding-wash-c" />
      </div>
      <div
        className={cn(
          "onboarding-shell relative flex h-full min-h-0 w-full max-w-[440px] flex-col px-5 pt-4",
          "md:mx-auto md:grid md:max-w-[1360px] md:grid-cols-[clamp(280px,32vw,440px)_minmax(0,1fr)] md:gap-x-6 md:grid-rows-[auto_minmax(0,1fr)] md:px-6 md:pb-6 md:pt-0 lg:gap-x-8 lg:px-8 lg:pb-8 xl:gap-x-16 xl:px-16"
        )}
      >
        <header className="flex h-11 shrink-0 items-center gap-2 md:col-span-2 md:row-start-1 md:h-20">
          {step > 0 ? (
            <button
              type="button"
              className="flex size-11 shrink-0 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 active:scale-95 motion-reduce:transform-none"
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
            <span className="size-11 shrink-0" aria-hidden />
          )}
          <Select value={month} onValueChange={handleMonthChange}>
            <SelectTrigger
              aria-label="Выбрать месяц"
              className="h-10 w-auto max-w-[190px] shrink-0 rounded-[9px] border-0 bg-white/10 px-3 text-sm font-medium text-white/90 shadow-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/50 [&>svg]:text-white/60"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start" className="max-h-72">
              {monthOptions.map((option) => (
                <SelectItem key={option.month} value={option.month}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            className="ml-auto flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 active:scale-95 motion-reduce:transform-none"
            aria-label="Закрыть итоги месяца"
            onClick={closeReport}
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
          className="onboarding-stage-panel flex min-h-0 flex-1 flex-col pt-4 md:col-start-2 md:row-start-2 md:min-h-0 md:overflow-hidden md:p-6 lg:p-7 xl:p-9"
          style={
            {
              "--onboarding-panel-bg":
                REPORT_SETTINGS_PANEL_STYLE.backgroundImage,
            } as CSSProperties
          }
        >
          <div
            key={`${month}-${step}`}
            className="onboarding-stage-scroll flex min-h-0 flex-1 flex-col overflow-y-auto md:overscroll-contain animate-in fade-in duration-300 motion-reduce:animate-none"
          >
            {loading ? (
              <div className="my-auto flex min-h-0 flex-col py-2">
                <StageSkeleton />
              </div>
            ) : error ? (
              <div className="my-auto flex min-h-0 flex-col items-center gap-3 py-6 text-center">
                <ReportIconBadge report="monthly-summary" size={56} />
                <p
                  className="text-lg font-medium leading-6"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  Не удалось загрузить итоги месяца
                </p>
                <p
                  className="max-w-sm text-sm leading-5"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {error}
                </p>
                <Button
                  type="button"
                  variant="authPrimary"
                  className={cn(MOBILE_SHEET_BUTTON_CLASS, "mt-1")}
                  style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
                  onClick={() => {
                    setReportState(null);
                    setRetryNonce((value) => value + 1);
                  }}
                >
                  Повторить
                </Button>
              </div>
            ) : report ? (
              <div className="my-auto flex min-h-0 flex-col py-2">
                <MonthlySummaryStage
                  step={step}
                  summary={report}
                  categoryLookup={categoryLookup}
                  apiBase={API_BASE}
                  onGoToStep={setStep}
                />
              </div>
            ) : null}
          </div>
        </div>

        <footer
          className={cn(
            "onboarding-footer -mx-5 shrink-0 rounded-t-[24px] border-t border-white/10 px-5 pb-4 pt-5 md:col-start-1 md:row-start-2 md:my-auto md:mx-0 md:w-full md:max-w-[460px] md:justify-self-start md:self-center md:border-t-0 md:rounded-none md:px-0 md:pb-0 md:pt-0"
          )}
          style={
            {
              "--onboarding-footer-bg":
                REPORT_SETTINGS_PANEL_STYLE.backgroundImage,
            } as CSSProperties
          }
        >
          <div className="mb-5 md:mb-8">
            <h1
              id={titleId}
              className="text-[28px] font-medium leading-[1.125] md:text-[38px] lg:text-[42px] xl:text-[46px]"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {footerTitle}
            </h1>
            <p
              className="mt-3 text-base leading-5 md:mt-4 md:max-w-[28rem] md:text-lg md:leading-6"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {footerBody}
            </p>
          </div>
          <Button
            type="button"
            variant="authPrimary"
            className={cn(
              MOBILE_SHEET_BUTTON_CLASS,
              "w-full md:h-14 md:max-w-[360px] md:text-base"
            )}
            style={MOBILE_SHEET_PRIMARY_BUTTON_STYLE}
            disabled={primaryDisabled}
            onClick={onPrimary}
          >
            {primaryLabel}
            {step < TOTAL_STEPS - 1 ? (
              <ChevronRight className="size-4" strokeWidth={1.5} />
            ) : null}
          </Button>
          <div className="pt-4 md:pt-6">
            <StepDots step={step} titleId={titleId} />
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}
