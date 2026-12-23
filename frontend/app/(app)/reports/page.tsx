"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { ReportIconBadge } from "@/components/reports/report-ui";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  ACTIVE_TEXT_DARK,
  GREEN,
  MODAL_BG,
  ORANGE,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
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
    id: "assets-dynamics",
    href: "/reports/assets-dynamics",
    title: "Динамика стоимости активов",
    description:
      "Стоимость выбранных активов и обязательств, чистые активы и прогноз на будущие периоды",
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
    title: "Факт-план",
    description:
      "Исполнение планов и бюджетов по категориям за неделю, месяц или год",
  },
  {
    id: "counterparty-settlements",
    href: "/reports/counterparty-settlements",
    title: "Расчёты с контрагентом",
    description:
      "Задолженность и движение расчётов с контрагентом: поступления, платежи и остаток",
  },
];

function buildLine(points: [number, number][]): string {
  return points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`)
    .join(" ");
}

function buildArea(points: [number, number][], baseline = 120): string {
  const line = buildLine(points);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${line} L ${last[0]} ${baseline} L ${first[0]} ${baseline} Z`;
}

const ASSETS_POINTS: [number, number][] = [
  [0, 86],
  [45, 78],
  [90, 80],
  [135, 64],
  [180, 68],
  [225, 50],
  [270, 46],
  [315, 32],
  [360, 28],
  [400, 18],
];
const LIABILITIES_POINTS: [number, number][] = [
  [0, 102],
  [70, 100],
  [140, 103],
  [210, 97],
  [280, 100],
  [340, 96],
  [400, 98],
];
const NET_POINTS: [number, number][] = [
  [0, 80],
  [55, 68],
  [110, 64],
  [165, 46],
  [220, 50],
  [275, 32],
  [330, 28],
  [400, 12],
];
const INCOME_POINTS: [number, number][] = [
  [0, 92],
  [55, 76],
  [110, 56],
  [165, 62],
  [220, 36],
  [275, 46],
  [330, 24],
  [400, 28],
];
const EXPENSE_POINTS: [number, number][] = [
  [0, 100],
  [55, 88],
  [110, 92],
  [165, 78],
  [220, 84],
  [275, 70],
  [330, 74],
  [400, 64],
];
function ReportPreview({ id }: { id: ReportId }) {
  const uid = useId().replace(/:/g, "");

  if (id === "plan-fact") {
    const groups = [
      {
        title: "Доходы",
        color: GREEN,
        items: [
          { label: "Зарплата", fact: 95, plan: 100 },
          { label: "Пассивный доход", fact: 18, plan: 25 },
        ],
      },
      {
        title: "Расходы",
        color: RED,
        items: [
          { label: "Продукты", fact: 40, plan: 45 },
          { label: "Такси", fact: 8, plan: 5 },
        ],
      },
    ];
    return (
      <div className="grid h-full grid-cols-2 gap-3 px-4 py-3 sm:gap-4 sm:px-5">
        {groups.map((group) => (
          <div key={group.title} className="flex min-w-0 flex-col justify-center gap-2.5">
            <span
              className="text-[10px] font-semibold uppercase leading-none tracking-[0.06em]"
              style={{ color: group.color }}
            >
              {group.title}
            </span>
            {group.items.map((item) => {
              const percent = Math.round((item.fact / item.plan) * 100);
              const over = percent > 100;
              const color = over ? ORANGE : group.color;
              return (
                <div key={item.label} className="flex min-w-0 flex-col gap-1">
                  <div className="flex min-w-0 items-baseline justify-between gap-2">
                    <span
                      className="truncate text-[10px] leading-none"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {item.label}
                    </span>
                    <span
                      className="shrink-0 text-[10px] font-medium leading-none tabular-nums"
                      style={{ color }}
                    >
                      {percent}%
                    </span>
                  </div>
                  <span
                    className="relative block h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: "rgba(255,255,255,0.08)" }}
                  >
                    <span
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{ width: `${Math.min(100, percent)}%`, backgroundColor: color }}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  if (id === "income-expense-by-period") {
    return (
      <svg viewBox="0 0 400 120" className="h-full w-full" aria-hidden>
        <defs>
          <linearGradient id={`ie-inc-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={GREEN} stopOpacity="0.32" />
            <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`ie-exp-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={RED} stopOpacity="0.26" />
            <stop offset="100%" stopColor={RED} stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1="133" x2="133" y1="8" y2="112" stroke="rgba(255,255,255,0.06)" />
        <line x1="266" x2="266" y1="8" y2="112" stroke="rgba(255,255,255,0.06)" />
        <path d={buildArea(INCOME_POINTS)} fill={`url(#ie-inc-${uid})`} />
        <path d={buildArea(EXPENSE_POINTS)} fill={`url(#ie-exp-${uid})`} />
        <path
          d={buildLine(INCOME_POINTS)}
          fill="none"
          stroke={GREEN}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={buildLine(EXPENSE_POINTS)}
          fill="none"
          stroke={RED}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle cx="398" cy="28" r="3.5" fill={GREEN} stroke="#25243F" strokeWidth="1.5" />
        <circle cx="398" cy="64" r="3.5" fill={RED} stroke="#25243F" strokeWidth="1.5" />
      </svg>
    );
  }

  if (id === "counterparty-settlements") {
    const periods = [
      { in: 26, out: 18 },
      { in: 34, out: 22 },
      { in: 22, out: 30 },
      { in: 42, out: 24 },
      { in: 36, out: 28 },
      { in: 52, out: 20 },
    ];
    const zeroY = 58;
    const balanceYs = [46, 41, 43, 33, 27, 17];
    const centerX = (index: number) => 34 + index * 66;
    const balancePoints: [number, number][] = balanceYs.map((y, index) => [
      centerX(index),
      y,
    ]);
    return (
      <div className="flex h-full w-full flex-col gap-1 px-4 pb-2 pt-2 sm:px-5">
        <div
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-[9px] leading-none"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          <span className="inline-flex items-center gap-1">
            <i className="inline-block size-1.5 rounded-full" style={{ backgroundColor: GREEN }} />
            Поступления
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block size-1.5 rounded-full" style={{ backgroundColor: RED }} />
            Платежи
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block size-1.5 rounded-full" style={{ backgroundColor: "#B7A8FF" }} />
            Остаток
          </span>
        </div>
        <svg viewBox="0 0 400 100" preserveAspectRatio="none" className="min-h-0 w-full flex-1" aria-hidden>
          <line
            x1="0"
            x2="400"
            y1={zeroY}
            y2={zeroY}
            stroke="rgba(197,191,241,0.2)"
            strokeDasharray="4 5"
            vectorEffect="non-scaling-stroke"
          />
          {periods.map((period, index) => {
            const cx = centerX(index);
            const inHeight = period.in * 0.52;
            const outHeight = period.out * 0.52;
            return (
              <g key={index}>
                <rect
                  x={cx - 17}
                  y={zeroY - inHeight}
                  width="14"
                  height={inHeight}
                  rx="3"
                  fill={GREEN}
                  opacity="0.85"
                />
                <rect
                  x={cx + 3}
                  y={zeroY}
                  width="14"
                  height={outHeight}
                  rx="3"
                  fill={RED}
                  opacity="0.85"
                />
              </g>
            );
          })}
          <path
            d={buildLine(balancePoints)}
            fill="none"
            stroke="#B7A8FF"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {balancePoints.map(([x, y], index) => (
            <circle
              key={index}
              cx={x}
              cy={y}
              r="2.6"
              fill="#B7A8FF"
              stroke={MODAL_BG}
              strokeWidth="1.2"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
    );
  }

  return (
    <svg viewBox="0 0 400 120" className="h-full w-full" aria-hidden>
      <defs>
        <linearGradient id={`ad-net-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7F5CFF" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#7F5CFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`ad-assets-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={GREEN} stopOpacity="0.2" />
          <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={buildArea(ASSETS_POINTS)} fill={`url(#ad-assets-${uid})`} />
      <path d={buildArea(LIABILITIES_POINTS)} fill="rgba(251,76,79,0.08)" />
      <path d={buildArea(NET_POINTS)} fill={`url(#ad-net-${uid})`} />
      <path
        d={buildLine(LIABILITIES_POINTS)}
        fill="none"
        stroke={RED}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        opacity="0.85"
      />
      <path
        d={buildLine(ASSETS_POINTS)}
        fill="none"
        stroke={GREEN}
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={buildLine(NET_POINTS)}
        fill="none"
        stroke="#8D7BFF"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx="398" cy="18" r="3.5" fill={GREEN} stroke="#25243F" strokeWidth="1.5" />
      <circle cx="398" cy="98" r="3.5" fill={RED} stroke="#25243F" strokeWidth="1.5" />
      <circle cx="398" cy="12" r="3.5" fill="#8D7BFF" stroke="#25243F" strokeWidth="1.5" />
    </svg>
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
        backgroundColor: MODAL_BG,
        boxShadow: isDesktop
          ? "0 14px 32px -22px rgba(0,0,0,0.55)"
          : undefined,
      }}
    >
      <div className="flex items-start gap-3 px-4 pt-4 sm:gap-4 sm:px-5 sm:pt-5">
        <ReportIconBadge report={report.id} size={isDesktop ? 68 : 56} />
        <div className="min-w-0 flex-1">
          <h2
            className={cn(
              "font-semibold leading-snug",
              isDesktop ? "text-[18px]" : "text-[16px]"
            )}
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {report.title}
          </h2>
          <p
            className="mt-1.5 text-[13px] leading-snug sm:text-sm"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {report.description}
          </p>
        </div>
      </div>
      <div
        className={cn(
          "relative mt-3 w-full overflow-hidden",
          isDesktop ? "h-[132px] px-3 pb-3" : "h-[104px] px-2 pb-2"
        )}
      >
        <div
          className="h-full w-full overflow-hidden rounded-lg"
          style={{
            background:
              "linear-gradient(180deg, rgba(20,21,47,0.55) 0%, rgba(20,21,47,0.12) 100%)",
          }}
        >
          <ReportPreview id={report.id} />
        </div>
      </div>
    </Link>
  );
}

export default function ReportsPage() {
  const { isDesktop } = useSidebar();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileSearch, setMobileSearch] = useState("");

  const visibleReports = useMemo(() => {
    const q = mobileSearch.trim().toLocaleLowerCase("ru");
    if (!q) return REPORTS;
    return REPORTS.filter(
      (report) =>
        report.title.toLocaleLowerCase("ru").includes(q) ||
        report.description.toLocaleLowerCase("ru").includes(q)
    );
  }, [mobileSearch]);

  return (
    <main className="flex w-full min-w-0 flex-col md:min-h-0 md:pb-8 md:pt-2">
      {!isDesktop ? (
        <MobileProfileHeader
          searchOpen={mobileSearchOpen}
          onToggleSearch={() => {
            setMobileSearchOpen((open) => {
              if (open) setMobileSearch("");
              return !open;
            });
          }}
          searchValue={mobileSearch}
          onSearchChange={setMobileSearch}
          searchAriaLabel="Поиск отчётов"
        />
      ) : (
        <header className="mb-5 flex flex-col gap-1.5">
          <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.01em] text-white/95">
            Отчёты
          </h1>
          <p
            className="text-sm leading-snug"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            Аналитика по активам, доходам, планам и расчётам с контрагентами
          </p>
        </header>
      )}

      <div className="flex flex-col gap-4">
        {!isDesktop ? (
          <div className="px-0.5">
            <h1 className="text-[22px] font-semibold leading-tight text-white/95">
              Отчёты
            </h1>
          </div>
        ) : null}

        {visibleReports.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center gap-2 rounded-lg px-6 py-12 text-center"
            style={{ backgroundColor: MODAL_BG }}
          >
            <p
              className="text-[15px] font-medium"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              Ничего не найдено
            </p>
            <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              Попробуйте изменить запрос или сбросьте поиск
            </p>
          </div>
        ) : (
          <section
            className={cn(
              "grid min-w-0 gap-4",
              isDesktop ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
            )}
          >
            {visibleReports.map((report) => (
              <ReportCard
                key={report.id}
                report={report}
                isDesktop={isDesktop}
              />
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
