import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * Корень страницы деталей.
 * На desktop — на всю ширину области контента (без CONTENT_WIDTH / py-8),
 * иначе градиент шапки обрезается краями колонки и верхним padding.
 */
export function detailPageMainClass(viewportIsDesktop: boolean) {
  return cn(
    "relative min-h-screen box-border w-full min-w-0",
    viewportIsDesktop ? "px-0 pb-8 pt-0" : "max-w-none px-0 pb-28 pt-0"
  );
}

/**
 * Оболочка шапки: ширина = ширина main (= вся область контента справа от сайдбара).
 */
export function detailHeaderShellClass(viewportIsDesktop: boolean) {
  return cn(
    "relative flex w-full max-w-none flex-col gap-5 overflow-visible pb-10",
    viewportIsDesktop ? "px-0" : "ml-[calc(-50vw+50%)] w-screen px-4"
  );
}

export function detailHeaderPaddingTop(viewportIsDesktop: boolean): string {
  return viewportIsDesktop
    ? "24px"
    : "calc(env(safe-area-inset-top, 0px) + 28px)";
}

/** Текстовый/интерактивный контент шапки — узкая колонка. */
export function detailHeaderContentClass(viewportIsDesktop: boolean) {
  return cn(
    "relative z-10 w-full",
    viewportIsDesktop && "mx-auto max-w-3xl px-8"
  );
}

/**
 * Слой градиента / фото-фона.
 * overflow-hidden для mobile full-bleed фото; на desktop фото
 * ограничено max-w-3xl внутри слоя, снаружи — мягкий цветной градиент.
 */
export function detailHeaderGradientClass(
  hasPhoto: boolean,
  viewportIsDesktop = false
) {
  const mobilePhotoBleed = hasPhoto && !viewportIsDesktop;
  return cn(
    "pointer-events-none absolute inset-x-0 z-0",
    mobilePhotoBleed ? "top-0 overflow-hidden" : "overflow-visible"
  );
}

export function detailHeaderGradientStyle(
  viewportIsDesktop: boolean,
  hasPhoto: boolean
): CSSProperties {
  // С фото слой совпадает с высотой шапки (включая desktop-колонку фото).
  if (hasPhoto) {
    return { top: 0, bottom: 0, left: 0, right: 0 };
  }
  // Без фото — вниз чуть длиннее шапки, мягкий сход цветного пятна.
  return {
    top: 0,
    bottom: viewportIsDesktop ? "-6rem" : "-72px",
    left: 0,
    right: 0,
  };
}

/** Контент под шапкой: на desktop — колонка max-w-3xl. */
export function detailBodyClass(
  viewportIsDesktop: boolean,
  ...extra: Array<string | false | null | undefined>
) {
  return cn(
    "relative z-10 -mt-4 flex w-full flex-col",
    viewportIsDesktop && "mx-auto max-w-3xl px-8",
    ...extra
  );
}
