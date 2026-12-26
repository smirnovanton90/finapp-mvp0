"use client";

import { getProviders, signIn } from "next-auth/react";
import { useEffect, useState } from "react";
import { YANDEX_BUTTON_STYLE } from "@/components/auth-shell";
import { VkIdIcon } from "@/components/oauth-provider-icon";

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
  label = "Войти через VK",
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
        className="flex h-[50px] w-full items-center justify-center gap-2.5 rounded-[10px] px-4 text-[15px] font-medium text-white transition-[background] duration-1000 ease-[ease] [background:var(--yandex-bg)] hover:[background:var(--yandex-bg-hover)] disabled:opacity-70 md:h-12"
        style={YANDEX_BUTTON_STYLE}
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
        <VkIdIcon className="size-6 shrink-0" />
        {pending ? "Переходим в VK…" : label}
      </button>
      {failed && <p role="alert" className="text-center text-sm text-red-300">Не удалось открыть VK.</p>}
    </div>
  );
}
