"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export default function AssistantError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const toast = useToast();

  useEffect(() => {
    console.error("assistant page error", error);
    toast.error({
      title: "Не удалось открыть AI-чат",
      text: error.message || "Попробуйте ещё раз или вернитесь на дэшборд.",
    });
  }, [error, toast]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-base font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        AI-чат временно недоступен. Можно попробовать ещё раз или вернуться на дэшборд.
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
