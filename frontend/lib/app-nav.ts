/**
 * Единый список разделов приложения (сайдбар, мобильная нижняя панель, верхний лоток).
 */
export type AppNavItem = {
  href: string;
  label: string;
  /** Короткая подпись для компактных сеток (мобильный лоток). */
  shortLabel: string;
  iconSrc: string;
};

export const APP_NAV: AppNavItem[] = [
  {
    href: "/dashboard",
    label: "Дэшборд",
    shortLabel: "Дэшборд",
    iconSrc: "/images/navigation/dashboard.png",
  },
  {
    href: "/assets",
    label: "Активы и обязательства",
    shortLabel: "Активы",
    iconSrc: "/images/navigation/assets.png",
  },
  {
    href: "/transactions",
    label: "Транзакции",
    shortLabel: "Транзакции",
    iconSrc: "/images/navigation/transactions.png",
  },
  {
    href: "/financial-planning",
    label: "Планы платежей",
    shortLabel: "Планы платежей",
    iconSrc: "/images/assistant-prompts/scheduled.png",
  },
  {
    href: "/budgets",
    label: "Бюджеты",
    shortLabel: "Бюджеты",
    iconSrc: "/images/dashboard-widgets/goals.png",
  },
  {
    href: "/plan-snapshots",
    label: "Срезы планов",
    shortLabel: "Срезы планов",
    iconSrc: "/images/ui/checkpoint.png",
  },
  {
    href: "/categories",
    label: "Категории",
    shortLabel: "Категории",
    iconSrc: "/images/navigation/categories.png",
  },
  {
    href: "/counterparties",
    label: "Контрагенты",
    shortLabel: "Контрагенты",
    iconSrc: "/images/navigation/contacts.png",
  },
  {
    href: "/assistant",
    label: "AI-чат",
    shortLabel: "ИИ",
    iconSrc: "/images/navigation/assistant.png",
  },
  {
    href: "/reports",
    label: "Отчеты",
    shortLabel: "Отчеты",
    iconSrc: "/images/assistant-prompts/monthly-report.png",
  },
];

export const APP_NAV_BY_HREF = Object.fromEntries(
  APP_NAV.map((item) => [item.href, item])
) as Record<string, AppNavItem>;
