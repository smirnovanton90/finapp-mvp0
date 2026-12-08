"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { parseAiChatEntityRef } from "@/lib/ai-chat-entity-ref";
import { ACTIVE_TEXT_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

type AiChatLinkChipProps = {
  href: string;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
};

function chipTone(href: string): { backgroundColor: string; border: string } {
  const ref = parseAiChatEntityRef(href);
  if (ref?.kind === "category") {
    return {
      backgroundColor: "rgba(52, 211, 153, 0.10)",
      border: "rgba(52, 211, 153, 0.28)",
    };
  }
  if (ref?.kind === "asset") {
    return {
      backgroundColor: "rgba(127, 92, 255, 0.14)",
      border: "rgba(181, 174, 230, 0.32)",
    };
  }
  if (ref?.kind === "counterparty") {
    return {
      backgroundColor: "rgba(255, 141, 40, 0.12)",
      border: "rgba(255, 141, 40, 0.30)",
    };
  }
  if (ref?.kind === "transaction" || ref?.kind === "transactions") {
    return {
      backgroundColor: "rgba(108, 93, 215, 0.16)",
      border: "rgba(181, 174, 230, 0.28)",
    };
  }
  return {
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    border: "rgba(181, 174, 230, 0.22)",
  };
}

/** Internal app deep-link rendered as a soft entity chip inside AI chat markdown. */
export function AiChatLinkChip({ href, children, className, icon }: AiChatLinkChipProps) {
  const tone = chipTone(href);
  return (
    <Link
      href={href}
      className={cn(
        "my-0.5 mr-1 inline-flex max-w-full items-center gap-1.5 align-middle rounded-full",
        "px-2.5 py-1 text-sm font-normal leading-none no-underline transition-colors",
        "hover:brightness-110",
        className
      )}
      style={{
        backgroundColor: tone.backgroundColor,
        color: ACTIVE_TEXT_DARK,
        boxShadow: `inset 0 0 0 1px ${tone.border}`,
      }}
    >
      {icon ? (
        <span className="inline-flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-[5px]">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 truncate">{children}</span>
    </Link>
  );
}

export function isAiChatInternalHref(href: string | undefined | null): href is string {
  if (!href) return false;
  if (href.startsWith("/")) {
    return !href.startsWith("//");
  }
  try {
    if (typeof window === "undefined") return false;
    const url = new URL(href, window.location.origin);
    return url.origin === window.location.origin;
  } catch {
    return false;
  }
}

/** Normalize same-origin absolute URLs to path+search+hash for Next Link. */
export function toAiChatAppPath(href: string): string {
  if (href.startsWith("/")) return href;
  try {
    const url = new URL(href, typeof window !== "undefined" ? window.location.origin : "https://local");
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return href;
  }
}
