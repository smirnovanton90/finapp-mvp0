import type { AiToolTraceItem } from "@/lib/api";

/** Friendly progress copy for AI tool steps (ChatGPT/Claude-style). */
const TOOL_LABELS: Record<string, string[]> = {
  get_items: ["Смотрю активы и пассивы…", "Собираю баланс…", "Сверяю счета и активы…"],
  get_categories: ["Листаю категории…", "Ищу подходящую категорию…"],
  get_counterparties: ["Ищу контрагентов…", "Сверяю контрагентов…"],
  get_counterparty: ["Открываю карточку контрагента…"],
  get_item: ["Смотрю счёт…", "Проверяю реквизиты счёта…"],
  get_category: ["Уточняю категорию…"],
  get_goals: ["Смотрю бюджеты…"],
  get_goal: ["Открываю бюджет…"],
  get_transaction: ["Ищу операцию…", "Проверяю транзакцию…"],
  search_transactions: ["Ищу операции…", "Роюсь в истории…"],
  get_transaction_stats: ["Считаю статистику…", "Свожу итоги…"],
  get_user_context: ["Собираю контекст…", "Сверяю ваши данные…"],
  get_entity_image: ["Смотрю изображение…"],
  create_transactions: ["Создаю операцию…", "Записываю расход/доход…"],
  split_transaction: ["Делю операцию на части…"],
  create_debt_transaction: ["Оформляю долг…"],
  create_they_paid_for_me: ["Фиксирую оплату за меня…"],
  create_loan_repayment: ["Фиксирую погашение…"],
  confirm_transactions: ["Подтверждаю операции…"],
  update_transaction: ["Обновляю операцию…"],
  link_actual_to_planned: ["Связываю план и факт…", "Закрываю плановую фактической…"],
  unlink_actual_from_planned: ["Снимаю связь план↔факт…"],
  update_transactions: ["Обновляю несколько операций…"],
  delete_transaction: ["Удаляю операцию…"],
  delete_transactions: ["Удаляю операции…"],
  create_counterparty: ["Добавляю контрагента…"],
  update_counterparty: ["Обновляю контрагента…"],
  delete_counterparty: ["Удаляю контрагента…"],
  add_counterparty_synonyms: ["Добавляю синонимы контрагента…"],
  create_category: ["Создаю категорию…"],
  update_category: ["Обновляю категорию…"],
  delete_category: ["Удаляю категорию…"],
  create_goal: ["Создаю бюджет…"],
  update_goal: ["Обновляю бюджет…"],
  delete_goal: ["Удаляю бюджет…"],
  get_plan_snapshots: ["Смотрю срезы планов…", "Собираю список срезов…"],
  get_plan_snapshot: ["Открываю срез плана…"],
  delete_plan_snapshot: ["Удаляю срез плана…"],
  create_item: ["Создаю счёт…"],
  set_item_actualization_frequency: ["Сохраняю частоту актуализации…"],
  update_item: ["Обновляю счёт…"],
  archive_item: ["Архивирую счёт…"],
  close_item: ["Закрываю счёт…"],
  add_item_synonyms: ["Добавляю синонимы счёта…"],
  list_item_market_values: ["Смотрю историю оценки…", "Собираю рыночные оценки…"],
  create_item_market_value: ["Записываю рыночную стоимость…", "Добавляю оценку…"],
  update_item_market_value: ["Обновляю рыночную стоимость…"],
  delete_item_market_value: ["Удаляю рыночную оценку…"],
  get_item_cost_history: ["Строю динамику стоимости…", "Считаю историю оценки…"],
  list_balance_checkpoints: ["Смотрю контрольные точки…", "Сверяю точки баланса…"],
  create_balance_checkpoint: ["Создаю контрольную точку…", "Фиксирую баланс…"],
  update_balance_checkpoint: ["Обновляю контрольную точку…"],
  delete_balance_checkpoint: ["Удаляю контрольную точку…"],
  set_counterparty_logo: ["Обновляю логотип…"],
  set_counterparty_photo: ["Обновляю фото контрагента…"],
  set_category_photo: ["Обновляю фото категории…"],
  set_item_photo: ["Обновляю фото счёта…"],
  web_search: ["Ищу в интернете…", "Смотрю свежие источники…", "Гуляю по вебу…"],
  web_fetch: ["Читаю страницу…", "Открываю источник…"],
};

function pickLabel(name: string, index: number): string {
  const variants = TOOL_LABELS[name];
  if (!variants?.length) return "Думаю…";
  return variants[index % variants.length];
}

function createOutcomeHint(summary: string | null | undefined): string | null {
  if (!summary) return null;
  const createdMatch = summary.match(/created=(\d+)/i);
  if (createdMatch) {
    const n = Number(createdMatch[1]);
    if (n > 0) return n === 1 ? "готово" : `создано: ${n}`;
    return "не вышло — пробую иначе";
  }
  if (/accounts?:\s*(\d+)/i.test(summary)) {
    const m = summary.match(/(\d+)\s*счет/i);
    if (m) return `найдено: ${m[1]}`;
  }
  return null;
}

/** One short human-readable line for a tool step. */
export function formatAiToolTraceLabel(item: AiToolTraceItem, index = 0): string {
  const base = pickLabel(item.name, index);
  if (!item.ok) {
    if (item.name === "get_transaction") return "Не нашёл операцию — уточняю…";
    if (item.name === "create_transactions") return "Не удалось создать — исправляю данные…";
    return base.replace(/…$/, "") + " — что-то пошло не так";
  }
  const hint = createOutcomeHint(item.summary);
  if (hint && item.name === "create_transactions") {
    return hint.startsWith("готово") || hint.startsWith("создано")
      ? `Операция записана (${hint})`
      : `Создаю операцию… ${hint}`;
  }
  if (hint && item.name === "get_items") {
    return `Смотрю активы и пассивы… ${hint}`;
  }
  return base;
}
