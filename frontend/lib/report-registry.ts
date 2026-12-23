export type ReportId =
  | "assets-dynamics"
  | "income-expense-by-period"
  | "plan-fact"
  | "counterparty-settlements";

export const REPORT_ICON_PATHS: Record<ReportId, string> = {
  "assets-dynamics": "/icons-3d/brokerage.png",
  "income-expense-by-period": "/images/dashboard-widgets/cashflow.png",
  "plan-fact": "/images/dashboard-widgets/goals.png",
  "counterparty-settlements": "/images/navigation/contacts.png",
};
