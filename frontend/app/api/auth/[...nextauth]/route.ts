import NextAuth from "next-auth";
import YandexProvider from "next-auth/providers/yandex";
import CredentialsProvider from "next-auth/providers/credentials";

const BACKEND_BASE =
  process.env.BACKEND_URL ??
  process.env.NEXT_PUBLIC_BACKEND_URL ??
  "http://localhost:8000";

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

const handler = NextAuth({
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
});

export { handler as GET, handler as POST };
