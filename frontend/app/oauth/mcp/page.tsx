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
import { useToast } from "@/components/ui/toast";
import { SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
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
  const toast = useToast();
  const sessionId = searchParams.get("session")?.trim() || "";
  const urlError = searchParams.get("error");
  const forceLogin = searchParams.get("switch") === "1";
  const { data: nextSession, status } = useSession();

  const [ctx, setCtx] = useState<McpOAuthContext | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [attachFailed, setAttachFailed] = useState(Boolean(urlError));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bootFailed, setBootFailed] = useState(false);
  const [skipAutoAttach, setSkipAutoAttach] = useState(forceLogin);
  const attachingRef = useRef(false);
  const urlErrorShownRef = useRef(false);

  useEffect(() => {
    if (!urlError || urlErrorShownRef.current) return;
    urlErrorShownRef.current = true;
    toast.error({ title: "Не удалось войти", text: urlError });
  }, [urlError, toast]);

  useEffect(() => {
    if (!sessionId) {
      setBootFailed(true);
      toast.error({
        title: "Некорректная ссылка",
        text: "Нет параметра session. Запросите доступ из нейросети ещё раз.",
      });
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
        setAttachFailed(true);
        toast.error({
          title: "Не удалось привязать аккаунт",
          text: e instanceof Error ? e.message : "Попробуйте ещё раз.",
        });
      }
    })();
  }, [status, nextSession, sessionId, ctx, router, skipAutoAttach, toast]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId) return;
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      toast.error({
        title: "Проверьте данные",
        text: "Введите корректный адрес электронной почты",
      });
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
      toast.error({ title: "Не удалось войти", text: "Неверный email или пароль" });
      return;
    }
    setAttachFailed(false);
    setSkipAutoAttach(false);
    // useSession will update → attach effect runs
  }

  if (!sessionId || bootFailed) {
    return (
      <AuthShell>
        <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
          Не удалось открыть подключение
        </h2>
        <p className="text-center text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
          Запросите новую ссылку из нейросети и попробуйте снова.
        </p>
      </AuthShell>
    );
  }

  if (
    !ctx ||
    status === "loading" ||
    (status === "authenticated" && !skipAutoAttach && !attachFailed)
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
