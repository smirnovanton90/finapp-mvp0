import { NextResponse, type NextRequest } from "next/server";
import {
  BACKEND_BASE,
  currentFinaticToken,
  VK_CLIENT_ID,
  VK_LINK_COOKIE,
  VK_LINK_COOKIE_OPTIONS,
} from "@/lib/vk-id-server";

export async function POST(request: NextRequest) {
  const origin = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL).origin : request.nextUrl.origin;
  if (request.headers.get("origin") !== origin || !VK_CLIENT_ID) {
    return new NextResponse(null, { status: 403 });
  }
  const token = await currentFinaticToken(request);
  if (!token) return new NextResponse(null, { status: 401 });
  const payload = await request.json().catch(() => null);
  if (typeof payload?.password !== "string" || !payload.password || payload.password.length > 128) {
    return new NextResponse(null, { status: 400 });
  }
  const result = await fetch(`${BACKEND_BASE}/users/me/vk/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ password: payload.password }),
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) return new NextResponse(null, { status: result.status });
  const { grant } = await result.json();
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(VK_LINK_COOKIE, grant, { ...VK_LINK_COOKIE_OPTIONS, maxAge: 600 });
  return response;
}
