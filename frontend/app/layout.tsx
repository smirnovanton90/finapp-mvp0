import type { Metadata, Viewport } from "next";
import { Providers } from "./providers";
import "./globals.css";

/**
 * Canvas PWA (= фон приложения). Совпадает с mobileCanvasBg:
 * при black-translucent + viewport-fit=cover зона home indicator
 * и status bar заливается этим цветом, как --canvas в ПОРАКУПИТЬ.
 */
const PWA_CHROME_COLOR = "#000000";

export const metadata: Metadata = {
  title: "Финатик",
  description: "Учёт активов, транзакций и планирование финансов",
  applicationName: "Финатик",
  // iOS: PNG с .png и прозрачным фоном (без залитого квадрата), чтобы
  // системный tint / цвет иконок не конфликтовал с чёрным canvas.
  icons: {
    icon: [
      { url: "/icons/icon-192.png?v=20261209c", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png?v=20261209c", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png?v=20261209c", sizes: "180x180", type: "image/png" },
    ],
  },
  // Как ПОРАКУПИТЬ: black-translucent + viewport-fit=cover, отступы через env(safe-area-inset-*).
  appleWebApp: {
    capable: true,
    title: "Финатик",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  // overlays-content: клавиатура накрывает контент, layout НЕ сжимается.
  // resizes-content на iOS PWA поднимал всю оболочку/нижнюю панель и после blur
  // она «залипала» выше низа экрана.
  interactiveWidget: "overlays-content",
  // Один цвет для light/dark: иначе iOS standalone рисует светлую полосу при системной светлой теме.
  themeColor: PWA_CHROME_COLOR,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className="dark" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}