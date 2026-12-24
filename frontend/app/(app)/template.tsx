"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Remount на каждый переход внутри (app) — чтобы на мобилке
 * срабатывала та же плавная появка, что у экрана настроек.
 * На десктопе без flex-1: иначе justify-center уезжает длинные страницы вверх.
 * Исключение — отчёты: у них собственный внутренний скролл на всю высоту.
 */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isReportsPage =
    pathname === "/reports" || Boolean(pathname?.startsWith("/reports/"));

  return (
    <div
      className={cn(
        "mobile-page-enter flex min-h-0 w-full flex-1 flex-col",
        !isReportsPage && "md:block md:flex-none md:min-h-0"
      )}
    >
      {children}
    </div>
  );
}
