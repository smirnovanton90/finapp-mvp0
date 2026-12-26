"use client";

import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";

import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { Button } from "@/components/ui/button";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN_TRANSACTION,
  RED,
} from "@/lib/colors";
import { formatAmount } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const GLASS_BUTTON_STYLE = {
  "--glass-bg": "rgba(108, 93, 215, 0.22)",
  "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
  color: ACTIVE_TEXT_DARK,
} as CSSProperties;

const MUTED = "rgba(255,255,255,0.55)";

function formatSignedAmount(value: number): string {
  const abs = formatAmount(Math.abs(value));
  if (value > 0) return `+${abs}`;
  if (value < 0) return `−${abs}`;
  return abs;
}

function AmountRow({
  label,
  byCurrency,
  tone,
  signed = false,
}: {
  label: string;
  byCurrency: Record<string, number>;
  tone: "income" | "expense";
  signed?: boolean;
}) {
  const { baseCurrency } = useBaseCurrency();
  const entries = Object.entries(byCurrency).sort(([a], [b]) => a.localeCompare(b));
  const list =
    entries.length > 0 ? entries : ([[baseCurrency, 0]] as [string, number][]);
  const toneColor = tone === "income" ? GREEN_TRANSACTION : RED;

  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0 pt-0.5 text-sm font-medium" style={{ color: MUTED }}>
        {label}
      </span>
      <div className="flex min-w-0 flex-col items-end gap-1">
        {list.map(([currency, amount]) => {
          const color = signed
            ? amount > 0
              ? GREEN_TRANSACTION
              : amount < 0
                ? RED
                : MUTED
            : amount > 0
              ? toneColor
              : MUTED;
          return (
            <div key={currency} className="flex shrink-0 items-center gap-1.5">
              <span
                className="text-base font-medium tabular-nums"
                style={{ color }}
              >
                {signed ? formatSignedAmount(amount) : formatAmount(amount)}
              </span>
              <CurrencyChip code={currency} tone={tone} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

type PlanSnapshotCollapsibleSectionProps = {
  title: string;
  incomeByCurrency: Record<string, number>;
  expenseByCurrency: Record<string, number>;
  expanded: boolean;
  onExpandedChange: (next: boolean) => void;
  children: ReactNode;
  /** Показывать суммы со знаком (для дельты сравнения). */
  signedAmounts?: boolean;
};

/** Раздел среза: заголовок + итоги + раскрытие детализированных карточек. */
export function PlanSnapshotCollapsibleSection({
  title,
  incomeByCurrency,
  expenseByCurrency,
  expanded,
  onExpandedChange,
  children,
  signedAmounts = false,
}: PlanSnapshotCollapsibleSectionProps) {
  return (
    <section className="flex flex-col gap-3">
      <div
        className="relative w-full overflow-hidden rounded-lg outline-none"
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <div className="flex flex-col gap-3 px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="min-w-0 text-lg font-medium leading-8" style={{ color: ACTIVE_TEXT_DARK }}>
              {title}
            </h2>
            <Button
              type="button"
              variant="glass"
              size="sm"
              aria-expanded={expanded}
              onClick={() => onExpandedChange(!expanded)}
              className="h-8 shrink-0 gap-1.5 rounded-[9px] border-0 px-3"
              style={GLASS_BUTTON_STYLE}
            >
              {expanded ? "Скрыть детали" : "Показать детали"}
              <Image
                src="/images/navigation/expand.png"
                width={16}
                height={16}
                alt=""
                unoptimized
                className={cn("size-4 object-contain", expanded && "rotate-180")}
              />
            </Button>
          </div>
          <AmountRow
            label="Доходы"
            byCurrency={incomeByCurrency}
            tone="income"
            signed={signedAmounts}
          />
          <AmountRow
            label="Расходы"
            byCurrency={expenseByCurrency}
            tone="expense"
            signed={signedAmounts}
          />
        </div>
      </div>

      {expanded ? <div className="flex flex-col gap-3">{children}</div> : null}
    </section>
  );
}
