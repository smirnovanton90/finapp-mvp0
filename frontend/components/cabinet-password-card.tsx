"use client";

import { useEffect, useState } from "react";
import { CabinetSettingAction, CabinetSettingTile } from "@/components/cabinet-setting-tile";
import { AuthApiError, requestPasswordReset } from "@/lib/auth-api";
import { formatWaitTime } from "@/lib/wait-time";
import { ACTIVE_TEXT_DARK, RED } from "@/lib/colors";

export function CabinetPasswordCard({
  email,
  emailVerified,
  mode = "change",
}: {
  email: string | null;
  emailVerified?: boolean;
  mode?: "add" | "change";
}) {
  const [isSending, setIsSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [linkRequested, setLinkRequested] = useState(false);
  const [error, setError] = useState("");
  const canSend = Boolean(email && emailVerified);
  const adding = mode === "add";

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
    <CabinetSettingTile
      title={adding ? "Электронная почта и пароль" : "Изменение пароля"}
      status={adding ? (
        <>
          <p>Пароль не задан{email ? ` · ${email}` : ""}</p>
          {!canSend && <p>Добавьте и подтвердите почту, чтобы задать пароль.</p>}
        </>
      ) : !canSend ? "Для получения ссылки нужна подтверждённая почта." : undefined}
      action={(
        <CabinetSettingAction disabled={!canSend || isSending || cooldown > 0} onClick={sendLink}>
          {isSending ? "Отправляем…" : cooldown > 0 ? `Повторить через ${formatWaitTime(cooldown)}`
            : adding ? "Добавить пароль" : "Изменить пароль"}
        </CabinetSettingAction>
      )}
    >
      {linkRequested && (
        <p role="status" className="text-sm" style={{ color: ACTIVE_TEXT_DARK }}>
          {adding ? `Отправили на ${email} ссылку для создания пароля.`
            : "На указанный выше адрес электронной почты направлено письмо с инструкциями по изменению пароля."}
        </p>
      )}
      {error && <p role="alert" className="text-sm" style={{ color: RED }}>{error}</p>}
    </CabinetSettingTile>
  );
}
