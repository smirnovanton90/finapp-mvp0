"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { API_BASE, authFetch } from "@/lib/api";
import { PLACEHOLDER_COLOR_DARK } from "@/lib/colors";

export type AiEntityCardData = {
  kind: string;
  payload: Record<string, unknown>;
};

const htmlCache = new Map<string, string>();

async function loadWidgetHtml(kind: string): Promise<string> {
  const cached = htmlCache.get(kind);
  if (cached) return cached;
  const res = await authFetch(`${API_BASE}/users/me/ai/widgets/${encodeURIComponent(kind)}`);
  if (!res.ok) throw new Error(`Не удалось загрузить виджет ${kind}`);
  const html = await res.text();
  htmlCache.set(kind, html);
  return html;
}

function buildSrcDoc(html: string, payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload).replace(/</g, "\\u003c");
  const inject = `<script>window.openai={toolOutput:${json},toolResult:${json}};</script>`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}${inject}`);
  }
  if (/<body[^>]*>/i.test(html)) {
    return html.replace(/<body[^>]*>/i, (m) => `${m}${inject}`);
  }
  return `${inject}${html}`;
}

const DEFAULT_HEIGHT: Record<string, number> = {
  counterparty: 180,
  item: 180,
  category: 160,
  goal: 180,
  transaction: 140,
};

export function AiEntityWidget({ card }: { card: AiEntityCardData }) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [height, setHeight] = useState(DEFAULT_HEIGHT[card.kind] ?? 160);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    loadWidgetHtml(card.kind)
      .then((doc) => {
        if (!cancelled) setHtml(doc);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Ошибка виджета");
      });
    return () => {
      cancelled = true;
    };
  }, [card.kind]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "finatic-ai-widget-size" && typeof data.height === "number") {
        if (event.source === iframeRef.current?.contentWindow) {
          setHeight(Math.max(80, Math.min(640, Math.ceil(data.height))));
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const srcDoc = useMemo(() => {
    if (!html) return null;
    const sized = html.includes("</body>")
      ? html.replace(
          "</body>",
          `<script>
(function(){
  function report(){
    var h=Math.max(document.documentElement.scrollHeight||0, document.body.scrollHeight||0);
    parent.postMessage({type:'finatic-ai-widget-size', height:h}, '*');
  }
  report();
  try { new ResizeObserver(report).observe(document.documentElement); } catch(e) {}
  setTimeout(report, 100);
  setTimeout(report, 400);
})();
</script></body>`
        )
      : html;
    return buildSrcDoc(sized, card.payload);
  }, [html, card.payload]);

  if (error) {
    return (
      <div className="rounded-[9px] px-[15px] py-[10px] text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        {error}
      </div>
    );
  }
  if (!srcDoc) {
    return (
      <div className="rounded-[9px] px-[15px] py-[10px] text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
        Загружаю карточку…
      </div>
    );
  }

  return (
    <iframe
      ref={iframeRef}
      title={card.kind === "goal" ? "Бюджет" : `Finatic ${card.kind}`}
      srcDoc={srcDoc}
      sandbox="allow-scripts"
      className="w-full max-w-full border-0 rounded-[9px] overflow-hidden"
      style={{ height, background: "transparent" }}
    />
  );
}
