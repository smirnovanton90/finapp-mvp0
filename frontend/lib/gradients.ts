export const PINK_GRADIENT = "linear-gradient(90deg, #2491FF 0%, #6C5DD7 45%, #B33F77 100%)";

/**
 * Шапка раздела активов: холодный сине-индиговый градиент,
 * чтобы зелёные суммы (#34D399) читались контрастно.
 */
export const ASSET_SECTION_GRADIENT =
  "linear-gradient(90deg, #0F6B8C 0%, #2A5A9E 48%, #3D3A8C 100%)";

/**
 * Шапка раздела обязательств: тёмный сливово-бордовый градиент,
 * чтобы красные суммы (#FB4C4F) читались контрастно.
 */
export const LIABILITY_SECTION_GRADIENT =
  "linear-gradient(90deg, #3A1A52 0%, #6B1D4A 52%, #7A2040 100%)";

/** Градиент голубой: линейный от #0082D3 до #4D3BF6 */
export const BLUE_GRADIENT = "linear-gradient(90deg, #0082D3 0%, #4D3BF6 100%)";

/** Окно на экранах входа и регистрации: фиолетовый свет сверху, почти чёрный снизу. */
export const AUTH_WINDOW_GRADIENT =
  "linear-gradient(180deg, #AB7AFF 0%, #5C29C7 32%, #1A0A33 68%, #08050D 100%)";

export const AUTH_BG_GRADIENT =
  "radial-gradient(1800px 1200px at 0% 0%, rgba(127, 58, 161, 0.95) 0%, rgba(127, 58, 161, 0) 78%)," +
  "radial-gradient(1800px 1200px at 100% 0%, rgba(15, 8, 59, 0.95) 0%, rgba(15, 8, 59, 0) 78%)," +
  "radial-gradient(1900px 1400px at 0% 100%, rgba(12, 5, 22, 0.98) 0%, rgba(12, 5, 22, 0) 82%)," +
  "radial-gradient(1900px 1400px at 100% 100%, rgba(84, 22, 181, 0.92) 0%, rgba(84, 22, 181, 0) 82%)," +
  "linear-gradient(135deg, #0C0516 0%, #0F083B 100%)";

export const AUTH_BG_GRADIENT_LIGHT =
  "radial-gradient(1400px 1000px at 0% 0%, rgba(127, 58, 161, 0.30) 0%, rgba(127, 58, 161, 0) 78%)," +
  "radial-gradient(1400px 1000px at 100% 0%, rgba(84, 22, 181, 0.26) 0%, rgba(84, 22, 181, 0) 78%)," +
  "radial-gradient(1600px 1200px at 0% 100%, rgba(36, 145, 255, 0.22) 0%, rgba(36, 145, 255, 0) 82%)," +
  "radial-gradient(1600px 1200px at 100% 100%, rgba(179, 63, 119, 0.18) 0%, rgba(179, 63, 119, 0) 82%)," +
  "linear-gradient(135deg, #FFFFFF 0%, #F3F0FF 45%, #EEE9FF 100%)";

/** Начало градиента приложения и фон мобильного дашборда (color/app-bg-start). */
export const APP_BG_START = "#040308";

// Dark theme gradient for основное приложение (кабинет, дашборд и т.п.)
export const APP_BG_GRADIENT = `linear-gradient(135deg, ${APP_BG_START} 0%, #4B4197 100%)`;

// Градиент выбранного элемента в сайдбаре (и селекторе)
export const SIDEBAR_SELECTED_GRADIENT =
  "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)";

// Градиент заливки выбранного элемента селектора
// Linear gradient: #4638A9 0% -> ACCENT2 (#5544D1) 50% -> #4638A9 100%
export const SEGMENTED_SELECTOR_SELECTED_GRADIENT =
  "linear-gradient(to right, #4638A9 0%, #5544D1 50%, #4638A9 100%)";

// Градиент для виджета просроченных транзакций (когда есть просроченные, opacity 40%)
export const OVERDUE_TRANSACTIONS_GRADIENT =
  "linear-gradient(to right, rgba(223, 30, 104, 0.4), rgba(121, 16, 56, 0.4))";

// Градиент для виджета просроченных транзакций (когда нет просроченных, opacity 40%)
export const NO_OVERDUE_TRANSACTIONS_GRADIENT =
  "linear-gradient(to right, rgba(52, 211, 153, 0.4), rgba(16, 121, 74, 0.4))";

/** Градиент шапки страницы актива на мобильной: тёмные фиолетовые, оранжево-красные и оранжево-жёлтые пятна, мягкий размытый вид. */
export const ASSET_DETAIL_HEADER_GRADIENT =
  "radial-gradient(ellipse 100% 80% at 90% 10%, rgba(255, 100, 80, 0.45) 0%, rgba(255, 80, 60, 0.15) 40%, transparent 70%)," +
  "radial-gradient(ellipse 90% 70% at 10% 90%, rgba(255, 180, 100, 0.3) 0%, rgba(255, 140, 60, 0.1) 45%, transparent 70%)," +
  "radial-gradient(ellipse 140% 120% at 50% 50%, rgba(106, 13, 173, 0.5) 0%, rgba(44, 11, 79, 0.85) 60%)," +
  "linear-gradient(180deg, #0a0612 0%, #1a0d2e 35%, #2C0B4F 100%)";

/** Более яркий вариант градиента шапки страницы актива — только для мобильной вёрстки. */
export const ASSET_DETAIL_HEADER_GRADIENT_MOBILE =
  "radial-gradient(ellipse 100% 80% at 90% 10%, rgba(255, 120, 90, 0.65) 0%, rgba(255, 90, 70, 0.25) 40%, transparent 70%)," +
  "radial-gradient(ellipse 90% 70% at 10% 90%, rgba(255, 200, 120, 0.5) 0%, rgba(255, 160, 80, 0.2) 45%, transparent 70%)," +
  "radial-gradient(ellipse 140% 120% at 50% 50%, rgba(126, 40, 200, 0.6) 0%, rgba(60, 20, 110, 0.9) 60%)," +
  "linear-gradient(180deg, #0d0818 0%, #221038 35%, #3d1560 100%)";