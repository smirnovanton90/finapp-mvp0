"use client";

import { User } from "lucide-react";
import { useCurrentUserPortrait } from "@/hooks/use-current-user-portrait";
import { cn } from "@/lib/utils";

/** Круглый портрет текущего пользователя — признак «добавлено вами». */
export function UserAddedPortrait({
  size = 28,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const { photoUrl, initial } = useCurrentUserPortrait();

  return (
    <span
      aria-label="Добавлено вами"
      title="Добавлено вами"
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-full bg-[rgba(93,95,215,0.22)] text-[11px] font-semibold text-white",
        className
      )}
      style={{ width: size, height: size }}
    >
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- blob / external avatar URL
        <img src={photoUrl} alt="" className="h-full w-full object-cover" />
      ) : initial ? (
        initial
      ) : (
        <User className="size-3.5" aria-hidden />
      )}
    </span>
  );
}
