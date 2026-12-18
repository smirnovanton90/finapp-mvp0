"use client";

import React, { useEffect, useRef } from "react";
import { MoreVertical, Pencil, Tags, Trash2, User, Building2 } from "lucide-react";
import { useImagePreloader } from "@/hooks/use-image-preloader";
import { IconButton } from "@/components/ui/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CounterpartyOut, API_BASE } from "@/lib/api";
import {
  MODAL_BG,
  BACKGROUND_DT,
  PLACEHOLDER_COLOR_DARK,
  ACTIVE_TEXT_DARK,
} from "@/lib/colors";
import {
  buildCounterpartyDisplayName,
  getCounterpartyTypeLabel,
} from "@/lib/counterparty-utils";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { CardIcon } from "@/components/card-icon";
import { SynonymChipsRow } from "@/components/synonym-chip";
import { CounterpartyBankBadge } from "@/components/counterparty-bank-badge";
import { CreatorMark } from "@/components/creator-mark";
import { cn } from "@/lib/utils";

export interface CounterpartyCardProps {
  counterparty: CounterpartyOut;
  onEdit?: (counterparty: CounterpartyOut) => void;
  /** Edit personal synonyms on a default (system) counterparty. */
  onEditSynonyms?: (counterparty: CounterpartyOut) => void;
  onDelete?: (counterparty: CounterpartyOut) => void;
  /** Тап по карточке (мобильная: переход на /counterparties/[id]). */
  onNavigate?: (counterparty: CounterpartyOut) => void;
  onReady?: () => void;
}

export function CounterpartyCard({
  counterparty,
  onEdit,
  onEditSynonyms,
  onDelete,
  onNavigate,
  onReady,
}: CounterpartyCardProps) {
  const isDeleted = Boolean(counterparty.deleted_at);
  const isUser = Boolean(counterparty.owner_user_id);
  const showDefaultSynonymsMenu = !isUser && !isDeleted && Boolean(onEditSynonyms);
  const title = buildCounterpartyDisplayName(counterparty);
  const entityLabel = getCounterpartyTypeLabel(counterparty);

  const {
    currentSrc: imageCurrentSrc,
    onError: imageOnError,
    showFallbackIcon: showFallbackIcon,
  } = useCounterpartyImage(counterparty, API_BASE);
  const imageUrls = [imageCurrentSrc ?? null];
  const { isReady: isCardReady, setImageRef, handleImageLoad, handleImageError } =
    useImagePreloader({ imageUrls, cacheCheckDelay: 0 });
  const hasCalledOnReadyRef = useRef(false);
  useEffect(() => {
    if (isCardReady && onReady && !hasCalledOnReadyRef.current) {
      hasCalledOnReadyRef.current = true;
      onReady();
    }
  }, [isCardReady, onReady]);

  const FallbackIcon =
    counterparty.entity_type === "PERSON" ? User : Building2;

  const cardBg = isDeleted ? BACKGROUND_DT : MODAL_BG;
  const textColor = isDeleted ? PLACEHOLDER_COLOR_DARK : ACTIVE_TEXT_DARK;
  const synonyms = counterparty.synonyms ?? [];

  return (
    <div
      className={cn(
        "relative rounded-lg overflow-hidden",
        onNavigate && "cursor-pointer"
      )}
      style={{
        backgroundColor: cardBg,
      }}
      role={onNavigate ? "link" : undefined}
      tabIndex={onNavigate ? 0 : undefined}
      onClick={onNavigate ? () => onNavigate(counterparty) : undefined}
      onKeyDown={
        onNavigate
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onNavigate(counterparty);
              }
            }
          : undefined
      }
    >
      <div className="p-[12px]">
        <div className="flex items-start justify-between mb-3 gap-3">
          {/* Изображение 100x100 — без фона и обводки, единый CardIcon с тенью */}
          <div className="w-[100px] h-[100px] flex items-center justify-center shrink-0">
            <CardIcon
              src={imageCurrentSrc && !showFallbackIcon ? imageCurrentSrc : null}
              alt={title}
              fallbackIcon={FallbackIcon}
              size={100}
              shadow
              objectFit="contain"
              fallbackIconColor={PLACEHOLDER_COLOR_DARK}
              imgRef={(el) => setImageRef(0, el)}
              onLoad={() => handleImageLoad(0)}
              onError={() => {
                imageOnError();
                handleImageError(0);
              }}
            />
          </div>

          {/* Центр: тип + название */}
          <div className="flex flex-col items-center justify-center flex-1 min-w-0">
            <div className="w-full text-center mb-1">
              <span
                className="text-sm font-normal text-center"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {entityLabel}
              </span>
            </div>
            <h3
              className="text-2xl font-medium mb-1 text-center break-words max-w-full"
              style={{ color: textColor }}
            >
              {title}
            </h3>
            {counterparty.is_bank && <CounterpartyBankBadge className="mt-0.5" />}
            {synonyms.length > 0 && (
              <SynonymChipsRow
                synonyms={synonyms}
                className="mt-1.5 w-full justify-center"
              />
            )}
          </div>

          {/* Меню: полное для своих; для системных — только персональные синонимы */}
          {(isUser || showDefaultSynonymsMenu) && (
            <div
              className="shrink-0 flex flex-col items-center gap-1"
              onClick={(event) => event.stopPropagation()}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton aria-label="Открыть меню действий">
                    <MoreVertical />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {isUser && !isDeleted && onEdit && (
                    <DropdownMenuItem onClick={() => onEdit(counterparty)}>
                      <Pencil className="mr-2 h-4 w-4" />
                      Редактировать
                    </DropdownMenuItem>
                  )}
                  {showDefaultSynonymsMenu && (
                    <DropdownMenuItem onClick={() => onEditSynonyms?.(counterparty)}>
                      <Tags className="mr-2 h-4 w-4" />
                      Синонимы
                    </DropdownMenuItem>
                  )}
                  {isUser && onDelete && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => onDelete(counterparty)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Удалить
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <CreatorMark
                source={counterparty.source}
                showMine={isUser && (counterparty.source || "").toUpperCase() !== "AI"}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
