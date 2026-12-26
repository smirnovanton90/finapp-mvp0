"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import { AuthOtpInput } from "@/components/auth-otp-input";
import { useAccountingStart } from "@/components/accounting-start-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/form-field";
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

function formatValue(field: ProfileReviewField, value: string | null) {
  if (!value) return "Не указано";
  if (field !== "birth_date") return value;
  return value.split("-").reverse().join(".");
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
    <span key={index} className="text-sm text-white/60">
      {index === 0 && !review.changes.photo?.before ? "Без портрета" : "Предпросмотр недоступен"}
    </span>
  ));
}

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

  return (
    <Dialog open={ready} onOpenChange={(open) => {
      if (!open && !busy) {
        if (email) close();
        else void save([]);
      }
    }}>
      <DialogContent title={email ? "Подтверждение почты" : "Обновление данных профиля"}
        className="max-w-[calc(100%-2rem)] bg-[#14152F] text-white sm:max-w-lg" showCloseButton={false}>
        {email ? (
          <form onSubmit={verifyEmail} className="space-y-4">
            <h2 className="text-xl font-semibold">Подтвердите новый адрес</h2>
            <p className="text-sm">Отправили код на <span className="break-all font-medium">{email}</span>.</p>
            <AuthOtpInput value={code} onChange={setCode} disabled={busy} />
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="authPrimary" disabled={busy || code.length !== 6}>Подтвердить</Button>
              <Button type="button" variant="glass" disabled={busy || cooldown > 0} onClick={() => void save(["email"])}>
                {cooldown > 0 ? `Отправить снова через ${cooldown} с` : "Отправить код снова"}
              </Button>
              <Button type="button" variant="glass" disabled={busy} onClick={close}>Позже</Button>
            </div>
          </form>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void save(selected); }} className="space-y-4">
            <h2 className="text-xl font-semibold">Обновить данные профиля?</h2>
            <p className="text-sm text-white/75">{providerName} передал новые данные. Отметьте, что хотите обновить.</p>
            <div className="space-y-2">
              {FIELDS.map((field) => {
                const change = review.changes[field];
                if (!change) return null;
                return (
                  <label key={field} className="block cursor-pointer space-y-2 rounded-lg bg-white/5 p-3">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <input type="checkbox" checked={selected.includes(field)} disabled={busy}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelected((value) => checked ? [...value, field] : value.filter((key) => key !== field));
                        }} />
                      {LABELS[field]}
                    </span>
                    <span className="grid grid-cols-2 gap-3 pl-5 text-sm text-white/60">
                      <span>Было</span><span>Стало</span>
                    </span>
                    <span className="grid grid-cols-2 items-start gap-3 pl-5 text-sm [overflow-wrap:anywhere]">
                      {field === "photo" ? <PortraitComparison review={review} /> : (
                        <><span>{formatValue(field, change.before)}</span><span>{formatValue(field, change.after)}</span></>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            {needsPassword && (
              <TextField label="Текущий пароль для смены почты" type="password" autoComplete="current-password"
                value={password} onChange={(event) => setPassword(event.target.value)} />
            )}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="authPrimary"
                disabled={busy || selected.length === 0 || (needsPassword && !password)}>Сохранить выбранное</Button>
              <Button type="button" variant="glass" disabled={busy} onClick={() => void save([])}>Оставить как есть</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
