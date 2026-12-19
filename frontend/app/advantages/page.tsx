import type { Metadata, Viewport } from "next";
import { AdvantagesPage } from "@/components/landing/advantages";

export const metadata: Metadata = {
  title: "Возможности Финатика",
  description: "Капитал, стоимости актива, учёт, сверка, аналитика, платежи, планы, напоминания и советы Финатика.",
};

export const viewport: Viewport = {
  width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true,
  themeColor: "#0b0918", viewportFit: "cover",
};

export default function AdvantagesRoute() {
  return <AdvantagesPage />;
}
