"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Camera, ChevronDown, Upload, CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { TextField, DateField, SelectField, FormField } from "@/components/ui/form-field";
import { TimeInput } from "@/components/ui/time-input";
import { NotificationsBell3D } from "@/components/notifications-bell-3d";
import { CurrencyChip } from "@/components/currency-chip";
import { useBaseCurrency } from "@/components/base-currency-context";
import { Clock3D } from "@/components/clock-3d";
import { useToast } from "@/components/ui/toast";
import { TxTimezoneField } from "@/components/mobile-transaction-fields";
import { ArrowStepper } from "@/components/arrow-stepper";
import {
  ACTUALIZATION_FREQUENCY_OPTIONS,
  actualizationFrequencyLabel,
  normalizeActualizationFrequency,
  shiftActualizationFrequency,
} from "@/lib/actualization";
import { normalizeTimeInput } from "@/lib/format-time";
import { TimezoneSelector } from "@/components/timezone-selector";
import { Switch } from "@/components/ui/switch";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  fetchUserMe,
  updateUserProfile,
  uploadUserPhoto,
  fetchUserPhotoAsBlob,
  isUserPhotoEndpoint,
  resetAllUserData,
  fetchCurrencies,
  type CurrencyOut,
  UserProfileUpdate,
  UserMeOut,
  fetchIntegrations,
  createOrGetTbankIntegration,
  fetchAiDeepseekConnection,
  putAiDeepseekConnection,
  deleteAiDeepseekConnection,
  fetchAiYandexConnection,
  putAiYandexConnection,
  deleteAiYandexConnection,
  fetchAiTokenUsage,
  type AiConnectionOut,
  type AiTokenUsageOut,
  type UserIntegrationOut,
  fetchNotificationSettings,
  fetchVapidPublicKey,
  subscribePush,
  unsubscribePush,
  updateNotificationSettings,
  type NotificationSettingsOut,
} from "@/lib/api";
import {
  getCachedPushSetup,
  getLocalPushSubscription,
  getPushPermission,
  isIosNonStandalone,
  isWebPushSupported,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
  warmPushSetup,
} from "@/lib/web-push";
import { DEEPSEEK_MODELS, YANDEX_MODELS } from "@/lib/ai-chat-providers";
import { useAccountingStart } from "@/components/accounting-start-context";
import { AUTH_GLASS_STYLE } from "@/components/auth-shell";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RestoreFromBackupModal } from "@/components/restore-from-backup-modal";
import { CabinetSignInMethods } from "@/components/cabinet-sign-in-methods";
import { CabinetDeleteAccount, DANGER_PRIMARY_STYLE } from "@/components/cabinet-delete-account";
import { TbankInvestConnectModal } from "@/components/tbank-invest-connect-modal";
import { buildExportCsv } from "@/lib/data-export-import";
import {
  ACCENT_FILL_LIGHT_SOLID,
  ACCENT,
  ACTIVE_TEXT_DARK,
  ACTIVE_TEXT_LIGHT,
  PLACEHOLDER_COLOR_DARK,
  RED,
  RED_FILL,
  TBANK,
} from "@/lib/colors";
import { CHIP_SHELL_CLASS } from "@/components/selection-chip";
import { cn } from "@/lib/utils";
import { DEFAULT_TIMEZONE, detectDeviceTimezone } from "@/lib/timezone";
import { useDisplayTimezone } from "@/components/timezone-context";
import { useIntegrationsEnabled } from "@/hooks/use-integrations-enabled";

function pushErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Браузер не разрешил уведомления. Разрешите их в настройках и нажмите ещё раз.";
  }
  return error instanceof Error ? error.message : "Не удалось включить уведомления";
}

const NOTIFICATION_WEEKDAY_OPTIONS = [
  { value: "0", label: "Понедельник" },
  { value: "1", label: "Вторник" },
  { value: "2", label: "Среда" },
  { value: "3", label: "Четверг" },
  { value: "4", label: "Пятница" },
  { value: "5", label: "Суббота" },
  { value: "6", label: "Воскресенье" },
];

function NotificationClockFields({
  time,
  timezone,
  disabled,
  onTimeChange,
  onTimezoneChange,
}: {
  time: string;
  timezone: string;
  disabled: boolean;
  onTimeChange: (value: string) => void;
  onTimezoneChange: (value: string) => void;
}) {
  return (
    <div className="flex w-full items-end gap-2">
      <div className="w-[7.5rem] shrink-0">
        <FormField label="Время">
          <TimeInput
            className="w-full"
            value={time}
            disabled={disabled}
            onChange={(value) => {
              const normalized = normalizeTimeInput(value);
              if (normalized) onTimeChange(normalized);
            }}
          />
        </FormField>
      </div>
      <div className="min-w-0 flex-1">
        <FormField label="Часовой пояс">
          <TxTimezoneField value={timezone} onChange={onTimezoneChange} />
        </FormField>
      </div>
    </div>
  );
}

function NotificationFrequencyField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const frequency = normalizeActualizationFrequency(value);
  const index = ACTUALIZATION_FREQUENCY_OPTIONS.findIndex((option) => option.value === frequency);
  return (
    <FormField label="Частота">
      <ArrowStepper
        label={actualizationFrequencyLabel(frequency)}
        prevLabel="Чаще"
        nextLabel="Реже"
        prevDisabled={index <= 0}
        nextDisabled={index >= ACTUALIZATION_FREQUENCY_OPTIONS.length - 1}
        disabled={disabled}
        onPrev={() => onChange(shiftActualizationFrequency(frequency, -1))}
        onNext={() => onChange(shiftActualizationFrequency(frequency, 1))}
      />
    </FormField>
  );
}

const CABINET_AUTH_PRIMARY_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

const RESET_DIALOG_CLASS = cn(
  "w-full border-0 gap-0 overflow-hidden flex flex-col p-0",
  "bg-black md:bg-[#25243F]",
  "sm:max-w-[600px] max-h-[90vh] rounded-[9px]",
  "max-md:fixed max-md:inset-0 max-md:z-50 max-md:m-0 max-md:h-dvh max-md:max-h-none max-md:max-w-none",
  "max-md:rounded-none max-md:shadow-none",
);

const RESET_DIALOG_BUTTON_CLASS = "rounded-lg border-0 max-md:min-h-12 max-md:w-full max-md:text-base";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_PHOTO_DIM = 1024;
const ALLOWED_PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"];

function formatSize(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} МБ`;
}

function formatTokenCount(value: number) {
  return new Intl.NumberFormat("ru-RU").format(Math.max(0, Math.round(value)));
}

function formatCreditCountMicro(micro: number) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Math.max(0, (micro || 0) / 1_000_000));
}

function CabinetCard({
  title,
  headerAction,
  children,
  className,
}: {
  title?: React.ReactNode;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      {title ? (
        <div className={cn(headerAction && "flex flex-wrap items-center justify-between gap-x-4 gap-y-2")}>
          <h3 className="flex min-w-0 items-center gap-2 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95 md:text-2xl md:font-medium md:leading-normal md:tracking-normal">
            {title}
          </h3>
          {headerAction}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export default function CabinetPage() {
  const router = useRouter();
  const toast = useToast();
  const { isDesktop } = useSidebar();
  const { data: session } = useSession();
  const { refresh: refreshAccountingStart, setDateSetupComplete } = useAccountingStart();
  const {
    checked: integrationsFeatureChecked,
    enabled: integrationsEnabled,
  } = useIntegrationsEnabled();
  const [profile, setProfile] = useState<UserMeOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [firstName, setFirstName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [timezoneAuto, setTimezoneAuto] = useState(true);
  const deviceTimezone = useMemo(() => detectDeviceTimezone(), []);
  const { refresh: refreshTimezone } = useDisplayTimezone();
  const { refresh: refreshBaseCurrency } = useBaseCurrency();
  const [baseCurrency, setBaseCurrency] = useState("RUB");
  const [currencies, setCurrencies] = useState<CurrencyOut[]>([]);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [restoreModalOpen, setRestoreModalOpen] = useState(false);

  const [exporting, setExporting] = useState(false);

  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetConfirmStep, setResetConfirmStep] = useState<1 | 2>(1);
  const [resetting, setResetting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [integrations, setIntegrations] = useState<UserIntegrationOut[] | null>(null);
  const [tbankOpening, setTbankOpening] = useState(false);
  const [tbankSetupOpen, setTbankSetupOpen] = useState(false);
  const [tbankIntegrationId, setTbankIntegrationId] = useState<number | null>(null);

  const [aiConnection, setAiConnection] = useState<AiConnectionOut | null>(null);
  const [aiKeyInput, setAiKeyInput] = useState("");
  const [aiModel, setAiModel] = useState("deepseek-chat");
  const [aiSaving, setAiSaving] = useState(false);

  const [yandexConnection, setYandexConnection] = useState<AiConnectionOut | null>(null);
  const [yandexKeyInput, setYandexKeyInput] = useState("");
  const [yandexFolderId, setYandexFolderId] = useState("");
  const [yandexModel, setYandexModel] = useState("yandexgpt/latest");
  const [yandexSaving, setYandexSaving] = useState(false);
  /** Независимое раскрытие плашек провайдеров AI. */
  const [expandedAiProviders, setExpandedAiProviders] = useState({
    deepseek: false,
    yandex: false,
  });
  const aiHashExpandDoneRef = useRef(false);
  const [aiProvidersLoaded, setAiProvidersLoaded] = useState(false);
  const [aiUsage, setAiUsage] = useState<AiTokenUsageOut | null>(null);
  const [aiUsageUnavailable, setAiUsageUnavailable] = useState(false);
  const deepseekByokUsage = aiUsage?.byok_by_provider?.deepseek;
  const yandexByokUsage = aiUsage?.byok_by_provider?.yandex;
  const platformUsedCredits = Math.round((aiUsage?.platform_used_credits_micro ?? 0) / 1_000_000);
  const monthlyLimitCredits = Math.round(
    (aiUsage?.monthly_limit_credits_micro ?? 0) / 1_000_000
  );
  const platformLimitPercent =
    aiUsage && aiUsage.monthly_limit_credits_micro > 0
      ? Math.min(
          100,
          Math.round(
            (aiUsage.platform_used_credits_micro / aiUsage.monthly_limit_credits_micro) * 100
          )
        )
      : 0;
  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettingsOut | null>(null);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [pushSetupReady, setPushSetupReady] = useState(false);
  const [pushSetupFailed, setPushSetupFailed] = useState(false);
  const [pushDeviceSubscribed, setPushDeviceSubscribed] = useState<boolean | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | null>(null);
  const [pushDeviceBusy, setPushDeviceBusy] = useState(false);

  const toggleAiProvider = (id: "deepseek" | "yandex") => {
    setExpandedAiProviders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const quotaExhaustedWarningShownRef = useRef<string | null>(null);
  useEffect(() => {
    if (!aiUsage?.quota_exhausted) {
      quotaExhaustedWarningShownRef.current = null;
      return;
    }
    const key = `${aiUsage.platform_used_credits_micro}|${aiUsage.monthly_limit_credits_micro}`;
    if (quotaExhaustedWarningShownRef.current === key) return;
    quotaExhaustedWarningShownRef.current = key;
    toast.warning({
      title: "Месячный лимит кредитов исчерпан",
      text: "Можно сохранить свой API-ключ ниже.",
    });
  }, [aiUsage, toast]);

  useEffect(() => {
    loadProfile();
  }, []);

  useEffect(() => {
    let active = true;
    fetchCurrencies()
      .then((list) => {
        if (!active) return;
        const sorted = [...list].sort((a, b) => {
          if (a.iso_char_code === "RUB") return -1;
          if (b.iso_char_code === "RUB") return 1;
          return a.iso_char_code.localeCompare(b.iso_char_code);
        });
        setCurrencies(sorted);
      })
      .catch(() => {
        if (active) setCurrencies([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!integrationsFeatureChecked) return;
    if (!integrationsEnabled) {
      setIntegrations(null);
      return;
    }
    fetchIntegrations()
      .then(setIntegrations)
      .catch(() => setIntegrations([]));
  }, [integrationsFeatureChecked, integrationsEnabled]);

  useEffect(() => {
    fetchNotificationSettings()
      .then(setNotificationSettings)
      .catch(() =>
        setNotificationSettings({
          push_subscribed: false,
          vapid_configured: false,
        })
      );
  }, []);

  const vapidConfigured = notificationSettings?.vapid_configured ?? false;

  // Safari/iOS требуют, чтобы pushManager.subscribe() вызывался из жеста
  // пользователя без сетевых await перед ним, поэтому VAPID-ключ и SW
  // прогреваем заранее, как только открыли настройки уведомлений.
  useEffect(() => {
    if (!vapidConfigured || !isWebPushSupported()) {
      setPushSetupReady(false);
      setPushSetupFailed(false);
      return;
    }
    let cancelled = false;
    setPushSetupFailed(false);
    void warmPushSetup(async () => (await fetchVapidPublicKey()).public_key)
      .then((setup) => {
        if (cancelled) return;
        setPushSetupReady(Boolean(setup));
      })
      .catch(() => {
        if (cancelled) return;
        setPushSetupReady(false);
        setPushSetupFailed(true);
        toast.error({
          title: "Не удалось подготовить уведомления",
          text: "Проверьте соединение и обновите страницу.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [vapidConfigured, toast]);

  // Проверяем, подписано ли именно это устройство, и восстанавливаем
  // подписку на сервере, если локальная подписка осталась, а записи нет.
  useEffect(() => {
    if (!vapidConfigured || !isWebPushSupported()) return;
    let cancelled = false;
    setPushPermission(getPushPermission());
    void (async () => {
      try {
        const local = await getLocalPushSubscription();
        if (cancelled) return;
        setPushDeviceSubscribed(Boolean(local));
        if (local) {
          try {
            const next = await subscribePush(local);
            if (!cancelled) setNotificationSettings(next);
          } catch {
            // Сервер недоступен — не блокируем настройки.
          }
        }
      } catch {
        if (!cancelled) setPushDeviceSubscribed(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [vapidConfigured]);

  const handleEnablePushOnDevice = () => {
    // subscribeBrowserPush вызывается синхронно в обработчике клика —
    // до любых сетевых await, иначе Safari не покажет запрос разрешения.
    const setup = getCachedPushSetup();
    if (!setup) {
      toast.warning({
        title: "Подождите немного",
        text: "Подготовка ещё не завершена — подождите секунду и нажмите ещё раз.",
      });
      void warmPushSetup(async () => (await fetchVapidPublicKey()).public_key)
        .then((warm) => setPushSetupReady(Boolean(warm)))
        .catch(() => {
          setPushSetupFailed(true);
          toast.error({
            title: "Не удалось подготовить уведомления",
            text: "Проверьте соединение и обновите страницу.",
          });
        });
      return;
    }
    const subscriptionPromise = subscribeBrowserPush(setup);
    void (async () => {
      setPushDeviceBusy(true);
      try {
        const subscription = await subscriptionPromise;
        const next = await subscribePush(subscription);
        setNotificationSettings(next);
        setPushDeviceSubscribed(true);
        setPushPermission(getPushPermission());
      } catch (e) {
        setPushPermission(getPushPermission());
        toast.error({ title: "Не удалось включить уведомления", text: pushErrorMessage(e) });
      } finally {
        setPushDeviceBusy(false);
      }
    })();
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchAiDeepseekConnection()
        .then((conn) => {
          if (cancelled) return;
          setAiConnection(conn);
          if (conn.default_model) setAiModel(conn.default_model);
        })
        .catch(() => {
          if (!cancelled) setAiConnection(null);
        }),
      fetchAiYandexConnection()
        .then((conn) => {
          if (cancelled) return;
          setYandexConnection(conn);
          if (conn.default_model) setYandexModel(conn.default_model);
          if (conn.folder_id) setYandexFolderId(conn.folder_id);
        })
        .catch(() => {
          if (!cancelled) setYandexConnection(null);
        }),
      fetchAiTokenUsage()
        .then((usage) => {
          if (cancelled) return;
          setAiUsage(usage);
          setAiUsageUnavailable(false);
        })
        .catch((e) => {
          if (cancelled) return;
          setAiUsage(null);
          setAiUsageUnavailable(true);
          toast.error({
            title: "Не удалось загрузить расход токенов",
            text: e instanceof Error ? e.message : "Попробуйте обновить страницу позже.",
          });
        }),
    ]).finally(() => {
      if (!cancelled) setAiProvidersLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [toast]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#ai-settings") return;
    const el = document.getElementById("ai-settings");
    if (el) {
      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [loading]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#ai-settings") return;
    if (!aiProvidersLoaded || aiHashExpandDoneRef.current) return;
    aiHashExpandDoneRef.current = true;
    if (!aiConnection?.has_key) {
      setExpandedAiProviders((prev) => ({ ...prev, deepseek: true }));
    } else if (!yandexConnection?.has_key) {
      setExpandedAiProviders((prev) => ({ ...prev, yandex: true }));
    }
  }, [aiProvidersLoaded, aiConnection?.has_key, yandexConnection?.has_key]);

  const handleSaveAiKey = async () => {
    if (!aiKeyInput.trim()) return;
    setAiSaving(true);
    try {
      const conn = await putAiDeepseekConnection({
        api_key: aiKeyInput.trim(),
        default_model: aiModel,
      });
      setAiConnection(conn);
      setAiKeyInput("");
      toast.success({ title: "Ключ сохранён", text: "API-ключ DeepSeek сохранён." });
    } catch (e) {
      toast.error({
        title: "Не удалось сохранить ключ",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setAiSaving(false);
    }
  };

  const handleDeleteAiKey = async () => {
    setAiSaving(true);
    try {
      const conn = await deleteAiDeepseekConnection();
      setAiConnection(conn);
      toast.success({ title: "Ключ удалён", text: "API-ключ DeepSeek удалён." });
    } catch (e) {
      toast.error({
        title: "Не удалось удалить ключ",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setAiSaving(false);
    }
  };

  const handleSaveYandexKey = async () => {
    if (!yandexKeyInput.trim() || !yandexFolderId.trim()) return;
    setYandexSaving(true);
    try {
      const conn = await putAiYandexConnection({
        api_key: yandexKeyInput.trim(),
        folder_id: yandexFolderId.trim(),
        default_model: yandexModel,
      });
      setYandexConnection(conn);
      setYandexKeyInput("");
      if (conn.folder_id) setYandexFolderId(conn.folder_id);
      toast.success({ title: "Ключ сохранён", text: "Ключ Яндекс AI Studio сохранён." });
    } catch (e) {
      toast.error({
        title: "Не удалось сохранить ключ",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setYandexSaving(false);
    }
  };

  const handleDeleteYandexKey = async () => {
    setYandexSaving(true);
    try {
      const conn = await deleteAiYandexConnection();
      setYandexConnection(conn);
      toast.success({ title: "Ключ удалён", text: "Ключ Яндекс AI Studio удалён." });
    } catch (e) {
      toast.error({
        title: "Не удалось удалить ключ",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setYandexSaving(false);
    }
  };

  const openResetConfirm = () => {
    setResetConfirmStep(1);
    setResetConfirmOpen(true);
  };

  const handleResetConfirmStep1 = () => {
    setResetConfirmStep(2);
  };

  const handleResetConfirmStep2 = async () => {
    setResetting(true);
    try {
      await resetAllUserData();
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem("finapp-date-setup-complete");
      }
      setDateSetupComplete(false);
      await refreshAccountingStart();
      setResetConfirmOpen(false);
      setResetConfirmStep(1);
      setProfile(null);
      loadProfile();
      toast.success({ title: "Данные сброшены", text: "Все данные учётной записи удалены." });
    } catch (e) {
      toast.error({
        title: "Не удалось сбросить данные",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setResetting(false);
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    try {
      const { csv, filename } = await buildExportCsv();
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success({ title: "Данные экспортированы", text: "Файл с данными сохранён на устройство." });
    } catch (e) {
      toast.error({
        title: "Не удалось экспортировать данные",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    } finally {
      setExporting(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut({ redirect: false });
      router.replace("/login");
    } catch {
      setSigningOut(false);
      toast.error({ title: "Не удалось выйти из аккаунта", text: "Попробуйте ещё раз." });
    }
  };

  useEffect(() => {
    return () => {
      if (photoPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(photoPreview);
      }
    };
  }, [photoPreview]);

  const getProfilePhotoPreview = () =>
    profile?.photo_url && isUserPhotoEndpoint(profile.photo_url)
      ? null
      : profile?.photo_url ?? null;

  useEffect(() => {
    let active = true;
    const refreshProviderProfile = async () => {
      try {
        const updated = await fetchUserMe();
        if (!active) return;
        setProfile(updated);
        setFirstName(updated.first_name ?? "");
        setBirthDate(updated.birth_date ?? "");
        if (photoFile) return;
        if (updated.photo_url && isUserPhotoEndpoint(updated.photo_url)) {
          const blobUrl = await fetchUserPhotoAsBlob();
          if (active) setPhotoPreview(blobUrl);
          else if (blobUrl) URL.revokeObjectURL(blobUrl);
        } else {
          setPhotoPreview(updated.photo_url);
        }
      } catch {
        // The cabinet keeps its existing data if refresh is unavailable.
      }
    };
    window.addEventListener("finatic-profile-updated", refreshProviderProfile);
    return () => {
      active = false;
      window.removeEventListener("finatic-profile-updated", refreshProviderProfile);
    };
  }, [photoFile]);

  const loadProfile = async () => {
    setLoading(true);
    try {
      const me = await fetchUserMe();
      setProfile(me);
      setFirstName(me.first_name || "");
      setBirthDate(me.birth_date || "");
      setTimezone(me.timezone || DEFAULT_TIMEZONE);
      setTimezoneAuto(Boolean(me.timezone_auto));
      setBaseCurrency((me.base_currency || "RUB").toUpperCase());
      if (!photoPreview?.startsWith("blob:")) {
        if (me.photo_url && isUserPhotoEndpoint(me.photo_url)) {
          const blobUrl = await fetchUserPhotoAsBlob();
          if (blobUrl) setPhotoPreview(blobUrl);
          else setPhotoPreview(null);
        } else {
          setPhotoPreview(me.photo_url || null);
        }
      }
    } catch (err) {
      toast.error({
        title: "Не удалось загрузить профиль",
        text: err instanceof Error ? err.message : "Попробуйте обновить страницу.",
      });
    } finally {
      setLoading(false);
    }
  };

  const showPhotoError = (text: string) => {
    toast.error({ title: "Не удалось загрузить фотографию", text });
  };

  const handlePhotoChange = (file: File | null) => {
    if (photoPreview?.startsWith("blob:")) {
      URL.revokeObjectURL(photoPreview);
    }
    if (!file) {
      setPhotoFile(null);
      if (profile?.photo_url && isUserPhotoEndpoint(profile.photo_url)) {
        fetchUserPhotoAsBlob().then((blobUrl) => {
          setPhotoPreview(blobUrl ?? null);
        });
      } else {
        setPhotoPreview(getProfilePhotoPreview());
      }
      if (photoInputRef.current) photoInputRef.current.value = "";
      return;
    }
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      showPhotoError("Разрешены PNG, JPG или WEBP.");
      setPhotoFile(null);
      setPhotoPreview(getProfilePhotoPreview());
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      showPhotoError(`Размер фотографии не больше ${formatSize(MAX_PHOTO_BYTES)}.`);
      setPhotoFile(null);
      setPhotoPreview(getProfilePhotoPreview());
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const image = new window.Image();
    image.onload = () => {
      if (image.width > MAX_PHOTO_DIM || image.height > MAX_PHOTO_DIM) {
        showPhotoError(`Разрешение не больше ${MAX_PHOTO_DIM}px.`);
        URL.revokeObjectURL(objectUrl);
        setPhotoFile(null);
        setPhotoPreview(getProfilePhotoPreview());
        return;
      }
      setPhotoFile(file);
      setPhotoPreview(objectUrl);
    };
    image.onerror = () => {
      showPhotoError("Неверный формат изображения.");
      URL.revokeObjectURL(objectUrl);
      setPhotoFile(null);
      setPhotoPreview(getProfilePhotoPreview());
    };
    image.src = objectUrl;
  };

  const uploadPhotoFile = useCallback(async (file: File) => {
    setUploadingPhoto(true);
    try {
      const updated = await uploadUserPhoto(file);
      setPhotoFile(null);
      setProfile(updated);
      if (photoPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(photoPreview);
      }
      const blobUrl = await fetchUserPhotoAsBlob();
      setPhotoPreview(blobUrl ?? null);
      toast.success({ title: "Фотография загружена", text: "Фотография профиля обновлена." });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("user-photo-updated"));
      }
      if (photoInputRef.current) photoInputRef.current.value = "";
    } catch (err) {
      toast.error({
        title: "Не удалось загрузить фотографию",
        text: err instanceof Error ? err.message : "Попробуйте ещё раз.",
      });
    } finally {
      setUploadingPhoto(false);
    }
  }, [photoPreview, toast]);

  useEffect(() => {
    if (!photoFile) return;
    uploadPhotoFile(photoFile);
  }, [photoFile, uploadPhotoFile]);

  const saveProfileRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const PROFILE_DEBOUNCE_MS = 600;

  useEffect(() => {
    if (!profile) return;
    const fn = firstName.trim() || null;
    const bd = birthDate || null;
    const tz = timezoneAuto ? profile.timezone ?? DEFAULT_TIMEZONE : timezone;
    const currency = (baseCurrency || "RUB").toUpperCase();
    if (
      fn === (profile.first_name ?? null) &&
      bd === (profile.birth_date ?? null) &&
      timezoneAuto === Boolean(profile.timezone_auto) &&
      tz === (profile.timezone ?? DEFAULT_TIMEZONE) &&
      currency === (profile.base_currency ?? "RUB").toUpperCase()
    ) {
      return;
    }
    if (!firstName.trim()) return;

    if (saveProfileRef.current) clearTimeout(saveProfileRef.current);
    saveProfileRef.current = setTimeout(() => {
      saveProfileRef.current = null;
      setSaving(true);
      const payload: UserProfileUpdate = {
        first_name: fn || null,
        birth_date: bd || null,
        timezone: tz,
        timezone_auto: timezoneAuto,
        base_currency: currency,
      };
      updateUserProfile(payload)
        .then(async (updated) => {
          setProfile(updated);
          setFirstName(updated.first_name ?? "");
          setBirthDate(updated.birth_date ?? "");
          setTimezone(updated.timezone || DEFAULT_TIMEZONE);
          setTimezoneAuto(Boolean(updated.timezone_auto));
          setBaseCurrency((updated.base_currency || currency).toUpperCase());
          await Promise.all([refreshTimezone(), refreshBaseCurrency()]);
        })
        .catch((err) => {
          toast.error({
            title: "Не удалось обновить профиль",
            text: err instanceof Error ? err.message : "Попробуйте ещё раз.",
          });
        })
        .finally(() => setSaving(false));
    }, PROFILE_DEBOUNCE_MS);

    return () => {
      if (saveProfileRef.current) {
        clearTimeout(saveProfileRef.current);
        saveProfileRef.current = null;
      }
    };
  }, [
    firstName,
    birthDate,
    timezone,
    timezoneAuto,
    baseCurrency,
    profile,
    refreshTimezone,
    refreshBaseCurrency,
  ]);

  const photoUrl = photoPreview;

  const tbankRow = integrations?.find((i) => i.provider === "TBANK_INVEST");
  const tbankInvestConnected =
    integrations !== null &&
    Boolean(tbankRow?.tbank_wizard_import_completed_at);
  const tbankBlockTitleColor = tbankInvestConnected
    ? ACTIVE_TEXT_LIGHT
    : ACTIVE_TEXT_DARK;

  return (
    <main
      className={cn(
        "min-h-screen",
        isDesktop ? "px-8 py-8" : "px-0 pb-2 pt-0"
      )}
    >
      {!isDesktop ? (
        <header
          data-screen-header
          className="sticky top-0 z-30 -mx-4 flex items-center gap-3 bg-black px-4 pb-2 pt-4"
        >
          <IconButton
            type="button"
            appearance="default"
            aria-label="Назад"
            onClick={() => router.push("/dashboard")}
          >
            <Image
              src="/images/navigation/expand.png"
              width={20}
              height={20}
              alt=""
              unoptimized
              className="size-5 rotate-90"
            />
          </IconButton>
          <h1 className="min-w-0 flex-1 truncate text-[22px] font-semibold leading-[26px] tracking-[-0.4px] text-white">
            Личный кабинет
          </h1>
        </header>
      ) : null}

      <div
        className={cn(
          "flex w-full flex-col",
          isDesktop ? "gap-12" : "gap-8 pt-4"
        )}
        style={{
          opacity: loading ? 0 : 1,
          transition: "opacity 0.3s ease-in-out",
        }}
      >
        {/* Профиль */}
        <CabinetCard>
          <div className="flex flex-col items-stretch gap-4 md:flex-row md:items-start md:gap-6">
            {/* Фото: на мобилке компактнее и над полями */}
            <div className="relative mx-auto w-fit shrink-0 md:mx-0">
              <div
                className="relative h-28 w-28 cursor-pointer overflow-hidden rounded-[10px] transition-all group md:h-[200px] md:w-[200px] md:rounded-lg"
                onClick={() => !uploadingPhoto && photoInputRef.current?.click()}
              >
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt="Фото профиля"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center"
                    style={{ backgroundColor: "rgba(93,95,215,0.22)" }}
                  >
                    <Camera
                      className="size-8 md:size-12"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    />
                  </div>
                )}
                <div className="pointer-events-none absolute inset-0 hidden items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100 md:flex">
                  <Upload className="size-8 text-white" />
                </div>
                <div
                  className="pointer-events-none absolute bottom-1.5 right-1.5 grid size-8 place-items-center rounded-full md:hidden"
                  style={{ backgroundColor: "rgba(0,0,0,0.55)" }}
                  aria-hidden
                >
                  <Camera className="size-4 text-white" strokeWidth={1.75} />
                </div>
                {uploadingPhoto && (
                  <div
                    className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[10px] md:rounded-lg"
                    style={{ backgroundColor: "rgba(0,0,0,0.6)" }}
                  >
                    <span className="text-sm text-white">Загрузка...</span>
                  </div>
                )}
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept={ALLOWED_PHOTO_TYPES.join(",")}
                className="hidden"
                onChange={(e) => handlePhotoChange(e.target.files?.[0] ?? null)}
              />
            </div>

            <div className="grid min-w-0 flex-1 gap-4">
              {saving && (
                <p className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Сохранение...
                </p>
              )}
              <TextField
                label="Как к вам обращаться"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
              <DateField
                label="Дата рождения"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                max={new Date().toISOString().split("T")[0]}
              />
            </div>
          </div>
        </CabinetCard>

        {profile && (
          <CabinetCard title="Способы входа">
            <CabinetSignInMethods key={profile.id} profile={profile} onUpdated={setProfile} />
          </CabinetCard>
        )}

        <CabinetCard
          title={
            <>
              <Clock3D className="size-7 shrink-0" />
              Часовой пояс
            </>
          }
          headerAction={
            <div className="flex items-center gap-3">
              <label htmlFor="cabinet-timezone-auto" className="text-sm" style={{ color: ACTIVE_TEXT_DARK }}>
                Автоопределение
              </label>
              <Switch id="cabinet-timezone-auto" checked={timezoneAuto} onCheckedChange={setTimezoneAuto} />
            </div>
          }
        >
          <div className="rounded-[10px] p-4" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
              <span className="shrink-0 text-base" style={{ color: ACTIVE_TEXT_DARK }}>Часовой пояс</span>
              <div className="min-w-0 md:flex-1 md:max-w-xs">
                {isDesktop ? (
                  <TimezoneSelector
                    value={timezoneAuto ? deviceTimezone : timezone}
                    onChange={setTimezone}
                    disabled={timezoneAuto}
                  />
                ) : (
                  <TxTimezoneField
                    value={timezoneAuto ? deviceTimezone : timezone}
                    onChange={setTimezone}
                    disabled={timezoneAuto}
                    placeholder="Выбрать"
                  />
                )}
              </div>
            </div>
          </div>
        </CabinetCard>

        <CabinetCard
          title={
            <>
              <span className="flex size-7 shrink-0 items-center justify-center">
                <CurrencyChip code={baseCurrency} />
              </span>
              Базовая валюта
            </>
          }
        >
          <div className="rounded-[10px] p-4" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
              <div className="min-w-0">
                <span className="block text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                  Валюта отображения итогов
                </span>
                <span className="mt-1 block text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Остатки, капитал, отчёты, планы и бюджеты пересчитываются в неё.
                  Операции и счета остаются в своих валютах.
                </span>
              </div>
              <div className="min-w-0 md:w-64 md:shrink-0">
                <SelectField
                  label=""
                  value={baseCurrency}
                  disabled={saving || currencies.length === 0}
                  onValueChange={(value) => {
                    setBaseCurrency(value);
                  }}
                  options={
                    currencies.length > 0
                      ? currencies.map((currency) => ({
                          value: currency.iso_char_code,
                          label: (
                            <span className="flex min-w-0 items-center gap-2">
                              <CurrencyChip
                                code={currency.iso_char_code}
                                className="shrink-0"
                              />
                              <span className="truncate">{currency.name}</span>
                            </span>
                          ),
                        }))
                      : [{ value: baseCurrency, label: baseCurrency }]
                  }
                />
              </div>
            </div>
          </div>
        </CabinetCard>

        <CabinetCard
          title={
            <>
              <NotificationsBell3D className="size-7 shrink-0" animated={false} />
              Уведомления
            </>
          }
        >
          <div className="space-y-4">
            {notificationSettings && !notificationSettings.vapid_configured ? (
              <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Push на сервере ещё не настроен.
              </p>
            ) : null}
            {notificationSettings && notificationSettings.vapid_configured ? (
              <div
                className="space-y-3 overflow-hidden rounded-[10px] p-4"
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
                {!isWebPushSupported() || isIosNonStandalone() ? (
                  <div className="min-w-0 space-y-1">
                    <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                      Системные уведомления
                    </p>
                    <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Этот браузер не показывает системные уведомления. На iPhone откройте
                      приложение с экрана «Домой» (Добавить на экран «Домой»), в обычной вкладке
                      Safari push недоступен.
                    </p>
                  </div>
                ) : pushPermission === "denied" ? (
                  <div className="min-w-0 space-y-1">
                    <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                      Системные уведомления
                    </p>
                    <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Уведомления запрещены в настройках браузера или системы. Разрешите их для
                      приложения и обновите страницу.
                    </p>
                  </div>
                ) : pushDeviceSubscribed === true ? (
                  <div className="flex items-center gap-2">
                    <CircleCheck
                      className="size-5 shrink-0"
                      strokeWidth={2}
                      aria-hidden
                      style={{ color: ACCENT }}
                    />
                    <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                      Уведомления на этом устройстве подключены
                    </p>
                  </div>
                ) : pushDeviceSubscribed === null ? (
                  <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    Проверка подписки на этом устройстве…
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                      <p className="min-w-0 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                        Включите уведомления, чтобы получать напоминания и прочие сообщения от
                        Финатика. Состав уведомлений можно настроить индивидуально после включения
                      </p>
                      {!pushSetupFailed ? (
                        <Button
                          type="button"
                          variant="authPrimary"
                          className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
                          style={CABINET_AUTH_PRIMARY_STYLE}
                          disabled={pushDeviceBusy || notificationBusy || !pushSetupReady}
                          onClick={handleEnablePushOnDevice}
                        >
                          <NotificationsBell3D className="size-6 shrink-0" />
                          {pushDeviceBusy
                            ? "Подключение…"
                            : !pushSetupReady
                              ? "Подготовка…"
                              : "Включить уведомления"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
            {pushDeviceSubscribed === true ? (
              [
                {
                  key: "actualization_reminders_enabled" as const,
                  title: "Актуализация счетов",
                  description: "Уведомления о счетах и активах, которые пора актуализировать.",
                },
                {
                  key: "planned_payment_reminders_enabled" as const,
                  title: "Горящие платежи",
                  description: "Уведомления о сегодняшних и просроченных платежах.",
                },
                {
                  key: "upcoming_payment_reminders_enabled" as const,
                  title: "Ближайшие платежи",
                  description: "Уведомления о платежах в ближайшие дни.",
                },
                {
                  key: "budget_reminders_enabled" as const,
                  title: "Выполнение бюджетов",
                  description: "Уведомления о статусе ваших бюджетов.",
                },
                {
                  key: "deposit_reminders_enabled" as const,
                  title: "Окончание вклада",
                  description: "Уведомления о скором окончании срока вклада.",
                },
                {
                  key: "period_summary_reminders_enabled" as const,
                  title: "Финансовые результаты",
                  description: "Уведомления о финансовых итогах прошедшей недели/месяца.",
                },
              ] as const
            ).map((row) => {
              const enabled = Boolean(notificationSettings?.[row.key]);
              const saveSchedule = (payload: Parameters<typeof updateNotificationSettings>[0]) => {
                void (async () => {
                  setNotificationBusy(true);
                  try {
                    setNotificationSettings(await updateNotificationSettings(payload));
                  } catch (e) {
                    toast.error({
                      title: "Не удалось сохранить настройки уведомлений",
                      text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
                    });
                  } finally {
                    setNotificationBusy(false);
                  }
                })();
              };
              return (
              <div
                key={row.key}
                className="space-y-3 overflow-hidden rounded-[10px] border-0 p-4 outline-none"
                style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
              >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                    {row.title}
                  </p>
                  <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    {row.description}
                  </p>
                </div>
                <Switch
                  checked={enabled}
                  disabled={notificationBusy || !notificationSettings}
                  onCheckedChange={(checked) => {
                    const shouldSubscribe =
                      checked &&
                      Boolean(notificationSettings?.vapid_configured) &&
                      isWebPushSupported();
                    const setup = shouldSubscribe ? getCachedPushSetup() : null;
                    // Safari/iOS: subscribe() должен стартовать из жеста пользователя,
                    // до любых сетевых await (PATCH настроек и т.п.).
                    const pushAttempt = setup
                      ? subscribeBrowserPush(setup).then(
                          (subscription) => ({ ok: true as const, subscription }),
                          (error: unknown) => ({ ok: false as const, error })
                        )
                      : null;
                    void (async () => {
                      setNotificationBusy(true);
                      try {
                        const next = await updateNotificationSettings({ [row.key]: checked });
                        setNotificationSettings(next);
                        const anyEnabled =
                          Boolean(next.actualization_reminders_enabled) ||
                          Boolean(next.planned_payment_reminders_enabled) ||
                          Boolean(next.upcoming_payment_reminders_enabled) ||
                          Boolean(next.budget_reminders_enabled) ||
                          Boolean(next.deposit_reminders_enabled) ||
                          Boolean(next.period_summary_reminders_enabled);
                        if (shouldSubscribe) {
                          try {
                            let subscription;
                            if (pushAttempt) {
                              const result = await pushAttempt;
                              if (!result.ok) throw result.error;
                              subscription = result.subscription;
                            } else {
                              const warm = await warmPushSetup(
                                async () => (await fetchVapidPublicKey()).public_key
                              );
                              if (!warm) throw new Error("Push недоступен в этом браузере");
                              subscription = await subscribeBrowserPush(warm);
                            }
                            setNotificationSettings(await subscribePush(subscription));
                            setPushDeviceSubscribed(true);
                            setPushPermission(getPushPermission());
                          } catch (pushError) {
                            setPushPermission(getPushPermission());
                            toast.warning({
                              title: "Уведомления не подключены",
                              text: pushAttempt
                                ? pushErrorMessage(pushError)
                                : "Настройки сохранены. Чтобы подключить уведомления на этом устройстве, нажмите кнопку «Включить уведомления на этом устройстве».",
                            });
                          }
                        } else if (!anyEnabled && next.push_subscribed) {
                          const endpoint = await unsubscribeBrowserPush();
                          if (endpoint) {
                            setNotificationSettings(await unsubscribePush(endpoint));
                          }
                          setPushDeviceSubscribed(false);
                        }
                      } catch (e) {
                        toast.error({
                          title: "Не удалось изменить уведомления",
                          text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
                        });
                      } finally {
                        setNotificationBusy(false);
                      }
                    })();
                  }}
                />
              </div>
              {enabled && notificationSettings ? (
                <div className="grid gap-3">
                  {row.key === "actualization_reminders_enabled" ? (
                    <NotificationClockFields
                      time={notificationSettings.actualization_reminder_time ?? "08:00"}
                      timezone={notificationSettings.actualization_reminder_timezone ?? DEFAULT_TIMEZONE}
                      disabled={notificationBusy}
                      onTimeChange={(value) => saveSchedule({ actualization_reminder_time: value })}
                      onTimezoneChange={(value) =>
                        saveSchedule({ actualization_reminder_timezone: value })
                      }
                    />
                  ) : null}
                  {row.key === "planned_payment_reminders_enabled" ? (
                    <>
                      <NotificationClockFields
                        time={notificationSettings.planned_payment_reminder_time ?? "08:00"}
                        timezone={notificationSettings.planned_payment_reminder_timezone ?? DEFAULT_TIMEZONE}
                        disabled={notificationBusy}
                        onTimeChange={(value) => saveSchedule({ planned_payment_reminder_time: value })}
                        onTimezoneChange={(value) =>
                          saveSchedule({ planned_payment_reminder_timezone: value })
                        }
                      />
                      <NotificationFrequencyField
                        value={notificationSettings.planned_payment_reminder_repeat ?? "DAILY"}
                        disabled={notificationBusy}
                        onChange={(value) =>
                          saveSchedule({ planned_payment_reminder_repeat: value })
                        }
                      />
                    </>
                  ) : null}
                  {row.key === "upcoming_payment_reminders_enabled" ? (
                    <>
                      <NotificationClockFields
                        time={notificationSettings.upcoming_payment_reminder_time ?? "20:00"}
                        timezone={notificationSettings.upcoming_payment_reminder_timezone ?? DEFAULT_TIMEZONE}
                        disabled={notificationBusy}
                        onTimeChange={(value) => saveSchedule({ upcoming_payment_reminder_time: value })}
                        onTimezoneChange={(value) =>
                          saveSchedule({ upcoming_payment_reminder_timezone: value })
                        }
                      />
                      <SelectField
                        label="За сколько дней"
                        value={String(notificationSettings.upcoming_payment_horizon_days ?? 3)}
                        onValueChange={(value) =>
                          saveSchedule({ upcoming_payment_horizon_days: Number(value) })
                        }
                        options={[
                          { value: "1", label: "За 1 день" },
                          { value: "2", label: "За 2 дня" },
                          { value: "3", label: "За 3 дня" },
                        ]}
                        disabled={notificationBusy}
                      />
                    </>
                  ) : null}
                  {row.key === "deposit_reminders_enabled" ? (
                    <>
                      <NotificationClockFields
                        time={notificationSettings.deposit_reminder_time ?? "08:00"}
                        timezone={notificationSettings.deposit_reminder_timezone ?? DEFAULT_TIMEZONE}
                        disabled={notificationBusy}
                        onTimeChange={(value) => saveSchedule({ deposit_reminder_time: value })}
                        onTimezoneChange={(value) =>
                          saveSchedule({ deposit_reminder_timezone: value })
                        }
                      />
                      <SelectField
                        label="Предупредить заранее"
                        value={String(notificationSettings.deposit_reminder_advance_days ?? 3)}
                        onValueChange={(value) =>
                          saveSchedule({ deposit_reminder_advance_days: Number(value) })
                        }
                        options={[
                          { value: "1", label: "За 1 день" },
                          { value: "3", label: "За 3 дня" },
                          { value: "7", label: "За 7 дней" },
                          { value: "14", label: "За 14 дней" },
                        ]}
                        disabled={notificationBusy}
                      />
                    </>
                  ) : null}
                  {row.key === "period_summary_reminders_enabled" ? (
                    <>
                      <NotificationClockFields
                        time={notificationSettings.period_summary_time ?? "08:00"}
                        timezone={notificationSettings.period_summary_timezone ?? DEFAULT_TIMEZONE}
                        disabled={notificationBusy}
                        onTimeChange={(value) => saveSchedule({ period_summary_time: value })}
                        onTimezoneChange={(value) =>
                          saveSchedule({ period_summary_timezone: value })
                        }
                      />
                      <SelectField
                        label="Какие итоги"
                        value={notificationSettings.period_summary_frequency ?? "BOTH"}
                        onValueChange={(value) =>
                          saveSchedule({ period_summary_frequency: value })
                        }
                        options={[
                          { value: "WEEKLY", label: "Раз в неделю" },
                          { value: "MONTHLY", label: "В конце месяца" },
                          { value: "BOTH", label: "Раз в неделю и в конце месяца" },
                        ]}
                        disabled={notificationBusy}
                      />
                      {notificationSettings.period_summary_frequency !== "MONTHLY" ? (
                        <SelectField
                          label="День недели"
                          value={String(notificationSettings.period_summary_weekday ?? 0)}
                          onValueChange={(value) =>
                            saveSchedule({ period_summary_weekday: Number(value) })
                          }
                          options={NOTIFICATION_WEEKDAY_OPTIONS}
                          disabled={notificationBusy}
                        />
                      ) : null}
                    </>
                  ) : null}
                </div>
              ) : null}
              </div>
              );
            }) : null}
          </div>
        </CabinetCard>

        {/* AI providers */}
        <CabinetCard
          title={
            <>
              <picture className="flex shrink-0">
                <source
                  media="(prefers-reduced-motion: no-preference)"
                  srcSet="/images/navigation/assistant-blink.webp"
                />
                <Image
                  src="/images/navigation/assistant.png"
                  width={28}
                  height={28}
                  alt=""
                  unoptimized
                  className="size-7 object-contain"
                />
              </picture>
              AI-чат
            </>
          }
        >
          <div id="ai-settings" className="scroll-mt-6 space-y-4">
            <div
              className="space-y-2 overflow-hidden rounded-[10px] p-4"
              style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
            >
              {aiUsageUnavailable ? (
                <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Нет данных о расходе токенов
                </p>
              ) : !aiProvidersLoaded ? (
                <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Загрузка…
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className="text-2xl font-semibold leading-tight tracking-tight md:text-3xl"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      {formatTokenCount(platformUsedCredits)}
                      {monthlyLimitCredits > 0
                        ? ` / ${formatTokenCount(monthlyLimitCredits)}`
                        : ""}
                    </p>
                    {monthlyLimitCredits > 0 ? (
                      <span
                        className={cn(CHIP_SHELL_CLASS, "tabular-nums")}
                        style={{
                          backgroundColor: aiUsage?.quota_exhausted
                            ? RED_FILL
                            : "rgba(127, 92, 255, 0.18)",
                          color: aiUsage?.quota_exhausted ? RED : "#B7A8FF",
                        }}
                      >
                        <span className="font-semibold">{platformLimitPercent}%</span>
                      </span>
                    ) : null}
                  </div>
                  {aiUsage && aiUsage.monthly_limit_credits_micro > 0 ? (
                    <div
                      className="h-2 overflow-hidden rounded-full"
                      style={{ backgroundColor: "rgba(108, 93, 215, 0.22)" }}
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={aiUsage.monthly_limit_credits_micro}
                      aria-valuenow={Math.min(
                        aiUsage.platform_used_credits_micro,
                        aiUsage.monthly_limit_credits_micro
                      )}
                      aria-label="Расход месячного лимита кредитов"
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(
                            100,
                            (aiUsage.platform_used_credits_micro /
                              aiUsage.monthly_limit_credits_micro) *
                              100
                          )}%`,
                          backgroundColor: aiUsage.quota_exhausted ? "#FB4C4F" : ACCENT,
                        }}
                      />
                    </div>
                  ) : null}
                </>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-start">
              {/* DeepSeek */}
              <div className="flex min-w-0 w-full flex-col gap-2">
                <button
                  type="button"
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-4 py-4 text-left transition-[background-color,border-color] duration-200",
                    !aiConnection?.has_key &&
                      !aiConnection?.platform_available &&
                      "border-2 border-solid"
                  )}
                  style={
                    aiConnection?.has_key || aiConnection?.platform_available
                      ? {
                          background:
                            "linear-gradient(135deg, #483BA6 0%, #6C5DD7 55%, #9487F3 100%)",
                        }
                      : {
                          borderColor: ACCENT,
                          backgroundColor: "rgba(108, 93, 215, 0.08)",
                        }
                  }
                  aria-expanded={expandedAiProviders.deepseek}
                  onClick={() => toggleAiProvider("deepseek")}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/ai-providers/deepseek-icon.svg"
                    alt=""
                    className="size-10 shrink-0 sm:size-12"
                    style={{ filter: "brightness(0) invert(1)" }}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl"
                      style={{
                        color:
                          aiConnection?.has_key || aiConnection?.platform_available
                            ? "#FFFFFF"
                            : ACTIVE_TEXT_DARK,
                      }}
                    >
                      DeepSeek
                    </p>
                    {aiConnection?.has_key || aiConnection?.platform_available ? (
                      <div
                        className="mt-1 flex items-center gap-1.5 text-sm font-normal"
                        style={{ color: "rgba(255,255,255,0.9)" }}
                      >
                        <CircleCheck className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                        <span>
                          {aiConnection?.has_key ? "Свой ключ" : "Ключ приложения"}
                        </span>
                      </div>
                    ) : (
                      <p
                        className="mt-1 text-sm font-normal"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        Нажмите, чтобы добавить ключ
                      </p>
                    )}
                  </div>
                  <ChevronDown
                    className={cn(
                      "size-5 shrink-0 transition-transform duration-200",
                      expandedAiProviders.deepseek && "rotate-180"
                    )}
                    strokeWidth={1.5}
                    style={{
                      color:
                        aiConnection?.has_key || aiConnection?.platform_available
                          ? "rgba(255,255,255,0.85)"
                          : PLACEHOLDER_COLOR_DARK,
                    }}
                  />
                </button>
                {expandedAiProviders.deepseek ? (
                  <div
                    className="w-full min-w-0 space-y-4 overflow-hidden rounded-[10px] p-4"
                    style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                  >
                    {aiConnection?.has_key ? (
                      <div className="space-y-1">
                        <p
                          className="text-sm font-normal"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          Расход токенов по ключу за месяц
                        </p>
                        <p
                          className="text-xl font-semibold leading-tight tracking-tight"
                          style={{ color: ACTIVE_TEXT_DARK }}
                        >
                          {formatTokenCount(deepseekByokUsage?.used_tokens ?? 0)} токенов
                        </p>
                        <p
                          className="text-xs font-normal"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          Запросы: {formatTokenCount(deepseekByokUsage?.prompt_tokens ?? 0)} ·
                          Ответы: {formatTokenCount(deepseekByokUsage?.completion_tokens ?? 0)}
                          {deepseekByokUsage && deepseekByokUsage.credits_micro > 0
                            ? ` · ${formatCreditCountMicro(deepseekByokUsage.credits_micro)} кр.`
                            : ""}
                        </p>
                      </div>
                    ) : null}
                    <p
                      className="text-sm font-normal"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      Ключ проверяется запросом к DeepSeek и хранится в зашифрованном
                      виде.
                      {aiConnection?.has_key
                        ? " Можно заменить ключ новым."
                        : ""}
                    </p>
                    <TextField
                      label="API-ключ"
                      type="password"
                      autoComplete="off"
                      value={aiKeyInput}
                      onChange={(e) => setAiKeyInput(e.target.value)}
                      placeholder={
                        aiConnection?.has_key
                          ? "•••••••• (введите новый, чтобы заменить)"
                          : "sk-…"
                      }
                    />
                    <SelectField
                      label="Модель по умолчанию"
                      value={aiModel}
                      onValueChange={setAiModel}
                      options={DEEPSEEK_MODELS.map((m) => ({
                        value: m.value,
                        label: m.label,
                      }))}
                      placeholder="Модель"
                    />
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                      <Button
                        type="button"
                        variant="authPrimary"
                        className="w-full rounded-lg border-0 text-sm sm:w-auto"
                        style={CABINET_AUTH_PRIMARY_STYLE}
                        disabled={aiSaving || !aiKeyInput.trim()}
                        onClick={() => void handleSaveAiKey()}
                      >
                        {aiSaving ? "Сохранение…" : "Сохранить ключ"}
                      </Button>
                      {aiConnection?.has_key ? (
                        <Button
                          type="button"
                          variant="glass"
                          className="w-full rounded-lg text-sm sm:w-auto"
                          disabled={aiSaving}
                          onClick={() => void handleDeleteAiKey()}
                        >
                          Удалить ключ
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Yandex */}
              <div className="flex min-w-0 w-full flex-col gap-2">
                <button
                  type="button"
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-4 py-4 text-left transition-[background-color,border-color] duration-200",
                    !yandexConnection?.has_key &&
                      !yandexConnection?.platform_available &&
                      "border-2 border-solid"
                  )}
                  style={
                    yandexConnection?.has_key || yandexConnection?.platform_available
                      ? {
                          background:
                            "linear-gradient(135deg, #483BA6 0%, #6C5DD7 55%, #9487F3 100%)",
                        }
                      : {
                          borderColor: ACCENT,
                          backgroundColor: "rgba(108, 93, 215, 0.08)",
                        }
                  }
                  aria-expanded={expandedAiProviders.yandex}
                  onClick={() => toggleAiProvider("yandex")}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/ai-providers/yandex-icon.svg"
                    alt=""
                    className="size-10 shrink-0 sm:size-12"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl"
                      style={{
                        color:
                          yandexConnection?.has_key || yandexConnection?.platform_available
                            ? "#FFFFFF"
                            : ACTIVE_TEXT_DARK,
                      }}
                    >
                      Яндекс
                    </p>
                    {yandexConnection?.has_key || yandexConnection?.platform_available ? (
                      <div
                        className="mt-1 flex items-center gap-1.5 text-sm font-normal"
                        style={{ color: "rgba(255,255,255,0.9)" }}
                      >
                        <CircleCheck className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                        <span>
                          {yandexConnection?.has_key ? "Свой ключ" : "Ключ приложения"}
                        </span>
                      </div>
                    ) : (
                      <p
                        className="mt-1 text-sm font-normal"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        Нажмите, чтобы добавить ключ
                      </p>
                    )}
                  </div>
                  <ChevronDown
                    className={cn(
                      "size-5 shrink-0 transition-transform duration-200",
                      expandedAiProviders.yandex && "rotate-180"
                    )}
                    strokeWidth={1.5}
                    style={{
                      color:
                        yandexConnection?.has_key || yandexConnection?.platform_available
                          ? "rgba(255,255,255,0.85)"
                          : PLACEHOLDER_COLOR_DARK,
                    }}
                  />
                </button>
                {expandedAiProviders.yandex ? (
                  <div
                    className="w-full min-w-0 space-y-4 overflow-hidden rounded-[10px] p-4"
                    style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
                  >
                    {yandexConnection?.has_key ? (
                      <div className="space-y-1">
                        <p
                          className="text-sm font-normal"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          Расход токенов по ключу за месяц
                        </p>
                        <p
                          className="text-xl font-semibold leading-tight tracking-tight"
                          style={{ color: ACTIVE_TEXT_DARK }}
                        >
                          {formatTokenCount(yandexByokUsage?.used_tokens ?? 0)} токенов
                        </p>
                        <p
                          className="text-xs font-normal"
                          style={{ color: PLACEHOLDER_COLOR_DARK }}
                        >
                          Запросы: {formatTokenCount(yandexByokUsage?.prompt_tokens ?? 0)} · Ответы:{" "}
                          {formatTokenCount(yandexByokUsage?.completion_tokens ?? 0)}
                          {yandexByokUsage && yandexByokUsage.credits_micro > 0
                            ? ` · ${formatCreditCountMicro(yandexByokUsage.credits_micro)} кр.`
                            : ""}
                        </p>
                      </div>
                    ) : null}
                    <p
                      className="text-sm font-normal"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      API-ключ из AI Studio и Folder ID каталога (из URL{" "}
                      <span className="whitespace-nowrap">
                        aistudio.yandex.ru/platform/folders/…
                      </span>
                      ). Ключ проверяется и хранится зашифрованным.
                    </p>
                    <TextField
                      label="Folder ID"
                      autoComplete="off"
                      value={yandexFolderId}
                      onChange={(e) => setYandexFolderId(e.target.value)}
                      placeholder="b1g…"
                    />
                    <TextField
                      label="API-ключ"
                      type="password"
                      autoComplete="off"
                      value={yandexKeyInput}
                      onChange={(e) => setYandexKeyInput(e.target.value)}
                      placeholder={
                        yandexConnection?.has_key
                          ? "•••••••• (введите новый, чтобы заменить)"
                          : "AQVN…"
                      }
                    />
                    <SelectField
                      label="Модель по умолчанию"
                      value={yandexModel}
                      onValueChange={setYandexModel}
                      options={YANDEX_MODELS.map((m) => ({
                        value: m.value,
                        label: m.label,
                      }))}
                      placeholder="Модель"
                    />
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                      <Button
                        type="button"
                        variant="authPrimary"
                        className="w-full rounded-lg border-0 text-sm sm:w-auto"
                        style={CABINET_AUTH_PRIMARY_STYLE}
                        disabled={
                          yandexSaving ||
                          !yandexKeyInput.trim() ||
                          !yandexFolderId.trim()
                        }
                        onClick={() => void handleSaveYandexKey()}
                      >
                        {yandexSaving ? "Сохранение…" : "Сохранить ключ"}
                      </Button>
                      {yandexConnection?.has_key ? (
                        <Button
                          type="button"
                          variant="glass"
                          className="w-full rounded-lg text-sm sm:w-auto"
                          disabled={yandexSaving}
                          onClick={() => void handleDeleteYandexKey()}
                        >
                          Удалить ключ
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </CabinetCard>

        {/* Интеграции (FIN-198: скрыты, пока выключатель на сервере выключен) */}
        {integrationsFeatureChecked && integrationsEnabled && (
          <>
            <CabinetCard title="Интеграции">
          <div className="space-y-4">
            <div
              className={cn(
                "flex flex-col gap-3 rounded-lg px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
                !tbankInvestConnected && "border-2 border-solid"
              )}
              style={
                tbankInvestConnected
                  ? { backgroundColor: TBANK }
                  : { borderColor: TBANK, backgroundColor: "transparent" }
              }
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p
                  className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl"
                  style={{ color: tbankBlockTitleColor }}
                >
                  Т-Инвестиции
                </p>
                {tbankInvestConnected && (
                  <div
                    className="flex items-center gap-1.5 text-sm font-normal"
                    style={{ color: ACTIVE_TEXT_LIGHT }}
                  >
                    <CircleCheck className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                    <span>Подключено</span>
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-col items-stretch justify-center sm:shrink-0 sm:items-end">
                {integrations === null ? (
                  <p
                    className="text-sm font-medium sm:text-right"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    Загрузка…
                  </p>
                ) : tbankInvestConnected && tbankRow ? (
                  <Button
                    asChild
                    variant="authPrimary"
                    className="w-full rounded-lg border-0 text-sm sm:w-auto"
                    style={CABINET_AUTH_PRIMARY_STYLE}
                  >
                    <Link href={`/cabinet/integrations/${tbankRow.id}`}>
                      Настроить Т-Инвестиции
                    </Link>
                  </Button>
                ) : tbankRow ? (
                  <Button
                    type="button"
                    variant="authPrimary"
                    className="w-full rounded-lg border-0 text-sm sm:w-auto"
                    style={CABINET_AUTH_PRIMARY_STYLE}
                    onClick={() => {
                      setTbankIntegrationId(tbankRow.id);
                      setTbankSetupOpen(true);
                    }}
                  >
                    Продолжить подключение
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="authPrimary"
                    disabled={tbankOpening}
                    className="w-full rounded-lg border-0 text-sm sm:w-auto"
                    style={CABINET_AUTH_PRIMARY_STYLE}
                    onClick={async () => {
                      setTbankOpening(true);
                      try {
                        const row = await createOrGetTbankIntegration(false);
                        setIntegrations((prev) => {
                          const list = prev ?? [];
                          if (list.some((x) => x.id === row.id)) return list;
                          return [...list, row];
                        });
                        setTbankIntegrationId(row.id);
                        setTbankSetupOpen(true);
                      } catch (e) {
                        toast.error({
                          title: "Не удалось открыть интеграцию",
                          text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
                        });
                      } finally {
                        setTbankOpening(false);
                      }
                    }}
                  >
                    {tbankOpening ? "Открытие…" : "Подключить Т-Инвестиции"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </CabinetCard>

            {tbankIntegrationId != null && (
              <TbankInvestConnectModal
                open={tbankSetupOpen}
                onOpenChange={setTbankSetupOpen}
                tbankIntegrationId={tbankIntegrationId}
                onFinish={() => {
                  setTbankSetupOpen(false);
                  void fetchIntegrations()
                    .then(setIntegrations)
                    .catch(() => {});
                  router.push(`/cabinet/integrations/${tbankIntegrationId}`);
                }}
              />
            )}
          </>
        )}

        {/* Данные: экспорт и восстановление из резервной копии */}
        <CabinetCard
          title={
            <>
              <Image
                src="/images/ui/copy.png"
                width={28}
                height={28}
                alt=""
                unoptimized
                className="size-7 shrink-0 object-contain"
              />
              Данные
            </>
          }
        >
          <div className="space-y-3">
            <div
              className="flex flex-col gap-3 overflow-hidden rounded-[10px] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
            >
              <div className="min-w-0 space-y-1">
                <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                  Экспорт данных
                </p>
                <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Скачайте резервную копию активов, транзакций, планов и настроек.
                </p>
              </div>
              <Button
                type="button"
                variant="authPrimary"
                className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
                style={CABINET_AUTH_PRIMARY_STYLE}
                disabled={exporting}
                onClick={handleExportData}
              >
                <Image
                  src="/images/ui/data-export.png"
                  width={24}
                  height={24}
                  alt=""
                  unoptimized
                  className="size-6 shrink-0 object-contain"
                />
                {exporting ? "Экспорт..." : "Экспортировать"}
              </Button>
            </div>

            <div
              className="flex flex-col gap-3 overflow-hidden rounded-[10px] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}
            >
              <div className="min-w-0 space-y-1">
                <p className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                  Восстановление из резервной копии
                </p>
                <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Загрузите сохранённую резервную копию и восстановите данные.
                </p>
              </div>
              <Button
                type="button"
                variant="authPrimary"
                className="h-11 w-full shrink-0 rounded-lg border-0 px-5 text-sm sm:w-auto"
                style={CABINET_AUTH_PRIMARY_STYLE}
                onClick={() => setRestoreModalOpen(true)}
              >
                <Image
                  src="/images/ui/data-import.png"
                  width={24}
                  height={24}
                  alt=""
                  unoptimized
                  className="size-6 shrink-0 object-contain"
                />
                Восстановить
              </Button>
            </div>

            {profile && (
              <CabinetDeleteAccount
                hasPassword={Boolean(profile.has_password)}
                onReset={openResetConfirm}
              />
            )}
          </div>
        </CabinetCard>

        {/* Подтверждение сброса данных: 2 шага */}
        <Dialog open={resetConfirmOpen} onOpenChange={(open) => { if (!resetting) { setResetConfirmOpen(open); if (!open) setResetConfirmStep(1); } }}>
          <DialogContent
            showCloseButton={false}
            title={resetConfirmStep === 1 ? "Начать сначала?" : "Подтвердите ещё раз"}
            containerClassName="max-md:flex max-md:flex-col max-md:overflow-hidden"
            contentWrapperClassName="max-md:min-h-0 max-md:flex-1 max-md:py-0"
            className={RESET_DIALOG_CLASS}
          >
            <DialogHeader className="shrink-0 gap-2 px-6 pb-4 pt-6 text-left max-md:px-4 max-md:pb-3 max-md:pt-[calc(1rem+env(safe-area-inset-top,0px))]">
              <div className="flex items-start justify-between gap-3">
                <DialogTitle
                  className="min-w-0 flex-1 text-2xl font-medium leading-tight md:text-[32px]"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {resetConfirmStep === 1 ? "Начать сначала?" : "Подтвердите ещё раз"}
                </DialogTitle>
                <div className="shrink-0">
                  <IconButton
                    type="button"
                    aria-label="Закрыть модальное окно"
                    disabled={resetting}
                    onClick={() => {
                      if (resetting) return;
                      setResetConfirmOpen(false);
                      setResetConfirmStep(1);
                    }}
                  >
                    <Image
                      src="/images/chat-controls/close.png"
                      alt=""
                      width={20}
                      height={20}
                      unoptimized
                      className="size-5 object-contain"
                    />
                  </IconButton>
                </div>
              </div>
            </DialogHeader>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-6 pb-2 max-md:px-4">
              <div className="space-y-4 text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                {resetConfirmStep === 1 ? (
                  <>
                    <p>
                      Будут безвозвратно удалены все ваши данные: активы и обязательства, транзакции и планы,
                      добавленные контрагенты и категории, изменения контрагентов и категорий, загруженные картинки,
                      дата начала учета. Вы вернётесь к окну онбординга.
                    </p>
                    <p className="font-medium" style={{ color: RED }}>
                      Продолжить?
                    </p>
                  </>
                ) : (
                  <p>
                    Для окончательного подтверждения нажмите «Начать сначала» ещё раз.
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-col gap-2 px-6 pb-6 pt-2 max-md:px-4 max-md:pb-[calc(12px+env(safe-area-inset-bottom,0px))] max-md:pt-3 md:flex-row md:flex-wrap md:items-center md:justify-end">
              {resetConfirmStep === 1 ? (
                <>
                  <Button
                    type="button"
                    variant="glass"
                    className={RESET_DIALOG_BUTTON_CLASS}
                    style={AUTH_GLASS_STYLE}
                    onClick={() => {
                      setResetConfirmOpen(false);
                      setResetConfirmStep(1);
                    }}
                    disabled={resetting}
                  >
                    Отмена
                  </Button>
                  <Button
                    type="button"
                    variant="authPrimary"
                    className={RESET_DIALOG_BUTTON_CLASS}
                    style={DANGER_PRIMARY_STYLE}
                    onClick={handleResetConfirmStep1}
                  >
                    Продолжить
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="glass"
                    className={RESET_DIALOG_BUTTON_CLASS}
                    style={AUTH_GLASS_STYLE}
                    onClick={() => setResetConfirmStep(1)}
                    disabled={resetting}
                  >
                    Назад
                  </Button>
                  <Button
                    type="button"
                    variant="authPrimary"
                    className={RESET_DIALOG_BUTTON_CLASS}
                    style={DANGER_PRIMARY_STYLE}
                    onClick={handleResetConfirmStep2}
                    disabled={resetting}
                  >
                    {resetting ? "Сброс..." : "Начать сначала"}
                  </Button>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>

        <RestoreFromBackupModal
          open={restoreModalOpen}
          onOpenChange={setRestoreModalOpen}
          onSuccess={async () => {
            setDateSetupComplete(true);
            await Promise.all([
              refreshAccountingStart(),
              refreshTimezone(),
              refreshBaseCurrency(),
            ]);
            setProfile(null);
            loadProfile();
          }}
        />

        <div className="md:hidden">
          <Button
            type="button"
            variant="glass"
            className="h-11 w-full rounded-lg border-0 px-5 text-sm"
            style={
              {
                "--glass-bg": "rgba(215, 93, 172, 0.22)",
                "--glass-bg-hover": "rgba(215, 93, 172, 0.32)",
              } as React.CSSProperties
            }
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            <Image
              src="/images/navigation/logout.png"
              width={24}
              height={24}
              alt=""
              unoptimized
              className="size-6 shrink-0 object-contain"
            />
            {signingOut ? "Выход..." : "Выйти из аккаунта"}
          </Button>
        </div>
      </div>

    </main>
  );
}
