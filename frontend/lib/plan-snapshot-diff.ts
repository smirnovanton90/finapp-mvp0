import type { PlanSnapshotDiffChangeKind, PlanSnapshotDiffItem } from "@/lib/api";
import { formatAmount } from "@/lib/item-utils";

export const DIFF_SECTION_TITLES: Record<string, string> = {
  plans: "Планы платежей",
  planned_transactions: "Плановые операции",
  budgets: "Бюджеты",
};

export const DIFF_KIND_LABEL: Record<PlanSnapshotDiffChangeKind, string> = {
  added: "Добавлено",
  removed: "Удалено",
  changed: "Изменено",
};

const FIELD_LABELS: Record<string, string> = {
  name: "Название",
  direction: "Направление",
  comment: "Комментарий",
  plan_id: "План",
  date: "Дата",
  amount_minor: "Сумма",
  currency: "Валюта",
  category_id: "Категория",
  status: "Статус",
  parent_id: "Родитель",
  is_split_parent: "Сплит",
  period: "Период",
  amount_rub: "Сумма",
  custom_start_date: "Начало",
  custom_end_date: "Конец",
};

const DIRECTION_LABEL: Record<string, string> = {
  INCOME: "Доход",
  EXPENSE: "Расход",
  TRANSFER: "Перевод",
};

const STATUS_LABEL: Record<string, string> = {
  CONFIRMED: "Подтверждена",
  UNCONFIRMED: "Не подтверждена",
  REALIZED: "Реализована",
  SKIPPED: "Пропущена",
};

const PERIOD_LABEL: Record<string, string> = {
  WEEKLY: "Неделя",
  MONTHLY: "Месяц",
  YEARLY: "Год",
  CUSTOM: "Свой период",
};

export function diffFieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function formatDiffScalar(
  field: string,
  value: unknown,
  context?: { currency?: string }
): string {
  if (value == null || value === "") return "—";
  if (field === "direction") {
    return DIRECTION_LABEL[String(value)] ?? String(value);
  }
  if (field === "status") {
    return STATUS_LABEL[String(value)] ?? String(value);
  }
  if (field === "period") {
    return PERIOD_LABEL[String(value)] ?? String(value);
  }
  if (field === "amount_minor" || field === "amount_rub") {
    const amount = Number(value) || 0;
    const currency =
      field === "amount_rub"
        ? "RUB"
        : (context?.currency || "RUB").toUpperCase();
    return `${formatAmount(amount)} ${currency}`;
  }
  if (field === "is_split_parent") {
    return value ? "Да" : "Нет";
  }
  if (field === "date" || field === "custom_start_date" || field === "custom_end_date") {
    const raw = String(value).slice(0, 10);
    const parsed = Date.parse(`${raw}T12:00:00`);
    if (!Number.isFinite(parsed)) return raw;
    return new Date(parsed).toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  if (field === "plan_id" || field === "category_id" || field === "parent_id") {
    return String(value);
  }
  return String(value);
}

export function diffItemTitle(
  item: PlanSnapshotDiffItem,
  section: string,
  options?: { categoryNameById?: Map<number, string>; planNameById?: Map<number, string> }
): string {
  const entity = (item.to_entity ?? item.from_entity ?? {}) as Record<string, unknown>;
  if (section === "plans" || section === "budgets") {
    const name = String(entity.name ?? "").trim();
    if (name) return name;
  }
  if (section === "planned_transactions") {
    const planId = entity.plan_id != null ? Number(entity.plan_id) : null;
    const planName =
      planId != null ? options?.planNameById?.get(planId) : undefined;
    const categoryId =
      entity.category_id != null ? Number(entity.category_id) : null;
    const categoryName =
      categoryId != null
        ? options?.categoryNameById?.get(categoryId)
        : undefined;
    const amount = formatDiffScalar("amount_minor", entity.amount_minor, {
      currency: String(entity.currency || "RUB"),
    });
    const date = formatDiffScalar("date", entity.date);
    const parts = [
      planName || (planId != null ? `План #${planId}` : "Без плана"),
      categoryName,
      `${amount} · ${date}`,
    ].filter(Boolean);
    return parts.join(" · ");
  }
  return `#${item.id}`;
}

export function formatSignedCount(value: number): string {
  if (value > 0) return `+${value}`;
  if (value < 0) return String(value);
  return "0";
}

export function formatSignedAmount(value: number): string {
  const abs = formatAmount(Math.abs(value));
  if (value > 0) return `+${abs}`;
  if (value < 0) return `−${abs}`;
  return abs;
}
