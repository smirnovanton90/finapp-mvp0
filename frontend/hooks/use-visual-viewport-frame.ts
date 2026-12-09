"use client";

import { useEffect, type RefObject } from "react";

/** Насколько visualViewport должен ужаться, чтобы считать клавиатуру открытой. */
const KEYBOARD_SHRINK_PX = 80;

/**
 * Мобильная оболочка: при открытой клавиатуре подстраиваем высоту под visualViewport,
 * чтобы композер оставался над клавиатурой.
 *
 * Важно: после закрытия клавиатуры iOS часто оставляет «залипшие» vv.height/offsetTop.
 * Тогда сбрасываем inline-стили — иначе низ (меню/композер) висит над чёрной дырой.
 */
export function useVisualViewportFrame(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean
) {
  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    if (!el || typeof window === "undefined") return;

    let focusOutTimer: ReturnType<typeof setTimeout> | null = null;
    const retryTimers: ReturnType<typeof setTimeout>[] = [];

    const clearFrame = () => {
      el.style.height = "";
      el.style.maxHeight = "";
      el.style.top = "";
      el.style.transform = "";
    };

    const applyKeyboardFrame = (vvHeight: number, offsetTop: number) => {
      el.style.height = `${vvHeight}px`;
      el.style.maxHeight = `${vvHeight}px`;
      // top + без transform: position:fixed потомки (если останутся внутри) не
      // привязываются к transformed containing block так же ломающе.
      el.style.top = offsetTop ? `${offsetTop}px` : "";
      el.style.transform = "";
    };

    const sync = () => {
      const vv = window.visualViewport;
      const layoutHeight = window.innerHeight;
      const vvHeight = vv?.height ?? layoutHeight;
      const offsetTop = vv?.offsetTop ?? 0;
      const shrink = Math.max(0, layoutHeight - vvHeight);
      const keyboardOpen =
        shrink > KEYBOARD_SHRINK_PX || offsetTop > KEYBOARD_SHRINK_PX / 2;

      if (keyboardOpen) {
        applyKeyboardFrame(vvHeight, offsetTop);
      } else {
        clearFrame();
      }
    };

    const syncAfterKeyboardClose = () => {
      // Несколько попыток: iOS восстанавливает visualViewport асинхронно.
      sync();
      for (const ms of [50, 150, 320, 500]) {
        const t = setTimeout(() => {
          sync();
          // Финальный принудительный сброс, если vv всё ещё «сжатый», но фокуса нет.
          const active = document.activeElement;
          const editing =
            active instanceof HTMLElement &&
            (active.tagName === "TEXTAREA" ||
              active.tagName === "INPUT" ||
              active.isContentEditable);
          if (!editing) {
            const vv = window.visualViewport;
            const layoutHeight = window.innerHeight;
            const vvHeight = vv?.height ?? layoutHeight;
            if (layoutHeight - vvHeight < KEYBOARD_SHRINK_PX) {
              clearFrame();
            }
          }
        }, ms);
        retryTimers.push(t);
      }
    };

    const onFocusOut = () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      focusOutTimer = setTimeout(() => {
        focusOutTimer = null;
        syncAfterKeyboardClose();
      }, 60);
    };

    sync();
    window.visualViewport?.addEventListener("resize", sync);
    window.visualViewport?.addEventListener("scroll", sync);
    window.addEventListener("orientationchange", sync);
    window.addEventListener("resize", sync);
    window.addEventListener("focusout", onFocusOut);
    window.addEventListener("focusin", sync);

    return () => {
      if (focusOutTimer) clearTimeout(focusOutTimer);
      retryTimers.forEach(clearTimeout);
      window.visualViewport?.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("scroll", sync);
      window.removeEventListener("orientationchange", sync);
      window.removeEventListener("resize", sync);
      window.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("focusin", sync);
      clearFrame();
    };
  }, [enabled, ref]);
}
