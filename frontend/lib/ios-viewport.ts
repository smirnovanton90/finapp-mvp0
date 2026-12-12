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
