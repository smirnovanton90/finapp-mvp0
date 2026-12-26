"use client";

import { useEffect, useState } from "react";
import { AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { AuthApiError, requestPasswordReset } from "@/lib/auth-api";
import { formatWaitTime } from "@/lib/wait-time";
import { ACCENT_FILL_LIGHT_SOLID, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK, RED } from "@/lib/colors";

export function CabinetPasswordCard({
  email,
  emailVerified,
}: {
  email: string | null;
  emailVerified?: boolean;
}) {
  const [isSending, setIsSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [linkRequested, setLinkRequested] = useState(false);
  const [error, setError] = useState("");
  const canSend = Boolean(email && emailVerified);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function sendLink() {
    if (!email || !canSend || isSending || cooldown > 0) return;
    setIsSending(true);
    setLinkRequested(false);
    setError("");
    try {
      const result = await requestPasswordReset(email);
      setLinkRequested(true);
      setCooldown(result.retry_after_seconds ?? 60);
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        setError(cause.message);
        setCooldown(cause.retryAfterSeconds ?? 0);
      } else {
        setError("Не удалось отправить ссылку. Попробуйте ещё раз.");
      }
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="space-y-3 rounded-[10px] p-4" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-1">
          <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
            Изменение пароля
          </p>
          {!canSend && (
            <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              Для получения ссылки нужна подтверждённая почта.
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="authPrimary"
          style={AUTH_PRIMARY_STYLE}
          className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
          disabled={!canSend || isSending || cooldown > 0}
          onClick={sendLink}
        >
          {isSending ? "Отправляем…" : cooldown > 0 ? `Повторить через ${formatWaitTime(cooldown)}` : "Изменить пароль"}
        </Button>
      </div>
      {linkRequested && (
        <p role="status" className="text-sm" style={{ color: ACTIVE_TEXT_DARK }}>
          На указанный выше адрес электронной почты направлено письмо с инструкциями по изменению пароля.
        </p>
      )}
      {error && <p role="alert" className="text-sm" style={{ color: RED }}>{error}</p>}
    </div>
  );
}
