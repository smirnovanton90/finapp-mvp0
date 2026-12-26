"use client";

import { getProviders, signIn } from "next-auth/react";
import { useEffect, useState } from "react";

export function useVkIdAvailable() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    getProviders().then((providers) => {
      if (active) setAvailable(Boolean(providers?.vk));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  return available;
}

export function VkAuthButton({
  label = "Войти через VK ID",
  callbackUrl = "/dashboard",
}: {
  label?: string;
  callbackUrl?: string;
}) {
  const available = useVkIdAvailable();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!available) return null;

  return (
    <div className="w-full space-y-2">
      <button
        type="button"
        disabled={pending}
        className="h-[50px] w-full rounded-[10px] bg-[#0077ff] px-4 text-[15px] font-medium text-white hover:bg-[#0067dc] disabled:opacity-70 md:h-12"
        onClick={async () => {
          setFailed(false);
          setPending(true);
          try {
            await signIn("vk", { callbackUrl });
          } catch {
            setPending(false);
            setFailed(true);
          }
        }}
      >
        {pending ? "Переходим в VK ID…" : label}
      </button>
      {failed && <p role="alert" className="text-center text-sm text-red-300">Не удалось открыть VK ID.</p>}
      <p className="text-center text-xs text-white/70">
        VK ID передаёт ФИНАТИК идентификатор аккаунта, имя и адрес почты, если он доступен.
      </p>
    </div>
  );
}
