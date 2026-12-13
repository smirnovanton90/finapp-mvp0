const STORAGE_KEY = "finapp.assistant.pendingPrompt";

export type AssistantHandoff = {
  prompt: string;
  files?: File[];
  /** Сразу отправить сообщение после открытия ассистента. */
  autoSend?: boolean;
};

let memoryHandoff: AssistantHandoff | null = null;

/** Сохранить промпт и открыть ассистента. */
export function openAssistantWithPrompt(
  router: { push: (href: string) => void },
  prompt: string
) {
  const text = prompt.trim();
  if (typeof window !== "undefined" && text) {
    try {
      sessionStorage.setItem(STORAGE_KEY, text);
    } catch {
      /* ignore quota */
    }
  }
  const qs = text ? `?prompt=${encodeURIComponent(text)}` : "";
  router.push(`/assistant${qs}`);
}

/**
 * Передать текст и/или файлы в новый диалог ассистента (тот же SPA — File в памяти).
 * При autoSend ассистент сам отправит сообщение после готовности провайдера.
 */
export function openAssistantWithHandoff(
  router: { push: (href: string) => void },
  handoff: AssistantHandoff
) {
  const prompt = handoff.prompt.trim();
  memoryHandoff = {
    prompt,
    files: handoff.files?.length ? [...handoff.files] : [],
    autoSend: Boolean(handoff.autoSend),
  };
  if (typeof window !== "undefined" && prompt) {
    try {
      sessionStorage.setItem(STORAGE_KEY, prompt);
    } catch {
      /* ignore quota */
    }
  }
  router.push("/assistant?handoff=1");
}

/** Забрать handoff (текст + файлы). Очищает память. */
export function consumeAssistantHandoff(): AssistantHandoff | null {
  const next = memoryHandoff;
  memoryHandoff = null;
  return next;
}

/** Забрать и очистить отложенный промпт (из storage или query). */
export function consumeAssistantPrompt(queryPrompt?: string | null): string | null {
  let fromStorage: string | null = null;
  if (typeof window !== "undefined") {
    try {
      fromStorage = sessionStorage.getItem(STORAGE_KEY);
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      fromStorage = null;
    }
  }
  const fromQuery = queryPrompt?.trim() || null;
  return fromQuery || fromStorage;
}

/** Контекст для ИИ после создания плана + произвольный запрос пользователя. */
export function buildPlanCreatedAssistantPrompt(plan: {
  id: number;
  name: string;
  direction: string;
  comment?: string | null;
}, userText?: string): string {
  const directionLabel = plan.direction === "INCOME" ? "доход" : "расход";
  const lines = [
    `План «${plan.name}» УЖЕ создан (plan_id=${plan.id}, вид=${directionLabel}).`,
    "Сначала вызови get_plan(plan_id) — не создавай второй план.",
    "Добавь плановые транзакции через create_transactions: transaction_type=PLANNED и plan_id этого плана.",
    "Если платёж нужно разбить по категориям, передай parts=[{amount, category_id, comment?}] — части прикрепятся к этой плановой.",
    "Уточни счета, категории, суммы и даты при необходимости.",
  ];
  if (plan.comment?.trim()) {
    lines.push(`Комментарий к плану: ${plan.comment.trim()}`);
  }
  const user = userText?.trim();
  if (user) {
    lines.push("", "Запрос пользователя:", user);
  } else {
    lines.push(
      "",
      "Пользователь приложил файл(ы) или просит разобрать вложение — создай по ним плановые операции."
    );
  }
  return lines.join("\n");
}
