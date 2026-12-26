"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { ArrowUp } from "lucide-react";
import { AiChatThinking } from "@/components/ai-chat-thinking";
import { CardIcon } from "@/components/card-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { NetWorthDynamicsRow } from "@/components/net-worth-dynamics-chip";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  BURGUNDY,
  GREEN,
  GREEN_TRANSACTION,
  MODAL_BG,
  ORANGE,
  ORANGE_FILL,
  OVERDUE_FILL,
  PLACEHOLDER_COLOR_DARK,
  RED,
  TX_HEADER_EXPENSE_BG,
  TX_HEADER_INCOME_BG,
} from "@/lib/colors";
import { fetchFxRates } from "@/lib/api";
import { getGoalProgressColor } from "@/lib/goal-progress-color";
import {
  ASSET_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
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
import { cn } from "@/lib/utils";

// Shared examples are presentation only. Account setup and API calls live in FirstLoadOnboarding.
export const onboardingCopy = {
  intro: {
    title: "Финатик",
    body: "Ваш личный\nИИ-ассистент по финансам",
  },
  capital: {
    title: "Всё вместе.",
    body: "Финатик поможет вам увидеть свой реальный капитал и его динамику",
  },
  currency: {
    title: "Все цифры - в любой валюте",
    body: "Переключение между валютами и пересчет - на лету",
  },
  accounting: {
    title: "Учёт без мучений",
    body: "Скажите ассистенту или пришлите скриншот из банка, чтобы добавить операции.",
    receipts: "Также он может сам следить за вашими чеками и добавлять их.",
  },
  analytics: {
    title: "Всё как на ладони",
    body: "Анализируйте вместе с Финатиком ваши доходы и расходы",
  },
  payments: {
    title: "Не забудете заплатить",
    body: "Финатик напомнит о регулярных платежах или поступлениях и учтет их при планировании ваших доходов и расходов.",
  },
  budgets: {
    title: "Прозрачное планирование",
    body: "Ставьте себе цели по доходам и расходам и управляйте приростом своего капитала.",
  },
  advice: {
    title: "Советуйтесь с Финатиком",
    body: "Хотите совершить покупку? Спросите у Финатика, как это отразится на ваших планах.",
  },
  finale: {
    title: "И множество другого интересного",
    body: "Преднастроенные категории и контрагенты — и свои тоже можно добавить. Персональные планы. Анализ выполнения планов. И многое другое.",
  },
} as const;

function formatDemoRub(value: number) {
  return Math.round(value).toLocaleString("ru-RU").replace(/\u00A0/g, " ");
}

function currentMonthLabel() {
  return new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
  }).format(new Date());
}

function formatCapitalAmount(value: number) {
  const absolute = Math.abs(Math.round(value));
  const formatted = absolute.toLocaleString("ru-RU").replace(/\u00A0/g, " ");
  return value < 0 ? `−${formatted}` : formatted;
}

function CapitalGrowthRow({
  value,
  valueKey,
  className,
}: {
  value: number;
  valueKey?: string;
  className?: string;
}) {
  const positive = value >= 0;
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-[10px] border border-white/10 px-4 py-3",
        className
      )}
      style={{ backgroundColor: MODAL_BG }}
    >
      <span
        className="onboarding-capital-growth-label text-base font-semibold leading-5"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        Прирост капитала
      </span>
      <span
        key={valueKey}
        className={cn(
          "onboarding-capital-growth-value shrink-0 text-[22px] font-semibold leading-6 tracking-[-0.3px] tabular-nums",
          valueKey && "onboarding-chip-in"
        )}
        style={{ color: positive ? GREEN : RED }}
      >
        {positive ? `+${formatDemoRub(value)}` : `−${formatDemoRub(Math.abs(value))}`}
      </span>
    </div>
  );
}

export const CAPITAL_ITEMS = [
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
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const monthStartKey = `${year}-${month}-01`;
  const yearStartKey = `${year}-01-01`;
  return (
    <div className="onboarding-capital-summary flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Image
          src="/images/dashboard-widgets/net-worth.png"
          alt=""
          width={44}
          height={44}
          unoptimized
          className="size-11 shrink-0 object-contain"
        />
        <div
          className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px]"
          style={{ color: "rgba(255,255,255,0.95)" }}
        >
          Чистый капитал
        </div>
      </div>
      <div
        className="rounded-lg px-3 py-3.5 sm:px-4"
        style={{ backgroundColor: "#4B4197" }}
      >
        <NetWorthDynamicsRow
          className="gap-2"
          summary={`${formatCapitalAmount(amount)} ₽`}
          summaryClassName="truncate text-[28px] font-semibold leading-8 tracking-[-0.6px] tabular-nums"
          summaryStyle={{ color: "rgba(255,255,255,0.85)" }}
          metrics={
            showDynamics
              ? [
                  {
                    label: "Изменение чистых активов с начала месяца",
                    sinceKey: monthStartKey,
                    percent: 5,
                  },
                  {
                    label: "Изменение чистых активов с начала года",
                    sinceKey: yearStartKey,
                    percent: 18,
                  },
                ]
              : []
          }
          groupAriaLabel="Динамика чистых активов"
          chipClassName="onboarding-chip-in"
        />
      </div>
    </div>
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

export const CAPITAL_ACTIONS = [
  "Добавить средства на счетах",
  "Добавить имущество",
  "Добавить обязательства",
] as const;

export function CapitalStage({ revealedCount }: { revealedCount: number }) {
  const targetAmount = CAPITAL_ITEMS.slice(0, revealedCount).reduce((sum, item) => sum + item.amount, 0);
  const [displayAmount, setDisplayAmount] = useState(targetAmount);
  const amountRef = useRef(targetAmount);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = amountRef.current;
    const to = targetAmount;

    if (reduced || from === to) {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      amountRef.current = to;
      rafRef.current = window.requestAnimationFrame(() => setDisplayAmount(to));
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
    <div className="onboarding-capital-stage flex flex-col gap-4">
      {assetItems.length > 0 || liabilityItems.length > 0 ? (
        <div className="onboarding-capital-groups flex flex-col gap-4">
          {assetItems.length > 0 ? (
            <CapitalGroup title="Активы">
              {assetItems.map((item) => (
                <CapitalCard
                  key={item.id}
                  iconSrc={item.iconSrc}
                  title={item.title}
                  amount={formatCapitalAmount(item.amount)}
                  tone={item.tone}
                  entering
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
                  entering
                />
              ))}
            </CapitalGroup>
          ) : null}
        </div>
      ) : null}
      <NetCapitalCard amount={displayAmount} showDynamics={showDynamics} />
    </div>
  );
}

const CURRENCY_STAGE_CODES = ["RUB", "USD", "EUR", "CNY"] as const;
type CurrencyStageCode = (typeof CURRENCY_STAGE_CODES)[number];

/** Резервные курсы (RUB за 1 единицу валюты), если API курсов недоступен. */
const FALLBACK_CURRENCY_STAGE_RATES: Record<CurrencyStageCode, number> = {
  RUB: 1,
  USD: 92,
  EUR: 101,
  CNY: 12.8,
};

function formatDemoNumber(value: number) {
  const absolute = Math.abs(Math.round(value));
  const formatted = absolute.toLocaleString("ru-RU").replace(/\u00A0/g, " ");
  return value < 0 ? `−${formatted}` : formatted;
}

function formatConvertedAmount(amountRub: number, rate: number) {
  return formatDemoNumber(amountRub / rate);
}

const CURRENCY_STAGE_ITEMS = [
  {
    id: "card",
    title: "Дебетовая карта",
    iconSrc: assetIconPath("bank_card", "png", "DEBIT") ?? "",
    nativeCurrency: "RUB",
    nativeAmount: 120_000,
    tone: "asset" as const,
  },
  {
    id: "wallet",
    title: "Кошелек",
    iconSrc: assetIconPath("cash", "png") ?? "",
    nativeCurrency: "USD",
    nativeAmount: 5_000,
    tone: "asset" as const,
  },
  {
    id: "apartment",
    title: "Квартира",
    iconSrc: assetIconPath("real_estate", "png") ?? "",
    nativeCurrency: "RUB",
    nativeAmount: 5_000_000,
    tone: "asset" as const,
  },
  {
    id: "mortgage",
    title: "Ипотека",
    iconSrc: assetIconPath("mortgage", "png") ?? "",
    nativeCurrency: "RUB",
    nativeAmount: -1_200_000,
    tone: "liability" as const,
  },
] as const;

export function CurrencyStage({
  autoPlay = false,
}: {
  /** Автоматически перебирать валюты, пока пользователь не выбрал свою. */
  autoPlay?: boolean;
}) {
  const [selected, setSelected] = useState<CurrencyStageCode>("RUB");
  const [userPicked, setUserPicked] = useState(false);
  const [rates, setRates] = useState<Record<CurrencyStageCode, number>>(
    FALLBACK_CURRENCY_STAGE_RATES
  );
  const [displayRate, setDisplayRate] = useState(1);
  const displayRateRef = useRef(1);
  const targetRate = rates[selected];
  const itemAmountsRub = CURRENCY_STAGE_ITEMS.map(
    (item) => item.nativeAmount * rates[item.nativeCurrency]
  );
  const netCapitalRub = itemAmountsRub.reduce((sum, value) => sum + value, 0);

  useEffect(() => {
    let active = true;
    fetchFxRates()
      .then((list) => {
        if (!active) return;
        const next = { ...FALLBACK_CURRENCY_STAGE_RATES };
        for (const code of CURRENCY_STAGE_CODES) {
          const found = list.find(
            (row) => row.char_code.toUpperCase() === code
          );
          if (found && Number.isFinite(found.rate) && found.rate > 0) {
            next[code] = found.rate;
          }
        }
        setRates(next);
      })
      .catch(() => {
        // Если API курсов недоступен, остаются резервные значения.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!autoPlay || userPicked) return;
    const timer = window.setInterval(() => {
      setSelected((prev) => {
        const index = CURRENCY_STAGE_CODES.indexOf(prev);
        return CURRENCY_STAGE_CODES[(index + 1) % CURRENCY_STAGE_CODES.length];
      });
    }, 2800);
    return () => window.clearInterval(timer);
  }, [autoPlay, userPicked]);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = displayRateRef.current;
    const to = targetRate;
    if (reduced || from === to) {
      displayRateRef.current = to;
      setDisplayRate(to);
      return;
    }
    let raf = 0;
    const started = performance.now();
    const durationMs = 520;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const next = from + (to - from) * eased;
      displayRateRef.current = next;
      setDisplayRate(next);
      if (progress < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        displayRateRef.current = to;
        setDisplayRate(to);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [targetRate]);

  const pickCurrency = (code: CurrencyStageCode) => {
    setUserPicked(true);
    setSelected(code);
  };

  return (
    <div className="onboarding-currency-stage flex flex-col gap-3">
      <div className="mb-1 flex flex-col items-center gap-2">
        <span className="text-sm font-medium leading-4 text-white/75">
          Выберите валюту
        </span>
        <div
          className="flex flex-wrap items-center justify-center gap-3"
          role="group"
          aria-label="Выберите валюту"
        >
          {CURRENCY_STAGE_CODES.map((code) => {
            const active = selected === code;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                aria-label={`Показать суммы в ${code}`}
                onClick={() => pickCurrency(code)}
                className={cn(
                  "cursor-pointer rounded-[10px] transition-all duration-200 active:scale-95",
                  active
                    ? "opacity-100"
                    : "opacity-50 hover:-translate-y-0.5 hover:opacity-85"
                )}
              >
                <CurrencyChip
                  code={code}
                  className="h-12 min-w-[76px] rounded-[9px] px-4 text-base font-semibold"
                />
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-3.5 sm:px-4"
        style={{ backgroundColor: "#4B4197" }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Image
            src="/images/dashboard-widgets/net-worth.png"
            alt=""
            width={36}
            height={36}
            unoptimized
            className="size-9 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <div
              className="text-lg font-semibold leading-5 tracking-[-0.2px]"
              style={{ color: "rgba(255,255,255,0.95)" }}
            >
              Чистый капитал
            </div>
            <div className="mt-0.5 text-xs leading-4 text-white/55">
              Итого в {selected}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <span
            key={selected}
            className="onboarding-chip-in text-[28px] font-semibold leading-8 tracking-[-0.6px] tabular-nums"
            style={{ color: "rgba(255,255,255,0.9)" }}
          >
            {formatConvertedAmount(netCapitalRub, displayRate)}
          </span>
          <CurrencyChip code={selected} />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {CURRENCY_STAGE_ITEMS.map((item, index) => {
          const nativeAmountColor =
            item.tone === "liability" ? RED : ACTIVE_TEXT_DARK;
          const showConversion =
            item.nativeCurrency.toUpperCase() !== selected;
          const itemAmountRub = itemAmountsRub[index];
          return (
            <div
              key={item.id}
              className="rounded-[10px] p-4"
              style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center">
                  <CardIcon
                    src={item.iconSrc}
                    alt=""
                    size={48}
                    shadow={false}
                    objectFit="contain"
                    fallbackIconColor={ACCENT}
                  />
                </div>
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <div className="flex min-h-12 min-w-0 flex-1 flex-col justify-center gap-0.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="text-[24px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                        style={{ color: nativeAmountColor }}
                      >
                        {formatDemoNumber(item.nativeAmount)}
                      </span>
                      <CurrencyChip
                        code={item.nativeCurrency}
                        className="w-11 shrink-0 px-0"
                      />
                    </div>
                    <span
                      className="text-base font-normal leading-5"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      {item.title}
                    </span>
                  </div>
                  {showConversion ? (
                    <div className="flex shrink-0 flex-col items-end gap-1 self-start">
                      <span
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 py-1 text-[20px] font-medium leading-6 tabular-nums"
                        style={{
                          backgroundColor: "rgba(255,255,255,0.06)",
                          color: PLACEHOLDER_COLOR_DARK,
                        }}
                      >
                        <span style={{ opacity: 0.65 }}>
                          {formatConvertedAmount(itemAmountRub, displayRate)}
                        </span>
                        <CurrencyChip
                          code={selected}
                          className="w-11 shrink-0 px-0"
                        />
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>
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
    userText: "Я только что купил кофе с круассаном в моей любимой кофейне за 450 руб. с карты",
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


type Playback = "loop" | "once" | "static";
type DemoProps = { playback?: Playback };
type Timing = { user: boolean; reply: number; cycle: number };

// The onboarding loops while a slide is open. The public page plays once, on scroll.
function useDemoPlayback(playback: Playback, timing: Timing, alternate?: Timing) {
  const reducedMotion = playback === "static" ||
    (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [cycle, setCycle] = useState(0);
  const { user, reply, cycle: duration } = alternate && cycle % 2 ? alternate : timing;
  const [phase, setPhase] = useState<"start" | "user" | "thinking" | "reply">("start");
  useEffect(() => {
    if (reducedMotion) return;
    const timers = [
      window.setTimeout(() => setPhase("thinking"), user ? 900 : 80),
      window.setTimeout(() => setPhase("reply"), reply),
    ];
    if (user) timers.push(window.setTimeout(() => setPhase("user"), 80));
    if (playback === "loop") {
      timers.push(window.setTimeout(() => {
        setPhase("start");
        setCycle(value => value + 1);
      }, duration));
    }
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [cycle, duration, playback, reducedMotion, reply, user]);
  return { phase: reducedMotion ? "reply" : !user && phase === "start" ? "thinking" : phase, cycle, reducedMotion };
}

const UPLOADED_RECEIPT = {
  ...CHAT_DEMO_SCENES[1],
  kind: "chat",
  userText: "Вот чек из супермаркета. Добавь покупку продуктов.",
  replyText: "Добавил покупку на 1 280 ₽ в категорию «Продукты питания».",
} as const;

export function ChatDemoStage({ playback = "loop", example }: DemoProps & {
  example?: "coffee" | "upload";
}) {
  const { phase, cycle, reducedMotion } = useDemoPlayback(playback, {
    user: true, reply: 3000, cycle: 9500,
  }, example ? undefined : { user: false, reply: 2200, cycle: 9000 });
  const scene = example === "upload" ? UPLOADED_RECEIPT : example === "coffee"
    ? CHAT_DEMO_SCENES[0] : CHAT_DEMO_SCENES[cycle % CHAT_DEMO_SCENES.length];

  return (
    <div className="onboarding-chat-stage flex min-h-[22rem] flex-col gap-3" key={scene.id}>
      {scene.kind === "chat" && phase !== "start" ? (
        <div className={cn("flex w-full flex-col items-end", !reducedMotion && "ai-chat-user-enter")}>
          <div
            className="onboarding-chat-bubble max-w-[min(92%,20rem)] rounded-[9px] px-[15px] py-[10px] text-left text-base font-normal leading-relaxed text-white"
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
  className,
}: {
  direction: "income" | "expense";
  categories: readonly DemoCashflowCategory[];
  showFact?: boolean;
  showBudgets?: boolean;
  budgetPulse?: number;
  className?: string;
}) {
  const isIncome = direction === "income";
  const amountColor = isIncome ? GREEN : RED;
  const headerBg = isIncome ? TX_HEADER_INCOME_BG : TX_HEADER_EXPENSE_BG;
  const factTotal = categories.reduce((sum, row) => sum + row.amount, 0);
  const budgetTotal = categories.reduce((sum, row) => sum + (row.budgetGap ?? 0), 0);
  const showFactTotal = showFact && factTotal > 0;
  const showBudgetTotal = showBudgets && budgetTotal > 0;
  return (
    <article className={cn("overflow-hidden rounded-[10px]", className)}>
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

export function AnalyticsStage({ playback = "loop" }: DemoProps) {
  const { phase, cycle, reducedMotion } = useDemoPlayback(playback, {
    user: false, reply: 2200, cycle: 8500,
  });
  const incomeTotal = DEMO_INCOME_CATEGORIES.reduce((sum, row) => sum + row.amount, 0);
  const expenseTotal = DEMO_EXPENSE_CATEGORIES.reduce((sum, row) => sum + row.amount, 0);
  const capitalGrowth = incomeTotal - expenseTotal;
  const month = currentMonthLabel();

  return (
    <div className="onboarding-analytics-stage flex flex-col gap-2.5">
      <div className="onboarding-analytics-main flex shrink-0 flex-col gap-2.5">
        <div className="onboarding-analytics-header flex items-center gap-2">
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
        <DemoCashflowCard
          className="onboarding-analytics-card"
          direction="income"
          categories={DEMO_INCOME_CATEGORIES}
        />
        <DemoCashflowCard
          className="onboarding-analytics-card"
          direction="expense"
          categories={DEMO_EXPENSE_CATEGORIES}
        />
        <CapitalGrowthRow className="onboarding-analytics-total" value={capitalGrowth} />
      </div>
      <div
        key={cycle}
        className={cn(
          "onboarding-analytics-insight mt-3 flex h-[9.5rem] w-full shrink-0 flex-col gap-2",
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
  className,
}: {
  kind: "today" | "overdue";
  title: string;
  countLabel: string;
  children: ReactNode;
  className?: string;
}) {
  const headerClass = kind === "today" ? "asset-plan-nav-shimmer" : "asset-overdue-nav-shimmer";
  const bodyFill = kind === "today" ? ORANGE_FILL : OVERDUE_FILL;
  const headerIcon =
    kind === "today" ? transactionTypeIconPath("PLANNED") : "/images/assistant-prompts/scheduled.png";
  return (
    <article className={cn("overflow-hidden rounded-[10px]", className)}>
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

export function PlannedPaymentsStage({ playback = "loop" }: DemoProps) {
  const { phase, cycle, reducedMotion } = useDemoPlayback(playback, {
    user: false, reply: 2200, cycle: 9000,
  });

  return (
    <div className="onboarding-payments-stage flex flex-col gap-2.5">
      <div className="onboarding-payments-main flex shrink-0 flex-col gap-2.5">
        <div className="onboarding-payments-header flex items-center gap-2">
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
        <DemoPaymentsPlate
          className="onboarding-payments-plate"
          kind="today"
          title="На сегодня"
          countLabel="1 платёж"
        >
          <DemoPaymentRow {...DEMO_TODAY_PAYMENT} />
        </DemoPaymentsPlate>
        <DemoPaymentsPlate
          className="onboarding-payments-plate"
          kind="overdue"
          title="Просроченные"
          countLabel="1 платёж"
        >
          <DemoPaymentRow {...DEMO_OVERDUE_PAYMENT} />
        </DemoPaymentsPlate>
      </div>
      <div
        key={cycle}
        className={cn(
          "onboarding-payments-insight mt-3 flex min-h-[14rem] w-full shrink-0 flex-col gap-2",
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

export function BudgetsStage({ includePlans }: { includePlans?: boolean }) {
  const [autoPlans, setAutoPlans] = useState(false);
  const showBudgets = includePlans ?? autoPlans;
  const [budgetPulse, setBudgetPulse] = useState(0);
  const incomeFact = DEMO_BUDGET_INCOME.reduce((sum, row) => sum + row.amount, 0);
  const incomeBudgetGap = DEMO_BUDGET_INCOME.reduce((sum, row) => sum + (row.budgetGap ?? 0), 0);
  const expenseFact = DEMO_BUDGET_EXPENSE.reduce((sum, row) => sum + row.amount, 0);
  const expenseBudgetGap = DEMO_BUDGET_EXPENSE.reduce((sum, row) => sum + (row.budgetGap ?? 0), 0);
  const visibleIncome = incomeFact + (showBudgets ? incomeBudgetGap : 0);
  const visibleExpense = expenseFact + (showBudgets ? expenseBudgetGap : 0);
  const capitalValue = visibleIncome - visibleExpense;
  const month = currentMonthLabel();
  const layerLabel = showBudgets ? "Факт + план" : "Факт";

  useEffect(() => {
    if (includePlans !== undefined) return;
    const firstTimer = window.setTimeout(() => {
      setAutoPlans(true);
      setBudgetPulse((value) => value + 1);
    }, 1100);
    const loopTimer = window.setInterval(() => {
      setAutoPlans((value) => !value);
      setBudgetPulse((value) => value + 1);
    }, 2400);
    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(loopTimer);
    };
  }, [includePlans]);

  return (
    <div className="onboarding-budgets-stage flex flex-col gap-2.5">
      <div className="onboarding-budgets-list flex shrink-0 flex-col gap-2">
        <div className="onboarding-budgets-list-header flex items-center gap-2">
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
      <div className="onboarding-budgets-cashflow mt-8 flex shrink-0 flex-col gap-2">
        <div className="onboarding-budgets-cashflow-header flex items-center gap-2">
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
          className="onboarding-budgets-income"
          direction="income"
          categories={DEMO_BUDGET_INCOME}
          showFact
          showBudgets={showBudgets}
          budgetPulse={budgetPulse}
        />
        <DemoCashflowCard
          className="onboarding-budgets-expense"
          direction="expense"
          categories={DEMO_BUDGET_EXPENSE}
          showFact
          showBudgets={showBudgets}
          budgetPulse={budgetPulse}
        />
        <CapitalGrowthRow
          className="onboarding-budgets-total"
          value={capitalValue}
          valueKey={`capital-${budgetPulse}-${capitalValue}`}
        />
      </div>
    </div>
  );
}

export const MONTHLY_TRAVEL_SAVINGS = 40_000;

export function AdviceDemoStage({ playback = "loop", price = 100_000 }: DemoProps & { price?: number }) {
  const { phase, cycle, reducedMotion } = useDemoPlayback(playback, {
    user: true, reply: 2800, cycle: 9000,
  });
  const delay = Math.ceil(price / MONTHLY_TRAVEL_SAVINGS);
  const months = ["", "один месяц", "два месяца", "три месяца"][delay] ?? (delay + " мес.");

  return (
    <div className="onboarding-advice-stage flex min-h-[16rem] flex-col gap-3" key={cycle}>
      {phase !== "start" ? (
        <div className={cn("flex w-full flex-col items-end", !reducedMotion && "ai-chat-user-enter")}>
          <div
            className="onboarding-chat-bubble max-w-[min(92%,20rem)] rounded-[9px] px-[15px] py-[10px] text-left text-base font-normal leading-relaxed text-white"
            style={{ backgroundColor: ACCENT }}
          >
            Я хочу купить себе новый телефон за {price.toLocaleString("ru-RU")}&nbsp;рублей.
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
              покупку, то тебе придётся копить на отпуск мечты 🏝 на {months} дольше, чем
              сейчас это запланировано.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function FinaleStage() {
  return (
    <div className="onboarding-finale flex flex-1 flex-col items-center justify-center py-6">
      <Image
        src={AI_ASSISTANT_ICON_PATH}
        alt=""
        width={96}
        height={96}
        unoptimized
        priority
        className="onboarding-finale-icon size-24 object-contain"
      />
    </div>
  );
}
