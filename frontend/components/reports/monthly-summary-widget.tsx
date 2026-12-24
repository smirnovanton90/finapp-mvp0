"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { MobileCardPress } from "@/components/mobile-card-press";
import type { MonthlySummaryOut } from "@/lib/api";
import {
  ACCENT_FILL_LIGHT_SOLID,
  GREEN,
  RED,
} from "@/lib/colors";
import { SIDEBAR_SELECTED_GRADIENT } from "@/lib/gradients";
import { formatAmount } from "@/lib/item-utils";
import {
  formatSavingsRate,
  formatSignedAmount,
} from "@/lib/monthly-summary";

export function MonthlySummaryWidget({
  summary,
  onOpen,
}: {
  summary: MonthlySummaryOut;
  onOpen?: () => void;
}) {
  const savingsRate = formatSavingsRate(summary.savings_rate_percent);
  const savingsColor =
    summary.savings_rub_cents >= 0 ? "rgba(255,255,255,0.95)" : RED;
  const netWorthColor =
    summary.net_worth_change_rub_cents >= 0
      ? "rgba(255,255,255,0.92)"
      : RED;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <Image
          src="/images/dashboard-widgets/net-worth.png"
          width={44}
          height={44}
          className="size-11 shrink-0"
          alt=""
          draggable={false}
          unoptimized
        />
        <div className="min-w-0 flex-1">
          <h2 className="text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95">
            Итоги месяца
          </h2>
          <p className="mt-1 text-sm leading-4 text-white/55">
            {summary.month_label}
          </p>
        </div>
      </div>
      <MobileCardPress className="overflow-hidden rounded-[10px]">
        <Link
          href={`/reports/monthly-summary?month=${summary.month}`}
          onClick={onOpen}
          className="block text-left outline-none focus-visible:ring-2 focus-visible:ring-[#7F5CFF]"
          aria-label={`Открыть итоги месяца за ${summary.month_label}`}
        >
          <div
            className="flex min-w-0 items-start gap-3 px-6 py-[18px]"
            style={{ background: SIDEBAR_SELECTED_GRADIENT }}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-4 text-white/70">
                Ваши итоги месяца
              </p>
              {summary.has_data ? (
                <p className="mt-1.5 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span
                    className="whitespace-nowrap text-[28px] font-semibold leading-8 tracking-[-0.5px] tabular-nums"
                    style={{ color: savingsColor }}
                  >
                    {formatSignedAmount(summary.savings_rub_cents)} ₽
                  </span>
                  <span className="text-sm leading-4 text-white/65">
                    накопления
                  </span>
                </p>
              ) : (
                <p className="mt-1.5 text-lg font-medium leading-6 text-white/85">
                  За месяц нет данных
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              {summary.has_data && savingsRate ? (
                <span
                  className="rounded-full px-2 py-1 text-xs font-medium leading-none tabular-nums"
                  style={{
                    backgroundColor: "rgba(255,255,255,0.16)",
                    color: "rgba(255,255,255,0.92)",
                  }}
                >
                  {savingsRate} доходов
                </span>
              ) : null}
              <ArrowUpRight
                className="size-5 text-white/65"
                strokeWidth={1.5}
                aria-hidden
              />
            </div>
          </div>
          {summary.has_data ? (
            <div
              className="grid grid-cols-2 gap-x-4 gap-y-3 px-6 py-[18px] sm:grid-cols-4"
              style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
            >
              <div className="min-w-0">
                <span className="block text-sm leading-4 text-white/55">
                  Доходы
                </span>
                <span
                  className="mt-1 block truncate text-base font-medium leading-[18px] tabular-nums"
                  style={{ color: GREEN }}
                >
                  {formatAmount(summary.income_rub_cents)} ₽
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-sm leading-4 text-white/55">
                  Расходы
                </span>
                <span
                  className="mt-1 block truncate text-base font-medium leading-[18px] tabular-nums"
                  style={{ color: RED }}
                >
                  {formatAmount(summary.expense_rub_cents)} ₽
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-sm leading-4 text-white/55">
                  Капитал
                </span>
                <span
                  className="mt-1 block truncate text-base font-medium leading-[18px] tabular-nums"
                  style={{ color: netWorthColor }}
                >
                  {formatSignedAmount(summary.net_worth_change_rub_cents)} ₽
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-sm leading-4 text-white/55">
                  Бюджеты
                </span>
                <span
                  className="mt-1 block truncate text-base font-medium leading-[18px] tabular-nums"
                  style={{
                    color:
                      summary.budgets_overrun_count > 0
                        ? RED
                        : "rgba(255,255,255,0.9)",
                  }}
                >
                  {summary.budgets.length === 0
                    ? "—"
                    : summary.budgets_overrun_count > 0
                      ? `превышено ${summary.budgets_overrun_count}`
                      : "в пределах лимита"}
                </span>
              </div>
            </div>
          ) : (
            <div
              className="px-6 py-[18px]"
              style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
            >
              <span className="block text-sm leading-5 text-white/55">
                Откройте отчёт, чтобы посмотреть детали или выбрать другой месяц.
              </span>
            </div>
          )}
        </Link>
      </MobileCardPress>
    </section>
  );
}
