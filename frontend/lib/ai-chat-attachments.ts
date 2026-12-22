/**
 * Подготовка вложений AI-чата для мультимодальной модели:
 * изображения и страницы PDF — как base64 (vision),
 * текстовые файлы — как текст.
 */

import "@/lib/pdf/pdfjs-polyfill";
import { getDocument } from "pdfjs-dist";
import * as XLSX from "xlsx";

import { ensurePdfWorkerSrc } from "@/lib/pdf/pdf-worker";

export const AI_CHAT_MAX_FILES = 5;
export const AI_CHAT_MAX_BYTES = 8 * 1024 * 1024;
export const AI_CHAT_MAX_CHARS_PER_FILE = 60_000;
export const AI_CHAT_MAX_CHARS_TOTAL = 120_000;
export const AI_CHAT_MAX_IMAGES_TOTAL = 12;
export const AI_CHAT_MAX_PDF_PAGES = 8;
export const AI_CHAT_IMAGE_MAX_SIDE = 1600;
export const AI_CHAT_IMAGE_JPEG_QUALITY = 0.82;

export const AI_CHAT_ACCEPT =
  ".pdf,.txt,.csv,.tsv,.json,.md,.log,.xlsx,.jpg,.jpeg,.png,.gif,.webp,image/*,text/plain,text/csv,application/pdf,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type AiChatAttachmentKind = "text" | "image";

export type AiChatAttachmentPayload = {
  filename: string;
  mime: string | null;
  kind: AiChatAttachmentKind;
  /** Текст для CSV/TXT/JSON и т.п. */
  text: string;
  /** Сырой base64 без data:-префикса для изображений / страниц PDF. */
  data_base64?: string | null;
  char_count: number;
};

export type PendingAiChatFile = {
  id: string;
  file: File;
  previewUrl?: string | null;
};

function formatLimit(value: number): string {
  return value.toLocaleString("ru-RU");
}

function isPdf(file: File): boolean {
  const name = file.name.toLowerCase();
  return file.type === "application/pdf" || name.endsWith(".pdf");
}

function isImage(file: File): boolean {
  const name = (file.name || "").toLowerCase();
  const type = (file.type || "").toLowerCase();
  if (
    type === "image/jpeg" ||
    type === "image/jpg" ||
    type === "image/png" ||
    type === "image/gif" ||
    type === "image/webp"
  ) {
    return true;
  }
  return /\.(jpe?g|png|gif|webp)$/i.test(name);
}

function isXlsx(file: File): boolean {
  const name = (file.name || "").toLowerCase();
  const type = (file.type || "").toLowerCase();
  return (
    type ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    name.endsWith(".xlsx")
  );
}

function isTextLike(file: File): boolean {
  const name = file.name.toLowerCase();
  if (file.type.startsWith("text/")) return true;
  if (
    file.type === "application/json" ||
    file.type === "application/csv" ||
    file.type === "text/csv"
  ) {
    return true;
  }
  return /\.(txt|csv|tsv|json|md|log)$/i.test(name);
}

function imageMimeFromName(name: string, fallback = "image/jpeg"): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return fallback;
}

export function validateAiChatFile(file: File): string | null {
  if (file.size <= 0) return `Файл «${file.name}» пустой`;
  if (file.size > AI_CHAT_MAX_BYTES) {
    return `«${file.name}» больше ${Math.round(AI_CHAT_MAX_BYTES / (1024 * 1024))} МБ`;
  }
  if (!isPdf(file) && !isXlsx(file) && !isTextLike(file) && !isImage(file)) {
    return `Формат «${file.name}» не поддерживается. Можно прикрепить PDF, изображения (JPG/PNG/GIF/WebP), XLSX, TXT, CSV, JSON, MD`;
  }
  return null;
}

async function fileToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error ?? new Error("Не удалось прочитать файл"));
    reader.readAsDataURL(blob);
  });
}

function splitDataUrl(dataUrl: string): { mime: string; base64: string } {
  const match = /^data:([^;]+);base64,([\s\S]+)$/.exec(dataUrl.trim());
  if (!match) throw new Error("Некорректный data URL изображения");
  return { mime: match[1], base64: match[2] };
}

/** Сжимает изображение в JPEG (или оставляет PNG для прозрачности при малом размере). */
async function compressImageFile(file: File): Promise<{ mime: string; base64: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = AI_CHAT_IMAGE_MAX_SIDE;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas недоступен");
    ctx.drawImage(bitmap, 0, 0, w, h);
    const preferPng =
      file.type === "image/png" && file.size < 1.2 * 1024 * 1024 && scale === 1;
    const mime = preferPng ? "image/png" : "image/jpeg";
    const dataUrl = preferPng
      ? canvas.toDataURL("image/png")
      : canvas.toDataURL("image/jpeg", AI_CHAT_IMAGE_JPEG_QUALITY);
    return splitDataUrl(dataUrl);
  } finally {
    bitmap.close();
  }
}

async function pdfPagesToImages(file: File): Promise<AiChatAttachmentPayload[]> {
  ensurePdfWorkerSrc();
  const buffer = await file.arrayBuffer();
  const pdf = await getDocument({ data: buffer }).promise;
  try {
    if (pdf.numPages > AI_CHAT_MAX_PDF_PAGES) {
      throw new Error(
        `PDF «${file.name}» содержит ${pdf.numPages} стр., а можно прикрепить не больше ${AI_CHAT_MAX_PDF_PAGES}. Разбейте документ на части.`
      );
    }
    const pageCount = pdf.numPages;
    const out: AiChatAttachmentPayload[] = [];
    const baseName = file.name.slice(0, 220) || "document.pdf";

    for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const unscaled = page.getViewport({ scale: 1 });
      const scale = Math.min(2, AI_CHAT_IMAGE_MAX_SIDE / Math.max(unscaled.width, unscaled.height));
      const viewport = page.getViewport({ scale: Math.max(1, scale) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas недоступен для PDF");
      await page.render({ canvasContext: ctx, viewport }).promise;
      const dataUrl = canvas.toDataURL("image/jpeg", AI_CHAT_IMAGE_JPEG_QUALITY);
      const { mime, base64 } = splitDataUrl(dataUrl);
      out.push({
        filename: `${baseName}#p${pageNum}`,
        mime,
        kind: "image",
        text: "",
        data_base64: base64,
        char_count: 0,
      });
    }

    if (!out.length) {
      throw new Error(`Не удалось отрисовать страницы «${file.name}»`);
    }
    return out;
  } finally {
    await pdf.destroy().catch(() => undefined);
  }
}

async function prepareImageAttachment(file: File): Promise<AiChatAttachmentPayload> {
  const { mime, base64 } = await compressImageFile(file);
  if (!base64) throw new Error(`Не удалось прочитать изображение «${file.name}»`);
  return {
    filename: file.name.slice(0, 260) || "image.jpg",
    mime: mime || imageMimeFromName(file.name, file.type || "image/jpeg"),
    kind: "image",
    text: "",
    data_base64: base64,
    char_count: 0,
  };
}

async function prepareTextAttachment(file: File): Promise<AiChatAttachmentPayload> {
  const raw = await file.text();
  const text = raw.replace(/\u0000/g, "").trim();
  if (!text) {
    throw new Error(`Не удалось прочитать текст из «${file.name}»`);
  }
  if (text.length > AI_CHAT_MAX_CHARS_PER_FILE) {
    throw new Error(
      `«${file.name}» содержит ${formatLimit(text.length)} символов, а лимит — ${formatLimit(AI_CHAT_MAX_CHARS_PER_FILE)}. Разделите файл на части и прикрепите их по очереди.`
    );
  }
  return {
    filename: file.name.slice(0, 260) || "file",
    mime: file.type || null,
    kind: "text",
    text,
    data_base64: null,
    char_count: text.length,
  };
}

async function prepareXlsxAttachment(file: File): Promise<AiChatAttachmentPayload> {
  let workbook: XLSX.WorkBook;
  try {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  } catch {
    throw new Error(
      `Не удалось открыть XLSX «${file.name}». Убедитесь, что файл не повреждён.`
    );
  }

  const sheetNames = workbook.SheetNames ?? [];
  if (!sheetNames.length) {
    throw new Error(`В файле «${file.name}» нет листов.`);
  }

  const parts: string[] = [];
  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const csv = XLSX.utils
      .sheet_to_csv(sheet, { blankrows: false, dateNF: "yyyy-mm-dd" })
      .replace(/\u0000/g, "")
      .trim();
    if (!csv) continue;
    parts.push(`=== Лист: ${sheetName} ===\n${csv}`);
  }

  const text = parts.join("\n\n").trim();
  if (!text) {
    throw new Error(`В файле «${file.name}» нет данных.`);
  }
  if (text.length > AI_CHAT_MAX_CHARS_PER_FILE) {
    throw new Error(
      `«${file.name}» содержит ${formatLimit(text.length)} символов, а лимит — ${formatLimit(AI_CHAT_MAX_CHARS_PER_FILE)}. Разделите таблицу на части и прикрепите их по очереди.`
    );
  }

  return {
    filename: file.name.slice(0, 260) || "file.xlsx",
    mime:
      file.type ||
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    kind: "text",
    text,
    data_base64: null,
    char_count: text.length,
  };
}

/** @deprecated используйте prepareAiChatAttachment */
export async function extractAiChatAttachment(
  file: File
): Promise<AiChatAttachmentPayload> {
  return prepareAiChatAttachment(file).then((list) => {
    if (!list.length) throw new Error(`Пустой результат для «${file.name}»`);
    return list[0];
  });
}

export async function prepareAiChatAttachment(
  file: File
): Promise<AiChatAttachmentPayload[]> {
  const err = validateAiChatFile(file);
  if (err) throw new Error(err);

  if (isImage(file)) {
    return [await prepareImageAttachment(file)];
  }
  if (isPdf(file)) {
    return pdfPagesToImages(file);
  }
  if (isXlsx(file)) {
    return [await prepareXlsxAttachment(file)];
  }
  if (isTextLike(file)) {
    return [await prepareTextAttachment(file)];
  }
  throw new Error(`«${file.name}»: неподдерживаемый тип`);
}

export async function prepareAiChatAttachments(
  files: File[]
): Promise<AiChatAttachmentPayload[]> {
  if (files.length > AI_CHAT_MAX_FILES) {
    throw new Error(`Можно прикрепить не больше ${AI_CHAT_MAX_FILES} файлов`);
  }
  const payloads: AiChatAttachmentPayload[] = [];
  let totalChars = 0;
  let totalImages = 0;

  for (const file of files) {
    const prepared = await prepareAiChatAttachment(file);
    for (const payload of prepared) {
      if (payload.kind === "image") {
        totalImages += 1;
        if (totalImages > AI_CHAT_MAX_IMAGES_TOTAL) {
          throw new Error(
            `Слишком много изображений (лимит ${AI_CHAT_MAX_IMAGES_TOTAL}, в т.ч. страницы PDF)`
          );
        }
        if (!payload.data_base64) {
          throw new Error(`Пустые данные изображения «${payload.filename}»`);
        }
      } else {
        totalChars += payload.char_count;
        if (totalChars > AI_CHAT_MAX_CHARS_TOTAL) {
          throw new Error("Слишком много текста в прикреплённых файлах");
        }
        if (!(payload.text || "").trim()) {
          throw new Error(`Пустой текст в «${payload.filename}»`);
        }
      }
      payloads.push(payload);
    }
  }
  return payloads;
}

/** @deprecated используйте prepareAiChatAttachments */
export async function extractAiChatAttachments(
  files: File[]
): Promise<AiChatAttachmentPayload[]> {
  return prepareAiChatAttachments(files);
}

export function makePendingAiChatFile(file: File): PendingAiChatFile {
  const previewUrl =
    typeof URL !== "undefined" && isImage(file) ? URL.createObjectURL(file) : null;
  return {
    id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    previewUrl,
  };
}

export function revokePendingAiChatFile(pending: PendingAiChatFile): void {
  if (pending.previewUrl) {
    try {
      URL.revokeObjectURL(pending.previewUrl);
    } catch {
      /* ignore */
    }
  }
}

export function revokePendingAiChatFiles(pending: PendingAiChatFile[]): void {
  for (const p of pending) revokePendingAiChatFile(p);
}

export function isAiChatImageFile(file: File): boolean {
  return isImage(file);
}

/** Собирает File[] из clipboard (скриншоты / файлы). */
export function filesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];
  const out: File[] = [];
  if (data.files?.length) {
    for (let i = 0; i < data.files.length; i += 1) {
      const f = data.files.item(i);
      if (f) out.push(f);
    }
  }
  if (out.length) return out;

  const items = data.items;
  if (!items) return out;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.kind !== "file") continue;
    const f = item.getAsFile();
    if (f) out.push(f);
  }
  return out;
}

/** Не используется снаружи — оставлено для возможных data-url тестов. */
export async function dataUrlFromBlob(blob: Blob): Promise<string> {
  return fileToDataUrl(blob);
}
