"use client";

import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { AuthShell, AuthTextLink, AUTH_PRIMARY_STYLE, YandexAuthButton } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { AuthInput } from "@/components/ui/auth-input";
import { useToast } from "@/components/ui/toast";
import { ACCENT } from "@/lib/colors";
import { isValidEmail, normalizeEmail } from "@/lib/auth-validation";
import { VkAuthButton } from "@/components/vk-auth-button";

const YANDEX_LOGIN_ERROR_TITLE = "Не удалось войти через Яндекс";
const YANDEX_LOGIN_ERROR_TEXT =
  "Проверьте доступ к почте в Яндексе или войдите по email и паролю.";

function initialLoginError(authError: string | null): string | null {
  if (authError === "vk-cancelled") return "Вход через VK отменён.";
  if (authError === "yandex-cancelled") return "Вход через Яндекс отменён.";
  const conflict = authError?.match(/^(vk|yandex)-email-conflict(?:-(both|yandex|vk|password))?$/);
  if (conflict) {
    const provider = conflict[1] === "vk" ? "VK" : "Яндекс";
    const existing = { both: "Яндекс или VK", yandex: "Яндекс", vk: "VK", password: "почту и пароль" };
    const method = conflict[2] as keyof typeof existing | undefined;
    return method
      ? `На эту почту уже зарегистрирован профиль. Войдите через ${existing[method]} и привяжите ${provider} в личном кабинете.`
      : `На эту почту уже зарегистрирован профиль. Войдите в него и привяжите ${provider} в личном кабинете.`;
  }
  if (authError === "vk-failed") return "Не удалось войти через VK. Попробуйте ещё раз.";
  if (authError === "SessionExpired") return "Сессия завершена. Войдите снова.";
  if (authError && authError !== "CredentialsSignin") return YANDEX_LOGIN_ERROR_TEXT;
  return null;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const initialErrorShownRef = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialErrorShownRef.current) return;
    initialErrorShownRef.current = true;
    const message = initialLoginError(searchParams.get("error"));
    if (message) {
      toast.error({ title: "Не удалось войти", text: message });
    }
  }, [searchParams, toast]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      toast.error({ title: "Проверьте данные", text: "Введите корректный адрес электронной почты" });
      return;
    }
    if (!password) {
      toast.error({ title: "Проверьте данные", text: "Введите пароль" });
      return;
    }
    setIsSubmitting(true);

    const result = await signIn("credentials", {
      redirect: false,
      email: normalizedEmail,
      password,
      callbackUrl: "/dashboard",
    });

    setIsSubmitting(false);

    if (result?.error) {
      toast.error({ title: "Не удалось войти", text: "Неверный email или пароль" });
      return;
    }

    router.replace("/dashboard");
  }

  return (
    <AuthShell>
      <h2 className="text-center text-2xl font-semibold leading-none text-white md:text-4xl md:font-bold">
        Привет! <span aria-hidden>👋</span>
      </h2>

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
        <div className="flex justify-end">
          <Link
            href="/forgot-password"
            className="text-[13px] font-medium hover:underline"
            style={{ color: ACCENT }}
          >
            Забыли пароль?
          </Link>
        </div>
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

      <AuthTextLink href="/register" muted="Нет аккаунта?" label="Зарегистрируйтесь" />
      <div className="w-full space-y-3 pt-8">
        <YandexAuthButton
          onClick={async () => {
            try {
              await signIn("yandex", { callbackUrl: "/dashboard" });
            } catch {
              toast.error({ title: YANDEX_LOGIN_ERROR_TITLE, text: YANDEX_LOGIN_ERROR_TEXT });
            }
          }}
        />
        <VkAuthButton />
      </div>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <AuthShell>
          <div />
        </AuthShell>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
