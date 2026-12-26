"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";

/** Корпоративная иконка Яндекс ID. */
export function YandexIdIcon({ className }: { className?: string }) {
  return (
    <Image
      src="/images/oauth/logo-yandex.png"
      alt=""
      width={64}
      height={64}
      unoptimized
      aria-hidden
      className={cn("object-contain", className)}
    />
  );
}

/** Корпоративная иконка VK ID. */
export function VkIdIcon({ className }: { className?: string }) {
  return (
    <Image
      src="/images/oauth/vk.png"
      alt=""
      width={64}
      height={64}
      unoptimized
      aria-hidden
      className={cn("object-contain", className)}
    />
  );
}
