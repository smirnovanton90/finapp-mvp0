"use client";

import { memo } from "react";
import { ArrowLeftRight } from "lucide-react";

import { AssetItemIcon } from "@/components/asset-item-icon";
import { CategoryIconImage } from "@/components/category-icon-image";
import { CounterpartyIconImage } from "@/components/counterparty-icon-image";
import type { CounterpartyOut, ItemOut } from "@/lib/api";
import type { CategoryLookup } from "@/lib/categories";
import { parseAiChatEntityRef } from "@/lib/ai-chat-entity-ref";
import { ACCENT } from "@/lib/colors";

export type AiChatEntityCatalog = {
  itemsById: Map<number, ItemOut>;
  counterpartiesById: Map<number, CounterpartyOut>;
  categoryLookup: CategoryLookup;
  apiBase: string;
};

const ICON_SIZE = 16;

/** Inline entity icon for AI chat (memo — не мигать при вводе в композер). */
export const AiChatEntityIcon = memo(function AiChatEntityIcon({
  href,
  catalog,
}: {
  href: string;
  catalog: AiChatEntityCatalog | null | undefined;
}) {
  if (!catalog) return null;
  const ref = parseAiChatEntityRef(href);
  if (!ref) return null;

  if (ref.kind === "asset") {
    const item = catalog.itemsById.get(ref.id);
    if (!item) return null;
    const counterparty = item.counterparty_id
      ? catalog.counterpartiesById.get(item.counterparty_id) ?? null
      : null;
    return (
      <AssetItemIcon
        item={item}
        counterparty={counterparty}
        apiBase={catalog.apiBase}
        size={ICON_SIZE}
        className="shrink-0"
        fallbackIconColor={ACCENT}
      />
    );
  }

  if (ref.kind === "counterparty") {
    const counterparty = catalog.counterpartiesById.get(ref.id) ?? null;
    if (!counterparty) return null;
    return (
      <CounterpartyIconImage
        counterparty={counterparty}
        apiBase={catalog.apiBase}
        size={ICON_SIZE}
        className="shrink-0"
        fallbackIconColor={ACCENT}
      />
    );
  }

  if (ref.kind === "category") {
    if (!catalog.categoryLookup.idToPath.has(ref.id)) return null;
    return (
      <CategoryIconImage
        categoryId={ref.id}
        categoryLookup={catalog.categoryLookup}
        apiBase={catalog.apiBase}
        size={ICON_SIZE}
        className="shrink-0"
        fallbackIconColor={ACCENT}
      />
    );
  }

  if (ref.kind === "transaction" || ref.kind === "transactions") {
    return (
      <ArrowLeftRight
        className="size-4 shrink-0"
        strokeWidth={1.75}
        style={{ color: ACCENT }}
      />
    );
  }

  return null;
});
