import { NextResponse, type NextRequest } from "next/server";
import { ACCOUNT_LINK_PATH } from "@/lib/account-link-path";
import {
  BACKEND_BASE, currentFinaticToken, linkCookie, MERGE_COOKIE, providerCookieOptions,
  VK_CLIENT_ID, YANDEX_LINK_ENABLED,
} from "@/lib/vk-id-server";

const mergeCookieOptions = providerCookieOptions(ACCOUNT_LINK_PATH);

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
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  const send = (path: string, body: object) => fetch(`${BACKEND_BASE}${path}`, {
    method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
  }).catch(() => failure(502, "Сервер привязки временно недоступен. Попробуйте позже."));
  const clearMerge = (response: NextResponse) => {
    response.cookies.set(MERGE_COOKIE, "", { ...mergeCookieOptions, maxAge: 0 });
    return response;
  };
  if (payload?.action === "cancel") return clearMerge(new NextResponse(null, { status: 204 }));
  if (payload?.action === "preview" || payload?.action === "confirm") {
    const grant = request.cookies.get(MERGE_COOKIE)?.value;
    if (!grant) return new NextResponse(null, { status: 404 });
    const confirm = payload.action === "confirm";
    if (confirm && payload.confirmDelete !== true) return new NextResponse(null, { status: 400 });
    const result = await send(confirm ? "/users/me/providers/merge" : "/users/me/providers/merge-preview", {
      grant,
      ...(confirm ? { confirm_delete: true } : {}),
    });
    const data = await result.json().catch(() => null);
    const response = NextResponse.json(result.ok ? data : { message: data?.detail?.message ?? data?.message }, {
      status: result.status, headers: { "Cache-Control": "no-store" },
    });
    return confirm && result.ok ? clearMerge(response) : response;
  }
  if (payload?.action !== "prepare") return new NextResponse(null, { status: 400 });
  const provider = payload.provider;
  if (provider !== "vk" && provider !== "yandex") return new NextResponse(null, { status: 400 });
  if (!(provider === "vk" ? VK_CLIENT_ID : YANDEX_LINK_ENABLED)) {
    return failure(503, "Этот способ входа пока не настроен.");
  }
  const result = await send(`/users/me/${provider}/prepare`, { password: payload.password });
  if (!result.ok) {
    const data = await result.json().catch(() => null);
    return failure(result.status, data?.detail?.message ?? data?.message ?? "Не удалось начать привязку.");
  }
  const { grant } = await result.json();
  const response = clearMerge(new NextResponse(null, { status: 204 }));
  response.cookies.set(linkCookie(provider), grant, {
    ...providerCookieOptions(`/api/auth/callback/${provider}-link`), maxAge: 600,
  });
  return response;
}
