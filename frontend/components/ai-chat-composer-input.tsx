"use client";

import * as React from "react";
import Image from "next/image";
import {
  Check,
  ChevronDown,
  FileText,
  Plus,
} from "lucide-react";

import { AiChatTokenRemainder } from "@/components/ai-chat-token-remainder";
import { MobileSearchSelectOverlay } from "@/components/mobile-search-select-overlay";
import { getMobileSearchFieldStyle } from "@/components/mobile-search-field";
import { useTheme } from "@/components/theme-provider";
import {
  ACCENT,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  PLACEHOLDER_COLOR_LIGHT,
} from "@/lib/colors";
import {
  aiProviderIconSrc,
  PROVIDER_LABELS,
  providerForModel,
  type AiChatProviderId,
} from "@/lib/ai-chat-providers";
import type { AiTokenUsageOut } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Высота textarea в одну строку. */
const MIN_TEXTAREA_HEIGHT_PX = 24;
/** Дальше поле не растёт, появляется scroll. */
const MAX_TEXTAREA_HEIGHT_PX = 140;
/** Кол-во столбиков волны (live-метр и fallback). */
const VOICE_BAR_COUNT = 36;

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/**
 * Контейнеры, которые браузер может прокрутить при focus в поле
 * (включая overflow:hidden — Chrome/Edge крутят и их).
 */
function collectFocusScrollContainers(from: HTMLElement | null): HTMLElement[] {
  const out: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  const add = (el: HTMLElement | null | undefined) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    out.push(el);
  };

  document
    .querySelectorAll<HTMLElement>("[data-app-scroll-container]")
    .forEach((el) => add(el));

  let node: HTMLElement | null = from;
  while (node && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    if (
      (oy === "auto" ||
        oy === "scroll" ||
        oy === "overlay" ||
        oy === "hidden") &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      add(node);
    }
    node = node.parentElement;
  }

  const scrolling = document.scrollingElement;
  if (scrolling instanceof HTMLElement) add(scrolling);
  add(document.documentElement);
  add(document.body);
  return out;
}

/**
 * Только читать уже выданное разрешение — без нового системного диалога.
 * На iOS Permissions API для microphone часто нет: тогда не трогаем getUserMedia
 * рядом с SpeechRecognition (иначе второй запрос доступа).
 */
async function isMicrophoneAlreadyGranted(): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  const perms = navigator.permissions;
  if (!perms?.query) return false;
  try {
    const status = await perms.query({
      name: "microphone" as PermissionName,
    });
    return status.state === "granted";
  } catch {
    return false;
  }
}

export type AiChatComposerModelOption = {
  value: string;
  label: string;
  provider?: AiChatProviderId;
};

export type AiChatComposerPendingFile = {
  id: string;
  name: string;
  isImage?: boolean;
  previewUrl?: string | null;
};

type AiChatComposerInputProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  sending?: boolean;
  canSend?: boolean;
  model: string;
  models: AiChatComposerModelOption[];
  onModelChange: (model: string) => void;
  /** Пункт «Добавить провайдера» → настройки в кабинете. */
  onAddModel?: () => void;
  pendingFiles?: AiChatComposerPendingFile[];
  onRemoveFile?: (id: string) => void;
  /** MIME/расширения для скрытого file input внутри поля. */
  accept?: string;
  onFilesSelected?: (files: FileList | File[]) => void;
  onSend?: () => void;
  onVoiceError?: (message: string) => void;
  /** Лимит AI: после выбора модели, внутри поля. */
  tokenUsage?: AiTokenUsageOut | null;
  className?: string;
};

function shortModelLabel(value: string, label: string): string {
  // Уже «Провайдер - модель» — для чипа оставляем как есть (truncate в кнопке).
  if (label.includes(" - ")) return label;
  const v = value.toLowerCase();
  const l = label.toLowerCase();
  if (l.includes("reasoner") || v.includes("reasoner")) return "Reasoner";
  if (l.includes("yandexgpt lite") || v.includes("yandexgpt-lite")) return "Ya Lite";
  if (l.includes("yandexgpt") || v.startsWith("yandexgpt")) return "YaGPT";
  if (l.includes("qwen3.5") || v.includes("qwen3.5")) return "Qwen3.5";
  if (l.includes("qwen") || v.includes("qwen")) return "Qwen";
  if (l.includes("gpt oss 120") || v.includes("gpt-oss-120")) return "OSS120";
  if (l.includes("gpt oss") || v.includes("gpt-oss")) return "OSS20";
  if (l.includes("flash") || v.includes("flash")) return "Flash";
  if (l.includes("chat") || v.includes("chat")) return "Chat";
  const tail = value.split("/").pop() || value;
  const parts = tail.split("-");
  return parts[parts.length - 1] || label;
}

/** Волна записи: только transform/opacity (без анимации height). */
function VoiceWaveform({
  active,
  levels,
}: {
  active: boolean;
  levels: number[] | null;
}) {
  if (!active) return null;
  const bars =
    levels && levels.length === VOICE_BAR_COUNT
      ? levels
      : Array.from({ length: VOICE_BAR_COUNT }, () => 0.28);
  const live = Boolean(levels && levels.length === VOICE_BAR_COUNT);

  return (
    <div className="flex h-[28px] w-full items-center justify-between gap-px" aria-hidden>
      {bars.map((level, i) => {
        const scale = Math.max(0.12, Math.min(1, level));
        return (
          <span
            key={i}
            className={cn(
              "h-[20px] w-[2px] shrink-0 rounded-full",
              !live && "ai-voice-bar-fallback"
            )}
            style={{
              backgroundColor: "#FFFFFF",
              opacity: 0.35 + scale * 0.65,
              transform: live ? `scaleY(${scale})` : undefined,
              transformOrigin: "center",
              transition: live ? "transform 70ms linear, opacity 70ms linear" : undefined,
              animationDelay: live ? undefined : `${(i % 12) * 0.04}s`,
            }}
          />
        );
      })}
    </div>
  );
}

/** Композер AI-чата: поле + кнопки внутри (как в ChatGPT / Claude). */
export function AiChatComposerInput({
  value,
  onChange,
  placeholder = "Сообщение…",
  disabled = false,
  sending = false,
  canSend = false,
  model,
  models,
  onModelChange,
  onAddModel,
  pendingFiles = [],
  onRemoveFile,
  accept,
  onFilesSelected,
  onSend,
  onVoiceError,
  tokenUsage = null,
  className,
}: AiChatComposerInputProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [isFocused, setIsFocused] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [speechSupported, setSpeechSupported] = React.useState(false);
  const [voiceLevels, setVoiceLevels] = React.useState<number[] | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  /** Позиции скролла до фокуса — восстанавливаем, если браузер «утащил» ленту. */
  const pinnedScrollRef = React.useRef<{ el: HTMLElement; top: number }[]>([]);
  const scrollRestoreTimersRef = React.useRef<number[]>([]);
  const baseDraftRef = React.useRef(value);
  /** Текст до старта текущей диктовки — для кнопки «сбросить». */
  const dictationBaselineRef = React.useRef(value);
  /** Не записывать результат распознавания в поле (отправка / сброс). */
  const skipVoiceCommitRef = React.useRef(false);
  /** Сессия распознавания активна — игнор onresult после stop. */
  const recognitionActiveRef = React.useRef(false);
  const valueRef = React.useRef(value);
  const meterCleanupRef = React.useRef<(() => void) | null>(null);
  const locked = disabled || sending;

  React.useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const hasValue = String(value ?? "").length > 0;
  /** Как MobileSearchField / поля транзакции: ACCENT_FILL, без бордера и тени. */
  const shellStyle = getMobileSearchFieldStyle(
    isFocused || listening,
    hasValue || pendingFiles.length > 0 || listening
  );

  const selectedModel = models.find((m) => m.value === model) ?? models[0] ?? null;
  const selectedProvider: AiChatProviderId = selectedModel
    ? selectedModel.provider ?? providerForModel(selectedModel.value)
    : "deepseek";
  const modelChipLabel = selectedModel
    ? shortModelLabel(selectedModel.value, selectedModel.label)
    : "Модель";

  const modelFilter = React.useCallback(
    (opts: AiChatComposerModelOption[], query: string) => {
      const q = query.trim().toLowerCase();
      if (!q) return opts;
      return opts.filter((opt) => {
        const provider = opt.provider ?? providerForModel(opt.value);
        const hay = [
          opt.label,
          opt.value,
          PROVIDER_LABELS[provider],
          provider,
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    },
    []
  );

  const syncHeight = React.useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    // Однострочный ввод: не трогаем height — иначе flex-чат дрожит на каждый символ.
    if (
      el.offsetHeight <= MIN_TEXTAREA_HEIGHT_PX + 1 &&
      el.scrollHeight <= MIN_TEXTAREA_HEIGHT_PX + 1
    ) {
      if (el.style.height !== `${MIN_TEXTAREA_HEIGHT_PX}px`) {
        el.style.height = `${MIN_TEXTAREA_HEIGHT_PX}px`;
      }
      return;
    }
    // Многострочный: сжимаем до минимума строки, мерим, ставим итог (без height: 0).
    const prev = el.offsetHeight;
    el.style.height = `${MIN_TEXTAREA_HEIGHT_PX}px`;
    const contentHeight = el.scrollHeight;
    const next = Math.min(
      Math.max(contentHeight, MIN_TEXTAREA_HEIGHT_PX),
      MAX_TEXTAREA_HEIGHT_PX
    );
    el.style.height = `${next !== prev ? next : prev}px`;
  }, []);

  React.useLayoutEffect(() => {
    syncHeight();
  }, [value, syncHeight, pendingFiles.length]);

  React.useEffect(() => {
    setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
  }, []);

  const stopVoiceMeter = React.useCallback(() => {
    meterCleanupRef.current?.();
    meterCleanupRef.current = null;
    setVoiceLevels(null);
  }, []);

  const clearScrollRestoreTimers = React.useCallback(() => {
    for (const id of scrollRestoreTimersRef.current) {
      window.clearTimeout(id);
    }
    scrollRestoreTimersRef.current = [];
  }, []);

  const pinScrollContainers = React.useCallback(() => {
    const els = collectFocusScrollContainers(textareaRef.current);
    pinnedScrollRef.current = els.map((el) => ({ el, top: el.scrollTop }));
  }, []);

  const restorePinnedScroll = React.useCallback(() => {
    for (const { el, top } of pinnedScrollRef.current) {
      if (Math.abs(el.scrollTop - top) > 0) {
        el.scrollTop = top;
      }
    }
    // Window/document иногда уезжают отдельно от контейнера ленты.
    if (window.scrollY !== 0) window.scrollTo(0, 0);
    if (document.documentElement.scrollTop) {
      document.documentElement.scrollTop = 0;
    }
    if (document.body.scrollTop) {
      document.body.scrollTop = 0;
    }
  }, []);

  /** Единый анти-jump: mobile + desktop — после focus дожимаем сохранённый scroll. */
  const scheduleScrollRestore = React.useCallback(() => {
    clearScrollRestoreTimers();
    restorePinnedScroll();
    const run = () => restorePinnedScroll();
    requestAnimationFrame(() => {
      run();
      requestAnimationFrame(run);
    });
    for (const ms of [0, 32, 80, 160, 280]) {
      scrollRestoreTimersRef.current.push(window.setTimeout(run, ms));
    }
  }, [clearScrollRestoreTimers, restorePinnedScroll]);

  const focusComposerField = React.useCallback(() => {
    const el = textareaRef.current;
    if (!el || locked) return;
    pinScrollContainers();
    // preventScroll: и iOS, и desktop Chromium иначе крутят ленту чата.
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    scheduleScrollRestore();
  }, [locked, pinScrollContainers, scheduleScrollRestore]);

  const keepTextareaFocused = React.useCallback(() => {
    focusComposerField();
  }, [focusComposerField]);

  React.useEffect(() => {
    return () => clearScrollRestoreTimers();
  }, [clearScrollRestoreTimers]);

  const startVoiceMeter = React.useCallback(async () => {
    stopVoiceMeter();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    // Не запрашиваем микрофон второй раз: live-волна только если доступ уже есть.
    // Иначе CSS-fallback; разрешение даёт один раз SpeechRecognition (и PWA его помнит).
    const alreadyGranted = await isMicrophoneAlreadyGranted();
    if (!alreadyGranted) {
      setVoiceLevels(null);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let raf = 0;
      let alive = true;

      const tick = () => {
        if (!alive) return;
        analyser.getByteFrequencyData(data);
        const next: number[] = [];
        const usable = Math.max(8, Math.floor(data.length * 0.55));
        for (let i = 0; i < VOICE_BAR_COUNT; i += 1) {
          const idx = Math.min(
            usable - 1,
            Math.floor((i / (VOICE_BAR_COUNT - 1)) * (usable - 1))
          );
          // Чуть поднимаем середину спектра — визуально «голоснее».
          const boosted = Math.min(255, data[idx] * 1.35);
          next.push(Math.min(1, boosted / 180));
        }
        setVoiceLevels(next);
        raf = window.requestAnimationFrame(tick);
      };
      raf = window.requestAnimationFrame(tick);

      meterCleanupRef.current = () => {
        alive = false;
        window.cancelAnimationFrame(raf);
        try {
          source.disconnect();
          analyser.disconnect();
        } catch {
          /* ignore */
        }
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
        setVoiceLevels(null);
      };
    } catch {
      // Без доступа к stream оставляем CSS-запасную анимацию.
      setVoiceLevels(null);
    }
  }, [stopVoiceMeter]);

  React.useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        /* ignore */
      }
      recognitionRef.current = null;
      stopVoiceMeter();
    };
  }, [stopVoiceMeter]);

  const stopListening = React.useCallback((opts?: { commit?: boolean }) => {
    const commit = opts?.commit !== false;
    recognitionActiveRef.current = false;
    if (!commit) {
      skipVoiceCommitRef.current = true;
    } else {
      // abort() отбрасывает interim — сначала фиксируем текст из поля.
      skipVoiceCommitRef.current = false;
      const snapshot = valueRef.current;
      baseDraftRef.current = snapshot;
      onChange(snapshot);
    }
    try {
      // stop() даёт шанс финализировать фразу; abort() сразу рвёт без commit.
      if (commit) recognitionRef.current?.stop();
      else recognitionRef.current?.abort();
    } catch {
      try {
        recognitionRef.current?.abort();
      } catch {
        /* ignore */
      }
    }
    stopVoiceMeter();
    setListening(false);
  }, [onChange, stopVoiceMeter]);

  const startListening = React.useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onVoiceError?.("Голосовой ввод не поддерживается в этом браузере");
      return;
    }
    try {
      recognitionRef.current?.abort();
    } catch {
      /* ignore */
    }

    const recognition = new Ctor();
    recognition.lang = "ru-RU";
    recognition.continuous = true;
    recognition.interimResults = true;
    dictationBaselineRef.current = value;
    baseDraftRef.current = value;
    recognitionRef.current = recognition;
    recognitionActiveRef.current = true;
    skipVoiceCommitRef.current = false;

    recognition.onresult = (event) => {
      if (!recognitionActiveRef.current) return;
      let finalChunk = "";
      let interimChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result[0]?.transcript || "";
        if (result.isFinal) finalChunk += piece;
        else interimChunk += piece;
      }
      if (finalChunk.trim()) {
        const base = baseDraftRef.current;
        const sep = base && !/\s$/.test(base) ? " " : "";
        baseDraftRef.current = `${base}${sep}${finalChunk.trim()}`;
      }
      const base = baseDraftRef.current;
      if (interimChunk.trim()) {
        const sep = base && !/\s$/.test(base) ? " " : "";
        onChange(`${base}${sep}${interimChunk.trim()}`);
      } else {
        onChange(base);
      }
    };

    recognition.onerror = (event) => {
      recognitionActiveRef.current = false;
      stopVoiceMeter();
      setListening(false);
      const code = event.error || "";
      if (code === "not-allowed" || code === "service-not-allowed") {
        onVoiceError?.("Нет доступа к микрофону");
      } else if (code === "no-speech") {
        onVoiceError?.("Речь не распознана — попробуйте ещё раз");
      } else if (code && code !== "aborted") {
        onVoiceError?.("Не удалось распознать речь");
      }
    };

    recognition.onend = () => {
      recognitionActiveRef.current = false;
      stopVoiceMeter();
      setListening(false);
      recognitionRef.current = null;
      if (skipVoiceCommitRef.current) {
        skipVoiceCommitRef.current = false;
        return;
      }
      // Уже зафиксировали snapshot в stopListening; подстрахуем finals.
      onChange(baseDraftRef.current.trimEnd());
    };

    try {
      recognition.start();
      setListening(true);
      keepTextareaFocused();
      void startVoiceMeter();
    } catch {
      recognitionActiveRef.current = false;
      stopVoiceMeter();
      setListening(false);
      onVoiceError?.("Не удалось запустить голосовой ввод");
    }
  }, [
    keepTextareaFocused,
    onChange,
    onVoiceError,
    startVoiceMeter,
    stopVoiceMeter,
    value,
  ]);

  const toggleListening = () => {
    if (locked) return;
    if (listening) {
      stopListening();
      keepTextareaFocused();
    } else {
      startListening();
    }
  };

  // После смены UI (волна / крестик) iOS может снять фокус — вернуть, чтобы клавиатура жила.
  React.useLayoutEffect(() => {
    if (!listening) return;
    keepTextareaFocused();
    const t1 = window.setTimeout(keepTextareaFocused, 0);
    const t2 = window.setTimeout(keepTextareaFocused, 50);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [listening, keepTextareaFocused]);

  const discardDictation = () => {
    if (locked) return;
    const baseline = dictationBaselineRef.current;
    baseDraftRef.current = baseline;
    onChange(baseline);
    stopListening({ commit: false });
  };

  const sentByPointerRef = React.useRef(false);

  const handleSend = () => {
    if (locked || !canSend) return;
    if (listening) {
      baseDraftRef.current = "";
      stopListening({ commit: false });
    }
    onSend?.();
  };

  return (
    <div
      data-ai-chat-composer="1"
      className={cn("relative w-full cursor-text", className)}
      onPointerDown={() => {
        // Снимок до focus-scroll браузера (desktop + mobile).
        pinScrollContainers();
      }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("button, [role='menuitem'], [role='dialog']")) {
          return;
        }
        focusComposerField();
      }}
    >
      <div
        className="relative box-border overflow-hidden rounded-[9px] transition-[background-color] duration-200"
        style={shellStyle}
      >
        {/* При диктовке форма та же: текст в textarea, крестик + стоп в ряду кнопок. */}
        <div className="relative z-10 flex flex-col gap-[8px] px-[12px] pb-[10px] pt-[12px]">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept={accept}
            multiple
            tabIndex={-1}
            // iOS: не даём file input забирать фокус и открывать клавиатуру.
            onFocus={(e) => e.target.blur()}
            onChange={(e) => {
              const files = e.target.files;
              if (files?.length) onFilesSelected?.(files);
              e.target.value = "";
              e.target.blur();
              // После системного picker iOS иногда оставляет фокус на textarea —
              // тогда бар считает клавиатуру открытой и прячется.
              if (
                document.activeElement instanceof HTMLElement &&
                document.activeElement !== e.target
              ) {
                document.activeElement.blur();
              }
            }}
          />

          {pendingFiles.length > 0 ? (
            <div className="flex max-h-40 flex-wrap gap-[6px] overflow-y-auto md:max-h-none">
              {pendingFiles.map((p) => (
                <span
                  key={p.id}
                  className="relative inline-flex items-center justify-center overflow-hidden rounded-[12px]"
                  style={{
                    backgroundColor: "rgba(108, 93, 215, 0.22)",
                    color: ACTIVE_TEXT_DARK,
                  }}
                  title={p.name}
                >
                  {p.isImage && p.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.previewUrl}
                      alt=""
                      className="h-24 w-24 object-cover"
                    />
                  ) : (
                    <span className="inline-flex size-14 items-center justify-center">
                      <FileText className="size-7 shrink-0" strokeWidth={1.5} />
                    </span>
                  )}
                  <button
                    type="button"
                    className="absolute right-1 top-1 rounded-[4px] bg-black/45 p-[2px] opacity-90 transition-opacity hover:opacity-100"
                    aria-label={`Убрать ${p.name}`}
                    disabled={locked}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveFile?.(p.id);
                    }}
                  >
                    <Image src="/images/chat-controls/close.png" width={14} height={14} alt="" unoptimized />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <textarea
            ref={textareaRef}
            value={value}
            rows={1}
            disabled={locked}
            // Не readOnly при диктовке: на iOS readOnly схлопывает клавиатуру.
            // Ввод с клавиатуры режем в onChange/onKeyDown, фокус оставляем.
            placeholder={listening ? "Слушаю…" : placeholder}
            style={{
              ...(isDark
                ? {
                    ["--auth-placeholder-color" as string]: PLACEHOLDER_COLOR_DARK,
                    color:
                      hasValue || listening ? ACTIVE_TEXT_DARK : PLACEHOLDER_COLOR_DARK,
                  }
                : {
                    ["--auth-placeholder-color" as string]: PLACEHOLDER_COLOR_LIGHT,
                  }),
              resize: "none",
              minHeight: MIN_TEXTAREA_HEIGHT_PX,
            }}
            className={cn(
              "auth-input scrollbar-dropdown max-h-[18dvh] w-full overflow-y-auto border-0 bg-transparent p-0 text-base leading-6 md:max-h-none",
              "focus-visible:border-0 focus-visible:outline-none focus-visible:ring-0",
              "transition-colors duration-200",
              isDark ? "" : "text-foreground"
            )}
            onFocus={() => {
              setIsFocused(true);
              // Нативный клик по textarea игнорирует preventScroll — дожимаем позицию.
              scheduleScrollRestore();
            }}
            onBlur={() => setIsFocused(false)}
            onPointerDown={() => {
              pinScrollContainers();
            }}
            onChange={(e) => {
              if (listening) return;
              onChange(e.target.value);
            }}
            onPaste={(e) => {
              if (locked || listening) return;
              const dt = e.clipboardData;
              if (!dt) return;
              const files: File[] = [];
              if (dt.files?.length) {
                for (let i = 0; i < dt.files.length; i += 1) {
                  const f = dt.files.item(i);
                  if (f) files.push(f);
                }
              }
              if (!files.length && dt.items?.length) {
                for (let i = 0; i < dt.items.length; i += 1) {
                  const item = dt.items[i];
                  if (item.kind !== "file") continue;
                  const f = item.getAsFile();
                  if (f) files.push(f);
                }
              }
              if (!files.length) return;
              e.preventDefault();
              onFilesSelected?.(files);
            }}
            enterKeyHint="enter"
            onKeyDown={(e) => {
              if (listening) {
                e.preventDefault();
                return;
              }
              // iPhone: Enter переносит строку, отправка кнопкой.
              // Компьютер: Enter отправляет, Shift+Enter переносит строку.
              if (e.key === "Enter") {
                const ios =
                  /iP(hone|ad|od)/.test(navigator.userAgent) ||
                  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
                if (!ios && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }
            }}
          />

          <div className="flex items-center gap-[6px]">
            {listening ? (
              <button
                type="button"
                disabled={locked}
                aria-label="Сбросить диктовку"
                className={cn(
                  "inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px] transition-colors",
                  "disabled:pointer-events-none disabled:opacity-50",
                  "hover:bg-[rgba(108,93,215,0.18)]"
                )}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  discardDictation();
                  keepTextareaFocused();
                }}
              >
                <Image src="/images/chat-controls/close.png" width={20} height={20} alt="" unoptimized />
              </button>
            ) : (
              <button
                type="button"
                disabled={locked}
                aria-label="Прикрепить файл"
                className={cn(
                  "inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px] transition-colors",
                  "disabled:pointer-events-none disabled:opacity-50",
                  "hover:bg-[rgba(108,93,215,0.18)]"
                )}
                onPointerDown={(e) => {
                  // iOS PWA: без preventDefault жест сначала фокусит textarea →
                  // вспышка клавиатуры, потом picker, бар залипает скрытым.
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const active = document.activeElement;
                  if (active instanceof HTMLElement && active !== fileInputRef.current) {
                    active.blur();
                  }
                  // Синхронно в жесте пользователя — иначе iOS может не открыть picker.
                  fileInputRef.current?.click();
                }}
              >
                <Image src="/images/chat-controls/attach.png" width={24} height={24} alt="" unoptimized />
              </button>
            )}

            {listening ? (
              <div className="min-w-0 flex-1 px-[6px]">
                <VoiceWaveform active levels={voiceLevels} />
              </div>
            ) : (
              <>
                <MobileSearchSelectOverlay
                  value={selectedModel}
                  options={models}
                  getOptionLabel={(m) => m.label}
                  getOptionKey={(m) => m.value}
                  filterOptions={modelFilter}
                  onSelect={(m) => onModelChange(m.value)}
                  placeholder="Модель"
                  searchPlaceholder="Провайдер или модель"
                  ariaLabel="Выбор модели"
                  emptyMessage="Нет доступных моделей"
                  noResultsMessage="Ничего не найдено"
                  disabled={locked}
                  listHeaderAction={
                    onAddModel
                      ? {
                          label: "Добавить провайдера…",
                          onClick: onAddModel,
                          icon: (
                            <Plus
                              className="size-5 shrink-0"
                              strokeWidth={1.5}
                              style={{ color: ACTIVE_TEXT_DARK }}
                            />
                          ),
                        }
                      : undefined
                  }
                  renderOption={(m) => {
                    const provider = m.provider ?? providerForModel(m.value);
                    const active = m.value === model;
                    return (
                      <>
                        <Image
                          src={aiProviderIconSrc(provider)}
                          alt=""
                          width={32}
                          height={32}
                          unoptimized
                          className="size-8 shrink-0 object-contain"
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-base font-medium leading-5">
                            {m.label}
                          </span>
                          <span
                            className="truncate text-sm font-normal leading-4"
                            style={{ color: PLACEHOLDER_COLOR_DARK }}
                          >
                            {PROVIDER_LABELS[provider]}
                          </span>
                        </span>
                        <span
                          className="grid size-6 shrink-0 place-items-center rounded-full"
                          style={{
                            backgroundColor: active
                              ? ACCENT
                              : "rgba(255,255,255,0.08)",
                            color: active ? "#fff" : "transparent",
                          }}
                          aria-hidden
                        >
                          <Check className="size-3.5" strokeWidth={2.5} />
                        </span>
                      </>
                    );
                  }}
                  renderTrigger={({ disabled: triggerDisabled, openOverlay }) => (
                    <button
                      type="button"
                      disabled={triggerDisabled}
                      aria-label="Выбор модели"
                      className={cn(
                        "inline-flex h-[36px] max-w-[220px] shrink-0 items-center gap-[6px] rounded-[9px] px-[10px] text-sm font-normal transition-colors",
                        "disabled:pointer-events-none disabled:opacity-50",
                        "hover:bg-[rgba(108,93,215,0.18)]"
                      )}
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                      onClick={(e) => {
                        e.stopPropagation();
                        openOverlay();
                      }}
                    >
                      <Image
                        src={aiProviderIconSrc(selectedProvider)}
                        alt=""
                        width={18}
                        height={18}
                        unoptimized
                        className="size-[18px] shrink-0 object-contain"
                      />
                      <span className="truncate">{modelChipLabel}</span>
                      <ChevronDown
                        className="size-3.5 shrink-0 opacity-70"
                        strokeWidth={1.5}
                      />
                    </button>
                  )}
                />
                {tokenUsage && tokenUsage.monthly_limit_credits_micro > 0 ? (
                  <AiChatTokenRemainder usage={tokenUsage} />
                ) : (
                  <div className="min-w-0 flex-1" />
                )}
              </>
            )}

            {speechSupported ? (
              <button
                type="button"
                disabled={locked}
                aria-label={listening ? "Остановить запись" : "Голосовой ввод"}
                aria-pressed={listening}
                className={cn(
                  "inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px] transition-colors",
                  "disabled:pointer-events-none disabled:opacity-50",
                  "hover:bg-[rgba(108,93,215,0.18)]"
                )}
                onPointerDown={(e) => {
                  // Не даём снять фокус с textarea → клавиатура остаётся открытой.
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  toggleListening();
                  keepTextareaFocused();
                }}
              >
                {listening ? (
                  <Image src="/images/chat-controls/stop.png" width={18} height={18} alt="" unoptimized />
                ) : (
                  <Image src="/images/chat-controls/microphone.png" width={24} height={24} alt="" unoptimized />
                )}
              </button>
            ) : null}

            <div
              className={cn(
                "shrink-0 overflow-hidden transition-[width] duration-200 ease-out motion-reduce:transition-none",
                canSend || sending ? "w-[36px]" : "w-0"
              )}
            >
              <button
                type="button"
                disabled={locked || !canSend}
                aria-label="Отправить"
                aria-hidden={!(canSend || sending)}
                tabIndex={canSend || sending ? 0 : -1}
                className={cn(
                  "inline-flex h-[36px] w-[36px] items-center justify-center rounded-[9px]",
                  "transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
                  canSend || sending
                    ? "translate-x-0 opacity-100"
                    : "pointer-events-none translate-x-full opacity-0",
                  "disabled:pointer-events-none disabled:opacity-40"
                )}
                style={{
                  backgroundColor: ACCENT,
                  color: "#fff",
                }}
                onPointerDown={(e) => {
                  // iOS PWA: отправляем на pointerdown. Если ждать click, blur
                  // сворачивает клавиатуру, композер прыгает и жест «теряется».
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  sentByPointerRef.current = true;
                  handleSend();
                  window.setTimeout(() => {
                    sentByPointerRef.current = false;
                  }, 400);
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  // После pointerdown click тоже приходит — не шлём дважды.
                  // Чистый click (клавиатура / a11y) — отправляем здесь.
                  if (sentByPointerRef.current) return;
                  handleSend();
                }}
              >
                <Image
                  src="/images/chat-controls/send.png"
                  width={23}
                  height={23}
                  alt=""
                  unoptimized
                  className="shrink-0"
                />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
