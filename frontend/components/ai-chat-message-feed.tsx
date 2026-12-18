"use client";

import { useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import Image from "next/image";
import { FileText, Image as ImageIcon } from "lucide-react";

import { AiChatCreatedCards } from "@/components/ai-chat-created-cards";
import { AiChatRevealMarkdown } from "@/components/ai-chat-reveal-markdown";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import type { AiMessageOut, AiPersonaOut } from "@/lib/api";
import { personaById } from "@/lib/ai-chat-personas";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  ACCENT_FILL_LIGHT_SOLID,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

const VIRTUALIZE_AFTER = 48;

function isAiChatImageAttachment(att: {
  kind?: string | null;
  mime?: string | null;
  data_base64?: string | null;
}): boolean {
  return (
    (att.kind === "image" || (att.mime || "").startsWith("image/")) &&
    Boolean(att.data_base64)
  );
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatMessageDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startThat = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayDiff = Math.round(
    (startToday.getTime() - startThat.getTime()) / 86_400_000
  );
  if (dayDiff === 0) return "Сегодня";
  if (dayDiff === 1) return "Вчера";
  return d.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const time = d.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) return time;
  const date = d.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
  return `${date} ${time}`;
}

function DaySeparator({ iso }: { iso: string }) {
  const label = formatMessageDayLabel(iso);
  if (!label) return null;
  return (
    <div className="flex w-full items-center justify-center py-1" aria-hidden={false}>
      <span
        className="rounded-full px-3 py-1 text-xs font-medium"
        style={{
          backgroundColor: "rgba(108, 93, 215, 0.18)",
          color: PLACEHOLDER_COLOR_DARK,
        }}
      >
        {label}
      </span>
    </div>
  );
}

function UserChatMessage({
  message,
  animate,
}: {
  message: AiMessageOut;
  animate?: boolean;
}) {
  const atts = message.attachments ?? [];
  const imageAtts = atts.filter(isAiChatImageAttachment);
  const chipAtts = atts.filter((att) => !isAiChatImageAttachment(att));
  const showBubble = Boolean(message.content) || chipAtts.length > 0;
  const time = formatMessageTime(message.created_at);

  return (
    <div
      className={cn(
        "flex w-full flex-col items-end gap-[6px]",
        animate && "ai-chat-user-enter"
      )}
    >
      {imageAtts.length > 0 ? (
        <div className="flex w-full max-w-[min(92%,28rem)] flex-wrap justify-end gap-[6px]">
          {imageAtts.map((att, idx) => {
            const mime =
              att.mime && att.mime.startsWith("image/") ? att.mime : "image/jpeg";
            return (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${message.id}-img-${att.filename}-${idx}`}
                src={`data:${mime};base64,${att.data_base64}`}
                alt=""
                className="max-h-80 w-full rounded-[16px] object-contain shadow-sm"
                style={{ backgroundColor: "rgba(0,0,0,0.2)" }}
              />
            );
          })}
        </div>
      ) : null}
      {showBubble ? (
        <div
          className="max-w-[min(92%,42rem)] space-y-[8px] rounded-[9px] px-[15px] py-[10px] text-base font-normal leading-relaxed text-left"
          style={{
            backgroundColor: ACCENT,
            color: "#FFFFFF",
          }}
        >
          {chipAtts.length > 0 ? (
            <div className="flex flex-wrap gap-[6px]">
              {chipAtts.map((att, idx) => (
                <span
                  key={`${message.id}-file-${att.filename}-${idx}`}
                  className="inline-flex size-14 items-center justify-center rounded-[12px]"
                  style={{ backgroundColor: "rgba(255, 255, 255, 0.18)" }}
                  title={att.filename}
                >
                  {att.kind === "image" || (att.mime || "").startsWith("image/") ? (
                    <ImageIcon className="size-7 shrink-0" strokeWidth={1.5} />
                  ) : (
                    <FileText className="size-7 shrink-0" strokeWidth={1.5} />
                  )}
                </span>
              ))}
            </div>
          ) : null}
          {message.content ? (
            <div className="whitespace-pre-wrap break-words">{message.content}</div>
          ) : null}
        </div>
      ) : null}
      {time ? (
        <time
          dateTime={message.created_at}
          className="px-1 text-xs font-normal tabular-nums"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {time}
        </time>
      ) : null}
    </div>
  );
}

export function QuickReplyChips({
  replies,
  disabled,
  onSelect,
}: {
  replies: string[];
  disabled?: boolean;
  onSelect: (reply: string) => void;
}) {
  if (!replies.length) return null;
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {replies.map((reply) => (
        <MobileTapScale key={reply} as="span" className="inline-flex">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSelect(reply)}
            className="min-h-10 rounded-[9px] border-0 px-3 py-2 text-left text-sm font-medium leading-snug text-white disabled:opacity-50"
            style={{ backgroundColor: ACCENT }}
          >
            {reply}
          </button>
        </MobileTapScale>
      ))}
    </div>
  );
}

function AssistantChatMessage({
  message,
  persona,
  animate,
  onAnimationDone,
  quickReplies,
  quickRepliesDisabled,
  onQuickReply,
}: {
  message: AiMessageOut;
  persona: AiPersonaOut;
  animate?: boolean;
  onAnimationDone?: () => void;
  quickReplies?: string[];
  quickRepliesDisabled?: boolean;
  onQuickReply?: (reply: string) => void;
}) {
  const time = formatMessageTime(message.created_at);

  return (
    <div
      data-ai-role="assistant"
      className={cn(
        "w-full min-w-0 space-y-[8px] px-0.5 text-base font-normal leading-relaxed",
        animate && "ai-chat-reply-enter"
      )}
      style={{ color: ACTIVE_TEXT_DARK }}
    >
      <div className="flex items-center gap-2">
        <span
          className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <Image
            src={AI_ASSISTANT_ICON_PATH}
            alt=""
            width={22}
            height={22}
            className="size-[22px] object-contain"
          />
        </span>
        <span className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {persona.display_name}
        </span>
        {time ? (
          <time
            dateTime={message.created_at}
            className="text-xs font-normal tabular-nums"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {time}
          </time>
        ) : null}
      </div>
      {message.content ? (
        <AiChatRevealMarkdown
          content={message.content}
          animate={Boolean(animate)}
          onDone={onAnimationDone}
        />
      ) : null}
      <AiChatCreatedCards cards={message.ui_cards} />
      {quickReplies?.length && onQuickReply ? (
        <QuickReplyChips
          replies={quickReplies}
          disabled={quickRepliesDisabled}
          onSelect={onQuickReply}
        />
      ) : null}
    </div>
  );
}

export function AiChatMessageFeed({
  messages,
  personas,
  animateReplyIds,
  animateUserIds,
  onClearReplyAnimation,
  scrollParentRef,
  header,
  footer,
}: {
  messages: AiMessageOut[];
  personas: AiPersonaOut[];
  animateReplyIds: Set<number>;
  animateUserIds?: Set<number>;
  onClearReplyAnimation: (id: number) => void;
  scrollParentRef: React.RefObject<HTMLDivElement | null>;
  header?: ReactNode;
  footer?: ReactNode;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const useVirtual = messages.length >= VIRTUALIZE_AFTER;

  const virtualizer = useVirtualizer({
    count: useVirtual ? messages.length : 0,
    getScrollElement: () => scrollParentRef.current,
    // Завышенный estimate: заниженный даёт «открытие посередине» и недоезд кнопки вниз
    // (реальные ответы с таблицами сильно выше 140px).
    estimateSize: () => 280,
    overscan: 16,
    measureElement:
      typeof window !== "undefined" &&
      typeof window.ResizeObserver !== "undefined"
        ? (el) => el.getBoundingClientRect().height
        : undefined,
  });

  const renderMessage = (m: AiMessageOut, index: number) => {
    const prev = index > 0 ? messages[index - 1] : null;
    const showDay =
      !prev || dayKey(prev.created_at) !== dayKey(m.created_at);

    return (
      <div key={m.id} className="space-y-[12px]">
        {showDay ? <DaySeparator iso={m.created_at} /> : null}
        {m.role === "user" ? (
          <UserChatMessage
            message={m}
            animate={animateUserIds?.has(m.id)}
          />
        ) : (
          <AssistantChatMessage
            message={m}
            persona={personaById(personas, m.persona_id)}
            animate={animateReplyIds.has(m.id)}
            onAnimationDone={() => onClearReplyAnimation(m.id)}
          />
        )}
      </div>
    );
  };

  if (!useVirtual) {
    return (
      <div ref={listRef} className="space-y-[20px]">
        {header}
        {messages.map((m, index) => renderMessage(m, index))}
        {footer}
      </div>
    );
  }

  const items = virtualizer.getVirtualItems();
  return (
    <div ref={listRef} className="w-full">
      {header ? <div className="mb-4">{header}</div> : null}
      <div
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map((virtualRow) => {
          const m = messages[virtualRow.index];
          return (
            <div
              key={m.id}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              className="absolute left-0 top-0 w-full pb-5"
              style={{
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {renderMessage(m, virtualRow.index)}
            </div>
          );
        })}
      </div>
      {footer ? <div className="mt-2 space-y-[20px]">{footer}</div> : null}
    </div>
  );
}
