"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AUTH_GLASS_STYLE, AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK, RED, RED_FILL } from "@/lib/colors";
import { AuthApiError, confirmEmailChange, requestEmailChangeCode } from "@/lib/auth-api";
import { isValidEmail, normalizeEmail } from "@/lib/auth-validation";
import { fetchUserMe, type UserMeOut } from "@/lib/api";

type Mode = "idle" | "form" | "code";

export function CabinetEmailCard({
  profile,
  onUpdated,
}: {
  profile: UserMeOut;
  onUpdated: (user: UserMeOut) => void;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [code, setCode] = useState("");
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const isYandexEmail = Boolean(profile.yandex_linked || profile.email_source === "YANDEX");

  function resetFlow() {
    setMode("idle");
    setNewEmail("");
    setCurrentPassword("");
    setCode("");
    setInfo(null);
    setError(null);
    setCooldown(0);
  }

  async function handleRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    const normalizedEmail = normalizeEmail(newEmail);
    if (!isValidEmail(normalizedEmail)) {
      setError("Введите корректный адрес электронной почты");
      return;
    }
    if (!currentPassword) {
      setError("Введите текущий пароль");
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await requestEmailChangeCode(normalizedEmail, currentPassword);
      setNewEmail(normalizedEmail);
      setInfo(result.message);
      setCode("");
      setCooldown(result.retry_after_seconds ?? 60);
      setMode("code");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        setError(cause.message);
        if (cause.retryAfterSeconds) setCooldown(cause.retryAfterSeconds);
      } else {
        setError("Не удалось отправить код. Попробуйте ещё раз.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await requestEmailChangeCode(newEmail, currentPassword);
      setInfo(result.message);
      setCooldown(result.retry_after_seconds ?? 60);
      setCode("");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        setError(cause.message);
        if (cause.retryAfterSeconds) setCooldown(cause.retryAfterSeconds);
      } else {
        setError("Не удалось отправить код. Попробуйте ещё раз.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError("Введите шестизначный код из письма");
      return;
    }
    setIsSubmitting(true);
    try {
      await confirmEmailChange(code);
      const updated = await fetchUserMe();
      onUpdated(updated);
      resetFlow();
      setSuccess("Почта изменена.");
      window.setTimeout(() => setSuccess(null), 4000);
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : "Не удалось подтвердить код. Попробуйте ещё раз.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="break-all text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {profile.email || "Почта не указана"}
          </p>
          <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {isYandexEmail
              ? "Почта Яндекса — подтверждена через Яндекс ID"
              : profile.email_verified
                ? "Почта подтверждена"
                : "Почта не подтверждена"}
          </p>
        </div>
        {!isYandexEmail && mode === "idle" && (
          <Button
            type="button"
            variant="glass"
            style={AUTH_GLASS_STYLE}
            className="w-full rounded-lg border-0 text-sm sm:w-auto"
            onClick={() => {
              setSuccess(null);
              setError(null);
              setMode("form");
            }}
          >
            Изменить почту
          </Button>
        )}
      </div>

      {isYandexEmail && (
        <p className="text-sm leading-relaxed" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Адрес управляется в Яндекс ID. Чтобы изменить его, поменяйте основную почту в Яндексе — при следующем входе через Яндекс она обновится здесь.
        </p>
      )}

      {success && (
        <div
          className="rounded-md border p-3 text-sm"
          style={{ color: "#34D399", backgroundColor: "rgba(52, 211, 153, 0.08)", borderColor: "rgba(52, 211, 153, 0.3)" }}
        >
          {success}
        </div>
      )}
      {error && (
        <div
          className="rounded-md border p-3 text-sm"
          style={{ color: RED, backgroundColor: RED_FILL, borderColor: "rgba(251, 76, 79, 0.3)" }}
        >
          {error}
        </div>
      )}

      {mode === "form" && (
        <form className="grid gap-4" onSubmit={handleRequest}>
          <TextField
            label="Новая электронная почта"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={newEmail}
            onChange={(event) => setNewEmail(event.target.value)}
          />
          <TextField
            label="Текущий пароль"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="submit"
              variant="authPrimary"
              disabled={isSubmitting}
              className="rounded-lg border-0 text-sm"
              style={AUTH_PRIMARY_STYLE}
            >
              {isSubmitting ? "Отправляем..." : "Отправить код"}
            </Button>
            <Button
              type="button"
              variant="glass"
              style={AUTH_GLASS_STYLE}
              className="rounded-lg border-0 text-sm"
              onClick={resetFlow}
            >
              Отмена
            </Button>
          </div>
        </form>
      )}

      {mode === "code" && (
        <form className="grid gap-4" onSubmit={handleConfirm}>
          <p className="text-sm leading-relaxed" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            {info ?? "Мы отправили код подтверждения."} Новый адрес:{" "}
            <span className="font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{newEmail}</span>
          </p>
          <TextField
            label="Код из письма"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            className="text-center text-lg font-semibold tracking-[0.45em]"
          />
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button
              type="submit"
              variant="authPrimary"
              disabled={isSubmitting}
              className="rounded-lg border-0 text-sm"
              style={AUTH_PRIMARY_STYLE}
            >
              {isSubmitting ? "Проверяем..." : "Подтвердить почту"}
            </Button>
            <Button
              type="button"
              variant="glass"
              style={AUTH_GLASS_STYLE}
              className="rounded-lg border-0 text-sm"
              disabled={isSubmitting || cooldown > 0}
              onClick={() => void handleResend()}
            >
              {cooldown > 0 ? `Повторить через ${cooldown} с` : "Отправить код ещё раз"}
            </Button>
            <Button
              type="button"
              variant="glass"
              style={AUTH_GLASS_STYLE}
              className="rounded-lg border-0 text-sm"
              onClick={() => {
                setMode("form");
                setCode("");
                setError(null);
              }}
            >
              Изменить адрес
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
