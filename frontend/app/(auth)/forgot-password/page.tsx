"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AuthShell, AuthTextLink, AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { AuthInput } from "@/components/ui/auth-input";
import { useToast } from "@/components/ui/toast";
import { ACCENT } from "@/lib/colors";
import { AuthApiError, requestPasswordReset } from "@/lib/auth-api";
import { isValidEmail, normalizeEmail } from "@/lib/auth-validation";
import { formatWaitTime } from "@/lib/wait-time";

export default function ForgotPasswordPage() {
  const toast = useToast();
  const [step, setStep] = useState<"form" | "sent">("form");
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  async function send() {
    setIsSubmitting(true);
    try {
      const result = await requestPasswordReset(email);
      toast.info({
        title: "Письмо отправлено",
        text:
          result.message ||
          "Если аккаунт с такой почтой существует, на неё придёт письмо со ссылкой для восстановления пароля.",
      });
      setCooldown(result.retry_after_seconds ?? 60);
      setStep("sent");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        toast.error({ title: "Не удалось отправить письмо", text: cause.message });
        if (cause.retryAfterSeconds) setCooldown(cause.retryAfterSeconds);
      } else {
        toast.error({
          title: "Не удалось отправить письмо",
          text: "Попробуйте ещё раз.",
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      toast.error({
        title: "Проверьте данные",
        text: "Введите корректный адрес электронной почты",
      });
      return;
    }
    setEmail(normalizedEmail);
    await send();
  }

  return (
    <AuthShell>
      <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
        Восстановление пароля
      </h2>

      {step === "form" && (
        <>
          <p className="text-center text-sm leading-snug" style={{ color: "rgba(255,255,255,0.7)" }}>
            Укажите почту аккаунта — мы отправим одноразовую ссылку для смены пароля.
          </p>
          <form className="flex w-full flex-col gap-[18px] md:gap-4" onSubmit={handleSubmit}>
            <AuthInput
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Электронная почта"
              controlClassName="h-[50px] md:h-10"
            />
            <Button
              variant="authPrimary"
              className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
              style={AUTH_PRIMARY_STYLE}
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Отправляем..." : "Отправить ссылку"}
            </Button>
          </form>
          <AuthTextLink href="/login" muted="Вспомнили пароль?" label="Войти" />
        </>
      )}

      {step === "sent" && (
        <>
          <p className="text-center text-sm leading-snug" style={{ color: "rgba(255,255,255,0.7)" }}>
            Если аккаунт с такой почтой существует, на неё придёт письмо со ссылкой для восстановления пароля.
          </p>
          <p className="text-center text-sm leading-snug" style={{ color: "rgba(255,255,255,0.65)" }}>
            Проверьте папку «Спам». Ссылка действует ограниченное время и срабатывает один раз.
          </p>
          <Button
            variant="authPrimary"
            className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
            style={AUTH_PRIMARY_STYLE}
            type="button"
            disabled={isSubmitting || cooldown > 0}
            onClick={() => void send()}
          >
            {isSubmitting
              ? "Отправляем..."
              : cooldown > 0
                ? `Отправить ещё раз через ${formatWaitTime(cooldown)}`
                : "Отправить ещё раз"}
          </Button>
          <button
            type="button"
            onClick={() => {
              setStep("form");
            }}
            className="cursor-pointer text-center text-sm font-medium"
            style={{ color: ACCENT }}
          >
            Изменить адрес
          </button>
          <Link href="/login" className="text-center text-sm text-white/60 hover:text-white/90">
            Вернуться ко входу
          </Link>
        </>
      )}
    </AuthShell>
  );
}
