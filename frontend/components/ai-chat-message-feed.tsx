"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { FileText, Image as ImageIcon } from "lucide-react";

import {
  actualizationPayload,
  AiChatActualizationList,
} from "@/components/ai-chat-actualization-list";
import { AiChatCreatedCards } from "@/components/ai-chat-created-cards";
import {
  AiChatPlannedPaymentsList,
  AiChatUpcomingPaymentsList,
  plannedPaymentsPayload,
  upcomingPaymentsPayload,
} from "@/components/ai-chat-planned-payments-list";
import { AiChatBudgetAlerts, budgetAlertIds } from "@/components/ai-chat-budget-alerts";
import {
  AiChatDepositReminders,
  depositRemindersPayload,
} from "@/components/ai-chat-deposit-reminders";
import { AiChatRevealMarkdown } from "@/components/ai-chat-reveal-markdown";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { useCurrentUserPortrait } from "@/hooks/use-current-user-portrait";
import type { AiMessageOut, AiMessageUsage, AiPersonaOut } from "@/lib/api";
import { personaById } from "@/lib/ai-chat-personas";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  ACCENT_FILL_LIGHT_SOLID,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { chatPersonaAvatarPath } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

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
  return d.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ScrollDayChip({
  label,
  visible,
}: {
  label: string | null;
  visible: boolean;
}) {
  return (
    <div className="pointer-events-none sticky top-0 z-30 h-0 overflow-visible">
      <div className="flex justify-center pt-2">
        <span
          className={cn(
            "inline-flex items-center rounded-full bg-black px-3 py-1 text-xs font-medium leading-none text-white/90 transition-opacity duration-200",
            visible && label ? "opacity-100" : "opacity-0"
          )}
        >
          {label || "\u00a0"}
        </span>
      </div>
    </div>
  );
}

function formatTokenCount(value: number): string {
  return Math.max(0, Math.round(value || 0)).toLocaleString("ru-RU");
}

function formatCreditsMicro(micro: number): string {
  const value = Math.max(0, (micro || 0) / 1_000_000);
  return value.toLocaleString("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatCreditWord(micro: number): string {
  const value = Math.max(0, (micro || 0) / 1_000_000);
  if (!Number.isInteger(value)) return "кредита";
  const mod100 = Math.abs(value) % 100;
  const mod10 = Math.abs(value) % 10;
  if (mod100 >= 11 && mod100 <= 14) return "кредитов";
  if (mod10 === 1) return "кредит";
  if (mod10 >= 2 && mod10 <= 4) return "кредита";
  return "кредитов";
}

function MessageTokenUsage({ usage }: { usage: AiMessageUsage }) {
  const creditsMicro = usage.credits_micro || 0;
  if (!creditsMicro) return null;
  const total =
    usage.total_tokens ||
    usage.input_cache_tokens + usage.input_cache_miss_tokens + usage.output_tokens;
  const creditsText = `${formatCreditsMicro(creditsMicro)} ${formatCreditWord(creditsMicro)}`;
  const title = [
    `Стоимость ответа: ${creditsText}`,
    `input cache: ${formatTokenCount(usage.input_cache_tokens)}`,
    `input cache miss: ${formatTokenCount(usage.input_cache_miss_tokens)}`,
    `output: ${formatTokenCount(usage.output_tokens)}`,
    `всего токенов: ${formatTokenCount(total)}`,
  ].join("\n");
  return (
    <span
      className="text-[11px] font-normal leading-tight tabular-nums"
      style={{ color: PLACEHOLDER_COLOR_DARK }}
      title={title}
      data-testid="ai-message-credit-usage"
    >
      Стоимость: {creditsText}
    </span>
  );
}

function ChatMessageHeader({
  avatar,
  name,
  time,
  dateTime,
  align = "start",
  usage,
}: {
  avatar: ReactNode;
  name: string;
  time: string;
  dateTime: string;
  align?: "start" | "end";
  usage?: AiMessageUsage | null;
}) {
  return (
    <div
      className={cn(
        "flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1",
        align === "end" && "justify-end"
      )}
    >
      <span className="flex size-7 shrink-0 items-center justify-center">{avatar}</span>
      {name ? (
        <span className="text-sm font-medium leading-none" style={{ color: ACTIVE_TEXT_DARK }}>
          {name}
        </span>
      ) : null}
      {time ? (
        <time
          dateTime={dateTime}
          className="text-xs font-normal leading-none tabular-nums"
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          {time}
        </time>
      ) : null}
      {usage ? <MessageTokenUsage usage={usage} /> : null}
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
  const { photoUrl, initial, displayName } = useCurrentUserPortrait();
  const atts = message.attachments ?? [];
  const imageAtts = atts.filter(isAiChatImageAttachment);
  const chipAtts = atts.filter((att) => !isAiChatImageAttachment(att));
  const showBubble = Boolean(message.content) || chipAtts.length > 0;
  const time = formatMessageTime(message.created_at);

  return (
    <div
      data-ai-role="user"
      className={cn(
        "flex w-full min-w-0 flex-col items-end space-y-[8px] text-base font-normal leading-relaxed",
        animate && "ai-chat-user-enter"
      )}
    >
      <ChatMessageHeader
        align="end"
        name={displayName}
        time={time}
        dateTime={message.created_at}
        avatar={
          photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" className="size-7 rounded-full object-cover" />
          ) : (
            <span
              className="flex size-7 items-center justify-center rounded-full text-xs font-semibold text-white"
              style={{ backgroundColor: ACCENT }}
            >
              {initial}
            </span>
          )
        }
      />
      {imageAtts.length > 0 ? (
        <div className="flex max-w-[min(92%,42rem)] flex-wrap justify-end gap-[8px]">
          {imageAtts.map((att, idx) => {
            const mime =
              att.mime && att.mime.startsWith("image/") ? att.mime : "image/jpeg";
            return (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${message.id}-img-${att.filename}-${idx}`}
                src={`data:${mime};base64,${att.data_base64}`}
                alt={att.filename || ""}
                className="h-auto max-h-[240px] w-auto max-w-[min(100%,320px)] rounded-[12px] object-contain"
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.06)",
                  boxShadow: "0 0 0 1px rgba(197, 191, 241, 0.18)",
                }}
              />
            );
          })}
        </div>
      ) : null}
      {showBubble ? (
        <div
          className="max-w-[min(92%,42rem)] space-y-[8px] rounded-[9px] px-[15px] py-[12px] text-left"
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
  const actualization = actualizationPayload(message.ui_cards);
  const plannedPayments = plannedPaymentsPayload(message.ui_cards);
  const upcomingPayments = upcomingPaymentsPayload(message.ui_cards);
  const budgetAlerts = budgetAlertIds(message.ui_cards);
  const depositReminders = depositRemindersPayload(message.ui_cards);

  const createdCards = message.ui_cards?.filter(
    (card) =>
      card.kind !== "actualization" &&
      card.kind !== "planned_payments" &&
      card.kind !== "upcoming_payments" &&
      card.kind !== "budget_alerts" &&
      card.kind !== "deposit_reminders"
  );
  const hasBody =
    Boolean(message.content) ||
    Boolean(actualization) ||
    Boolean(plannedPayments) ||
    Boolean(upcomingPayments) ||
    Boolean(budgetAlerts) ||
    Boolean(depositReminders) ||
    Boolean(createdCards?.length) ||
    Boolean(quickReplies?.length && onQuickReply);

  return (
    <div
      data-ai-role="assistant"
      className={cn(
        "w-full min-w-0 space-y-[8px] text-base font-normal leading-relaxed",
        animate && "ai-chat-reply-enter"
      )}
      style={{ color: ACTIVE_TEXT_DARK }}
    >
      <ChatMessageHeader
        name={persona.display_name}
        time={time}
        dateTime={message.created_at}
        usage={message.usage}
        avatar={
          <Image
            src={chatPersonaAvatarPath(persona.id)}
            alt=""
            width={28}
            height={28}
            className="size-7 object-contain object-center"
          />
        }
      />
      {hasBody ? (
        <div
          className="w-fit max-w-[min(92%,42rem)] min-w-0 space-y-[8px] rounded-[9px] px-[15px] py-[12px] text-left"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          {message.content ? (
            <AiChatRevealMarkdown
              content={message.content}
              animate={Boolean(animate)}
              onDone={onAnimationDone}
            />
          ) : null}
          {actualization ? <AiChatActualizationList payload={actualization} /> : null}
          {plannedPayments ? <AiChatPlannedPaymentsList payload={plannedPayments} /> : null}
          {upcomingPayments ? (
            <AiChatUpcomingPaymentsList
              ids={upcomingPayments.ids}
              horizonDays={upcomingPayments.horizonDays}
            />
          ) : null}
          {budgetAlerts ? <AiChatBudgetAlerts ids={budgetAlerts} /> : null}
          {depositReminders ? <AiChatDepositReminders items={depositReminders} /> : null}
          <AiChatCreatedCards cards={createdCards} />
          {quickReplies?.length && onQuickReply ? (
            <QuickReplyChips
              replies={quickReplies}
              disabled={quickRepliesDisabled}
              onSelect={onQuickReply}
            />
          ) : null}
        </div>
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
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [scrollDay, setScrollDay] = useState<string | null>(null);
  const [scrollDayVisible, setScrollDayVisible] = useState(false);
  const scrollDayRef = useRef<string | null>(null);
  const scrollDayVisibleRef = useRef(false);

  useEffect(() => {
    const scroller = scrollParentRef.current;
    if (!scroller) return;
    let frame = 0;
    let hideTimer = 0;
    let userScrollUntil = 0;
    const markUserScroll = () => {
      userScrollUntil = performance.now() + 1500;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === "PageUp" ||
        event.key === "PageDown" ||
        event.key === "Home" ||
        event.key === "End" ||
        event.key === " "
      ) {
        markUserScroll();
      }
    };
    const update = () => {
      frame = 0;
      const root = listRef.current;
      if (!root) return;
      const top = scroller.getBoundingClientRect().top;
      const rows = [...root.querySelectorAll<HTMLElement>("[data-chat-msg]")];
      const visible = rows.find((row) => row.getBoundingClientRect().bottom > top + 8);
      const index = visible ? Number(visible.dataset.chatMsg) : -1;
      const message = index >= 0 ? messagesRef.current[index] : null;
      if (!message) {
        if (scrollDayVisibleRef.current) {
          scrollDayVisibleRef.current = false;
          setScrollDayVisible(false);
        }
        return;
      }
      const nextDay = formatMessageDayLabel(message.created_at);
      if (scrollDayRef.current !== nextDay) {
        scrollDayRef.current = nextDay;
        setScrollDay(nextDay);
      }
      if (!scrollDayVisibleRef.current) {
        scrollDayVisibleRef.current = true;
        setScrollDayVisible(true);
      }
    };
    const onScroll = () => {
      if (performance.now() > userScrollUntil) return;
      if (!frame) frame = requestAnimationFrame(update);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        scrollDayVisibleRef.current = false;
        setScrollDayVisible(false);
      }, 1000);
    };
    scroller.addEventListener("wheel", markUserScroll, { passive: true });
    scroller.addEventListener("touchmove", markUserScroll, { passive: true });
    scroller.addEventListener("pointerdown", markUserScroll);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      scroller.removeEventListener("wheel", markUserScroll);
      scroller.removeEventListener("touchmove", markUserScroll);
      scroller.removeEventListener("pointerdown", markUserScroll);
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(hideTimer);
      scrollDayVisibleRef.current = false;
      setScrollDayVisible(false);
    };
  }, [scrollParentRef]);

  const renderMessage = (m: AiMessageOut, index: number) => {
    return (
      <div key={m.id} data-chat-msg={index} className="space-y-[12px]">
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

  return (
    <div ref={listRef} className="space-y-[20px]">
      <ScrollDayChip label={scrollDay} visible={scrollDayVisible} />
      {header}
      {messages.map((m, index) => renderMessage(m, index))}
      {footer}
    </div>
  );
}
