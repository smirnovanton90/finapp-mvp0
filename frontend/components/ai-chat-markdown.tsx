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

import { looksLikeAsciiChart } from "@/components/ai-chat-chart";
import { isAiChatInternalHref } from "@/components/ai-chat-link-chip";

/** Временно не показываем графики в чате — вырезаем блоки из ответа модели. */
function stripAiChatCharts(content: string): string {
  return content
    .replace(/```(?:finatic-chart|chart|json-chart)\b[\s\S]*?```/gi, "")
    .replace(/```json\b[\s\S]*?"points"\s*:\s*\[[\s\S]*?```/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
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
};

function withChips(children: ReactNode) {
  return mapChildrenWithCurrencyChips(children);
}

type TableCell = { key: string; node: ReactNode };
type TableRow = { cells: TableCell[]; key: string };

const MD_ROW = "AiMdTr";
const MD_CELL = "AiMdCell";

function typeName(type: unknown): string {
  if (typeof type === "string") return type;
  if (typeof type === "function" || (typeof type === "object" && type)) {
    const t = type as { displayName?: string; name?: string };
    return t.displayName || t.name || "";
  }
  return "";
}

function AiMdThead({ children }: { children?: ReactNode }) {
  return (
    <thead style={{ color: PLACEHOLDER_COLOR_DARK, backgroundColor: BACKGROUND_DT }}>
      {children}
    </thead>
  );
}
AiMdThead.displayName = "AiMdThead";

function AiMdTbody({ children }: { children?: ReactNode }) {
  return <tbody>{children}</tbody>;
}
AiMdTbody.displayName = "AiMdTbody";

function AiMdTr({ children }: { children?: ReactNode }) {
  return <tr>{children}</tr>;
}
AiMdTr.displayName = MD_ROW;

function AiMdTh({ children }: { children?: ReactNode }) {
  return (
    <th className="py-2.5 text-sm font-medium align-middle">{withChips(children)}</th>
  );
}
AiMdTh.displayName = MD_CELL;

function AiMdTd({ children }: { children?: ReactNode }) {
  return (
    <td className="py-2.5 text-sm align-middle" style={{ color: ACTIVE_TEXT_DARK }}>
      {withChips(children)}
    </td>
  );
}
AiMdTd.displayName = MD_CELL;

function cellNodes(children: ReactNode, rowKey: string): TableCell[] {
  const out: TableCell[] = [];
  Children.forEach(children, (child, index) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return;
    if (typeName(child.type) !== MD_CELL) return;
    out.push({
      key: `${rowKey}-c${index}`,
      node: child.props.children,
    });
  });
  return out;
}

function collectTableRows(children: ReactNode): TableRow[] {
  const rows: TableRow[] = [];

  const walk = (nodes: ReactNode) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement<{ children?: ReactNode }>(child)) return;
      if (typeName(child.type) === MD_ROW) {
        const rowKey = `r${rows.length}`;
        const cells = cellNodes(child.props.children, rowKey);
        if (cells.length) {
          rows.push({ key: rowKey, cells });
        }
        return;
      }
      if (child.props.children != null) walk(child.props.children);
    });
  };

  walk(children);
  return rows;
}

/** Собираем table сами — не тащим сырые `tr` с ключами `tr-0` из thead+tbody. */
function BuiltMarkdownTable({
  rows,
  className,
}: {
  rows: TableRow[];
  className: string;
}) {
  if (!rows.length) return null;
  const [head, ...body] = rows;
  return (
    <table className={className} style={{ color: ACTIVE_TEXT_DARK }}>
      <thead style={{ color: PLACEHOLDER_COLOR_DARK, backgroundColor: BACKGROUND_DT }}>
        <tr>
          {head.cells.map((cell) => (
            <th key={cell.key} className="py-2.5 text-sm font-medium align-middle">
              {withChips(cell.node)}
            </th>
          ))}
        </tr>
      </thead>
      {body.length > 0 ? (
        <tbody>
          {body.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell) => (
                <td
                  key={cell.key}
                  className="py-2.5 text-sm align-middle"
                  style={{ color: ACTIVE_TEXT_DARK }}
                >
                  {withChips(cell.node)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      ) : null}
    </table>
  );
}

const KV_HEADER_LABELS = new Set([
  "что",
  "параметр",
  "поле",
  "name",
  "ключ",
  "свойство",
]);

function isKvHeaderRow(row: TableRow | undefined): boolean {
  if (!row?.cells[0]) return false;
  const label = codeText(row.cells[0].node).trim().toLowerCase();
  if (KV_HEADER_LABELS.has(label)) return true;
  const value = codeText(row.cells[1]?.node).trim().toLowerCase();
  return value.startsWith("значен");
}

const TABLE_BASE = cn(
  "border-collapse text-left text-sm",
  "[&_thead_tr]:border-0",
  "[&_tbody_tr]:border-t [&_tbody_tr]:border-white/10",
  "[&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-white/[0.06]",
  "[&_th]:px-3 [&_th]:text-sm [&_th]:font-medium md:[&_th]:px-4",
  "[&_th:first-child]:pl-3 md:[&_th:first-child]:pl-5",
  "[&_th:last-child]:pr-3 md:[&_th:last-child]:pr-5",
  "[&_td]:px-3 [&_td]:align-middle [&_td]:text-sm md:[&_td]:px-4",
  "[&_td:first-child]:pl-3 md:[&_td:first-child]:pl-5",
  "[&_td:last-child]:pr-3 md:[&_td:last-child]:pr-5",
  "[&_td]:break-words [&_td]:whitespace-normal [&_td]:[overflow-wrap:anywhere]"
);

function AiChatMarkdownTable({ children }: { children: ReactNode }) {
  const rows = useMemo(() => collectTableRows(children), [children]);
  const colCount = rows.reduce((max, row) => Math.max(max, row.cells.length), 0);
  const isKeyValue = colCount === 2 && rows.length >= 1;

  if (isKeyValue) {
    const cardRows = isKvHeaderRow(rows[0]) ? rows.slice(1) : rows;

    return (
      <div
        className="relative mb-4 overflow-hidden rounded-[9px] border-0 outline-none last:mb-0"
        style={{ backgroundColor: MODAL_BG }}
      >
        <div className="hidden overflow-x-auto md:block">
          <BuiltMarkdownTable
            rows={rows}
            className={cn(
              TABLE_BASE,
              "w-full min-w-0",
              "[&_th:last-child]:text-right",
              "[&_td:last-child]:text-right"
            )}
          />
        </div>

        <div className="divide-y divide-white/10 md:hidden">
          {cardRows.map((row) => (
            <div key={row.key} className="px-3 py-2.5">
              <div
                className="mb-1 text-sm font-medium"
                style={{ color: PLACEHOLDER_COLOR_DARK }}
              >
                {withChips(row.cells[0]?.node)}
              </div>
              <div
                className="text-sm leading-relaxed break-words [overflow-wrap:anywhere]"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                {withChips(row.cells[1]?.node)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative mb-4 rounded-[9px] border-0 outline-none last:mb-0"
      style={{ backgroundColor: MODAL_BG }}
    >
      <div className="max-w-full overflow-x-auto overscroll-x-contain">
        <BuiltMarkdownTable
          rows={rows}
          className={cn(TABLE_BASE, "w-max min-w-full", "[&_th]:whitespace-nowrap")}
        />
      </div>
    </div>
  );
}

export const AiChatMarkdown = memo(function AiChatMarkdown({
  content,
  className,
}: AiChatMarkdownProps) {
  // Автолинк сущностей, inline-иконки и графики временно отключены — вернём позже.
  const preparedContent = useMemo(() => {
    const withoutCharts = stripAiChatCharts(content);
    const sanitized = sanitizeAiChatContent(withoutCharts);
    const normalized = normalizeAiChatAmounts(sanitized);
    return ensureAiChatAmountSpacing(normalized);
  }, [content]);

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
          // div, не <p>: в параграфе бывают inline-чипы и иногда block (график) —
          // иначе hydration error «<p> cannot contain a nested <div>».
          p: ({ children }) => (
            <div className="mb-2.5 last:mb-0 leading-relaxed">{withChips(children)}</div>
          ),
          ul: ({ children }) => (
            <ul className="mb-2.5 list-none space-y-2 pl-0 last:mb-0 [&_ul]:mt-1.5 [&_ul]:pl-3">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-2.5 list-decimal space-y-2 pl-5 last:mb-0">{children}</ol>
          ),
          li: ({ children }) => (
            <li className="flex flex-wrap items-center gap-x-1.5 gap-y-1 leading-relaxed [&>ul]:basis-full [&>ul]:w-full">
              {withChips(children)}
            </li>
          ),
          strong: ({ children }) => <strong className="font-semibold">{withChips(children)}</strong>,
          em: ({ children }) => <em className="italic">{withChips(children)}</em>,
          a: ({ href, children }) => {
            // Внутренние ссылки на сущности — просто текст, без иконок и переходов.
            if (isAiChatInternalHref(href)) {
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
              // Графики временно скрыты.
              if (
                lang === "finatic-chart" ||
                lang === "chart" ||
                lang === "json-chart" ||
                (lang === "json" && text.includes('"points"')) ||
                (text.trim().startsWith("{") && text.includes('"points"')) ||
                looksLikeAsciiChart(text)
              ) {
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
            const text = codeText(children);
            if (!text.trim() || looksLikeAsciiChart(text)) return null;
            if (text.trim().startsWith("{") && text.includes('"points"')) return null;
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
          table: ({ children }) => <AiChatMarkdownTable>{children}</AiChatMarkdownTable>,
          thead: AiMdThead,
          tbody: AiMdTbody,
          tr: AiMdTr,
          th: AiMdTh,
          td: AiMdTd,
  }), []);

  return (
    <div
      className={cn(
        // Не ставим max-w-full на table/ячейки — иначе таблицы сжимаются и режутся.
        "ai-chat-md text-base font-normal leading-relaxed break-words [&_:not(table):not(thead):not(tbody):not(tr):not(th):not(td)]:max-w-full",
        className
      )}
      style={{ color: ACTIVE_TEXT_DARK }}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {preparedContent}
      </ReactMarkdown>
    </div>
  );
});
