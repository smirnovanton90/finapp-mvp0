"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "next-auth/react";
import { fetchAiConversation } from "@/lib/api";

type ChatUnreadContextValue = {
  unreadCount: number;
  refreshUnread: () => Promise<void>;
  clearUnread: () => void;
};

const ChatUnreadContext = createContext<ChatUnreadContextValue>({
  unreadCount: 0,
  refreshUnread: async () => {},
  clearUnread: () => {},
});

export function ChatUnreadProvider({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshUnread = useCallback(async () => {
    if (status !== "authenticated") {
      setUnreadCount(0);
      return;
    }
    try {
      const conv = await fetchAiConversation();
      setUnreadCount(Math.max(0, conv.unread_count ?? 0));
    } catch {
      // Сеть или чат ещё не готовы — бейдж просто не обновляем.
    }
  }, [status]);

  const clearUnread = useCallback(() => {
    setUnreadCount(0);
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void refreshUnread();
    }, 0);
    if (status !== "authenticated") {
      return () => window.clearTimeout(initial);
    }
    const timer = window.setInterval(() => {
      void refreshUnread();
    }, 20000);
    const onFocus = () => {
      void refreshUnread();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshUnread, status]);

  const value = useMemo(
    () => ({ unreadCount, refreshUnread, clearUnread }),
    [unreadCount, refreshUnread, clearUnread]
  );

  return (
    <ChatUnreadContext.Provider value={value}>{children}</ChatUnreadContext.Provider>
  );
}

export function useChatUnread() {
  return useContext(ChatUnreadContext);
}

export function ChatUnreadBadge({ className }: { className?: string }) {
  const { unreadCount } = useChatUnread();
  if (unreadCount <= 0) return null;
  return (
    <span
      className={className}
      style={{
        position: "absolute",
        top: -2,
        right: -2,
        minWidth: 16,
        height: 16,
        padding: "0 4px",
        borderRadius: 999,
        backgroundColor: "#FB4C4F",
        color: "#fff",
        fontSize: 10,
        fontWeight: 600,
        lineHeight: "16px",
        textAlign: "center",
      }}
    >
      {unreadCount > 9 ? "9+" : unreadCount}
    </span>
  );
}
