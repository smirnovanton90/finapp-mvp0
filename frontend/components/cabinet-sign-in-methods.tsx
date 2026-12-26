"use client";

import { signIn } from "next-auth/react";
import { useEffect, useState, type FormEvent } from "react";
import { useVkIdAvailable } from "@/components/vk-auth-button";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { fetchUserMe, type UserMeOut } from "@/lib/api";
import { unlinkVkId } from "@/lib/auth-api";

const VK_MESSAGES: Record<string, string> = {
  linked: "VK ID привязан.",
  cancelled: "Привязка VK ID отменена.",
  conflict: "Этот VK ID уже используется или в профиле уже привязан другой VK ID.",
  failed: "Не удалось привязать VK ID. Попробуйте ещё раз.",
};

export function CabinetSignInMethods({ profile, onUpdated }: {
  profile: UserMeOut;
  onUpdated: (profile: UserMeOut) => void;
}) {
  const available = useVkIdAvailable();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("vk");
    if (!result) return;
    setMessage(VK_MESSAGES[result] ?? "");
    url.searchParams.delete("vk");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const hasPassword = Boolean(profile.has_password && profile.email_verified);
  const canManageVk = hasPassword && (available || profile.vk_linked);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    try {
      if (profile.vk_linked) {
        await unlinkVkId(password);
        onUpdated(await fetchUserMe());
        setMessage("VK ID отвязан.");
      } else {
        const response = await fetch("/api/vk-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        });
        if (response.status === 401) throw new Error("Проверьте текущий пароль и войдите в профиль снова, если сессия истекла.");
        if (response.status === 429) throw new Error("Слишком много попыток. Попробуйте позже.");
        if (!response.ok) throw new Error("Не удалось начать привязку VK ID.");
        await signIn("vk-link", { callbackUrl: "/cabinet?vk=linked" });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : VK_MESSAGES.failed);
    } finally {
      setPassword("");
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-1 text-sm">
        <li>Электронная почта и пароль · {hasPassword ? "настроены" : "не настроены"}</li>
        <li>Яндекс ID · {profile.yandex_linked ? "подключён" : "не подключён"}</li>
        {(available || profile.vk_linked) && <li>VK ID · {profile.vk_linked ? "подключён" : "не подключён"}</li>}
      </ul>
      {(available || profile.vk_linked) && !hasPassword && (
        <p className="text-sm">
          {profile.email_verified
            ? "Задайте пароль через раздел «Пароль», чтобы управлять привязкой VK ID."
            : "Добавьте и подтвердите почту, затем задайте пароль для резервного входа."}
        </p>
      )}
      {canManageVk && (
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={submit}>
          <TextField
            type="password"
            autoComplete="current-password"
            label="Текущий пароль"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <Button type="submit" disabled={!password || pending}>
            {profile.vk_linked ? "Отвязать VK ID" : "Привязать VK ID"}
          </Button>
        </form>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
