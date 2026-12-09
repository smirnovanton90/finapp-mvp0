/** Короткий тактильный импульс по жесту пользователя.
 * Android Chrome и установленное PWA: Vibration API.
 * iOS (Safari и PWA): API нет, вызов ничего не делает.
 */
export function triggerHaptic(durationMs = 10): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(durationMs);
  } catch {
    // Жест уже прошёл или API запрещён настройками сайта.
  }
}
