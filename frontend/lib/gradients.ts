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

/** Плашка доходов в отчёте «Доходы и расходы»: зелёно-бирюзовый градиент. */
export const INCOME_SECTION_GRADIENT =
  "linear-gradient(90deg, #0D5A4B 0%, #1B7A57 52%, #2A5A7A 100%)";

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

/**
 * Градиенты шапки деталей транзакции (mobile):
 * сверху и снизу — чёрный, в середине мягкое цветное пятно по направлению.
 */
export const TX_DETAIL_HEADER_GRADIENT_INCOME =
  "radial-gradient(ellipse 110% 70% at 50% 42%, rgba(52, 211, 153, 0.42) 0%, rgba(0, 154, 98, 0.18) 38%, transparent 72%)," +
  "radial-gradient(ellipse 70% 50% at 18% 55%, rgba(16, 185, 129, 0.22) 0%, transparent 70%)," +
  "radial-gradient(ellipse 65% 45% at 82% 48%, rgba(52, 211, 153, 0.16) 0%, transparent 68%)," +
  "linear-gradient(180deg, #000000 0%, #04110c 28%, #0a1f18 52%, #020806 78%, #000000 100%)";

export const TX_DETAIL_HEADER_GRADIENT_EXPENSE =
  "radial-gradient(ellipse 110% 70% at 50% 42%, rgba(251, 76, 79, 0.40) 0%, rgba(180, 40, 70, 0.18) 38%, transparent 72%)," +
  "radial-gradient(ellipse 70% 50% at 18% 55%, rgba(255, 105, 120, 0.18) 0%, transparent 70%)," +
  "radial-gradient(ellipse 65% 45% at 82% 48%, rgba(179, 63, 119, 0.16) 0%, transparent 68%)," +
  "linear-gradient(180deg, #000000 0%, #14060a 28%, #220c14 52%, #0a0306 78%, #000000 100%)";

export const TX_DETAIL_HEADER_GRADIENT_TRANSFER =
  "radial-gradient(ellipse 110% 70% at 50% 42%, rgba(108, 93, 215, 0.48) 0%, rgba(85, 68, 209, 0.22) 38%, transparent 72%)," +
  "radial-gradient(ellipse 70% 50% at 18% 55%, rgba(124, 108, 241, 0.22) 0%, transparent 70%)," +
  "radial-gradient(ellipse 65% 45% at 82% 48%, rgba(147, 112, 219, 0.16) 0%, transparent 68%)," +
  "linear-gradient(180deg, #000000 0%, #0a0818 28%, #16122e 52%, #05040c 78%, #000000 100%)";

/** Шапка деталей среза / плановых: оранжево-жёлтая логика планирования. */
export const TX_DETAIL_HEADER_GRADIENT_PLANNED =
  "radial-gradient(ellipse 110% 70% at 50% 42%, rgba(255, 141, 40, 0.46) 0%, rgba(255, 196, 60, 0.22) 38%, transparent 72%)," +
  "radial-gradient(ellipse 70% 50% at 18% 55%, rgba(255, 141, 40, 0.24) 0%, transparent 70%)," +
  "radial-gradient(ellipse 65% 45% at 82% 48%, rgba(255, 221, 45, 0.18) 0%, transparent 68%)," +
  "linear-gradient(180deg, #000000 0%, #140c06 28%, #241608 52%, #080503 78%, #000000 100%)";

/**
 * Шапка деталей актива/обязательства (mobile): форма как у TX (пятно в середине → чёрный),
 * палитра как у заголовков разделов на списке активов.
 * Актив: #0F6B8C / #2A5A9E / #3D3A8C. Пассив: #3A1A52 / #6B1D4A / #7A2040.
 */
export const ASSET_DETAIL_HEADER_GRADIENT_TX =
  "radial-gradient(ellipse 110% 70% at 50% 42%, rgba(42, 90, 158, 0.48) 0%, rgba(15, 107, 140, 0.22) 38%, transparent 72%)," +
  "radial-gradient(ellipse 70% 50% at 18% 55%, rgba(15, 107, 140, 0.24) 0%, transparent 70%)," +
  "radial-gradient(ellipse 65% 45% at 82% 48%, rgba(61, 58, 140, 0.20) 0%, transparent 68%)," +
  "linear-gradient(180deg, #000000 0%, #061018 28%, #0c1528 52%, #04060c 78%, #000000 100%)";

export const LIABILITY_DETAIL_HEADER_GRADIENT_TX =
  "radial-gradient(ellipse 110% 70% at 50% 42%, rgba(122, 32, 64, 0.46) 0%, rgba(107, 29, 74, 0.22) 38%, transparent 72%)," +
  "radial-gradient(ellipse 70% 50% at 18% 55%, rgba(58, 26, 82, 0.26) 0%, transparent 70%)," +
  "radial-gradient(ellipse 65% 45% at 82% 48%, rgba(122, 32, 64, 0.18) 0%, transparent 68%)," +
  "linear-gradient(180deg, #000000 0%, #120610 28%, #1e0c16 52%, #080306 78%, #000000 100%)";

/**
 * Шапка настроек отчёта / свод периода среза:
 * глубина + лёгкое акцентное свечение.
 */
export const REPORT_SETTINGS_PANEL_STYLE = {
  backgroundImage: [
    "radial-gradient(120% 90% at 100% -10%, rgba(127, 92, 255, 0.34) 0%, transparent 52%)",
    "radial-gradient(90% 70% at -5% 110%, rgba(85, 68, 209, 0.28) 0%, transparent 48%)",
    "linear-gradient(165deg, #1C1A38 0%, #14152F 48%, #10122A 100%)",
  ].join(", "),
} as const;

/**
 * На десктопе: вместо чёрной «коробки» — мягкая полупрозрачная подложка
 * (сходит в transparent вниз) + чуть усиленные цветные пятна.
 * Иначе radials почти не читаются на APP_BG_GRADIENT.
 */
export function headerGradientWithoutBlackBase(gradient: string): string {
  return gradient
    .replace(
      /,\s*linear-gradient\(180deg,\s*#000000[^)]*\)/,
      ", linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.22) 38%, rgba(0,0,0,0.06) 62%, transparent 82%)"
    )
    .replace(
      /rgba\((\d+),\s*(\d+),\s*(\d+),\s*(0\.\d+|1(?:\.0+)?|\.\d+)\)/g,
      (_match, r: string, g: string, b: string, a: string) => {
        // Не трогаем чёрную подложку выше (rgb 0,0,0).
        if (r === "0" && g === "0" && b === "0") return _match;
        const next = Math.min(0.95, Number(a) * 1.75);
        return `rgba(${r}, ${g}, ${b}, ${next.toFixed(2)})`;
      }
    );
}