import type {
  PlanSnapshotListItem,
  PlanSnapshotPeriodType,
  PlanSnapshotReason,
} from "@/lib/api";

const PERIOD_TYPE_LABELS: Record<PlanSnapshotPeriodType, string> = {
  WEEKLY: "недели",
  MONTHLY: "месяца",
  YEARLY: "года",
};

function formatPeriodKeyLabel(
  periodType: PlanSnapshotPeriodType | null | undefined,
  periodKey: string | null | undefined
): string | null {
  if (!periodKey) return null;
  if (periodType === "YEARLY") return periodKey;
  if (periodType === "MONTHLY") {
    const [y, m] = periodKey.split("-").map(Number);
    if (!y || !m) return periodKey;
    const label = new Date(y, m - 1, 1).toLocaleDateString("ru-RU", {
      month: "long",
      year: "numeric",
    });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  if (periodType === "WEEKLY") {
    const match = /^(\d{4})-W(\d{2})$/.exec(periodKey);
    if (!match) return periodKey;
    return `Неделя ${Number(match[2])}, ${match[1]}`;
  }
  return periodKey;
}

export function formatSnapshotAsOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatSnapshotHeroDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  const dayMonth = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const time = date.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dayMonth}, ${time}`;
}

export function snapshotReasonTitle(
  reason: PlanSnapshotReason,
  opts?: {
    label?: string | null;
    periodType?: PlanSnapshotPeriodType | null;
    periodKey?: string | null;
  }
): string {
  const custom = opts?.label?.trim();
  if (custom) return custom;
  if (reason === "period_start") {
    const period = opts?.periodType ? PERIOD_TYPE_LABELS[opts.periodType] : null;
    const base = period ? `Начало ${period}` : "Начало периода";
    const keyLabel = formatPeriodKeyLabel(opts?.periodType, opts?.periodKey);
    return keyLabel ? `${base} · ${keyLabel}` : base;
  }
  if (reason === "on_change") return "Ежедневный срез";
  if (reason === "manual") return "Ручной срез";
  return "Срез плана";
}

export function formatSnapshotCardTitle(snap: PlanSnapshotListItem): string {
  return snapshotReasonTitle(snap.reason, {
    label: snap.label,
    periodType: snap.period_type,
    periodKey: snap.period_key,
  });
}

export function formatSnapshotOptionLabel(snap: PlanSnapshotListItem): string {
  const when = formatSnapshotAsOf(snap.as_of);
  return `${formatSnapshotCardTitle(snap)} · ${when}`;
}

export function plannedStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "REALIZED":
      return "Реализована";
    case "SKIPPED":
      return "Не состоялась";
    case "CONFIRMED":
      return "Подтверждена";
    case "UNCONFIRMED":
      return "В плане";
    default:
      return status?.trim() || "В плане";
  }
}
