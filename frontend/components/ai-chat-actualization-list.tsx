"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Building2, User } from "lucide-react";

import { CardIcon } from "@/components/card-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { useDisplayTimezone } from "@/components/timezone-context";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import {
  API_BASE,
  type AiEntityCard,
  type CounterpartyOut,
  type ItemOut,
} from "@/lib/api";
import {
  loadAiChatCounterparties,
  loadAiChatItems,
} from "@/lib/ai-chat-card-data";
import { cachedRequest } from "@/lib/request-cache";
import { TYPE_ICON_BY_CODE } from "@/lib/asset-icons";
import { ACTIVE_TEXT_DARK, ACCENT, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { assetIconPath } from "@/lib/image-paths";
import { formatAmount, getItemPhotoUrl } from "@/lib/item-utils";
import { formatInstantDateTimeFriendly } from "@/lib/timezone";

export type ActualizationCheckpoint = {
  checkpoint_at: string;
  stated_balance_cents: number;
};

export type ActualizationItem = {
  id: number;
  name: string;
  type_code: string;
  card_kind: string | null;
  currency_code: string;
  counterparty_id: number | null;
  checkpoint: ActualizationCheckpoint | null;
};

export type ActualizationPayload = {
  today: ActualizationItem[];
  overdue: ActualizationItem[];
};

function asItem(value: unknown): ActualizationItem | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "number" ? row.id : Number(row.id);
  if (!Number.isFinite(id) || id <= 0 || typeof row.name !== "string") return null;
  const checkpointRaw = row.checkpoint;
  let checkpoint: ActualizationCheckpoint | null = null;
  if (checkpointRaw && typeof checkpointRaw === "object") {
    const cp = checkpointRaw as Record<string, unknown>;
    const cents =
      typeof cp.stated_balance_cents === "number"
        ? cp.stated_balance_cents
        : Number(cp.stated_balance_cents);
    if (typeof cp.checkpoint_at === "string" && Number.isFinite(cents)) {
      checkpoint = { checkpoint_at: cp.checkpoint_at, stated_balance_cents: cents };
    }
  }
  return {
    id,
    name: row.name,
    type_code: typeof row.type_code === "string" ? row.type_code : "",
    card_kind: typeof row.card_kind === "string" ? row.card_kind : null,
    currency_code: typeof row.currency_code === "string" ? row.currency_code : "RUB",
    counterparty_id:
      typeof row.counterparty_id === "number" ? row.counterparty_id : null,
    checkpoint,
  };
}

export function actualizationPayload(
  cards: AiEntityCard[] | undefined
): ActualizationPayload | null {
  const card = cards?.find((entry) => entry.kind === "actualization");
  if (!card?.payload) return null;
  const today = Array.isArray(card.payload.today)
    ? card.payload.today.map(asItem).filter((item): item is ActualizationItem => item != null)
    : [];
  const overdue = Array.isArray(card.payload.overdue)
    ? card.payload.overdue.map(asItem).filter((item): item is ActualizationItem => item != null)
    : [];
  if (!today.length && !overdue.length) return null;
  return { today, overdue };
}

function ActualizationAssetIcon({
  item,
  live,
  counterparty,
}: {
  item: ActualizationItem;
  live: ItemOut | undefined;
  counterparty: CounterpartyOut | null;
}) {
  const photoUrl = getItemPhotoUrl(live ?? null, API_BASE);
  const iconPath = assetIconPath(item.type_code, "png", item.card_kind);
  const TypeIcon = TYPE_ICON_BY_CODE[item.type_code];
  const {
    currentSrc: counterpartySrc,
    onError: onCounterpartyError,
    showFallbackIcon,
  } = useCounterpartyImage(photoUrl ? null : counterparty, API_BASE);
  const CounterpartyFallback =
    counterparty?.entity_type === "PERSON" ? User : Building2;

  if (photoUrl) {
    return (
      <CardIcon src={photoUrl} alt="" size={36} shadow={false} objectFit="cover" />
    );
  }
  if (counterparty && counterpartySrc && !showFallbackIcon) {
    return (
      <CardIcon
        src={counterpartySrc}
        alt=""
        fallbackIcon={CounterpartyFallback}
        size={36}
        shadow={false}
        objectFit="contain"
        fallbackIconColor={PLACEHOLDER_COLOR_DARK}
        onError={onCounterpartyError}
      />
    );
  }
  return (
    <CardIcon
      src={iconPath}
      alt=""
      fallbackIcon={TypeIcon}
      size={36}
      shadow={false}
      objectFit="contain"
      fallbackIconColor={ACCENT}
    />
  );
}

function ActualizationRow({
  item,
  live,
  counterparty,
  timezone,
}: {
  item: ActualizationItem;
  live: ItemOut | undefined;
  counterparty: CounterpartyOut | null;
  timezone: string;
}) {
  return (
    <Link
      href={`/assets/${item.id}`}
      className="flex min-w-0 items-center gap-2.5 rounded-[9px] py-1"
    >
      <ActualizationAssetIcon item={item} live={live} counterparty={counterparty} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base" style={{ color: ACTIVE_TEXT_DARK }}>
          {item.name}
        </span>
        {item.checkpoint ? (
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm">
            <CurrencyChip code={item.currency_code} className="shrink-0" />
            <span className="tabular-nums" style={{ color: ACTIVE_TEXT_DARK }}>
              {formatAmount(item.checkpoint.stated_balance_cents)}
            </span>
            <span style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {formatInstantDateTimeFriendly(item.checkpoint.checkpoint_at, timezone)}
            </span>
          </span>
        ) : (
          <span className="mt-0.5 block text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
            Контрольной точки нет
          </span>
        )}
      </span>
    </Link>
  );
}

function ActualizationBlock({
  title,
  items,
  itemsById,
  counterpartiesById,
  timezone,
}: {
  title: string;
  items: ActualizationItem[];
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  timezone: string;
}) {
  if (!items.length) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        {title}
      </p>
      <div className="flex flex-col gap-1">
        {items.map((item) => {
          const live = itemsById.get(item.id);
          const counterpartyId = live?.counterparty_id ?? item.counterparty_id;
          return (
            <ActualizationRow
              key={item.id}
              item={item}
              live={live}
              counterparty={
                counterpartyId != null
                  ? counterpartiesById.get(counterpartyId) ?? null
                  : null
              }
              timezone={timezone}
            />
          );
        })}
      </div>
    </div>
  );
}

type ActualizationCache = {
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
};

const actualizationCache = new Map<string, ActualizationCache>();

function getActualizationData(idsKey: string): Promise<ActualizationCache> {
  return cachedRequest(
    `ai-chat:actualization:${idsKey}`,
    async () => {
      const [items, counterparties] = await Promise.all([
        loadAiChatItems(),
        loadAiChatCounterparties(),
      ]);
      return {
        itemsById: new Map(items.map((item) => [item.id, item])),
        counterpartiesById: new Map(counterparties.map((row) => [row.id, row])),
      };
    },
    10_000
  );
}

/** Прогревает данные списка актуализации до показа ленты. */
export async function preloadAiChatActualization(payload: ActualizationPayload) {
  const idsKey = [...payload.today, ...payload.overdue]
    .map((item) => item.id)
    .sort((a, b) => a - b)
    .join(",");
  if (actualizationCache.has(idsKey)) return;
  try {
    actualizationCache.set(idsKey, await getActualizationData(idsKey));
  } catch {
    /* ошибки игнорируем */
  }
}

export function AiChatActualizationList({ payload }: { payload: ActualizationPayload }) {
  const { timezone } = useDisplayTimezone();
  const idsKey = useMemo(
    () =>
      [...payload.today, ...payload.overdue]
        .map((item) => item.id)
        .sort((a, b) => a - b)
        .join(","),
    [payload]
  );
  const [itemsById, setItemsById] = useState<Map<number, ItemOut>>(
    () => actualizationCache.get(idsKey)?.itemsById ?? new Map()
  );
  const [counterpartiesById, setCounterpartiesById] = useState<
    Map<number, CounterpartyOut>
  >(() => actualizationCache.get(idsKey)?.counterpartiesById ?? new Map());
  useEffect(() => {
    const apply = (next: ActualizationCache) => {
      setItemsById(next.itemsById);
      setCounterpartiesById(next.counterpartiesById);
    };
    const cached = actualizationCache.get(idsKey);
    if (cached) {
      apply(cached);
      return;
    }
    let cancelled = false;
    void getActualizationData(idsKey)
      .then((next) => {
        if (cancelled) return;
        actualizationCache.set(idsKey, next);
        apply(next);
      })
      .catch(() => {
        // Иконка типа остаётся запасным вариантом, если карточки не загрузились.
      });
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  return (
    <div className="space-y-3">
      <ActualizationBlock
        title="Актуализировать сегодня"
        items={payload.today}
        itemsById={itemsById}
        counterpartiesById={counterpartiesById}
        timezone={timezone}
      />
      <ActualizationBlock
        title="Просрочено"
        items={payload.overdue}
        itemsById={itemsById}
        counterpartiesById={counterpartiesById}
        timezone={timezone}
      />
    </div>
  );
}
