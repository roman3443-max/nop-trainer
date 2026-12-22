export class TrainingBudgetError extends Error {
  readonly code: string;
  readonly userMessage: string;
  readonly status: number;

  constructor(code: string, userMessage: string, status = 402) {
    super(code);
    this.name = "TrainingBudgetError";
    this.code = code;
    this.userMessage = userMessage;
    this.status = status;
  }
}

const budgetMessages: Record<string, string> = {
  pilot_calls_exhausted: "Не хватает разрешённых запросов пилота. Диалог сохранён.",
  pilot_money_exhausted: "Не хватает бюджета пилота. Диалог сохранён.",
  training_budget_total_requests: "Исчерпан общий лимит платных запросов тренажёра. Диалог и черновик сохранены; новые платные реплики недоступны. Обратитесь к администратору.",
  training_budget_total_money: "Исчерпан общий бюджет тренажёра (500 ₽). Диалог и черновик сохранены; новые платные реплики недоступны. Обратитесь к администратору.",
  training_budget_queue_requests: "Исчерпан лимит платных запросов очереди тренировок. Диалог и черновик сохранены; новые платные реплики недоступны. Обратитесь к администратору.",
  training_budget_queue_money: "Исчерпан бюджет очереди тренировок. Диалог и черновик сохранены; новые платные реплики недоступны. Обратитесь к администратору.",
  training_finish_reserve: "Оставшегося лимита хватит только на завершение диалога и формирование разбора. Новые реплики НОП пока недоступны; нажмите «Завершить», чтобы получить разбор. История и черновик сохранены.",
  training_package_call_limit: "Достигнут лимит диагностического прогона (8 вызовов). Это ограничение теста, а не пользовательской тренировки; запустите обычный режим без диагностического лимита.",
  training_package_money_limit: "Достигнут денежный лимит диагностического прогона. Это ограничение теста, а не пользовательской тренировки.",
  training_budget_locked: "Сейчас выполняется другой платный вызов. Реплика и черновик сохранены; повторите через несколько секунд.",
  training_budget_stopped: "Платные вызовы остановлены после ошибки провайдера или неподтверждённого usage. Диалог и черновик сохранены; обратитесь к администратору.",
  training_budget_unavailable: "Контроллер расходов временно недоступен. Диалог и черновик сохранены; повторите позже.",
  training_live_requires_routerai: "Live-тренировка настроена не на RouterAI. Обратитесь к администратору; mock-подмена не выполняется.",
  training_live_price_missing: "Для live-модели не задана рублёвая цена в контроллере расходов. Платный вызов остановлен; обратитесь к администратору."
};

export function trainingBudgetUserMessage(code: string | null | undefined) {
  return code ? budgetMessages[code] ?? null : null;
}

export function trainingBudgetStatus(code: string | null | undefined) {
  if (!code) return 502;
  if (code === "training_finish_reserve") return 409;
  if (code === "training_budget_locked") return 409;
  if (code === "training_package_call_limit" || code === "training_package_money_limit") return 409;
  if (code === "training_budget_stopped" || code === "training_budget_unavailable" || code === "training_live_requires_routerai" || code === "training_live_price_missing") return 503;
  return 402;
}
