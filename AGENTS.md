# AGENTS.md

## Основные правила проекта

- `docs/trainer_nop.md` — первоисточник контента.
- `content/` генерируется командой `npm run generate:content`.
- Тексты промптов, критериев и рубрик не перефразировать.
- Скрытый контент (`rolePrompt`, `graderRubric`, `grader.md`, скрытые факторы, data room) должен использоваться только в server components или route handlers.
- Клиенту отдавать только публичный DTO из `toPublicSimulation`.
- После изменений, связанных с контентом или клиентским бандлом, запускать `npm run verify`, затем `npm run build:local` и `npm run check:leaks`.

## Команды

```bash
npm run generate:content
npm run test
npm run typecheck
npm run verify
npm run build:local
npm run check:leaks
npm run db:migrate
npm run costs -- --period month
```

## Где что лежит

- `src/lib/content.ts` — server-only загрузка контента.
- `src/lib/public-simulation.ts` — публичный DTO.
- `src/lib/grading.ts` — проверка цитат, флагов, score2-анкоров и пересчёт баллов.
- `content/criterion-anchors.json` — data-driven анкоры для score2 и красных флагов; не публикуется в клиент.
- `src/lib/grader-schema.ts` — JSON Schema/Zod контракт разборщика.
- `src/lib/llm-cost.ts` — цены моделей и расчёт стоимости вызова в микроединицах (USD/RUB).
- `scripts/costs.mjs` — server-only отчёт по расходам (месяц/неделя/день, пользователь, модель).
- `Dockerfile`, `deploy/yandex-cloud.md` — сборка и размещение в Yandex Cloud.
- `src/lib/auth.ts` — session-cookie, PIN, login limits.
- `src/lib/progression.ts` — лесенка уровней.
- `src/app/api/attempts/[attemptId]/messages/route.ts` — streaming role route.
- `src/app/api/attempts/[attemptId]/grade/route.ts` — grader route.

## Известные TODO по контенту

- С1: событие «Деталь» описано как «на 15-й минуте» и как «к 6-й реплике НОП»; приложение использует счётчик реплик.
- Раздел «ФОРМАТ ОТВЕТА» разборщика заменяется JSON-схемой приложения.
- Разбор доступен только после 6 реплик НОП.
- С3: Наталья появляется по запросу; префикс `[Наталья]` поддержан в `src/lib/character-reply.ts` и маппится на полное имя.
