"use client";

import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Plus, Users } from "lucide-react";

import { ConfirmModal } from "@/components/confirm-modal";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { FormModal } from "@/components/form-modal";
import { ChipsInput } from "@/components/ui/chips-input";
import {
  API_BASE,
  CounterpartyOut,
  createCounterparty,
  deleteCounterparty,
  fetchCounterparties,
  fetchCounterpartiesPage,
  findCounterpartyLogo,
  updateCounterparty,
  updateCounterpartySynonyms,
  uploadCounterpartyLogo,
  uploadCounterpartyPhoto,
} from "@/lib/api";
import { resolveApiImageUrlToBase } from "@/lib/api-image-url";
import { useOnboarding } from "@/components/onboarding-context";
import { CounterpartyCard } from "@/components/counterparty-card";
import { CounterpartyMobileCard } from "@/components/counterparty-mobile-card";
import { CounterpartyFormFields } from "@/components/counterparty-form-fields";
import { CounterpartiesMobileFiltersForm } from "@/components/counterparties-mobile-filters-form";
import { FilterResetButton } from "@/components/filter-reset-button";
import { SimpleMobileFilterBar } from "@/components/simple-mobile-filter-bar";
import { MobileAddCounterpartyWizard } from "@/components/mobile-add-counterparty-wizard";
import { MobileProfileHeader } from "@/components/mobile-profile-header";
import { QuickFilterChip } from "@/components/quick-filter-chip";
import { usePageFiltersReset } from "@/hooks/use-page-filters-reset";
import { useCounterpartyImageField } from "@/hooks/use-counterparty-image-field";
import { loadPageFilters, savePageFilters } from "@/lib/page-filters-persistence";
import { useSidebar } from "@/components/ui/sidebar-context";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { cn } from "@/lib/utils";
import { ACCENT, ACTIVE_TEXT_DARK, PLACEHOLDER_COLOR_DARK } from "@/lib/colors";
import { EmptyState } from "@/components/empty-state";
import { buildCounterpartyDisplayName } from "@/lib/counterparty-utils";
import {
  COUNTERPARTY_MAX_SYNONYMS,
  COUNTERPARTY_MAX_SYNONYM_LENGTH,
  buildCounterpartyPayload,
  counterpartyToFormState,
  describeCounterpartySaveError,
  emptyCounterpartyFormState,
  normalizeCounterpartySynonyms,
  validateCounterpartyForm,
  type CounterpartyFormState,
} from "@/lib/counterparty-form";

const COUNTERPARTIES_FILTERS_KEY = "finatik.counterparties.filters";
const COUNTERPARTIES_FILTERS_VERSION = 3;
/** По умолчанию — и добавленные пользователем, и системные. */
const DEFAULT_SOURCE_FILTER = ["added", "default"] as const;

function isDefaultSourceFilter(source: Set<string>) {
  return (
    source.size === DEFAULT_SOURCE_FILTER.length &&
    DEFAULT_SOURCE_FILTER.every((value) => source.has(value))
  );
}

type PersistedCounterpartiesFilters = {
  v: number;
  name: string;
  source: string[];
  active: boolean;
  deleted: boolean;
  legal: boolean;
  person: boolean;
  banks: boolean;
};

function resolveImageUrl(url: string | null | undefined) {
  return url ? resolveApiImageUrlToBase(url, API_BASE) : null;
}

export default function CounterpartiesPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeStep, isWizardOpen } = useOnboarding();

  const [counterparties, setCounterparties] = useState<CounterpartyOut[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [readyCardCount, setReadyCardCount] = useState(0);
  const readyCardSetRef = useRef<Set<number>>(new Set());
  useEffect(() => setMounted(true), []);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editing, setEditing] = useState<CounterpartyOut | null>(null);
  const [findLogoBusy, setFindLogoBusy] = useState(false);

  const [synonymsTarget, setSynonymsTarget] = useState<CounterpartyOut | null>(null);
  const [isSynonymsDialogOpen, setIsSynonymsDialogOpen] = useState(false);
  const [defaultSynonyms, setDefaultSynonyms] = useState<string[]>([]);
  const [synonymsFormError, setSynonymsFormError] = useState<string | null>(null);
  const [isSynonymsSubmitting, setIsSynonymsSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CounterpartyOut | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [formState, setFormState] = useState<CounterpartyFormState>(
    emptyCounterpartyFormState
  );
  const logo = useCounterpartyImageField("logo");
  const photo = useCounterpartyImageField("photo");
  const { reset: resetLogo, setBase: setLogoBase } = logo;
  const { reset: resetPhoto } = photo;
  const patchFormState = useCallback(
    (patch: Partial<CounterpartyFormState>) =>
      setFormState((prev) => ({ ...prev, ...patch })),
    []
  );

  const [nameFilter, setNameFilter] = useState("");
  const [onlyBanks, setOnlyBanks] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<Set<string>>(
    () => new Set(DEFAULT_SOURCE_FILTER)
  );
  const [showLegalEntities, setShowLegalEntities] = useState(true);
  const [showPersonEntities, setShowPersonEntities] = useState(true);
  const [showActiveStatus, setShowActiveStatus] = useState(true);
  const [showDeletedStatus, setShowDeletedStatus] = useState(false);
  const [filtersHydrated, setFiltersHydrated] = useState(false);
  const onboardingAppliedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isWizardOpen) {
      onboardingAppliedRef.current = null;
    }
  }, [isWizardOpen]);

  const counterpartyQueryParams = useMemo(() => {
    const entityTypes: ("LEGAL" | "PERSON")[] = [];
    if (showLegalEntities) entityTypes.push("LEGAL");
    if (showPersonEntities) entityTypes.push("PERSON");
    return {
      include_deleted: showDeletedStatus,
      deleted_only: !showActiveStatus && showDeletedStatus,
      source:
        sourceFilter.size > 0
          ? (Array.from(sourceFilter) as ("added" | "default")[])
          : undefined,
      entity_type: entityTypes.length === 2 || entityTypes.length === 0 ? undefined : entityTypes,
      status_active: showActiveStatus,
      status_deleted: showDeletedStatus,
      is_bank: onlyBanks ? true : undefined,
      name_query: nameFilter.trim() || undefined,
    };
  }, [
    sourceFilter,
    showLegalEntities,
    showPersonEntities,
    showActiveStatus,
    showDeletedStatus,
    onlyBanks,
    nameFilter,
  ]);

  // Фильтр по имени применяется на бэкенде (name_query); список уже отфильтрован
  const filteredCounterparties = counterparties;

  useEffect(() => {
    const currentIds = new Set(filteredCounterparties.map((c) => c.id));
    readyCardSetRef.current.forEach((id) => {
      if (!currentIds.has(id)) readyCardSetRef.current.delete(id);
    });
    if (filteredCounterparties.length === 0) {
      readyCardSetRef.current.clear();
      setReadyCardCount(0);
    }
  }, [filteredCounterparties.map((c) => c.id).join(",")]);

  const { isCollapsed, filtersSlotId, isDesktop, setMobileFiltersOpen } = useSidebar();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  // Мобильные карточки не отслеживают загрузку картинок — ждать нечего.
  const contentVisible =
    !loading &&
    (!isDesktop ||
      filteredCounterparties.length === 0 ||
      readyCardCount >= filteredCounterparties.length);

  // Открыть форму создания при переходе с чека с ИНН: ИНН добавляется как синоним
  useEffect(() => {
    const create = searchParams.get("create");
    const innFromUrl = searchParams.get("inn")?.trim();
    if (create !== "1") return;
    if (innFromUrl) {
      setFormState({
        ...emptyCounterpartyFormState(),
        entityType: "LEGAL",
        synonyms: [innFromUrl],
      });
      setEditing(null);
      setIsDialogOpen(true);
    }
  }, [searchParams]);

  // Deep-link из AI-чата: /counterparties?id=123 → карточка/редактирование
  const deepLinkIdHandledRef = useRef<number | null>(null);
  useEffect(() => {
    const raw = searchParams.get("id");
    if (!raw) return;
    const id = Number(raw);
    if (!Number.isFinite(id) || id <= 0) return;
    if (deepLinkIdHandledRef.current === id) return;

    const fromLoaded = counterparties.find((c) => c.id === id);
    if (fromLoaded) {
      deepLinkIdHandledRef.current = id;
      setEditing(fromLoaded);
      setIsDialogOpen(true);
      return;
    }
    if (loading) return;

    let cancelled = false;
    (async () => {
      try {
        const all = await fetchCounterparties({ include_deleted: true });
        if (cancelled) return;
        const found = all.find((c) => c.id === id);
        if (!found) return;
        deepLinkIdHandledRef.current = id;
        setEditing(found);
        setIsDialogOpen(true);
      } catch {
        // ignore — пользователь останется на списке
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams, counterparties, loading]);

  const PAGE_SIZE = 50;

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const pageData = await fetchCounterpartiesPage({
        ...counterpartyQueryParams,
        limit: PAGE_SIZE,
      });
      setCounterparties(pageData.items);
      setNextCursor(pageData.next_cursor);
      setHasMore(pageData.has_more);
    } catch (e: unknown) {
      setError(describeCounterpartySaveError(e, "Не удалось загрузить контрагентов."));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [counterpartyQueryParams]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const pageData = await fetchCounterpartiesPage({
        ...counterpartyQueryParams,
        limit: PAGE_SIZE,
        cursor: nextCursor,
      });
      setCounterparties((prev) => [...prev, ...pageData.items]);
      setNextCursor(pageData.next_cursor);
      setHasMore(pageData.has_more);
    } catch (e: unknown) {
      setError(describeCounterpartySaveError(e, "Не удалось загрузить контрагентов."));
    } finally {
      setLoadingMore(false);
    }
  }, [counterpartyQueryParams, nextCursor, loadingMore]);

  useEffect(() => {
    if (!session || !filtersHydrated) return;
    loadAll();
  }, [session, filtersHydrated, loadAll]);

  usePullToRefresh(() => loadAll(true));

  const resetForm = useCallback(() => {
    setFormState(emptyCounterpartyFormState());
    resetLogo(null);
    resetPhoto(null);
    setFormError(null);
  }, [resetLogo, resetPhoto]);

  useEffect(() => {
    if (!isDialogOpen) return;
    if (!editing) {
      // Не сбрасывать форму, если открыли из ссылки «создать с ИНН» (распознавание чека)
      // или из онбординга (поля уже предзаполнены).
      const fromReceipt = searchParams.get("create") === "1" && searchParams.get("inn")?.trim();
      const fromOnboarding =
        isWizardOpen && onboardingAppliedRef.current === "counterparties";
      if (!fromReceipt && !fromOnboarding) resetForm();
      return;
    }

    setFormState(counterpartyToFormState(editing));
    resetLogo(resolveImageUrl(editing.logo_url));
    resetPhoto(resolveImageUrl(editing.photo_url));
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, isDialogOpen, searchParams]);

  useEffect(() => {
    if (!isWizardOpen || activeStep?.key !== "counterparties") return;
    if (onboardingAppliedRef.current === "counterparties") return;
    onboardingAppliedRef.current = "counterparties";
    setEditing(null);
    setFormState({
      ...emptyCounterpartyFormState(),
      entityType: "LEGAL",
      name: "Магазин у дома",
    });
    setIsDialogOpen(true);
  }, [activeStep?.key, isWizardOpen]);

  const handleFindLogo = async () => {
    if (!editing) return;
    setFindLogoBusy(true);
    setFormError(null);
    try {
      const updated = await findCounterpartyLogo(editing.id);
      const url = resolveImageUrl(updated.logo_url);
      setLogoBase(url ? `${url}${url.includes("?") ? "&" : "?"}v=${Date.now()}` : null);
      await loadAll(true);
    } catch (e: unknown) {
      setFormError(describeCounterpartySaveError(e, "Не удалось найти картинку."));
    } finally {
      setFindLogoBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const validationError = validateCounterpartyForm(formState);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    const payload = buildCounterpartyPayload(formState);

    setIsSubmitting(true);
    try {
      const saved = editing
        ? await updateCounterparty(editing.id, payload)
        : await createCounterparty(payload);

      let imageFailed = false;
      if (formState.entityType === "LEGAL" && logo.file) {
        try {
          await uploadCounterpartyLogo(saved.id, logo.file);
        } catch (e: unknown) {
          setFormError(
            describeCounterpartySaveError(
              e,
              "Контрагент сохранен, но логотип загрузить не удалось."
            )
          );
          imageFailed = true;
        }
      }
      if (formState.entityType === "PERSON" && photo.file) {
        try {
          await uploadCounterpartyPhoto(saved.id, photo.file);
        } catch (e: unknown) {
          setFormError(
            describeCounterpartySaveError(
              e,
              "Контрагент сохранен, но фотографию загрузить не удалось."
            )
          );
          imageFailed = true;
        }
      }

      await loadAll();
      if (!imageFailed) {
        setIsDialogOpen(false);
        setEditing(null);
      }
    } catch (e: unknown) {
      setFormError(describeCounterpartySaveError(e));
    } finally {
      setIsSubmitting(false);
    }
  };

  const openDefaultSynonymsEditor = (counterparty: CounterpartyOut) => {
    setSynonymsTarget(counterparty);
    setDefaultSynonyms(counterparty.synonyms ?? []);
    setSynonymsFormError(null);
    setIsSynonymsDialogOpen(true);
  };

  const handleSynonymsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!synonymsTarget) return;
    setSynonymsFormError(null);
    const synonymsList = normalizeCounterpartySynonyms(defaultSynonyms);
    if (synonymsList.length > COUNTERPARTY_MAX_SYNONYMS) {
      setSynonymsFormError(`Не более ${COUNTERPARTY_MAX_SYNONYMS} синонимов.`);
      return;
    }
    for (const s of synonymsList) {
      if (s.length > COUNTERPARTY_MAX_SYNONYM_LENGTH) {
        setSynonymsFormError(
          `Каждый синоним не более ${COUNTERPARTY_MAX_SYNONYM_LENGTH} символов.`
        );
        return;
      }
    }
    setIsSynonymsSubmitting(true);
    try {
      await updateCounterpartySynonyms(synonymsTarget.id, synonymsList);
      await loadAll();
      setIsSynonymsDialogOpen(false);
      setSynonymsTarget(null);
    } catch (e: unknown) {
      setSynonymsFormError(describeCounterpartySaveError(e, "Не удалось сохранить синонимы."));
    } finally {
      setIsSynonymsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteCounterparty(deleteTarget.id);
      await loadAll();
      setDeleteTarget(null);
    } catch (e: unknown) {
      setError(
        describeCounterpartySaveError(
          e,
          "Не удалось удалить контрагента. Попробуйте обновить страницу."
        )
      );
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const openCreateDialog = () => {
    setEditing(null);
    resetForm();
    setIsDialogOpen(true);
  };

  const openCounterpartyDetail = useCallback(
    (counterparty: CounterpartyOut) => {
      router.push(`/counterparties/${counterparty.id}`);
    },
    [router]
  );

  // Восстановление фильтров из sessionStorage (после монтирования — без рассинхрона SSR)
  useEffect(() => {
    const saved = loadPageFilters<PersistedCounterpartiesFilters>(
      COUNTERPARTIES_FILTERS_KEY,
      COUNTERPARTIES_FILTERS_VERSION
    );
    if (saved) {
      setNameFilter(saved.name ?? "");
      setSourceFilter(
        new Set(
          saved.source?.length ? saved.source : [...DEFAULT_SOURCE_FILTER]
        )
      );
      setShowActiveStatus(saved.active ?? true);
      setShowDeletedStatus(saved.deleted ?? false);
      setShowLegalEntities(saved.legal ?? true);
      setShowPersonEntities(saved.person ?? true);
      setOnlyBanks(saved.banks ?? false);
    }
    setFiltersHydrated(true);
  }, []);

  useEffect(() => {
    if (!filtersHydrated) return;
    const data: PersistedCounterpartiesFilters = {
      v: COUNTERPARTIES_FILTERS_VERSION,
      name: nameFilter,
      source: Array.from(sourceFilter),
      active: showActiveStatus,
      deleted: showDeletedStatus,
      legal: showLegalEntities,
      person: showPersonEntities,
      banks: onlyBanks,
    };
    savePageFilters(COUNTERPARTIES_FILTERS_KEY, data);
  }, [
    filtersHydrated,
    nameFilter,
    sourceFilter,
    showActiveStatus,
    showDeletedStatus,
    showLegalEntities,
    showPersonEntities,
    onlyBanks,
  ]);

  const hasAnyFilter = useMemo(
    () =>
      nameFilter.trim().length > 0 ||
      !isDefaultSourceFilter(sourceFilter) ||
      !showActiveStatus ||
      showDeletedStatus ||
      !showLegalEntities ||
      !showPersonEntities ||
      onlyBanks,
    [
      nameFilter,
      sourceFilter,
      showActiveStatus,
      showDeletedStatus,
      showLegalEntities,
      showPersonEntities,
      onlyBanks,
    ]
  );

  const resetAllFilters = useCallback(() => {
    setNameFilter("");
    setSourceFilter(new Set(DEFAULT_SOURCE_FILTER));
    setShowActiveStatus(true);
    setShowDeletedStatus(false);
    setShowLegalEntities(true);
    setShowPersonEntities(true);
    setOnlyBanks(false);
  }, []);

  usePageFiltersReset(hasAnyFilter ? resetAllFilters : null);

  const onlyLegalActive = showLegalEntities && !showPersonEntities;
  const onlyPersonActive = showPersonEntities && !showLegalEntities;
  const onlyMineActive =
    sourceFilter.size === 1 && sourceFilter.has("added");

  // Быстрый чип: включает только выбранный тип; повторное нажатие возвращает оба типа
  const toggleOnlyEntityType = useCallback(
    (kind: "LEGAL" | "PERSON") => {
      const isOnly = kind === "LEGAL" ? onlyLegalActive : onlyPersonActive;
      setShowLegalEntities(isOnly ? true : kind === "LEGAL");
      setShowPersonEntities(isOnly ? true : kind === "PERSON");
    },
    [onlyLegalActive, onlyPersonActive]
  );

  const toggleOnlyMine = useCallback(() => {
    setSourceFilter(
      onlyMineActive ? new Set(DEFAULT_SOURCE_FILTER) : new Set(["added"])
    );
  }, [onlyMineActive]);

  const canFindLogo = Boolean(editing && editing.owner_user_id && !editing.deleted_at);

  return (
    <main className={cn("min-h-0 pb-2 md:min-h-screen md:pb-8", isCollapsed ? "pl-0" : "pl-0")}>
      {error && <div className="mb-4 text-sm text-red-600">{error}</div>}

      <MobileAddCounterpartyWizard
        open={isDialogOpen && !isDesktop && !editing}
        onClose={() => {
          setIsDialogOpen(false);
          setFormError(null);
          if (searchParams.get("create") === "1") {
            router.replace("/counterparties", { scroll: false });
          }
        }}
        initialEntityType={
          formState.name.trim() || formState.synonyms.length > 0
            ? formState.entityType
            : undefined
        }
        initialName={formState.name}
        initialSynonyms={formState.synonyms}
        initialIsBank={formState.isBank}
        onSuccess={async (created) => {
          setIsDialogOpen(false);
          if (searchParams.get("create") === "1") {
            router.replace(`/counterparties/${created.id}`, { scroll: false });
            return;
          }
          await loadAll(true);
          router.push(`/counterparties/${created.id}`);
        }}
      />

      <FormModal
        open={isDialogOpen && (isDesktop || Boolean(editing))}
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) {
            setEditing(null);
            setFormError(null);
            if (searchParams.get("create") === "1" && searchParams.get("inn")) {
              router.replace("/counterparties", { scroll: false });
            }
          }
        }}
        title={editing ? "Изменить контрагента" : "Добавить контрагента"}
        icon={<Users className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} />}
        formError={formError}
        onSubmit={handleSubmit}
        onCancel={() => {
          setIsDialogOpen(false);
          setEditing(null);
          setFormError(null);
        }}
        submitLabel={
          isSubmitting
            ? editing
              ? "Сохраняем..."
              : "Добавляем..."
            : editing
              ? "Сохранить"
              : "Добавить"
        }
        loading={isSubmitting}
        size="medium"
      >
        <CounterpartyFormFields
          state={formState}
          onChange={patchFormState}
          logo={logo}
          photo={photo}
          lockEntityType={Boolean(editing)}
          onFindLogo={canFindLogo ? () => void handleFindLogo() : undefined}
          findLogoBusy={findLogoBusy}
          disabled={isSubmitting}
        />
      </FormModal>

      <FormModal
        open={isSynonymsDialogOpen}
        onOpenChange={(open) => {
          setIsSynonymsDialogOpen(open);
          if (!open) {
            setSynonymsTarget(null);
            setSynonymsFormError(null);
            setDefaultUserSynonyms([]);
          }
        }}
        title="Синонимы контрагента"
        icon={<Users className="w-8 h-8" style={{ color: ACTIVE_TEXT_DARK }} />}
        formError={synonymsFormError}
        onSubmit={handleSynonymsSubmit}
        onCancel={() => {
          setIsSynonymsDialogOpen(false);
          setSynonymsTarget(null);
          setSynonymsFormError(null);
        }}
        submitLabel={isSynonymsSubmitting ? "Сохраняем..." : "Сохранить"}
        loading={isSynonymsSubmitting}
        size="medium"
      >
        <div className="grid gap-4">
          {synonymsTarget && (
            <div className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {buildCounterpartyDisplayName(synonymsTarget)}
              <span className="block mt-1">
                Синонимы действуют только у вас — общий справочник не меняется.
              </span>
            </div>
          )}
          <ChipsInput
            label="Синонимы"
            labelHint="Эти названия используются только у вас при импорте банковских выписок."
            value={defaultSynonyms}
            onChange={setDefaultSynonyms}
            placeholder="Введите синоним и нажмите Enter"
            maxItems={COUNTERPARTY_MAX_SYNONYMS}
            maxLengthPerItem={COUNTERPARTY_MAX_SYNONYM_LENGTH}
          />
        </div>
      </FormModal>

      {mounted && typeof document !== "undefined" && (() => {
        const el = document.getElementById(filtersSlotId);
        return el ? createPortal(
          <div className="flex min-h-0 flex-col gap-3">
            {isDesktop && hasAnyFilter ? (
              <FilterResetButton onClick={resetAllFilters} />
            ) : null}
            <CounterpartiesMobileFiltersForm
              nameFilter={nameFilter}
              setNameFilter={setNameFilter}
              sourceFilter={sourceFilter}
              setSourceFilter={setSourceFilter}
              showActiveStatus={showActiveStatus}
              setShowActiveStatus={setShowActiveStatus}
              showDeletedStatus={showDeletedStatus}
              setShowDeletedStatus={setShowDeletedStatus}
              showLegalEntities={showLegalEntities}
              setShowLegalEntities={setShowLegalEntities}
              showPersonEntities={showPersonEntities}
              setShowPersonEntities={setShowPersonEntities}
              onlyBanks={onlyBanks}
              setOnlyBanks={setOnlyBanks}
            />
          </div>,
          el
        ) : null;
      })()}

      <div className="flex-1 min-w-0">
        <div
          className="mx-auto w-full max-w-[900px] xl:max-w-[1350px]"
          style={{ paddingTop: isDesktop ? "30px" : 0 }}
        >
          {!isDesktop ? (
            <MobileProfileHeader
              searchOpen={mobileSearchOpen}
              onToggleSearch={() => {
                setMobileSearchOpen((open) => {
                  if (open) setNameFilter("");
                  return !open;
                });
              }}
              searchValue={nameFilter}
              onSearchChange={setNameFilter}
              searchAriaLabel="Поиск контрагентов"
              onAdd={openCreateDialog}
              addAriaLabel="Добавить контрагента"
            />
          ) : null}
          <SimpleMobileFilterBar
            filtersActive={hasAnyFilter}
            onOpenFilters={() => setMobileFiltersOpen(true)}
          >
            <QuickFilterChip
              label="Организации"
              active={onlyLegalActive}
              onClick={() => toggleOnlyEntityType("LEGAL")}
            />
            <QuickFilterChip
              label="Частные лица"
              active={onlyPersonActive}
              onClick={() => toggleOnlyEntityType("PERSON")}
            />
            <QuickFilterChip
              label="Мои"
              active={onlyMineActive}
              onClick={toggleOnlyMine}
            />
          </SimpleMobileFilterBar>
          {isDesktop ? (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Button
                className="rounded-[9px] border-0 flex items-center justify-center transition-colors hover:opacity-90 text-sm font-normal"
                style={{ backgroundColor: ACCENT }}
                onClick={openCreateDialog}
              >
                <Plus className="h-5 w-5 mr-2" style={{ color: "white", opacity: 0.85 }} />
                <span style={{ color: "white", opacity: 0.85 }}>Добавить</span>
              </Button>
            </div>
          ) : null}
          {filteredCounterparties.length === 0 && !loading ? (
            <div className={cn(!isDesktop && "mt-8")}>
              <EmptyState />
            </div>
          ) : (
            <>
              <div
                className={cn(
                  isDesktop
                    ? "columns-1 md:columns-2 @[1400px]:columns-3 gap-4"
                    : "mt-8 flex flex-col gap-3"
                )}
                style={{
                  opacity: contentVisible ? 1 : 0,
                  transition: "opacity 0.3s ease-in-out",
                }}
              >
                {filteredCounterparties.map((item) =>
                  isDesktop ? (
                    <div
                      key={item.id}
                      style={{
                        breakInside: "avoid",
                        marginBottom: "1rem",
                      }}
                    >
                      <CounterpartyCard
                        counterparty={item}
                        onNavigate={openCounterpartyDetail}
                        onEdit={(c) => {
                          setEditing(c);
                          setIsDialogOpen(true);
                        }}
                        onEditSynonyms={openDefaultSynonymsEditor}
                        onDelete={(c) => setDeleteTarget(c)}
                        onReady={() => {
                          if (!readyCardSetRef.current.has(item.id)) {
                            readyCardSetRef.current.add(item.id);
                            setReadyCardCount((prev) => prev + 1);
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <CounterpartyMobileCard
                      key={item.id}
                      counterparty={item}
                      onNavigate={openCounterpartyDetail}
                    />
                  )
                )}
              </div>
              {hasMore && (
                <div className="flex justify-center pt-2">
                  <IconButton
                    type="button"
                    aria-label={loadingMore ? "Загрузка..." : "Загрузить ещё"}
                    onClick={loadMore}
                    disabled={loadingMore || loading}
                  >
                    <ChevronDown className="h-4 w-4" />
                  </IconButton>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmModal
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Удалить контрагента?"
        description="Контрагент будет перемещен в раздел удаленных."
        confirmLabel="Удалить"
        variant="destructive"
        loading={isDeleting}
        onConfirm={handleDelete}
      />
    </main>
  );
}
