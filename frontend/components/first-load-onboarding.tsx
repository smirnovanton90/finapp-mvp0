"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  ChevronRight,
} from "lucide-react";

import { AiChatThinking } from "@/components/ai-chat-thinking";
import { BrandIcon } from "@/components/brand-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { Button } from "@/components/ui/button";
import { useAccountingStart } from "@/components/accounting-start-context";
import { useMobileOverlayScrollLock } from "@/hooks/use-mobile-overlay-scroll-lock";
import { openAssistantWithHandoff } from "@/lib/assistant-prompt";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BURGUNDY,
  GREEN,
  GREEN_FILL,
  GREEN_TRANSACTION,
  MODAL_BG,
  ORANGE,
  ORANGE_FILL,
  OVERDUE_FILL,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import {
  ASSET_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
  REPORT_SETTINGS_PANEL_STYLE,
} from "@/lib/gradients";
import {
  AI_ASSISTANT_ICON_PATH,
  assetIconPath,
  assetSectionIconPath,
  categoryIconPath,
  counterpartyDefaultIconPath,
  counterpartyNoneIconPath,
  transactionTypeIconPath,
} from "@/lib/image-paths";
import {
  MOBILE_SHEET_BUTTON_CLASS,
  MOBILE_SHEET_PRIMARY_BUTTON_STYLE,
} from "@/lib/mobile-sheet-button-styles";
import { cn } from "@/lib/utils";

const LAST_STEP = 7;

const ASSISTANT_OPENING =
  "Давай соберём, что у меня есть сейчас: счета, имущество и кредиты по сегодняшней стоимости.";

function todayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDemoRub(value: number) {
  return Math.round(value).toLocaleString("ru-RU").replace(/\u00A0/g, " ");
}

function currentMonthLabel() {
  return new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
  }).format(new Date());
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

function formatCapitalAmount(value: number) {
  const absolute = Math.abs(Math.round(value));
  const formatted = absolute.toLocaleString("ru-RU").replace(/\u00A0/g, " ");
  return value < 0 ? `−${formatted}` : formatted;
}

const CAPITAL_ITEMS = [
  {
    id: "cash",
    group: "assets" as const,
    iconSrc: assetSectionIconPath("cash_assets"),
    title: "Средства на счетах",
    amount: 350_000,
    tone: "asset" as const,
  },
  {
    id: "apartment",
    group: "assets" as const,
    iconSrc: assetSectionIconPath("real_estate"),
    title: "Квартира",
    amount: 8_000_000,
    tone: "asset" as const,
  },
  {
    id: "mortgage",
    group: "liabilities" as const,
    iconSrc: assetSectionIconPath("credit_liabilities"),
    title: "Ипотека",
    amount: -5_200_000,
    tone: "liability" as const,
  },
];

function CapitalCard({
  iconSrc,
  title,
  amount,
  tone,
  entering,
}: {
  iconSrc: string;
  title: string;
  amount: string;
  tone: "asset" | "liability";
  entering?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2",
        entering && "onboarding-capital-in"
      )}
      style={{ background: tone === "liability" ? LIABILITY_SECTION_GRADIENT : ASSET_SECTION_GRADIENT }}
    >
      <Image
        src={iconSrc}
        alt=""
        width={48}
        height={48}
        unoptimized
        className="size-12 shrink-0 object-contain"
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-lg font-semibold" style={{ color: "rgba(255,255,255,0.95)" }}>
          {title}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <span
            className="text-xl font-semibold tabular-nums"
            style={{
              color: tone === "liability" ? RED : ACTIVE_TEXT_DARK,
              textShadow: "0 1px 2px rgba(0, 0, 0, 0.55)",
            }}
          >
            {amount}
          </span>
          <CurrencyChip code="RUB" />
        </div>
      </div>
    </div>
  );
}

function NetCapitalCard({
  amount,
  showDynamics,
}: {
  amount: number;
  showDynamics: boolean;
}) {
  return (
    <CapitalGroup title="Чистый капитал" titleClassName="text-[22px] leading-[23px] tracking-[-0.3px]">
      <div
        className="flex items-center gap-3 rounded-lg px-3 py-2.5"
        style={{ backgroundColor: MODAL_BG }}
      >
        <Image
          src="/images/dashboard-widgets/net-worth.png"
          alt=""
          width={48}
          height={48}
          unoptimized
          className="size-12 shrink-0 object-contain"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className="text-[28px] font-semibold leading-8 tracking-[-0.6px] tabular-nums"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              {formatCapitalAmount(amount)}
            </span>
            <CurrencyChip code="RUB" />
          </div>
          {showDynamics ? (
            <span
              className={cn(CHIP_SHELL_CLASS, "mt-1.5 tabular-nums onboarding-chip-in")}
              style={{ backgroundColor: GREEN_FILL, color: GREEN }}
            >
              +5% за прошлый месяц
            </span>
          ) : null}
        </div>
      </div>
    </CapitalGroup>
  );
}

function CapitalGroup({
  title,
  titleClassName,
  children,
}: {
  title: string;
  titleClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn("text-base font-semibold", titleClassName)}
        style={{ color: "rgba(255,255,255,0.95)" }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

const CAPITAL_ACTIONS = [
  "Добавить средства на счетах",
  "Добавить имущество",
  "Добавить обязательства",
] as const;

function CapitalStage({ revealedCount }: { revealedCount: number }) {
  const targetAmount = CAPITAL_ITEMS.slice(0, revealedCount).reduce((sum, item) => sum + item.amount, 0);
  const [displayAmount, setDisplayAmount] = useState(targetAmount);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const amountRef = useRef(targetAmount);
  const prevCountRef = useRef(revealedCount);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    const previousCount = prevCountRef.current;
    prevCountRef.current = revealedCount;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = amountRef.current;
    const to = targetAmount;

    if (revealedCount > previousCount) {
      setEnteringId(CAPITAL_ITEMS[revealedCount - 1]?.id ?? null);
    } else {
      setEnteringId(null);
    }

    if (reduced || from === to) {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      amountRef.current = to;
      setDisplayAmount(to);
      return;
    }

    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    const started = performance.now();
    const durationMs = 560;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const next = Math.round(from + (to - from) * eased);
      amountRef.current = next;
      setDisplayAmount(next);
      if (progress < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
        return;
      }
      rafRef.current = null;
      amountRef.current = to;
      setDisplayAmount(to);
    };
    rafRef.current = window.requestAnimationFrame(tick);
  }, [revealedCount, targetAmount]);

  const visibleItems = CAPITAL_ITEMS.slice(0, revealedCount);
  const assetItems = visibleItems.filter((item) => item.group === "assets");
  const liabilityItems = visibleItems.filter((item) => item.group === "liabilities");
  const showDynamics = revealedCount >= CAPITAL_ITEMS.length;

  return (
    <div className="flex flex-col gap-4">
      {assetItems.length > 0 ? (
        <CapitalGroup title="Активы">
          {assetItems.map((item) => (
            <CapitalCard
              key={item.id}
              iconSrc={item.iconSrc}
              title={item.title}
              amount={formatCapitalAmount(item.amount)}
              tone={item.tone}
              entering={enteringId === item.id}
            />
          ))}
        </CapitalGroup>
      ) : null}
      {liabilityItems.length > 0 ? (
        <CapitalGroup title="Обязательства">
          {liabilityItems.map((item) => (
            <CapitalCard
              key={item.id}
              iconSrc={item.iconSrc}
              title={item.title}
              amount={formatCapitalAmount(item.amount)}
              tone={item.tone}
              entering={enteringId === item.id}
            />
          ))}
        </CapitalGroup>
      ) : null}
      <NetCapitalCard amount={displayAmount} showDynamics={showDynamics} />
    </div>
  );
}

function DemoTransactionCard({
  categoryIcon,
  categoryLabel,
  amount,
  merchant,
  merchantIconSrc,
  when,
  transactionType = "ACTUAL",
  direction = "EXPENSE",
}: {
  categoryIcon: string;
  categoryLabel: string;
  amount: string;
  merchant: string;
  merchantIconSrc: string;
  when: string;
  transactionType?: "ACTUAL" | "PLANNED";
  direction?: "INCOME" | "EXPENSE";
}) {
  const categorySrc = categoryIconPath(categoryIcon, "png");
  const cardSrc = assetIconPath("bank_card", "png", "DEBIT");
  const isIncome = direction === "INCOME";
  const isPlannedOpen = transactionType === "PLANNED";
  const amountColor = isIncome ? GREEN : RED;
  const headerBg = isIncome ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const chipTone = isIncome ? "income" : "expense";
  return (
    <article
      className={cn(
        "overflow-hidden rounded-[10px]",
        isPlannedOpen && "border-2 border-dashed"
      )}
      style={isPlannedOpen ? { borderColor: headerBg } : undefined}
    >
      <div className="flex items-center gap-3 px-6 py-3" style={{ backgroundColor: headerBg }}>
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden">
          {categorySrc ? (
            <Image
              src={categorySrc}
              alt=""
              width={36}
              height={36}
              unoptimized
              className="size-9 object-contain"
            />
          ) : null}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-normal leading-4" style={{ color: "rgba(255,255,255,0.55)" }}>
            {when}
          </p>
          <p className="mt-0.5 truncate text-base font-semibold leading-4" style={{ color: ACTIVE_TEXT_DARK }}>
            {categoryLabel}
          </p>
        </div>
        <span
          className="grid size-4 shrink-0 place-items-center"
          aria-label={isPlannedOpen ? "Плановая" : "Фактическая"}
        >
          <Image
            src={transactionTypeIconPath(transactionType)}
            width={16}
            height={16}
            alt=""
            unoptimized
            className="size-4 object-contain"
          />
        </span>
        <span
          className="grid size-4 shrink-0 place-items-center"
          aria-label={isPlannedOpen ? "Не подтверждена" : "Подтверждена"}
        >
          <Image
            src={
              isPlannedOpen
                ? "/images/transaction-status/unconfirmed.png"
                : "/images/transaction-status/confirmed.png"
            }
            width={16}
            height={16}
            alt=""
            unoptimized
          />
        </span>
      </div>
      <div
        className="flex flex-col gap-3 px-6 py-3"
        style={{ backgroundColor: isPlannedOpen ? "transparent" : ACCENT_FILL_LIGHT_SOLID }}
      >
        <div className="flex items-stretch gap-3">
          <div
            className="flex shrink-0 flex-col justify-center rounded-[10px] px-6 py-3"
            style={{ backgroundColor: MODAL_BG }}
          >
            <div className="flex items-center gap-3">
              <p
                className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                style={{ color: amountColor }}
              >
                {amount}
              </p>
              <CurrencyChip code="RUB" tone={chipTone} />
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
            <div className="flex items-center gap-3">
              <span className="grid size-6 shrink-0 place-items-center overflow-hidden">
                {cardSrc ? (
                  <Image
                    src={cardSrc}
                    alt=""
                    width={20}
                    height={20}
                    unoptimized
                    className="size-5 object-contain"
                  />
                ) : null}
              </span>
              <p className="min-w-0 flex-1 truncate text-sm font-normal leading-4" style={{ color: ACTIVE_TEXT_DARK }}>
                Дебетовая карта
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="grid size-6 shrink-0 place-items-center overflow-hidden">
                <Image
                  src={merchantIconSrc}
                  alt=""
                  width={24}
                  height={24}
                  unoptimized
                  className="size-6 object-contain"
                />
              </span>
              <p className="min-w-0 flex-1 truncate text-sm font-normal leading-4 text-white">
                {merchant}
              </p>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

const CHAT_DEMO_SCENES = [
  {
    id: "coffee",
    kind: "chat" as const,
    userText: "Я только что купил кофе с круассаном в моей любимой кофейне за 450 руб. с карты",
    replyText: "Отлично! Я добавил новую операцию",
    card: {
      categoryIcon: "Готовая еда",
      categoryLabel: "Перекусы",
      amount: "-450",
      merchant: "Кафе у дома",
      merchantIconSrc: categoryIconPath("Рестораны", "png") ?? counterpartyNoneIconPath(),
      when: "Сегодня, 12:40",
    },
  },
  {
    id: "receipt",
    kind: "proactive" as const,
    replyText:
      "Привет. Я увидел у тебя в почте чек на покупку продуктов в супермаркете. Добавил операцию",
    card: {
      categoryIcon: "Продукты питания",
      categoryLabel: "Продукты питания",
      amount: "-1 280",
      merchant: "Супермаркет",
      merchantIconSrc: counterpartyDefaultIconPath("LEGAL"),
      when: "Сегодня, 09:15",
    },
  },
] as const;

function ChatDemoStage() {
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [sceneIndex, setSceneIndex] = useState(0);
  const [phase, setPhase] = useState<"start" | "user" | "thinking" | "reply">(
    reducedMotion ? "reply" : "start"
  );
  const scene = CHAT_DEMO_SCENES[sceneIndex];

  useEffect(() => {
    if (reducedMotion) return;
    setPhase("start");
    const timers: number[] = [];
    if (scene.kind === "chat") {
      timers.push(window.setTimeout(() => setPhase("user"), 80));
      timers.push(window.setTimeout(() => setPhase("thinking"), 900));
      timers.push(window.setTimeout(() => setPhase("reply"), 3000));
      timers.push(
        window.setTimeout(() => {
          setSceneIndex((value) => (value + 1) % CHAT_DEMO_SCENES.length);
        }, 9500)
      );
    } else {
      timers.push(window.setTimeout(() => setPhase("thinking"), 80));
      timers.push(window.setTimeout(() => setPhase("reply"), 2200));
      timers.push(
        window.setTimeout(() => {
          setSceneIndex((value) => (value + 1) % CHAT_DEMO_SCENES.length);
        }, 9000)
      );
    }
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [reducedMotion, scene.id, scene.kind]);

  return (
    <div className="flex min-h-[22rem] flex-col gap-3" key={scene.id}>
      {scene.kind === "chat" && (phase === "user" || phase === "thinking" || phase === "reply") ? (
        <div className={cn("flex w-full flex-col items-end", !reducedMotion && "ai-chat-user-enter")}>
          <div
            className="max-w-[min(92%,20rem)] rounded-[9px] px-[15px] py-[10px] text-left text-base font-normal leading-relaxed text-white"
            style={{ backgroundColor: ACCENT }}
          >
            {scene.userText}
          </div>
        </div>
      ) : null}
      {phase === "thinking" || phase === "reply" ? (
        <div
          className={cn(
            "flex w-full min-w-0 flex-col gap-2",
            phase === "reply" && !reducedMotion && "ai-chat-reply-enter"
          )}
        >
          <FinatikLabel />
          {phase === "thinking" ? (
            <AiChatThinking
              lines={scene.kind === "proactive" ? ["Пишу сообщение…"] : undefined}
            />
          ) : null}
          {phase === "reply" ? (
            <>
              <p className="text-base leading-relaxed" style={{ color: ACTIVE_TEXT_DARK }}>
                {scene.replyText}
              </p>
              <DemoTransactionCard {...scene.card} />
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const DEMO_INCOME_CATEGORIES = [
  { icon: "Зарплата", label: "Зарплата", amount: 200_000 },
  { icon: "Пассивный доход", label: "Пассивный доход", amount: 45_000 },
] as const;

const DEMO_EXPENSE_CATEGORIES = [
  { icon: "Продукты питания", label: "Продукты питания", amount: 42_300 },
  { icon: "Рестораны", label: "Рестораны", amount: 28_500 },
  { icon: "Такси", label: "Такси", amount: 6_500 },
] as const;

type DemoCashflowCategory = {
  icon: string;
  label: string;
  amount: number;
  budgetGap?: number;
};

function formatCashflowPart(value: number, direction: "income" | "expense") {
  const abs = formatDemoRub(Math.abs(value));
  if (direction === "income") return value > 0 ? `+${abs}` : abs;
  return value > 0 ? `−${abs}` : abs;
}

function DemoCashflowCard({
  direction,
  categories,
  showFact = true,
  showBudgets = false,
  budgetPulse = 0,
}: {
  direction: "income" | "expense";
  categories: readonly DemoCashflowCategory[];
  showFact?: boolean;
  showBudgets?: boolean;
  budgetPulse?: number;
}) {
  const isIncome = direction === "income";
  const amountColor = isIncome ? GREEN : RED;
  const headerBg = isIncome ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const factTotal = categories.reduce((sum, row) => sum + row.amount, 0);
  const budgetTotal = categories.reduce((sum, row) => sum + (row.budgetGap ?? 0), 0);
  const showFactTotal = showFact && factTotal > 0;
  const showBudgetTotal = showBudgets && budgetTotal > 0;
  return (
    <article className="overflow-hidden rounded-[10px]">
      <div className="flex items-center gap-2 px-4 py-2.5" style={{ backgroundColor: headerBg }}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {showFactTotal || (!showFactTotal && !showBudgetTotal) ? (
            <span className="text-xl font-semibold leading-6 tabular-nums" style={{ color: amountColor }}>
              {formatCashflowPart(factTotal, direction)}
            </span>
          ) : null}
          {showBudgetTotal ? (
            <span
              key={`budget-total-${budgetPulse}`}
              className={cn(
                "text-xl font-semibold leading-6 tabular-nums onboarding-chip-in",
                !showFactTotal && "min-w-0 flex-1"
              )}
              style={{ color: ORANGE }}
            >
              {formatCashflowPart(budgetTotal, direction)}
            </span>
          ) : null}
        </div>
        <span className="grid size-7 shrink-0 place-items-center text-white/85" aria-hidden>
          <ArrowUp className="size-4" strokeWidth={2} />
        </span>
      </div>
      <div className="px-4 py-2" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
        <ul className="flex flex-col">
          {categories.map((category) => {
            const iconSrc = categoryIconPath(category.icon, "png");
            const gap = category.budgetGap ?? 0;
            const showFactAmount = showFact && category.amount > 0;
            const showGapAmount = showBudgets && gap > 0;
            if (!showFactAmount && !showGapAmount && !(showFact && !showBudgets)) return null;
            return (
              <li key={category.label} className="flex h-8 items-center gap-2">
                <span className="grid size-5 shrink-0 place-items-center overflow-hidden">
                  {iconSrc ? (
                    <Image
                      src={iconSrc}
                      alt=""
                      width={20}
                      height={20}
                      unoptimized
                      className="size-5 object-contain"
                    />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs leading-4 text-white/55">
                  {category.label}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {showFactAmount || (showFact && !showGapAmount) ? (
                    <span
                      className="text-sm font-medium leading-4 tabular-nums"
                      style={{ color: amountColor }}
                    >
                      {formatCashflowPart(category.amount, direction)}
                    </span>
                  ) : null}
                  {showGapAmount ? (
                    <span
                      key={`gap-${category.label}-${budgetPulse}`}
                      className="text-sm font-medium leading-4 tabular-nums onboarding-chip-in"
                      style={{ color: ORANGE }}
                    >
                      {formatCashflowPart(gap, direction)}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </article>
  );
}

const ANALYTICS_INSIGHT =
  "Интересно, в этом месяце вы потратили на такси на 23% больше, чем в предыдущем.";

function FinatikLabel() {
  return (
    <div className="flex items-center gap-2">
      <span
        className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <Image
          src={AI_ASSISTANT_ICON_PATH}
          alt=""
          width={22}
          height={22}
          unoptimized
          className="size-[22px] object-contain"
        />
      </span>
      <span className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        Финатик
      </span>
    </div>
  );
}

function AnalyticsStage() {
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState<"thinking" | "reply">(reducedMotion ? "reply" : "thinking");
  const [cycle, setCycle] = useState(0);
  const incomeTotal = DEMO_INCOME_CATEGORIES.reduce((sum, row) => sum + row.amount, 0);
  const expenseTotal = DEMO_EXPENSE_CATEGORIES.reduce((sum, row) => sum + row.amount, 0);
  const capitalGrowth = incomeTotal - expenseTotal;
  const capitalPositive = capitalGrowth >= 0;
  const month = currentMonthLabel();

  useEffect(() => {
    if (reducedMotion) return;
    setPhase("thinking");
    const timers = [
      window.setTimeout(() => setPhase("reply"), 2200),
      window.setTimeout(() => setCycle((value) => value + 1), 8500),
    ];
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [cycle, reducedMotion]);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex shrink-0 flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <Image
            src="/images/dashboard-widgets/cashflow.png"
            width={36}
            height={36}
            className="size-9 shrink-0"
            alt=""
            draggable={false}
            unoptimized
          />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold leading-5 tracking-[-0.2px] text-white/95">
              Доходы и расходы
            </h2>
            <p className="mt-0.5 truncate text-xs leading-4 text-white/55">
              За{" "}
              <span className="font-semibold" style={{ color: ACCENT }}>
                {month}
              </span>
            </p>
          </div>
        </div>
        <DemoCashflowCard direction="income" categories={DEMO_INCOME_CATEGORIES} />
        <DemoCashflowCard direction="expense" categories={DEMO_EXPENSE_CATEGORIES} />
        <div className="flex items-baseline justify-between gap-3 px-1 pt-1">
          <span className="text-base font-semibold leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
            Прирост капитала
          </span>
          <span
            className="shrink-0 text-[22px] font-semibold leading-6 tracking-[-0.3px] tabular-nums"
            style={{ color: capitalPositive ? GREEN : RED }}
          >
            {capitalPositive
              ? `+${formatDemoRub(capitalGrowth)}`
              : `−${formatDemoRub(Math.abs(capitalGrowth))}`}
          </span>
        </div>
      </div>
      <div
        key={cycle}
        className={cn(
          "mt-3 flex h-[9.5rem] w-full shrink-0 flex-col gap-2",
          phase === "reply" && !reducedMotion && "ai-chat-reply-enter"
        )}
      >
        <FinatikLabel />
        {phase === "thinking" ? <AiChatThinking lines={["Пишу сообщение…"]} /> : null}
        {phase === "reply" ? (
          <p className="text-sm leading-relaxed" style={{ color: ACTIVE_TEXT_DARK }}>
            {ANALYTICS_INSIGHT}
          </p>
        ) : null}
      </div>
    </div>
  );
}

const DEMO_TODAY_PAYMENT = {
  categoryIcon: "ЖКУ",
  categoryLabel: "ЖКУ",
  label: "Квартплата",
  amount: 8_000,
} as const;

const DEMO_OVERDUE_PAYMENT = {
  categoryIcon: "Домашний интернет",
  categoryLabel: "Домашний интернет",
  label: "Провайдер",
  amount: 890,
} as const;

const DEMO_PLANNED_CARD = {
  categoryIcon: "Зарплата",
  categoryLabel: "Зарплата",
  amount: `+${formatDemoRub(120_000)}`,
  merchant: "Работодатель",
  merchantIconSrc: counterpartyDefaultIconPath("LEGAL"),
  when: "Завтра",
  transactionType: "PLANNED" as const,
  direction: "INCOME" as const,
};

const PLANNED_INSIGHT =
  "Привет! На завтра у тебя запланировано получение зарплаты.";

function DemoPaymentRow({
  categoryIcon,
  categoryLabel,
  label,
  amount,
}: {
  categoryIcon: string;
  categoryLabel: string;
  label: string;
  amount: number;
}) {
  const iconSrc = categoryIconPath(categoryIcon, "png");
  return (
    <div className="flex items-center gap-2">
      <span className="grid size-5 shrink-0 place-items-center overflow-hidden">
        {iconSrc ? (
          <Image
            src={iconSrc}
            alt=""
            width={20}
            height={20}
            unoptimized
            className="size-5 object-contain"
          />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold leading-4 text-white/85">
          {categoryLabel}
        </span>
        <span className="block truncate text-xs leading-4 text-white/55">{label}</span>
      </span>
      <span className="shrink-0 text-sm font-medium leading-4 tabular-nums" style={{ color: RED }}>
        −{formatDemoRub(amount)}
      </span>
    </div>
  );
}

function DemoPaymentsPlate({
  kind,
  title,
  countLabel,
  children,
}: {
  kind: "today" | "overdue";
  title: string;
  countLabel: string;
  children: ReactNode;
}) {
  const headerClass = kind === "today" ? "asset-plan-nav-shimmer" : "asset-overdue-nav-shimmer";
  const bodyFill = kind === "today" ? ORANGE_FILL : OVERDUE_FILL;
  const headerIcon =
    kind === "today" ? transactionTypeIconPath("PLANNED") : "/images/assistant-prompts/scheduled.png";
  return (
    <article className="overflow-hidden rounded-[10px]">
      <div className={cn(headerClass, "flex items-center gap-2 px-4 py-2")}>
        <Image
          src={headerIcon}
          alt=""
          width={20}
          height={20}
          unoptimized
          className="size-5 shrink-0 object-contain"
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {title}
        </span>
        <span className="shrink-0 text-xs font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {countLabel}
        </span>
      </div>
      <div className="px-4 py-2.5" style={{ backgroundColor: bodyFill }}>
        {children}
      </div>
    </article>
  );
}

function PlannedPaymentsStage() {
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState<"thinking" | "reply">(reducedMotion ? "reply" : "thinking");
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    if (reducedMotion) return;
    setPhase("thinking");
    const timers = [
      window.setTimeout(() => setPhase("reply"), 2200),
      window.setTimeout(() => setCycle((value) => value + 1), 9000),
    ];
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [cycle, reducedMotion]);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex shrink-0 flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <Image
            src="/images/transaction-type/planned.png"
            width={36}
            height={36}
            className="size-9 shrink-0 object-contain"
            alt=""
            draggable={false}
            unoptimized
          />
          <h2 className="text-lg font-semibold leading-5 tracking-[-0.2px] text-white/95">Платежи</h2>
        </div>
        <DemoPaymentsPlate kind="today" title="На сегодня" countLabel="1 платёж">
          <DemoPaymentRow {...DEMO_TODAY_PAYMENT} />
        </DemoPaymentsPlate>
        <DemoPaymentsPlate kind="overdue" title="Просроченные" countLabel="1 платёж">
          <DemoPaymentRow {...DEMO_OVERDUE_PAYMENT} />
        </DemoPaymentsPlate>
      </div>
      <div
        key={cycle}
        className={cn(
          "mt-3 flex min-h-[14rem] w-full shrink-0 flex-col gap-2",
          phase === "reply" && !reducedMotion && "ai-chat-reply-enter"
        )}
      >
        <FinatikLabel />
        {phase === "thinking" ? <AiChatThinking lines={["Пишу сообщение…"]} /> : null}
        {phase === "reply" ? (
          <>
            <p className="text-sm leading-relaxed" style={{ color: ACTIVE_TEXT_DARK }}>
              {PLANNED_INSIGHT}
            </p>
            <DemoTransactionCard {...DEMO_PLANNED_CARD} />
          </>
        ) : null}
      </div>
    </div>
  );
}

const DEMO_BUDGETS = [
  {
    icon: "Пассивный доход",
    name: "Пассивный доход",
    periodLabel: "до конца месяца",
    spent: 20_000,
    limit: 30_000,
    isIncome: true,
  },
  {
    icon: "Продукты питания",
    name: "Продукты питания",
    periodLabel: "до конца месяца",
    spent: 40_000,
    limit: 45_000,
    isIncome: false,
  },
  {
    icon: "Такси",
    name: "Такси",
    periodLabel: "до конца месяца",
    spent: 6_500,
    limit: 5_000,
    isIncome: false,
  },
] as const;

function DemoBudgetRow({
  icon,
  name,
  periodLabel,
  spent,
  limit,
  isIncome,
}: {
  icon: string;
  name: string;
  periodLabel: string;
  spent: number;
  limit: number;
  isIncome: boolean;
}) {
  const iconSrc = categoryIconPath(icon, "png");
  const ratio = limit > 0 ? spent / limit : spent > 0 ? Number.POSITIVE_INFINITY : 0;
  const progressColor = getGoalProgressColor(Number.isFinite(ratio) ? ratio : 1, isIncome);
  return (
    <div className="flex items-center gap-2.5 py-1.5">
      <span className="grid size-6 shrink-0 place-items-center overflow-hidden">
        {iconSrc ? (
          <Image
            src={iconSrc}
            alt=""
            width={24}
            height={24}
            unoptimized
            className="size-6 object-contain"
          />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm leading-4 text-white/85">{name}</span>
        <span className="mt-0.5 block truncate text-xs leading-4 text-white/55">{periodLabel}</span>
      </span>
      <span className="flex w-[7.5rem] shrink-0 flex-col items-stretch gap-1">
        <span className="text-right text-sm font-medium leading-4 tabular-nums text-white/90">
          {formatDemoRub(spent)} / {formatDemoRub(limit)}
        </span>
        <GoalProgressBar
          progress={ratio}
          color={progressColor}
          showPercent={false}
          overageColor={isIncome ? GREEN_TRANSACTION : BURGUNDY}
          trackClassName="h-1.5"
        />
      </span>
    </div>
  );
}

const DEMO_BUDGET_INCOME: DemoCashflowCategory[] = [
  { icon: "Зарплата", label: "Зарплата", amount: 120_000 },
  ...DEMO_BUDGETS.filter((budget) => budget.isIncome).map((budget) => ({
    icon: budget.icon,
    label: budget.name,
    amount: budget.spent,
    budgetGap: Math.max(0, budget.limit - budget.spent),
  })),
];

const DEMO_BUDGET_EXPENSE: DemoCashflowCategory[] = [
  ...DEMO_BUDGETS.filter((budget) => !budget.isIncome).map((budget) => ({
    icon: budget.icon,
    label: budget.name,
    amount: budget.spent,
    budgetGap: Math.max(0, budget.limit - budget.spent),
  })),
  { icon: "Прочие расходы", label: "Прочие расходы", amount: 80_000 },
];

function BudgetsStage() {
  const [showBudgets, setShowBudgets] = useState(false);
  const [budgetPulse, setBudgetPulse] = useState(0);
  const incomeFact = DEMO_BUDGET_INCOME.reduce((sum, row) => sum + row.amount, 0);
  const incomeBudgetGap = DEMO_BUDGET_INCOME.reduce((sum, row) => sum + (row.budgetGap ?? 0), 0);
  const expenseFact = DEMO_BUDGET_EXPENSE.reduce((sum, row) => sum + row.amount, 0);
  const expenseBudgetGap = DEMO_BUDGET_EXPENSE.reduce((sum, row) => sum + (row.budgetGap ?? 0), 0);
  const visibleIncome = incomeFact + (showBudgets ? incomeBudgetGap : 0);
  const visibleExpense = expenseFact + (showBudgets ? expenseBudgetGap : 0);
  const capitalValue = visibleIncome - visibleExpense;
  const capitalPositive = capitalValue >= 0;
  const month = currentMonthLabel();
  const layerLabel = showBudgets ? "Факт + план" : "Факт";

  useEffect(() => {
    setShowBudgets(false);
    setBudgetPulse(0);
    const firstTimer = window.setTimeout(() => {
      setShowBudgets(true);
      setBudgetPulse((value) => value + 1);
    }, 1100);
    const loopTimer = window.setInterval(() => {
      setShowBudgets((value) => !value);
      setBudgetPulse((value) => value + 1);
    }, 2400);
    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(loopTimer);
    };
  }, []);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex shrink-0 flex-col gap-2">
        <div className="flex items-center gap-2">
          <Image
            src="/images/dashboard-widgets/goals.png"
            width={36}
            height={36}
            className="size-9 shrink-0"
            alt=""
            draggable={false}
            unoptimized
          />
          <h2 className="text-lg font-semibold leading-5 tracking-[-0.2px] text-white/95">Бюджеты</h2>
        </div>
        <div className="flex flex-col">
          {DEMO_BUDGETS.map((budget) => (
            <DemoBudgetRow key={budget.name} {...budget} />
          ))}
        </div>
      </div>
      <div className="mt-5 flex shrink-0 flex-col gap-2">
        <div className="flex items-center gap-2">
          <Image
            src="/images/dashboard-widgets/cashflow.png"
            width={36}
            height={36}
            className="size-9 shrink-0"
            alt=""
            draggable={false}
            unoptimized
          />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold leading-5 tracking-[-0.2px] text-white/95">
              Доходы и расходы
            </h2>
            <p className="mt-0.5 truncate text-xs leading-4 text-white/55">
              За{" "}
              <span className="font-semibold" style={{ color: ACCENT }}>
                {month}
              </span>
            </p>
          </div>
          <span
            key={`layer-${budgetPulse}-${layerLabel}`}
            className="shrink-0 text-sm font-semibold leading-4 onboarding-chip-in"
            style={{ color: showBudgets ? ORANGE : ACTIVE_TEXT_DARK }}
          >
            {layerLabel}
          </span>
        </div>
        <DemoCashflowCard
          direction="income"
          categories={DEMO_BUDGET_INCOME}
          showFact
          showBudgets={showBudgets}
          budgetPulse={budgetPulse}
        />
        <DemoCashflowCard
          direction="expense"
          categories={DEMO_BUDGET_EXPENSE}
          showFact
          showBudgets={showBudgets}
          budgetPulse={budgetPulse}
        />
        <div className="flex items-baseline justify-between gap-3 px-1 pt-1">
          <span className="text-base font-semibold leading-5" style={{ color: ACTIVE_TEXT_DARK }}>
            Прирост капитала
          </span>
          <span
            key={`capital-${budgetPulse}-${capitalValue}`}
            className="shrink-0 text-[22px] font-semibold leading-6 tracking-[-0.3px] tabular-nums onboarding-chip-in"
            style={{ color: capitalPositive ? GREEN : RED }}
          >
            {capitalPositive
              ? `+${formatDemoRub(capitalValue)}`
              : `−${formatDemoRub(Math.abs(capitalValue))}`}
          </span>
        </div>
      </div>
    </div>
  );
}

function AdviceDemoStage() {
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState<"start" | "user" | "thinking" | "reply">(
    reducedMotion ? "reply" : "start"
  );
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    if (reducedMotion) return;
    setPhase("start");
    const timers = [
      window.setTimeout(() => setPhase("user"), 80),
      window.setTimeout(() => setPhase("thinking"), 900),
      window.setTimeout(() => setPhase("reply"), 2800),
      window.setTimeout(() => setCycle((value) => value + 1), 9000),
    ];
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [cycle, reducedMotion]);

  return (
    <div className="flex min-h-[16rem] flex-col gap-3" key={cycle}>
      {phase === "user" || phase === "thinking" || phase === "reply" ? (
        <div className={cn("flex w-full flex-col items-end", !reducedMotion && "ai-chat-user-enter")}>
          <div
            className="max-w-[min(92%,20rem)] rounded-[9px] px-[15px] py-[10px] text-left text-base font-normal leading-relaxed text-white"
            style={{ backgroundColor: ACCENT }}
          >
            Я хочу купить себе новый телефон за 100&nbsp;000 рублей.
          </div>
        </div>
      ) : null}
      {phase === "thinking" || phase === "reply" ? (
        <div
          className={cn(
            "flex w-full min-w-0 flex-col gap-2",
            phase === "reply" && !reducedMotion && "ai-chat-reply-enter"
          )}
        >
          <FinatikLabel />
          {phase === "thinking" ? <AiChatThinking /> : null}
          {phase === "reply" ? (
            <p className="text-base leading-relaxed" style={{ color: ACTIVE_TEXT_DARK }}>
              ⚠️ Этот расход отсутствует в твоих планах и бюджетах. Если ты совершишь эту
              покупку, то тебе придётся копить на отпуск мечты 🏝 на три месяца дольше, чем
              сейчас это запланировано.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function FinaleStage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-6">
      <span
        className="flex size-28 items-center justify-center overflow-hidden rounded-full"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <Image
          src={AI_ASSISTANT_ICON_PATH}
          alt=""
          width={96}
          height={96}
          unoptimized
          priority
          className="size-24 object-contain"
        />
      </span>
    </div>
  );
}

const STEPS: { title: string; body: string; stage: ReactNode; stageAbove?: boolean }[] = [
  {
    title: "Финатик",
    body: "Ваш личный\nИИ-ассистент по финансам",
    stage: null,
  },
  {
    title: "Всё вместе.",
    body: "Финатик поможет вам увидеть свой реальный капитал и его динамику",
    stage: null,
    stageAbove: true,
  },
  {
    title: "Учёт без мучений",
    body: "Скажите ассистенту или пришлите скриншот из банка, чтобы добавить операции. Также он может сам следить за вашими чеками и добавлять их.",
    stage: <ChatDemoStage />,
    stageAbove: true,
  },
  {
    title: "Всё как на ладони",
    body: "Анализируйте вместе с Финатиком ваши доходы и расходы",
    stage: <AnalyticsStage />,
    stageAbove: true,
  },
  {
    title: "Не забудете заплатить",
    body: "Финатик напомнит о регулярных платежах или поступлениях и учтет их при планировании ваших доходов и расходов.",
    stage: <PlannedPaymentsStage />,
    stageAbove: true,
  },
  {
    title: "Прозрачное планирование",
    body: "Ставьте себе цели по доходам и расходам и управляйте приростом своего капитала.",
    stage: null,
    stageAbove: true,
  },
  {
    title: "Советуйтесь с Финатиком",
    body: "Хотите совершить покупку? Спросите у Финатика, как это отразится на ваших планах.",
    stage: <AdviceDemoStage />,
    stageAbove: true,
  },
  {
    title: "И множество другого интересного",
    body: "Преднастроенные категории и контрагенты — и свои тоже можно добавить. Персональные планы. Анализ выполнения планов. И многое другое.",
    stage: <FinaleStage />,
    stageAbove: true,
  },
];

export function FirstLoadOnboarding() {
  const router = useRouter();
  const { setAccountingStartDate, setPendingDateConfirmation } = useAccountingStart();
  const [step, setStep] = useState(0);
  const [mounted, setMounted] = useState(false);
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
    setMounted(true);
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
          openAssistantWithHandoff(router, { prompt: ASSISTANT_OPENING, autoSend: true });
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
