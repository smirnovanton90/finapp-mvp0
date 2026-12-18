"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bot, Camera, ChevronDown, LogOut, Upload, CheckCircle2, CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { TextField, DateField, SelectField } from "@/components/ui/form-field";
import { TimezoneSelector } from "@/components/timezone-selector";
import { Tooltip } from "@/components/ui/tooltip";
import { Switch } from "@/components/ui/switch";
import { useSidebar } from "@/components/ui/sidebar-context";
import {
  fetchUserMe,
  updateUserProfile,
  uploadUserPhoto,
  fetchUserPhotoAsBlob,
  createTelegramLinkCode,
  getTelegramStatus,
  unlinkTelegram,
  resetAllUserData,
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
} from "@/lib/api";
import { DEEPSEEK_MODELS, YANDEX_MODELS } from "@/lib/ai-chat-providers";
import { useAccountingStart } from "@/components/accounting-start-context";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RestoreFromBackupModal } from "@/components/restore-from-backup-modal";
import { ImportAccountsOperationsModal } from "@/components/import-accounts-operations-modal";
import { buildExportCsv } from "@/lib/data-export-import";
import {
  MODAL_BG,
  ACCENT,
  ACCENT_FILL_LIGHT_SOLID,
  ACTIVE_TEXT_DARK,
  ACTIVE_TEXT_LIGHT,
  PLACEHOLDER_COLOR_DARK,
  TBANK,
} from "@/lib/colors";
import { cn } from "@/lib/utils";
import { DEFAULT_TIMEZONE, detectDeviceTimezone } from "@/lib/timezone";
import { useDisplayTimezone } from "@/components/timezone-context";

const CABINET_AUTH_PRIMARY_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_PHOTO_DIM = 1024;
const ALLOWED_PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"];

function formatSize(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} МБ`;
}

function formatTokenCount(value: number) {
  return new Intl.NumberFormat("ru-RU").format(Math.max(0, Math.round(value)));
}

/** Карточка как виджет «Чистые активы»: фиолетовая шапка + светлая заливка тела. */
const CABINET_CARD_HEADER_BG = "#4B4197";

function CabinetCard({
  title,
  children,
  className,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-[10px] border-0 outline-none",
        className
      )}
    >
      <div
        className="flex items-center gap-2 px-4 py-3 md:px-6 md:py-[18px]"
        style={{ backgroundColor: CABINET_CARD_HEADER_BG }}
      >
        <h3 className="flex min-w-0 flex-1 items-center gap-2 text-[22px] font-semibold leading-[23px] tracking-[-0.3px] text-white/95 md:text-2xl md:font-medium md:leading-normal md:tracking-normal">
          {title}
        </h3>
      </div>
      <div className="p-4 md:p-6" style={{ backgroundColor: ACCENT_FILL_LIGHT_SOLID }}>
        {children}
      </div>
    </div>
  );
}

export default function CabinetPage() {
  const router = useRouter();
  const { isDesktop } = useSidebar();
  const { data: session } = useSession();
  const { refresh: refreshAccountingStart, setDateSetupComplete } = useAccountingStart();
  const [profile, setProfile] = useState<UserMeOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [timezoneAuto, setTimezoneAuto] = useState(true);
  const deviceTimezone = useMemo(() => detectDeviceTimezone(), []);
  const { refresh: refreshTimezone } = useDisplayTimezone();

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [restoreModalOpen, setRestoreModalOpen] = useState(false);

  const [exporting, setExporting] = useState(false);

  const [telegramStatus, setTelegramStatus] = useState<{
    linked: boolean;
    notify_time: string;
    notify_enabled: boolean;
  } | null>(null);
  const [telegramLinkCode, setTelegramLinkCode] = useState<string | null>(null);
  const [telegramLoading, setTelegramLoading] = useState(false);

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
  const [aiError, setAiError] = useState<string | null>(null);

  const [yandexConnection, setYandexConnection] = useState<AiConnectionOut | null>(null);
  const [yandexKeyInput, setYandexKeyInput] = useState("");
  const [yandexFolderId, setYandexFolderId] = useState("");
  const [yandexModel, setYandexModel] = useState("yandexgpt/latest");
  const [yandexSaving, setYandexSaving] = useState(false);
  const [yandexError, setYandexError] = useState<string | null>(null);
  /** Независимое раскрытие плашек провайдеров AI. */
  const [expandedAiProviders, setExpandedAiProviders] = useState({
    deepseek: false,
    yandex: false,
  });
  const aiHashExpandDoneRef = useRef(false);
  const [aiProvidersLoaded, setAiProvidersLoaded] = useState(false);
  const [aiUsage, setAiUsage] = useState<AiTokenUsageOut | null>(null);
  const [aiUsageError, setAiUsageError] = useState<string | null>(null);

  const toggleAiProvider = (id: "deepseek" | "yandex") => {
    setExpandedAiProviders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    loadProfile();
    loadTelegramStatus();
  }, []);

  useEffect(() => {
    fetchIntegrations()
      .then(setIntegrations)
      .catch(() => setIntegrations([]));
  }, []);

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
          setAiUsageError(null);
        })
        .catch((e) => {
          if (cancelled) return;
          setAiUsage(null);
          setAiUsageError(
            e instanceof Error ? e.message : "Не удалось загрузить расход токенов"
          );
        }),
    ]).finally(() => {
      if (!cancelled) setAiProvidersLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const loadTelegramStatus = async () => {
    try {
      const s = await getTelegramStatus();
      setTelegramStatus({
        linked: s.linked,
        notify_time: s.notify_time,
        notify_enabled: s.notify_enabled,
      });
    } catch {
      setTelegramStatus(null);
    }
  };

  const handleCreateTelegramCode = async () => {
    setTelegramLoading(true);
    setTelegramLinkCode(null);
    setError(null);
    try {
      const r = await createTelegramLinkCode();
      setTelegramLinkCode(r.code);
      setSuccess("Код создан. Отправьте его боту в течение 10 минут.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setTelegramLoading(false);
    }
  };

  const handleSaveAiKey = async () => {
    if (!aiKeyInput.trim()) return;
    setAiSaving(true);
    setAiError(null);
    setSuccess(null);
    try {
      const conn = await putAiDeepseekConnection({
        api_key: aiKeyInput.trim(),
        default_model: aiModel,
      });
      setAiConnection(conn);
      setAiKeyInput("");
      setSuccess("API-ключ DeepSeek сохранён.");
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "Не удалось сохранить ключ");
    } finally {
      setAiSaving(false);
    }
  };

  const handleDeleteAiKey = async () => {
    setAiSaving(true);
    setAiError(null);
    setSuccess(null);
    try {
      const conn = await deleteAiDeepseekConnection();
      setAiConnection(conn);
      setSuccess("API-ключ DeepSeek удалён.");
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "Не удалось удалить ключ");
    } finally {
      setAiSaving(false);
    }
  };

  const handleSaveYandexKey = async () => {
    if (!yandexKeyInput.trim() || !yandexFolderId.trim()) return;
    setYandexSaving(true);
    setYandexError(null);
    setSuccess(null);
    try {
      const conn = await putAiYandexConnection({
        api_key: yandexKeyInput.trim(),
        folder_id: yandexFolderId.trim(),
        default_model: yandexModel,
      });
      setYandexConnection(conn);
      setYandexKeyInput("");
      if (conn.folder_id) setYandexFolderId(conn.folder_id);
      setSuccess("Ключ Яндекс AI Studio сохранён.");
    } catch (e) {
      setYandexError(e instanceof Error ? e.message : "Не удалось сохранить ключ");
    } finally {
      setYandexSaving(false);
    }
  };

  const handleDeleteYandexKey = async () => {
    setYandexSaving(true);
    setYandexError(null);
    setSuccess(null);
    try {
      const conn = await deleteAiYandexConnection();
      setYandexConnection(conn);
      setSuccess("Ключ Яндекс AI Studio удалён.");
    } catch (e) {
      setYandexError(e instanceof Error ? e.message : "Не удалось удалить ключ");
    } finally {
      setYandexSaving(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    if (!confirm("Отвязать Telegram? Уведомления будут отключены.")) return;
    setTelegramLoading(true);
    setError(null);
    try {
      await unlinkTelegram();
      setTelegramLinkCode(null);
      setTelegramStatus({ linked: false, notify_time: "08:00", notify_enabled: true });
      setSuccess("Telegram отвязан.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setTelegramLoading(false);
    }
  };

  const openResetConfirm = () => {
    setResetConfirmStep(1);
    setResetConfirmOpen(true);
    setError(null);
  };

  const handleResetConfirmStep1 = () => {
    setResetConfirmStep(2);
  };

  const handleResetConfirmStep2 = async () => {
    setResetting(true);
    setError(null);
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
      loadTelegramStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка сброса данных.");
    } finally {
      setResetting(false);
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    setError(null);
    try {
      const { csv, filename } = await buildExportCsv();
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setSuccess("Данные экспортированы.");
      setTimeout(() => setSuccess(null), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка экспорта.");
    } finally {
      setExporting(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setError(null);
    try {
      await signOut({ redirect: false });
      router.replace("/login");
    } catch {
      setSigningOut(false);
      setError("Не удалось выйти из аккаунта.");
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
    profile?.photo_url && profile.photo_url.startsWith("http") && !profile.photo_url.includes("googleusercontent.com")
      ? null
      : profile?.photo_url ?? null;

  const loadProfile = async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await fetchUserMe();
      setProfile(me);
      setFirstName(me.first_name || "");
      setLastName(me.last_name || "");
      setBirthDate(me.birth_date || "");
      setTimezone(me.timezone || DEFAULT_TIMEZONE);
      setTimezoneAuto(Boolean(me.timezone_auto));
      if (!photoPreview?.startsWith("blob:")) {
        if (me.photo_url && me.photo_url.startsWith("http") && !me.photo_url.includes("googleusercontent.com")) {
          const blobUrl = await fetchUserPhotoAsBlob();
          if (blobUrl) setPhotoPreview(blobUrl);
          else setPhotoPreview(null);
        } else {
          setPhotoPreview(me.photo_url || null);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить профиль.");
    } finally {
      setLoading(false);
    }
  };

  const handlePhotoChange = (file: File | null) => {
    setPhotoError(null);
    if (photoPreview?.startsWith("blob:")) {
      URL.revokeObjectURL(photoPreview);
    }
    if (!file) {
      setPhotoFile(null);
      if (profile?.photo_url && !profile.photo_url.includes("googleusercontent.com")) {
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
      setPhotoError("Разрешены PNG, JPG или WEBP.");
      setPhotoFile(null);
      setPhotoPreview(getProfilePhotoPreview());
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError(`Размер фотографии не больше ${formatSize(MAX_PHOTO_BYTES)}.`);
      setPhotoFile(null);
      setPhotoPreview(getProfilePhotoPreview());
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      if (image.width > MAX_PHOTO_DIM || image.height > MAX_PHOTO_DIM) {
        setPhotoError(`Разрешение не больше ${MAX_PHOTO_DIM}px.`);
        URL.revokeObjectURL(objectUrl);
        setPhotoFile(null);
        setPhotoPreview(getProfilePhotoPreview());
        return;
      }
      setPhotoFile(file);
      setPhotoPreview(objectUrl);
    };
    image.onerror = () => {
      setPhotoError("Неверный формат изображения.");
      URL.revokeObjectURL(objectUrl);
      setPhotoFile(null);
      setPhotoPreview(getProfilePhotoPreview());
    };
    image.src = objectUrl;
  };

  const uploadPhotoFile = useCallback(async (file: File) => {
    setUploadingPhoto(true);
    setPhotoError(null);
    try {
      const updated = await uploadUserPhoto(file);
      setPhotoFile(null);
      setProfile(updated);
      if (photoPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(photoPreview);
      }
      const blobUrl = await fetchUserPhotoAsBlob();
      setPhotoPreview(blobUrl ?? null);
      setSuccess("Фотография успешно загружена.");
      setTimeout(() => setSuccess(null), 3000);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("user-photo-updated"));
      }
      if (photoInputRef.current) photoInputRef.current.value = "";
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Не удалось загрузить фотографию.");
    } finally {
      setUploadingPhoto(false);
    }
  }, [photoPreview]);

  useEffect(() => {
    if (!photoFile) return;
    uploadPhotoFile(photoFile);
  }, [photoFile, uploadPhotoFile]);

  const saveProfileRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const PROFILE_DEBOUNCE_MS = 600;

  useEffect(() => {
    if (!profile) return;
    const fn = firstName.trim() || null;
    const ln = lastName.trim() || null;
    const bd = birthDate || null;
    const tz = timezoneAuto ? profile.timezone ?? DEFAULT_TIMEZONE : timezone;
    if (
      fn === (profile.first_name ?? null) &&
      ln === (profile.last_name ?? null) &&
      bd === (profile.birth_date ?? null) &&
      timezoneAuto === Boolean(profile.timezone_auto) &&
      tz === (profile.timezone ?? DEFAULT_TIMEZONE)
    ) {
      return;
    }
    if (!firstName.trim()) return;

    if (saveProfileRef.current) clearTimeout(saveProfileRef.current);
    saveProfileRef.current = setTimeout(() => {
      saveProfileRef.current = null;
      setSaving(true);
      setError(null);
      setSuccess(null);
      const payload: UserProfileUpdate = {
        first_name: fn || null,
        last_name: ln || null,
        birth_date: bd || null,
        timezone: tz,
        timezone_auto: timezoneAuto,
      };
      updateUserProfile(payload)
        .then(async (updated) => {
          setProfile(updated);
          setFirstName(updated.first_name ?? "");
          setLastName(updated.last_name ?? "");
          setBirthDate(updated.birth_date ?? "");
          setTimezone(updated.timezone || DEFAULT_TIMEZONE);
          setTimezoneAuto(Boolean(updated.timezone_auto));
          await refreshTimezone();
          setSuccess("Профиль сохранён.");
          setTimeout(() => setSuccess(null), 3000);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : "Не удалось обновить профиль.");
        })
        .finally(() => setSaving(false));
    }, PROFILE_DEBOUNCE_MS);

    return () => {
      if (saveProfileRef.current) {
        clearTimeout(saveProfileRef.current);
        saveProfileRef.current = null;
      }
    };
  }, [firstName, lastName, birthDate, timezone, timezoneAuto, profile, refreshTimezone]);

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
          className="sticky top-0 z-30 -mx-4 flex items-center gap-3 bg-black px-4 pb-2"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 16px)" }}
        >
          <IconButton
            type="button"
            appearance="default"
            aria-label="Назад"
            onClick={() => router.push("/dashboard")}
          >
            <ArrowLeft className="size-4" strokeWidth={1.5} style={{ color: PLACEHOLDER_COLOR_DARK }} />
          </IconButton>
          <h1 className="min-w-0 flex-1 truncate text-[22px] font-semibold leading-[26px] tracking-[-0.4px] text-white">
            Личный кабинет
          </h1>
        </header>
      ) : null}

      <div
        className={cn(
          "flex w-full flex-col",
          isDesktop ? "gap-6" : "gap-4 pt-4"
        )}
        style={{
          opacity: loading ? 0 : 1,
          transition: "opacity 0.3s ease-in-out",
        }}
      >
        {(error || success) && (
          <div className="space-y-3">
            {error && (
              <div
                className="text-sm rounded-md border p-3"
                style={{
                  color: "#FB4C4F",
                  backgroundColor: "rgba(251, 76, 79, 0.08)",
                  borderColor: "rgba(251, 76, 79, 0.3)",
                }}
              >
                {error}
              </div>
            )}
            {success && (
              <div
                className="text-sm rounded-md border p-3"
                style={{
                  color: "#34D399",
                  backgroundColor: "rgba(52, 211, 153, 0.08)",
                  borderColor: "rgba(52, 211, 153, 0.3)",
                }}
              >
                {success}
              </div>
            )}
          </div>
        )}

        {/* Профиль */}
        <CabinetCard
          title={
            <>
              Профиль
              {profile?.google_sub ? (
                <Tooltip content="Профиль синхронизирован с Google аккаунтом">
                  <CheckCircle2
                    className="size-5 shrink-0"
                    style={{ color: "rgba(255,255,255,0.7)" }}
                  />
                </Tooltip>
              ) : null}
            </>
          }
        >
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
              {photoError && (
                <p className="mt-1 text-center text-xs md:text-left" style={{ color: "#FB4C4F" }}>
                  {photoError}
                </p>
              )}
            </div>

            <div className="grid min-w-0 flex-1 gap-4">
              {saving && (
                <p className="text-xs" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Сохранение...
                </p>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                <TextField
                  label="Имя"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
                <TextField
                  label="Фамилия"
                  name="profile-family-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  readOnly
                  onPointerDown={(event) => {
                    event.currentTarget.readOnly = false;
                  }}
                  onFocus={(event) => {
                    event.currentTarget.readOnly = false;
                  }}
                />
              </div>
              <DateField
                label="Дата рождения"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                max={new Date().toISOString().split("T")[0]}
              />
            </div>
          </div>
        </CabinetCard>

        <CabinetCard title="Часовой пояс">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <label className="text-base" style={{ color: ACTIVE_TEXT_DARK }}>
                Определять автоматически
              </label>
              <Switch checked={timezoneAuto} onCheckedChange={setTimezoneAuto} />
            </div>
            <TimezoneSelector
              value={timezoneAuto ? deviceTimezone : timezone}
              onChange={setTimezone}
              disabled={timezoneAuto}
            />
          </div>
        </CabinetCard>

        {/* AI providers */}
        <CabinetCard
          title={
            <>
              <Bot className="size-6 shrink-0" strokeWidth={1.5} aria-hidden />
              AI-чат
            </>
          }
        >
          <div id="ai-settings" className="scroll-mt-6 space-y-4">
            <div
              className="space-y-3 rounded-lg px-4 py-4"
              style={{
                backgroundColor: "#1B1A2E",
                border: "1px solid rgba(108, 93, 215, 0.28)",
              }}
            >
              <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                Расход токенов AI
              </p>
              {aiUsageError ? (
                <p className="text-sm font-normal" style={{ color: "#FB4C4F" }}>
                  {aiUsageError}
                </p>
              ) : !aiProvidersLoaded ? (
                <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                  Загрузка…
                </p>
              ) : (
                <>
                  <p
                    className="text-2xl font-semibold leading-tight tracking-tight md:text-3xl"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    {formatTokenCount(aiUsage?.used_tokens ?? 0)}
                  </p>
                  <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                    {aiUsage && aiUsage.quota_tokens > 0
                      ? `По ключу приложения: ${formatTokenCount(aiUsage.platform_used_tokens)} из ${formatTokenCount(aiUsage.quota_tokens)}`
                      : "Лимит ключа приложения не задан"}
                    {aiUsage && aiUsage.byok_used_tokens > 0
                      ? ` · своим ключом: ${formatTokenCount(aiUsage.byok_used_tokens)}`
                      : ""}
                  </p>
                  {aiUsage && aiUsage.quota_tokens > 0 ? (
                    <div
                      className="h-2 overflow-hidden rounded-full"
                      style={{ backgroundColor: "rgba(108, 93, 215, 0.22)" }}
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={aiUsage.quota_tokens}
                      aria-valuenow={Math.min(
                        aiUsage.platform_used_tokens,
                        aiUsage.quota_tokens
                      )}
                      aria-label="Расход лимита токенов"
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(
                            100,
                            (aiUsage.platform_used_tokens / aiUsage.quota_tokens) * 100
                          )}%`,
                          backgroundColor: aiUsage.quota_exhausted ? "#FB4C4F" : ACCENT,
                        }}
                      />
                    </div>
                  ) : null}
                  {aiUsage?.quota_exhausted ? (
                    <p className="text-sm font-normal" style={{ color: "#FB4C4F" }}>
                      Лимит токенов ключа приложения исчерпан. Можно сохранить свой
                      API-ключ ниже.
                    </p>
                  ) : aiUsage?.remaining_tokens != null ? (
                    <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Осталось {formatTokenCount(aiUsage.remaining_tokens)} токенов
                    </p>
                  ) : null}
                </>
              )}
            </div>

            <p className="text-sm font-normal" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              {aiConnection?.platform_available || yandexConnection?.platform_available
                ? "Чат работает на ключе приложения. Свой ключ DeepSeek или Яндекса можно сохранить ниже — тогда расход пойдёт с него и не будет списываться с лимита."
                : "Ключ приложения пока не задан. Сохраните свой ключ DeepSeek или Яндекса ниже, чтобы пользоваться чатом."}
            </p>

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
                    className="w-full min-w-0 space-y-4 rounded-lg px-4 py-4"
                    style={{
                      backgroundColor: "#1B1A2E",
                      border: "1px solid rgba(108, 93, 215, 0.28)",
                    }}
                  >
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
                    {aiError ? (
                      <p className="text-sm font-normal" style={{ color: "#FB4C4F" }}>
                        {aiError}
                      </p>
                    ) : null}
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
                    className="w-full min-w-0 space-y-4 rounded-lg px-4 py-4"
                    style={{
                      backgroundColor: "#1B1A2E",
                      border: "1px solid rgba(108, 93, 215, 0.28)",
                    }}
                  >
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
                    {yandexError ? (
                      <p className="text-sm font-normal" style={{ color: "#FB4C4F" }}>
                        {yandexError}
                      </p>
                    ) : null}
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

        {/* Интеграции */}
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
                      setError(null);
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
                        setError(
                          e instanceof Error ? e.message : "Не удалось открыть интеграцию."
                        );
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
          <ImportAccountsOperationsModal
            open={tbankSetupOpen}
            onOpenChange={setTbankSetupOpen}
            importSource="tbank_invest_api"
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

        {/* Telegram */}
        <CabinetCard title="Telegram">
          <div className="space-y-4">
            <p
              className="text-sm"
              style={{ color: PLACEHOLDER_COLOR_DARK }}
            >
              Уведомления о плановых и просроченных транзакциях. Отправка ошибок в тикет-систему.
            </p>
            {telegramStatus?.linked ? (
              <div className="space-y-2">
                <div
                  className="text-sm rounded-md border p-3"
                  style={{
                    color: "#34D399",
                    backgroundColor: "rgba(52, 211, 153, 0.08)",
                    borderColor: "rgba(52, 211, 153, 0.3)",
                  }}
                >
                  Подключено. Уведомления в {telegramStatus.notify_time}.
                </div>
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  className="w-full rounded-lg md:w-auto"
                  style={{
                    "--glass-bg": "rgba(239, 68, 68, 0.15)",
                    "--glass-bg-hover": "rgba(239, 68, 68, 0.3)",
                  } as React.CSSProperties}
                  onClick={handleUnlinkTelegram}
                  disabled={telegramLoading}
                >
                  Отвязать
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {telegramLinkCode ? (
                  <div className="space-y-2">
                    <p
                      className="text-sm"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      Отправьте боту в Telegram:
                    </p>
                    <code
                      className="block text-xl font-mono p-3 rounded-lg"
                      style={{
                        backgroundColor: "rgba(108, 93, 215, 0.2)",
                        color: ACTIVE_TEXT_DARK,
                      }}
                    >
                      /start {telegramLinkCode}
                    </code>
                    <p
                      className="text-xs"
                      style={{ color: PLACEHOLDER_COLOR_DARK }}
                    >
                      Код действителен 10 минут. После привязки обновите страницу.
                      {typeof process !== "undefined" &&
                        process.env?.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME && (
                          <>
                            {" "}
                            <a
                              href={`https://t.me/${process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME.replace(/^@/, "")}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline"
                            >
                              Открыть бота
                            </a>
                          </>
                        )}
                    </p>
                  </div>
                ) : null}
                <Button
                  type="button"
                  variant="authPrimary"
                  size="sm"
                  className="w-full rounded-lg border-0 md:w-auto"
                  style={
                    {
                      "--auth-primary-bg":
                        "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
                      "--auth-primary-bg-hover":
                        "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
                    } as React.CSSProperties
                  }
                  onClick={handleCreateTelegramCode}
                  disabled={telegramLoading}
                >
                  {telegramLoading ? "Создание..." : "Подключить Telegram"}
                </Button>
              </div>
            )}
          </div>
        </CabinetCard>

        {/* Данные: экспорт, импорт из файла, импорт из других приложений */}
        <CabinetCard title="Данные">
          <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:flex-wrap">
              <Button
                variant="authPrimary"
                className="w-full rounded-lg border-0 md:w-auto"
                disabled={exporting}
                style={
                  {
                    "--auth-primary-bg":
                      "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
                    "--auth-primary-bg-hover":
                      "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
                  } as React.CSSProperties
                }
                onClick={handleExportData}
              >
                {exporting ? "Экспорт..." : "Экспорт данных"}
              </Button>
              <Button
                variant="authPrimary"
                className="w-full rounded-lg border-0 md:w-auto"
                style={
                  {
                    "--auth-primary-bg":
                      "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
                    "--auth-primary-bg-hover":
                      "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
                  } as React.CSSProperties
                }
                onClick={() => setRestoreModalOpen(true)}
              >
                Восстановление из резервной копии
              </Button>
              <Button
                type="button"
                variant="glass"
                className="w-full rounded-lg border-0 md:ml-auto md:w-auto"
                style={
                  {
                    "--glass-bg": "rgba(239, 68, 68, 0.2)",
                    "--glass-bg-hover": "rgba(239, 68, 68, 0.4)",
                    color: "#EF4444",
                  } as React.CSSProperties
                }
                onClick={openResetConfirm}
              >
                Начать сначала
              </Button>
            </div>
          </div>
        </CabinetCard>

        {/* Подтверждение сброса данных: 2 шага */}
        <Dialog open={resetConfirmOpen} onOpenChange={(open) => { if (!resetting) { setResetConfirmOpen(open); if (!open) setResetConfirmStep(1); } }}>
          <DialogContent
            showCloseButton={!resetting}
            title={resetConfirmStep === 1 ? "Начать сначала?" : "Подтвердите ещё раз"}
            className={cn("border-0 rounded-[9px] max-w-md")}
            style={{ backgroundColor: MODAL_BG }}
          >
            <div className="space-y-4" style={{ color: ACTIVE_TEXT_DARK }}>
              {resetConfirmStep === 1 ? (
                <>
                  <p className="text-sm">
                    Будут безвозвратно удалены все ваши данные: активы и обязательства, транзакции и планы,
                    добавленные контрагенты и категории, изменения контрагентов и категорий, загруженные картинки,
                    подключение Telegram, дата начала учета. Вы вернётесь к окну онбординга.
                  </p>
                  <p className="text-sm font-medium" style={{ color: "#FB4C4F" }}>
                    Продолжить?
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm">
                    Для окончательного подтверждения нажмите «Начать сначала» ещё раз.
                  </p>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-4">
              {resetConfirmStep === 1 ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    className="rounded-lg"
                    onClick={() => setResetConfirmOpen(false)}
                    disabled={resetting}
                  >
                    Отмена
                  </Button>
                  <Button
                    type="button"
                    className="rounded-lg border-0"
                    style={{
                      backgroundColor: "rgba(239, 68, 68, 0.2)",
                      color: "#EF4444",
                    }}
                    onClick={handleResetConfirmStep1}
                  >
                    Продолжить
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    className="rounded-lg"
                    onClick={() => setResetConfirmStep(1)}
                    disabled={resetting}
                  >
                    Назад
                  </Button>
                  <Button
                    type="button"
                    className="rounded-lg border-0"
                    style={{
                      backgroundColor: "#EF4444",
                      color: "#fff",
                    }}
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
            await refreshAccountingStart();
            setProfile(null);
            loadProfile();
            loadTelegramStatus();
          }}
        />

        <CabinetCard title="Аккаунт">
          <div className="space-y-4">
            <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
              Завершить сессию на этом устройстве.
            </p>
            <Button
              type="button"
              variant="glass"
              className="w-full rounded-lg border-0 md:w-auto"
              style={
                {
                  "--glass-bg": "rgba(215, 93, 172, 0.22)",
                  "--glass-bg-hover": "rgba(215, 93, 172, 0.32)",
                } as React.CSSProperties
              }
              disabled={signingOut}
              onClick={() => void handleSignOut()}
            >
              <LogOut className="size-4" strokeWidth={1.5} />
              {signingOut ? "Выход..." : "Выйти из аккаунта"}
            </Button>
          </div>
        </CabinetCard>
      </div>

    </main>
  );
}
