"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { AuthOtpInput } from "@/components/auth-otp-input";
import { useAccountingStart } from "@/components/accounting-start-context";
import { CalendarIcon } from "@/components/calendar-icon";
import { Mail3D } from "@/components/mail-3d";
import { Portrait3D } from "@/components/portrait-3d";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/form-field";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import {
  ACTIVE_TEXT_DARK, BACKGROUND_DT, PLACEHOLDER_COLOR_DARK, RED, RED_FILL,
} from "@/lib/colors";
import { cn } from "@/lib/utils";
import {
  applyProfileReview, AuthApiError, confirmEmailChange, fetchProfileReview, fetchReviewPortrait,
  type ProfileReview, type ProfileReviewField,
} from "@/lib/auth-api";

const LABELS: Record<ProfileReviewField, string> = {
  first_name: "Как к вам обращаться",
  birth_date: "Дата рождения",
  email: "Электронная почта",
  photo: "Портрет",
};
const FIELDS = Object.keys(LABELS) as ProfileReviewField[];

const AUTH_PRIMARY_BUTTON_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

const GLASS_BUTTON_STYLE = {
  "--glass-bg": "rgba(108, 93, 215, 0.22)",
  "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
} as CSSProperties;

function formatValue(field: ProfileReviewField, value: string | null) {
  if (!value) return "Не указано";
  if (field !== "birth_date") return value;
  return value.split("-").reverse().join(".");
}

function fieldIcon(field: ProfileReviewField): ReactNode {
  if (field === "first_name") {
    return (
      <Image
        src="/images/counterparties/person.png"
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7 shrink-0 object-contain"
      />
    );
  }
  if (field === "birth_date") return <CalendarIcon size={28} className="size-7" />;
  if (field === "email") return <Mail3D className="size-7 shrink-0" />;
  return <Portrait3D className="size-7 shrink-0" />;
}

function PortraitComparison({ review }: { review: ProfileReview }) {
  const [pictures, setPictures] = useState<[string | null, string | null]>([null, null]);
  useEffect(() => {
    const abort = new AbortController();
    const urls: string[] = [];
    async function getPicture(before: boolean) {
      try {
        const url = await fetchReviewPortrait(review, before, abort.signal);
        if (url && abort.signal.aborted) URL.revokeObjectURL(url);
        else if (url) urls.push(url);
        return abort.signal.aborted ? null : url;
      } catch {
        return null;
      }
    }
    Promise.all([
      review.changes.photo?.before ? getPicture(true) : Promise.resolve(null),
      getPicture(false),
    ]).then(([before, after]) => {
      if (!abort.signal.aborted) setPictures([before, after]);
    });
    return () => {
      abort.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [review]);
  return pictures.map((url, index) => url ? (
    <Image key={index} src={url} alt={index === 0 ? "Текущий портрет" : "Новый портрет"} width={48} height={48}
      unoptimized className="size-12 rounded-full object-cover" />
  ) : (
    <span key={index} className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
      {index === 0 && !review.changes.photo?.before ? "Без портрета" : "Предпросмотр недоступен"}
    </span>
  ));
}

const reviewDialogClass = cn(
  "w-full border-0 gap-0 overflow-hidden flex flex-col p-0",
  "bg-black md:bg-[#25243F]",
  "sm:max-w-[600px] max-h-[90vh] rounded-[9px]",
  "max-md:fixed max-md:inset-0 max-md:z-50 max-md:m-0 max-md:h-dvh max-md:max-h-none max-md:max-w-none",
  "max-md:rounded-none max-md:shadow-none",
);

const dialogButtonClass = "rounded-lg border-0 max-md:min-h-12 max-md:w-full max-md:text-base";

export function ProviderProfileReviewDialog({ accountId }: { accountId?: string }) {
  const { accountingStartDate, dateSetupComplete } = useAccountingStart();
  const ready = Boolean(accountId && (accountingStartDate || dateSetupComplete));
  const [review, setReview] = useState<ProfileReview | null>(null);
  const [selected, setSelected] = useState<ProfileReviewField[]>([]);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    fetchProfileReview(abort.signal).then((value) => {
      if (!abort.signal.aborted) setReview(value);
    }).catch(() => {});
    return () => abort.abort();
  }, [ready, accountId]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  function close() {
    setReview(null);
    setSelected([]);
    setEmail(null);
    setCode("");
    setError("");
    setPassword("");
  }

  function reportFailure(cause: unknown) {
    setError(cause instanceof Error ? cause.message : "Не удалось обновить профиль.");
    if (cause instanceof AuthApiError && cause.retryAfterSeconds) setCooldown(cause.retryAfterSeconds);
  }

  async function save(fields: ProfileReviewField[]) {
    if (!review || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await applyProfileReview(review, fields, password || undefined);
      if (fields.some((field) => field !== "email")) {
        window.dispatchEvent(new Event("finatic-profile-updated"));
        if (fields.includes("photo")) window.dispatchEvent(new Event("user-photo-updated"));
      }
      if (!result.pending_email) close();
      else {
        setEmail(result.pending_email);
        setCode("");
        setCooldown(result.retry_after_seconds ?? 60);
      }
    } catch (cause) {
      reportFailure(cause);
    } finally {
      setBusy(false);
    }
  }

  async function verifyEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || code.length !== 6) return;
    setBusy(true);
    setError("");
    try {
      await confirmEmailChange(code, email ?? undefined);
      window.dispatchEvent(new Event("finatic-profile-updated"));
      close();
    } catch (cause) {
      reportFailure(cause);
    } finally {
      setBusy(false);
    }
  }

  if (!review) return null;
  const needsPassword = selected.includes("email") && review.password_required;
  const providerName = review.provider === "vk" ? "VK ID" : "Яндекс ID";

  function handleOpenChange(open: boolean) {
    if (!open && !busy) {
      if (email) close();
      else void save([]);
    }
  }

  function renderHeader(title: string, description: ReactNode) {
    return (
      <DialogHeader className="shrink-0 gap-2 px-6 pb-4 pt-6 text-left max-md:px-4 max-md:pb-3 max-md:pt-[calc(1rem+env(safe-area-inset-top,0px))]">
        <div className="flex items-start justify-between gap-3">
          <DialogTitle
            className="min-w-0 flex-1 text-2xl font-medium leading-tight md:text-[32px]"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {title}
          </DialogTitle>
          <div className="shrink-0">
            <IconButton
              type="button"
              aria-label="Закрыть модальное окно"
              disabled={busy}
              onClick={() => handleOpenChange(false)}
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
        <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          {description}
        </p>
      </DialogHeader>
    );
  }

  return (
    <Dialog open={ready} onOpenChange={handleOpenChange}>
      <DialogContent
        title={email ? "Подтверждение почты" : "Обновление данных профиля"}
        showCloseButton={false}
        containerClassName="max-md:flex max-md:flex-col max-md:overflow-hidden"
        contentWrapperClassName="max-md:min-h-0 max-md:flex-1 max-md:py-0"
        className={reviewDialogClass}
      >
        {email ? (
          <form onSubmit={verifyEmail} className="flex min-h-0 flex-1 flex-col">
            {renderHeader(
              "Подтвердите новый адрес",
              <>Отправили код на <span className="break-all font-medium" style={{ color: ACTIVE_TEXT_DARK }}>{email}</span>.</>,
            )}
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-6 pb-2 max-md:px-4">
              <AuthOtpInput value={code} onChange={setCode} disabled={busy} />
              {error && (
                <p
                  role="alert"
                  className="rounded-md border p-3 text-sm"
                  style={{ color: RED, backgroundColor: RED_FILL, borderColor: "rgba(251, 76, 79, 0.3)" }}
                >
                  {error}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-2 px-6 pb-6 pt-2 max-md:px-4 max-md:pb-[calc(12px+env(safe-area-inset-bottom,0px))] max-md:pt-3 md:flex-row md:flex-wrap md:items-center md:justify-end">
              <Button
                type="button"
                variant="glass"
                className={dialogButtonClass}
                style={GLASS_BUTTON_STYLE}
                disabled={busy || cooldown > 0}
                onClick={() => void save(["email"])}
              >
                {cooldown > 0 ? `Отправить снова через ${cooldown} с` : "Отправить код снова"}
              </Button>
              <Button
                type="button"
                variant="glass"
                className={dialogButtonClass}
                style={GLASS_BUTTON_STYLE}
                disabled={busy}
                onClick={close}
              >
                Позже
              </Button>
              <Button
                type="submit"
                variant="authPrimary"
                className={dialogButtonClass}
                style={AUTH_PRIMARY_BUTTON_STYLE}
                disabled={busy || code.length !== 6}
              >
                Подтвердить
              </Button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={(event) => { event.preventDefault(); void save(selected); }}
            className="flex min-h-0 flex-1 flex-col"
          >
            {renderHeader(
              "Обновить данные профиля?",
              `${providerName} передал новые данные. Отметьте, что хотите обновить.`,
            )}
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-6 pb-2 max-md:px-4">
              <div className="flex flex-col gap-4">
                {FIELDS.map((field) => {
                  const change = review.changes[field];
                  if (!change) return null;
                  return (
                    <div key={field} className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2">
                          {fieldIcon(field)}
                          <span
                            className="text-[17px] font-medium leading-6"
                            style={{ color: ACTIVE_TEXT_DARK }}
                          >
                            {LABELS[field]}
                          </span>
                        </span>
                        <Switch
                          checked={selected.includes(field)}
                          disabled={busy}
                          aria-label={LABELS[field]}
                          onCheckedChange={(checked) => {
                            setSelected((value) => checked
                              ? [...value, field]
                              : value.filter((key) => key !== field));
                          }}
                        />
                      </div>
                      <div
                        className="rounded-[10px] p-3"
                        style={{ backgroundColor: BACKGROUND_DT }}
                      >
                        <div
                          className="grid grid-cols-2 gap-3 text-xs"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          <span>Было</span>
                          <span>Стало</span>
                        </div>
                        <div
                          className="mt-1 grid grid-cols-2 items-start gap-3 text-sm [overflow-wrap:anywhere]"
                          style={{ color: ACTIVE_TEXT_DARK }}
                        >
                          {field === "photo" ? <PortraitComparison review={review} /> : (
                            <>
                              <span>{formatValue(field, change.before)}</span>
                              <span>{formatValue(field, change.after)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {needsPassword && (
                <TextField
                  label="Текущий пароль для смены почты"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              )}
              {error && (
                <p
                  role="alert"
                  className="rounded-md border p-3 text-sm"
                  style={{ color: RED, backgroundColor: RED_FILL, borderColor: "rgba(251, 76, 79, 0.3)" }}
                >
                  {error}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-2 px-6 pb-6 pt-2 max-md:px-4 max-md:pb-[calc(12px+env(safe-area-inset-bottom,0px))] max-md:pt-3 md:flex-row md:flex-wrap md:items-center md:justify-end">
              <Button
                type="button"
                variant="glass"
                className={dialogButtonClass}
                style={GLASS_BUTTON_STYLE}
                disabled={busy}
                onClick={() => void save([])}
              >
                Оставить как есть
              </Button>
              <Button
                type="submit"
                variant="authPrimary"
                className={dialogButtonClass}
                style={AUTH_PRIMARY_BUTTON_STYLE}
                disabled={busy || selected.length === 0 || (needsPassword && !password)}
              >
                Сохранить выбранное
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
