import { API_BASE, authFetch } from "@/lib/api";

export type AuthMessage = {
  message: string;
  retry_after_seconds?: number | null;
};

export class AuthApiError extends Error {
  status: number;
  code: string | null;
  retryAfterSeconds: number | null;

  constructor(message: string, status: number, code: string | null = null, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = "AuthApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function readAuthError(res: Response): Promise<AuthApiError> {
  let message = "Не удалось выполнить запрос. Попробуйте ещё раз.";
  let code: string | null = null;
  let retryAfterSeconds: number | null = null;
  try {
    const data = await res.json();
    const detail = data?.detail;
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      if (typeof detail.message === "string") message = detail.message;
      if (typeof detail.code === "string") code = detail.code;
    } else if (typeof detail === "string") {
      message = detail;
    } else if (Array.isArray(detail)) {
      message = "Проверьте введённые данные.";
    }
    if (typeof data?.retry_after_seconds === "number") retryAfterSeconds = data.retry_after_seconds;
  } catch {
    /* ignore */
  }
  const retryHeader = res.headers.get("Retry-After");
  if (retryHeader && retryAfterSeconds === null) {
    const parsed = Number(retryHeader);
    if (Number.isFinite(parsed)) retryAfterSeconds = parsed;
  }
  return new AuthApiError(message, res.status, code, retryAfterSeconds);
}

async function postJson<T>(
  path: string,
  body: Record<string, unknown>,
  options: { authenticated?: boolean } = {}
): Promise<T> {
  const url = `${API_BASE}${path}`;
  const init: RequestInit = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  };
  const res = options.authenticated ? await authFetch(url, init) : await fetch(url, init);
  if (!res.ok) throw await readAuthError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function requestRegistrationCode(email: string, password: string, name?: string) {
  return postJson<AuthMessage>("/auth/register/request-code", { email, password, name });
}

export function resendRegistrationCode(email: string) {
  return postJson<AuthMessage>("/auth/register/resend-code", { email });
}

export function verifyRegistrationCode(email: string, code: string) {
  return postJson<AuthMessage>("/auth/register/verify-code", { email, code });
}

export function requestPasswordReset(email: string) {
  return postJson<AuthMessage>("/auth/password-reset/request", { email });
}

export function validatePasswordResetToken(token: string) {
  return postJson<{ valid: boolean }>("/auth/password-reset/validate", { token });
}

export function confirmPasswordReset(token: string, newPassword: string) {
  return postJson<void>("/auth/password-reset/confirm", { token, new_password: newPassword });
}

export function requestEmailChangeCode(newEmail: string, currentPassword: string) {
  return postJson<AuthMessage>(
    "/users/me/email/request-code",
    { new_email: newEmail, current_password: currentPassword },
    { authenticated: true }
  );
}

export function confirmEmailChange(code: string) {
  return postJson<AuthMessage>("/users/me/email/confirm", { code }, { authenticated: true });
}

export function unlinkVkId(password: string) {
  return postJson<AuthMessage>("/users/me/vk/unlink", { password }, { authenticated: true });
}
