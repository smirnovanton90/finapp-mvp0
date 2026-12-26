"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ToastVariant = "error" | "success" | "info" | "warning";

export type ToastOptions = {
  /** Заголовок уведомления. Если не передан, используется заголовок по типу. */
  title?: string;
  /** Текст уведомления. */
  text?: string;
  /** Тип уведомления: цвет и иконка по умолчанию. */
  variant?: ToastVariant;
  /**
   * Своя иконка слева от текста. Если не передана — показывается стандартная
   * иконка типа. Передайте null, чтобы скрыть иконку.
   */
  icon?: React.ReactNode | null;
  /** Необязательное действие под текстом (например, ссылка). */
  action?: React.ReactNode;
};

type ToastInput = string | Omit<ToastOptions, "variant">;

type ToastItem = {
  id: string;
  variant: ToastVariant;
  title: string;
  text?: string;
  icon?: React.ReactNode | null;
  action?: React.ReactNode;
};

export type ToastApi = {
  show: (options: ToastOptions) => string;
  error: (input: ToastInput) => string;
  success: (input: ToastInput) => string;
  info: (input: ToastInput) => string;
  warning: (input: ToastInput) => string;
  dismiss: (id: string) => void;
  dismissAll: () => void;
};

const DEFAULT_TITLES: Record<ToastVariant, string> = {
  error: "Ошибка",
  success: "Готово",
  info: "Сообщение",
  warning: "Внимание",
};

const VARIANT_STYLES: Record<
  ToastVariant,
  { color: string; fill: string; border: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }
> = {
  error: {
    color: "#FB4C4F",
    fill: "rgba(251, 76, 79, 0.16)",
    border: "rgba(251, 76, 79, 0.32)",
    Icon: AlertCircle,
  },
  success: {
    color: "#34D399",
    fill: "rgba(52, 211, 153, 0.14)",
    border: "rgba(52, 211, 153, 0.32)",
    Icon: CheckCircle2,
  },
  warning: {
    color: "#FF8D28",
    fill: "rgba(255, 141, 40, 0.18)",
    border: "rgba(255, 141, 40, 0.34)",
    Icon: AlertTriangle,
  },
  info: {
    color: "#B7A8FF",
    fill: "rgba(127, 92, 255, 0.2)",
    border: "rgba(127, 92, 255, 0.36)",
    Icon: Info,
  },
};

const ToastContext = React.createContext<ToastApi | null>(null);

let toastSequence = 0;

function nextToastId(): string {
  toastSequence += 1;
  return `toast-${Date.now()}-${toastSequence}`;
}

function normalizeToastInput(
  input: ToastInput,
  variant: ToastVariant
): { title: string; text?: string } {
  if (typeof input === "string") {
    return { title: DEFAULT_TITLES[variant], text: input.trim() };
  }
  const title = input.title?.trim() || DEFAULT_TITLES[variant];
  const text = input.text?.trim();
  return { title, text: text || undefined };
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  const isDark = theme !== "light";
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const dismiss = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const dismissAll = React.useCallback(() => {
    setToasts([]);
  }, []);

  const show = React.useCallback((options: ToastOptions): string => {
    const variant = options.variant ?? "info";
    const title = options.title?.trim() || DEFAULT_TITLES[variant];
    const text = options.text?.trim() || undefined;
    const icon = options.icon;
    const action = options.action;
    const id = nextToastId();

    setToasts((prev) => {
      // Не плодим одинаковые уведомления, если пользователь ещё не закрыл предыдущее.
      const duplicate = prev.some(
        (toast) =>
          toast.variant === variant &&
          toast.title === title &&
          toast.text === text
      );
      if (duplicate) return prev;
      return [...prev, { id, variant, title, text, icon, action }];
    });

    return id;
  }, []);

  const makeVariantMethod = React.useCallback(
    (variant: ToastVariant) => (input: ToastInput): string => {
      const { title, text } = normalizeToastInput(input, variant);
      if (typeof input === "string") {
        return show({ variant, title, text });
      }
      return show({
        variant,
        title,
        text,
        icon: input.icon,
        action: input.action,
      });
    },
    [show]
  );

  const api = React.useMemo<ToastApi>(
    () => ({
      show,
      error: makeVariantMethod("error"),
      success: makeVariantMethod("success"),
      info: makeVariantMethod("info"),
      warning: makeVariantMethod("warning"),
      dismiss,
      dismissAll,
    }),
    [show, makeVariantMethod, dismiss, dismissAll]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {mounted && typeof document !== "undefined"
        ? createPortal(
            <div
              aria-label="Уведомления"
              className="pointer-events-none fixed inset-x-0 top-0 z-[10000] flex max-h-dvh flex-col items-center gap-2 overflow-x-hidden overflow-y-auto px-5 sm:px-6"
              style={{
                paddingTop: "calc(12px + env(safe-area-inset-top, 0px))",
                // Запас под тень карточки (offset 18px + blur 54px), иначе
                // scroll-контейнер обрезает её по нижней границе.
                paddingBottom: "88px",
              }}
            >
              {toasts.map((toast) => (
                <ToastCard
                  key={toast.id}
                  toast={toast}
                  isDark={isDark}
                  onDismiss={() => dismiss(toast.id)}
                />
              ))}
            </div>,
            document.body
          )
        : null}
    </ToastContext.Provider>
  );
}

function ToastCard({
  toast,
  isDark,
  onDismiss,
}: {
  toast: ToastItem;
  isDark: boolean;
  onDismiss: () => void;
}) {
  const variantStyle = VARIANT_STYLES[toast.variant];
  const DefaultIcon = variantStyle.Icon;
  const showIcon = toast.icon !== null;

  return (
    <div
      role={toast.variant === "error" ? "alert" : "status"}
      aria-live={toast.variant === "error" ? "assertive" : "polite"}
      className="toast-enter pointer-events-auto relative flex w-full max-w-[460px] items-start gap-3 overflow-hidden rounded-[14px] border px-3.5 py-3 shadow-[0_18px_54px_rgba(0,0,0,0.5)] backdrop-blur-2xl"
      style={{
        backgroundColor: isDark ? "rgba(25, 23, 50, 0.9)" : "rgba(255, 255, 255, 0.95)",
        borderColor: isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(0, 0, 0, 0.08)",
        backgroundImage: isDark
          ? "linear-gradient(135deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 42%)"
          : undefined,
      }}
    >
      {showIcon ? (
        <span
          className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] border"
          style={{
            color: variantStyle.color,
            backgroundColor: variantStyle.fill,
            borderColor: variantStyle.border,
          }}
          aria-hidden
        >
          {toast.icon !== undefined && toast.icon !== null ? (
            toast.icon
          ) : (
            <DefaultIcon className="size-[18px]" strokeWidth={1.75} />
          )}
        </span>
      ) : null}

      <div className="min-w-0 flex-1 py-0.5">
        <p
          className="break-words text-[15px] font-semibold leading-[1.25]"
          style={{ color: isDark ? "rgba(255, 255, 255, 0.95)" : "rgba(0, 0, 0, 0.85)" }}
        >
          {toast.title}
        </p>
        {toast.text ? (
          <p
            className="mt-1 whitespace-pre-line break-words text-[13px] leading-[1.4]"
            style={{ color: isDark ? "rgba(255, 255, 255, 0.7)" : "rgba(0, 0, 0, 0.62)" }}
          >
            {toast.text}
          </p>
        ) : null}
        {toast.action ? <div className="mt-2">{toast.action}</div> : null}
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Закрыть уведомление"
        onClick={onDismiss}
        className={cn(
          // Как у IconButton в модалках приложения: 32×32, скругление 9px.
          // mt-1 выравнивает центр кнопки по центру левой иконки 36×36 (mt-0.5).
          "mt-1 h-8 w-8 shrink-0 rounded-[9px]",
          "bg-transparent shadow-xs hover:bg-input/20 dark:bg-input/30 dark:hover:bg-input/50",
          "text-[rgba(197,191,241,0.6)]"
        )}
      >
        <Image
          src="/images/chat-controls/close.png"
          alt=""
          width={20}
          height={20}
          unoptimized
          className="size-5 object-contain"
        />
      </Button>
    </div>
  );
}

export function useToast(): ToastApi {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return context;
}
