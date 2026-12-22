import type { MetadataRoute } from "next";
import { APP_ICON_192_PATH, APP_ICON_512_PATH } from "@/lib/image-paths";

export default function manifest(): MetadataRoute.Manifest {
  const manifest = {
    name: "Финатик — финансы",
    short_name: "Финатик",
    description: "Учёт активов, транзакций и планирование финансов",
    start_url: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    orientation: "portrait-primary" as const,
    icons: [
      {
        src: `${APP_ICON_192_PATH}?v=20261217a`,
        sizes: "192x192",
        type: "image/png",
        purpose: "any" as const,
      },
      {
        src: `${APP_ICON_512_PATH}?v=20261217a`,
        sizes: "512x512",
        type: "image/png",
        purpose: "any" as const,
      },
      {
        src: "/icons/icon-512-maskable.png?v=20261217a",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable" as const,
      },
      {
        src: "/apple-touch-icon.png?v=20261217a",
        sizes: "180x180",
        type: "image/png",
        purpose: "any" as const,
      },
    ],
    // Web Share Target: «Поделиться» с телефона → AI-чат (Android Chrome PWA).
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [
          {
            name: "files",
            accept: [
              "application/pdf",
              "image/*",
              "image/jpeg",
              "image/png",
              "image/gif",
              "image/webp",
              "text/*",
              "application/json",
              "text/csv",
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              ".pdf",
              ".xlsx",
              ".jpg",
              ".jpeg",
              ".png",
              ".gif",
              ".webp",
              ".csv",
              ".txt",
              ".json",
              ".md",
              ".tsv",
              ".log",
            ],
          },
        ],
      },
    },
  };
  return manifest as MetadataRoute.Manifest;
}
