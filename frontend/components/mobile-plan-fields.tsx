"use client";

import Image from "next/image";

import { MobileFieldChoiceButton } from "@/components/mobile-field-flow-shell";
import { MobileSearchField } from "@/components/mobile-search-field";
import { TxCommentField } from "@/components/mobile-transaction-fields";
import type { PlanDirection } from "@/lib/api";
import { calendarIconPath, transactionKindIconPath } from "@/lib/image-paths";

export type PlanFieldId = "direction" | "name" | "comment";

export const PLAN_FIELD_META: Record<
  PlanFieldId,
  { title: string; description: string; editLabel: string }
> = {
  direction: {
    title: "Вид плана платежей",
    description: "Это план платежей по доходам или расходам?",
    editLabel: "Тип",
  },
  name: {
    title: "Как назвать план платежей?",
    description: "Например: аренда, зарплата или платежи по ипотеке.",
    editLabel: "Название",
  },
  comment: {
    title: "Добавите комментарий?",
    description: "Любая заметка, чтобы позже было понятнее, что это за план платежей.",
    editLabel: "Комментарий",
  },
};

export function PlanNameField({
  value,
  onChange,
  onSubmit,
  direction,
  autoFocus = true,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  direction: PlanDirection | null;
  autoFocus?: boolean;
}) {
  return (
    <MobileSearchField
      value={value}
      onChange={onChange}
      autoFocus={autoFocus}
      showSearchIcon={false}
      leading={
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={calendarIconPath()}
          alt=""
          width={20}
          height={20}
          className="size-5 object-contain"
        />
      }
      placeholder={
        direction === "INCOME"
          ? "Например: Зарплата"
          : "Например: Аренда квартиры"
      }
      aria-label="Название плана платежей"
      clearAriaLabel="Очистить название"
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmit?.();
      }}
    />
  );
}

export function PlanDirectionField({
  value,
  onChange,
}: {
  value: PlanDirection | null;
  onChange: (value: PlanDirection) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MobileFieldChoiceButton
        selected={value === "INCOME"}
        title="Доход"
        description="Зарплата, дивиденды, аренда от сдачи"
        icon={
          <Image
            src={transactionKindIconPath("income")}
            alt=""
            width={40}
            height={40}
            unoptimized
            className="size-10 object-contain"
          />
        }
        onClick={() => onChange("INCOME")}
      />
      <MobileFieldChoiceButton
        selected={value === "EXPENSE"}
        title="Расход"
        description="Аренда, ипотека, регулярные платежи"
        icon={
          <Image
            src={transactionKindIconPath("expense")}
            alt=""
            width={40}
            height={40}
            unoptimized
            className="size-10 object-contain"
          />
        }
        onClick={() => onChange("EXPENSE")}
      />
    </div>
  );
}

export function PlanCommentField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return <TxCommentField value={value} onChange={onChange} />;
}

export const PLAN_DIRECTION_LABELS: Record<PlanDirection, string> = {
  INCOME: "Доход",
  EXPENSE: "Расход",
};
