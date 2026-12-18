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
  context?: {
    currency?: string;
    planNameById?: Map<number, string>;
    categoryNameById?: Map<number, string>;
  }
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
  if (field === "plan_id") {
    const id = Number(value);
    const name = Number.isFinite(id)
      ? context?.planNameById?.get(id)
      : undefined;
    return name || String(value);
  }
  if (field === "category_id") {
    const id = Number(value);
    const name = Number.isFinite(id)
      ? context?.categoryNameById?.get(id)
      : undefined;
    return name || String(value);
  }
  if (field === "parent_id") {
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

type DiffFormatContext = {
  currency?: string;
  planNameById?: Map<number, string>;
  categoryNameById?: Map<number, string>;
};

function truncateText(value: string, max = 48): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

function normalizeBucketValue(field: string, value: unknown): unknown {
  if (
    field === "amount_minor" ||
    field === "amount_rub" ||
    field === "category_id" ||
    field === "plan_id" ||
    field === "parent_id"
  ) {
    if (value == null || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  if (typeof value === "string") return value.trim();
  return value;
}

function formatChangePair(
  field: string,
  fromValue: unknown,
  toValue: unknown,
  context?: DiffFormatContext
): string {
  const from = formatDiffScalar(field, fromValue, context);
  const to = formatDiffScalar(field, toValue, context);
  if (field === "comment") {
    return `«${truncateText(from)}» → «${truncateText(to)}»`;
  }
  if (field === "amount_minor" || field === "amount_rub") {
    // "724 RUB → 798 RUB" → "724 → 798 RUB"
    const currency =
      field === "amount_rub"
        ? "RUB"
        : (context?.currency || "RUB").toUpperCase();
    const fromAmount = formatDiffScalar(field, fromValue, {
      ...context,
      currency,
    }).replace(new RegExp(`\\s*${currency}$`), "");
    const toAmount = formatDiffScalar(field, toValue, {
      ...context,
      currency,
    }).replace(new RegExp(`\\s*${currency}$`), "");
    return `${fromAmount} → ${toAmount} ${currency}`;
  }
  return `${from} → ${to}`;
}

function formatCommentSummary(
  scope: "плана" | "платежа",
  fromValue: unknown,
  toValue: unknown,
  count?: number
): string {
  const from = formatDiffScalar("comment", fromValue);
  const to = formatDiffScalar("comment", toValue);
  const suffix =
    count != null && count > 1 ? ` (${paymentsCountLabel(count)})` : "";
  // Длинные тексты не читаются в карточке — достаточно факта обновления.
  if (from.length > 48 || to.length > 48) {
    return `Комментарий ${scope} обновлён${suffix}`;
  }
  return `Комментарий ${scope}: «${from}» → «${to}»${suffix}`;
}

function dayOfMonth(value: unknown): number | null {
  if (value == null || value === "") return null;
  const raw = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return null;
  const day = Number(match[3]);
  return Number.isFinite(day) ? day : null;
}

function countLabel(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${n} ${few}`;
  }
  return `${n} ${many}`;
}

function paymentsCountLabel(n: number): string {
  return countLabel(n, "платёж", "платежа", "платежей");
}

/**
 * Краткая человекочитаемая сводка изменений по группе (план + его платежи).
 * Одинаковые правки по серии платежей схлопываются; возвращает список строк.
 */
export function summarizeGroupChanges(
  planDiff: PlanSnapshotDiffItem | null | undefined,
  txDiffs: PlanSnapshotDiffItem[],
  context?: DiffFormatContext
): string[] {
  const lines: string[] = [];

  if (planDiff?.kind === "changed" && planDiff.changes.length > 0) {
    for (const change of planDiff.changes) {
      if (change.field === "comment") {
        lines.push(
          formatCommentSummary("плана", change.from_value, change.to_value)
        );
        continue;
      }
      lines.push(
        `${diffFieldLabel(change.field)}: ${formatChangePair(
          change.field,
          change.from_value,
          change.to_value,
          context
        )}`
      );
    }
  }

  const changedTxs = txDiffs.filter(
    (item) => item.kind === "changed" && item.changes.length > 0
  );
  const addedCount = txDiffs.filter((item) => item.kind === "added").length;
  const removedCount = txDiffs.filter((item) => item.kind === "removed").length;

  if (addedCount > 0) {
    lines.push(`Добавлено: ${paymentsCountLabel(addedCount)}`);
  }
  if (removedCount > 0) {
    lines.push(`Удалено: ${paymentsCountLabel(removedCount)}`);
  }

  if (changedTxs.length > 0) {
    type PairBucket = {
      field: string;
      fromValue: unknown;
      toValue: unknown;
      count: number;
      currency?: string;
    };
    const buckets = new Map<string, PairBucket>();

    for (const item of changedTxs) {
      const entity = (item.to_entity ?? item.from_entity ?? {}) as Record<
        string,
        unknown
      >;
      const currency = String(entity.currency || "RUB").toUpperCase();
      for (const change of item.changes) {
        const fromValue = normalizeBucketValue(
          change.field,
          change.from_value
        );
        const toValue = normalizeBucketValue(change.field, change.to_value);
        const key = JSON.stringify([change.field, fromValue, toValue]);
        const existing = buckets.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          buckets.set(key, {
            field: change.field,
            fromValue,
            toValue,
            count: 1,
            currency,
          });
        }
      }
    }

    const byField = new Map<string, PairBucket[]>();
    for (const bucket of buckets.values()) {
      const list = byField.get(bucket.field) ?? [];
      list.push(bucket);
      byField.set(bucket.field, list);
    }

    const fieldOrder = [
      "date",
      "amount_minor",
      "status",
      "comment",
      "category_id",
      "plan_id",
      "currency",
      "direction",
    ];
    const fields = [
      ...fieldOrder.filter((f) => byField.has(f)),
      ...Array.from(byField.keys()).filter((f) => !fieldOrder.includes(f)),
    ];

    for (const field of fields) {
      const fieldBuckets = byField.get(field) ?? [];
      const total = fieldBuckets.reduce((sum, b) => sum + b.count, 0);

      if (field === "date") {
        const dayPairs = fieldBuckets
          .map((b) => ({
            fromDay: dayOfMonth(b.fromValue),
            toDay: dayOfMonth(b.toValue),
            count: b.count,
          }))
          .filter(
            (p): p is { fromDay: number; toDay: number; count: number } =>
              p.fromDay != null && p.toDay != null
          );
        const covered = dayPairs.reduce((sum, p) => sum + p.count, 0);
        const uniqueDayShifts = new Map<string, number>();
        for (const pair of dayPairs) {
          const key = `${pair.fromDay}->${pair.toDay}`;
          uniqueDayShifts.set(
            key,
            (uniqueDayShifts.get(key) ?? 0) + pair.count
          );
        }
        if (
          uniqueDayShifts.size === 1 &&
          covered === total &&
          dayPairs.length > 0
        ) {
          const [shift] = uniqueDayShifts.keys();
          const [fromDay, toDay] = shift.split("->");
          lines.push(
            `Дата: с ${fromDay}-го на ${toDay}-е число (${paymentsCountLabel(total)})`
          );
          continue;
        }
        if (fieldBuckets.length === 1) {
          const only = fieldBuckets[0];
          lines.push(
            `Дата: ${formatChangePair(field, only.fromValue, only.toValue, context)}${
              only.count > 1 ? ` (${paymentsCountLabel(only.count)})` : ""
            }`
          );
          continue;
        }
        lines.push(`Дата изменена у ${paymentsCountLabel(total)}`);
        continue;
      }

      if (field === "comment") {
        if (fieldBuckets.length === 1) {
          const only = fieldBuckets[0];
          lines.push(
            formatCommentSummary(
              "платежа",
              only.fromValue,
              only.toValue,
              only.count
            )
          );
        } else {
          lines.push(
            `Комментарий платежа обновлён у ${paymentsCountLabel(total)}`
          );
        }
        continue;
      }

      if (fieldBuckets.length === 1) {
        const only = fieldBuckets[0];
        const pair = formatChangePair(
          field,
          only.fromValue,
          only.toValue,
          field === "amount_minor"
            ? { ...context, currency: only.currency }
            : context
        );
        lines.push(
          `${diffFieldLabel(field)}: ${pair}${
            only.count > 1 ? ` (${paymentsCountLabel(only.count)})` : ""
          }`
        );
        continue;
      }

      // Одинаковое отображение при разных сырых значениях — тоже схлопываем.
      if (field === "amount_minor") {
        const displayBuckets = new Map<string, PairBucket>();
        for (const bucket of fieldBuckets) {
          const display = formatChangePair(field, bucket.fromValue, bucket.toValue, {
            ...context,
            currency: bucket.currency,
          });
          const existing = displayBuckets.get(display);
          if (existing) existing.count += bucket.count;
          else displayBuckets.set(display, { ...bucket, count: bucket.count });
        }
        if (displayBuckets.size === 1) {
          const [display, only] = Array.from(displayBuckets.entries())[0];
          lines.push(
            `Сумма: ${display}${
              only.count > 1 ? ` (${paymentsCountLabel(only.count)})` : ""
            }`
          );
          continue;
        }
      }

      lines.push(
        `${diffFieldLabel(field)}: изменено у ${paymentsCountLabel(total)}`
      );
    }
  }

  return lines;
}

/** Полный список правок одной сущности (для одиночных карточек без группировки). */
export function changesNote(
  item: PlanSnapshotDiffItem,
  context?: DiffFormatContext
): string[] {
  if (item.kind === "added") return ["Добавлено"];
  if (item.kind === "removed") return ["Удалено"];
  if (item.kind !== "changed" || item.changes.length === 0) return [];
  return item.changes.map((change) => {
    if (change.field === "comment") {
      return formatCommentSummary("плана", change.from_value, change.to_value);
    }
    return `${diffFieldLabel(change.field)}: ${formatChangePair(
      change.field,
      change.from_value,
      change.to_value,
      context
    )}`;
  });
}
