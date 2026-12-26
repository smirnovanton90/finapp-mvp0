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

export function confirmEmailChange(code: string, expectedEmail?: string) {
  return postJson<AuthMessage>("/users/me/email/confirm", { code, expected_email: expectedEmail }, { authenticated: true });
}

export function unlinkProvider(provider: "vk" | "yandex", password?: string) {
  return postJson<AuthMessage>(
    `/users/me/${provider}/unlink`,
    password ? { password } : {},
    { authenticated: true },
  );
}

export function deleteAccount(password?: string) {
  return postJson<AuthMessage>(
    "/users/me/delete",
    password ? { password } : {},
    { authenticated: true },
  );
}

export type ProfileReviewField = "first_name" | "birth_date" | "email" | "photo";
export type ProfileReview = {
  provider: "vk" | "yandex";
  version: string;
  password_required: boolean;
  changes: Partial<Record<ProfileReviewField, { before: string | null; after: string }>>;
};

export async function fetchProfileReview(signal: AbortSignal): Promise<ProfileReview | null> {
  const res = await authFetch(`${API_BASE}/users/me/provider-profile`, { cache: "no-store", signal });
  if (!res.ok) throw await readAuthError(res);
  return res.json();
}

export async function fetchReviewPortrait(review: ProfileReview, before: boolean, signal: AbortSignal) {
  const path = before ? "/users/me/photo"
    : `/users/me/provider-profile/${review.provider}/photo?version=${encodeURIComponent(review.version)}`;
  const res = await authFetch(`${API_BASE}${path}`, { cache: "no-store", signal });
  return res.ok ? URL.createObjectURL(await res.blob()) : null;
}

export function applyProfileReview(review: ProfileReview, fields: ProfileReviewField[], currentPassword?: string) {
  return postJson<{ pending_email: string | null; retry_after_seconds?: number }>(
    "/users/me/provider-profile/apply",
    { provider: review.provider, version: review.version, fields, current_password: currentPassword },
    { authenticated: true },
  );
}
