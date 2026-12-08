import { NextRequest, NextResponse } from "next/server";

/**
 * Fallback, если POST /share-target дошёл до Next без service worker
 * (файлы тогда уже потеряны — открываем чат).
 */
function redirectToAssistant(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/assistant";
  url.search = "?shared=1";
  return NextResponse.redirect(url, 303);
}

export async function GET(request: NextRequest) {
  return redirectToAssistant(request);
}

export async function POST(request: NextRequest) {
  return redirectToAssistant(request);
}
