"use client";

import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthOtpInput } from "@/components/auth-otp-input";
import { VkAuthButton } from "@/components/vk-auth-button";
import { AuthShell, AuthTextLink, AUTH_PRIMARY_STYLE, YandexAuthButton } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { AuthInput } from "@/components/ui/auth-input";
import { useToast } from "@/components/ui/toast";
import { ACCENT } from "@/lib/colors";
import { AuthApiError, requestRegistrationCode, resendRegistrationCode, verifyRegistrationCode } from "@/lib/auth-api";
import { formatWaitTime } from "@/lib/wait-time";
import {
  isValidEmail,
  normalizeEmail,
  passwordsMatch,
  validatePassword,
} from "@/lib/auth-validation";
import {
  cancelPageTransition,
  PAGE_TRANSITION_TIMING,
  startPageTransition,
} from "@/lib/page-transition";

const AUTH_WINDOW_EXPAND_MS = 920;

export default function RegisterPage() {
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<"form" | "code" | "done">("form");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [isResending, setIsResending] = useState(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setInterval(() => {
      setResendIn((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendIn]);

  async function handleRequestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      toast.error({ title: "Проверьте данные", text: "Введите корректный адрес электронной почты" });
      return;
    }
    const passwordError = validatePassword(password);
    if (passwordError) {
      toast.error({ title: "Проверьте данные", text: passwordError });
      return;
    }
    if (!passwordsMatch(password, confirmPassword)) {
      toast.error({ title: "Проверьте данные", text: "Пароли не совпадают" });
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await requestRegistrationCode(normalizedEmail, password);
      setEmail(normalizedEmail);
      setCode("");
      toast.info({
        title: "Код отправлен",
        text: result.message || "Мы отправили код подтверждения на почту.",
      });
      setResendIn(result.retry_after_seconds ?? 60);
      setStep("code");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        toast.error({ title: "Не удалось отправить код", text: cause.message });
        if (cause.status === 429 && cause.retryAfterSeconds) setResendIn(cause.retryAfterSeconds);
      } else {
        toast.error({ title: "Не удалось отправить код", text: "Попробуйте ещё раз." });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResend() {
    if (resendIn > 0 || isResending) return;
    setIsResending(true);
    try {
      const result = await resendRegistrationCode(email);
      toast.info({
        title: "Код отправлен повторно",
        text: result.message || "Мы отправили новый код подтверждения на почту.",
      });
      setResendIn(result.retry_after_seconds ?? 60);
      setCode("");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        toast.error({ title: "Не удалось отправить код", text: cause.message });
        if (cause.retryAfterSeconds) setResendIn(cause.retryAfterSeconds);
      } else {
        toast.error({ title: "Не удалось отправить код", text: "Попробуйте ещё раз." });
      }
    } finally {
      setIsResending(false);
    }
  }

  async function handleVerifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      toast.error({ title: "Проверьте код", text: "Введите шестизначный код из письма" });
      return;
    }
    setIsSubmitting(true);
    try {
      await verifyRegistrationCode(email, code);
    } catch (cause) {
      setIsSubmitting(false);
      toast.error({
        title: "Не удалось подтвердить почту",
        text: cause instanceof AuthApiError ? cause.message : "Попробуйте ещё раз.",
      });
      return;
    }

    setIsLeaving(true);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      startPageTransition("onboarding");
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    } else {
      await new Promise((resolve) => window.setTimeout(resolve, AUTH_WINDOW_EXPAND_MS));
      startPageTransition("onboarding");
      await new Promise((resolve) => window.setTimeout(resolve, PAGE_TRANSITION_TIMING.onboarding.coverMs));
    }

    const signInResult = await signIn("credentials", {
      redirect: false,
      email,
      password,
      callbackUrl: "/dashboard",
    });
    setIsSubmitting(false);

    if (signInResult?.error) {
      cancelPageTransition("onboarding");
      setIsLeaving(false);
      toast.error({
        title: "Не удалось войти",
        text: "Почта подтверждена, но автоматический вход не удался. Войдите с новым паролем.",
      });
      setStep("done");
      return;
    }
    router.replace("/dashboard");
  }

  return (
    <AuthShell leaving={isLeaving}>
      {step === "form" && (
        <>
          <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:leading-[1.125]">
            Регистрация
          </h2>
          <form className="flex w-full flex-col gap-[18px] md:gap-4" onSubmit={handleRequestCode}>
            <AuthInput
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Электронная почта"
              controlClassName="h-[50px] md:h-10"
            />
            <AuthInput
              autoComplete="new-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Введите желаемый пароль"
              controlClassName="h-[50px] md:h-10"
            />
            <AuthInput
              autoComplete="new-password"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Повторите введённый пароль"
              controlClassName="h-[50px] md:h-10"
            />
            <Button
              variant="authPrimary"
              className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
              style={AUTH_PRIMARY_STYLE}
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Отправляем код..." : "Зарегистрироваться"}
            </Button>
          </form>
          <AuthTextLink href="/login" muted="Есть аккаунт?" label="Войти" />
          <div className="w-full space-y-3">
            <p className="text-center text-sm text-white/75">Войти с помощью</p>
            <YandexAuthButton onClick={async () => {
              try {
                await signIn("yandex", { callbackUrl: "/dashboard" });
              } catch {
                toast.error({
                  title: "Не удалось войти через Яндекс",
                  text: "Попробуйте ещё раз или зарегистрируйтесь по email.",
                });
              }
            }} />
            <VkAuthButton label="Зарегистрироваться через VK" />
          </div>
        </>
      )}

      {step === "code" && (
        <>
          <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:leading-[1.125]">
            Подтверждение почты
          </h2>
          <p className="text-center text-sm leading-snug" style={{ color: "rgba(255,255,255,0.7)" }}>
            Мы отправили код подтверждения на почту.
            <br />
            <span className="font-medium text-white/90">{email}</span>
          </p>
          <p className="text-center text-sm text-white/70">
            Если у вас уже есть профиль, войдите привычным способом и привяжите новый вход в личном кабинете.
          </p>
          <form className="flex w-full flex-col gap-[18px] md:gap-4" onSubmit={handleVerifyCode}>
            <AuthOtpInput value={code} onChange={setCode} disabled={isSubmitting} />
            <Button
              variant="authPrimary"
              className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
              style={AUTH_PRIMARY_STYLE}
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Проверяем..." : "Подтвердить почту"}
            </Button>
          </form>
          <div className="flex flex-col items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={resendIn > 0 || isResending}
              className="font-medium disabled:cursor-default disabled:opacity-60"
              style={{ color: ACCENT }}
            >
              {isResending
                ? "Отправляем..."
                : resendIn > 0
                  ? `Отправить код повторно через ${formatWaitTime(resendIn)}`
                  : "Отправить код повторно"}
            </button>
            <button
              type="button"
              onClick={() => {
                setStep("form");
                setCode("");
              }}
              className="text-white/60 hover:text-white/90"
            >
              Изменить почту
            </button>
          </div>
          <AuthTextLink href="/login" muted="Уже есть аккаунт?" label="Войти" />
        </>
      )}

      {step === "done" && (
        <>
          <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:leading-[1.125]">
            Почта подтверждена
          </h2>
          <p className="text-center text-sm leading-snug" style={{ color: "rgba(255,255,255,0.7)" }}>
            Аккаунт создан. Теперь можно войти с новым паролем.
          </p>
          <Button
            variant="authPrimary"
            className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
            style={AUTH_PRIMARY_STYLE}
            type="button"
            onClick={() => router.replace("/login")}
          >
            Перейти ко входу
          </Button>
        </>
      )}
    </AuthShell>
  );
}
