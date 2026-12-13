"use client";

import {
  FormEvent,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  ChevronDown,
  FileText,
  Image as ImageIcon,
} from "lucide-react";

import { AppLoadingScreen } from "@/components/app-loading-screen";
import { AiChatComposerInput } from "@/components/ai-chat-composer-input";
import { AiChatHistoryStack } from "@/components/ai-chat-history-stack";
import { AiChatRevealMarkdown } from "@/components/ai-chat-reveal-markdown";
import { AiChatThinking } from "@/components/ai-chat-thinking";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useMobileKeyboardOpen } from "@/hooks/use-mobile-keyboard-open";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import {
  AiConnectionOut,
  AiMessageOut,
  AiThreadOut,
  createAiThread,
  deleteAiThread,
  fetchAiDeepseekConnection,
  fetchAiYandexConnection,
  fetchAiMessages,
  fetchAiThreads,
  patchAiThread,
  sendAiMessage,
} from "@/lib/api";
import {
  AI_CHAT_ACCEPT,
  AI_CHAT_MAX_FILES,
  isAiChatImageFile,
  makePendingAiChatFile,
  prepareAiChatAttachments,
  revokePendingAiChatFile,
  revokePendingAiChatFiles,
  type PendingAiChatFile,
  validateAiChatFile,
} from "@/lib/ai-chat-attachments";
import {
  availableAiModels,
  providerForModel,
  visionModelForProvider,
} from "@/lib/ai-chat-providers";
import { consumeSharedAiChatFiles } from "@/lib/ai-chat-share-target";
import {
  consumeAssistantHandoff,
  consumeAssistantPrompt,
} from "@/lib/assistant-prompt";
import { ASSISTANT_HOME_EVENT } from "@/lib/assistant-home";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  ACTIVE_TEXT_DARK,
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";

import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import { cn } from "@/lib/utils";

/** Шапка карточек-подсказок — как у мобильного виджета доходов/расходов. */
const SUGGESTION_CARD_HEADER_BG = "#4B4197";

const SUGGESTION_PROMPTS: {
  title: string;
  prompt: string;
  iconSrc: string;
}[] = [
  {
    title: "Отчёт за месяц",
    prompt: "Сформируй отчёт по доходам и расходам за последний месяц",
    iconSrc: "/images/assistant-prompts/monthly-report.png",
  },
  {
    title: "Сколько денег",
    prompt: "Сколько у меня сейчас денег на счетах?",
    iconSrc: "/images/assistant-prompts/balance.png",
  },
  {
    title: "Плановые операции",
    prompt: "Какие у меня плановые операции на ближайшее время?",
    iconSrc: "/images/assistant-prompts/scheduled.png",
  },
  {
    title: "Куда уходят деньги",
    prompt: "Покажи топ категорий расходов за последний месяц",
    iconSrc: "/images/assistant-prompts/spending.png",
  },
];

/** Смещение карточек в свёрнутом стэке (мобилка). */
const SUGGESTION_STACK_OFFSET_PX = 18;
/** Зазор между карточками в раскрытом стэке. */
const SUGGESTION_EXPANDED_GAP_PX = 12;
/** Фиксированная высота карточки: шапка 64 + текст 2 строки 68. */
const SUGGESTION_CARD_HEIGHT_PX = 132;
/** Длина свайпа вверх/вниз до полного раскрытия/сборки. */
const SUGGESTION_EXPAND_SWIPE_PX = 200;
/** Клик без свайпа: макс. сдвиг. */
const SUGGESTION_TAP_MAX_PX = 10;
/** Порог, после которого свайп дотягивается до полного раскрытия. */
const SUGGESTION_EXPAND_COMMIT = 0.32;

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function SuggestionPromptCardFace({
  item,
  /** Фиксированная высота — только для мобильного стэка. */
  compact = false,
}: {
  item: (typeof SUGGESTION_PROMPTS)[number];
  compact?: boolean;
}) {
  return (
    <>
      <span
        className={cn(
          "flex shrink-0 items-center gap-3 px-4 text-xl font-semibold leading-7",
          compact ? "h-16" : "min-h-16 py-3"
        )}
        style={{
          backgroundColor: SUGGESTION_CARD_HEADER_BG,
          color: ACTIVE_TEXT_DARK,
        }}
      >
        <Image
          src={item.iconSrc}
          alt=""
          width={36}
          height={36}
          unoptimized
          className="size-9 shrink-0 object-contain"
        />
        <span className={cn("min-w-0", compact ? "truncate" : "break-words whitespace-normal")}>
          {item.title}
        </span>
      </span>
      <span
        className={cn(
          "px-4 py-[14px] text-base font-normal leading-5 break-words whitespace-normal",
          compact
            ? "flex h-[68px] shrink-0 items-start line-clamp-2"
            : "block"
        )}
        style={{
          backgroundColor: ACCENT_FILL_LIGHT_SOLID,
          color: PLACEHOLDER_COLOR_DARK,
        }}
      >
        {item.prompt}
      </span>
    </>
  );
}

/** Мобилка: свайп вверх/вниз расправляет или собирает стэк; тап — раскрыть с анимацией. */
function SuggestionPromptCards({
  stacked,
  disabled,
  onSelect,
  onExpandChange,
}: {
  stacked: boolean;
  disabled?: boolean;
  onSelect: (prompt: string) => void;
  onExpandChange?: (expanded: boolean) => void;
}) {
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const expandedNotifyRef = useRef(false);
  const pointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    startProgress: number;
    active: boolean;
    dragging: boolean;
  } | null>(null);

  progressRef.current = progress;
  const fullyOpen = progress >= 0.995;
  const count = SUGGESTION_PROMPTS.length;
  const cardH = SUGGESTION_CARD_HEIGHT_PX;

  const notifyExpand = useCallback(
    (expanded: boolean) => {
      if (expandedNotifyRef.current === expanded) return;
      expandedNotifyRef.current = expanded;
      onExpandChange?.(expanded);
    },
    [onExpandChange]
  );

  const stopAnim = useCallback(() => {
    if (animFrameRef.current != null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const animateTo = useCallback(
    (target: number, durationMs = 320) => {
      stopAnim();
      if (target > 0.5) notifyExpand(true);
      const from = progressRef.current;
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs);
        const eased = 1 - (1 - t) ** 3;
        const next = lerp(from, target, eased);
        progressRef.current = next;
        setProgress(next);
        if (t < 1) {
          animFrameRef.current = window.requestAnimationFrame(tick);
        } else {
          animFrameRef.current = null;
          progressRef.current = target;
          setProgress(target);
          notifyExpand(target >= 0.995);
        }
      };
      animFrameRef.current = window.requestAnimationFrame(tick);
    },
    [notifyExpand, stopAnim]
  );

  useEffect(() => () => stopAnim(), [stopAnim]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    // После полного раскрытия жесты отдаём скроллу списка.
    if (fullyOpen) return;
    stopAnim();
    // Не notifyExpand на down: иначе второй стэк исчезает до анимации раскрытия.
    pointerRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startProgress: progressRef.current,
      active: true,
      dragging: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    if (!start?.active || start.id !== event.pointerId) return;
    const dy = event.clientY - start.startY;
    // Вверх — раскрыть, вниз — собрать (только пока стэк не раскрыт полностью).
    const delta = (-dy) / SUGGESTION_EXPAND_SWIPE_PX;
    const next = Math.max(0, Math.min(1, start.startProgress + delta));
    if (Math.abs(dy) >= SUGGESTION_TAP_MAX_PX) {
      start.dragging = true;
      suppressClickRef.current = true;
      if (next > 0.02) notifyExpand(true);
    }
    progressRef.current = next;
    setProgress(next);
  };

  const endPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    if (!start?.active || start.id !== event.pointerId) return;
    pointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    const dx = event.clientX - start.startX;
    const dy = event.clientY - start.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const wasDragging = start.dragging && absY >= SUGGESTION_TAP_MAX_PX;

    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);

    if (!wasDragging && absX < SUGGESTION_TAP_MAX_PX && absY < SUGGESTION_TAP_MAX_PX) {
      animateTo(1);
      return;
    }
    if (!wasDragging) return;

    const current = progressRef.current;
    if (current >= SUGGESTION_EXPAND_COMMIT) animateTo(1);
    else animateTo(0);
  };

  if (!stacked) {
    return (
      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {SUGGESTION_PROMPTS.map((item) => (
          <MobileTapScale key={item.title} className="block w-full overflow-hidden rounded-[10px]">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelect(item.prompt)}
              className="flex w-full flex-col overflow-hidden rounded-[10px] border-0 text-left outline-none transition-opacity disabled:pointer-events-none disabled:opacity-50"
            >
              <SuggestionPromptCardFace item={item} />
            </button>
          </MobileTapScale>
        ))}
      </div>
    );
  }

  const collapsedH = cardH + Math.max(0, count - 1) * SUGGESTION_STACK_OFFSET_PX;
  const expandedH = count * cardH + Math.max(0, count - 1) * SUGGESTION_EXPANDED_GAP_PX;
  const height = lerp(collapsedH, expandedH, progress);

  return (
    <div
      role="group"
      aria-label="Варианты вопросов"
      aria-expanded={fullyOpen}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      className={cn(
        "relative w-full select-none outline-none",
        disabled && "pointer-events-none opacity-50"
      )}
      style={{
        height,
        // Раскрытый список скроллится родителем; свёрнутый стэк забирает жест себе.
        touchAction: fullyOpen ? "pan-y" : "none",
      }}
    >
      {SUGGESTION_PROMPTS.map((item, index) => {
        const stackedTop = index * SUGGESTION_STACK_OFFSET_PX;
        const expandedTop = index * (cardH + SUGGESTION_EXPANDED_GAP_PX);
        const top = lerp(stackedTop, expandedTop, progress);
        const scale = lerp(1 - index * 0.03, 1, progress);
        const interactive = fullyOpen && !disabled;
        return (
          <div
            key={item.title}
            className="absolute left-0 right-0 h-[132px] overflow-hidden rounded-[10px] shadow-[0_8px_24px_rgba(0,0,0,0.35)] will-change-transform"
            style={{
              top,
              zIndex: count - index,
              transform: `scale(${scale})`,
              transformOrigin: "top center",
            }}
          >
            {interactive ? (
              <MobileTapScale className="block h-full w-full overflow-hidden rounded-[10px]">
                <button
                  type="button"
                  data-suggestion-card=""
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    onSelect(item.prompt);
                  }}
                  className="flex h-full w-full flex-col overflow-hidden rounded-[10px] border-0 text-left outline-none"
                >
                  <SuggestionPromptCardFace item={item} compact />
                </button>
              </MobileTapScale>
            ) : (
              <div className="pointer-events-none flex h-full w-full flex-col">
                <SuggestionPromptCardFace item={item} compact />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Высота нижнего fade ленты (mask → прозрачность, без чёрной заливки). */
const CHAT_BOTTOM_FADE_PX = 56;
/** Спейсер контента: больше градиента, чтобы последняя строка была выше поля ввода. */
const CHAT_BOTTOM_SPACER_PX = 112;

const AUTH_PRIMARY_BUTTON_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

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

function UserChatMessage({ message }: { message: AiMessageOut }) {
  const atts = message.attachments ?? [];
  const imageAtts = atts.filter(isAiChatImageAttachment);
  const chipAtts = atts.filter((att) => !isAiChatImageAttachment(att));
  const showBubble = Boolean(message.content) || chipAtts.length > 0;

  return (
    <div className="flex w-full flex-col items-end gap-[8px]">
      {imageAtts.length > 0 ? (
        <div className="flex max-w-[min(92%,20rem)] flex-wrap justify-end gap-[6px]">
          {imageAtts.map((att, idx) => {
            const mime =
              att.mime && att.mime.startsWith("image/") ? att.mime : "image/jpeg";
            return (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${message.id}-img-${att.filename}-${idx}`}
                src={`data:${mime};base64,${att.data_base64}`}
                alt={att.filename}
                className="max-h-52 max-w-full rounded-[12px] object-cover shadow-sm"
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
                  className="inline-flex max-w-full items-center gap-[6px] rounded-[8px] px-[8px] py-[4px] text-sm leading-relaxed"
                  style={{ backgroundColor: "rgba(255, 255, 255, 0.18)" }}
                >
                  {att.kind === "image" || (att.mime || "").startsWith("image/") ? (
                    <ImageIcon className="size-3.5 shrink-0" strokeWidth={1.5} />
                  ) : (
                    <FileText className="size-3.5 shrink-0" strokeWidth={1.5} />
                  )}
                  <span className="truncate">{att.filename}</span>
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

function AssistantPageInner() {
  const { status } = useSession();
  const { isDesktop } = useSidebar();
  const keyboardOpen = useMobileKeyboardOpen();
  const safeBottom = useStableSafeAreaBottom();
  const safeBottomCss =
    safeBottom == null ? "env(safe-area-inset-bottom, 0px)" : `${safeBottom}px`;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [connection, setConnection] = useState<AiConnectionOut | null>(null);
  const [yandexConnection, setYandexConnection] = useState<AiConnectionOut | null>(
    null
  );
  const [threads, setThreads] = useState<AiThreadOut[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AiMessageOut[]>([]);
  const [model, setModel] = useState("deepseek-chat");
  const [draft, setDraft] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingAiChatFile[]>([]);
  const [loading, setLoading] = useState(true);
  /** id треда, в котором сейчас ждём ответ (null = нигде). */
  const [sendingThreadId, setSendingThreadId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** На мобилке: какой стэк раскрыт — второй скрывается. */
  const [emptyStackFocus, setEmptyStackFocus] = useState<
    "prompts" | "history" | null
  >(null);
  /** Инкремент при возврате на главный экран — обе стопки монтируются свёрнутыми. */
  const [emptyStacksKey, setEmptyStacksKey] = useState(0);
  /** Кнопка «вниз», как в ChatGPT — когда лента не у низа. */
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  /** id ответов ассистента с анимацией появления (не при открытии истории). */
  const [animateReplyIds, setAnimateReplyIds] = useState<Set<number>>(
    () => new Set()
  );

  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesContentRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  /** После ответа ИИ — показать начало ответа, не уезжать в самый низ ленты. */
  const revealAssistantOnNextLayoutRef = useRef(false);
  const scrollInstantRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const sharedHandledRef = useRef(false);
  const promptHandledRef = useRef(false);
  const autoSendPayloadRef = useRef<{
    text: string;
    files: PendingAiChatFile[];
  } | null>(null);
  const autoSendAttemptedRef = useRef(false);
  const activeThreadIdRef = useRef<number | null>(null);
  activeThreadIdRef.current = activeThreadId;

  const anySending = sendingThreadId !== null;
  /**
   * «Финатик думает» только в чате-источнике запроса.
   * -1 — новый чат до ensureThread (activeThreadId ещё null).
   */
  const showThinking =
    sendingThreadId !== null &&
    (sendingThreadId === activeThreadId ||
      (sendingThreadId === -1 && activeThreadId === null));

  const markProgrammaticScroll = useCallback((settleMs: number) => {
    programmaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current != null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      programmaticScrollRef.current = false;
      programmaticScrollTimerRef.current = null;
    }, settleMs);
  }, []);

  const scrollChatToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const maxTop = () => Math.max(0, el.scrollHeight - el.clientHeight);
    const target = maxTop();
    stickToBottomRef.current = true;
    setShowJumpToBottom(false);
    // Уже у низа — не трогаем, иначе ResizeObserver + scroll дают цикл и вешают вкладку.
    if (Math.abs(el.scrollTop - target) < 2) return;

    if (behavior === "auto") {
      markProgrammaticScroll(32);
      el.scrollTop = target;
      return;
    }

    // Не ставить scrollTop в rAF — это убивает smooth и даёт скачок.
    markProgrammaticScroll(700);
    el.scrollTo({ top: target, behavior: "smooth" });
    if (programmaticScrollTimerRef.current != null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    // После анимации добить хвост, если браузер остановился чуть выше низа.
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      const end = maxTop();
      if (Math.abs(el.scrollTop - end) > 1) {
        el.scrollTop = end;
      }
      programmaticScrollRef.current = false;
      programmaticScrollTimerRef.current = null;
    }, 700);
  }, [markProgrammaticScroll]);

  const updateJumpToBottomVisibility = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) {
      setShowJumpToBottom(false);
      return;
    }
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = gap < CHAT_BOTTOM_SPACER_PX;
    stickToBottomRef.current = nearBottom;
    setShowJumpToBottom(!nearBottom && (messages.length > 0 || showThinking));
  }, [messages.length, showThinking]);

  /** Прокрутить к началу последнего ответа ассистента — без уезда в самый низ. */
  const scrollChatToLatestAssistant = useCallback(() => {
    const el = messagesScrollRef.current;
    const content = messagesContentRef.current;
    if (!el || !content) return;
    const nodes = content.querySelectorAll<HTMLElement>('[data-ai-role="assistant"]');
    const targetNode = nodes[nodes.length - 1];
    if (!targetNode) return;
    const elRect = el.getBoundingClientRect();
    const nodeRect = targetNode.getBoundingClientRect();
    const nextTop = Math.max(0, el.scrollTop + (nodeRect.top - elRect.top) - 8);
    if (Math.abs(el.scrollTop - nextTop) < 2) return;
    markProgrammaticScroll(480);
    el.scrollTo({ top: nextTop, behavior: "smooth" });
  }, [markProgrammaticScroll]);

  const modelOptions = useMemo(
    () =>
      availableAiModels({
        deepseek: Boolean(connection?.has_key),
        yandex: Boolean(yandexConnection?.has_key),
      }),
    [connection?.has_key, yandexConnection?.has_key]
  );

  const selectedProvider = useMemo(() => providerForModel(model), [model]);
  const hasAnyAiKey = Boolean(connection?.has_key || yandexConnection?.has_key);
  const selectedProviderReady =
    selectedProvider === "yandex"
      ? Boolean(yandexConnection?.has_key)
      : Boolean(connection?.has_key);

  useEffect(() => {
    if (!modelOptions.length) return;
    if (!modelOptions.some((m) => m.value === model)) {
      setModel(modelOptions[0].value);
    }
  }, [modelOptions, model]);

  const loadConnection = useCallback(async () => {
    const [conn, yandex] = await Promise.all([
      fetchAiDeepseekConnection(),
      fetchAiYandexConnection().catch(() => null as AiConnectionOut | null),
    ]);
    setConnection(conn);
    setYandexConnection(yandex);
    setModel((prev) => {
      if (conn?.has_key && conn.default_model) return conn.default_model;
      if (yandex?.has_key && yandex.default_model) return yandex.default_model;
      return prev;
    });
    return { conn, yandex };
  }, []);

  const loadThreads = useCallback(async () => {
    const list = await fetchAiThreads();
    const safe = Array.isArray(list) ? list : [];
    setThreads(safe);
    return safe;
  }, []);

  const loadMessages = useCallback(async (threadId: number) => {
    const list = await fetchAiMessages(threadId);
    const rows = Array.isArray(list) ? list : [];
    const visible = rows.filter(
      (m) =>
        m.role === "user" ||
        (m.role === "assistant" && !m.tool_calls_json)
    );
    setMessages(visible);
  }, []);

  useEffect(() => {
    if (status === "loading") return;
    if (status !== "authenticated") {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [connections] = await Promise.all([loadConnection(), loadThreads()]);
        if (cancelled) return;
        // По умолчанию — новый пустой диалог; список чатов на мобилке не открываем.
        setActiveThreadId(null);
        setMessages([]);
        setModel(
          connections?.conn?.default_model ||
            connections?.yandex?.default_model ||
            "deepseek-chat"
        );
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Ошибка загрузки");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, loadConnection, loadThreads]);

  useLayoutEffect(() => {
    if (revealAssistantOnNextLayoutRef.current) {
      revealAssistantOnNextLayoutRef.current = false;
      stickToBottomRef.current = false;
      scrollInstantRef.current = false;
      scrollChatToLatestAssistant();
      // После показа начала ответа — кнопка «вниз», если хвост ещё ниже.
      window.requestAnimationFrame(() => updateJumpToBottomVisibility());
      return;
    }
    if (!stickToBottomRef.current) return;
    const behavior: ScrollBehavior = scrollInstantRef.current ? "auto" : "smooth";
    scrollInstantRef.current = false;
    scrollChatToBottom(behavior);
  }, [
    messages,
    showThinking,
    pendingFiles,
    scrollChatToBottom,
    scrollChatToLatestAssistant,
    updateJumpToBottomVisibility,
  ]);

  // Пока ответ растёт (индикатор / markdown / карточки) — держим низ ленты.
  useEffect(() => {
    const content = messagesContentRef.current;
    if (!content) return;

    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (!stickToBottomRef.current) return;
      if (programmaticScrollRef.current) return;
      // Схлопываем частые RO-события в один кадр — иначе scroll↔layout цикл вешает WebKit/PWA.
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        scrollChatToBottom(showThinking ? "smooth" : "auto");
      });
    });
    ro.observe(content);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [showThinking, scrollChatToBottom]);

  const addPendingFiles = useCallback((files: File[]) => {
    if (!files.length) return;
    setPendingFiles((prev) => {
      const next = [...prev];
      const errors: string[] = [];
      for (const file of files) {
        if (next.length >= AI_CHAT_MAX_FILES) {
          errors.push(`Не больше ${AI_CHAT_MAX_FILES} файлов`);
          break;
        }
        const err = validateAiChatFile(file);
        if (err) {
          errors.push(err);
          continue;
        }
        const duplicate = next.some(
          (p) =>
            p.file.name === file.name &&
            p.file.size === file.size &&
            p.file.lastModified === file.lastModified
        );
        if (duplicate) continue;
        next.push(makePendingAiChatFile(file));
      }
      if (errors.length) {
        setError(errors[0]);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (promptHandledRef.current) return;
    if (searchParams.get("shared") === "1") return;

    const handoff = consumeAssistantHandoff();
    const fromPrompt = consumeAssistantPrompt(searchParams.get("prompt"));
    const pending = handoff?.prompt?.trim() || fromPrompt;
    const handoffFiles = handoff?.files?.filter(Boolean) ?? [];
    if (!pending && handoffFiles.length === 0) return;

    promptHandledRef.current = true;
    if (pending) {
      setDraft((prev) => (prev.trim() ? prev : pending));
    }
    if (handoffFiles.length) {
      addPendingFiles(handoffFiles);
    }
    if (handoff?.autoSend) {
      autoSendPayloadRef.current = {
        text: pending || "",
        files: handoffFiles.map((file) => makePendingAiChatFile(file)),
      };
      autoSendAttemptedRef.current = false;
    }
    router.replace("/assistant", { scroll: false });
  }, [searchParams, router, addPendingFiles]);

  useEffect(() => {
    if (searchParams.get("shared") !== "1") return;
    if (sharedHandledRef.current) return;
    sharedHandledRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const shared = await consumeSharedAiChatFiles();
        if (cancelled) return;
        if (shared.files.length) {
          addPendingFiles(shared.files);
        }
        const sharedText = [shared.title, shared.text, shared.url]
          .map((s) => (s || "").trim())
          .filter(Boolean)
          .join("\n");
        if (sharedText) {
          setDraft((prev) => (prev.trim() ? prev : sharedText));
        }
        if (!shared.files.length && !sharedText) {
          setError("Не удалось получить файл из «Поделиться». Откройте приложение как PWA и попробуйте снова.");
        }
      } catch {
        if (!cancelled) {
          setError("Не удалось открыть общий файл");
        }
      } finally {
        router.replace("/assistant", { scroll: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams, addPendingFiles, router]);

  const ensureThread = async (): Promise<number> => {
    if (activeThreadId) return activeThreadId;
    const provider = providerForModel(model);
    const t = await createAiThread({ model, provider });
    setThreads((prev) => [t, ...prev]);
    setActiveThreadId(t.id);
    return t.id;
  };

  const onSelectThread = async (id: number) => {
    // Сразу уходим с empty-state: иначе на время loadMessages снова вспыхивают пресеты.
    setEmptyStackFocus(null);
    setAnimateReplyIds(new Set());
    setActiveThreadId(id);
    setMessages([]);
    setError(null);
    setShowJumpToBottom(false);
    stickToBottomRef.current = true;
    const t = threads.find((x) => x.id === id);
    if (t?.model) setModel(t.model);
    try {
      await loadMessages(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить сообщения");
    }
  };

  /** Новый диалог без записи в API — тред создаётся при первой отправке (ensureThread). */
  const onNewThread = useCallback(() => {
    setEmptyStackFocus(null);
    setEmptyStacksKey((k) => k + 1);
    setAnimateReplyIds(new Set());
    setShowJumpToBottom(false);
    stickToBottomRef.current = true;
    setActiveThreadId(null);
    setMessages([]);
    setError(null);
    setDraft("");
    setPendingFiles((prev) => {
      revokePendingAiChatFiles(prev);
      return [];
    });
  }, []);

  useEffect(() => {
    const onHome = () => onNewThread();
    window.addEventListener(ASSISTANT_HOME_EVENT, onHome);
    return () => window.removeEventListener(ASSISTANT_HOME_EVENT, onHome);
  }, [onNewThread]);

  const onDeleteThread = async (id: number) => {
    try {
      await deleteAiThread(id);
      const next = threads.filter((t) => t.id !== id);
      setThreads(next);
      if (activeThreadId === id) {
        if (next[0]) {
          await onSelectThread(next[0].id);
        } else {
          setActiveThreadId(null);
          setMessages([]);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось удалить чат");
    }
  };

  const sendText = async (rawText: string, filesOverride?: PendingAiChatFile[]) => {
    const text = rawText.trim();
    const filesToSend = filesOverride ?? pendingFiles;
    if ((!text && filesToSend.length === 0) || anySending) return;
    const providerNow = providerForModel(model);
    const providerReady =
      providerNow === "yandex"
        ? Boolean(yandexConnection?.has_key)
        : Boolean(connection?.has_key);
    if (!providerReady) {
      setError(
        providerNow === "yandex"
          ? "Сначала сохраните ключ Яндекс AI Studio в личном кабинете"
          : "Сначала сохраните API-ключ DeepSeek в личном кабинете"
      );
      return;
    }
    // Пока нет id треда (новый чат) — помечаем «ожидание»; после ensureThread уточним id.
    setSendingThreadId(activeThreadId ?? -1);
    setError(null);
    stickToBottomRef.current = true;
    scrollInstantRef.current = true;

    let attachments: Awaited<ReturnType<typeof prepareAiChatAttachments>> = [];
    try {
      // Сначала готовим вложения (изображения/PDF → base64, текст → text).
      if (filesToSend.length > 0) {
        attachments = await prepareAiChatAttachments(filesToSend.map((p) => p.file));
        attachments = attachments.filter(
          (a) =>
            (a.kind === "image" && Boolean(a.data_base64)) ||
            (a.kind === "text" && (a.text || "").trim().length > 0)
        );
        if (!attachments.length) {
          throw new Error(
            "Не удалось подготовить файлы. Нужны изображения, PDF, CSV/TXT или текст вручную."
          );
        }
      }
    } catch (err) {
      setSendingThreadId(null);
      setError(err instanceof Error ? err.message : "Не удалось прочитать файл");
      return;
    }

    const hasImages = attachments.some((a) => a.kind === "image");
    const providerForSend = providerForModel(model);
    const visionModel = visionModelForProvider(providerForSend);
    const modelForSend = hasImages ? visionModel : model;

    const contentForApi =
      text ||
      (attachments.length
        ? attachments.length === 1
          ? `Прикрепляю «${attachments[0].filename}» — разбери и внеси операции.`
          : `Прикрепляю файлы (${attachments.length}) — разбери и внеси операции.`
        : "");

    setDraft("");
    setPendingFiles([]);
    if (hasImages && model !== visionModel) {
      setModel(visionModel);
    }
    const optimisticAttachments = attachments.map((a) => ({
      filename: a.filename,
      mime: a.mime,
      kind: a.kind,
      char_count: a.char_count,
      data_base64: a.kind === "image" ? a.data_base64 : null,
    }));
    const optimistic: AiMessageOut = {
      id: -Date.now(),
      role: "user",
      content: contentForApi || null,
      attachments: optimisticAttachments,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    requestAnimationFrame(() => scrollChatToBottom("auto"));
    let requestThreadId: number | null = activeThreadId;
    try {
      const threadId = await ensureThread();
      requestThreadId = threadId;
      setSendingThreadId(threadId);
      if (modelForSend) {
        await patchAiThread(threadId, {
          model: modelForSend,
          provider: providerForSend,
        }).catch(() => undefined);
      }
      const res = await sendAiMessage(threadId, {
        content: contentForApi,
        model: modelForSend,
        provider: providerForSend,
        attachments: attachments.length
          ? attachments.map((a) => ({
              filename: a.filename,
              mime: a.mime,
              kind: a.kind,
              text: a.kind === "text" ? a.text : "",
              data_base64: a.kind === "image" ? a.data_base64 : null,
              char_count: a.char_count,
            }))
          : undefined,
      });
      // Не перетираем ленту другого чата, если пользователь уже переключился.
      if (activeThreadIdRef.current === requestThreadId) {
        // Не уезжаем в самый низ: покажем начало ответа ассистента.
        stickToBottomRef.current = false;
        revealAssistantOnNextLayoutRef.current = true;
        setAnimateReplyIds((prev) => {
          const next = new Set(prev);
          next.add(res.assistant_message.id);
          return next;
        });
        setMessages((prev) => {
          const withoutOptimistic = prev.filter((m) => m.id !== optimistic.id);
          return [
            ...withoutOptimistic,
            res.user_message,
            res.assistant_message,
          ].filter((m) => m.role === "user" || (m.role === "assistant" && !m.tool_calls_json));
        });
        setDraft("");
      }
      revokePendingAiChatFiles(filesToSend);
      setThreads((prev) => {
        const rest = prev.filter((t) => t.id !== res.thread.id);
        return [res.thread, ...rest];
      });
    } catch (err) {
      if (activeThreadIdRef.current === requestThreadId) {
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
        setDraft(text);
        setPendingFiles(filesToSend);
        setError(err instanceof Error ? err.message : "Ошибка отправки");
      }
    } finally {
      setSendingThreadId((prev) => (prev === requestThreadId || prev === -1 ? null : prev));
    }
  };

  useEffect(() => {
    const payload = autoSendPayloadRef.current;
    if (!payload || autoSendAttemptedRef.current) return;
    if (loading || anySending) return;
    if (!selectedProviderReady) return;
    autoSendAttemptedRef.current = true;
    autoSendPayloadRef.current = null;
    void sendText(payload.text, payload.files);
  }, [loading, anySending, selectedProviderReady]);

  const onSend = async (e?: FormEvent) => {
    e?.preventDefault();
    await sendText(draft);
  };

  const onPickFiles = (fileList: FileList | File[] | null) => {
    if (!fileList || !fileList.length) return;
    addPendingFiles(Array.from(fileList));
  };

  const removePendingFile = (id: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) revokePendingAiChatFile(target);
      return prev.filter((p) => p.id !== id);
    });
  };

  const clearReplyAnimation = useCallback((id: number) => {
    setAnimateReplyIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  // Стабильное дерево сообщений: при вводе в композер (draft) не пересоздаём markdown/иконки.
  const messageNodes = useMemo(
    () =>
      messages.map((m) =>
        m.role === "user" ? (
          <UserChatMessage key={m.id} message={m} />
        ) : (
          <div
            key={m.id}
            data-ai-role="assistant"
            className={cn(
              "w-full min-w-0 space-y-[10px] px-0.5 text-base font-normal leading-relaxed",
              animateReplyIds.has(m.id) && "ai-chat-reply-enter"
            )}
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {m.content ? (
              <AiChatRevealMarkdown
                content={m.content}
                animate={animateReplyIds.has(m.id)}
                onDone={() => clearReplyAnimation(m.id)}
              />
            ) : null}
          </div>
        )
      ),
    [messages, animateReplyIds, clearReplyAnimation]
  );

  const chatPane = (
    <section className="flex min-h-0 w-full flex-1 flex-col rounded-[9px] md:h-full">
      {!isDesktop ? <MobileProfileHeader showSearch={false} /> : null}

      <div className="relative min-h-0 flex-1">
        {/* Скролл на всю ширину области контента — полоса у правого края экрана (не колонки). */}
        <div
          ref={messagesScrollRef}
          onScroll={() => {
            if (programmaticScrollRef.current) return;
            updateJumpToBottomVisibility();
          }}
          className="scrollbar-app absolute inset-0 min-h-0 overflow-y-auto overscroll-y-none"
          data-app-scroll-container
          style={{
            WebkitMaskImage: `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${CHAT_BOTTOM_FADE_PX}px), transparent 100%)`,
            maskImage: `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${CHAT_BOTTOM_FADE_PX}px), transparent 100%)`,
          }}
        >
          <div
            className={cn(
              CONTENT_WIDTH_CLASS,
              "min-h-full px-1 md:px-4"
            )}
          >
          <div
            ref={messagesContentRef}
            className={cn(
              messages.length === 0 && !showThinking
                ? "flex min-h-full w-full flex-col items-center justify-center py-6"
                : "space-y-[20px]"
            )}
          >
            {messages.length === 0 && !showThinking && activeThreadId === null ? (
              <div className="flex w-full max-w-[640px] flex-col items-center gap-[16px] px-1 md:max-w-none">
                <div className="flex flex-col items-center gap-[10px] text-center">
                  <Image
                    src={AI_ASSISTANT_ICON_PATH}
                    alt=""
                    width={80}
                    height={80}
                    className="size-[80px] object-contain"
                    priority
                  />
                  <div className="flex flex-col items-center gap-1 text-center">
                    <h2
                      className="text-2xl font-semibold leading-none md:text-4xl md:font-bold"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      Привет! <span aria-hidden>👋</span>
                    </h2>
                    <p className="text-base font-normal" style={{ color: ACTIVE_TEXT_DARK }}>
                      Что хотите обсудить?
                    </p>
                  </div>
                </div>
                <div className="flex w-full flex-col gap-[20px] md:gap-10">
                  {emptyStackFocus !== "history" ? (
                    <SuggestionPromptCards
                      key={`prompts-${emptyStacksKey}`}
                      stacked={!isDesktop}
                      disabled={!selectedProviderReady || anySending}
                      onSelect={(prompt) => void sendText(prompt)}
                      onExpandChange={(expanded) => {
                        // На мобилке стэк; на десктопе сетка — focus всё равно прячет историю при взаимодействии.
                        setEmptyStackFocus(expanded ? "prompts" : null);
                      }}
                    />
                  ) : null}
                  {threads.length > 0 && emptyStackFocus !== "prompts" ? (
                    <AiChatHistoryStack
                      key={`history-${emptyStacksKey}`}
                      threads={threads}
                      stacked
                      disabled={!hasAnyAiKey || anySending}
                      onSelectThread={(id) => void onSelectThread(id)}
                      onExpandChange={(expanded) => {
                        setEmptyStackFocus(expanded ? "history" : null);
                      }}
                    />
                  ) : null}
                </div>
                {/* Место под композер + fade, чтобы стопки уходили в градиент. */}
                <div
                  aria-hidden
                  className="shrink-0 w-full"
                  style={{ height: CHAT_BOTTOM_SPACER_PX }}
                />
              </div>
            ) : null}

            {messageNodes}

            {showThinking ? <AiChatThinking /> : null}
            {error ? (
              <div className="text-base font-normal" style={{ color: "#FB4C4F" }}>
                {error}
              </div>
            ) : null}
            {messages.length > 0 || showThinking || error ? (
              <div
                aria-hidden
                className="shrink-0"
                style={{ height: CHAT_BOTTOM_SPACER_PX }}
              />
            ) : null}
            <div ref={bottomRef} />
          </div>
          </div>
        </div>

      </div>

      <form
        onSubmit={onSend}
        className={cn(
          "z-[40] w-full shrink-0",
          !isDesktop && keyboardOpen ? "fixed inset-x-0 bottom-0" : "relative z-[1]"
        )}
        style={
          !isDesktop
            ? keyboardOpen
              ? {
                  // fixed bottom:0 → на iOS садится на низ visualViewport (над клавиатурой).
                  // Нижняя панель в этот момент скрыта — не конкурирует и не залипает.
                  paddingBottom: "12px",
                  backgroundColor: "#000000",
                }
              : {
                  paddingBottom: `calc(5.5rem + ${safeBottomCss})`,
                }
            : undefined
        }
      >
        {/* На мобилке — мягкий fade в чёрный фон над меню; на десктопе только mask ленты (в прозрачность). */}
        {!isDesktop ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-full h-12"
            style={{
              background:
                "linear-gradient(to top, #000000 0%, rgba(0, 0, 0, 0.55) 45%, transparent 100%)",
            }}
          />
        ) : null}
        {showJumpToBottom ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-full z-[41] mb-2 flex justify-center">
            <button
              type="button"
              aria-label="Прокрутить вниз"
              onClick={() => scrollChatToBottom("smooth")}
              className="pointer-events-auto flex size-10 items-center justify-center rounded-full border border-white/10 shadow-[0_4px_16px_rgba(0,0,0,0.45)] transition-transform active:scale-95"
              style={{
                backgroundColor: ACCENT_FILL_LIGHT_SOLID,
                color: ACTIVE_TEXT_DARK,
              }}
            >
              <ChevronDown className="size-5" strokeWidth={2} />
            </button>
          </div>
        ) : null}
        <div className={cn(CONTENT_WIDTH_CLASS, "px-1 pt-[10px] md:px-4 md:pb-0")}>
          <AiChatComposerInput
            value={draft}
            onChange={setDraft}
            placeholder="Сообщение, файл или голос…"
            disabled={!selectedProviderReady}
            sending={anySending}
            canSend={Boolean(draft.trim() || pendingFiles.length > 0)}
            model={model}
            models={
              modelOptions.length
                ? modelOptions.map((m) => ({
                    value: m.value,
                    label: m.label,
                    provider: m.provider,
                  }))
                : [{ value: model, label: model }]
            }
            onModelChange={setModel}
            onAddModel={() => router.push("/cabinet#ai-settings")}
            pendingFiles={pendingFiles.map((p) => ({
              id: p.id,
              name: p.file.name,
              isImage: isAiChatImageFile(p.file),
              previewUrl: p.previewUrl,
            }))}
            onRemoveFile={removePendingFile}
            accept={AI_CHAT_ACCEPT}
            onFilesSelected={onPickFiles}
            onSend={() => void sendText(draft)}
            onVoiceError={setError}
          />
        </div>
      </form>
    </section>
  );

  if (status === "loading" || loading) {
    return <AppLoadingScreen />;
  }

  return (
    <div
      className={cn(
        // На всю ширину области контента (скролл справа у края экрана).
        "flex min-h-0 w-full flex-1 flex-col gap-[10px]",
        // Desktop: тот же вертикальный inset 10px, что у главного сайдбара (p-[10px] на h-screen).
        "h-full md:my-[10px] md:h-[calc(100dvh-20px)] md:max-h-[calc(100dvh-20px)] md:flex-none",
        "pt-0 pb-0"
      )}
    >
      {!hasAnyAiKey ? (
        <div
          className={cn(
            CONTENT_WIDTH_CLASS,
            "rounded-[9px] border border-dashed px-[15px] py-4 text-sm font-normal md:px-4 md:text-base"
          )}
          style={{ color: PLACEHOLDER_COLOR_DARK, borderColor: "rgba(72,59,166,0.25)" }}
        >
          Чтобы пользоваться AI-чатом, сохраните ключ DeepSeek или Яндекс AI Studio в
          личном кабинете.
          <div className="mt-[10px]">
            <Button
              asChild
              type="button"
              variant="authPrimary"
              style={AUTH_PRIMARY_BUTTON_STYLE}
              className="h-[50px] w-full rounded-[9px] px-[15px] text-base font-normal md:w-auto"
            >
              <Link href="/cabinet#ai-settings">Открыть настройки</Link>
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-0 w-full flex-1 flex-col">{chatPane}</div>
    </div>
  );
}

export default function AssistantPage() {
  return (
    <Suspense
      fallback={<AppLoadingScreen />}
    >
      <AssistantPageInner />
    </Suspense>
  );
}
