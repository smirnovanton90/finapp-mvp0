"use client";

import { useEffect, useRef, useState } from "react";

import { AiChatMarkdown } from "@/components/ai-chat-markdown";
import { cn } from "@/lib/utils";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Не режем markdown посередине code fence / строки таблицы. */
function snapRevealLength(full: string, rawLen: number): number {
  if (rawLen >= full.length) return full.length;
  let len = Math.max(0, Math.min(rawLen, full.length));
  const slice = full.slice(0, len);
  const fences = slice.match(/```/g);
  if (fences && fences.length % 2 === 1) {
    const close = full.indexOf("```", len);
    if (close >= 0) return Math.min(full.length, close + 3);
    return full.length;
  }
  if (len < full.length && full[len] !== "\n") {
    const nl = full.indexOf("\n", len);
    const remainingInLine = (nl < 0 ? full.length : nl) - len;
    if (remainingInLine > 0 && remainingInLine <= 24) {
      len = nl < 0 ? full.length : nl;
    }
  }
  return len;
}

type AiChatRevealMarkdownProps = {
  content: string;
  animate?: boolean;
  className?: string;
  onDone?: () => void;
};

/**
 * Появление ответа «как печать»: постепенно открываем markdown.
 * Без стрима с бэка — анимация уже готового текста.
 */
export function AiChatRevealMarkdown({
  content,
  animate = false,
  className,
  onDone,
}: AiChatRevealMarkdownProps) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const [visibleLen, setVisibleLen] = useState(() =>
    animate && !prefersReducedMotion() ? 0 : content.length
  );
  const [done, setDone] = useState(() => !animate || prefersReducedMotion());

  useEffect(() => {
    if (!animate || prefersReducedMotion()) {
      setVisibleLen(content.length);
      setDone(true);
      onDoneRef.current?.();
      return;
    }

    setVisibleLen(0);
    setDone(false);
    const total = content.length;
    const durationMs = Math.min(3200, Math.max(700, total * 8));
    const start = performance.now();
    let raf = 0;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      setVisibleLen(total);
      setDone(true);
      onDoneRef.current?.();
    };

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - t) * (1 - t);
      const next = snapRevealLength(content, Math.floor(eased * total));
      setVisibleLen(next);
      if (t < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        finish();
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [content, animate]);

  const shown = content.slice(0, visibleLen);

  return (
    <div className={cn(className)}>
      <AiChatMarkdown content={shown || "\u00a0"} />
      {!done ? (
        <span className="ai-chat-typing-caret" aria-hidden>
          ▍
        </span>
      ) : null}
    </div>
  );
}
