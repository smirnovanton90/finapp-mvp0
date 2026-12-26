import { NextResponse, type NextRequest } from "next/server";
import {
  BACKEND_BASE, currentFinaticToken, linkCookie, providerCookieOptions,
  VK_CLIENT_ID, YANDEX_LINK_ENABLED,
} from "@/lib/vk-id-server";

function failure(status: number, message: string) {
  return NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const origin = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL).origin : request.nextUrl.origin;
  if (request.headers.get("origin") !== origin) {
    return failure(403, "Откройте личный кабинет по основному адресу ФИНАТИК и повторите подключение.");
  }
  const token = await currentFinaticToken(request);
  if (!token) return new NextResponse(null, { status: 401 });
  const payload = await request.json().catch(() => null);
  if (payload?.action !== "prepare") return new NextResponse(null, { status: 400 });
  const provider = payload.provider;
  if (provider !== "vk" && provider !== "yandex") return new NextResponse(null, { status: 400 });
  if (!(provider === "vk" ? VK_CLIENT_ID : YANDEX_LINK_ENABLED)) {
    return failure(503, "Этот способ входа пока не настроен.");
  }
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  const result = await fetch(`${BACKEND_BASE}/users/me/${provider}/prepare`, {
    method: "POST",
    headers,
    body: JSON.stringify({ password: payload.password }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => failure(502, "Сервер привязки временно недоступен. Попробуйте позже."));
  if (!result.ok) {
    const data = await result.json().catch(() => null);
    return failure(result.status, data?.detail?.message ?? data?.message ?? "Не удалось начать привязку.");
  }
  const { grant } = await result.json();
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(linkCookie(provider), grant, {
    ...providerCookieOptions(`/api/auth/callback/${provider}-link`), maxAge: 600,
  });
  return response;
}
