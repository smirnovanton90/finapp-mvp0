"use client";

import { useEffect, useState } from "react";

/**
 * iOS/Android: клавиатура сужает visualViewport.
 * Нужно, чтобы fixed bottom-nav не уезжал вверх и не перекрывал инпут.
 */
const KEYBOARD_THRESHOLD_PX = 120;

export function useMobileKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const update = () => {
      const vv = window.visualViewport;
      if (!vv) {
        setOpen(false);
        return;
      }
      // Разница layout vs visual + offsetTop (iOS сдвигает viewport при клавиатуре).
      const occluded = Math.max(
        0,
        window.innerHeight - vv.height - vv.offsetTop
      );
      setOpen(occluded > KEYBOARD_THRESHOLD_PX);
    };

    update();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("focusin", update);
    window.addEventListener("focusout", update);
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("focusin", update);
      window.removeEventListener("focusout", update);
    };
  }, []);

  return open;
}
