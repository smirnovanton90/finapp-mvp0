import NextAuth, { type AuthOptions } from "next-auth";
import YandexProvider from "next-auth/providers/yandex";
import CredentialsProvider from "next-auth/providers/credentials";
import { NextResponse, type NextRequest } from "next/server";
import { BACKEND_BASE, VK_CLIENT_ID, VK_LINK_COOKIE, VK_LINK_COOKIE_OPTIONS, vkProvider } from "@/lib/vk-id-server";

type AppTokenFields = {
  provider?: string;
  idToken?: string;
  error?: string;
};

type AppUserFields = {
  idToken?: string;
};

type AppSessionFields = {
  idToken?: string;
  error?: string;
  user?: { id?: string } | null;
};

const NEXTAUTH_URL = process.env.NEXTAUTH_URL ?? "";
// When deploying by IP over plain HTTP, secure cookies break the session (browser won't send them).
// We tie this to NEXTAUTH_URL so deployments can control it explicitly.
const USE_SECURE_COOKIES = NEXTAUTH_URL.startsWith("https://");

if (process.env.NODE_ENV === "production") {
  if (!process.env.NEXTAUTH_SECRET) {
    console.warn(
      "[auth] NEXTAUTH_SECRET is not set. Sessions may break between restarts / instances."
    );
  }
  if (!process.env.NEXTAUTH_URL) {
    console.warn(
      "[auth] NEXTAUTH_URL is not set. Set it to your site origin (e.g. http://<IP> or https://<DOMAIN>) to avoid login loops."
    );
  }
}

const authOptions: AuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  useSecureCookies: USE_SECURE_COOKIES,
  // Never show the stock NextAuth provider picker (Yandex/Credentials).
  // On CSRF/errors users land on our login UI instead.
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    YandexProvider({
      clientId: process.env.YANDEX_CLIENT_ID ?? "",
      clientSecret: process.env.YANDEX_CLIENT_SECRET ?? "",
      // Scope: login:birthday — дата рождения (должна быть включена в OAuth-кабинете Яндекса).
      authorization: {
        url: "https://oauth.yandex.ru/authorize",
        params: { scope: "login:info login:email login:birthday" },
      },
    }),
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email?.trim().toLowerCase();
        const password = credentials?.password ?? "";
        if (!email || !password) return null;

        const response = await fetch(`${BACKEND_BASE}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });

        if (!response.ok) return null;

        const data = await response.json();
        return {
          id: String(data.user?.id ?? ""),
          name: data.user?.name ?? data.user?.email ?? email,
          email: data.user?.email ?? email,
          idToken: data.access_token,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, user }) {
      const appToken = token as typeof token & AppTokenFields;
      if (account?.provider === "vk" || account?.provider === "vk-link") {
        if (!account.access_token) throw new Error("VkExchangeFailed");
        appToken.provider = "vk";
        appToken.idToken = account.access_token;
        return appToken;
      }
      if (account?.provider === "yandex") {
        // Меняем Яндекс-токен на собственный access-токен приложения:
        // только он отзывается при сбросе пароля (token_version).
        const yandexToken = account.access_token;
        if (!yandexToken) throw new Error("YandexExchangeFailed");
        const response = await fetch(`${BACKEND_BASE}/auth/yandex/exchange`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ access_token: yandexToken }),
        });
        if (!response.ok) throw new Error("YandexExchangeFailed");
        const data = await response.json();
        appToken.provider = "yandex";
        appToken.idToken = data.access_token;
        return appToken;
      }

      const appUser = user as (typeof user & AppUserFields) | undefined;
      if (appUser?.idToken) {
        appToken.provider = account?.provider ?? "credentials";
        appToken.idToken = appUser.idToken;
        return appToken;
      }

      return appToken;
    },
    async session({ session, token }) {
      const appSession = session as typeof session & AppSessionFields;
      const appToken = token as typeof token & AppTokenFields;
      appSession.idToken = appToken.idToken;
      if (appToken.error) appSession.error = appToken.error;
      if (appSession.user) {
        appSession.user.id = token.sub ?? appSession.user.id;
      } else {
        appSession.user = { id: token.sub };
      }
      return appSession;
    },
  },
};

async function handler(request: NextRequest, context: { params: Promise<{ nextauth: string[] }> }) {
  const [action, provider] = (await context.params).nextauth;
  const vkCallback = action === "callback" && (provider === "vk" || provider === "vk-link");
  const linking = provider === "vk-link";
  let reason = "failed";
  const fallback = () => {
    const url = new URL(linking ? "/cabinet" : "/login", NEXTAUTH_URL || request.nextUrl.origin);
    url.searchParams.set(linking ? "vk" : "error", linking ? reason : `VK-${reason}`);
    const response = NextResponse.redirect(url);
    if (linking) response.cookies.set(VK_LINK_COOKIE, "", { ...VK_LINK_COOKIE_OPTIONS, maxAge: 0 });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };
  if (vkCallback && (request.nextUrl.searchParams.has("error") || !VK_CLIENT_ID)) {
    if (request.nextUrl.searchParams.get("error") === "access_denied") reason = "cancelled";
    return fallback();
  }
  const response: Response = await NextAuth(request, context, {
    ...authOptions,
    providers: VK_CLIENT_ID
      ? [...authOptions.providers, vkProvider(request, false, (value) => { reason = value; }),
        vkProvider(request, true, (value) => { reason = value; })]
      : authOptions.providers,
    ...(vkCallback ? { logger: { error: (code: string) => console.error("[vk-id]", code) } } : {}),
  });
  if (!vkCallback) return response;
  const location = response.headers.get("location");
  if (!location || response.status >= 400) return fallback();
  const destination = new URL(location, NEXTAUTH_URL || request.nextUrl.origin);
  if (
    destination.pathname === "/api/auth/error" ||
    destination.pathname === "/api/auth/signin" ||
    (destination.pathname === "/login" && destination.searchParams.has("error"))
  ) return fallback();
  const result = new NextResponse(response.body, response);
  if (linking) result.cookies.set(VK_LINK_COOKIE, "", { ...VK_LINK_COOKIE_OPTIONS, maxAge: 0 });
  result.headers.set("Cache-Control", "no-store");
  result.headers.set("Referrer-Policy", "no-referrer");
  return result;
}

export { handler as GET, handler as POST };
