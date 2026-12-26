"use client";

import Image from "next/image";
import { useState } from "react";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/form-field";
import { AuthApiError, deleteAccount } from "@/lib/auth-api";
import { ACTIVE_TEXT_DARK, MODAL_BG, RED, TX_HEADER_EXPENSE_BG } from "@/lib/colors";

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
            className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm text-white hover:opacity-90 sm:w-auto"
            style={{ backgroundColor: RED }}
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
            className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm text-white hover:opacity-90 sm:w-auto"
            style={{ backgroundColor: RED }}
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
          showCloseButton={!busy}
          title={step === 1 ? "Удалить учетную запись?" : "Подтвердите удаление"}
          className="border-0 rounded-[9px] max-w-md"
          style={{ backgroundColor: MODAL_BG }}
        >
          <div className="space-y-4" style={{ color: ACTIVE_TEXT_DARK }}>
            {step === 1 ? (
              <>
                <p className="text-sm">
                  Учетная запись, все способы входа и все данные будут удалены без возможности восстановления.
                  Если эта запись привязана к VK ID или Яндекс ID, после удаления этот способ входа можно
                  будет привязать к другому профилю.
                </p>
                <p className="text-sm font-medium" style={{ color: RED }}>Продолжить?</p>
              </>
            ) : (
              <>
                <p className="text-sm">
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
            {error && <p role="alert" className="text-sm" style={{ color: RED }}>{error}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-4">
            {step === 1 ? (
              <>
                <Button type="button" variant="ghost" className="rounded-lg" onClick={close} disabled={busy}>
                  Отмена
                </Button>
                <Button
                  type="button"
                  className="rounded-lg border-0"
                  style={{ backgroundColor: "rgba(239, 68, 68, 0.2)", color: "#EF4444" }}
                  onClick={() => setStep(2)}
                >
                  Продолжить
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  className="rounded-lg"
                  onClick={() => { setStep(1); setPassword(""); setError(""); }}
                  disabled={busy}
                >
                  Назад
                </Button>
                <Button
                  type="button"
                  className="rounded-lg border-0"
                  style={{ backgroundColor: "#EF4444", color: "#fff" }}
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
