"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { BaseCurrencyChipPicker } from "@/components/base-currency-chip-picker";
import { CalendarIcon } from "@/components/calendar-icon";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { DetailActionsBar } from "@/components/detail-actions-bar";
import { FormModal } from "@/components/form-modal";
import { GoalProgressBar } from "@/components/goal-progress-bar";
import { MobilePlanEditScreen } from "@/components/mobile-plan-edit-screen";
import { MobilePlanFieldEditor } from "@/components/mobile-plan-field-editor";
import { type PlanFieldId } from "@/components/mobile-plan-fields";
import { usePullToRefresh } from "@/components/mobile-pull-to-refresh";
import {
  formatPlanDateRange,
  getPlanDueProgress,
  getPlanScheduleProgress,
  PlanDetailPageSkeleton,
  PlanMetricsList,
  type PlanMetricFilter,
} from "@/components/plan-card";
import { TappableField } from "@/components/mobile-tappable-field";
import { SelectField, TextField } from "@/components/ui/form-field";
import { IconButton } from "@/components/ui/icon-button";
import { useSidebar } from "@/components/ui/sidebar-context";
import { useToast } from "@/components/ui/toast";
import { openAssistantWithPrompt } from "@/lib/assistant-prompt";
import { MobileTransactionPickerScreen } from "@/components/mobile-transaction-picker-screen";
import {
  API_BASE,
  attachTransactionsToPlan,
  closePlan,
  deletePlan,
  fetchAllTransactionsPaged,
  fetchFxRatesBatch,
  fetchItems,
  fetchPlan,
  reopenPlan,
  updatePlan,
  uploadPlanPhoto,
  type FxRateOut,
  type ItemOut,
  type PlanDirection,
  type PlanOut,
  type PlanSource,
  type TransactionOut,
} from "@/lib/api";
import { convertMinorBetweenCurrencies, getCurrencyRateForDate } from "@/lib/currency";
import {
  ALLOWED_PHOTO_TYPES,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_DIM,
} from "@/lib/asset-item-form-constants";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  GREEN_TRANSACTION,
  PLACEHOLDER_COLOR_DARK,
  RED,
} from "@/lib/colors";
import { CONTENT_WIDTH_CLASS } from "@/lib/content-width";
import {
  DetailHeaderPhotoBackdrop,
  DetailHeaderPhotoStage,
} from "@/components/detail-header-photo";
import {
  detailBodyClass,
  detailHeaderContentClass,
  detailHeaderGradientClass,
  detailHeaderGradientStyle,
  detailHeaderPaddingTop,
  detailHeaderShellClass,
  detailPageMainClass,
} from "@/lib/detail-header-layout";
import { formatGoalDateDayMonth } from "@/lib/goal-period";
import {
  TX_DETAIL_HEADER_GRADIENT_EXPENSE,
  TX_DETAIL_HEADER_GRADIENT_INCOME,
  headerGradientWithoutBlackBase,
} from "@/lib/gradients";
import {
  AI_ASSISTANT_ICON_PATH,
  addIconPath,
  calendarIconPath,
  closeIconPath,
  commentIconPath,
  deleteIconPath,
  editIconPath,
  refreshIconPath,
} from "@/lib/image-paths";
import { formatAmount, getPlanPhotoUrl } from "@/lib/item-utils";
import { todayDateKey, transactionDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";

function formatPhotoSize(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} МБ`;
}

const surfaceClass = "relative rounded-lg overflow-hidden border-0 outline-none w-full";
const MUTED = "rgba(255,255,255,0.55)";

const PLAN_SOURCE_LABELS: Record<PlanSource, string> = {
  MANUAL: "создано вручную",
  AI: "Финатик",
};

type PlanOpStatus = "realized" | "skipped" | "overdue" | "upcoming";

function txDateKey(value: string) {
  return value.slice(0, 10);
}

function classifyPlanOp(tx: TransactionOut, todayKey: string): PlanOpStatus {
  if (tx.status === "REALIZED" || tx.realizing_actual_id != null) return "realized";
  if (tx.status === "SKIPPED") return "skipped";
  const dateKey = txDateKey(tx.transaction_date);
  if (dateKey && dateKey < todayKey) return "overdue";
  return "upcoming";
}

function heroDateTimeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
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

export default function PlanDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { isDesktop: viewportIsDesktop } = useSidebar();
  /** Карточка плана: на desktop тот же UI, что на mobile. */
  const isDesktop = false;
  const planId = Number(params?.id);

  const [plan, setPlan] = useState<PlanOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editScreenOpen, setEditScreenOpen] = useState(false);
  const [editingField, setEditingField] = useState<PlanFieldId | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editComment, setEditComment] = useState("");
  const [editDirection, setEditDirection] = useState<PlanDirection>("EXPENSE");
  const [editBusy, setEditBusy] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [attachPickerOpen, setAttachPickerOpen] = useState(false);
  const [plannedOps, setPlannedOps] = useState<TransactionOut[]>([]);
  const [actualByPlannedId, setActualByPlannedId] = useState<
    Record<number, TransactionOut>
  >({});
  const [items, setItems] = useState<ItemOut[]>([]);
  const [fxRatesByDate, setFxRatesByDate] = useState<Record<string, FxRateOut[]>>({});
  const [expandedMetric, setExpandedMetric] = useState<PlanMetricFilter | null>(
    null
  );
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!Number.isFinite(planId)) {
        toast.error({
          title: "План платежей не найден",
          text: "Проверьте ссылку или выберите план из списка.",
        });
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      setLoadFailed(false);
      try {
        const [planData, planned, itemsData] = await Promise.all([
          fetchPlan(planId),
          fetchAllTransactionsPaged({
            plan_ids: [planId],
            transaction_type: ["PLANNED"],
            include_deleted: false,
          }),
          fetchItems({ includeClosed: true, includeArchived: true }).catch(
            () => [] as ItemOut[]
          ),
        ]);
        const activePlanned = planned
          .filter((tx) => !tx.deleted_at && tx.parent_transaction_id == null)
          .sort((a, b) =>
            txDateKey(a.transaction_date).localeCompare(txDateKey(b.transaction_date))
          );
        setPlan(planData);
        setPlannedOps(activePlanned);
        setItems(itemsData);

        const realizedIds = activePlanned
          .filter((tx) => tx.status === "REALIZED" || tx.realizing_actual_id != null)
          .map((tx) => tx.id);
        if (realizedIds.length === 0) {
          setActualByPlannedId({});
        } else {
          const actuals = await fetchAllTransactionsPaged({
            realizes_planned_ids: realizedIds,
            transaction_type: ["ACTUAL"],
            include_deleted: false,
          });
          const map: Record<number, TransactionOut> = {};
          for (const actual of actuals) {
            if (actual.deleted_at || actual.realizes_planned_id == null) continue;
            map[actual.realizes_planned_id] = actual;
          }
          setActualByPlannedId(map);
        }
      } catch (cause) {
        setPlan(null);
        setPlannedOps([]);
        setActualByPlannedId({});
        setLoadFailed(true);
        toast.error({
          title: "Не удалось загрузить план платежей",
          text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
        });
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [planId, toast]
  );

  useEffect(() => {
    void load();
  }, [load]);

  usePullToRefresh(() => load(true));

  const { baseCurrency } = useBaseCurrency();
  const currency = baseCurrency;
  const itemsById = useMemo(() => {
    const map = new Map<number, ItemOut>();
    items.forEach((item) => map.set(item.id, item));
    return map;
  }, [items]);

  useEffect(() => {
    const dates = new Set<string>();
    const collect = (tx: TransactionOut | undefined) => {
      if (!tx) return;
      const code = (
        itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB"
      ).toUpperCase();
      if (code === baseCurrency) return;
      const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);
      if (dateKey) dates.add(dateKey);
    };
    plannedOps.forEach(collect);
    Object.values(actualByPlannedId).forEach(collect);
    if (dates.size === 0) {
      setFxRatesByDate({});
      return;
    }
    let cancelled = false;
    fetchFxRatesBatch(Array.from(dates).sort())
      .then((rates) => {
        if (!cancelled) setFxRatesByDate(rates ?? {});
      })
      .catch(() => {
        if (!cancelled) setFxRatesByDate({});
      });
    return () => {
      cancelled = true;
    };
  }, [plannedOps, actualByPlannedId, itemsById, baseCurrency]);

  const amountInBase = (tx: TransactionOut): { amount: number; currency: string } => {
    const code = (
      itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB"
    ).toUpperCase();
    if (code === baseCurrency) return { amount: tx.amount, currency: baseCurrency };
    const dateKey = transactionDateKey(tx.transaction_date, tx.timezone);
    const converted = dateKey
      ? convertMinorBetweenCurrencies(
          tx.amount,
          code,
          baseCurrency,
          (entryCode) =>
            getCurrencyRateForDate(fxRatesByDate, dateKey, entryCode)
        )
      : null;
    if (converted == null) return { amount: tx.amount, currency: code };
    return { amount: converted, currency: baseCurrency };
  };

  const isDeleted = Boolean(plan?.deleted_at);
  const isClosed = Boolean(plan?.closed_at);
  const photoUrl = getPlanPhotoUrl(plan, API_BASE);
  const dueProgress = useMemo(
    () =>
      getPlanDueProgress(
        plan?.realized_amount_minor ?? 0,
        plan?.due_amount_minor ?? 0,
        plan?.direction ?? "EXPENSE"
      ),
    [plan?.realized_amount_minor, plan?.due_amount_minor, plan?.direction]
  );
  const scheduleProgress = useMemo(
    () =>
      getPlanScheduleProgress(
        plan?.realized_amount_minor ?? 0,
        plan?.planned_amount_minor ?? 0
      ),
    [plan?.realized_amount_minor, plan?.planned_amount_minor]
  );
  const todayKey = todayDateKey();
  const opsByStatus = useMemo(() => {
    const groups: Record<PlanOpStatus, TransactionOut[]> = {
      realized: [],
      skipped: [],
      overdue: [],
      upcoming: [],
    };
    for (const tx of plannedOps) {
      groups[classifyPlanOp(tx, todayKey)].push(tx);
    }
    return groups;
  }, [plannedOps, todayKey]);
  const headerGradientRaw =
    plan?.direction === "INCOME"
      ? TX_DETAIL_HEADER_GRADIENT_INCOME
      : TX_DETAIL_HEADER_GRADIENT_EXPENSE;
  const headerGradient = viewportIsDesktop
    ? headerGradientWithoutBlackBase(headerGradientRaw)
    : headerGradientRaw;
  const executionPercent = dueProgress.percent;
  const progressPercent = scheduleProgress.percent;

  const toggleMetricExpand = (filter: PlanMetricFilter) => {
    setExpandedMetric((prev) => (prev === filter ? null : filter));
  };

  const handlePhotoChange = useCallback(
    (file: File | null) => {
      if (!plan || isDeleted) return;
      if (!file) return;

      if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(file.type)) {
        toast.error({
          title: "Не удалось загрузить фотографию",
          text: "Разрешены PNG, JPG или WEBP.",
        });
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        toast.error({
          title: "Не удалось загрузить фотографию",
          text: `Размер фотографии не больше ${formatPhotoSize(MAX_PHOTO_BYTES)}.`,
        });
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const image = new window.Image();
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        if (image.width > MAX_PHOTO_DIM || image.height > MAX_PHOTO_DIM) {
          toast.error({
            title: "Не удалось загрузить фотографию",
            text: `Разрешение не больше ${MAX_PHOTO_DIM}px.`,
          });
          return;
        }
        setPhotoUploading(true);
        uploadPlanPhoto(plan.id, file)
          .then((updated) => {
            setPlan(updated);
            toast.success({ title: "Фотография загружена", text: "Фотография плана обновлена." });
          })
          .catch((cause: unknown) => {
            toast.error({
              title: "Не удалось загрузить фотографию",
              text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
            });
          })
          .finally(() => setPhotoUploading(false));
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        toast.error({
          title: "Не удалось загрузить фотографию",
          text: "Не удалось прочитать изображение.",
        });
      };
      image.src = objectUrl;
    },
    [plan, isDeleted, toast]
  );

  const backButton = (
    <IconButton variant="ghost" size="icon" asChild aria-label="К планам платежей">
      <Link
        href="/financial-planning"
        className="text-white/90 hover:text-white active:scale-90"
      >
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

  const openFieldEdit = (field: PlanFieldId) => {
    if (!plan || isDeleted) return;
    setEditScreenOpen(false);
    setEditingField(field);
  };

  const openEdit = () => {
    if (!plan || isDeleted) return;
    setEditingField(null);
    setEditScreenOpen(true);
  };

  const handleEditSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!plan) return;
    const name = editName.trim();
    if (!name) {
      toast.error({ title: "Проверьте данные", text: "Укажите название плана платежей" });
      return;
    }
    setEditBusy(true);
    try {
      const updated = await updatePlan(plan.id, {
        name,
        comment: editComment.trim() || null,
        direction: editDirection,
      });
      setPlan(updated);
      setEditOpen(false);
      toast.success({ title: "План обновлён", text: "Изменения сохранены." });
    } catch (cause) {
      toast.error({
        title: "Не удалось сохранить план",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setEditBusy(false);
    }
  };

  const handlePlanSaved = async (updated: PlanOut) => {
    setPlan(updated);
    await load(true);
  };

  const confirmDelete = async () => {
    if (!plan || actionBusy) return;
    setActionBusy(true);
    try {
      await deletePlan(plan.id);
      setDeleteOpen(false);
      toast.success({ title: "План удалён", text: "План платежей и его плановые операции удалены." });
      router.push("/financial-planning");
    } catch (cause) {
      toast.error({
        title: "Не удалось удалить план",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const confirmClose = async () => {
    if (!plan || actionBusy) return;
    setActionBusy(true);
    try {
      const updated = await closePlan(plan.id);
      setPlan(updated);
      setCloseOpen(false);
      toast.success({ title: "План закрыт", text: "План платежей больше не попадает в активные." });
      router.push("/financial-planning");
    } catch (cause) {
      toast.error({
        title: "Не удалось закрыть план",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReopen = async () => {
    if (!plan || actionBusy) return;
    setActionBusy(true);
    try {
      const updated = await reopenPlan(plan.id);
      setPlan(updated);
      toast.success({ title: "План открыт", text: "План платежей снова активен." });
    } catch (cause) {
      toast.error({
        title: "Не удалось открыть план",
        text: cause instanceof Error ? cause.message : "Попробуйте ещё раз.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const actionsBar =
    plan && !isDeleted ? (
      <DetailActionsBar
        actions={[
          ...(isClosed
            ? [
                {
                  key: "reopen",
                  label: "Открыть",
                  ariaLabel: "Снова открыть план платежей",
                  iconSrc: refreshIconPath(),
                  iconPx: 30,
                  disabled: actionBusy,
                  onClick: () => void handleReopen(),
                },
              ]
            : [
                {
                  key: "edit",
                  label: "Изменить",
                  ariaLabel: "Редактировать",
                  iconSrc: editIconPath(),
                  iconPx: 30,
                  disabled: actionBusy,
                  onClick: openEdit,
                },
                {
                  key: "attach",
                  label: "Прикрепить",
                  ariaLabel: "Прикрепить транзакции к плану платежей",
                  iconSrc: addIconPath(),
                  iconPx: 30,
                  disabled: actionBusy,
                  onClick: () => setAttachPickerOpen(true),
                },
                {
                  key: "ai",
                  label: "ИИ",
                  ariaLabel: "Дополнить через ИИ",
                  iconSrc: AI_ASSISTANT_ICON_PATH,
                  iconPx: 30,
                  disabled: actionBusy,
                  onClick: () =>
                    openAssistantWithPrompt(
                      router,
                      [
                        `План «${plan.name}» УЖЕ существует (plan_id=${plan.id}, direction=${plan.direction}).`,
                        "Сначала вызови get_plan с этим plan_id — не создавай новый план.",
                        "Добавь недостающие плановые транзакции через create_transactions с plan_id и transaction_type=PLANNED.",
                        "Платёж можно разбить на части через parts (сумма, категория) — они прикрепятся к плановой.",
                        "Можно скорректировать суммы и даты существующих.",
                      ].join(" ")
                    ),
                },
                {
                  key: "close",
                  label: "Закрыть",
                  ariaLabel: closeOpen
                    ? "Скрыть подтверждение закрытия"
                    : "Закрыть план платежей",
                  iconSrc: closeIconPath(),
                  iconPx: 34,
                  disabled: actionBusy,
                  onClick: () => {
                    setDeleteOpen(false);
                    setCloseOpen((open) => !open);
                  },
                },
              ]),
          {
            key: "delete",
            label: "Удалить",
            ariaLabel: deleteOpen ? "Скрыть подтверждение удаления" : "Удалить",
            iconSrc: deleteIconPath(),
            disabled: actionBusy,
            onClick: () => {
              setCloseOpen(false);
              setDeleteOpen((open) => !open);
            },
          },
        ]}
        confirmActionKey={closeOpen ? "close" : "delete"}
        confirmOpen={closeOpen || deleteOpen}
        onConfirmOpenChange={(open) => {
          if (!open) {
            setCloseOpen(false);
            setDeleteOpen(false);
            return;
          }
          if (closeOpen) setCloseOpen(true);
          else setDeleteOpen(true);
        }}
        confirmMessage={
          closeOpen
            ? "План платежей будет закрыт и перестанет попадать в срезы и список активных планов. Операции сохранятся."
            : "План платежей и его нереализованные плановые операции будут удалены."
        }
        onConfirm={() => void (closeOpen ? confirmClose() : confirmDelete())}
        confirmBusy={actionBusy}
        confirmLabel={closeOpen ? "Закрыть" : "Удалить"}
        confirmBusyLabel={closeOpen ? "Закрытие…" : "Удаление…"}
      />
    ) : null;

  if (loadFailed && !plan) {
    return (
      <main className={`${CONTENT_WIDTH_CLASS} py-12 text-center`} style={{ color: ACTIVE_TEXT_DARK }}>
        <p className="text-lg font-medium">Не удалось открыть план платежей</p>
        <p className="mt-2 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
          Вернитесь к списку планов и попробуйте снова.
        </p>
        <div className="mt-4 flex justify-center">{backButton}</div>
      </main>
    );
  }

  if (loading || !plan) {
    return <PlanDetailPageSkeleton />;
  }

  const canEditFields = !isDeleted && !isClosed;

  const periodLabel = formatPlanDateRange(
    plan.first_transaction_date,
    plan.last_transaction_date
  );

  const heroPeriod = periodLabel ? (
    <div className="mt-3 flex max-w-full items-center justify-center gap-2 px-2">
      <Image
        src={calendarIconPath()}
        alt=""
        width={16}
        height={16}
        unoptimized
        className="size-4 shrink-0 object-contain"
      />
      <span
        className="min-w-0 text-sm font-medium leading-4"
        style={{ color: MUTED }}
      >
        {periodLabel}
      </span>
    </div>
  ) : null;

  const heroProgressBar = (
    <div
      className={cn(
        "flex w-full flex-col gap-2",
        isDesktop ? "mt-5 max-w-[420px]" : "mt-4 max-w-[340px]"
      )}
    >
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium leading-4" style={{ color: MUTED }}>
          Текущее выполнение · {executionPercent}%
        </span>
        <GoalProgressBar
          progress={dueProgress.progress}
          color={dueProgress.color}
          mutedColor={MUTED}
          showPercent={false}
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium leading-4" style={{ color: MUTED }}>
          Прогресс · {progressPercent}%
        </span>
        <GoalProgressBar
          progress={scheduleProgress.progress}
          color={scheduleProgress.color}
          mutedColor={MUTED}
          showPercent={false}
        />
      </div>
    </div>
  );

  const opsForFilter = (filter: PlanMetricFilter): TransactionOut[] => {
    if (filter === "total") return plannedOps;
    return opsByStatus[filter] ?? [];
  };

  const renderOpsList = (filter: PlanMetricFilter) => {
    const items = opsForFilter(filter);
    if (items.length === 0) {
      return (
        <p className="px-2 py-1 text-sm leading-5" style={{ color: MUTED }}>
          Нет операций.
        </p>
      );
    }
    return (
      <div className="flex flex-col">
        {items.map((tx) => {
          const status = classifyPlanOp(tx, todayKey);
          const dateLabel = formatGoalDateDayMonth(txDateKey(tx.transaction_date));
          const plannedBase = amountInBase(tx);
          const actualTx = actualByPlannedId[tx.id];
          const actualBase = actualTx ? amountInBase(actualTx) : null;
          const plannedNativeCurrency = (
            itemsById.get(tx.primary_item_id)?.currency_code ?? "RUB"
          ).toUpperCase();
          const actualNativeCurrency = actualTx
            ? (
                itemsById.get(actualTx.primary_item_id)?.currency_code ?? "RUB"
              ).toUpperCase()
            : plannedNativeCurrency;
          const plannedNativeAmount = tx.amount;
          const actualNativeAmount = actualTx?.amount;
          const plannedBaseAmount =
            plannedBase.currency === baseCurrency ? plannedBase.amount : null;
          const actualBaseAmount =
            actualBase && actualBase.currency === baseCurrency
              ? actualBase.amount
              : null;
          const showFact = status === "realized";
          const showSkipped = status === "skipped";
          const showBaseLine =
            plannedBaseAmount != null &&
            (plannedNativeCurrency !== baseCurrency ||
              (actualTx != null &&
                actualNativeCurrency !== baseCurrency &&
                actualBaseAmount != null));
          return (
            <button
              key={tx.id}
              type="button"
              onClick={() => router.push(`/transactions/${tx.id}`)}
              className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left transition-opacity hover:opacity-90 active:opacity-80"
            >
              <span
                className="min-w-0 truncate text-sm font-normal leading-4"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {dateLabel}
                {showSkipped ? (
                  <span className="ml-2 font-normal" style={{ color: MUTED }}>
                    Не состоялся
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5">
                {showFact ? (
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span
                      className="text-sm font-medium tabular-nums leading-4"
                      style={{ color: GREEN_TRANSACTION }}
                    >
                      {formatAmount(actualNativeAmount ?? plannedNativeAmount)}
                    </span>
                    <CurrencyChip code={actualNativeCurrency} className="shrink-0" />
                    <span
                      className="text-sm font-medium leading-4"
                      style={{ color: MUTED }}
                    >
                      /
                    </span>
                    <span
                      className="text-sm font-medium tabular-nums leading-4"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {formatAmount(plannedNativeAmount)}
                    </span>
                    <CurrencyChip code={plannedNativeCurrency} className="shrink-0" />
                  </span>
                ) : showSkipped ? (
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span
                      className="text-sm font-medium tabular-nums leading-4"
                      style={{ color: MUTED }}
                    >
                      {formatAmount(0)}
                    </span>
                    <CurrencyChip code={plannedNativeCurrency} className="shrink-0" />
                    <span
                      className="text-sm font-medium leading-4"
                      style={{ color: MUTED }}
                    >
                      /
                    </span>
                    <span
                      className="text-sm font-medium tabular-nums leading-4"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {formatAmount(plannedNativeAmount)}
                    </span>
                    <CurrencyChip code={plannedNativeCurrency} className="shrink-0" />
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span
                      className="text-sm font-medium tabular-nums leading-4"
                      style={{
                        color: status === "overdue" ? RED : ACTIVE_TEXT_DARK,
                      }}
                    >
                      {formatAmount(plannedNativeAmount)}
                    </span>
                    <CurrencyChip code={plannedNativeCurrency} className="shrink-0" />
                  </span>
                )}
                {showBaseLine ? (
                  <span className="flex items-center gap-1.5 text-[11px] tabular-nums" style={{ color: MUTED }}>
                    {showFact || showSkipped ? (
                      <>
                        <span>
                          {showFact
                            ? actualBaseAmount != null
                              ? formatAmount(actualBaseAmount)
                              : "—"
                            : formatAmount(0)}
                        </span>
                        <CurrencyChip code={baseCurrency} className="shrink-0" />
                        <span>/</span>
                      </>
                    ) : null}
                    <span>{formatAmount(plannedBaseAmount ?? 0)}</span>
                    <CurrencyChip code={baseCurrency} className="shrink-0" />
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  const metricsCard = (
    <section
      className={cn(surfaceClass, "flex flex-col gap-3 px-4 py-4")}
      style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
    >
      <h2 className="text-lg font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        Текущий статус
      </h2>
      {plannedOps.length === 0 ? (
        <p className="text-sm leading-5" style={{ color: MUTED }}>
          Пока нет плановых операций.
        </p>
      ) : (
        <PlanMetricsList
          plan={plan}
          currency={currency}
          expandedFilter={expandedMetric}
          onMetricClick={toggleMetricExpand}
          renderExpanded={renderOpsList}
        />
      )}
    </section>
  );

  const commentCard = (
    <TappableField
      ariaLabel="Изменить комментарий"
      disabled={!canEditFields}
      onClick={canEditFields ? () => openFieldEdit("comment") : undefined}
      className="w-full"
    >
      <section
        className={`${surfaceClass} flex items-center gap-3 px-4 py-4`}
        style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID, color: ACTIVE_TEXT_DARK }}
      >
        <div className="grid size-9 shrink-0 place-items-center overflow-hidden">
          <Image
            src={commentIconPath()}
            alt=""
            width={36}
            height={36}
            unoptimized
            className="size-9 object-contain"
          />
        </div>
        <span className="min-w-0 break-words text-base font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
          {plan.comment?.trim() ||
            (!canEditFields ? "Без комментария" : "Добавить комментарий")}
        </span>
      </section>
    </TappableField>
  );

  const metaFooter = (
    <div
      className="flex flex-col gap-1.5 px-1 text-center text-sm"
      style={{ color: PLACEHOLDER_COLOR_DARK }}
    >
      <div>Создан {heroDateTimeLabel(plan.created_at)}</div>
      {plan.source ? (
        <div>Источник: {PLAN_SOURCE_LABELS[plan.source] ?? plan.source}</div>
      ) : null}
      {plan.closed_at ? <div>Закрыт {heroDateTimeLabel(plan.closed_at)}</div> : null}
      {plan.deleted_at ? <div>Удалён {heroDateTimeLabel(plan.deleted_at)}</div> : null}
    </div>
  );

  const heroIconSize = isDesktop ? 88 : 72;
  const photoInput = (
    <input
      ref={photoInputRef}
      type="file"
      accept={ALLOWED_PHOTO_TYPES.join(",")}
      className="hidden"
      disabled={photoUploading || !canEditFields}
      onChange={(e) => handlePhotoChange(e.target.files?.[0] ?? null)}
    />
  );
  const heroIconButton = (
    <button
      type="button"
      className={cn(
        "relative grid place-items-center overflow-hidden rounded-lg active:opacity-90",
        isDesktop ? "size-[88px]" : "size-[72px]",
        !canEditFields && "pointer-events-none"
      )}
      onClick={canEditFields ? () => photoInputRef.current?.click() : undefined}
      aria-label={photoUrl ? "Изменить фотографию" : "Добавить фотографию"}
      disabled={!canEditFields || photoUploading}
    >
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <CalendarIcon
          size={heroIconSize}
          className={cn(isDesktop ? "size-[88px]" : "size-[72px]")}
        />
      )}
    </button>
  );

  const editModal = isDesktop ? (
    <FormModal
      open={editOpen}
      onOpenChange={setEditOpen}
      title="Изменить план платежей"
      onSubmit={handleEditSubmit}
      onCancel={() => setEditOpen(false)}
      submitLabel="Сохранить"
      loading={editBusy}
      formError={null}
    >
      <SelectField
        label="Тип"
        value={editDirection}
        onValueChange={(value) =>
          setEditDirection(value === "INCOME" ? "INCOME" : "EXPENSE")
        }
        options={[
          { value: "EXPENSE", label: "Расход" },
          { value: "INCOME", label: "Доход" },
        ]}
      />
      <TextField
        label="Название"
        value={editName}
        onChange={(e) => setEditName(e.target.value)}
        autoFocus
      />
      <TextField
        label="Комментарий"
        value={editComment}
        onChange={(e) => setEditComment(e.target.value)}
        placeholder="Необязательно"
      />
    </FormModal>
  ) : null;

  const mobileEditScreens = (
    <>
      <MobilePlanEditScreen
        open={editScreenOpen}
        plan={plan}
        onClose={() => setEditScreenOpen(false)}
        onSaved={handlePlanSaved}
      />
      <MobilePlanFieldEditor
        open={editingField != null}
        field={editingField}
        plan={plan}
        onClose={() => setEditingField(null)}
        onSaved={handlePlanSaved}
      />
    </>
  );

  const attachPicker = plan ? (
    <MobileTransactionPickerScreen
      open={attachPickerOpen}
      mode="multi"
      title="Прикрепить транзакции"
      description="Выберите операции, которые нужно привязать к этому плану платежей."
      primaryLabel="Прикрепить"
      preset={{
        planMissing: true,
        directions: [
          plan.direction === "INCOME" ? "INCOME" : "EXPENSE",
          "TRANSFER",
        ],
      }}
      onClose={() => setAttachPickerOpen(false)}
      onConfirm={async (selected) => {
        const ids = selected.map((tx) => tx.id);
        if (ids.length === 0) return;
        const result = await attachTransactionsToPlan(plan.id, ids);
        setPlan(result.plan);
        await load(true);
      }}
    />
  ) : null;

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
              className={detailHeaderGradientClass(Boolean(photoUrl), viewportIsDesktop)}
              style={detailHeaderGradientStyle(viewportIsDesktop, Boolean(photoUrl))}
            >
              {photoUrl ? (
                <DetailHeaderPhotoBackdrop
                  src={photoUrl}
                  isDesktop={viewportIsDesktop}
                />
              ) : null}
              {!photoUrl || viewportIsDesktop ? (
                <div className="absolute inset-0" style={{ background: headerGradient }} />
              ) : null}
            </div>
            <div className={detailHeaderContentClass(viewportIsDesktop)}>
              <div className="pointer-events-auto relative z-10 flex min-h-9 items-center justify-center">
                <div className="absolute left-0 top-1/2 -translate-y-1/2">{backButton}</div>
                <div className="absolute right-0 top-1/2 -translate-y-1/2">
                  <BaseCurrencyChipPicker />
                </div>
              </div>
              {photoUrl ? (
                <DetailHeaderPhotoStage
                  src={photoUrl}
                  isDesktop={viewportIsDesktop}
                  editable={canEditFields && !photoUploading}
                  ariaLabel="Изменить фотографию"
                  onClick={
                    canEditFields && !photoUploading
                      ? () => photoInputRef.current?.click()
                      : undefined
                  }
                />
              ) : null}
              <div
                className={cn(
                  "pointer-events-auto relative z-10 flex flex-col items-center px-2 text-center",
                  photoUrl && "gap-5"
                )}
              >
                {!photoUrl ? heroIconButton : null}
                {photoInput}
                <div
                  className={cn(
                    "flex w-full flex-col items-center",
                    !photoUrl && "mt-3",
                    photoUrl && "pt-2"
                  )}
                >
                  <TappableField
                    ariaLabel="Изменить название"
                    disabled={!canEditFields}
                    onClick={canEditFields ? () => openFieldEdit("name") : undefined}
                  >
                    <h1
                      className="max-w-full break-words text-[22px] font-semibold leading-[26px] tracking-[-0.4px]"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {plan.name}
                    </h1>
                  </TappableField>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                    <span
                      className="text-[28px] font-bold leading-7 tracking-[-0.4px] tabular-nums"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {formatAmount(plan.planned_amount_minor)}
                    </span>
                    <CurrencyChip code={currency} className="shrink-0" />
                  </div>
                  {heroPeriod}
                  {heroProgressBar}
                </div>
              </div>
            </div>
          </div>

          <div className={detailBodyClass(viewportIsDesktop, "gap-4")}>
            {actionsBar}
            {metricsCard}
            {commentCard}
            {metaFooter}
          </div>
        </div>
        {mobileEditScreens}
        {attachPicker}
      </main>
  );
}
