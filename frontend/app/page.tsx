import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { Landing } from "@/components/landing/landing";

export const metadata: Metadata = {
  title: "Финатик — ваш ИИ-ассистент по финансам",
  description: "Ведите учёт сообщениями, голосом и файлами. Узнайте свой чистый капитал и оцените, как покупки повлияют на ваши планы.",
};

export const viewport: Viewport = {
  width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true,
  themeColor: "#0b0918", viewportFit: "cover",
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ landing?: string }>;
}) {
  // The installed app starts at /. Allow a landing preview without signing out.
  if ((await searchParams).landing !== "1" && await getServerSession()) redirect("/dashboard");
  return <Landing />;
}
