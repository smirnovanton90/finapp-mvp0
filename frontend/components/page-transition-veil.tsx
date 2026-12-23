"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import {
  PAGE_TRANSITION_CANCEL_EVENT,
  PAGE_TRANSITION_EVENT,
  PAGE_TRANSITION_READY_EVENT,
  PAGE_TRANSITION_TIMING,
  type PageTransitionTarget,
} from "@/lib/page-transition";

type Phase = "cover" | "reveal";

type VeilView = {
  id: number;
  target: PageTransitionTarget;
  phase: Phase;
};

type VeilState = {
  id: number;
  target: PageTransitionTarget | null;
  phase: Phase | null;
  ready: boolean;
  coverDone: boolean;
};

const FALLBACK_MS = 10000;

const subscribeToMount = () => () => {};

export function PageTransitionVeil() {
  const mounted = useSyncExternalStore(subscribeToMount, () => true, () => false);
  const [view, setView] = useState<VeilView | null>(null);
  const stateRef = useRef<VeilState>({
    id: 0,
    target: null,
    phase: null,
    ready: false,
    coverDone: false,
  });

  useEffect(() => {
    const timers = new Set<number>();
    let currentRevealMs: number = PAGE_TRANSITION_TIMING.assistant.revealMs;

    const clearTimers = () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
    };

    const schedule = (callback: () => void, delay: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        callback();
      }, delay);
      timers.add(timer);
      return timer;
    };

    const reset = () => {
      clearTimers();
      stateRef.current = {
        ...stateRef.current,
        target: null,
        phase: null,
        ready: false,
        coverDone: false,
      };
      setView(null);
    };

    const reveal = () => {
      const state = stateRef.current;
      if (!state.target || state.phase !== "cover") return;
      state.phase = "reveal";
      setView({ id: state.id, target: state.target, phase: "reveal" });
      const revealId = state.id;
      schedule(() => {
        if (stateRef.current.id !== revealId || stateRef.current.phase !== "reveal") return;
        reset();
      }, currentRevealMs + 80);
    };

    const maybeReveal = () => {
      const state = stateRef.current;
      if (state.target && state.phase === "cover" && state.ready && state.coverDone) {
        reveal();
      }
    };

    const onStart = (event: Event) => {
      const target = (event as CustomEvent<{ target?: PageTransitionTarget }>).detail?.target;
      if (!target) return;
      clearTimers();
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const timing = PAGE_TRANSITION_TIMING[target];
      const coverMs = reduced ? 100 : timing.coverMs;
      currentRevealMs = reduced ? 140 : timing.revealMs;
      const id = stateRef.current.id + 1;
      stateRef.current = {
        id,
        target,
        phase: "cover",
        ready: false,
        coverDone: false,
      };
      setView({ id, target, phase: "cover" });
      schedule(() => {
        if (stateRef.current.id !== id) return;
        stateRef.current.coverDone = true;
        maybeReveal();
      }, coverMs);
      schedule(() => {
        if (stateRef.current.id !== id || stateRef.current.phase !== "cover") return;
        stateRef.current.ready = true;
        stateRef.current.coverDone = true;
        maybeReveal();
      }, FALLBACK_MS);
    };

    const onReady = (event: Event) => {
      const target = (event as CustomEvent<{ target?: PageTransitionTarget }>).detail?.target;
      const state = stateRef.current;
      if (!target || !state.target || state.target !== target) return;
      state.ready = true;
      maybeReveal();
    };

    const onCancel = (event: Event) => {
      const target = (event as CustomEvent<{ target?: PageTransitionTarget }>).detail?.target;
      const state = stateRef.current;
      if (target && state.target && state.target !== target) return;
      reset();
    };

    window.addEventListener(PAGE_TRANSITION_EVENT, onStart);
    window.addEventListener(PAGE_TRANSITION_READY_EVENT, onReady);
    window.addEventListener(PAGE_TRANSITION_CANCEL_EVENT, onCancel);
    return () => {
      window.removeEventListener(PAGE_TRANSITION_EVENT, onStart);
      window.removeEventListener(PAGE_TRANSITION_READY_EVENT, onReady);
      window.removeEventListener(PAGE_TRANSITION_CANCEL_EVENT, onCancel);
      clearTimers();
    };
  }, []);

  if (!mounted || !view) return null;

  return createPortal(
    <div
      key={view.id}
      className={cn(
        "page-transition-veil fixed inset-0 z-[400] overflow-hidden bg-black",
        view.phase === "reveal" ? "is-revealing" : "is-covering",
        view.target === "assistant" && "is-assistant",
        view.target === "onboarding" && "is-onboarding"
      )}
      aria-hidden
    >
      <div className="page-transition-veil-field">
        <div className="onboarding-wash-orbit" />
        <div className="onboarding-wash-a" />
        <div className="onboarding-wash-b" />
        <div className="onboarding-wash-c" />
      </div>
    </div>,
    document.body
  );
}
