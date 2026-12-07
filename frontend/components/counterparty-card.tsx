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
  ACCENT2,
} from "@/lib/colors";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import { CardIcon } from "@/components/card-icon";

function buildPersonName(counterparty: CounterpartyOut) {
  if (counterparty.entity_type !== "PERSON") return counterparty.name;
  const parts = [
    counterparty.last_name,
    counterparty.first_name,
    counterparty.middle_name,
  ].filter(Boolean);
  return parts.join(" ") || counterparty.name;
}

const ENTITY_LABELS: Record<string, string> = {
  LEGAL: "ЮЛ/ИП",
  PERSON: "ФЛ",
};

export interface CounterpartyCardProps {
  counterparty: CounterpartyOut;
  industryLabel?: string;
  legalFormLabel?: string;
  onEdit?: (counterparty: CounterpartyOut) => void;
  /** Edit personal synonyms on a default (system) counterparty. */
  onEditSynonyms?: (counterparty: CounterpartyOut) => void;
  onDelete?: (counterparty: CounterpartyOut) => void;
  onReady?: () => void;
}

export function CounterpartyCard({
  counterparty,
  industryLabel = "",
  legalFormLabel = "",
  onEdit,
  onEditSynonyms,
  onDelete,
  onReady,
}: CounterpartyCardProps) {
  const isDeleted = Boolean(counterparty.deleted_at);
  const isUser = Boolean(counterparty.owner_user_id);
  const showDefaultSynonymsMenu = !isUser && !isDeleted && Boolean(onEditSynonyms);
  const title =
    counterparty.entity_type === "PERSON"
      ? buildPersonName(counterparty)
      : counterparty.name;
  const entityLabel = ENTITY_LABELS[counterparty.entity_type] ?? counterparty.entity_type;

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

  return (
    <div
      className="relative rounded-lg overflow-hidden"
      style={{
        backgroundColor: cardBg,
      }}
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
            {counterparty.entity_type === "LEGAL" &&
              counterparty.full_name &&
              counterparty.full_name.trim() && (
              <div className="w-full text-center mb-1">
                <span
                  className="text-sm font-normal text-center break-words max-w-full"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  {[legalFormLabel, `«${counterparty.full_name.trim()}»`]
                    .filter(Boolean)
                    .join(" ")}
                </span>
              </div>
            )}
            {counterparty.entity_type === "LEGAL" && counterparty.inn && (
              <div className="w-full text-center mb-1">
                <span
                  className="text-sm font-normal text-center break-words max-w-full"
                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                >
                  ИНН: {counterparty.inn}
                </span>
              </div>
            )}
            {industryLabel && (
              <span
                className="text-sm font-normal text-center"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {industryLabel}
              </span>
            )}
            {(counterparty.synonyms ?? []).length > 0 && (
              <div className="w-full mt-1.5 flex flex-wrap justify-center gap-2">
                {(counterparty.synonyms ?? []).map((chip, i) => (
                  <span
                    key={`${i}-${chip}`}
                    className="inline-flex items-center rounded-md border px-2 py-1 text-sm font-normal shrink-0"
                    style={{
                      borderColor: ACCENT2,
                      backgroundColor: "rgba(85, 68, 209, 0.15)",
                      color: ACTIVE_TEXT_DARK,
                    }}
                  >
                    <span className="max-w-[200px] truncate">{chip}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Меню: полное для своих; для системных — только персональные синонимы */}
          {(isUser || showDefaultSynonymsMenu) && (
            <div className="shrink-0 flex flex-col items-center gap-1">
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
              {isUser && (
                <IconButton
                  appearance="inactive"
                  aria-label="Добавлено пользователем"
                  disabled
                >
                  <User className="h-4 w-4" />
                </IconButton>
              )}
            </div>
          )}
        </div>

        {/* Доп. информация: для ФЛ — полное наименование и ИНН при наличии; для ЮЛ/ИП ИНН уже в блоке над отраслью */}
        {((counterparty.entity_type !== "LEGAL" && counterparty.full_name) ||
          (counterparty.entity_type !== "LEGAL" && counterparty.inn)) && (
          <div
            className="space-y-1 text-xs mt-2 text-center"
            style={{ color: PLACEHOLDER_COLOR_DARK }}
          >
            {counterparty.entity_type === "PERSON" && counterparty.full_name && (
              <div className="truncate">{counterparty.full_name}</div>
            )}
            {counterparty.entity_type === "PERSON" && counterparty.inn && (
              <div className="truncate">ИНН: {counterparty.inn}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
