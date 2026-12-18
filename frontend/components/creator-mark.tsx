"use client";

import { FinatikMark } from "@/components/finatik-mark";
import { UserAddedPortrait } from "@/components/user-added-portrait";
import { isFinatikSource } from "@/lib/entity-source";

/** Метка автора: портрет пользователя или иконка Финатика. */
export function CreatorMark({
  source,
  showMine = false,
  size = 28,
}: {
  source?: string | null;
  showMine?: boolean;
  size?: number;
}) {
  if (isFinatikSource(source)) return <FinatikMark size={size} />;
  if (showMine) return <UserAddedPortrait size={size} />;
  return null;
}
