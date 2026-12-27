"use client";

import Link from "next/link";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import {
  REPORT_CONTENT_WIDTH_CLASS,
  ReportIconBadge,
  ReportScrollArea,
} from "@/components/reports/report-ui";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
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
    id: "category-plan-fact",
    href: "/reports/category-plan-fact",
    title: "План-факт по категории",
    description:
      "Разбивка плана и факта по одной категории: плановые и просроченные операции, бюджеты и их исполнение",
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
    reportIds: ["plan-fact", "category-plan-fact"],
  },
  {
    id: "other",
    title: "Прочее",
    reportIds: ["counterparty-settlements"],
  },
];

const REPORT_PREVIEW_SRC: Record<ReportId, string | null> = {
  "assets-dynamics": "/images/report-previews/assets-dynamics.png",
  "capital-structure": "/images/report-previews/capital-structure.png",
  "capital-change-factors":
    "/images/report-previews/capital-change-factors.png",
  "income-expense-structure":
    "/images/report-previews/income-expense-structure.png",
  "cashflow-sankey": "/images/report-previews/cashflow-sankey.png",
  "income-expense-by-period":
    "/images/report-previews/income-expense-by-period.png",
  "plan-fact": "/images/report-previews/plan-fact.png",
  "category-plan-fact": "/images/report-previews/plan-fact.png",
  "counterparty-settlements":
    "/images/report-previews/counterparty-settlements.png",
};

function ReportPreview({ id }: { id: ReportId }) {
  const src = REPORT_PREVIEW_SRC[id];
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      draggable={false}
      loading="lazy"
      decoding="async"
      width={553}
      height={173}
      className="block h-auto max-h-full w-auto max-w-full select-none object-contain"
    />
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
          "relative mt-2 flex w-full items-center justify-center overflow-hidden",
          isDesktop ? "h-[138px]" : "h-[126px]"
        )}
      >
        <ReportPreview id={report.id} />
      </div>
    </Link>
  );
}

export default function ReportsPage() {
  const { isDesktop } = useSidebar();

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
