export const PAGE_TRANSITION_EVENT = "finapp:page-transition";
export const PAGE_TRANSITION_READY_EVENT = "finapp:page-transition-ready";
export const PAGE_TRANSITION_CANCEL_EVENT = "finapp:page-transition-cancel";

export type PageTransitionTarget = "onboarding" | "assistant";

export const PAGE_TRANSITION_TIMING = {
  onboarding: { coverMs: 300, revealMs: 820 },
  assistant: { coverMs: 360, revealMs: 900 },
} as const;

function dispatchPageTransitionEvent(name: string, target: PageTransitionTarget) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ target: PageTransitionTarget }>(name, { detail: { target } }));
}

export function startPageTransition(target: PageTransitionTarget) {
  dispatchPageTransitionEvent(PAGE_TRANSITION_EVENT, target);
}

export function notifyPageTransitionReady(target: PageTransitionTarget) {
  dispatchPageTransitionEvent(PAGE_TRANSITION_READY_EVENT, target);
}

export function cancelPageTransition(target: PageTransitionTarget) {
  dispatchPageTransitionEvent(PAGE_TRANSITION_CANCEL_EVENT, target);
}
