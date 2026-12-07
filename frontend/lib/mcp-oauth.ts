import { API_BASE } from "@/lib/api";

export type McpOAuthPermission = {
  id: string;
  title: string;
  description: string;
};

export type McpOAuthUser = {
  id: number;
  name: string | null;
  login: string | null;
};

export type McpOAuthContext = {
  session: string;
  client_name: string;
  scopes: string[];
  permissions: McpOAuthPermission[];
  user: McpOAuthUser | null;
};

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join("; ") || res.statusText;
    }
  } catch {
    /* ignore */
  }
  return res.statusText || "Ошибка запроса";
}

export async function fetchMcpOAuthContext(session: string): Promise<McpOAuthContext> {
  const res = await fetch(
    `${API_BASE}/oauth/mcp/context?${new URLSearchParams({ session })}`,
    { cache: "no-store" }
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function attachMcpOAuthSession(
  session: string,
  idToken: string
): Promise<McpOAuthContext> {
  const res = await fetch(`${API_BASE}/oauth/mcp/attach`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ session }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function detachMcpOAuthSession(session: string): Promise<McpOAuthContext> {
  const res = await fetch(`${API_BASE}/oauth/mcp/detach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function decideMcpOAuthConsent(
  session: string,
  decision: "approve" | "deny"
): Promise<string> {
  const res = await fetch(`${API_BASE}/oauth/mcp/consent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session, decision }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await readError(res));
  const data = (await res.json()) as { redirect_url: string };
  return data.redirect_url;
}
