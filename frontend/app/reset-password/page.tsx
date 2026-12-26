"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AuthShell, AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { AuthInput } from "@/components/ui/auth-input";
import { ACCENT_FILL_LIGHT, RED } from "@/lib/colors";
import { AuthApiError, confirmPasswordReset, validatePasswordResetToken } from "@/lib/auth-api";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordsMatch, validatePassword } from "@/lib/auth-validation";

type ResetState = "checking" | "form" | "invalid" | "success";

export default function ResetPasswordPage() {
  const [state, setState] = useState<ResetState>("checking");
  const [token, setToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    // Токен читаем из fragment: он не уходит на сервер при открытии страницы
    // и не попадает в Referer/логи.
    const rawHash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    const tokenFromHash = new URLSearchParams(rawHash).get("token");
    if (!tokenFromHash) {
      setState("invalid");
      return;
    }
    setToken(tokenFromHash);
    let cancelled = false;
    validatePasswordResetToken(tokenFromHash)
      .then(() => {
        if (!cancelled) setState("form");
      })
      .catch(() => {
        if (!cancelled) setState("invalid");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setError(null);
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (!passwordsMatch(newPassword, confirmPassword)) {
      setError("Пароли не совпадают");
      return;
    }
    setIsSubmitting(true);
    try {
      await confirmPasswordReset(token, newPassword);
      window.history.replaceState(null, "", window.location.pathname);
      // Если ссылку открыли в уже авторизованном браузере, убираем старую NextAuth-сессию.
      try {
        await signOut({ redirect: false });
      } catch {
        /* ignore */
      }
      setState("success");
    } catch (cause) {
      if (cause instanceof AuthApiError && cause.code === "RESET_LINK_INVALID") {
        window.history.replaceState(null, "", window.location.pathname);
        setState("invalid");
      } else {
        setError(cause instanceof AuthApiError ? cause.message : "Не удалось изменить пароль. Попробуйте ещё раз.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell>
      {state === "checking" && (
        <>
          <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
            Проверяем ссылку
          </h2>
          <p className="text-center text-sm text-white/65">Это займёт несколько секунд…</p>
        </>
      )}

      {state === "form" && (
        <>
          <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
            Новый пароль
          </h2>
          <p
            id="new-password-requirements"
            className="text-center text-sm leading-snug"
            style={{ color: "rgba(255,255,255,0.7)" }}
          >
            Пароль должен содержать от {PASSWORD_MIN_LENGTH} до {PASSWORD_MAX_LENGTH} символов.
          </p>
          <form className="flex w-full flex-col gap-[18px] md:gap-4" onSubmit={handleSubmit}>
            {error && (
              <div className="w-full rounded-lg px-4 py-3 text-center" style={{ backgroundColor: ACCENT_FILL_LIGHT }}>
                <p className="text-sm" style={{ color: RED }}>{error}</p>
              </div>
            )}
            <AuthInput
              autoComplete="new-password"
              aria-describedby="new-password-requirements"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="Новый пароль"
              controlClassName="h-[50px] md:h-10"
            />
            <AuthInput
              autoComplete="new-password"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Повторите новый пароль"
              controlClassName="h-[50px] md:h-10"
            />
            <Button
              variant="authPrimary"
              className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
              style={AUTH_PRIMARY_STYLE}
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Сохраняем..." : "Установить новый пароль"}
            </Button>
          </form>
        </>
      )}

      {state === "invalid" && (
        <>
          <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
            Ссылка недействительна
          </h2>
          <p className="text-center text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.7)" }}>
            Ссылка уже использована, истекла или была заменена новой. Запросите новую — это безопасно.
          </p>
          <Button
            variant="authPrimary"
            asChild
            className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
            style={AUTH_PRIMARY_STYLE}
          >
            <Link href="/forgot-password">Запросить новую ссылку</Link>
          </Button>
          <Link href="/login" className="text-center text-sm text-white/60 hover:text-white/90">
            Вернуться ко входу
          </Link>
        </>
      )}

      {state === "success" && (
        <>
          <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
            Пароль изменён
          </h2>
          <p className="text-center text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.7)" }}>
            Войдите в аккаунт с новым паролем.
          </p>
          <Button
            variant="authPrimary"
            asChild
            className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
            style={AUTH_PRIMARY_STYLE}
          >
            <Link href="/login">Войти</Link>
          </Button>
        </>
      )}
    </AuthShell>
  );
}
