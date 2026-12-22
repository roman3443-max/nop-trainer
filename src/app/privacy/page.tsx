import Link from "next/link";

export const metadata = {
  title: "Политика обработки персональных данных"
};

export default function PrivacyPage() {
  const operatorName = process.env.PRIVACY_OPERATOR_NAME?.trim() || "[ЗАПОЛНИТЕ: наименование оператора]";
  const operatorContact = process.env.PRIVACY_OPERATOR_CONTACT?.trim() || "Администратор курса: укажите контакт вашей организации.";
  const retentionText =
    process.env.PRIVACY_RETENTION_TEXT?.trim() ||
    "Данные хранятся в течение курса и согласованного срока после него. Удаление — по запросу администратору курса.";
  const llmProviderText =
    process.env.PRIVACY_LLM_PROVIDER_TEXT?.trim() ||
    "Хостинг-провайдеру, поставщику базы данных и LLM-провайдеру — только в объёме, необходимом для работы курса. Перечень и место обработки зависят от выбранного деплоя.";
  return (
    <main className="min-h-screen bg-page px-4 py-10 lg:px-8">
      <article className="mx-auto max-w-3xl rounded-lg border border-line bg-white p-6 shadow-sm lg:p-8">
        <Link href="/login" className="text-sm font-semibold text-brand-dark">
          ← Ко входу
        </Link>
        <h1 className="mt-4 font-heading text-3xl font-bold text-ink">Политика обработки персональных данных</h1>
        <p className="mt-4 text-sm text-muted">Редакция от 26.11.2026. Шаблон для внутреннего курса; перед публичным запуском согласуйте с юристом по 152-ФЗ.</p>

        <h2 className="mt-8 font-heading text-xl font-bold text-ink">1. Какие данные обрабатываются</h2>
        <p className="mt-2 text-ink">Никнейм или имя, номер группы, хэш PIN, история попыток и реплики диалога, технические данные сессии.</p>

        <h2 className="mt-6 font-heading text-xl font-bold text-ink">2. Зачем</h2>
        <p className="mt-2 text-ink">Чтобы провести учебную симуляцию, сохранить прогресс, показать разбор и обеспечить работу тренажёра.</p>

        <h2 className="mt-6 font-heading text-xl font-bold text-ink">3. Кому передаются</h2>
        <p className="mt-2 text-ink">{llmProviderText}</p>

        <h2 className="mt-6 font-heading text-xl font-bold text-ink">4. Сроки и удаление</h2>
        <p className="mt-2 text-ink">{retentionText}</p>

        <h2 className="mt-6 font-heading text-xl font-bold text-ink">5. Права</h2>
        <p className="mt-2 text-ink">Вы можете запросить доступ, уточнение или удаление своих данных, обратившись к администратору курса.</p>

        <h2 className="mt-6 font-heading text-xl font-bold text-ink">6. Контакты</h2>
        <p className="mt-2 text-ink">Оператор: {operatorName}</p>
        <p className="mt-2 text-ink">{operatorContact}</p>
      </article>
    </main>
  );
}
