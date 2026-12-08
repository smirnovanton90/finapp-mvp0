"use client";

import {
  Children,
  isValidElement,
  memo,
  useMemo,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import {
  AiChatChart,
  looksLikeAsciiChart,
  parseAiChatChartSpec,
  prepareAiChatChartContent,
  recoverChartFromAscii,
} from "@/components/ai-chat-chart";
import {
  AiChatEntityIcon,
  type AiChatEntityCatalog,
} from "@/components/ai-chat-entity-icon";
import {
  isAiChatInternalHref,
  toAiChatAppPath,
} from "@/components/ai-chat-link-chip";
import {
  ACTIVE_TEXT_DARK,
  BACKGROUND_DT,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import {
  mapChildrenWithCurrencyChips,
  normalizeAiChatAmounts,
} from "@/lib/ai-chat-currency";
import { ensureAiChatAmountSpacing } from "@/lib/ai-chat-amount-spacing";
import { enrichAiChatContentWithEntityLinks } from "@/lib/ai-chat-enrich-entities";
import { parseAiChatEntityRef } from "@/lib/ai-chat-entity-ref";
import { sanitizeAiChatContent } from "@/lib/ai-chat-sanitize";
import { cn } from "@/lib/utils";

function codeText(children: ReactNode): string {
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(codeText).join("");
  if (children && typeof children === "object" && "props" in (children as object)) {
    const el = children as { props?: { children?: ReactNode } };
    return codeText(el.props?.children);
  }
  return "";
}

type AiChatMarkdownProps = {
  content: string;
  className?: string;
  entityCatalog?: AiChatEntityCatalog | null;
};

function withChips(children: ReactNode) {
  return mapChildrenWithCurrencyChips(children);
}

export const AiChatMarkdown = memo(function AiChatMarkdown({
  content,
  className,
  entityCatalog = null,
}: AiChatMarkdownProps) {
  const enrichedContent = useMemo(() => {
    const withCharts = prepareAiChatChartContent(content);
    const sanitized = sanitizeAiChatContent(withCharts);
    const normalized = normalizeAiChatAmounts(sanitized);
    const linked = enrichAiChatContentWithEntityLinks(normalized, entityCatalog);
    return ensureAiChatAmountSpacing(linked);
  }, [content, entityCatalog]);

  const components = useMemo((): Components => ({
          h1: ({ children }) => (
            <h1 className="mb-3 mt-1 text-base font-semibold first:mt-0">{withChips(children)}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="mb-2 mt-4 text-base font-semibold first:mt-0">{withChips(children)}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="mb-2 mt-3 text-base font-medium first:mt-0">{withChips(children)}</h3>
          ),
          // div, не <p>: в параграфе бывают inline-иконки/чипы и иногда block (график) —
          // иначе hydration error «<p> cannot contain a nested <div>».
          p: ({ children }) => (
            <div className="mb-3 last:mb-0">{withChips(children)}</div>
          ),
          ul: ({ children }) => (
            <ul className="mb-3 list-none space-y-2 pl-0 last:mb-0 [&_ul]:mt-1.5 [&_ul]:pl-3">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-3 list-decimal space-y-2 pl-5 last:mb-0">{children}</ol>
          ),
          li: ({ children }) => (
            <li className="flex flex-wrap items-center gap-x-1.5 gap-y-1 leading-relaxed [&>ul]:basis-full [&>ul]:w-full">
              {withChips(children)}
            </li>
          ),
          strong: ({ children }) => <strong className="font-semibold">{withChips(children)}</strong>,
          em: ({ children }) => <em className="italic">{withChips(children)}</em>,
          a: ({ href, children }) => {
            if (isAiChatInternalHref(href)) {
              const appPath = toAiChatAppPath(href);
              const ref = parseAiChatEntityRef(appPath);
              if (
                ref?.kind === "asset" ||
                ref?.kind === "counterparty" ||
                ref?.kind === "category"
              ) {
                return (
                  <span
                    className="inline-flex max-w-full items-center gap-1.5 align-middle"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    <AiChatEntityIcon href={appPath} catalog={entityCatalog} />
                    <span className="min-w-0">{withChips(children)}</span>
                  </span>
                );
              }
              return <span>{withChips(children)}</span>;
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
                style={{ color: "#B5AEE6" }}
              >
                {withChips(children)}
              </a>
            );
          },
          code: ({ className: codeClass, children }) => {
            const text = codeText(children).replace(/\n$/, "");
            const lang = (codeClass || "").replace(/^language-/, "").toLowerCase();
            const isBlock = Boolean(codeClass) || text.includes("\n");

            if (isBlock) {
              if (
                lang === "finatic-chart" ||
                lang === "chart" ||
                lang === "json-chart" ||
                lang === "json" ||
                (text.trim().startsWith("{") && text.includes('"points"'))
              ) {
                const spec = parseAiChatChartSpec(text);
                if (spec) return <AiChatChart spec={spec} />;
              }

              if (looksLikeAsciiChart(text)) {
                const recovered = recoverChartFromAscii(text);
                if (recovered) return <AiChatChart spec={recovered} />;
                return null;
              }

              return (
                <code className="block whitespace-pre-wrap rounded-[9px] px-3 py-2 text-sm font-sans">
                  {children}
                </code>
              );
            }
            return (
              <code
                className="rounded px-1.5 py-0.5 text-sm font-sans"
                style={{ backgroundColor: "rgba(72, 59, 166, 0.25)" }}
              >
                {children}
              </code>
            );
          },
          pre: ({ children }) => {
            const kids = Children.toArray(children);
            // График уже с тёмной подложкой — без второй полупрозрачной обёртки.
            if (kids.some((k) => isValidElement(k) && k.type === AiChatChart)) {
              return <>{children}</>;
            }
            const text = codeText(children);
            if (looksLikeAsciiChart(text)) {
              const recovered = recoverChartFromAscii(text);
              if (recovered) return <AiChatChart spec={recovered} />;
              return null;
            }
            if (!text.trim()) return <>{children}</>;
            return (
              <pre
                className="mb-3 overflow-x-auto rounded-[9px] p-3 text-sm font-sans last:mb-0"
                style={{ backgroundColor: "rgba(72, 59, 166, 0.18)" }}
              >
                {children}
              </pre>
            );
          },
          blockquote: ({ children }) => (
            <blockquote
              className="mb-3 border-l-2 pl-3 italic last:mb-0"
              style={{ borderColor: "rgba(181, 174, 230, 0.35)", color: PLACEHOLDER_COLOR_DARK }}
            >
              {children}
            </blockquote>
          ),
          hr: () => (
            <hr
              className="my-4 border-0 border-t"
              style={{ borderColor: "rgba(181, 174, 230, 0.2)" }}
            />
          ),
          // Same visual language as CategoryBreakdownTable in income-expense-by-period report
          table: ({ children }) => (
            <div
              className="relative mb-4 overflow-hidden rounded-[9px] border-0 outline-none last:mb-0"
              style={{ backgroundColor: MODAL_BG }}
            >
              <div className="overflow-x-auto">
                <table
                  className={cn(
                    "w-full min-w-[240px] border-collapse text-left text-sm",
                    "[&_thead_tr]:border-0",
                    "[&_tbody_tr]:border-t [&_tbody_tr]:border-white/10",
                    "[&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-white/[0.06]",
                    "[&_th:first-child]:pl-3 [&_th:first-child]:pr-3 md:[&_th:first-child]:pl-5 md:[&_th:first-child]:pr-4 [&_th:first-child]:text-left",
                    "[&_th:not(:first-child)]:px-3 md:[&_th:not(:first-child)]:px-5 [&_th:not(:first-child)]:text-right",
                    "[&_th:last-child]:pr-3 md:[&_th:last-child]:pr-5",
                    "[&_td:first-child]:pl-3 [&_td:first-child]:pr-3 md:[&_td:first-child]:pl-5 md:[&_td:first-child]:pr-4 [&_td:first-child]:text-left",
                    "[&_td:not(:first-child)]:px-3 md:[&_td:not(:first-child)]:px-4 [&_td:not(:first-child)]:text-right [&_td:not(:first-child)]:whitespace-nowrap",
                    "[&_td:last-child]:pr-3 md:[&_td:last-child]:pr-5"
                  )}
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {children}
                </table>
              </div>
            </div>
          ),
          thead: ({ children }) => (
            <thead style={{ color: PLACEHOLDER_COLOR_DARK, backgroundColor: BACKGROUND_DT }}>
              {children}
            </thead>
          ),
          tbody: ({ children }) => <tbody>{children}</tbody>,
          tr: ({ children }) => <tr>{children}</tr>,
          th: ({ children }) => (
            <th className="py-2.5 text-sm font-medium align-middle">
              {withChips(children)}
            </th>
          ),
          td: ({ children }) => (
            <td className="py-2.5 text-sm align-middle" style={{ color: ACTIVE_TEXT_DARK }}>
              {withChips(children)}
            </td>
          ),
  }), [entityCatalog]);

  return (
    <div
      className={cn(
        "ai-chat-md text-base font-normal leading-relaxed break-words [&_*]:max-w-full",
        className
      )}
      style={{ color: ACTIVE_TEXT_DARK }}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {enrichedContent}
      </ReactMarkdown>
    </div>
  );
});
