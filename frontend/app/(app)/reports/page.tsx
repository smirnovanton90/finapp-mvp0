"use client";

import { useId } from "react";
import Link from "next/link";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import {
  REPORT_CONTENT_WIDTH_CLASS,
  ReportIconBadge,
  ReportScrollArea,
} from "@/components/reports/report-ui";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import {
  ASSET_SECTION_GRADIENT,
  INCOME_SECTION_GRADIENT,
  LIABILITY_SECTION_GRADIENT,
} from "@/lib/gradients";
import type { ReportId } from "@/lib/report-registry";
import { cn } from "@/lib/utils";

type ReportListItem = {
  id: ReportId;
  href: string;
  title: string;
  description: string;
};

const REPORTS: ReportListItem[] = [
  {
    id: "monthly-summary",
    href: "/reports/monthly-summary",
    title: "Итоги месяца",
    description:
      "Доходы, расходы, сбережения, капитал и бюджеты за месяц — коротко и по шагам",
  },
  {
    id: "assets-dynamics",
    href: "/reports/assets-dynamics",
    title: "Динамика капитала",
    description:
      "Отслеживайте изменение вашего капитала, стоимости активов, динамику долгов",
  },
  {
    id: "capital-structure",
    href: "/reports/capital-structure",
    title: "Структура капитала",
    description:
      "Активы и обязательства по видам на выбранную дату: доли и чистый капитал",
  },
  {
    id: "capital-change-factors",
    href: "/reports/capital-change-factors",
    title: "Факторы изменения капитала",
    description:
      "Каскадная диаграмма: что изменило капитал между двумя датами и за счёт каких объектов",
  },
  {
    id: "income-expense-structure",
    href: "/reports/income-expense-structure",
    title: "Структура доходов и расходов",
    description:
      "Доходы и расходы по категориям за выбранный период: доли, подкатегории и операции",
  },
  {
    id: "cashflow-sankey",
    href: "/reports/cashflow-sankey",
    title: "Структура денежных потоков",
    description:
      "Фактическое движение денег за период: источники доходов, общий поток, расходы и остаток",
  },
  {
    id: "income-expense-by-period",
    href: "/reports/income-expense-by-period",
    title: "Доходы и расходы по периодам",
    description:
      "Динамика доходов, расходов и остатка с детализацией по категориям, контрагентам и счетам",
  },
  {
    id: "plan-fact",
    href: "/reports/plan-fact",
    title: "План-факт анализ",
    description:
      "Анализ выполнения запланированных доходов и расходов за нужный период",
  },
  {
    id: "counterparty-settlements",
    href: "/reports/counterparty-settlements",
    title: "Расчёты с контрагентом",
    description:
      "Отслеживайте полную историю расчётов с вашими контрагентами",
  },
];

const REPORT_SECTIONS: {
  id: string;
  title: string;
  reportIds: ReportId[];
}[] = [
  {
    id: "capital",
    title: "Капитал",
    reportIds: [
      "assets-dynamics",
      "capital-structure",
      "capital-change-factors",
    ],
  },
  {
    id: "income-expense",
    title: "Доходы и расходы",
    reportIds: [
      "income-expense-structure",
      "cashflow-sankey",
      "income-expense-by-period",
    ],
  },
  {
    id: "planning",
    title: "Планирование",
    reportIds: ["plan-fact"],
  },
  {
    id: "other",
    title: "Прочее",
    reportIds: ["counterparty-settlements"],
  },
];

const ASSETS_SERIES_COLOR = "#4FA8DC";
const LIABILITIES_SERIES_COLOR = "#C95B7E";
const NET_SERIES_COLOR = "#A79AFF";

function buildLine(points: [number, number][]): string {
  return points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`)
    .join(" ");
}

function buildArea(points: [number, number][], baseline: number): string {
  const line = buildLine(points);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${line} L ${last[0]} ${baseline} L ${first[0]} ${baseline} Z`;
}

/** Мини-график «Динамики капитала» в стиле одноимённого отчёта. */
function AssetsDynamicsPreview() {
  const uid = useId().replace(/:/g, "");
  const left = 12;
  const right = 308;
  const top = 8;
  const bottom = 140;
  const assetsValues = [140, 172, 158, 196, 184, 226, 248, 234, 268];
  const liabilitiesValues = [58, 64, 57, 69, 62, 67, 60, 66, 61];
  const netValues = [82, 108, 101, 127, 122, 159, 188, 168, 207];
  const allValues = [...assetsValues, ...liabilitiesValues, ...netValues];
  const minValue = Math.min(...allValues);
  const maxValue = Math.max(...allValues);
  const toPoints = (values: number[]): [number, number][] =>
    values.map((value, index) => [
      left + (index * (right - left)) / Math.max(1, values.length - 1),
      top + ((maxValue - value) / (maxValue - minValue || 1)) * (bottom - top),
    ]);
  const assetsPoints = toPoints(assetsValues);
  const liabilitiesPoints = toPoints(liabilitiesValues);
  const netPoints = toPoints(netValues);
  const splitIndex = 5;
  const past = (points: [number, number][]) => points.slice(0, splitIndex + 1);
  const future = (points: [number, number][]) => points.slice(splitIndex);
  const series = [
    {
      key: "assets",
      color: ASSETS_SERIES_COLOR,
      points: assetsPoints,
      areaOpacity: "0.32",
    },
    {
      key: "liabilities",
      color: LIABILITIES_SERIES_COLOR,
      points: liabilitiesPoints,
      areaOpacity: "0.3",
    },
    {
      key: "net",
      color: NET_SERIES_COLOR,
      points: netPoints,
      areaOpacity: "0.32",
    },
  ];

  return (
    <div className="relative h-full w-full">
      <svg
        viewBox="0 0 320 150"
        preserveAspectRatio="none"
        className="h-full w-full"
        aria-hidden
      >
        <defs>
          {series.map((item) => (
            <linearGradient
              key={item.key}
              id={`ad-${item.key}-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop
                offset="0%"
                stopColor={item.color}
                stopOpacity={item.areaOpacity}
              />
              <stop offset="100%" stopColor={item.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {series.map((item) => (
          <path
            key={`area-${item.key}`}
            d={buildArea(past(item.points), bottom)}
            fill={`url(#ad-${item.key}-${uid})`}
          />
        ))}
        {series.map((item) => (
          <g key={`lines-${item.key}`}>
            <path
              d={buildLine(past(item.points))}
              fill="none"
              stroke={item.color}
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={buildLine(future(item.points))}
              fill="none"
              stroke={item.color}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 5"
              opacity="0.85"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Мини-график «Доходов и расходов» в стиле одноимённого отчёта. */
function IncomeExpensePreview() {
  const uid = useId().replace(/:/g, "");
  const left = 16;
  const right = 304;
  const top = 8;
  const bottom = 140;
  const splitIndex = 3;
  // До среднего месяца — только факт, в среднем месяце факт и чуть выше
  // план, дальше — только план. Значения меняются месяц к месяцу.
  const factIncome: (number | null)[] = [26, 38, 31, 52, null, null, null];
  const factExpense: (number | null)[] = [14, 19, 16, 24, null, null, null];
  const planIncome: (number | null)[] = [null, null, null, 56, 64, 55, 74];
  const planExpense: (number | null)[] = [null, null, null, 27, 33, 29, 36];
  const allValues = [
    ...factIncome,
    ...factExpense,
    ...planIncome,
    ...planExpense,
  ].filter((value): value is number => value != null);
  const maxValue = Math.max(...allValues);
  const periodsCount = factIncome.length;
  const xAt = (index: number) =>
    left + (index * (right - left)) / (periodsCount - 1);
  const yAt = (value: number) =>
    top + (1 - value / (maxValue || 1)) * (bottom - top);
  const toPoints = (values: (number | null)[]): [number, number][] =>
    values.flatMap((value, index) =>
      value == null ? [] : [[xAt(index), yAt(value)] as [number, number]]
    );
  const factIncomePoints = toPoints(factIncome);
  const factExpensePoints = toPoints(factExpense);
  const planIncomePoints = toPoints(planIncome);
  const planExpensePoints = toPoints(planExpense);
  const barWidth = 20;

  return (
    <div className="relative h-full w-full">
      <svg
        viewBox="0 0 320 150"
        preserveAspectRatio="none"
        className="h-full w-full"
        aria-hidden
      >
        <defs>
          <linearGradient id={`ie-income-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={GREEN} stopOpacity="0.28" />
            <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`ie-expense-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={RED} stopOpacity="0.28" />
            <stop offset="100%" stopColor={RED} stopOpacity="0" />
          </linearGradient>
        </defs>
        {factIncome.map((income, index) => {
          const cx = xAt(index);
          const factExpenseValue = factExpense[index];
          const planIncomeValue = planIncome[index];
          const planExpenseValue = planExpense[index];
          const factBalance =
            income != null && factExpenseValue != null
              ? income - factExpenseValue
              : null;
          const planBalance =
            planIncomeValue != null && planExpenseValue != null
              ? planIncomeValue - planExpenseValue
              : null;
          const hasFact = factBalance != null;
          const hasPlan = planBalance != null;
          return (
            <g key={`balance-${index}`}>
              {index < splitIndex && hasFact ? (
                <rect
                  x={cx - barWidth / 2}
                  y={yAt(factBalance)}
                  width={barWidth}
                  height={Math.max(2, bottom - yAt(factBalance))}
                  rx="2"
                  fill={ACCENT}
                  fillOpacity="0.2"
                />
              ) : null}
              {index === splitIndex && hasFact ? (
                <>
                  <rect
                    x={cx - barWidth / 2}
                    y={yAt(factBalance)}
                    width={barWidth / 2}
                    height={Math.max(2, bottom - yAt(factBalance))}
                    rx="2"
                    fill={ACCENT}
                    fillOpacity="0.2"
                  />
                  {hasPlan ? (
                    <rect
                      x={cx}
                      y={yAt(planBalance)}
                      width={barWidth / 2}
                      height={Math.max(2, bottom - yAt(planBalance))}
                      rx="2"
                      fill="none"
                      stroke={ACCENT}
                      strokeOpacity="0.75"
                      strokeWidth="1.25"
                      strokeDasharray="3 2.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                </>
              ) : null}
              {index > splitIndex && hasPlan ? (
                <rect
                  x={cx - barWidth / 2}
                  y={yAt(planBalance)}
                  width={barWidth}
                  height={Math.max(2, bottom - yAt(planBalance))}
                  rx="2"
                  fill="none"
                  stroke={ACCENT}
                  strokeOpacity="0.75"
                  strokeWidth="1.25"
                  strokeDasharray="3 2.5"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </g>
          );
        })}
        <path
          d={buildArea(factIncomePoints, bottom)}
          fill={`url(#ie-income-${uid})`}
        />
        <path
          d={buildArea(factExpensePoints, bottom)}
          fill={`url(#ie-expense-${uid})`}
        />
        <path
          d={buildLine(planIncomePoints)}
          fill="none"
          stroke={GREEN}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="6 5"
          opacity="0.85"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={buildLine(planExpensePoints)}
          fill="none"
          stroke={RED}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="6 5"
          opacity="0.85"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={buildLine(factIncomePoints)}
          fill="none"
          stroke={GREEN}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={buildLine(factExpensePoints)}
          fill="none"
          stroke={RED}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

/** Компактный превью «План-факт анализа» в стиле самого отчёта. */
/** Компактный превью «План-факт анализа»: только шапки плашек. */
function PlanFactPreview() {
  const plates = [
    {
      key: "income",
      sign: "+",
      signColor: GREEN,
      gradient: INCOME_SECTION_GRADIENT,
      fact: "148 500",
      plan: "160 000",
      percent: "93%",
      progress: 93,
      totalColor: GREEN,
    },
    {
      key: "expense",
      sign: "−",
      signColor: RED,
      gradient: LIABILITY_SECTION_GRADIENT,
      fact: "74 200",
      plan: "90 000",
      percent: "82%",
      progress: 82,
      totalColor: ORANGE,
    },
  ];
  return (
    <div className="flex h-full w-full items-center gap-2 overflow-hidden px-0.5">
      {plates.map((plate) => (
        <div
          key={plate.key}
          className="flex min-w-0 flex-1 flex-col justify-center gap-2 overflow-hidden rounded-[9px] px-3 py-3"
          style={{ background: plate.gradient }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="shrink-0 text-xl font-semibold leading-none"
              style={{ color: plate.signColor }}
            >
              {plate.sign}
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-0.5 whitespace-nowrap">
              <span className="flex min-w-0 items-center gap-0.5 text-sm font-semibold leading-none tabular-nums">
                <span style={{ color: plate.totalColor }}>{plate.fact}</span>
                <span style={{ color: PLACEHOLDER_COLOR_DARK }}>/</span>
                <span style={{ color: ACTIVE_TEXT_DARK }}>{plate.plan}</span>
              </span>
              <span
                className="rounded-[3px] px-1 py-0.5 text-[10px] font-medium leading-none tabular-nums"
                style={{
                  backgroundColor: "rgba(255,255,255,0.1)",
                  color: plate.totalColor,
                }}
              >
                {plate.percent}
              </span>
            </span>
          </div>
          <span
            className="block h-1.5 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: "rgba(255,255,255,0.16)" }}
          >
            <span
              className="block h-full rounded-full"
              style={{
                width: `${plate.progress}%`,
                backgroundColor: plate.totalColor,
              }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Компактный превью «Расчётов с контрагентом» в стиле реального отчёта. */
function CounterpartyPreview() {
  const balancePlate = (
    label: string,
    value: string,
    key: string
  ) => (
    <div
      key={key}
      className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden rounded-[8px] px-2.5 py-2"
      style={{ background: ASSET_SECTION_GRADIENT }}
    >
      <span className="min-w-0 truncate text-[11px] leading-none text-white/70">
        {label}
      </span>
      <span
        className="min-w-0 truncate text-sm font-semibold leading-none tabular-nums"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        {value}
      </span>
    </div>
  );
  return (
    <div className="flex h-full w-full items-stretch gap-1.5 overflow-hidden px-0.5 py-1">
      {balancePlate("Долг на 1 янв", "12 000 ₽", "opening")}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div
          className="flex min-w-0 flex-1 flex-col justify-center gap-1 overflow-hidden rounded-[8px] px-2.5"
          style={{ background: LIABILITY_SECTION_GRADIENT }}
        >
          <span className="min-w-0 truncate text-[11px] leading-none text-white/70">
            Вы получили
          </span>
          <span
            className="min-w-0 truncate text-xs font-semibold leading-none tabular-nums"
            style={{ color: RED }}
          >
            − 4 500 ₽
          </span>
        </div>
        <div
          className="flex min-w-0 flex-1 flex-col justify-center gap-1 overflow-hidden rounded-[8px] px-2.5"
          style={{ background: INCOME_SECTION_GRADIENT }}
        >
          <span className="min-w-0 truncate text-[11px] leading-none text-white/70">
            Вы заплатили
          </span>
          <span
            className="min-w-0 truncate text-xs font-semibold leading-none tabular-nums"
            style={{ color: GREEN }}
          >
            + 1 500 ₽
          </span>
        </div>
      </div>
      {balancePlate("Долг на 31 янв", "9 000 ₽", "closing")}
    </div>
  );
}

/** Компактный превью «Структуры капитала»: два мини-кольца и чистый капитал. */
function CapitalStructurePreview() {
  const radius = 15;
  const circumference = 2 * Math.PI * radius;
  const assetsSegments = [
    { share: 46, color: "#4FA8DC" },
    { share: 28, color: "#55C2A3" },
    { share: 17, color: "#F2B84B" },
    { share: 9, color: "#7F5CFF" },
  ];
  const liabilitiesSegments = [
    { share: 64, color: "#C95B7E" },
    { share: 23, color: "#F08A5D" },
    { share: 13, color: "#B06AB3" },
  ];
  const renderDonut = (
    segments: { share: number; color: string }[],
    label: string
  ) => {
    let offset = 0;
    return (
      <div className="flex min-w-0 items-center gap-2">
        <svg viewBox="0 0 40 40" className="size-11 shrink-0" aria-hidden>
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="7"
          />
          {segments.map((segment, index) => {
            const length = (circumference * segment.share) / 100;
            const dashOffset = -offset;
            offset += length;
            return (
              <circle
                key={index}
                cx="20"
                cy="20"
                r={radius}
                fill="none"
                stroke={segment.color}
                strokeWidth="7"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 20 20)"
              />
            );
          })}
        </svg>
        <span className="min-w-0 truncate text-xs leading-tight text-white/75">
          {label}
        </span>
      </div>
    );
  };
  return (
    <div className="flex h-full w-full flex-col justify-center gap-1.5 overflow-hidden px-0.5 py-1">
      <div className="flex min-w-0 items-stretch gap-1.5">
        <div
          className="flex min-w-0 flex-1 items-center rounded-[8px] px-2 py-2"
          style={{ background: ASSET_SECTION_GRADIENT }}
        >
          {renderDonut(assetsSegments, "Активы")}
        </div>
        <div
          className="flex min-w-0 flex-1 items-center rounded-[8px] px-2 py-2"
          style={{ background: LIABILITY_SECTION_GRADIENT }}
        >
          {renderDonut(liabilitiesSegments, "Обязательства")}
        </div>
      </div>
      <div
        className="flex items-center justify-center gap-2 rounded-[8px] px-2 py-1.5 text-xs font-medium leading-none"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID, color: ACTIVE_TEXT_DARK }}
      >
        <span style={{ color: PLACEHOLDER_COLOR_DARK }}>Чистый капитал</span>
        <span className="tabular-nums">+ 7,8 млн ₽</span>
      </div>
    </div>
  );
}

/** Компактный превью «Факторов изменения капитала»: мини-waterfall. */
function CapitalChangeFactorsPreview() {
  const uid = useId().replace(/:/g, "");
  const left = 12;
  const right = 308;
  const top = 12;
  const bottom = 132;
  // Последовательность колонок: начало, доходы, расходы, переоценка, итог.
  const steps: {
    key: string;
    value: number;
    cumulative: number;
    kind: "total" | "positive" | "negative";
    color: string;
  }[] = [];
  let running = 120;
  const opening = 120;
  steps.push({
    key: "opening",
    value: opening,
    cumulative: opening,
    kind: "total",
    color: "#7F5CFF",
  });
  const factors: {
    key: string;
    delta: number;
    kind: "positive" | "negative";
    color: string;
  }[] = [
    { key: "income", delta: 42, kind: "positive", color: "#34D399" },
    { key: "expenses", delta: -24, kind: "negative", color: "#FB4C4F" },
    { key: "market", delta: 18, kind: "positive", color: "#A79AFF" },
    { key: "currency", delta: -9, kind: "negative", color: "#F2B84B" },
  ];
  factors.forEach((factor) => {
    const next = running + factor.delta;
    steps.push({
      key: factor.key,
      value: factor.delta,
      cumulative: next,
      kind: factor.kind,
      color: factor.color,
    });
    running = next;
  });
  steps.push({
    key: "closing",
    value: running,
    cumulative: running,
    kind: "total",
    color: "#6C5DD7",
  });
  const values = steps.flatMap((step) =>
    step.kind === "total" ? [0, step.cumulative] : [step.cumulative - step.value, step.cumulative]
  );
  const minValue = Math.min(...values, 0);
  const maxValue = Math.max(...values, 1);
  const yAt = (value: number) =>
    top + ((maxValue - value) / (maxValue - minValue || 1)) * (bottom - top);
  const slot = (right - left) / steps.length;
  const barWidth = Math.min(18, slot * 0.54);
  const zeroY = yAt(0);
  return (
    <div className="relative h-full w-full">
      <svg
        viewBox="0 0 320 150"
        preserveAspectRatio="none"
        className="h-full w-full"
        aria-hidden
      >
        <defs>
          {steps.map((step, index) => (
            <linearGradient
              key={`${step.key}-${index}`}
              id={`cf-${step.key}-${index}-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={step.color} stopOpacity="0.95" />
              <stop offset="100%" stopColor={step.color} stopOpacity="0.55" />
            </linearGradient>
          ))}
        </defs>
        <line
          x1={left}
          x2={right}
          y1={zeroY}
          y2={zeroY}
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1"
        />
        {steps.map((step, index) => {
          const centerX = left + slot * (index + 0.5);
          const fromValue =
            step.kind === "total" ? 0 : step.cumulative - step.value;
          const toValue = step.cumulative;
          const y1 = yAt(fromValue);
          const y2 = yAt(toValue);
          const y = Math.min(y1, y2);
          const height = Math.max(2, Math.abs(y2 - y1));
          return (
            <g key={`${step.key}-${index}`}>
              {index > 0 ? (
                <line
                  x1={left + slot * (index - 0.5) + barWidth / 2}
                  x2={centerX - barWidth / 2}
                  y1={yAt(steps[index - 1]!.cumulative)}
                  y2={yAt(steps[index - 1]!.cumulative)}
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              ) : null}
              <rect
                x={centerX - barWidth / 2}
                y={y}
                width={barWidth}
                height={height}
                rx="3"
                fill={`url(#cf-${step.key}-${index}-${uid})`}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Компактный превью «Структуры доходов и расходов»: два мини-кольца. */
function IncomeExpenseStructurePreview() {
  const radius = 15;
  const circumference = 2 * Math.PI * radius;
  const incomeSegments = [
    { share: 58, color: "#34D399" },
    { share: 24, color: "#2FC7A3" },
    { share: 12, color: "#4FA8DC" },
    { share: 6, color: "#7F5CFF" },
  ];
  const expenseSegments = [
    { share: 42, color: "#FB4C4F" },
    { share: 26, color: "#F08A5D" },
    { share: 19, color: "#C95B7E" },
    { share: 13, color: "#B06AB3" },
  ];
  const renderDonut = (
    segments: { share: number; color: string }[],
    label: string
  ) => {
    let offset = 0;
    return (
      <div className="flex min-w-0 items-center gap-2">
        <svg viewBox="0 0 40 40" className="size-11 shrink-0" aria-hidden>
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="7"
          />
          {segments.map((segment, index) => {
            const length = (circumference * segment.share) / 100;
            const dashOffset = -offset;
            offset += length;
            return (
              <circle
                key={index}
                cx="20"
                cy="20"
                r={radius}
                fill="none"
                stroke={segment.color}
                strokeWidth="7"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 20 20)"
              />
            );
          })}
        </svg>
        <span className="min-w-0 truncate text-xs leading-tight text-white/75">
          {label}
        </span>
      </div>
    );
  };
  return (
    <div className="flex h-full w-full items-center gap-1.5 overflow-hidden px-0.5 py-1">
      <div
        className="flex min-w-0 flex-1 items-center rounded-[8px] px-2 py-2"
        style={{ background: INCOME_SECTION_GRADIENT }}
      >
        {renderDonut(incomeSegments, "Доходы")}
      </div>
      <div
        className="flex min-w-0 flex-1 items-center rounded-[8px] px-2 py-2"
        style={{ background: LIABILITY_SECTION_GRADIENT }}
      >
        {renderDonut(expenseSegments, "Расходы")}
      </div>
    </div>
  );
}

function cashflowPreviewRibbonPath(
  startX: number,
  startTop: number,
  startBottom: number,
  endX: number,
  endTop: number,
  endBottom: number
) {
  const midX = (startX + endX) / 2;
  return [
    `M ${startX} ${startTop}`,
    `C ${midX} ${startTop} ${midX} ${endTop} ${endX} ${endTop}`,
    `L ${endX} ${endBottom}`,
    `C ${midX} ${endBottom} ${midX} ${startBottom} ${startX} ${startBottom}`,
    "Z",
  ].join(" ");
}

/** Компактный превью «Структуры денежных потоков»: мини-диаграмма Санкей. */
function CashflowSankeyPreview() {
  const uid = useId().replace(/:/g, "");
  const viewWidth = 420;
  const viewHeight = 130;
  const centerX = 190;
  const centerWidth = 40;
  const centerTop = 18;
  const flowHeight = 94;
  const nodeWidth = 6;
  const leftNodeX = 24;
  const rightNodeX = 390;

  const leftDefs: {
    share: number;
    color: string;
  }[] = [
    { share: 62, color: "#34D399" },
    { share: 22, color: "#2FC7A3" },
    { share: 16, color: "#4FA8DC" },
  ];
  const rightDefs: {
    share: number;
    color: string;
  }[] = [
    { share: 26, color: "#FB4C4F" },
    { share: 18, color: "#F08A5D" },
    { share: 12, color: "#C95B7E" },
    { share: 8, color: "#D9A441" },
    { share: 36, color: "#55C2A3" },
  ];

  const buildSide = (
    defs: {
      share: number;
      color: string;
    }[],
    x: number,
    side: "left" | "right"
  ) => {
    const gap = side === "left" ? 5 : 4;
    const columnHeight =
      flowHeight + gap * Math.max(0, defs.length - 1);
    let cursorY = (viewHeight - columnHeight) / 2;
    let flowCursor = 0;
    return defs.map((def, index) => {
      const nodeHeight = (def.share / 100) * flowHeight;
      const y = cursorY;
      const sliceTop = centerTop + flowCursor;
      const sliceBottom = sliceTop + nodeHeight;
      const path =
        side === "left"
          ? cashflowPreviewRibbonPath(
              x + nodeWidth,
              y,
              y + nodeHeight,
              centerX,
              sliceTop,
              sliceBottom
            )
          : cashflowPreviewRibbonPath(
              centerX + centerWidth,
              sliceTop,
              sliceBottom,
              x,
              y,
              y + nodeHeight
            );
      cursorY += nodeHeight + gap;
      flowCursor += nodeHeight;
      return {
        key: `${side}-${index}`,
        color: def.color,
        x,
        y,
        width: nodeWidth,
        height: nodeHeight,
        path,
      };
    });
  };

  const leftNodes = buildSide(leftDefs, leftNodeX, "left");
  const rightNodes = buildSide(rightDefs, rightNodeX, "right");

  return (
    <div className="relative h-full w-full">
      <svg
        viewBox={`0 0 ${viewWidth} ${viewHeight}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full"
        aria-hidden
      >
        <defs>
          <linearGradient
            id={`report-sankey-center-${uid}`}
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop offset="0%" stopColor="#4F7CFF" />
            <stop offset="100%" stopColor={ACCENT} />
          </linearGradient>
        </defs>
        {[...leftNodes, ...rightNodes].map((node) => (
          <path
            key={`link-${node.key}`}
            d={node.path}
            fill={node.color}
            fillOpacity="0.48"
          />
        ))}
        {leftNodes.map((node) => (
          <rect
            key={node.key}
            x={node.x}
            y={node.y}
            width={node.width}
            height={node.height}
            rx={node.width / 2}
            fill={node.color}
            opacity="0.96"
          />
        ))}
        <rect
          x={centerX}
          y={centerTop}
          width={centerWidth}
          height={flowHeight}
          fill={`url(#report-sankey-center-${uid})`}
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="0.8"
        />

        {rightNodes.map((node) => (
          <rect
            key={node.key}
            x={node.x}
            y={node.y}
            width={node.width}
            height={node.height}
            rx={node.width / 2}
            fill={node.color}
            opacity="0.96"
          />
        ))}
      </svg>
    </div>
  );
}

function ReportPreview({ id }: { id: ReportId }) {
  if (id === "assets-dynamics") return <AssetsDynamicsPreview />;
  if (id === "capital-structure") return <CapitalStructurePreview />;
  if (id === "capital-change-factors") {
    return <CapitalChangeFactorsPreview />;
  }
  if (id === "income-expense-structure") {
    return <IncomeExpenseStructurePreview />;
  }
  if (id === "cashflow-sankey") return <CashflowSankeyPreview />;
  if (id === "income-expense-by-period") return <IncomeExpensePreview />;
  if (id === "plan-fact") return <PlanFactPreview />;
  return <CounterpartyPreview />;
}

function MonthlySummaryBanner({
  report,
  isDesktop,
}: {
  report: ReportListItem;
  isDesktop: boolean;
}) {
  return (
    <Link
      href={report.href}
      className={cn(
        "reports-monthly-summary-banner group relative flex w-full min-w-0 items-center overflow-hidden outline-none transition-[transform,box-shadow,filter] duration-200 focus-visible:ring-2 focus-visible:ring-[#A99BFF]/80 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent hover:brightness-105",
        isDesktop
          ? "rounded-[12px] hover:-translate-y-0.5"
          : "rounded-lg active:scale-[0.99]"
      )}
    >
      <div className="relative z-10 flex min-w-0 flex-1 items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5 sm:py-5">
        <ReportIconBadge report={report.id} size={isDesktop ? 64 : 52} />
        <div className="min-w-0 flex-1">
          <h2
            className={cn(
              "font-semibold leading-snug text-white/95",
              isDesktop ? "text-xl" : "text-lg"
            )}
          >
            {report.title}
          </h2>
          <p className="mt-1 text-sm leading-snug text-white/75 sm:text-base">
            {report.description}
          </p>
        </div>
      </div>
    </Link>
  );
}

function ReportCard({
  report,
  isDesktop,
}: {
  report: ReportListItem;
  isDesktop: boolean;
}) {
  return (
    <Link
      href={report.href}
      className={cn(
        "group relative flex min-w-0 flex-col overflow-hidden outline-none transition-[transform,box-shadow,background-color] duration-200 focus-visible:ring-2 focus-visible:ring-[#7F5CFF]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
        isDesktop
          ? "rounded-[10px] hover:-translate-y-0.5"
          : "rounded-lg active:scale-[0.99]"
      )}
      style={{
        backgroundColor: ACCENT_FILL_LIGHT_SOLID,
        boxShadow: isDesktop
          ? "0 14px 32px -22px rgba(0,0,0,0.55)"
          : undefined,
      }}
    >
      <div className="relative z-10 flex items-start gap-3 px-4 pt-4 sm:gap-4 sm:px-5 sm:pt-5">
        <ReportIconBadge report={report.id} size={isDesktop ? 68 : 56} />
        <div className="min-w-0 flex-1">
          <h2
            className={cn(
              "font-semibold leading-snug",
              isDesktop ? "text-xl" : "text-lg"
            )}
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {report.title}
          </h2>
          <p
            className="mt-1.5 text-sm leading-snug sm:text-base"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {report.description}
          </p>
        </div>
      </div>
      <div
        className={cn(
          "relative mt-2 w-full overflow-hidden",
          isDesktop ? "h-[138px]" : "h-[126px]"
        )}
      >
        <div className="h-full w-full px-2 pb-2">
          <ReportPreview id={report.id} />
        </div>
      </div>
    </Link>
  );
}

export default function ReportsPage() {
  const { isDesktop } = useSidebar();
  const monthlySummaryReport = REPORTS.find(
    (report) => report.id === "monthly-summary"
  );

  return (
    <ReportScrollArea
      header={
        <MobileProfileHeader
          className="mx-0 bg-transparent"
          showSearch={false}
        />
      }
    >
      <main
        className={cn(
          REPORT_CONTENT_WIDTH_CLASS,
          "flex min-w-0 flex-col",
          isDesktop && "min-h-full justify-center"
        )}
      >
        <div className="flex flex-col gap-7">
          {monthlySummaryReport ? (
            <MonthlySummaryBanner
              report={monthlySummaryReport}
              isDesktop={isDesktop}
            />
          ) : null}
          {REPORT_SECTIONS.map((section) => {
            const reports = section.reportIds
              .map((id) => REPORTS.find((report) => report.id === id))
              .filter((report): report is ReportListItem => Boolean(report));
            return (
              <section
                key={section.id}
                className="flex min-w-0 flex-col gap-3"
              >
                <h2 className="min-w-0 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
                  {section.title}
                </h2>
                <div
                  className={cn(
                    "grid min-w-0 gap-4",
                    isDesktop ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
                  )}
                >
                  {reports.map((report) => (
                    <ReportCard
                      key={report.id}
                      report={report}
                      isDesktop={isDesktop}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </ReportScrollArea>
  );
}
