"use client";

import { Building2, User } from "lucide-react";
import { CardIcon } from "@/components/card-icon";
import { SynonymChipsRow } from "@/components/synonym-chip";
import { CreatorMark } from "@/components/creator-mark";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { API_BASE, type CounterpartyOut } from "@/lib/api";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  TX_HEADER_TRANSFER_BG,
} from "@/lib/colors";
import {
  buildCounterpartyDisplayName,
  getCounterpartyTypeLabel,
} from "@/lib/counterparty-utils";
import { cn } from "@/lib/utils";

const MUTED = "rgba(255,255,255,0.55)";

export type CounterpartyMobileCardProps = {
  counterparty: CounterpartyOut;
  /** Тап по карточке — переход на экран контрагента. */
  onNavigate: (counterparty: CounterpartyOut) => void;
};

/** Мобильная карточка контрагента в стиле карточки транзакции: двухтоновая шапка/тело, rounded-[10px]. */
export function CounterpartyMobileCard({
  counterparty,
  onNavigate,
}: CounterpartyMobileCardProps) {
  const isDeleted = Boolean(counterparty.deleted_at);
  const isUserAdded = Boolean(counterparty.owner_user_id);
  const title = buildCounterpartyDisplayName(counterparty);
  const typeLabel = getCounterpartyTypeLabel(counterparty);
  const synonyms = counterparty.synonyms ?? [];
  const hasBody = synonyms.length > 0;
  const { currentSrc, onError, showFallbackIcon } = useCounterpartyImage(
    counterparty,
    API_BASE
  );
  const FallbackIcon = counterparty.entity_type === "PERSON" ? User : Building2;
  const metaLabel = counterparty.is_bank
    ? `${typeLabel} · Банк`
    : typeLabel;

  return (
    <article
      role="link"
      tabIndex={0}
      onClick={() => onNavigate(counterparty)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onNavigate(counterparty);
        }
      }}
      className={cn(
        "flex w-full cursor-pointer flex-col overflow-hidden rounded-[10px] text-left touch-manipulation select-none transition-transform duration-75 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100",
        isDeleted && "opacity-60"
      )}
    >
      <div
        className="flex items-center gap-3 px-6 py-3"
        style={{ backgroundColor: TX_HEADER_TRANSFER_BG }}
      >
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden">
          <CardIcon
            src={currentSrc && !showFallbackIcon ? currentSrc : null}
            alt=""
            size={36}
            shadow={false}
            objectFit="contain"
            fallbackIcon={FallbackIcon}
            fallbackIconColor="rgba(255,255,255,0.85)"
            onError={onError}
          />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[11px] font-normal leading-4"
            style={{ color: MUTED }}
          >
            {metaLabel}
          </p>
          <p
            className="mt-0.5 truncate text-base font-semibold leading-[16px]"
            style={{ color: ACTIVE_TEXT_DARK }}
          >
            {title}
          </p>
        </div>
        <CreatorMark
          source={counterparty.source}
          showMine={isUserAdded && (counterparty.source || "").toUpperCase() !== "AI"}
        />
      </div>

      {hasBody ? (
        <div
          className="flex flex-col gap-2 px-6 py-3"
          style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
        >
          <SynonymChipsRow synonyms={synonyms} />
        </div>
      ) : null}
    </article>
  );
}
