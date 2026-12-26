"use client";

import Image from "next/image";
import { getProviders, signIn } from "next-auth/react";
import { useEffect, useState, type FormEvent } from "react";
import { AUTH_GLASS_STYLE, AUTH_PRIMARY_STYLE } from "@/components/auth-shell";
import { CabinetEmailCard } from "@/components/cabinet-email-card";
import { VkIdIcon, YandexIdIcon } from "@/components/oauth-provider-icon";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { fetchUserMe, type UserMeOut } from "@/lib/api";
import { unlinkProvider } from "@/lib/auth-api";
import { ACCOUNT_LINK_PATH } from "@/lib/account-link-path";
import { ACCENT_FILL_LIGHT_SOLID, ACTIVE_TEXT_DARK } from "@/lib/colors";

const LABELS = { vk: "VK", yandex: "Яндекс" } as const;
type Provider = keyof typeof LABELS;
type UnlinkOperation = `unlink-${Provider}`;
type Operation = Provider | UnlinkOperation;
type Notice = { kind: "success" | "error" | "info"; title?: string; text: string };

const PROVIDER_BRAND = {
  yandex: {
    background: "linear-gradient(135deg, #7F1709 0%, #C9280F 55%, #FC3F1D 100%)",
    Icon: YandexIdIcon,
  },
  vk: {
    background: "linear-gradient(135deg, #0043A8 0%, #0077FF 55%, #57A9FF 100%)",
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
  const toast = useToast();
  const [available, setAvailable] = useState<Record<Provider, boolean> | null>(null);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [operation, setOperation] = useState<Operation | null>(null);

  const showNotice = (notice: Notice | null) => {
    if (!notice) return;
    if (notice.kind === "error") {
      toast.error({ title: notice.title, text: notice.text });
    } else if (notice.kind === "success") {
      toast.success({ title: notice.title, text: notice.text });
    } else {
      toast.info({ title: notice.title, text: notice.text });
    }
  };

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
      showNotice(AUTH_ACCOUNT_IN_USE(rawProvider));
    } else {
      const text = MESSAGES[reason] ?? "";
      if (!text) return;
      const providerLabel = rawProvider === "vk" || rawProvider === "yandex" ? LABELS[rawProvider] : null;
      if (reason === "linked") {
        toast.success({ title: "Способ входа привязан", text: text });
      } else if (reason === "cancelled") {
        toast.info({ title: "Привязка отменена", text: text });
      } else {
        toast.error({
          title: providerLabel ? `Ошибка подключения ${providerLabel}` : "Ошибка подключения",
          text,
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasPassword = Boolean(profile.has_password);
  const canSignInWithPassword = hasPassword && Boolean(profile.email_verified);

  async function runOperation(action: Operation, currentPassword: string) {
    if (pending) return;
    const isUnlink = action.startsWith("unlink-");
    const provider = operationProvider(action);
    setPending(true);
    try {
      if (isUnlink) {
        const otherLinked = provider === "vk" ? profile.yandex_linked : profile.vk_linked;
        await unlinkProvider(provider, otherLinked ? undefined : currentPassword);
        onUpdated(await fetchUserMe());
        toast.success({ title: "Способ входа отключён", text: `${LABELS[provider]} отключён.` });
        setOperation(null);
      } else {
        const response = await accountLink({ action: "prepare", provider });
        if (response.status === 401) throw new Error(isUnlink && hasPassword
          ? "Проверьте текущий пароль и войдите в профиль снова, если сессия истекла."
          : "Войдите в текущий профиль заново и повторите действие.");
        if (response.status === 428) throw new Error("Войдите в профиль заново и повторите подключение.");
        if (response.status === 429) throw new Error("Слишком много попыток. Попробуйте позже.");
        if (!response.ok) {
          const error = await response.json().catch(() => null);
          throw new Error(error?.message ?? "Не удалось начать привязку.");
        }
        await signIn(`${provider}-link`, { callbackUrl: `/cabinet?link=${provider}-linked` });
      }
    } catch (error) {
      toast.error({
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
    const activeOperation: Operation = unlinkOperation(provider);
    const expanded = linked && operation === activeOperation;
    const passwordRequired = expanded && unlinkNeedsPassword;
    const brand = PROVIDER_BRAND[provider];
    const BrandIcon = brand.Icon;
    const toggleOperation = () => {
      setOperation(expanded ? null : activeOperation);
      setPassword("");
    };
    const connectProvider = () => {
      setOperation(null);
      void runOperation(provider, "");
    };

    return (
      <div
        key={provider}
        className="space-y-3 rounded-[10px] p-4"
        style={linked ? { background: brand.background } : { backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BrandIcon className="size-10 shrink-0" />
            <div className="min-w-0 space-y-1">
              <p
                className="flex items-center gap-2 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] md:text-2xl md:font-medium md:leading-normal md:tracking-normal"
                style={{ color: linked ? "#FFFFFF" : ACTIVE_TEXT_DARK }}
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
                onClick={connectProvider}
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
            <p className="text-sm">
              {unlinkNeedsPassword
                ? "После отключения останется вход по почте и паролю. Для подтверждения введите текущий пароль."
                : `После отключения останется вход через ${LABELS[otherProvider]}. Пароль не требуется.`}
            </p>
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
                Отключить {LABELS[provider]}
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
    </div>
  );
}
