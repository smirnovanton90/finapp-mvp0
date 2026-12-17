"use client";

import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** Мягкий сход вниз — без заливки под картинкой (прозрачные PNG остаются прозрачными). */
const PHOTO_MASK: CSSProperties = {
  WebkitMaskImage:
    "linear-gradient(180deg, transparent 0%, #000 10%, #000 55%, rgba(0,0,0,0.55) 78%, transparent 100%)",
  maskImage:
    "linear-gradient(180deg, transparent 0%, #000 10%, #000 55%, rgba(0,0,0,0.55) 78%, transparent 100%)",
};

/**
 * Фото как фон шапки:
 * - mobile: full-bleed;
 * - desktop: ширина как у плашек (max-w-3xl + px-8).
 * Без scrim/подложки — у прозрачных иконок не рисуется «квадратная рамка».
 */
export function DetailHeaderPhotoBackdrop({
  src,
  isDesktop,
  onError,
}: {
  src: string;
  isDesktop: boolean;
  onError?: () => void;
}) {
  if (!src) return null;

  const image = (
    // eslint-disable-next-line @next/next/no-img-element -- API photo URL
    <img
      src={src}
      alt=""
      className={
        isDesktop
          ? "absolute inset-0 h-full w-full object-contain object-center"
          : "absolute inset-x-0 w-full object-cover object-top"
      }
      style={isDesktop ? undefined : { top: "-8%", height: "108%" }}
      onError={onError}
    />
  );

  if (isDesktop) {
    return (
      <div className="pointer-events-none absolute inset-y-0 left-1/2 z-[1] w-full max-w-3xl -translate-x-1/2 px-8">
        <div className="relative h-full overflow-hidden" style={PHOTO_MASK}>
          {image}
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0" style={PHOTO_MASK}>
      {image}
    </div>
  );
}

type DetailHeaderPhotoStageProps = {
  src: string;
  isDesktop: boolean;
  editable?: boolean;
  ariaLabel?: string;
  onClick?: () => void;
  className?: string;
};

/**
 * Прозрачная зона над фото-фоном (клик «изменить»).
 * Высота задаёт кадр, в котором лежит фон.
 */
export function DetailHeaderPhotoStage({
  src,
  isDesktop,
  editable = false,
  ariaLabel = "Изменить фотографию",
  onClick,
  className,
}: DetailHeaderPhotoStageProps) {
  if (!src) return null;

  const heightClass = isDesktop ? "h-[300px]" : "h-[min(56vw,280px)]";

  if (editable && onClick) {
    return (
      <button
        type="button"
        className={cn(
          "pointer-events-auto relative z-10 w-full shrink-0 active:opacity-90",
          heightClass,
          className
        )}
        onClick={onClick}
        aria-label={ariaLabel}
      />
    );
  }

  return (
    <div
      className={cn("relative z-10 w-full shrink-0", heightClass, className)}
      aria-hidden
    />
  );
}
