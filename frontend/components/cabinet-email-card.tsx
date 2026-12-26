"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import confirmedIcon from "@/public/images/transaction-status/confirmed.png";
import { AUTH_GLASS_STYLE, AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { AuthOtpInput } from "@/components/auth-otp-input";
import { Mail3D } from "@/components/mail-3d";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ACCENT_FILL_LIGHT_SOLID, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { AuthApiError, confirmEmailChange, requestEmailChangeCode, requestPasswordReset } from "@/lib/auth-api";
import { isValidEmail, normalizeEmail } from "@/lib/auth-validation";
import { formatWaitTime } from "@/lib/wait-time";
import { fetchUserMe, type UserMeOut } from "@/lib/api";

type Mode = "idle" | "form" | "code";

export function CabinetEmailCard({
  profile,
  onUpdated,
}: {
  profile: UserMeOut;
  onUpdated: (user: UserMeOut) => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("idle");
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [code, setCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordCooldown, setPasswordCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (passwordCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setPasswordCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [passwordCooldown]);

  const isYandexEmail = profile.email_source === "YANDEX";
  const isEmailVerified = isYandexEmail || profile.email_verified;
  const hasPassword = Boolean(profile.has_password);
  const canSendPasswordLink = Boolean(profile.email && isEmailVerified);
  const addingVkEmail = Boolean(profile.vk_linked && !profile.email && !profile.has_password);
  const emailMethodConnected = Boolean(profile.email && isEmailVerified && hasPassword);

  async function handleSendPasswordLink() {
    if (!profile.email || !canSendPasswordLink || passwordBusy || passwordCooldown > 0) return;
    setPasswordBusy(true);
    try {
      const result = await requestPasswordReset(profile.email);
      toast.info({
        title: hasPassword ? "Письмо отправлено" : "Ссылка отправлена",
        text: hasPassword
          ? `На ${profile.email} направлено письмо с инструкциями по изменению пароля.`
          : `Отправили на ${profile.email} ссылку для создания пароля.`,
      });
      setPasswordCooldown(result.retry_after_seconds ?? 60);
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        toast.error({ title: "Не удалось отправить ссылку", text: cause.message });
        setPasswordCooldown(cause.retryAfterSeconds ?? 0);
      } else {
        toast.error({ title: "Не удалось отправить ссылку", text: "Попробуйте ещё раз." });
      }
    } finally {
      setPasswordBusy(false);
    }
  }

  function resetFlow() {
    setMode("idle");
    setNewEmail("");
    setCurrentPassword("");
    setCode("");
    setCooldown(0);
  }

  async function handleRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = normalizeEmail(newEmail);
    if (!isValidEmail(normalizedEmail)) {
      toast.error({ title: "Проверьте данные", text: "Введите корректный адрес электронной почты" });
      return;
    }
    if (!addingVkEmail && !currentPassword) {
      toast.error({ title: "Проверьте данные", text: "Введите текущий пароль" });
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await requestEmailChangeCode(normalizedEmail, currentPassword);
      setNewEmail(normalizedEmail);
      toast.info({
        title: "Код отправлен",
        text: result.message || "Мы отправили код подтверждения.",
      });
      setCode("");
      setCooldown(result.retry_after_seconds ?? 60);
      setMode("code");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        toast.error({ title: "Не удалось отправить код", text: cause.message });
        if (cause.retryAfterSeconds) setCooldown(cause.retryAfterSeconds);
      } else {
        toast.error({ title: "Не удалось отправить код", text: "Попробуйте ещё раз." });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await requestEmailChangeCode(newEmail, currentPassword);
      toast.info({
        title: "Код отправлен повторно",
        text: result.message || "Мы отправили новый код подтверждения.",
      });
      setCooldown(result.retry_after_seconds ?? 60);
      setCode("");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        toast.error({ title: "Не удалось отправить код", text: cause.message });
        if (cause.retryAfterSeconds) setCooldown(cause.retryAfterSeconds);
      } else {
        toast.error({ title: "Не удалось отправить код", text: "Попробуйте ещё раз." });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      toast.error({ title: "Проверьте код", text: "Введите шестизначный код из письма" });
      return;
    }
    setIsSubmitting(true);
    try {
      await confirmEmailChange(code);
      const updated = await fetchUserMe();
      onUpdated(updated);
      resetFlow();
      toast.success({ title: "Почта изменена", text: "Новый адрес электронной почты сохранён." });
    } catch (cause) {
      toast.error({
        title: "Не удалось подтвердить почту",
        text: cause instanceof AuthApiError ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4 rounded-[10px] p-4" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Mail3D className="size-10 shrink-0" />
          <div className="min-w-0 space-y-1">
            <p
              className="flex items-center gap-2 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] md:text-2xl md:font-medium md:leading-normal md:tracking-normal"
              style={{ color: ACTIVE_TEXT_DARK }}
            >
              <span className="min-w-0">Электронная почта и пароль</span>
              {emailMethodConnected && (
                <Image
                  src={confirmedIcon}
                  alt=""
                  width={24}
                  height={24}
                  unoptimized
                  aria-hidden
                  className="size-6 shrink-0 object-contain"
                />
              )}
            </p>
            <div className="space-y-1 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="min-w-0 wrap-anywhere" style={{ color: ACTIVE_TEXT_DARK }}>
                  {profile.email || "Почта не указана"}
                </span>
              </p>
              {profile.email && !isEmailVerified && (
                <p>Почта не подтверждена</p>
              )}
              {!hasPassword && !canSendPasswordLink && (
                <p>Добавьте и подтвердите почту, чтобы задать пароль.</p>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {!isYandexEmail && mode === "idle" && (
            <Button
              type="button"
              variant="authPrimary"
              style={AUTH_PRIMARY_STYLE}
              className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
              onClick={() => {
                setMode("form");
              }}
            >
              {addingVkEmail ? "Добавить почту" : "Изменить почту"}
            </Button>
          )}
          {mode === "idle" && (
            <Button
              type="button"
              variant="authPrimary"
              style={AUTH_PRIMARY_STYLE}
              className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
              disabled={!canSendPasswordLink || passwordBusy || passwordCooldown > 0}
              onClick={() => void handleSendPasswordLink()}
            >
              {passwordBusy
                ? "Отправляем…"
                : passwordCooldown > 0
                  ? `Повторить через ${formatWaitTime(passwordCooldown)}`
                  : hasPassword ? "Изменить пароль" : "Добавить пароль"}
            </Button>
          )}
        </div>
      </div>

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
          {!addingVkEmail && <TextField
            label="Текущий пароль"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />}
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
            Мы отправили код подтверждения. Новый адрес:{" "}
            <span className="font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{newEmail}</span>
          </p>
          <div className="grid max-w-[360px] gap-2">
            <p className="text-sm" style={{ color: ACTIVE_TEXT_DARK }}>
              Код из письма
            </p>
            <AuthOtpInput value={code} onChange={setCode} disabled={isSubmitting} />
          </div>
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
              {cooldown > 0 ? `Повторить через ${formatWaitTime(cooldown)}` : "Отправить код ещё раз"}
            </Button>
            <Button
              type="button"
              variant="glass"
              style={AUTH_GLASS_STYLE}
              className="rounded-lg border-0 text-sm"
              onClick={() => {
                setMode("form");
                setCode("");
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
