"use client";

import dynamic from "next/dynamic";
import { useCallback, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./finatik-3d-mark.module.css";

const Finatik3DCanvas = dynamic(() => import("./finatik-3d-canvas"), {
  ssr: false,
  loading: () => <div className={styles.placeholder} />,
});

export function Finatik3DMark({
  variant,
  className,
  fallback,
}: {
  variant: "auth" | "landing";
  className?: string;
  fallback?: ReactNode;
}) {
  const [unavailable, setUnavailable] = useState(false);
  const onUnavailable = useCallback(() => setUnavailable(true), []);

  return (
    <div
      className={cn(styles.root, className)}
      data-variant={variant}
      aria-hidden
    >
      <div className={styles.glow} />
      {unavailable ? (
        <div className={styles.fallback}>{fallback}</div>
      ) : (
        <Finatik3DCanvas variant={variant} onUnavailable={onUnavailable} />
      )}
    </div>
  );
}
