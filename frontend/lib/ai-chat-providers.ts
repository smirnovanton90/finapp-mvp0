/** Провайдеры и каталог моделей AI-чата. */

import { aiProviderIconPath } from "@/lib/image-paths";

export type AiChatProviderId = "deepseek" | "yandex";

export type AiChatModelOption = {
  value: string;
  label: string;
  provider: AiChatProviderId;
  vision?: boolean;
};

export const PROVIDER_LABELS: Record<AiChatProviderId, string> = {
  deepseek: "DeepSeek",
  yandex: "Яндекс",
};

/** Подпись в селекторе: «Провайдер - модель». */
export function formatAiModelMenuLabel(model: AiChatModelOption): string {
  return `${PROVIDER_LABELS[model.provider]} - ${model.label}`;
}

export function aiProviderIconSrc(provider: AiChatProviderId): string {
  return aiProviderIconPath(provider);
}

export const DEEPSEEK_MODELS: AiChatModelOption[] = [
  { value: "deepseek-chat", label: "Chat", provider: "deepseek" },
  { value: "deepseek-reasoner", label: "Reasoner", provider: "deepseek" },
  {
    value: "deepseek-flash",
    label: "Flash (vision)",
    provider: "deepseek",
    vision: true,
  },
];

export const YANDEX_MODELS: AiChatModelOption[] = [
  { value: "yandexgpt/latest", label: "YandexGPT Pro", provider: "yandex" },
  { value: "yandexgpt-lite/latest", label: "YandexGPT Lite", provider: "yandex" },
  {
    value: "qwen3-235b-a22b-fp8/latest",
    label: "Qwen3 235B",
    provider: "yandex",
  },
  { value: "gpt-oss-120b/latest", label: "GPT OSS 120B", provider: "yandex" },
  { value: "gpt-oss-20b/latest", label: "GPT OSS 20B", provider: "yandex" },
  {
    value: "qwen3.5-35b/latest",
    label: "Qwen3.5 35B (vision)",
    provider: "yandex",
    vision: true,
  },
  {
    value: "deepseek-v4.1-flash/latest",
    label: "DeepSeek V4.1 Flash (vision)",
    provider: "yandex",
    vision: true,
  },
];

export const YANDEX_VISION_MODEL = "qwen3.5-35b/latest";
export const DEEPSEEK_VISION_MODEL = "deepseek-flash";

export function providerForModel(
  model: string,
  explicit?: string | null
): AiChatProviderId {
  if (explicit === "deepseek" || explicit === "yandex") return explicit;
  const m = (model || "").trim().toLowerCase();
  if (m.startsWith("gpt://") || m.startsWith("ds://")) return "yandex";
  if (
    m === "deepseek-chat" ||
    m === "deepseek-reasoner" ||
    m === "deepseek-flash"
  ) {
    return "deepseek";
  }
  if (m.startsWith("deepseek-") && !m.includes("/")) return "deepseek";
  if (
    m.startsWith("yandexgpt") ||
    m.startsWith("gpt-oss") ||
    m.startsWith("qwen") ||
    m.startsWith("alice") ||
    m.includes("/latest") ||
    m.startsWith("deepseek-v")
  ) {
    return "yandex";
  }
  return "deepseek";
}

export function visionModelForProvider(provider: AiChatProviderId): string {
  return provider === "yandex" ? YANDEX_VISION_MODEL : DEEPSEEK_VISION_MODEL;
}

export function availableAiModels(opts: {
  deepseek?: boolean;
  yandex?: boolean;
}): AiChatModelOption[] {
  const out: AiChatModelOption[] = [];
  if (opts.deepseek) out.push(...DEEPSEEK_MODELS);
  if (opts.yandex) out.push(...YANDEX_MODELS);
  return out;
}
