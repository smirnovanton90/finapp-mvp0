/** Parse app deep-links emitted by Finatik into entity refs for icon chips. */

export type AiChatEntityRef =
  | { kind: "asset"; id: number }
  | { kind: "counterparty"; id: number }
  | { kind: "category"; id: number }
  | { kind: "transaction"; id: number }
  | { kind: "transactions" };

export function parseAiChatEntityRef(href: string): AiChatEntityRef | null {
  let path = href;
  let search = "";
  try {
    if (href.startsWith("http://") || href.startsWith("https://")) {
      const url = new URL(href);
      path = url.pathname;
      search = url.search;
    } else {
      const q = href.indexOf("?");
      if (q >= 0) {
        path = href.slice(0, q);
        search = href.slice(q);
      }
    }
  } catch {
    return null;
  }

  const asset = path.match(/^\/assets\/(\d+)\/?$/);
  if (asset) {
    const id = Number(asset[1]);
    if (Number.isFinite(id) && id > 0) return { kind: "asset", id };
  }

  const tx = path.match(/^\/transactions\/(\d+)\/?$/);
  if (tx) {
    const id = Number(tx[1]);
    if (Number.isFinite(id) && id > 0) return { kind: "transaction", id };
  }

  if (path === "/transactions") {
    return { kind: "transactions" };
  }

  if (path === "/counterparties" || path === "/categories") {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    const id = Number(params.get("id"));
    if (Number.isFinite(id) && id > 0) {
      return path === "/counterparties"
        ? { kind: "counterparty", id }
        : { kind: "category", id };
    }
  }

  return null;
}
