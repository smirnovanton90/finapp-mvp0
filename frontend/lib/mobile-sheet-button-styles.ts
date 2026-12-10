import type { CSSProperties } from "react";

/** Primary CTA из мобильной шторки фильтров («Показать»). */
export const MOBILE_SHEET_PRIMARY_BUTTON_STYLE = {
  "--auth-primary-bg":
    "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
  "--auth-primary-bg-hover":
    "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
} as CSSProperties;

/** Secondary/glass из мобильной шторки фильтров («Сбросить»). */
export const MOBILE_SHEET_GLASS_BUTTON_STYLE = {
  "--glass-bg": "rgba(108, 93, 215, 0.22)",
  "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
} as CSSProperties;

export const MOBILE_SHEET_BUTTON_CLASS =
  "min-h-12 rounded-lg border-0 text-base font-medium";
