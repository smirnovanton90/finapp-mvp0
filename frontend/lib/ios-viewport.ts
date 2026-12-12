/** Принудительно выставляет interactive-widget=overlays-content в meta viewport. */
export function forceOverlaysContentViewport(): void {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="viewport"]');
  if (!(meta instanceof HTMLMetaElement)) return;
  const current = meta.getAttribute("content") || "";
  const next = /interactive-widget\s*=/i.test(current)
    ? current.replace(
        /interactive-widget\s*=\s*[^,]+/i,
        "interactive-widget=overlays-content"
      )
    : `${current}, interactive-widget=overlays-content`;
  if (next !== current) meta.setAttribute("content", next);
}

export function resetDocumentScroll(): void {
  if (typeof window === "undefined") return;
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

/**
 * Растягивает мобильную оболочку на полный экран через 100vh.
 * На iOS PWA после клавиатуры inset:0 / 100% залипают на коротком viewport —
 * 100vh при этом часто остаётся полным и «выращивает» chrome обратно.
 * Стили оставляем (не снимаем) — иначе панель снова окажется в воздухе.
 */
export function lockMobileShellFullHeight(el: HTMLElement | null): void {
  if (!el) return;
  resetDocumentScroll();
  el.style.position = "fixed";
  el.style.top = "0px";
  el.style.left = "0px";
  el.style.right = "0px";
  el.style.bottom = "auto";
  el.style.width = "100%";
  el.style.height = "100vh";
  el.style.minHeight = "100vh";
  el.style.maxHeight = "none";
  el.style.transform = "";

  const root = document.documentElement;
  const body = document.body;
  root.style.height = "100vh";
  root.style.minHeight = "100vh";
  body.style.height = "100vh";
  body.style.minHeight = "100vh";
}
