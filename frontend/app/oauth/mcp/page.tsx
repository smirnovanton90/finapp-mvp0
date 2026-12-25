"use client";

import { signIn, useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AuthShell,
  AUTH_PRIMARY_STYLE,
  YandexAuthButton,
} from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { AuthInput } from "@/components/ui/auth-input";
import { ACCENT_FILL_LIGHT, RED, SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
import { isValidEmail, normalizeEmail } from "@/lib/auth-validation";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { APP_BG_START } from "@/lib/gradients";
import {
  attachMcpOAuthSession,
  fetchMcpOAuthContext,
  type McpOAuthContext,
} from "@/lib/mcp-oauth";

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

function McpOAuthLoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session")?.trim() || "";
  const urlError = searchParams.get("error");
  const forceLogin = searchParams.get("switch") === "1";
  const { data: nextSession, status } = useSession();

  const [ctx, setCtx] = useState<McpOAuthContext | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(urlError);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [skipAutoAttach, setSkipAutoAttach] = useState(forceLogin);
  const attachingRef = useRef(false);

  useEffect(() => {
    if (!sessionId) {
      setBootError("Нет параметра session. Запросите доступ из нейросети ещё раз.");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchMcpOAuthContext(sessionId);
        if (cancelled) return;
        setCtx(data);
        if (data.user) {
          router.replace(`/oauth/mcp/consent?session=${encodeURIComponent(sessionId)}`);
        }
      } catch (e) {
        if (!cancelled) {
          setBootError(e instanceof Error ? e.message : "Не удалось открыть сессию");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, router]);

  useEffect(() => {
    if (skipAutoAttach) return;
    if (status !== "authenticated" || !sessionId || !ctx || ctx.user) return;
    const idToken = (nextSession as { idToken?: string } | null)?.idToken;
    if (!idToken || attachingRef.current) return;
    attachingRef.current = true;
    (async () => {
      try {
        await attachMcpOAuthSession(sessionId, idToken);
        router.replace(`/oauth/mcp/consent?session=${encodeURIComponent(sessionId)}`);
      } catch (e) {
        attachingRef.current = false;
        setError(e instanceof Error ? e.message : "Не удалось привязать аккаунт");
      }
    })();
  }, [status, nextSession, sessionId, ctx, router, skipAutoAttach]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId) return;
    setError(null);
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      setError("Введите корректный адрес электронной почты");
      return;
    }
    setIsSubmitting(true);

    const result = await signIn("credentials", {
      redirect: false,
      email: normalizedEmail,
      password,
      callbackUrl: `/oauth/mcp?session=${encodeURIComponent(sessionId)}`,
    });

    setIsSubmitting(false);

    if (result?.error) {
      setError("Неверный email или пароль");
      return;
    }
    setSkipAutoAttach(false);
    // useSession will update → attach effect runs
  }

  if (!sessionId || bootError) {
    return (
      <AuthShell>
        <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
          Ошибка
        </h2>
        <p className="text-center text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
          {bootError || "Некорректная ссылка"}
        </p>
      </AuthShell>
    );
  }

  if (
    !ctx ||
    status === "loading" ||
    (status === "authenticated" && !skipAutoAttach && !error)
  ) {
    return (
      <LoadingScreen
        label={
          status === "authenticated" && !skipAutoAttach
            ? "Используем текущий вход…"
            : "Загрузка…"
        }
      />
    );
  }

  const clientName = ctx.client_name || "нейросети";

  return (
    <AuthShell>
      <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
        Подключение к нейросети
      </h2>

      <p className="text-center text-sm leading-snug" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
        Вы подключаете сервис <span className="font-semibold text-white/90">ФИНАТИК</span> в{" "}
        <span className="font-semibold text-white/90">{clientName}</span>. Авторизуйтесь, чтобы
        дать разрешение на предоставление ваших данных.
      </p>

      <form className="flex w-full flex-col gap-[18px] md:gap-4" onSubmit={handleSubmit}>
        {error && (
          <div
            className="w-full rounded-lg px-4 py-3 text-center"
            style={{ backgroundColor: ACCENT_FILL_LIGHT }}
          >
            <p className="text-sm" style={{ color: RED }}>
              {error}
            </p>
          </div>
        )}

        <AuthInput
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Электронная почта"
          controlClassName="h-[50px] md:h-10"
        />
        <AuthInput
          autoComplete="current-password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Пароль"
          controlClassName="h-[50px] md:h-10"
        />
        <Button
          variant="authPrimary"
          className="h-[50px] w-full rounded-[10px] border-0 text-base font-medium md:h-12 md:font-bold"
          style={AUTH_PRIMARY_STYLE}
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Вход..." : "Войти"}
        </Button>
      </form>

      <YandexAuthButton
        onClick={() => {
          setSkipAutoAttach(false);
          signIn("yandex", {
            callbackUrl: `/oauth/mcp?session=${encodeURIComponent(sessionId)}`,
          });
        }}
      />

      <p className="text-center text-[13px] leading-snug" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
        После входа вы подтвердите, какие действия разрешены {clientName}.
      </p>
    </AuthShell>
  );
}

export default function McpOAuthLoginPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <McpOAuthLoginInner />
    </Suspense>
  );
}
