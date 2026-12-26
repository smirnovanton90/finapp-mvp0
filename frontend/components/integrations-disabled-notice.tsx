"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ShieldOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { deleteIntegrationToken } from "@/lib/api";
import {
  ACTIVE_TEXT_DARK,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import { cn } from "@/lib/utils";

type IntegrationsDisabledNoticeProps = {
  /** Если передан id, доступна только безопасная операция отзыва токена (без синхронизации). */
  integrationId?: number;
};

export function IntegrationsDisabledNotice({
  integrationId,
}: IntegrationsDisabledNoticeProps) {
  const toast = useToast();
  const [revoking, setRevoking] = useState(false);
  const [revoked, setRevoked] = useState(false);

  const handleRevoke = async () => {
    if (integrationId == null) return;
    setRevoking(true);
    try {
      await deleteIntegrationToken(integrationId);
      setRevoked(true);
      toast.success({ title: "Доступ отозван", text: "Сохранённый токен удалён." });
    } catch (e) {
      toast.error({
        title: "Не удалось отозвать доступ",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setRevoking(false);
    }
  };

  return (
    <main className={cn("min-h-screen px-8 py-8", CONTENT_WIDTH_CLASS)}>
      <div className="mb-6">
        <Link
          href="/cabinet"
          className="mb-4 inline-flex items-center gap-2 text-sm"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          <ArrowLeft className="h-4 w-4" />
          Личный кабинет
        </Link>
      </div>
      <div
        className="max-w-2xl space-y-4 rounded-lg p-6"
        style={{ backgroundColor: MODAL_BG }}
      >
        <div
          className="flex items-center gap-2 text-xl font-semibold"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          <ShieldOff className="h-5 w-5" aria-hidden />
          Подключение внешних источников приостановлено
        </div>
        <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          В MVP-1 подключение банков и брокеров недоступно. Ранее загруженные
          счета, операции и связи сохранены. Чтобы добавить операции, пришлите
          выписку или скриншот в ИИ-чат.
        </p>
        {integrationId != null && (
          <div className="space-y-3 border-t border-white/10 pt-4">
            <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              Если вы ранее подключали Т-Инвестиции, доступ можно отозвать:
              сохранённый токен будет удалён, синхронизация не запустится.
            </p>
            {revoked ? (
              <p className="text-sm" style={{ color: "rgba(197,191,241,0.6)" }}>
                Доступ отозван
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={revoking}
                onClick={() => void handleRevoke()}
              >
                {revoking ? "Отзываем…" : "Отозвать доступ"}
              </Button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
