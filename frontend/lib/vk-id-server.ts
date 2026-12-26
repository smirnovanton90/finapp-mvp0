import { getToken } from "next-auth/jwt";
import type { OAuthConfig } from "next-auth/providers/oauth";
import type { Profile } from "next-auth";
import type { NextRequest } from "next/server";

export const BACKEND_BASE =
  process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8000";
export const VK_CLIENT_ID = process.env.VK_ID_CLIENT_ID?.trim();
export const YANDEX_LINK_ENABLED = Boolean(process.env.YANDEX_CLIENT_ID && process.env.YANDEX_CLIENT_SECRET);
export const SECURE_AUTH_COOKIES = process.env.NEXTAUTH_URL?.startsWith("https://") ?? false;
const COOKIE_PREFIX = SECURE_AUTH_COOKIES ? "__Secure-finatic-" : "finatic-";
export type LinkProvider = "vk" | "yandex";
export const linkCookie = (provider: LinkProvider) => `${COOKIE_PREFIX}${provider}-link`;
export const MERGE_COOKIE = `${COOKIE_PREFIX}provider-merge`;
export const providerCookieOptions = (path: string) => ({
  path,
  httpOnly: true,
  secure: SECURE_AUTH_COOKIES,
  sameSite: "lax" as const,
});

export async function oauthError(response: Response, linking: boolean) {
  const { detail } = await response.json().catch(() => ({}));
  if (linking && detail?.code === "PROVIDER_MERGE_REQUIRED" && typeof detail.grant === "string") {
    return { reason: "merge", grant: detail.grant };
  }
  if (!linking && response.status === 409) {
    const method = ["both", "yandex", "vk", "password"].includes(detail?.sign_in) ? detail.sign_in : "";
    return { reason: method ? `email-conflict-${method}` : "email-conflict" };
  }
  return { reason: response.status === 409 ? "conflict" : "failed" };
}

interface FinaticProfile extends Profile {
  id: string;
}

export async function currentFinaticToken(request: NextRequest) {
  const session = await getToken({ req: request, secureCookie: SECURE_AUTH_COOKIES });
  return typeof session?.idToken === "string" ? session.idToken : undefined;
}

export function vkProvider(
  request: NextRequest,
  linking: boolean,
  onError: (reason: string, grant?: string) => void,
): OAuthConfig<FinaticProfile> {
  return {
    id: linking ? "vk-link" : "vk",
    name: linking ? "Привязать VK ID" : "VK ID",
    type: "oauth",
    clientId: VK_CLIENT_ID,
    checks: ["pkce", "state"],
    authorization: {
      url: "https://id.vk.com/authorize",
      params: { response_type: "code", scope: "email", ...(linking ? { prompt: "login" } : {}) },
    },
    token: {
      url: "https://id.vk.com/oauth2/auth",
      async request({ params, checks }) {
        const deviceId = request.nextUrl.searchParams.get("device_id");
        if (!params.code || !deviceId || !checks.code_verifier || !checks.state || params.state !== checks.state) {
          throw new Error("VkCallbackInvalid");
        }
        const authorization = linking ? await currentFinaticToken(request) : undefined;
        const grant = linking ? request.cookies.get(linkCookie("vk"))?.value : undefined;
        if (linking && (!authorization || !grant)) throw new Error("VkLinkExpired");
        const result = await fetch(
          `${BACKEND_BASE}${linking ? "/users/me/vk/link" : "/auth/vk/exchange"}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}),
            },
            body: JSON.stringify({
              code: params.code,
              state: checks.state,
              code_verifier: checks.code_verifier,
              device_id: deviceId,
              grant,
            }),
            signal: AbortSignal.timeout(25000),
          },
        );
        if (!result.ok) {
          const error = await oauthError(result, linking);
          onError(error.reason, error.grant);
          throw new Error("VkExchangeFailed");
        }
        const data = await result.json();
        return {
          tokens: {
            access_token: data.access_token,
            finatic_profile: {
              id: String(data.user.id),
              name: data.user.name,
              email: data.user.email,
            },
          },
        };
      },
    },
    userinfo: {
      async request({ tokens }) {
        return tokens.finatic_profile as FinaticProfile;
      },
    },
    profile(profile) {
      return profile;
    },
  };
}
