export type ReportId =
  | "assets-dynamics"
  | "capital-structure"
  | "income-expense-structure"
  | "cashflow-sankey"
  | "income-expense-by-period"
  | "plan-fact"
  | "counterparty-settlements";

export const REPORT_ICON_PATHS: Record<ReportId, string> = {
  "assets-dynamics": "/icons-3d/brokerage.png",
  "capital-structure": "/images/dashboard-widgets/net-worth.png",
  "income-expense-structure": "/images/navigation/categories.png",
  "cashflow-sankey": "/icons-3d/cash.png",
  "income-expense-by-period": "/images/dashboard-widgets/cashflow.png",
  "plan-fact": "/images/dashboard-widgets/goals.png",
  "counterparty-settlements": "/images/navigation/contacts.png",
};
