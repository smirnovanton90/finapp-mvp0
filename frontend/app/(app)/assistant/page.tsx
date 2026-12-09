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
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  Bot,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  PanelLeft,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import { AiChatComposerInput } from "@/components/ai-chat-composer-input";
import { AiChatMarkdown } from "@/components/ai-chat-markdown";
import { MobileLeftEdgeSwipe } from "@/components/mobile-left-edge-swipe";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useMobileKeyboardOpen } from "@/hooks/use-mobile-keyboard-open";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import {
  AiConnectionOut,
  AiMessageOut,
  AiThreadOut,
  AiToolTraceItem,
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
  formatAiModelMenuLabel,
  providerForModel,
  visionModelForProvider,
} from "@/lib/ai-chat-providers";
import { consumeSharedAiChatFiles } from "@/lib/ai-chat-share-target";
import { formatAiToolTraceLabel } from "@/lib/ai-tool-labels";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  ACTIVE_TEXT_DARK,
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  PLACEHOLDER_COLOR_DARK,
  SIDEBAR_BG,
  SIDEBAR_TEXT_INACTIVE,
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
}: {
  stacked: boolean;
  disabled?: boolean;
  onSelect: (prompt: string) => void;
}) {
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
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

  const stopAnim = useCallback(() => {
    if (animFrameRef.current != null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const animateTo = useCallback(
    (target: number, durationMs = 320) => {
      stopAnim();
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
        }
      };
      animFrameRef.current = window.requestAnimationFrame(tick);
    },
    [stopAnim]
  );

  useEffect(() => () => stopAnim(), [stopAnim]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    // После полного раскрытия жесты отдаём скроллу списка.
    if (fullyOpen) return;
    stopAnim();
    pointerRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startProgress: progressRef.current,
      active: true,
      dragging: true,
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

/** Высота нижнего градиента (маска). */
const CHAT_BOTTOM_FADE_PX = 36;
/** Спейсер контента: больше градиента, чтобы последняя строка была выше поля ввода. */
const CHAT_BOTTOM_SPACER_PX = 112;

const AUTH_PRIMARY_BUTTON_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

const GLASS_INACTIVE_STYLE = {
  "--glass-bg": "rgba(108, 93, 215, 0)",
  "--glass-bg-hover": "rgba(108, 93, 215, 0.22)",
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
          className="max-w-[min(92%,42rem)] space-y-[8px] rounded-[9px] px-[15px] py-[10px] text-base font-normal text-left"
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
                  className="inline-flex max-w-full items-center gap-[6px] rounded-[8px] px-[8px] py-[4px] text-sm"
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
            <div className="whitespace-pre-wrap">{message.content}</div>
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const [connection, setConnection] = useState<AiConnectionOut | null>(null);
  const [yandexConnection, setYandexConnection] = useState<AiConnectionOut | null>(
    null
  );
  const [threads, setThreads] = useState<AiThreadOut[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AiMessageOut[]>([]);
  const [toolTrace, setToolTrace] = useState<AiToolTraceItem[]>([]);
  const [model, setModel] = useState("deepseek-chat");
  const [draft, setDraft] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingAiChatFile[]>([]);
  const [loading, setLoading] = useState(true);
  /** id треда, в котором сейчас ждём ответ (null = нигде). */
  const [sendingThreadId, setSendingThreadId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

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
    // Уже у низа — не трогаем, иначе ResizeObserver + scroll дают цикл и вешают вкладку.
    if (Math.abs(el.scrollTop - target) < 2) return;
    markProgrammaticScroll(behavior === "smooth" ? 480 : 32);
    if (behavior === "auto") {
      el.scrollTop = target;
    } else {
      el.scrollTo({ top: target, behavior: "smooth" });
    }
    // После layout/smooth — жёстко добить до низа (иначе остаётся хвост под градиентом).
    window.requestAnimationFrame(() => {
      el.scrollTop = maxTop();
    });
    if (programmaticScrollTimerRef.current != null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      el.scrollTop = maxTop();
      programmaticScrollRef.current = false;
      programmaticScrollTimerRef.current = null;
    }, behavior === "smooth" ? 480 : 32);
  }, [markProgrammaticScroll]);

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

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isDesktop || !mobileDrawerOpen) {
      document.body.style.overflow = "";
      return;
    }
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isDesktop, mobileDrawerOpen]);

  const openMobileDrawer = useCallback(() => {
    if (!isDesktop) setMobileDrawerOpen(true);
  }, [isDesktop]);

  const closeMobileDrawer = useCallback(() => {
    setMobileDrawerOpen(false);
  }, []);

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
      return;
    }
    if (!stickToBottomRef.current) return;
    const behavior: ScrollBehavior = scrollInstantRef.current ? "auto" : "smooth";
    scrollInstantRef.current = false;
    scrollChatToBottom(behavior);
  }, [messages, toolTrace, showThinking, pendingFiles, scrollChatToBottom, scrollChatToLatestAssistant]);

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
    setActiveThreadId(id);
    setToolTrace([]);
    setError(null);
    closeMobileDrawer();
    const t = threads.find((x) => x.id === id);
    if (t?.model) setModel(t.model);
    try {
      await loadMessages(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить сообщения");
    }
  };

  /** Новый диалог без записи в API — тред создаётся при первой отправке (ensureThread). */
  const onNewThread = () => {
    setActiveThreadId(null);
    setMessages([]);
    setToolTrace([]);
    setError(null);
    closeMobileDrawer();
  };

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
    setToolTrace([]);
    closeMobileDrawer();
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
        setMessages((prev) => {
          const withoutOptimistic = prev.filter((m) => m.id !== optimistic.id);
          return [
            ...withoutOptimistic,
            res.user_message,
            res.assistant_message,
          ].filter((m) => m.role === "user" || (m.role === "assistant" && !m.tool_calls_json));
        });
        setToolTrace([]);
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
        setToolTrace([]);
        setError(err instanceof Error ? err.message : "Ошибка отправки");
      }
    } finally {
      setSendingThreadId((prev) => (prev === requestThreadId || prev === -1 ? null : prev));
    }
  };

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

  const threadList = (
    <aside
      className={cn(
        "flex min-h-0 flex-col",
        isDesktop ? "h-full min-h-0 rounded-[9px] p-[10px]" : "h-full w-full"
      )}
      style={isDesktop ? { backgroundColor: SIDEBAR_BG } : undefined}
    >
      <Button
        type="button"
        variant={activeThreadId == null ? "authPrimary" : "glass"}
        style={activeThreadId == null ? AUTH_PRIMARY_BUTTON_STYLE : GLASS_INACTIVE_STYLE}
        className="h-[50px] w-full justify-start rounded-[9px] px-[15px] text-base font-normal"
        onClick={onNewThread}
        disabled={!hasAnyAiKey}
      >
        <Plus className="size-[30px]" strokeWidth={1.5} />
        <span className="ml-[10px]">Новый чат</span>
      </Button>

      <nav className="scrollbar-dropdown mt-[8px] flex min-h-0 flex-1 flex-col gap-[4px] overflow-y-auto pb-[8px]">
        {threads.map((t) => {
          const active = activeThreadId === t.id;
          const itemColor = active ? ACTIVE_TEXT_DARK : SIDEBAR_TEXT_INACTIVE;
          return (
            <div key={t.id} className="group relative">
              <Button
                type="button"
                variant={active ? "authPrimary" : "glass"}
                style={active ? AUTH_PRIMARY_BUTTON_STYLE : GLASS_INACTIVE_STYLE}
                className="h-[36px] w-full min-w-0 justify-start rounded-[9px] pl-[10px] pr-[34px] text-left text-sm font-normal"
                onClick={() => void onSelectThread(t.id)}
              >
                <MessageSquare
                  className="size-4 shrink-0"
                  strokeWidth={1.5}
                  style={{ color: itemColor }}
                />
                <span
                  className="ml-[8px] min-w-0 flex-1 overflow-hidden whitespace-nowrap"
                  style={{
                    color: itemColor,
                    WebkitMaskImage:
                      "linear-gradient(to right, #000 0%, #000 calc(100% - 28px), transparent 100%)",
                    maskImage:
                      "linear-gradient(to right, #000 0%, #000 calc(100% - 28px), transparent 100%)",
                  }}
                >
                  {t.title || "Новый чат"}
                </span>
              </Button>
              <div
                className="pointer-events-none absolute inset-y-0 right-0 w-[40px] rounded-r-[9px]"
                style={{
                  background: active
                    ? "linear-gradient(to right, rgba(108, 93, 215, 0), rgba(72, 59, 166, 0.92) 45%, rgba(72, 59, 166, 1) 100%)"
                    : `linear-gradient(to right, rgba(25, 23, 50, 0), ${SIDEBAR_BG} 55%, ${SIDEBAR_BG} 100%)`,
                }}
                aria-hidden
              />
              <div className="absolute right-[4px] top-1/2 z-[1] -translate-y-1/2 opacity-100 md:opacity-0 md:group-hover:opacity-100">
                <IconButton
                  type="button"
                  appearance="inactive"
                  aria-label="Удалить чат"
                  className="h-7 w-7"
                  style={{ backgroundColor: active ? "rgba(72, 59, 166, 0.95)" : SIDEBAR_BG }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    void onDeleteThread(t.id);
                  }}
                >
                  <Trash2
                    className="size-3.5"
                    strokeWidth={1.5}
                    style={{ color: SIDEBAR_TEXT_INACTIVE }}
                  />
                </IconButton>
              </div>
            </div>
          );
        })}
        {threads.length === 0 ? (
          <p className="px-[10px] py-3 text-sm font-normal" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            Пока нет чатов
          </p>
        ) : null}
      </nav>

    </aside>
  );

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
            className="w-full min-w-0 space-y-[10px] text-base font-normal"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {m.content ? <AiChatMarkdown content={m.content} /> : null}
          </div>
        )
      ),
    [messages]
  );

  const chatPane = (
    <section className="flex min-h-0 flex-1 flex-col rounded-[9px] md:h-full">
      {!isDesktop ? (
        <div
          data-screen-header
          className="relative z-[2] flex shrink-0 items-center gap-[8px] px-1 pb-[10px]"
          style={{
            paddingTop: "calc(0.5rem + env(safe-area-inset-top, 0px))",
            backgroundColor: "#000000",
          }}
        >
          <IconButton
            type="button"
            appearance="default"
            aria-label="Список чатов"
            aria-expanded={mobileDrawerOpen}
            onClick={openMobileDrawer}
          >
            <PanelLeft className="size-4" strokeWidth={1.5} style={{ color: SIDEBAR_TEXT_INACTIVE }} />
          </IconButton>
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1">
        <div
          ref={messagesScrollRef}
          onScroll={() => {
            if (programmaticScrollRef.current) return;
            const el = messagesScrollRef.current;
            if (!el) return;
            const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
            stickToBottomRef.current = gap < CHAT_BOTTOM_SPACER_PX;
          }}
          className="scrollbar-app h-full min-h-0 overflow-y-auto overscroll-y-none px-1 md:px-[15px]"
          data-app-scroll-container
          style={
            messages.length > 0 || showThinking || error
              ? {
                  WebkitMaskImage: `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${CHAT_BOTTOM_FADE_PX}px), transparent 100%)`,
                  maskImage: `linear-gradient(to bottom, #000 0%, #000 calc(100% - ${CHAT_BOTTOM_FADE_PX}px), transparent 100%)`,
                }
              : undefined
          }
        >
          <div
            ref={messagesContentRef}
            className={cn(
              messages.length === 0 && !showThinking
                ? "flex min-h-full w-full flex-col items-center justify-center"
                : "space-y-[20px]"
            )}
          >
            {messages.length === 0 && !showThinking ? (
              <div className="flex w-full max-w-[640px] flex-col items-center gap-[16px] px-1 py-4">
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
                <SuggestionPromptCards
                  stacked={!isDesktop}
                  disabled={!selectedProviderReady || anySending}
                  onSelect={(prompt) => void sendText(prompt)}
                />
              </div>
            ) : null}

            {messageNodes}

            {showThinking ? (
              toolTrace.length > 0 ? (
                <div className="space-y-[6px]">
                  {toolTrace.map((t, i) => (
                    <div
                      key={`${t.name}-${i}`}
                      className="rounded-[9px] px-[15px] py-[8px] text-sm font-normal italic"
                      style={{
                        color: t.ok ? PLACEHOLDER_COLOR_DARK : "#FB4C4F",
                        backgroundColor: "rgba(72, 59, 166, 0.08)",
                      }}
                    >
                      {formatAiToolTraceLabel(t, i)}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-base font-normal italic" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Финатик думает…
                </div>
              )
            ) : null}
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

      <form
        onSubmit={onSend}
        className="relative z-[1] shrink-0 px-1 pt-[10px] md:px-[15px] md:pb-0"
        style={
          !isDesktop
            ? {
                // Без клавиатуры — место под меню.
                // С клавиатурой оболочка уже сжата под visualViewport — только небольшой отступ.
                paddingBottom: keyboardOpen
                  ? "12px"
                  : `calc(6.25rem + ${safeBottom}px)`,
              }
            : undefined
        }
      >
        {/* На мобилке: градиент только над полем ввода (глобальный fade меню на ИИ отключён) */}
        {!isDesktop ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-full h-12"
            style={{
              background:
                "linear-gradient(to top, #000000 0%, rgba(0, 0, 0, 0.7) 40%, transparent 100%)",
            }}
          />
        ) : null}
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
                  label: formatAiModelMenuLabel(m),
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
      </form>
    </section>
  );

  if (status === "loading" || loading) {
    return (
      <div className={cn(CONTENT_WIDTH_CLASS, "pt-[30px] px-0 md:px-4")} style={{ color: PLACEHOLDER_COLOR_DARK }}>
        <p className="text-base font-normal">Загрузка…</p>
      </div>
    );
  }

  const mobileThreadsDrawer =
    mounted && !isDesktop
      ? createPortal(
          <>
            <div
              className={cn(
                "fixed inset-0 z-40 bg-black/50 transition-opacity md:hidden",
                mobileDrawerOpen ? "opacity-100" : "opacity-0 pointer-events-none"
              )}
              aria-hidden
              onClick={closeMobileDrawer}
            />
            <aside
              className={cn(
                "fixed top-0 left-0 z-50 flex h-full w-[min(86vw,320px)] flex-col p-[10px] md:hidden",
                "transition-transform duration-300 ease-out",
                mobileDrawerOpen ? "translate-x-0" : "-translate-x-full"
              )}
              style={{
                backgroundColor: SIDEBAR_BG,
                paddingTop: "calc(0.5rem + env(safe-area-inset-top, 0px))",
                paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom, 0px))",
              }}
              aria-modal
              aria-label="Список чатов"
            >
              <div className="mb-[10px] flex items-center justify-between gap-[8px] px-1">
                <div className="flex min-w-0 items-center gap-[8px]" style={{ color: ACTIVE_TEXT_DARK }}>
                  <Bot className="size-5 shrink-0" strokeWidth={1.5} style={{ color: ACCENT }} />
                  <span className="truncate text-base font-normal">Чаты</span>
                </div>
                <IconButton
                  type="button"
                  appearance="default"
                  aria-label="Закрыть список чатов"
                  onClick={closeMobileDrawer}
                >
                  <X className="size-4" strokeWidth={1.5} style={{ color: SIDEBAR_TEXT_INACTIVE }} />
                </IconButton>
              </div>
              <div className="min-h-0 flex-1">{threadList}</div>
            </aside>
          </>,
          document.body
        )
      : null;

  return (
    <div
      className={cn(
        CONTENT_WIDTH_CLASS,
        "flex min-h-0 w-full flex-1 flex-col gap-[10px]",
        // Desktop: тот же вертикальный inset 10px, что у главного сайдбара (p-[10px] на h-screen).
        "h-full md:my-[10px] md:h-[calc(100dvh-20px)] md:max-h-[calc(100dvh-20px)] md:flex-none",
        "pt-0 md:pt-[20px] pb-0 md:pb-0 px-0 md:px-4"
      )}
    >
      <MobileLeftEdgeSwipe
        enabled={!isDesktop}
        open={mobileDrawerOpen}
        onOpen={openMobileDrawer}
        onClose={closeMobileDrawer}
        edgeWidthPx={44}
      />
      {isDesktop ? (
        <div className="flex flex-wrap items-center gap-[10px]">
          <div className="flex items-center gap-[10px]" style={{ color: ACTIVE_TEXT_DARK }}>
            <Bot className="size-[30px]" strokeWidth={1.5} style={{ color: ACCENT }} />
            <h1 className="text-base font-normal">AI-чат</h1>
          </div>
        </div>
      ) : null}

      {!hasAnyAiKey ? (
        <div
          className="rounded-[9px] border border-dashed px-[15px] py-4 text-sm font-normal md:text-base"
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

      <div
        className={cn(
          "min-h-0 flex-1",
          isDesktop ? "grid gap-[10px] md:grid-cols-[280px_1fr] md:items-stretch" : "flex flex-col"
        )}
      >
        {isDesktop ? threadList : null}
        {chatPane}
      </div>

      {mobileThreadsDrawer}
    </div>
  );
}

export default function AssistantPage() {
  return (
    <Suspense
      fallback={
        <div
          className={cn(CONTENT_WIDTH_CLASS, "pt-[30px] px-0 md:px-4")}
          style={{ color: PLACEHOLDER_COLOR_DARK }}
        >
          <p className="text-base font-normal">Загрузка…</p>
        </div>
      }
    >
      <AssistantPageInner />
    </Suspense>
  );
}
