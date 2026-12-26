"use client";

import { getProviders, signIn } from "next-auth/react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { fetchUserMe, type UserMeOut } from "@/lib/api";
import { unlinkVkId } from "@/lib/auth-api";
import { CabinetPasswordCard } from "@/components/cabinet-password-card";
import { CabinetSettingAction, CabinetSettingTile } from "@/components/cabinet-setting-tile";
import { ACCOUNT_LINK_PATH } from "@/lib/account-link-path";

const LABELS = { vk: "VK ID", yandex: "Яндекс ID" } as const;
type Provider = keyof typeof LABELS;
type Operation = Provider | "unlink";
type ProfileLabel = { id: number; name: string | null; email: string | null };
type MergePreview = { provider: Provider; keep: ProfileLabel; discard: ProfileLabel };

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

function profileLabel(profile: ProfileLabel) {
  return [profile.name, profile.email, `№ ${profile.id}`].filter(Boolean).join(" · ");
}

export function CabinetSignInMethods({ profile, onUpdated }: {
  profile: UserMeOut;
  onUpdated: (profile: UserMeOut) => void;
}) {
  const [available, setAvailable] = useState<Record<Provider, boolean> | null>(null);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [operation, setOperation] = useState<Operation | null>(null);
  const [merge, setMerge] = useState<MergePreview | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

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
    if (result.endsWith("-merge")) {
      accountLink({ action: "preview" }).then(async (response) => {
        if (!response.ok) throw new Error("Подтверждение истекло. Начните привязку ещё раз.");
        setMerge(await response.json());
      }).catch((error: Error) => setMessage(error.message));
    } else {
      setMessage(MESSAGES[result.split("-").at(-1) ?? ""] ?? "");
    }
  }, []);

  const hasPassword = Boolean(profile.has_password);
  const canUnlinkVk = hasPassword && Boolean(profile.email_verified);

  async function runOperation(action: Operation, currentPassword: string) {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      if (action === "unlink") {
        await unlinkVkId(currentPassword);
        onUpdated(await fetchUserMe());
        setMessage("VK ID отвязан.");
        setOperation(null);
      } else {
        const response = await accountLink({ action: "prepare", provider: action, password: currentPassword });
        if (response.status === 401) throw new Error(hasPassword
          ? "Проверьте текущий пароль и войдите в профиль снова, если сессия истекла."
          : "Войдите в текущий профиль снова и повторите подключение.");
        if (response.status === 428) throw new Error("Выйдите и снова войдите в текущий профиль перед привязкой.");
        if (response.status === 429) throw new Error("Слишком много попыток. Попробуйте позже.");
        if (!response.ok) {
          const error = await response.json().catch(() => null);
          throw new Error(error?.message ?? "Не удалось начать привязку.");
        }
        await signIn(`${action}-link`, { callbackUrl: `/cabinet?link=${action}-linked` });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : MESSAGES.failed);
    } finally {
      setPassword("");
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation) void runOperation(operation, password);
  }

  async function finishMerge(confirmed: boolean) {
    if (pending || (confirmed && !confirmDelete)) return;
    setPending(true);
    setMessage("");
    try {
      const response = await accountLink({ action: confirmed ? "confirm" : "cancel", confirmDelete: confirmed });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message ?? "Не удалось завершить действие. Попробуйте ещё раз.");
      }
      setMerge(null);
      setConfirmDelete(false);
      if (confirmed) {
        setMessage("Способ входа привязан. Данные второго профиля удалены.");
        onUpdated(await fetchUserMe());
      } else {
        setMessage("Привязка отменена.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : MESSAGES.failed);
    } finally {
      setPending(false);
    }
  }

  function renderProvider(provider: Provider) {
    const linked = provider === "vk" ? profile.vk_linked : profile.yandex_linked;
    const activeOperation = linked && provider === "vk" ? "unlink" : provider;
    const directVkLink = provider === "vk" && !linked && !hasPassword;
    const expanded = !merge && operation === activeOperation;
    const toggleOperation = () => {
      setOperation(expanded ? null : activeOperation);
      setPassword("");
      setMessage("");
    };

    return (
      <CabinetSettingTile
        key={provider}
        title={LABELS[provider]}
        status={(
          <>
            <p>{linked ? "Подключён" : "Не подключён"}</p>
            {!linked && available?.[provider] === false && <p>Подключение пока недоступно.</p>}
            {linked && provider === "vk" && !canUnlinkVk && (
              <p>{profile.email_verified ? "Добавьте пароль, чтобы отвязать VK ID."
                : "Подтвердите почту и добавьте пароль, чтобы отвязать VK ID."}</p>
            )}
          </>
        )}
        action={!merge && (!linked || (provider === "vk" && canUnlinkVk)) && (
          <CabinetSettingAction
            disabled={pending || (!linked && !available?.[provider])}
            aria-label={`${linked ? "Отвязать" : "Подключить"} ${LABELS[provider]}`}
            aria-expanded={directVkLink ? undefined : expanded}
            onClick={directVkLink ? () => {
              setOperation(null);
              void runOperation("vk", "");
            } : toggleOperation}
          >
            {linked ? "Отвязать" : "Подключить"}
          </CabinetSettingAction>
        )}
      >
        {expanded && (
          <form className="flex flex-col gap-3" onSubmit={submit}>
            {operation === "yandex" && (
              <p className="text-sm">
                Подтвердите вход через {LABELS[provider]}. Если этот вход уже связан с другим профилем ФИНАТИК, для привязки потребуется удалить его данные.
              </p>
            )}
            {(hasPassword || operation === "unlink") && (
              <TextField
                type="password"
                autoComplete="current-password"
                label="Текущий пароль"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || (hasPassword && !password)}>
                {operation === "unlink" ? "Подтвердить отвязку" : `Продолжить через ${LABELS[provider]}`}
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
      {merge && (
        <section className="space-y-3 rounded-lg border border-red-500 p-4" aria-labelledby="provider-merge-heading">
          <h3 id="provider-merge-heading" className="font-semibold">Привязка {LABELS[merge.provider]} с удалением второго профиля</h3>
          <p>Останется текущий профиль: {profileLabel(merge.keep)}</p>
          <p>Будет удалён второй профиль: {profileLabel(merge.discard)}</p>
          <p>Все данные второго профиля будут удалены без возможности восстановления. В текущем профиле сохранятся его собственные данные.</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmDelete} disabled={pending} onChange={(event) => setConfirmDelete(event.target.checked)} />
            Подтверждаю удаление второго профиля и всех его данных.
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" disabled={pending || !confirmDelete} onClick={() => void finishMerge(true)}>
              Удалить второй профиль и привязать вход
            </Button>
            <Button type="button" disabled={pending} onClick={() => void finishMerge(false)}>Отмена</Button>
          </div>
        </section>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
