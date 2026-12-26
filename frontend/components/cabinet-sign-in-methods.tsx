"use client";

import Image from "next/image";
import { getProviders, signIn } from "next-auth/react";
import { useEffect, useState, type FormEvent } from "react";
import { AUTH_GLASS_STYLE, AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { CabinetEmailCard } from "@/components/cabinet-email-card";
import { VkIdIcon, YandexIdIcon } from "@/components/oauth-provider-icon";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { fetchUserMe, type UserMeOut } from "@/lib/api";
import { unlinkProvider } from "@/lib/auth-api";
import { ACCOUNT_LINK_PATH } from "@/lib/account-link-path";
import { ACTIVE_TEXT_DARK, RED, RED_FILL } from "@/lib/colors";
import { cn } from "@/lib/utils";

const LABELS = { vk: "VK", yandex: "Яндекс" } as const;
type Provider = keyof typeof LABELS;
type UnlinkOperation = `unlink-${Provider}`;
type Operation = Provider | UnlinkOperation;
type Notice = { kind: "status" | "error"; title?: string; text: string };

const PROVIDER_BRAND = {
  yandex: {
    background: "linear-gradient(135deg, #7F1709 0%, #C9280F 55%, #FC3F1D 100%)",
    mutedBackground: "linear-gradient(135deg, #3A2828 0%, #4C2B28 55%, #5C312B 100%)",
    Icon: YandexIdIcon,
  },
  vk: {
    background: "linear-gradient(135deg, #0043A8 0%, #0077FF 55%, #57A9FF 100%)",
    mutedBackground: "linear-gradient(135deg, #1E2A40 0%, #233552 55%, #284269 100%)",
    Icon: VkIdIcon,
  },
} as const;

const MESSAGES: Record<string, string> = {
  linked: "Способ входа привязан.",
  cancelled: "Привязка отменена.",
  conflict: "В вашем профиле уже привязан другой аккаунт этого провайдера.",
  failed: "Не удалось привязать способ входа. Попробуйте ещё раз.",
};

function accountLink(body: object) {
  return fetch(ACCOUNT_LINK_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function unlinkOperation(provider: Provider): UnlinkOperation {
  return `unlink-${provider}`;
}

function operationProvider(operation: Operation): Provider {
  return operation.startsWith("unlink-")
    ? operation.slice("unlink-".length) as Provider
    : operation as Provider;
}

function AUTH_ACCOUNT_IN_USE(provider: Provider): Notice {
  return {
    kind: "error",
    title: `Ошибка подключения ${LABELS[provider]}`,
    text: `Этот аккаунт ${LABELS[provider]} уже привязан к другому профилю ФИНАТИК. `
      + `Войдите в тот профиль через ${LABELS[provider]}, удалите его кнопкой «Удалить учетную запись» `
      + "в личном кабинете и повторите подключение.",
  };
}

export function CabinetSignInMethods({ profile, onUpdated }: {
  profile: UserMeOut;
  onUpdated: (profile: UserMeOut) => void;
}) {
  const [available, setAvailable] = useState<Record<Provider, boolean> | null>(null);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);

  useEffect(() => {
    let active = true;
    getProviders().then((providers) => {
      if (active) setAvailable({ vk: Boolean(providers?.["vk-link"]), yandex: Boolean(providers?.["yandex-link"]) });
    }).catch(() => { if (active) setAvailable({ vk: false, yandex: false }); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("link");
    if (!result) return;
    url.searchParams.delete("link");
    window.history.replaceState(window.history.state, "", url);
    const [rawProvider, ...reasonParts] = result.split("-");
    const reason = reasonParts.join("-");
    if ((rawProvider === "vk" || rawProvider === "yandex") && reason === "account-in-use") {
      setNotice(AUTH_ACCOUNT_IN_USE(rawProvider));
    } else {
      const text = MESSAGES[reason] ?? "";
      setNotice(text ? {
        kind: reason === "linked" || reason === "cancelled" ? "status" : "error",
        text,
      } : null);
    }
  }, []);

  const hasPassword = Boolean(profile.has_password);
  const canSignInWithPassword = hasPassword && Boolean(profile.email_verified);

  async function runOperation(action: Operation, currentPassword: string) {
    if (pending) return;
    const isUnlink = action.startsWith("unlink-");
    const provider = operationProvider(action);
    setPending(true);
    setNotice(null);
    try {
      if (isUnlink) {
        const otherLinked = provider === "vk" ? profile.yandex_linked : profile.vk_linked;
        await unlinkProvider(provider, otherLinked ? undefined : currentPassword);
        onUpdated(await fetchUserMe());
        setNotice({ kind: "status", text: `${LABELS[provider]} отключён.` });
        setOperation(null);
      } else {
        const response = await accountLink({ action: "prepare", provider, password: currentPassword });
        if (response.status === 401) throw new Error(hasPassword
          ? "Проверьте текущий пароль и войдите в профиль снова, если сессия истекла."
          : "Войдите в текущий профиль снова и повторите подключение.");
        if (response.status === 428) throw new Error("Выйдите и снова войдите в текущий профиль перед привязкой.");
        if (response.status === 429) throw new Error("Слишком много попыток. Попробуйте позже.");
        if (!response.ok) {
          const error = await response.json().catch(() => null);
          throw new Error(error?.message ?? "Не удалось начать привязку.");
        }
        await signIn(`${provider}-link`, { callbackUrl: `/cabinet?link=${provider}-linked` });
      }
    } catch (error) {
      setNotice({
        kind: "error",
        title: isUnlink ? `Не удалось отключить ${LABELS[provider]}` : `Ошибка подключения ${LABELS[provider]}`,
        text: error instanceof Error ? error.message : MESSAGES.failed,
      });
    } finally {
      setPassword("");
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation) void runOperation(operation, password);
  }

  function renderProvider(provider: Provider) {
    const linked = provider === "vk" ? profile.vk_linked : profile.yandex_linked;
    const otherProvider = provider === "vk" ? "yandex" : "vk";
    const otherLinked = Boolean(otherProvider === "vk" ? profile.vk_linked : profile.yandex_linked);
    const canUnlink = otherLinked || canSignInWithPassword;
    const unlinkNeedsPassword = !otherLinked;
    const activeOperation: Operation = linked ? unlinkOperation(provider) : provider;
    const directVkLink = provider === "vk" && !linked && !hasPassword;
    const expanded = operation === activeOperation;
    const unlinkPasswordRequired = expanded && unlinkNeedsPassword;
    const passwordRequired = operation === activeOperation && (linked ? unlinkPasswordRequired : hasPassword);
    const brand = PROVIDER_BRAND[provider];
    const BrandIcon = brand.Icon;
    const toggleOperation = () => {
      setOperation(expanded ? null : activeOperation);
      setPassword("");
      setNotice(null);
    };

    return (
      <div
        key={provider}
        className="space-y-3 rounded-[10px] p-4"
        style={{ background: linked ? brand.background : brand.mutedBackground }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BrandIcon className={cn("size-10 shrink-0", !linked && "opacity-75")} />
            <div className="min-w-0 space-y-1">
              <p
                className="flex items-center gap-2 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] md:text-2xl md:font-medium md:leading-normal md:tracking-normal"
                style={{ color: linked ? "#FFFFFF" : "rgba(255, 255, 255, 0.85)" }}
              >
                <span className="min-w-0">{LABELS[provider]}</span>
                {linked && (
                  <Image
                    src="/images/transaction-status/confirmed.png"
                    alt=""
                    width={24}
                    height={24}
                    unoptimized
                    aria-hidden
                    className="size-6 shrink-0 object-contain"
                  />
                )}
              </p>
              {linked && !canUnlink && (
                <div className="break-words text-sm" style={{ color: "rgba(255, 255, 255, 0.85)" }}>
                  <p>
                    {!profile.email_verified && !hasPassword
                      ? `Подтвердите почту и добавьте пароль, чтобы отключить ${LABELS[provider]}.`
                      : !profile.email_verified
                        ? `Подтвердите почту, чтобы отключить ${LABELS[provider]}.`
                        : `Добавьте пароль, чтобы отключить ${LABELS[provider]}.`}
                  </p>
                </div>
              )}
            </div>
          </div>
          {(!linked || canUnlink) && (
            linked ? (
              <Button
                type="button"
                variant="authPrimary"
                style={AUTH_PRIMARY_STYLE}
                className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
                disabled={pending}
                aria-label={`Отключить ${LABELS[provider]}`}
                aria-expanded={expanded}
                onClick={toggleOperation}
              >
                Отключить
              </Button>
            ) : (
              <Button
                type="button"
                variant="authPrimary"
                style={AUTH_PRIMARY_STYLE}
                className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
                disabled={pending || available?.[provider] === false}
                aria-label={`Подключить ${LABELS[provider]}`}
                aria-expanded={directVkLink ? undefined : expanded}
                onClick={directVkLink ? () => {
                  setOperation(null);
                  setNotice(null);
                  void runOperation("vk", "");
                } : toggleOperation}
              >
                <Image
                  src="/images/navigation/add.png"
                  alt=""
                  width={24}
                  height={24}
                  unoptimized
                  className="size-6 shrink-0 object-contain"
                />
                Подключить
              </Button>
            )
          )}
        </div>
        {expanded && (
          <form className="flex flex-col gap-3" onSubmit={submit} style={{ color: "#FFFFFF" }}>
            {operation === provider && provider === "yandex" && (
              <p className="text-sm">
                Подтвердите вход через {LABELS[provider]}. Если этот вход уже связан с другим профилем ФИНАТИК, сначала войдите в тот профиль и удалите его.
              </p>
            )}
            {operation === unlinkOperation(provider) && (
              <p className="text-sm">
                {unlinkNeedsPassword
                  ? "После отключения останется вход по почте и паролю. Для подтверждения введите текущий пароль."
                  : `После отключения останется вход через ${LABELS[otherProvider]}. Пароль не требуется.`}
              </p>
            )}
            {passwordRequired && (
              <TextField
                type="password"
                autoComplete="current-password"
                label="Текущий пароль"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="authPrimary"
                style={AUTH_PRIMARY_STYLE}
                className="rounded-lg border-0 text-sm"
                disabled={pending || (passwordRequired && !password)}
              >
                {operation === unlinkOperation(provider)
                  ? `Отключить ${LABELS[provider]}`
                  : `Продолжить через ${LABELS[provider]}`}
              </Button>
              <Button
                type="button"
                variant="glass"
                style={AUTH_GLASS_STYLE}
                className="rounded-lg border-0 text-sm"
                disabled={pending}
                onClick={toggleOperation}
              >
                Отмена
              </Button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <CabinetEmailCard profile={profile} onUpdated={onUpdated} />
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
        {renderProvider("yandex")}
        {renderProvider("vk")}
      </div>
      {notice && (notice.kind === "error" ? (
        <div
          role="alert"
          className="space-y-1 rounded-md border p-3 text-sm"
          style={{ color: RED, backgroundColor: RED_FILL, borderColor: "rgba(251, 76, 79, 0.3)" }}
        >
          {notice.title && <p className="font-medium">{notice.title}</p>}
          <p>{notice.text}</p>
        </div>
      ) : (
        <p role="status" className="text-sm" style={{ color: ACTIVE_TEXT_DARK }}>{notice.text}</p>
      ))}
    </div>
  );
}
