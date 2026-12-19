"use client";

import Link from "next/link";

export const CHAT_CARD_LIMIT = 5;

/** Если сущностей больше пяти, карточки не показываем и даём ссылку на просмотр. */
export function AiChatViewLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex text-base underline underline-offset-2"
      style={{ color: "#B5AEE6" }}
    >
      Посмотреть все
    </Link>
  );
}
