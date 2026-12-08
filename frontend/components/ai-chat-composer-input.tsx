"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  FileText,
  Mic,
  Paperclip,
  Plus,
  Send,
  Square,
  X,
} from "lucide-react";

import { useTheme } from "@/components/theme-provider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ACCENT,
  ACCENT2,
  ACCENT_FILL_LIGHT,
  ACCENT_FILL_MEDIUM,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  PLACEHOLDER_COLOR_LIGHT,
} from "@/lib/colors";
import { cn } from "@/lib/utils";

/** Высота textarea в одну строку. */
const MIN_TEXTAREA_HEIGHT_PX = 24;
/** Дальше поле не растёт, появляется scroll. */
const MAX_TEXTAREA_HEIGHT_PX = 140;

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

export type AiChatComposerModelOption = {
  value: string;
  label: string;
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

const VOICE_BAR_COUNT = 96;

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
      : Array.from({ length: VOICE_BAR_COUNT }, () => 0.35);
  const live = Boolean(levels && levels.length === VOICE_BAR_COUNT);

  return (
    <div className="flex h-[28px] w-full items-center justify-between" aria-hidden>
      {bars.map((level, i) => {
        const scale = Math.max(0.18, Math.min(1, level));
        return (
          <span
            key={i}
            className={cn(
              "h-[20px] w-px shrink-0 rounded-full",
              !live && "ai-voice-bar-fallback"
            )}
            style={{
              backgroundColor: "#FFFFFF",
              opacity: 0.55 + scale * 0.45,
              transform: live ? `scaleY(${scale})` : undefined,
              transformOrigin: "center",
              transition: live ? "transform 70ms linear, opacity 70ms linear" : undefined,
              animationDelay: live ? undefined : `${(i % 16) * 0.03}s`,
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
  className,
}: AiChatComposerInputProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [isFocused, setIsFocused] = React.useState(false);
  const [isHovered, setIsHovered] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [speechSupported, setSpeechSupported] = React.useState(false);
  const [voiceLevels, setVoiceLevels] = React.useState<number[] | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const baseDraftRef = React.useRef(value);
  /** Текст до старта текущей диктовки — для кнопки «сбросить». */
  const dictationBaselineRef = React.useRef(value);
  /** Не записывать результат распознавания в поле (отправка / сброс). */
  const skipVoiceCommitRef = React.useRef(false);
  const meterCleanupRef = React.useRef<(() => void) | null>(null);
  const locked = disabled || sending;

  const hasValue = String(value ?? "").length > 0;
  const backgroundColor = isFocused || isHovered ? ACCENT_FILL_MEDIUM : ACCENT_FILL_LIGHT;
  const borderColor = isFocused || listening ? ACCENT2 : ACCENT_FILL_MEDIUM;
  const insetBottom = `inset 0 -2px 0 0 ${borderColor}`;
  const boxShadow = isFocused || listening
    ? `${insetBottom}, 0 8px 25px -8px ${ACCENT2}`
    : insetBottom;

  const selectedModel = models.find((m) => m.value === model) ?? models[0];
  const modelChipLabel = selectedModel
    ? shortModelLabel(selectedModel.value, selectedModel.label)
    : "Модель";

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
      el.style.overflowY = "hidden";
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
    el.style.overflowY = contentHeight > MAX_TEXTAREA_HEIGHT_PX ? "auto" : "hidden";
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

  const startVoiceMeter = React.useCallback(async () => {
    stopVoiceMeter();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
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
    if (opts?.commit === false) {
      skipVoiceCommitRef.current = true;
    }
    try {
      recognitionRef.current?.abort();
    } catch {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
    }
    stopVoiceMeter();
    setListening(false);
  }, [stopVoiceMeter]);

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

    recognition.onresult = (event) => {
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
      stopVoiceMeter();
      setListening(false);
      recognitionRef.current = null;
      if (skipVoiceCommitRef.current) {
        skipVoiceCommitRef.current = false;
        return;
      }
      onChange(baseDraftRef.current.trimEnd());
    };

    try {
      recognition.start();
      setListening(true);
      void startVoiceMeter();
    } catch {
      stopVoiceMeter();
      setListening(false);
      onVoiceError?.("Не удалось запустить голосовой ввод");
    }
  }, [onChange, onVoiceError, startVoiceMeter, stopVoiceMeter, value]);

  const toggleListening = () => {
    if (locked) return;
    if (listening) stopListening();
    else startListening();
  };

  const discardDictation = () => {
    if (locked) return;
    const baseline = dictationBaselineRef.current;
    baseDraftRef.current = baseline;
    onChange(baseline);
    stopListening({ commit: false });
  };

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
      className={cn("relative w-full cursor-text", className)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("button, [role='menuitem'], [data-slot='dropdown-menu-trigger']")) {
          return;
        }
        textareaRef.current?.focus();
      }}
    >
      <div
        className="relative box-border rounded-[12px] transition-[box-shadow,background-color] duration-200"
        style={{
          backgroundColor,
          boxShadow,
        }}
      >
        <div className="relative z-10 flex flex-col gap-[8px] px-[12px] pb-[10px] pt-[12px]">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept={accept}
            multiple
            tabIndex={-1}
            onChange={(e) => {
              const files = e.target.files;
              if (files?.length) onFilesSelected?.(files);
              e.target.value = "";
            }}
          />

          {pendingFiles.length > 0 ? (
            <div className="flex flex-wrap gap-[6px]">
              {pendingFiles.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex max-w-full items-center gap-[6px] rounded-[8px] px-[8px] py-[5px] text-sm"
                  style={{
                    backgroundColor: "rgba(108, 93, 215, 0.22)",
                    color: ACTIVE_TEXT_DARK,
                  }}
                >
                  {p.isImage && p.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.previewUrl}
                      alt=""
                      className="size-7 shrink-0 rounded-[4px] object-cover"
                    />
                  ) : (
                    <FileText className="size-3.5 shrink-0" strokeWidth={1.5} />
                  )}
                  <span className="truncate">{p.name}</span>
                  <button
                    type="button"
                    className="shrink-0 rounded-[4px] p-[2px] opacity-70 transition-opacity hover:opacity-100"
                    aria-label={`Убрать ${p.name}`}
                    disabled={locked}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveFile?.(p.id);
                    }}
                  >
                    <X className="size-3.5" strokeWidth={1.5} />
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
            readOnly={listening}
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
              "auth-input scrollbar-dropdown w-full border-0 bg-transparent p-0 text-base leading-6",
              "focus-visible:border-0 focus-visible:outline-none focus-visible:ring-0",
              "transition-colors duration-200",
              isDark ? "" : "text-foreground"
            )}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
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
            onKeyDown={(e) => {
              if (listening) {
                e.preventDefault();
                return;
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />

          <div className="flex items-center gap-[6px]">
            <button
              type="button"
              disabled={locked || listening}
              aria-label="Прикрепить файл"
              className={cn(
                "inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px] transition-colors",
                "disabled:pointer-events-none disabled:opacity-50",
                "hover:bg-[rgba(108,93,215,0.18)]"
              )}
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
            >
              <Paperclip
                className="size-[18px]"
                strokeWidth={1.5}
                style={{ color: "#FFFFFF" }}
              />
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild disabled={locked || listening}>
                <button
                  type="button"
                  disabled={locked || listening}
                  aria-label="Выбор модели"
                  className={cn(
                    "inline-flex h-[36px] max-w-[220px] shrink-0 items-center gap-[4px] rounded-[9px] px-[10px] text-sm font-normal transition-colors",
                    "disabled:pointer-events-none disabled:opacity-50",
                    "hover:bg-[rgba(108,93,215,0.18)]"
                  )}
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="truncate">{modelChipLabel}</span>
                  <ChevronDown
                    className="size-3.5 shrink-0 opacity-70"
                    strokeWidth={1.5}
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="min-w-[280px]">
                {models.map((m) => {
                  const active = m.value === model;
                  return (
                    <DropdownMenuItem
                      key={m.value}
                      onSelect={() => onModelChange(m.value)}
                      className="justify-between gap-3"
                    >
                      <span className="truncate">{m.label}</span>
                      {active ? (
                        <Check className="size-4 shrink-0" strokeWidth={1.5} style={{ color: ACCENT }} />
                      ) : (
                        <span className="size-4 shrink-0" />
                      )}
                    </DropdownMenuItem>
                  );
                })}
                {onAddModel ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => onAddModel()}
                      className="gap-2"
                    >
                      <Plus className="size-4 shrink-0" strokeWidth={1.5} />
                      <span>Добавить провайдера…</span>
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="flex min-w-0 flex-1 items-center justify-center px-[6px]">
              {listening ? <VoiceWaveform active levels={voiceLevels} /> : null}
            </div>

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
                onClick={(e) => {
                  e.stopPropagation();
                  discardDictation();
                }}
              >
                <X className="size-[18px]" strokeWidth={1.5} style={{ color: "#FFFFFF" }} />
              </button>
            ) : null}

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
                onClick={(e) => {
                  e.stopPropagation();
                  toggleListening();
                }}
              >
                {listening ? (
                  <Square
                    className="size-[13px]"
                    strokeWidth={0}
                    fill="#FFFFFF"
                    style={{ color: "#FFFFFF" }}
                  />
                ) : (
                  <Mic
                    className="size-[18px]"
                    strokeWidth={1.5}
                    style={{ color: "#FFFFFF" }}
                  />
                )}
              </button>
            ) : null}

            <button
              type="button"
              disabled={locked || !canSend}
              aria-label="Отправить"
              className={cn(
                "inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px] transition-opacity",
                "disabled:pointer-events-none disabled:opacity-40"
              )}
              style={{
                backgroundColor: ACCENT,
                color: "#fff",
              }}
              onClick={(e) => {
                e.stopPropagation();
                handleSend();
              }}
            >
              <Send className="size-[16px]" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
