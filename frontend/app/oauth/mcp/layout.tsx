"use client";

import type { ReactNode } from "react";
import { APP_BG_START } from "@/lib/gradients";

/** MCP OAuth UI: AuthShell pages without redirecting logged-in users to dashboard. */
export default function McpOAuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh" style={{ background: APP_BG_START }}>
      {children}
    </div>
  );
}
