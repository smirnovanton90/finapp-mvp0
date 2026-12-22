/**
 * Поиск категории по точному совпадению названия или синонима.
 */

import type { CategoryNode } from "@/lib/categories";

/** Нормализация для точного совпадения (trim + toLowerCase). */
export function normalizeExactKey(s: string): string {
  return (s ?? "").trim().toLowerCase();
}

/**
 * Ищет категорию по точному совпадению (нормализованному) строки
 * с именем категории или любым из её синонимов. Обход по всему дереву.
 */
export function findCategoryIdByExactNameOrSynonym(
  name: string,
  categoryNodes: CategoryNode[]
): number | null {
  const key = normalizeExactKey(name);
  if (!key) return null;
  const walk = (nodes: CategoryNode[]): number | null => {
    for (const node of nodes) {
      if (node.name && normalizeExactKey(node.name) === key) return node.id;
      const syns = node.synonyms ?? [];
      for (const s of syns) {
        const t = (s ?? "").trim();
        if (t && normalizeExactKey(t) === key) return node.id;
      }
      if (node.children?.length) {
        const found = walk(node.children);
        if (found != null) return found;
      }
    }
    return null;
  };
  return walk(categoryNodes);
}
