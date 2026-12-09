"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export default function AssistantError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("assistant page error", error);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-base font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        Не удалось открыть AI-чат. Можно попробовать ещё раз или вернуться на дэшборд.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button type="button" variant="authPrimary" onClick={reset}>
          Повторить
        </Button>
        <Button type="button" variant="glass" asChild>
          <Link href="/dashboard" style={{ color: ACCENT }}>
            На дэшборд
          </Link>
        </Button>
      </div>
    </div>
  );
}
