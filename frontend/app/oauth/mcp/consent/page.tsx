"use client";

import { signOut } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  Folder,
  Users,
  Wallet,
  type LucideProps,
} from "lucide-react";
import {
  AuthShell,
  AUTH_GLASS_STYLE,
  AUTH_PRIMARY_STYLE,
} from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  ACCENT,
  ACCENT_FILL_LIGHT,
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  SIDEBAR_TEXT_INACTIVE,
} from "@/lib/colors";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { APP_BG_START } from "@/lib/gradients";
import {
  decideMcpOAuthConsent,
  detachMcpOAuthSession,
  fetchMcpOAuthContext,
  type McpOAuthContext,
} from "@/lib/mcp-oauth";

type NavIcon = ComponentType<LucideProps>;

const READ_ENTITIES: { label: string; icon: NavIcon }[] = [
  { label: "Активы и обязательства", icon: Wallet },
  { label: "Категории", icon: Folder },
  { label: "Контрагенты", icon: Users },
  { label: "Транзакции", icon: ArrowLeftRight },
];

function LoadingScreen({ label = "Загрузка…" }: { label?: string }) {
  return (
    <div
      className="flex min-h-dvh items-center justify-center"
      style={{ background: APP_BG_START }}
    >
      <AppLoadingScreen compact label={label} className="text-white/70" />
    </div>
  );
}

function EntityRows() {
  return (
    <div
      className="overflow-hidden rounded-[9px]"
      style={{ backgroundColor: BACKGROUND_DT }}
    >
      {READ_ENTITIES.map(({ label, icon: Icon }, index) => (
        <div
          key={label}
          className={`flex items-center gap-3 px-3 py-3 ${
            index < READ_ENTITIES.length - 1 ? "border-b border-white/10" : ""
          }`}
        >
          <Icon
            className="size-[30px] shrink-0"
            strokeWidth={1.5}
            style={{ color: ACTIVE_TEXT_DARK }}
            aria-hidden
          />
          <span className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
            {label}
          </span>
        </div>
      ))}
    </div>
  );
}

function PermissionBlock({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col gap-3">
      <h3 className="text-sm font-medium" style={{ color: ACTIVE_TEXT_DARK }}>
        {title}
      </h3>
      {children}
    </div>
  );
}

function McpOAuthConsentInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const sessionId = searchParams.get("session")?.trim() || "";

  const [ctx, setCtx] = useState<McpOAuthContext | null>(null);
  const [bootFailed, setBootFailed] = useState(false);
  const [busy, setBusy] = useState<"approve" | "deny" | "switch" | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setBootFailed(true);
      toast.error({ title: "Некорректная ссылка", text: "Нет параметра session." });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchMcpOAuthContext(sessionId);
        if (cancelled) return;
        if (!data.user) {
          router.replace(`/oauth/mcp?session=${encodeURIComponent(sessionId)}`);
          return;
        }
        setCtx(data);
      } catch (e) {
        if (!cancelled) {
          setBootFailed(true);
          toast.error({
            title: "Не удалось открыть сессию",
            text: e instanceof Error ? e.message : "Попробуйте запросить доступ ещё раз.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, router, toast]);

  async function decide(decision: "approve" | "deny") {
    if (!sessionId) return;
    setBusy(decision);
    try {
      const redirectUrl = await decideMcpOAuthConsent(sessionId, decision);
      window.location.href = redirectUrl;
    } catch (e) {
      setBusy(null);
      toast.error({
        title: "Не удалось завершить авторизацию",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    }
  }

  async function switchAccount() {
    if (!sessionId) return;
    setBusy("switch");
    try {
      await detachMcpOAuthSession(sessionId);
      await signOut({ redirect: false });
      router.replace(`/oauth/mcp?session=${encodeURIComponent(sessionId)}&switch=1`);
    } catch (e) {
      setBusy(null);
      toast.error({
        title: "Не удалось сменить аккаунт",
        text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
      });
    }
  }

  if (bootFailed && !ctx) {
    return (
      <AuthShell>
        <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
          Не удалось открыть запрос доступа
        </h2>
        <p className="text-center text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
          Запросите новую ссылку из нейросети и попробуйте снова.
        </p>
      </AuthShell>
    );
  }

  if (!ctx?.user) {
    return <LoadingScreen />;
  }

  const clientName = ctx.client_name || "нейросети";
  const displayName = ctx.user.name || ctx.user.email || "аккаунт";
  const scopes = new Set(ctx.scopes.length ? ctx.scopes : ["mcp:read", "mcp:write"]);
  const showRead = scopes.has("mcp:read") || scopes.has("mcp:write");
  const showWrite = scopes.has("mcp:write");

  return (
    <AuthShell>
      <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
        Что разрешить?
      </h2>

      <p className="text-center text-sm leading-snug" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
        <span className="font-semibold text-white/90">{clientName}</span> получит доступ к вашей
        учётной записи <span className="font-semibold text-white/90">ФИНАТИК</span>, описанный
        ниже.
      </p>

      <div
        className="w-full rounded-lg px-4 py-3 text-center"
        style={{ backgroundColor: ACCENT_FILL_LIGHT }}
      >
        <p className="text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
          Вы вошли как
        </p>
        <p className="mt-1 text-base font-semibold" style={{ color: ACTIVE_TEXT_DARK }}>
          {displayName}
        </p>
        {ctx.user.email && (
          <p className="mt-1 text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            {ctx.user.email}
          </p>
        )}
        <button
          type="button"
          onClick={switchAccount}
          disabled={busy !== null}
          className="mt-2 cursor-pointer text-sm font-medium disabled:opacity-60"
          style={{ color: ACCENT }}
        >
          {busy === "switch" ? "Смена…" : "Войти другим аккаунтом"}
        </button>
      </div>

      {showRead && (
        <PermissionBlock title="Просмотр ваших данных">
          <EntityRows />
          <p className="text-sm leading-snug" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            Эти данные позволят{" "}
            <span className="font-semibold text-white/90">{clientName}</span> строить любую
            аналитику, а также более качественно вносить новые данные, например, создавать
            транзакции с теми параметрами, которые вы обычно указываете.
          </p>
        </PermissionBlock>
      )}

      {showWrite && (
        <PermissionBlock title="Создание и изменение операций">
          <p className="text-sm leading-snug" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
            <span className="font-semibold text-white/90">{clientName}</span> сможет создавать
            фактические и плановые транзакции (в том числе с разделением по категориям, например
            по позициям чека), оформлять долговые операции и погашения кредитов, редактировать
            существующие операции (в том числе массово), подтверждать их — в том числе сразу после
            импорта, если вы согласитесь в чате — и удалять транзакции.             Также сможет создавать, изменять и удалять контрагентов, категории, бюджеты и
            активы/обязательства (счета, кредиты и т.п.), в том числе загружать и менять
            их фото/логотипы, архивировать и закрывать счета. Новые операции создаются в
            неподтверждённом статусе, пока вы их не подтвердите.
          </p>
        </PermissionBlock>
      )}

      <div className="flex w-full flex-col gap-2">
        <Button
          variant="authPrimary"
          className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
          style={AUTH_PRIMARY_STYLE}
          type="button"
          disabled={busy !== null}
          onClick={() => decide("approve")}
        >
          {busy === "approve" ? "Разрешаем…" : "Разрешить доступ"}
        </Button>
        <Button
          type="button"
          variant="glass"
          className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12"
          style={AUTH_GLASS_STYLE}
          disabled={busy !== null}
          onClick={() => decide("deny")}
        >
          {busy === "deny" ? "Отклоняем…" : "Отклонить"}
        </Button>
      </div>
    </AuthShell>
  );
}

export default function McpOAuthConsentPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <McpOAuthConsentInner />
    </Suspense>
  );
}
