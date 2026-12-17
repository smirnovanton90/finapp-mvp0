"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Building2, ChevronRight, ImageIcon, User } from "lucide-react";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { CardIcon } from "@/components/card-icon";
import { CounterpartyBankBadge } from "@/components/counterparty-bank-badge";
import { DetailActionsBar, type DetailAction } from "@/components/detail-actions-bar";
import { MobileCounterpartyEditScreen } from "@/components/mobile-counterparty-edit-screen";
import { MobileCounterpartyFieldEditor } from "@/components/mobile-counterparty-field-editor";
import type { CounterpartyFieldId } from "@/components/mobile-counterparty-fields";
import { TappableField } from "@/components/mobile-tappable-field";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import { SynonymChipsRow } from "@/components/synonym-chip";
import { IconButton } from "@/components/ui/icon-button";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useCounterpartyImage } from "@/hooks/use-counterparty-image";
import {
  API_BASE,
  deleteCounterparty,
  fetchCounterparty,
  findCounterpartyLogo,
  type CounterpartyOut,
  type EntitySource,
} from "@/lib/api";
import { resolveApiImageUrlToBase } from "@/lib/api-image-url";
import {
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  COUNTERPARTY_SYNONYMS_HINT,
  describeCounterpartySaveError,
} from "@/lib/counterparty-form";
import {
  buildCounterpartyDisplayName,
  getCounterpartyTypeLabel,
} from "@/lib/counterparty-utils";
import {
  detailBodyClass,
  detailHeaderContentClass,
  detailHeaderGradientClass,
  detailHeaderGradientStyle,
  detailHeaderPaddingTop,
  detailHeaderShellClass,
  detailPageMainClass,
} from "@/lib/detail-header-layout";
import {
  TX_DETAIL_HEADER_GRADIENT_TRANSFER,
  headerGradientWithoutBlackBase,
} from "@/lib/gradients";
import {
  addIconPath,
  deleteIconPath,
  editIconPath,
  transactionsNavIconPath,
} from "@/lib/image-paths";
import { cn } from "@/lib/utils";

const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";

const SOURCE_LABELS: Record<EntitySource, string> = {
  MANUAL: "создано вручную",
  AI: "создано ИИ",
  IMPORTED: "импортировано",
};

function heroDateTimeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const dayMonth = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const time = date.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dayMonth}, ${time}`;
}

function resolveImageUrl(url: string | null | undefined) {
  return url ? resolveApiImageUrlToBase(url, API_BASE) : null;
}

export default function CounterpartyDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { isDesktop: viewportIsDesktop } = useSidebar();
  /** Карточка контрагента: на desktop тот же UI, что на mobile. */
  const isDesktop = false;
  const counterpartyId = Number(params?.id);

  const [counterparty, setCounterparty] = useState<CounterpartyOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [findLogoBusy, setFindLogoBusy] = useState(false);
  const [editScreenOpen, setEditScreenOpen] = useState(false);
  const [editingField, setEditingField] = useState<CounterpartyFieldId | null>(null);
  const [imageVersion, setImageVersion] = useState(0);
  const [heroPhotoFailed, setHeroPhotoFailed] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!Number.isFinite(counterpartyId)) {
        setError("Контрагент не найден");
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      setError(null);
      try {
        setCounterparty(await fetchCounterparty(counterpartyId));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Не удалось загрузить контрагента");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [counterpartyId]
  );

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(() => load(true));

  const isDeleted = Boolean(counterparty?.deleted_at);
  const isOwn = Boolean(counterparty?.owner_user_id);
  const isLegal = counterparty?.entity_type === "LEGAL";
  const canEdit = isOwn && !isDeleted;
  const canEditSynonymsOnly = !isOwn && !isDeleted;
  const canFindLogo = canEdit && isLegal;

  // Картинка героя: с учётом версии, чтобы сразу показать найденный логотип/фото.
  const heroCounterparty = useMemo(
    () =>
      counterparty
        ? {
            ...counterparty,
            logo_url: counterparty.logo_url
              ? `${counterparty.logo_url}${counterparty.logo_url.includes("?") ? "&" : "?"}v=${imageVersion}`
              : null,
            photo_url: counterparty.photo_url
              ? `${counterparty.photo_url}${counterparty.photo_url.includes("?") ? "&" : "?"}v=${imageVersion}`
              : null,
          }
        : null,
    [counterparty, imageVersion]
  );
  const { currentSrc, onError: onImageError, showFallbackIcon } = useCounterpartyImage(
    heroCounterparty,
    API_BASE
  );
  /** Фото/лого с API — на мобиле растягиваем как на деталях актива. */
  const heroPhotoUrl = useMemo(() => {
    if (!counterparty) return null;
    const raw =
      counterparty.entity_type === "PERSON"
        ? counterparty.photo_url
        : counterparty.logo_url;
    const base = resolveImageUrl(raw);
    if (!base) return null;
    return `${base}${base.includes("?") ? "&" : "?"}v=${imageVersion}`;
  }, [counterparty, imageVersion]);
  const showHeroPhoto = Boolean(heroPhotoUrl) && !heroPhotoFailed;

  useEffect(() => {
    setHeroPhotoFailed(false);
  }, [heroPhotoUrl]);

  const startFullEdit = () => {
    setActionError(null);
    setDeleteOpen(false);
    setEditingField(null);
    setEditScreenOpen(true);
  };

  const openFieldEdit = (field: CounterpartyFieldId) => {
    setActionError(null);
    setDeleteOpen(false);
    setEditScreenOpen(false);
    setEditingField(field);
  };

  const handleFindLogo = async () => {
    if (!counterparty || findLogoBusy) return;
    setFindLogoBusy(true);
    setActionError(null);
    try {
      const updated = await findCounterpartyLogo(counterparty.id);
      setCounterparty(updated);
      setImageVersion((v) => v + 1);
    } catch (e: unknown) {
      setActionError(describeCounterpartySaveError(e, "Не удалось найти картинку."));
    } finally {
      setFindLogoBusy(false);
    }
  };

  const handleEditSaved = async (updated: CounterpartyOut) => {
    setCounterparty(updated);
    setImageVersion((v) => v + 1);
  };

  const confirmDelete = async () => {
    if (!counterparty || actionBusy) return;
    setActionBusy(true);
    try {
      await deleteCounterparty(counterparty.id);
      setDeleteOpen(false);
      router.push("/counterparties");
    } catch (e: unknown) {
      setActionError(describeCounterpartySaveError(e, "Не удалось удалить контрагента."));
    } finally {
      setActionBusy(false);
    }
  };

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К контрагентам">
      <Link href="/counterparties" className="text-white/90 hover:text-white active:scale-90">
        <Image
          src="/images/navigation/expand.png"
          width={20}
          height={20}
          alt=""
          unoptimized
          className="size-5 rotate-90"
        />
      </Link>
    </IconButton>
  );

  if (error && !counterparty) {
    return (
      <main className={`${CONTENT_WIDTH_CLASS} py-12 text-center`} style={{ color: RED }}>
        {error}
        <div className="mt-4 flex justify-center">{backButton}</div>
      </main>
    );
  }

  if (loading || !counterparty) {
    return <AppLoadingScreen />;
  }

  const title = buildCounterpartyDisplayName(counterparty);
  const typeLabel = getCounterpartyTypeLabel(counterparty);
  const synonyms = counterparty.synonyms ?? [];
  const FallbackIcon = counterparty.entity_type === "PERSON" ? User : Building2;
  const heroSize = isDesktop ? 96 : 80;

  const actions: DetailAction[] = [];
  if (canEdit) {
    actions.push({
      key: "edit",
      label: "Изменить",
      ariaLabel: "Редактировать",
      iconSrc: editIconPath(),
      iconPx: 30,
      disabled: actionBusy,
      onClick: startFullEdit,
    });
  }
  if (canFindLogo) {
    actions.push({
      key: "find-logo",
      label: findLogoBusy ? "Ищем…" : "Найти картинку",
      ariaLabel: "Найти картинку",
      Icon: ImageIcon,
      disabled: actionBusy || findLogoBusy,
      onClick: () => void handleFindLogo(),
    });
  }
  if (canEdit) {
    actions.push({
      key: "delete",
      label: "Удалить",
      ariaLabel: deleteOpen ? "Скрыть подтверждение удаления" : "Удалить",
      iconSrc: deleteIconPath(),
      disabled: actionBusy,
      onClick: () => setDeleteOpen((open) => !open),
    });
  }

  const actionsBar =
    actions.length > 0 ? (
      <DetailActionsBar
        actions={actions}
        confirmOpen={deleteOpen}
        onConfirmOpenChange={setDeleteOpen}
        confirmMessage="Контрагент будет перемещен в раздел удалённых."
        onConfirm={() => void confirmDelete()}
        confirmBusy={actionBusy}
      />
    ) : null;

  const errorBanner = actionError ? (
    <div
      className="rounded-md border p-3 text-sm"
      style={{
        color: RED,
        borderColor: "rgba(251, 76, 79, 0.4)",
        backgroundColor: "rgba(251, 76, 79, 0.1)",
      }}
    >
      {actionError}
    </div>
  ) : null;

  const canTapSynonyms = canEdit || canEditSynonymsOnly;
  const synonymsCard = (
    <section
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          className="min-w-0 truncate text-lg font-medium"
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          Синонимы
        </h2>
        {canTapSynonyms ? (
          <button
            type="button"
            aria-label="Добавить синоним"
            className="grid size-9 shrink-0 place-items-center rounded-[4px] transition-transform active:scale-90"
            style={{ backgroundColor: ACCENT }}
            onClick={() => openFieldEdit("synonyms")}
          >
            <Image
              src={addIconPath()}
              alt=""
              width={22}
              height={22}
              unoptimized
              className="size-[22px] object-contain"
              draggable={false}
            />
          </button>
        ) : null}
      </div>
      <TappableField
        ariaLabel="Изменить синонимы"
        disabled={!canTapSynonyms}
        onClick={canTapSynonyms ? () => openFieldEdit("synonyms") : undefined}
        className="w-full"
      >
        {synonyms.length > 0 ? (
          <SynonymChipsRow synonyms={synonyms} />
        ) : (
            <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {COUNTERPARTY_SYNONYMS_HINT}
            </p>
        )}
      </TappableField>
    </section>
  );

  const editScreens = (
    <>
      <MobileCounterpartyEditScreen
        open={editScreenOpen}
        counterparty={counterparty}
        onClose={() => setEditScreenOpen(false)}
        onSaved={handleEditSaved}
      />
      <MobileCounterpartyFieldEditor
        open={editingField != null}
        field={editingField}
        counterparty={counterparty}
        onClose={() => setEditingField(null)}
        onSaved={handleEditSaved}
      />
    </>
  );

  const metaFooter = (
    <div
      className="flex flex-col gap-1.5 px-1 text-center text-sm"
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      <div>Создан {heroDateTimeLabel(counterparty.created_at)}</div>
      {counterparty.source ? (
        <div>Источник: {SOURCE_LABELS[counterparty.source] ?? counterparty.source}</div>
      ) : null}
      {!isOwn ? <div>Контрагент по умолчанию</div> : null}
      {counterparty.deleted_at ? (
        <div>Удалён {heroDateTimeLabel(counterparty.deleted_at)}</div>
      ) : null}
    </div>
  );

  const heroTitleBlock = (
    <>
      <div
        className={cn(
          "flex flex-wrap items-center justify-center gap-2",
          showHeroPhoto && !isDesktop ? "mt-0" : "mt-3"
        )}
      >
        <p className="text-sm font-normal" style={{ color: "rgba(255,255,255,0.55)" }}>
          {typeLabel}
        </p>
        {counterparty.is_bank ? (
          <TappableField
            ariaLabel="Изменить признак банка"
            disabled={!canEdit}
            onClick={canEdit ? () => openFieldEdit("bank") : undefined}
          >
            <CounterpartyBankBadge />
          </TappableField>
        ) : null}
      </div>
      <TappableField
        ariaLabel="Изменить название"
        disabled={!canEdit}
        onClick={canEdit ? () => openFieldEdit("name") : undefined}
        className="mt-1 w-full"
      >
        <h1
          className={cn(
            "max-w-full break-words text-center font-semibold tracking-[-0.4px]",
            isDesktop ? "text-2xl" : "text-[22px] leading-[26px]"
          )}
          style={{ color: ACTIVE_TEXT_DARK }}
        >
          {title}
        </h1>
      </TappableField>
    </>
  );

  const heroIcon = (
    <TappableField
      ariaLabel={isLegal ? "Изменить логотип" : "Изменить фото"}
      disabled={!canEdit}
      onClick={canEdit ? () => openFieldEdit("image") : undefined}
    >
      <div
        className="grid place-items-center overflow-hidden"
        style={{ width: heroSize, height: heroSize }}
      >
        <CardIcon
          src={currentSrc && !showFallbackIcon ? currentSrc : null}
          alt={title}
          size={heroSize}
          shadow={false}
          objectFit="contain"
          fallbackIcon={FallbackIcon}
          fallbackIconColor={PLACEHOLDER_COLOR_DARK}
          onError={onImageError}
        />
      </div>
    </TappableField>
  );

  const hero = (
    <div className="flex flex-col items-center text-center">
      {heroIcon}
      {heroTitleBlock}
    </div>
  );

  const transactionsNav = (
    <Link
      href={`/transactions?counterparty_id=${counterparty.id}&openFilters=1`}
      className={cn(
        surfaceClass,
        "asset-tx-nav-shimmer",
        "flex w-full items-center gap-3 px-4 py-4 active:opacity-90"
      )}
    >
      <Image
        src={transactionsNavIconPath()}
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7 shrink-0 object-contain"
        aria-hidden
      />
      <h3
        className="min-w-0 flex-1 truncate text-lg font-medium"
        style={{ color: ACTIVE_TEXT_DARK }}
      >
        Транзакции
      </h3>
      <ChevronRight
        className="size-5 shrink-0"
        strokeWidth={2}
        style={{ color: PLACEHOLDER_COLOR_DARK }}
        aria-hidden
      />
    </Link>
  );

  const body = (
    <>
      {actionsBar}
      {transactionsNav}
      {synonymsCard}
      {errorBanner}
      {metaFooter}
    </>
  );

  const heroGradient = viewportIsDesktop
    ? headerGradientWithoutBlackBase(TX_DETAIL_HEADER_GRADIENT_TRANSFER)
    : TX_DETAIL_HEADER_GRADIENT_TRANSFER;

  if (!isDesktop) {
    return (
      <main className={detailPageMainClass(viewportIsDesktop)}>
        <div className="relative mx-auto flex w-full flex-col">
          <div
            data-screen-header
            className={detailHeaderShellClass(viewportIsDesktop)}
            style={{ paddingTop: detailHeaderPaddingTop(viewportIsDesktop) }}
          >
            <div
              aria-hidden
              className={detailHeaderGradientClass(Boolean(showHeroPhoto && heroPhotoUrl))}
              style={detailHeaderGradientStyle(
                viewportIsDesktop,
                Boolean(showHeroPhoto && heroPhotoUrl)
              )}
            >
              {showHeroPhoto && heroPhotoUrl ? (
                <div
                  className="absolute inset-0"
                  style={{
                    WebkitMaskImage:
                      "linear-gradient(180deg, transparent 0%, #000 12%, #000 38%, rgba(0,0,0,0.72) 55%, rgba(0,0,0,0.35) 72%, transparent 92%)",
                    maskImage:
                      "linear-gradient(180deg, transparent 0%, #000 12%, #000 38%, rgba(0,0,0,0.72) 55%, rgba(0,0,0,0.35) 72%, transparent 92%)",
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- API photo URL */}
                  <img
                    src={heroPhotoUrl}
                    alt=""
                    className="absolute inset-x-0 w-full object-cover object-top"
                    style={{ top: "-8%", height: "108%" }}
                    onError={() => setHeroPhotoFailed(true)}
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(180deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.28) 40%, rgba(0,0,0,0.16) 70%, transparent 100%)",
                    }}
                  />
                </div>
              ) : (
                <div
                  className="absolute inset-0"
                  style={{ background: heroGradient }}
                />
              )}
            </div>
            <div className={detailHeaderContentClass(viewportIsDesktop)}>
              <div className="pointer-events-auto relative z-10 flex min-h-9 items-center justify-center">
                <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
              </div>
              {showHeroPhoto ? (
                canEdit ? (
                  <button
                    type="button"
                    className="pointer-events-auto relative z-10 h-[min(56vw,280px)] w-full shrink-0 active:opacity-90"
                    aria-label={isLegal ? "Изменить логотип" : "Изменить фото"}
                    onClick={() => openFieldEdit("image")}
                  />
                ) : (
                  <div
                    className="relative z-10 h-[min(56vw,280px)] w-full shrink-0"
                    aria-hidden
                  />
                )
              ) : null}
              <div
                className={cn(
                  "pointer-events-auto relative z-10 flex flex-col items-center px-2 text-center",
                  showHeroPhoto && "gap-5"
                )}
              >
                {!showHeroPhoto ? heroIcon : null}
                <div
                  className={cn(
                    "flex w-full flex-col items-center",
                    showHeroPhoto && "pt-2"
                  )}
                >
                  {heroTitleBlock}
                </div>
              </div>
            </div>
          </div>
          <div
            className={detailBodyClass(
              viewportIsDesktop,
              "gap-6",
              !viewportIsDesktop && "px-4"
            )}
          >
            {body}
          </div>
        </div>
        {editScreens}
      </main>
    );
  }

  return (
    <main className={cn("min-h-screen py-8", CONTENT_WIDTH_CLASS)}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">{backButton}</div>
        {hero}
        {body}
      </div>
      {editScreens}
    </main>
  );
}
