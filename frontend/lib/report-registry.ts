export type ReportId =
  | "monthly-summary"
  | "assets-dynamics"
  | "capital-structure"
  | "capital-change-factors"
  | "income-expense-structure"
  | "cashflow-sankey"
  | "income-expense-by-period"
  | "plan-fact"
  | "counterparty-settlements";

export const REPORT_ICON_PATHS: Record<ReportId, string> = {
  "monthly-summary": "/icons-3d/deposit.png",
  "assets-dynamics": "/icons-3d/brokerage.png",
  "capital-structure": "/images/dashboard-widgets/net-worth.png",
  "capital-change-factors": "/icons-3d/transfer-arrow.png",
  "income-expense-structure": "/images/navigation/categories.png",
  "cashflow-sankey": "/icons-3d/cash.png",
  "income-expense-by-period": "/images/dashboard-widgets/cashflow.png",
  "plan-fact": "/images/dashboard-widgets/goals.png",
  "counterparty-settlements": "/images/navigation/contacts.png",
};
