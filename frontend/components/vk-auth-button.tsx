"use client";

import { getProviders, signIn } from "next-auth/react";
import { useEffect, useState } from "react";
import { YANDEX_BUTTON_STYLE } from "@/components/auth-shell";
import { VkIdIcon } from "@/components/oauth-provider-icon";
import { useToast } from "@/components/ui/toast";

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
  const toast = useToast();
  const available = useVkIdAvailable();
  const [pending, setPending] = useState(false);
  if (!available) return null;

  return (
    <div className="w-full space-y-2">
      <button
        type="button"
        disabled={pending}
        className="flex h-[50px] w-full items-center justify-center gap-2.5 rounded-[10px] px-4 text-[15px] font-medium text-white transition-[background] duration-1000 ease-[ease] [background:var(--yandex-bg)] hover:[background:var(--yandex-bg-hover)] disabled:opacity-70 md:h-12"
        style={YANDEX_BUTTON_STYLE}
        onClick={async () => {
          setPending(true);
          try {
            await signIn("vk", { callbackUrl });
          } catch {
            setPending(false);
            toast.error({ title: "Не удалось войти через VK", text: "Попробуйте ещё раз." });
          }
        }}
      >
        <VkIdIcon className="size-6 shrink-0" />
        {pending ? "Переходим в VK…" : label}
      </button>
    </div>
  );
}
