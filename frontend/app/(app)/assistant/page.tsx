"use client";

import {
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
import { ChevronDown } from "lucide-react";

import { AppLoadingScreen } from "@/components/app-loading-screen";
import { AiChatComposerInput } from "@/components/ai-chat-composer-input";
import { AiChatMessageFeed, QuickReplyChips } from "@/components/ai-chat-message-feed";
import { AiChatThinking } from "@/components/ai-chat-thinking";
import {
  actualizationPayload,
  preloadAiChatActualization,
} from "@/components/ai-chat-actualization-list";
import {
  plannedPaymentsPayload,
  preloadAiChatPlannedPayments,
  upcomingPaymentsPayload,
} from "@/components/ai-chat-planned-payments-list";
import {
  budgetAlertIds,
  preloadAiChatBudgetAlerts,
} from "@/components/ai-chat-budget-alerts";
import { preloadAiChatCreatedCards } from "@/components/ai-chat-created-cards";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { MobileTapScale } from "@/components/mobile-tap-scale";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import { useChatUnread } from "@/components/chat-unread-context";
import { useKeyboardOverlap } from "@/hooks/use-keyboard-overlap";
import {
  MOBILE_COMPOSER_NAV_GAP_PX,
  useMobileBottomNavClearance,
} from "@/hooks/use-mobile-bottom-nav-clearance";
import { useMobileKeyboardOpen } from "@/hooks/use-mobile-keyboard-open";
import { useStableSafeAreaBottom } from "@/hooks/use-stable-safe-area-bottom";
import {
  AiConnectionOut,
  AiConversationOut,
  AiMessageOut,
  AiPersonaOut,
  AiTokenUsageOut,
  fetchAiChatOnboarding,
  greetAiChatOnboarding,
  fetchAiConversation,
  fetchAiConversationMessages,
  markAiConversationRead,
  fetchAiDeepseekConnection,
  fetchAiPersonas,
  fetchAiTokenUsage,
  fetchAiYandexConnection,
  isAiConnectionReady,
  patchAiThread,
  sendAiConversationMessage,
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
import { PERSONA_FALLBACK } from "@/lib/ai-chat-personas";
import { consumeSharedAiChatFiles } from "@/lib/ai-chat-share-target";
import {
  consumeAssistantHandoff,
  consumeAssistantPrompt,
} from "@/lib/assistant-prompt";
import { ASSISTANT_HOME_EVENT } from "@/lib/assistant-home";
/** Чат на десктопе не растягивается на всю максимальную ширину контента. */
const CHAT_CONTENT_WIDTH_CLASS =
  "mx-auto w-full max-w-[900px] transition-[max-width] duration-300 ease-out";
import {
  ACTIVE_TEXT_DARK,
  ACCENT_FILL_LIGHT_SOLID,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";

import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import { notifyPageTransitionReady } from "@/lib/page-transition";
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

/** Прогревает данные карточек сущностей до показа ленты, чтобы они не появлялись рывком. */
async function preloadEntityCardsForMessages(messages: AiMessageOut[]) {
  for (const message of messages) {
    const cards = message.ui_cards;
    if (!cards?.length) continue;
    const actualization = actualizationPayload(cards);
    if (actualization) {
      await preloadAiChatActualization(actualization).catch(() => undefined);
    }
    const planned = plannedPaymentsPayload(cards);
    if (planned) {
      await preloadAiChatPlannedPayments(planned).catch(() => undefined);
    }
    const upcoming = upcomingPaymentsPayload(cards);
    if (upcoming) {
      await preloadAiChatPlannedPayments({
        today: upcoming.ids,
        overdue: [],
      }).catch(() => undefined);
    }
    const alerts = budgetAlertIds(cards);
    if (alerts) {
      await preloadAiChatBudgetAlerts(alerts).catch(() => undefined);
    }
    const createdCards = cards.filter(
      (card) =>
        card.kind !== "actualization" &&
        card.kind !== "planned_payments" &&
        card.kind !== "upcoming_payments" &&
        card.kind !== "budget_alerts" &&
        card.kind !== "deposit_reminders"
    );
    if (createdCards.length) {
      await preloadAiChatCreatedCards(createdCards).catch(() => undefined);
    }
  }
}

/** Последняя загруженная лента чата — при повторном открытии показываем её сразу, без лоадера. */
type AssistantChatCache = {
  messages: AiMessageOut[];
  conversation: AiConversationOut | null;
  personas: AiPersonaOut[];
  hasMoreOlder: boolean;
  connection: AiConnectionOut | null;
  yandexConnection: AiConnectionOut | null;
  tokenUsage: AiTokenUsageOut | null;
};
let assistantChatCache: AssistantChatCache | null = null;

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
const CHAT_BOTTOM_FADE_PX = 28;
/** Спейсер под последним сообщением — чуть больше fade, без большой «дыры». */
const CHAT_BOTTOM_SPACER_PX = 36;

const AUTH_PRIMARY_BUTTON_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

function AssistantPageInner() {
  const toast = useToast();
  const { status } = useSession();
  const { isDesktop } = useSidebar();
  const { clearUnread, refreshUnread } = useChatUnread();
  const keyboardOpen = useMobileKeyboardOpen();
  // overlays-content: layout не сжимается. Поднимаем композер marginBottom=overlap,
  // оставаясь в потоке — иначе fixed вырывает панель и scrollTop ленты «улетает».
  const keyboardOverlap = useKeyboardOverlap(!isDesktop);
  const keyboardLift = !isDesktop && keyboardOverlap > 0;
  const safeBottom = useStableSafeAreaBottom();
  const safeBottomCss =
    safeBottom == null ? "env(safe-area-inset-bottom, 0px)" : `${safeBottom}px`;
  const bottomNavClearance = useMobileBottomNavClearance(!isDesktop);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [connection, setConnection] = useState<AiConnectionOut | null>(
    () => assistantChatCache?.connection ?? null
  );
  const [tokenUsage, setTokenUsage] = useState<AiTokenUsageOut | null>(
    () => assistantChatCache?.tokenUsage ?? null
  );
  const [yandexConnection, setYandexConnection] = useState<AiConnectionOut | null>(
    () => assistantChatCache?.yandexConnection ?? null
  );
  const [conversation, setConversation] = useState<AiConversationOut | null>(
    () => assistantChatCache?.conversation ?? null
  );
  const [personas, setPersonas] = useState<AiPersonaOut[]>(
    () => assistantChatCache?.personas ?? [PERSONA_FALLBACK]
  );
  const [messages, setMessages] = useState<AiMessageOut[]>(
    () => assistantChatCache?.messages ?? []
  );
  const [hasMoreOlder, setHasMoreOlder] = useState(
    () => assistantChatCache?.hasMoreOlder ?? false
  );
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [model, setModel] = useState(
    () => assistantChatCache?.conversation?.model || "deepseek-chat"
  );
  const [draft, setDraft] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingAiChatFile[]>([]);
  const [loading, setLoading] = useState(() => assistantChatCache == null);
  const [sending, setSending] = useState(false);
  const [emptyStacksKey, setEmptyStacksKey] = useState(0);
  /** Кнопка «вниз», как в ChatGPT — когда лента не у низа. */
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  /** id ответов ассистента с анимацией появления (не при открытии истории). */
  const [animateReplyIds, setAnimateReplyIds] = useState<Set<number>>(
    () => new Set()
  );
  const [animateUserIds, setAnimateUserIds] = useState<Set<number>>(
    () => new Set()
  );

  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesContentRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  /** После ответа ИИ — показать начало ответа, не уезжать в самый низ ленты. */
  const revealAssistantOnNextLayoutRef = useRef(false);
  const scrollInstantRef = useRef(assistantChatCache != null);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  /** Повторные snap к низу: виртуализатор/картинки домеривают высоту после первого scroll. */
  const scrollSettleTimersRef = useRef<number[]>([]);
  const sharedHandledRef = useRef(false);
  const promptHandledRef = useRef(false);
  const loadingOlderRef = useRef(false);
  /** Якорь ленты при подгрузке истории: высота/scrollTop до вставки сверху. */
  const prependAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const restoredPrependRef = useRef(false);
  /** Пока палец/колесо двигает ленту — не возвращаем её к низу. */
  const userGesturingRef = useRef(false);
  const userGestureEndTimerRef = useRef<number | null>(null);
  const autoSendPayloadRef = useRef<{
    text: string;
    files: PendingAiChatFile[];
  } | null>(null);
  const autoSendAttemptedRef = useRef(false);
  const onboardingResumeAttemptedRef = useRef(false);
  const messagesRef = useRef<AiMessageOut[]>(assistantChatCache?.messages ?? []);
  /** Синхронный флаг отправки: опрос не должен подмешивать сообщение, пока идёт POST. */
  const sendingRef = useRef(false);

  const anySending = sending;
  const showThinking = sending;
  const isEmptyChat = messages.length === 0 && !showThinking;

  const clearScrollSettleTimers = useCallback(() => {
    for (const id of scrollSettleTimersRef.current) {
      window.clearTimeout(id);
    }
    scrollSettleTimersRef.current = [];
  }, []);

  /** Жест пользователя важнее программного snap к низу. */
  const releaseProgrammaticScroll = useCallback(() => {
    clearScrollSettleTimers();
    programmaticScrollRef.current = false;
    if (programmaticScrollTimerRef.current != null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
      programmaticScrollTimerRef.current = null;
    }
  }, [clearScrollSettleTimers]);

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

  const snapChatToBottom = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const top = Math.max(0, el.scrollHeight - el.clientHeight);
    if (Math.abs(el.scrollTop - top) < 1) return;
    el.scrollTop = top;
  }, []);

  /**
   * Добиваем низ несколько раз: estimateSize виртуализатора и markdown/таблицы
   * растят scrollHeight после первого scrollTo — иначе открытие «посередине»
   * и кнопка «вниз» требует второго нажатия.
   */
  const scheduleScrollToBottomSettle = useCallback(
    (delaysMs: number[]) => {
      clearScrollSettleTimers();
      const last = delaysMs[delaysMs.length - 1] ?? 0;
      markProgrammaticScroll(last + 50);
      for (const ms of delaysMs) {
        const id = window.setTimeout(() => {
          if (!stickToBottomRef.current) return;
          if (!programmaticScrollRef.current) return;
          if (userGesturingRef.current) return;
          snapChatToBottom();
          if (ms === last) {
            programmaticScrollRef.current = false;
            programmaticScrollTimerRef.current = null;
            setShowJumpToBottom(false);
          }
        }, ms);
        scrollSettleTimersRef.current.push(id);
      }
    },
    [clearScrollSettleTimers, markProgrammaticScroll, snapChatToBottom]
  );

  const scrollChatToBottom = useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      const el = messagesScrollRef.current;
      if (!el) return;
      stickToBottomRef.current = true;
      setShowJumpToBottom(false);

      const maxTop = () => Math.max(0, el.scrollHeight - el.clientHeight);
      const target = maxTop();

      if (behavior === "auto") {
        el.scrollTop = target;
        // Короткие + длинные волны: measureElement виртуализатора и картинки.
        scheduleScrollToBottomSettle([
          16, 50, 120, 250, 450, 700, 1100, 1600, 2200,
        ]);
        return;
      }

      // Smooth к текущему max, затем жёсткие snap — браузер часто не доезжает
      // и/или высота растёт во время анимации.
      if (Math.abs(el.scrollTop - target) >= 2) {
        el.scrollTo({ top: target, behavior: "smooth" });
      }
      scheduleScrollToBottomSettle([320, 520, 780, 1100, 1500, 2000]);
    },
    [scheduleScrollToBottomSettle]
  );

  const updateJumpToBottomVisibility = useCallback(() => {
    if (programmaticScrollRef.current) return;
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

  const beginUserScrollGesture = useCallback(() => {
    userGesturingRef.current = true;
    stickToBottomRef.current = false;
    releaseProgrammaticScroll();
    if (userGestureEndTimerRef.current != null) {
      window.clearTimeout(userGestureEndTimerRef.current);
      userGestureEndTimerRef.current = null;
    }
  }, [releaseProgrammaticScroll]);

  const finishUserScrollGesture = useCallback(() => {
    userGestureEndTimerRef.current = null;
    userGesturingRef.current = false;
    updateJumpToBottomVisibility();
  }, [updateJumpToBottomVisibility]);

  /** iOS-инерция продолжается после touchend — держим жест, пока лента едет. */
  const armUserScrollGestureEnd = useCallback(() => {
    if (userGestureEndTimerRef.current != null) {
      window.clearTimeout(userGestureEndTimerRef.current);
    }
    userGestureEndTimerRef.current = window.setTimeout(finishUserScrollGesture, 420);
  }, [finishUserScrollGesture]);

  const noteUserWheelGesture = useCallback(() => {
    beginUserScrollGesture();
    armUserScrollGestureEnd();
  }, [armUserScrollGestureEnd, beginUserScrollGesture]);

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
        deepseek: isAiConnectionReady(connection),
        yandex: isAiConnectionReady(yandexConnection),
      }),
    [connection, yandexConnection]
  );

  const selectedProvider = useMemo(() => providerForModel(model), [model]);
  const hasAnyAiKey =
    isAiConnectionReady(connection) || isAiConnectionReady(yandexConnection);
  const selectedProviderReady =
    selectedProvider === "yandex"
      ? isAiConnectionReady(yandexConnection)
      : isAiConnectionReady(connection);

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
      if (isAiConnectionReady(conn) && conn.default_model) return conn.default_model;
      if (isAiConnectionReady(yandex) && yandex.default_model) return yandex.default_model;
      return prev;
    });
    return { conn, yandex };
  }, []);

  const loadConversationPage = useCallback(async () => {
    const [conv, page, personaList] = await Promise.all([
      fetchAiConversation(),
      fetchAiConversationMessages({ limit: 40 }),
      fetchAiPersonas().catch(() => [PERSONA_FALLBACK]),
    ]);
    setConversation(conv);
    setPersonas(Array.isArray(personaList) && personaList.length ? personaList : [PERSONA_FALLBACK]);
    const rows = Array.isArray(page.items) ? page.items : [];
    await preloadEntityCardsForMessages(rows);
    setMessages(rows);
    messagesRef.current = rows;
    setHasMoreOlder(Boolean(page.has_more));
    if (conv.model) setModel(conv.model);
    try {
      const read = await markAiConversationRead();
      clearUnread();
      return read;
    } catch {
      return conv;
    }
  }, [clearUnread]);

  const loadOlderMessages = useCallback(async () => {
    if (!hasMoreOlder || loadingOlderRef.current || messages.length === 0) return;
    const el = messagesScrollRef.current;
    const beforeId = messages[0]?.id;
    if (beforeId == null) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await fetchAiConversationMessages({
        beforeId,
        limit: 40,
      });
      const older = Array.isArray(page.items) ? page.items : [];
      setHasMoreOlder(Boolean(page.has_more));
      if (older.length) {
        prependAnchorRef.current = {
          height: el?.scrollHeight ?? 0,
          top: el?.scrollTop ?? 0,
        };
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = older.filter((m) => !seen.has(m.id));
          return [...merged, ...prev];
        });
      }
    } catch (e) {
      toast.error({
        title: "Не удалось загрузить историю",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [hasMoreOlder, messages, toast]);

  useEffect(() => {
    if (status === "loading") return;
    if (status !== "authenticated") {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const hadCachedChat = assistantChatCache != null;
    (async () => {
      if (!hadCachedChat) setLoading(true);
      try {
        const connections = await loadConnection();
        if (cancelled) return;
        try {
          const usage = await fetchAiTokenUsage();
          if (!cancelled) setTokenUsage(usage);
        } catch {
          if (!cancelled) setTokenUsage(null);
        }
        const conv = await loadConversationPage();
        if (cancelled) return;
        if (!conv?.model) {
          setModel(
            connections?.conn?.default_model ||
              connections?.yandex?.default_model ||
              "deepseek-chat"
          );
        }
        stickToBottomRef.current = true;
        scrollInstantRef.current = true;
      } catch (e) {
        if (!cancelled) {
          toast.error({
            title: "Не удалось загрузить AI-чат",
            text: e instanceof Error ? e.message : "Попробуйте обновить страницу.",
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, loadConnection, loadConversationPage, toast]);

  useEffect(() => {
    messagesRef.current = messages;
    if (
      status === "authenticated" &&
      (messages.length > 0 || connection != null || yandexConnection != null)
    ) {
      assistantChatCache = {
        messages,
        conversation,
        personas,
        hasMoreOlder,
        connection,
        yandexConnection,
        tokenUsage,
      };
    }
  }, [
    messages,
    conversation,
    personas,
    hasMoreOlder,
    connection,
    yandexConnection,
    tokenUsage,
    status,
  ]);

  useEffect(() => {
    if (status !== "authenticated" || loading) return;
    let cancelled = false;
    const poll = async () => {
      if (sendingRef.current) return;
      const lastId = messagesRef.current[messagesRef.current.length - 1]?.id;
      // Пока в ленте оптимистичное сообщение (id < 0), не тянем последнюю страницу:
      // иначе серверное сообщение задвоится с оптимистичным.
      if (lastId != null && lastId < 0) return;
      try {
        const page =
          lastId != null
            ? await fetchAiConversationMessages({ afterId: lastId, limit: 40 })
            : await fetchAiConversationMessages({ limit: 40 });
        if (cancelled || sendingRef.current) return;
        const incoming = Array.isArray(page.items) ? page.items : [];
        if (!incoming.length) return;
        const seen = new Set(messagesRef.current.map((m) => m.id));
        const extra = incoming.filter((m) => !seen.has(m.id));
        if (!extra.length) return;
        await preloadEntityCardsForMessages(extra);
        if (cancelled || sendingRef.current) return;
        setMessages((prev) => {
          const seenNow = new Set(prev.map((m) => m.id));
          const fresh = extra.filter((m) => !seenNow.has(m.id));
          if (!fresh.length) return prev;
          const next = [...prev, ...fresh];
          messagesRef.current = next;
          return next;
        });
        await markAiConversationRead();
        clearUnread();
        const el = messagesScrollRef.current;
        if (el) {
          const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
          if (gap < CHAT_BOTTOM_SPACER_PX + 8) {
            stickToBottomRef.current = true;
          }
        }
      } catch {
        void refreshUnread();
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 8000);
    const onFocus = () => {
      void poll();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [status, loading, clearUnread, refreshUnread]);

  useLayoutEffect(() => {
    const anchor = prependAnchorRef.current;
    if (!anchor) return;
    prependAnchorRef.current = null;
    const el = messagesScrollRef.current;
    if (!el) return;
    const delta = el.scrollHeight - anchor.height;
    el.scrollTop = anchor.top + delta;
    restoredPrependRef.current = true;
  }, [messages]);

  useLayoutEffect(() => {
    if (restoredPrependRef.current) {
      restoredPrependRef.current = false;
      return;
    }
    if (revealAssistantOnNextLayoutRef.current) {
      revealAssistantOnNextLayoutRef.current = false;
      stickToBottomRef.current = false;
      scrollInstantRef.current = false;
      scrollChatToLatestAssistant();
      // После показа начала ответа — кнопка «вниз», если хвост ещё ниже.
      window.requestAnimationFrame(() => updateJumpToBottomVisibility());
      return;
    }
    if (loading) return;
    if (!stickToBottomRef.current) return;
    const behavior: ScrollBehavior = scrollInstantRef.current ? "auto" : "smooth";
    scrollInstantRef.current = false;
    scrollChatToBottom(behavior);
  }, [
    loading,
    messages,
    showThinking,
    pendingFiles,
    scrollChatToBottom,
    scrollChatToLatestAssistant,
    updateJumpToBottomVisibility,
  ]);

  // После снятия loading контейнер только появляется — добиваем низ
  // (виртуализатор / картинки могут ещё домерить высоту).
  // Зависим от hasMessages (bool), не от length: подгрузка старых не должна сбрасывать позицию.
  const hasMessages = messages.length > 0;
  useLayoutEffect(() => {
    if (loading || !hasMessages) return;
    stickToBottomRef.current = true;
    scrollInstantRef.current = true;
    scrollChatToBottom("auto");
    return () => {
      clearScrollSettleTimers();
    };
  }, [loading, hasMessages, scrollChatToBottom, clearScrollSettleTimers]);

  // Пока ответ растёт (индикатор / markdown / карточки) — держим низ ленты.
  useEffect(() => {
    if (loading) return;
    const content = messagesContentRef.current;
    if (!content) return;

    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (!stickToBottomRef.current) return;
      if (userGesturingRef.current) return;
      // Прямой snap без markProgrammatic — иначе settle блокирует RO и высота
      // виртуализатора «убегает» от низа во время анимации.
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        if (!stickToBottomRef.current) return;
        if (userGesturingRef.current) return;
        snapChatToBottom();
      });
    });
    ro.observe(content);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [loading, snapChatToBottom]);

  useEffect(() => {
    return () => {
      clearScrollSettleTimers();
      if (programmaticScrollTimerRef.current != null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
        programmaticScrollTimerRef.current = null;
      }
      if (userGestureEndTimerRef.current != null) {
        window.clearTimeout(userGestureEndTimerRef.current);
        userGestureEndTimerRef.current = null;
      }
    };
  }, [clearScrollSettleTimers]);

  // Клавиатура меняет высоту flex-колонки — если уже у низа, удерживаем низ.
  useLayoutEffect(() => {
    if (isDesktop || loading) return;
    if (!stickToBottomRef.current) return;
    scrollChatToBottom("auto");
  }, [keyboardOpen, keyboardLift, keyboardOverlap, isDesktop, loading, scrollChatToBottom]);

  // Старт фокуса: iOS ещё двигает scroll 200–400мс — добить низ несколько раз.
  useLayoutEffect(() => {
    if (isDesktop || loading || !keyboardOpen) return;
    stickToBottomRef.current = true;
    const timers = [50, 120, 280, 450].map((ms) =>
      window.setTimeout(() => {
        stickToBottomRef.current = true;
        scrollChatToBottom("auto");
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      }, ms)
    );
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [keyboardOpen, isDesktop, loading, scrollChatToBottom]);

  const addPendingFiles = useCallback((files: File[]) => {
    if (!files.length) return;
    const next = [...pendingFiles];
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
      toast.error({
        title: "Не удалось добавить файлы",
        text: errors.join("\n"),
      });
    }
    setPendingFiles(next);
  }, [pendingFiles, toast]);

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
          toast.error({
            title: "Не удалось получить файл",
            text: "Откройте приложение как PWA и попробуйте снова.",
          });
        }
      } catch {
        if (!cancelled) {
          toast.error({
            title: "Не удалось открыть общий файл",
            text: "Попробуйте ещё раз.",
          });
        }
      } finally {
        router.replace("/assistant", { scroll: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams, addPendingFiles, router, toast]);

  /** Повторный тап «Ассистент» — к низу ленты и фокус композера. */
  const onAssistantHome = useCallback(() => {
    setEmptyStacksKey((k) => k + 1);
    stickToBottomRef.current = true;
    scrollChatToBottom("smooth");
    const el = document.querySelector<HTMLTextAreaElement>(
      '[data-ai-chat-composer="1"] textarea'
    );
    try {
      el?.focus({ preventScroll: true });
    } catch {
      el?.focus();
    }
  }, [scrollChatToBottom]);

  useEffect(() => {
    const onHome = () => onAssistantHome();
    window.addEventListener(ASSISTANT_HOME_EVENT, onHome);
    return () => window.removeEventListener(ASSISTANT_HOME_EVENT, onHome);
  }, [onAssistantHome]);

  const sendText = async (rawText: string, filesOverride?: PendingAiChatFile[]) => {
    const text = rawText.trim();
    const filesToSend = filesOverride ?? pendingFiles;
    if ((!text && filesToSend.length === 0) || anySending) return;
    const providerNow = providerForModel(model);
    const providerReady =
      providerNow === "yandex"
        ? isAiConnectionReady(yandexConnection)
        : isAiConnectionReady(connection);
    if (!providerReady) {
      toast.error({
        title: "Провайдер недоступен",
        text:
          providerNow === "yandex"
            ? "Яндекс AI Studio сейчас недоступен"
            : "DeepSeek сейчас недоступен",
      });
      return;
    }
    sendingRef.current = true;
    setSending(true);
    stickToBottomRef.current = true;
    scrollInstantRef.current = true;

    let attachments: Awaited<ReturnType<typeof prepareAiChatAttachments>> = [];
    try {
      if (filesToSend.length > 0) {
        attachments = await prepareAiChatAttachments(filesToSend.map((p) => p.file));
        attachments = attachments.filter(
          (a) =>
            (a.kind === "image" && Boolean(a.data_base64)) ||
            (a.kind === "text" && (a.text || "").trim().length > 0)
        );
        if (!attachments.length) {
          throw new Error(
            "Не удалось подготовить файлы. Нужны изображения, PDF, XLSX, CSV/TXT или текст вручную."
          );
        }
      }
    } catch (err) {
      sendingRef.current = false;
      setSending(false);
      toast.error({
        title: "Не удалось подготовить файлы",
        text: err instanceof Error ? err.message : "Попробуйте ещё раз.",
      });
      return;
    }

    const hasImages = attachments.some((a) => a.kind === "image");
    const providerForSend = providerForModel(model);
    const visionModel = visionModelForProvider(providerForSend);
    const modelForSend = hasImages ? visionModel : model;

    const contentForApi = text;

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
    setAnimateUserIds((prev) => {
      const next = new Set(prev);
      next.add(optimistic.id);
      return next;
    });
    setMessages((prev) => [...prev, optimistic]);
    requestAnimationFrame(() => scrollChatToBottom("auto"));
    try {
      if (conversation?.id && modelForSend) {
        await patchAiThread(conversation.id, {
          model: modelForSend,
          provider: providerForSend,
        }).catch(() => undefined);
      }
      const res = await sendAiConversationMessage({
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
      stickToBottomRef.current = false;
      revealAssistantOnNextLayoutRef.current = true;
      setAnimateReplyIds((prev) => {
        const next = new Set(prev);
        next.add(res.assistant_message.id);
        return next;
      });
      setAnimateUserIds((prev) => {
        const next = new Set(prev);
        next.delete(optimistic.id);
        next.add(res.user_message.id);
        return next;
      });
      setMessages((prev) => {
        const serverIds = new Set([res.user_message.id, res.assistant_message.id]);
        const withoutDuplicates = prev.filter(
          (m) => m.id !== optimistic.id && !serverIds.has(m.id)
        );
        return [...withoutDuplicates, res.user_message, res.assistant_message];
      });
      if (res.conversation) setConversation(res.conversation);
      else if (res.thread) {
        setConversation({
          id: res.thread.id,
          title: res.thread.title,
          provider: res.thread.provider,
          model: res.thread.model,
          has_summary: res.thread.has_summary,
          created_at: res.thread.created_at,
          updated_at: res.thread.updated_at,
        });
      }
      setDraft("");
      revokePendingAiChatFiles(filesToSend);
      try {
        await markAiConversationRead();
        clearUnread();
      } catch {
        // Прочтение не должно ломать отправку.
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setDraft(text);
      setPendingFiles(filesToSend);
      toast.error({
        title: "Не удалось отправить сообщение",
        text: err instanceof Error ? err.message : "Попробуйте ещё раз.",
      });
    } finally {
      sendingRef.current = false;
      setSending(false);
      void fetchAiTokenUsage()
        .then(setTokenUsage)
        .catch(() => undefined);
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

  useEffect(() => {
    if (loading || anySending || onboardingResumeAttemptedRef.current) return;
    if (messages.length > 0 || autoSendPayloadRef.current || promptHandledRef.current) return;
    if (!selectedProviderReady) return;
    let cancelled = false;
    (async () => {
      try {
        const status = await fetchAiChatOnboarding();
        if (cancelled || !status.step || status.step === "done") return;
        onboardingResumeAttemptedRef.current = true;
        const greeting = await greetAiChatOnboarding();
        if (cancelled) return;
        setMessages((prev) => (prev.length ? prev : [greeting]));
        setAnimateReplyIds((prev) => {
          const next = new Set(prev);
          next.add(greeting.id);
          return next;
        });
      } catch {
        // Обычный пустой чат, если статус онбординга недоступен.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, anySending, messages.length, selectedProviderReady]);

  useEffect(() => {
    if (status === "loading" || loading) return;
    const frame = window.requestAnimationFrame(() => notifyPageTransitionReady("assistant"));
    return () => window.cancelAnimationFrame(frame);
  }, [status, loading]);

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

  const chatPane = (
    <section className="flex min-h-0 w-full flex-1 flex-col rounded-[9px] md:h-full">
      <div className={cn(CHAT_CONTENT_WIDTH_CLASS, "px-1 md:px-4")}>
        <MobileProfileHeader
          showSearch={false}
          showBaseCurrency={false}
          className="bg-transparent"
        />
      </div>

      <div className="relative min-h-0 flex-1">
        {/* Скролл на всю ширину области контента — полоса у правого края экрана (не колонки). */}
        <div
          ref={messagesScrollRef}
          onScroll={() => {
            if (userGesturingRef.current) {
              armUserScrollGestureEnd();
            } else if (!programmaticScrollRef.current) {
              updateJumpToBottomVisibility();
            }
            const el = messagesScrollRef.current;
            if (el && el.scrollTop < 80) {
              void loadOlderMessages();
            }
          }}
          onTouchStart={beginUserScrollGesture}
          onTouchEnd={armUserScrollGestureEnd}
          onTouchCancel={armUserScrollGestureEnd}
          onPointerDown={beginUserScrollGesture}
          onPointerUp={armUserScrollGestureEnd}
          onPointerCancel={armUserScrollGestureEnd}
          onWheel={noteUserWheelGesture}
          className="scrollbar-app absolute inset-0 min-h-0 overflow-y-auto overscroll-y-none"
          data-app-scroll-container
          style={{
            overflowAnchor: "none",
            WebkitOverflowScrolling: "touch",
            WebkitMaskImage: `linear-gradient(to bottom, transparent 0%, #000 ${CHAT_BOTTOM_FADE_PX}px, #000 calc(100% - ${CHAT_BOTTOM_FADE_PX}px), transparent 100%)`,
            maskImage: `linear-gradient(to bottom, transparent 0%, #000 ${CHAT_BOTTOM_FADE_PX}px, #000 calc(100% - ${CHAT_BOTTOM_FADE_PX}px), transparent 100%)`,
          }}
        >
          <div
            className={cn(
              CHAT_CONTENT_WIDTH_CLASS,
              "min-h-full px-1 md:px-4"
            )}
          >
          <div
            ref={messagesContentRef}
            className={cn(
              isEmptyChat
                ? "flex min-h-full w-full flex-col items-center justify-center py-6"
                : "w-full py-4"
            )}
          >
            {status === "loading" || loading ? (
              <div className="flex min-h-full w-full items-center justify-center py-6">
                <AppLoadingScreen compact />
              </div>
            ) : isEmptyChat ? (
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
                  <SuggestionPromptCards
                    key={`prompts-${emptyStacksKey}`}
                    stacked={!isDesktop}
                    disabled={!selectedProviderReady || anySending}
                    onSelect={(prompt) => void sendText(prompt)}
                  />
                </div>
                <div
                  aria-hidden
                  className="shrink-0 w-full"
                  style={{ height: CHAT_BOTTOM_SPACER_PX }}
                />
              </div>
            ) : (
              <AiChatMessageFeed
                messages={messages}
                personas={personas}
                animateReplyIds={animateReplyIds}
                animateUserIds={animateUserIds}
                onClearReplyAnimation={clearReplyAnimation}
                scrollParentRef={messagesScrollRef}
                header={
                  loadingOlder || hasMoreOlder ? (
                    <div
                      className="flex h-9 items-center justify-center text-center text-sm"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      {loadingOlder ? "Загрузка…" : hasMoreOlder ? "Прокрутите вверх для истории" : null}
                    </div>
                  ) : null
                }
                footer={
                  <>
                    {showThinking ? <AiChatThinking /> : null}
                    <div
                      aria-hidden
                      className="shrink-0"
                      style={{ height: CHAT_BOTTOM_SPACER_PX }}
                    />
                    <div ref={bottomRef} />
                  </>
                }
              />
            )}
          </div>
          </div>
        </div>

      </div>

      {/* Не <form>: на iOS PWA форма даёт accessory bar (↑↓ и ✓) над клавиатурой. */}
      <div
        className="relative z-[40] w-full shrink-0"
        style={
          !isDesktop
            ? {
                // В потоке + marginBottom=overlap: лента сжимается вместе с подъёмом,
                // scrollTop не «улетает», как при fixed.
                marginBottom: keyboardLift ? keyboardOverlap : 0,
                paddingBottom: keyboardLift
                  ? "12px"
                  : bottomNavClearance != null
                    ? `${bottomNavClearance + MOBILE_COMPOSER_NAV_GAP_PX}px`
                    : `calc(4.75rem + ${safeBottomCss})`,
              }
            : undefined
        }
      >
        {showJumpToBottom ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-full z-[41] mb-2 flex justify-center">
            <button
              type="button"
              aria-label="Прокрутить вниз"
              onClick={() => {
                // auto + settle: один клик до реального низа (smooth часто недоезжает
                // и виртуализатор домеривает высоту уже после анимации).
                scrollChatToBottom("auto");
              }}
              className="pointer-events-auto flex size-8 items-center justify-center rounded-full bg-black text-white/90 transition-transform active:scale-95"
            >
              <ChevronDown className="size-4" strokeWidth={1.5} />
            </button>
          </div>
        ) : null}
        <div className={cn(CHAT_CONTENT_WIDTH_CLASS, "px-1 pt-2 md:px-4 md:pb-0")}>
          {!anySending &&
          messages.length > 0 &&
          messages[messages.length - 1]?.role === "assistant" &&
          (messages[messages.length - 1]?.quick_replies?.length ?? 0) > 0 ? (
            <div className="pb-2">
              <QuickReplyChips
                replies={messages[messages.length - 1]?.quick_replies ?? []}
                disabled={anySending}
                onSelect={(reply) => void sendText(reply)}
              />
            </div>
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
            onVoiceError={(message) =>
              toast.error({ title: "Голосовой ввод", text: message })
            }
            tokenUsage={tokenUsage}
          />
        </div>
      </div>
    </section>
  );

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
      {!loading && status !== "loading" && !hasAnyAiKey ? (
        <div
          className={cn(
            CHAT_CONTENT_WIDTH_CLASS,
            "rounded-[9px] border border-dashed px-[15px] py-4 text-sm font-normal md:px-4 md:text-base"
          )}
          style={{ color: PLACEHOLDER_COLOR_DARK, borderColor: "rgba(72,59,166,0.25)" }}
        >
          AI-чат сейчас недоступен. Если у вас есть свой ключ DeepSeek или Яндекс AI
          Studio, его можно сохранить в личном кабинете.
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
