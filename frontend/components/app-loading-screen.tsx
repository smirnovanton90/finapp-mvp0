import Image from "next/image";
import { cn } from "@/lib/utils";

type AppLoadingScreenProps = {
  label?: string;
  /** Только иконка и подпись. Для оболочки, которая уже центрирует экран. */
  compact?: boolean;
  className?: string;
};

export function AppLoadingScreen({
  label = "Загрузка…",
  compact = false,
  className,
}: AppLoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center gap-3 text-muted-foreground",
        compact ? "w-auto" : "min-h-[calc(100dvh-8rem)] w-full",
        className
      )}
    >
      <Image
        src="/images/brand/loading-hourglass.png"
        width={64}
        height={64}
        alt=""
        loading="eager"
        unoptimized
      />
      <span>{label}</span>
    </div>
  );
}
