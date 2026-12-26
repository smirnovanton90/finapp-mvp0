"use client";

import Image from "next/image";
import { useState, type CSSProperties } from "react";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { AUTH_GLASS_STYLE } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/form-field";
import { IconButton } from "@/components/ui/icon-button";
import { AuthApiError, deleteAccount } from "@/lib/auth-api";
import {
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  RED,
  RED_FILL,
  TX_HEADER_EXPENSE_BG,
} from "@/lib/colors";
import { cn } from "@/lib/utils";

const deleteDialogClass = cn(
  "w-full border-0 gap-0 overflow-hidden flex flex-col p-0",
  "bg-black md:bg-[#25243F]",
  "sm:max-w-[600px] max-h-[90vh] rounded-[9px]",
  "max-md:fixed max-md:inset-0 max-md:z-50 max-md:m-0 max-md:h-dvh max-md:max-h-none max-md:max-w-none",
  "max-md:rounded-none max-md:shadow-none",
);

const dialogButtonClass = "rounded-lg border-0 max-md:min-h-12 max-md:w-full max-md:text-base";

export const DANGER_PRIMARY_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #991B1B 0%, #EF4444 55%, #F87171 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #F87171 0%, #EF4444 55%, #991B1B 100%)",
} as CSSProperties;

export function CabinetDeleteAccount({
  hasPassword,
  onReset,
}: {
  hasPassword: boolean;
  onReset: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function close() {
    if (busy) return;
    setOpen(false);
    setStep(1);
    setPassword("");
    setError("");
  }

  async function remove() {
    if (busy || (hasPassword && !password)) return;
    setBusy(true);
    setError("");
    try {
      await deleteAccount(password || undefined);
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem("finapp-date-setup-complete");
      }
      await signOut({ redirect: false });
      router.replace("/login");
    } catch (cause) {
      setError(cause instanceof AuthApiError
        ? cause.message
        : "Не удалось удалить аккаунт. Попробуйте ещё раз.");
      setBusy(false);
    }
  }

  return (
    <>
      <div
        className="flex flex-col gap-3 overflow-hidden rounded-[10px] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        style={{ backgroundColor: TX_HEADER_EXPENSE_BG }}
      >
        <div className="min-w-0 space-y-1">
          <p className="text-base" style={{ color: RED }}>Удаление данных</p>
          <p className="text-sm" style={{ color: RED }}>
            Безвозвратно удалить все данные учетной записи или удалить учетную запись полностью и выйти из приложения.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            variant="authPrimary"
            className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
            style={DANGER_PRIMARY_STYLE}
            onClick={onReset}
          >
            <Image
              src="/images/ui/data-reset.png"
              width={24}
              height={24}
              alt=""
              unoptimized
              className="size-6 shrink-0 object-contain"
            />
            Начать сначала
          </Button>
          <Button
            type="button"
            variant="authPrimary"
            className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
            style={DANGER_PRIMARY_STYLE}
            onClick={() => setOpen(true)}
          >
            <Image
              src="/images/ui/delete.png"
              width={24}
              height={24}
              alt=""
              unoptimized
              className="size-6 shrink-0 object-contain"
            />
            Удалить учетную запись
          </Button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
        <DialogContent
          title={step === 1 ? "Удалить учетную запись?" : "Подтвердите удаление"}
          showCloseButton={false}
          containerClassName="max-md:flex max-md:flex-col max-md:overflow-hidden"
          contentWrapperClassName="max-md:min-h-0 max-md:flex-1 max-md:py-0"
          className={deleteDialogClass}
        >
          <DialogHeader className="shrink-0 gap-2 px-6 pb-4 pt-6 text-left max-md:px-4 max-md:pb-3 max-md:pt-[calc(1rem+env(safe-area-inset-top,0px))]">
            <div className="flex items-start justify-between gap-3">
              <DialogTitle
                className="min-w-0 flex-1 text-2xl font-medium leading-tight md:text-[32px]"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {step === 1 ? "Удалить учетную запись?" : "Подтвердите удаление"}
              </DialogTitle>
              <div className="shrink-0">
                <IconButton
                  type="button"
                  aria-label="Закрыть модальное окно"
                  disabled={busy}
                  onClick={close}
                >
                  <Image
                    src="/images/chat-controls/close.png"
                    alt=""
                    width={20}
                    height={20}
                    unoptimized
                    className="size-5 object-contain"
                  />
                </IconButton>
              </div>
            </div>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-6 pb-2 max-md:px-4">
            <div className="space-y-4 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {step === 1 ? (
                <>
                  <p>
                    Учетная запись, все способы входа и все данные будут удалены без возможности восстановления.
                    Если эта запись привязана к VK или Яндексу, после удаления этот способ входа можно
                    будет привязать к другому профилю.
                  </p>
                  <p className="font-medium" style={{ color: RED }}>Продолжить?</p>
                </>
              ) : (
                <>
                  <p>
                    Для окончательного подтверждения нажмите «Удалить учетную запись» ещё раз.
                  </p>
                  {hasPassword && (
                    <TextField
                      label="Текущий пароль"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  )}
                </>
              )}
              {error && (
                <p
                  role="alert"
                  className="rounded-md border p-3"
                  style={{ color: RED, backgroundColor: RED_FILL, borderColor: "rgba(251, 76, 79, 0.3)" }}
                >
                  {error}
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 px-6 pb-6 pt-2 max-md:px-4 max-md:pb-[calc(12px+env(safe-area-inset-bottom,0px))] max-md:pt-3 md:flex-row md:flex-wrap md:items-center md:justify-end">
            {step === 1 ? (
              <>
                <Button
                  type="button"
                  variant="glass"
                  className={dialogButtonClass}
                  style={AUTH_GLASS_STYLE}
                  onClick={close}
                  disabled={busy}
                >
                  Отмена
                </Button>
                <Button
                  type="button"
                  variant="authPrimary"
                  className={dialogButtonClass}
                  style={DANGER_PRIMARY_STYLE}
                  onClick={() => setStep(2)}
                >
                  Продолжить
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="glass"
                  className={dialogButtonClass}
                  style={AUTH_GLASS_STYLE}
                  onClick={() => { setStep(1); setPassword(""); setError(""); }}
                  disabled={busy}
                >
                  Назад
                </Button>
                <Button
                  type="button"
                  variant="authPrimary"
                  className={dialogButtonClass}
                  style={DANGER_PRIMARY_STYLE}
                  onClick={() => void remove()}
                  disabled={busy || (hasPassword && !password)}
                >
                  {busy ? "Удаление..." : "Удалить учетную запись"}
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
