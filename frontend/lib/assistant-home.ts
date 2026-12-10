/** Повторный тап по ИИ в нижней навигации — вернуться на главный экран ассистента. */
export const ASSISTANT_HOME_EVENT = "finapp:assistant-home";

export function requestAssistantHome() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ASSISTANT_HOME_EVENT));
}
