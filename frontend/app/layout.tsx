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
  // app/icon.png и app/apple-icon.png подхватываются Next автоматически;
  // дублируем в metadata для явного favicon/PWA.
  icons: {
    icon: [{ url: "/icon", type: "image/png" }],
    apple: [{ url: "/apple-icon", type: "image/png" }],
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