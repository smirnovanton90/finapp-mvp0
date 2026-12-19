"use client";

import Link from "next/link";

import { AiChatViewLink, CHAT_CARD_LIMIT } from "@/components/ai-chat-card-limit";
import type { AiEntityCard } from "@/lib/api";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export type DepositReminderItem = {
  id: number;
  name: string;
  endDate: string;
  kind: "ADVANCE" | "END";
};

export function depositRemindersPayload(
  cards: AiEntityCard[] | undefined
): DepositReminderItem[] | null {
  const card = cards?.find((entry) => entry.kind === "deposit_reminders");
  const raw = card?.payload?.items;
  if (!Array.isArray(raw)) return null;
  const items: DepositReminderItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const id = typeof row.id === "number" ? row.id : Number(row.id);
    if (!Number.isFinite(id) || id <= 0 || typeof row.name !== "string") continue;
    items.push({
      id,
      name: row.name,
      endDate: typeof row.end_date === "string" ? row.end_date : "",
      kind: row.kind === "END" ? "END" : "ADVANCE",
    });
  }
  return items.length ? items : null;
}

function formatEndDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function AiChatDepositReminders({ items }: { items: DepositReminderItem[] }) {
  if (items.length > CHAT_CARD_LIMIT) {
    return <AiChatViewLink href="/assets" />;
  }
  return (
    <div className="flex flex-col gap-2 pt-1">
      {items.map((item) => (
        <Link
          key={`${item.id}-${item.kind}`}
          href={`/assets/${item.id}`}
          className="rounded-[10px] px-3 py-2"
          style={{ backgroundColor: "rgba(108, 93, 215, 0.16)" }}
        >
          <span className="block text-base" style={{ color: ACTIVE_TEXT_DARK }}>
            {item.name}
          </span>
          <span className="block text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {item.kind === "END"
              ? "Срок сегодня. Можно продлить, закрыть или перевести деньги."
              : `Окончание ${formatEndDate(item.endDate)}. Можно продлить, закрыть или перевести деньги.`}
          </span>
        </Link>
      ))}
    </div>
  );
}
