"use client";

import { useEffect, useState } from "react";

import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Фазы ожидания ответа — без стрима tools с бэка показываем правдоподобный прогресс. */
const THINKING_PHASES: { afterMs: number; lines: string[] }[] = [
  {
    afterMs: 0,
    lines: ["Читаю сообщение…", "Думаю над запросом…", "Разбираюсь, что нужно…"],
  },
  {
    afterMs: 2500,
    lines: [
      "Смотрю ваши счета и активы…",
      "Сверяю операции…",
      "Собираю контекст…",
      "Ищу подходящие данные…",
    ],
  },
  {
    afterMs: 7000,
    lines: [
      "Считаю цифры…",
      "Проверяю детали…",
      "Ищу в интернете…",
      "Сверяю источники…",
      "Копаюсь глубже…",
    ],
  },
  {
    afterMs: 14000,
    lines: [
      "Ещё чуть-чуть…",
      "Почти готово…",
      "Собираю ответ…",
      "Формулирую результат…",
    ],
  },
];

function lineForElapsed(elapsedMs: number, tick: number): string {
  let phase = THINKING_PHASES[0];
  for (const p of THINKING_PHASES) {
    if (elapsedMs >= p.afterMs) phase = p;
  }
  return phase.lines[tick % phase.lines.length];
}

type AiChatThinkingProps = {
  className?: string;
};

/** Индикатор ожидания ответа: shimmer + сменяющиеся статусы. */
export function AiChatThinking({ className }: AiChatThinkingProps) {
  const [startedAt] = useState(() => Date.now());
  const [elapsedMs, setElapsedMs] = useState(0);
  const [tick, setTick] = useState(0);
  const [visible, setVisible] = useState(true);
  const [line, setLine] = useState(() => lineForElapsed(0, 0));

  useEffect(() => {
    const elapsedTimer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 400);
    return () => window.clearInterval(elapsedTimer);
  }, [startedAt]);

  useEffect(() => {
    let fadeTimer: number | null = null;
    const rotateTimer = window.setInterval(() => {
      setVisible(false);
      if (fadeTimer != null) window.clearTimeout(fadeTimer);
      fadeTimer = window.setTimeout(() => {
        setTick((t) => t + 1);
        setVisible(true);
        fadeTimer = null;
      }, 180);
    }, 2200);
    return () => {
      window.clearInterval(rotateTimer);
      if (fadeTimer != null) window.clearTimeout(fadeTimer);
    };
  }, []);

  useEffect(() => {
    setLine(lineForElapsed(elapsedMs, tick));
  }, [elapsedMs, tick]);

  return (
    <div
      className={cn("flex w-full max-w-[420px] flex-col gap-3", className)}
      aria-live="polite"
      aria-busy
    >
      <div className="ai-advisor-magic" aria-hidden>
        <span className="ai-advisor-magic-line w-[88%]" />
        <span className="ai-advisor-magic-line w-[70%]" />
        <span className="ai-advisor-magic-line w-[52%]" />
      </div>
      <div className="flex items-center gap-2">
        <span className="ai-chat-thinking-dots" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        <p
          className={cn(
            "text-base font-normal italic transition-opacity duration-200",
            visible ? "opacity-100" : "opacity-0"
          )}
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {line}
        </p>
      </div>
    </div>
  );
}
