import NextAuth from "next-auth";
import YandexProvider from "next-auth/providers/yandex";
import CredentialsProvider from "next-auth/providers/credentials";

const BACKEND_BASE =
  process.env.BACKEND_URL ??
  process.env.NEXT_PUBLIC_BACKEND_URL ??
  "http://localhost:8000";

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
        login: { label: "Login", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const login = credentials?.login?.trim();
        const password = credentials?.password ?? "";
        if (!login || !password) return null;

        const response = await fetch(`${BACKEND_BASE}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ login, password }),
        });

        if (!response.ok) return null;

        const data = await response.json();
        return {
          id: String(data.user?.id ?? ""),
          name: data.user?.name ?? data.user?.login ?? login,
          login: data.user?.login ?? login,
          idToken: data.access_token,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, user }) {
      if (account?.provider === "yandex") {
        (token as any).provider = "yandex";
        (token as any).idToken = (account as any).access_token;
        (token as any).accessToken = (account as any).access_token;
        return token;
      }

      if ((user as any)?.idToken) {
        (token as any).provider = account?.provider ?? "credentials";
        (token as any).idToken = (user as any).idToken;
        return token;
      }

      return token;
    },
    async session({ session, token }) {
      (session as any).idToken = (token as any).idToken;
      if ((token as any).error) (session as any).error = (token as any).error;
      if (session.user) {
        (session.user as any).id = token.sub ?? (session.user as any).id;
      } else {
        (session as any).user = { id: token.sub };
      }
      return session;
    },
  },
});

export { handler as GET, handler as POST };
