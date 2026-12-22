import { resolveProviderName } from "@/lib/llm-env";

function keyName() {
  const provider = resolveProviderName(process.env as { LLM_PROVIDER?: string });
  return provider === "kimi" ? "KIMI_API_KEY" : provider === "chat" ? "CHAT_API_KEY" : "OPENAI_API_KEY";
}

export function getLlmErrorCode(error: unknown, fallback: string) {
  if (!(error instanceof Error)) {
    return fallback;
  }
  const details = error as Error & { code?: string; status?: number; type?: string };
  const message = error.message.toLowerCase();
  if (details.status) {
    return `${fallback}_http_${details.status}`;
  }
  if (details.code) {
    return `${fallback}_${details.code}`;
  }
  if (details.type) {
    return `${fallback}_${details.type}`;
  }
  if (message.includes("connection")) {
    return `${fallback}_connection_error`;
  }
  if (message.includes("timeout") || message.includes("timed out")) {
    return `${fallback}_timeout`;
  }
  return fallback;
}

export function getLlmUserMessage(error: unknown, fallback: string) {
  const details = error as { code?: string; message?: string; status?: number } | null;
  const text = `${details?.code ?? ""} ${details?.message ?? ""}`.toLowerCase();
  const status = details?.status;
  if (text.includes("unsupported_country_region_territory") || text.includes("country, region, or territory not supported")) {
    return "OpenAI не принимает запросы с текущего региона сервера. Локально повтор не поможет: используйте развёрнутую версию с сервером в поддерживаемом регионе.";
  }
  if (text.includes("expired_secret_key") || text.includes("api key has expired") || text.includes("expired api key")) {
    return `Срок действия ключа LLM истёк. Создайте новый ключ, обновите ${keyName()} в .env и перезапустите сервер.`;
  }
  if (status === 401 || status === 403 || text.includes("incorrect api key") || text.includes("invalid_api_key")) {
    return `Ключ LLM недействителен или не имеет доступа. Проверьте ${keyName()} на сервере.`;
  }
  if (text.includes("exceeded_current_quota_error") || text.includes("insufficient balance")) {
    const provider = resolveProviderName(process.env as { LLM_PROVIDER?: string });
    return provider === "kimi"
      ? "На API-балансе Kimi недостаточно средств. Пополните баланс в Kimi Open Platform и повторите попытку."
      : "Для OpenAI API исчерпан доступный баланс или лимит расходов. Проверьте биллинг аккаунта.";
  }
  if (status === 429) {
    return "Провайдер LLM временно ограничил запросы. Подождите минуту и попробуйте ещё раз; диалог сохранён.";
  }
  if (status && status >= 500 && status <= 503) {
    return "Провайдер LLM временно недоступен. Диалог сохранён; попробуйте повторить запрос позже.";
  }
  return fallback;
}
