/**
 * Фокус в поле поиска полноэкранного пикера.
 * preventScroll — чтобы iOS/Android не дёргали viewport при открытии клавиатуры.
 */
export function focusMobileSearchInput(
  el: HTMLInputElement | HTMLTextAreaElement | null | undefined
): void {
  if (!el || typeof el.focus !== "function") return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}
