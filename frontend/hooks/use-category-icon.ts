import { useState, useMemo, useCallback, useEffect } from "react";
import {
  CATEGORY_ICON_FALLBACK,
  resolveCategory3dImageName,
} from "@/lib/category-icons";
import { resolveApiImageUrl } from "@/lib/api-image-url";
import { categoryIconPath } from "@/lib/image-paths";

type CategoryLookup = {
  idToPath: Map<number, string[]>;
  idToIcon: Map<number, string | null>;
  idToPhotoUrl?: Map<number, string | null>;
  idToPhotoUpdatedAt?: Map<number, string | null>;
  pathToId: Map<string, number>;
};

type CategoryIcon = React.ComponentType<{
  className?: string;
  strokeWidth?: number;
  style?: React.CSSProperties;
}>;

/**
 * Хук для получения 3D-иконки категории (PNG) с generic fallback при отсутствии/404.
 */
export function useCategoryIcon(
  categoryId: number | null,
  categoryLookup: CategoryLookup
): {
  categoryIcon3dPath: string | null;
  CategoryIcon: CategoryIcon;
  setCategoryIconFormat: (format: "png" | null) => void;
} {
  const categoryPath = useMemo(() => {
    if (!categoryId) return null;
    return categoryLookup.idToPath.get(categoryId) ?? null;
  }, [categoryId, categoryLookup.idToPath]);

  const storedIconName = useMemo(() => {
    if (!categoryId) return null;
    return categoryLookup.idToIcon.get(categoryId) ?? null;
  }, [categoryId, categoryLookup.idToIcon]);

  // Явный icon_name (3D из набора) или имя по пути дефолтной категории.
  const categoryImageName = useMemo(
    () => resolveCategory3dImageName(storedIconName, categoryPath),
    [storedIconName, categoryPath]
  );

  const [categoryIconFormat, setCategoryIconFormat] = useState<"png" | null>(
    categoryImageName ? "png" : null
  );

  useEffect(() => {
    setCategoryIconFormat(categoryImageName ? "png" : null);
  }, [categoryId, categoryImageName]);

  const categoryIcon3dPath = useMemo(() => {
    return categoryIconPath(categoryImageName ?? "", categoryIconFormat);
  }, [categoryImageName, categoryIconFormat]);

  return {
    categoryIcon3dPath,
    CategoryIcon: CATEGORY_ICON_FALLBACK,
    setCategoryIconFormat,
  };
}

/**
 * Каскад отображения: загруженное фото → 3D PNG → generic fallback.
 */
export function useCategoryImage(
  categoryId: number | null,
  categoryLookup: CategoryLookup,
  apiBase: string
): {
  imageSrc: string | null;
  onError: () => void;
  showFallbackIcon: boolean;
  CategoryIcon: CategoryIcon;
  setCategoryIconFormat: (format: "png" | null) => void;
} {
  const {
    categoryIcon3dPath,
    CategoryIcon,
    setCategoryIconFormat,
  } = useCategoryIcon(categoryId, categoryLookup);

  const candidates = useMemo(() => {
    const list: string[] = [];
    const photoUrl = categoryLookup.idToPhotoUrl?.get(categoryId ?? 0);
    const photoUpdatedAt = categoryLookup.idToPhotoUpdatedAt?.get(categoryId ?? 0) ?? null;
    const resolved = resolveApiImageUrl(photoUrl ?? null, apiBase);
    if (resolved) {
      const withCacheBust = photoUpdatedAt
        ? `${resolved}?t=${new Date(photoUpdatedAt).getTime()}`
        : resolved;
      list.push(withCacheBust);
    }
    if (categoryIcon3dPath) list.push(categoryIcon3dPath);
    return list;
  }, [categoryId, categoryLookup.idToPhotoUrl, categoryLookup.idToPhotoUpdatedAt, categoryIcon3dPath, apiBase]);

  const [candidateIndex, setCandidateIndex] = useState(0);
  const imageSrc =
    candidateIndex < candidates.length ? candidates[candidateIndex] : null;
  const showFallbackIcon = candidateIndex >= candidates.length;

  const onError = useCallback(() => {
    setCandidateIndex((prev) => Math.min(prev + 1, candidates.length));
    if (candidateIndex === 0 && candidates.length > 1) setCategoryIconFormat(null);
  }, [candidates.length, candidateIndex, setCategoryIconFormat]);

  useEffect(() => {
    setCandidateIndex(0);
  }, [categoryId]);

  return {
    imageSrc,
    onError,
    showFallbackIcon,
    CategoryIcon,
    setCategoryIconFormat,
  };
}
