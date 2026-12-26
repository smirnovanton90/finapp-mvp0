"use client";

import { getProviders, signIn } from "next-auth/react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { fetchUserMe, type UserMeOut } from "@/lib/api";
import { unlinkProvider } from "@/lib/auth-api";
import { CabinetPasswordCard } from "@/components/cabinet-password-card";
import { CabinetSettingAction, CabinetSettingTile } from "@/components/cabinet-setting-tile";
import { ACCOUNT_LINK_PATH } from "@/lib/account-link-path";
import { ACTIVE_TEXT_DARK, RED, RED_FILL } from "@/lib/colors";

const LABELS = { vk: "VK ID", yandex: "Яндекс ID" } as const;
type Provider = keyof typeof LABELS;
type UnlinkOperation = `unlink-${Provider}`;
type Operation = Provider | UnlinkOperation;
type Notice = { kind: "status" | "error"; title?: string; text: string };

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
      + `Войдите в тот профиль через ${LABELS[provider]}, удалите его кнопкой «Удалить аккаунт» `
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
        setNotice({ kind: "status", text: `${LABELS[provider]} отвязан.` });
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
        title: isUnlink ? `Не удалось отвязать ${LABELS[provider]}` : `Ошибка подключения ${LABELS[provider]}`,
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
    const toggleOperation = () => {
      setOperation(expanded ? null : activeOperation);
      setPassword("");
      setNotice(null);
    };

    return (
      <CabinetSettingTile
        key={provider}
        title={LABELS[provider]}
        status={(
          <>
            <p>{linked ? "Подключён" : "Не подключён"}</p>
            {!linked && available?.[provider] === false && <p>Подключение пока недоступно.</p>}
            {linked && !canUnlink && (
              <p>
                {!profile.email_verified && !hasPassword
                  ? `Подтвердите почту и добавьте пароль, чтобы отвязать ${LABELS[provider]}.`
                  : !profile.email_verified
                    ? `Подтвердите почту, чтобы отвязать ${LABELS[provider]}.`
                    : `Добавьте пароль, чтобы отвязать ${LABELS[provider]}.`}
              </p>
            )}
          </>
        )}
        action={(!linked || canUnlink) && (
          <CabinetSettingAction
            disabled={pending || (!linked && !available?.[provider])}
            aria-label={`${linked ? "Отвязать" : "Подключить"} ${LABELS[provider]}`}
            aria-expanded={directVkLink ? undefined : expanded}
            onClick={directVkLink ? () => {
              setOperation(null);
              setNotice(null);
              void runOperation("vk", "");
            } : toggleOperation}
          >
            {linked ? "Отвязать" : "Подключить"}
          </CabinetSettingAction>
        )}
      >
        {expanded && (
          <form className="flex flex-col gap-3" onSubmit={submit}>
            {operation === provider && provider === "yandex" && (
              <p className="text-sm">
                Подтвердите вход через {LABELS[provider]}. Если этот вход уже связан с другим профилем ФИНАТИК, сначала войдите в тот профиль и удалите его.
              </p>
            )}
            {operation === unlinkOperation(provider) && (
              <p className="text-sm">
                {unlinkNeedsPassword
                  ? "После отвязки останется вход по почте и паролю. Для подтверждения введите текущий пароль."
                  : `После отвязки останется вход через ${LABELS[otherProvider]}. Пароль не требуется.`}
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
              <Button type="submit" disabled={pending || (passwordRequired && !password)}>
                {operation === unlinkOperation(provider)
                  ? `Отвязать ${LABELS[provider]}`
                  : `Продолжить через ${LABELS[provider]}`}
              </Button>
              <Button type="button" disabled={pending} onClick={toggleOperation}>Отмена</Button>
            </div>
          </form>
        )}
      </CabinetSettingTile>
    );
  }

  return (
    <div className="space-y-3">
      {hasPassword ? (
        <CabinetSettingTile title="Электронная почта и пароль" status={`Пароль задан${profile.email ? ` · ${profile.email}` : ""}`} />
      ) : (
        <CabinetPasswordCard key={profile.email} mode="add" email={profile.email} emailVerified={profile.email_verified} />
      )}
      {renderProvider("yandex")}
      {renderProvider("vk")}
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
