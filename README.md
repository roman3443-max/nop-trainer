# Тренажёр к курсу для НОП

AI-тренажёр для курса начальников отдела продаж. Ученик выбирает симуляцию, ведёт текстовый диалог с персонажем, завершает попытку и получает разбор по рубрике.

## Статус

Готов рабочий локальный тренажёр:

- Next.js App Router + TypeScript + Tailwind;
- Prisma/Postgres schema и начальная миграция;
- генерация структурированного контента из `docs/trainer_nop.md`;
- публичный DTO без `rolePrompt` и `graderRubric`;
- вход по имени/нику, коду группы и PIN через API;
- старт попытки с серверной проверкой лесенки уровней;
- streaming route для реплик персонажа через переключаемого LLM-провайдера;
- route разбора с JSON Schema, Zod-проверкой, пересчётом баллов и скрытием `hiddenFactors`;
- тесты на контент, DTO, цитаты, пересчёт, уровни, видимость скрытых факторов.
- каталог с реальным прогрессом, блокировками уровней, полкой бейджей и статусом аттестации;
- чат с вводными, говорящими, потоковыми ответами и безопасным восстановлением после обрыва;
- история попыток и экран разбора;
- серверные лимиты: 15 попыток и 400 реплик в сутки, 5 разборов в час, общий токен-бюджет;
- экспорт CSV и сброс PIN.

## Запуск локально

1. Установить зависимости:

```bash
npm install
```

2. Создать `.env` на основе `.env.example`.

3. Запустить Postgres:

```bash
docker compose up -d
```

4. Применить миграции:

```bash
npm run db:migrate
```

5. Сгенерировать контент и проверить проект:

```bash
npm run verify
```

6. Запустить приложение:

```bash
npm run dev
```

## Команды

- `npm run generate:content` — пересобирает `content/` из `docs/trainer_nop.md`.

Новые переменные окружения (значения не коммитятся): `TRUST_PROXY`, `IP_HASH_SALT`, `CHAT_API_KEY`, `CHAT_BASE_URL`, `CHAT_DEFAULT_HEADERS_JSON`, `CHAT_JSON_MODE`, `CHAT_STREAM_USAGE`, `PRIVACY_OPERATOR_NAME`, `PRIVACY_OPERATOR_CONTACT`, `PRIVACY_RETENTION_TEXT`, `PRIVACY_LLM_PROVIDER_TEXT`, `ADMIN_PASSWORD`.
- `npm run test` — запускает vitest.
- `npm run typecheck` — проверяет TypeScript без сборки.
- `npm run check:leaks` — проверяет `.next/static` на скрытые маркеры после build.
- `npm run verify` — генерация контента + тесты + typecheck + leak-scan.
- `npm run build:local` — локальная production-сборка без `migrate deploy`.
- `npm run build` — production-сборка с `prisma migrate deploy`.
- `npm run reset-pin -- "Имя" группа [PIN]` — меняет PIN и завершает сессии ученика.
- `npm run export -- --out exports/attempts.csv` — выгружает попытки в CSV; без `--out` печатает CSV в консоль.
- `npm run costs -- --period month` — server-only отчёт по расходам на LLM: месяц/неделя/день, пользователь, провайдер и модель. Есть `--from`, `--to`, `--user`, `--model`, `--json`; пользовательский UI этот отчёт не видит.
- `npm run smoke` — проверяет доступность ключевых страниц и публичного API без вызова LLM. При необходимости задайте `SMOKE_URL`.
- `npm run eval -- c0` — вручную проверяет реальную модель на сильной, слабой и инъекционной стенограммах. Команда расходует токены.

## Контент

`docs/trainer_nop.md` — исходник сценариев. Рабочие структурированные файлы находятся в `content/`, но они генерируются. При ручной правке приложения тексты промптов и критериев не перефразировать.

## LLM: OpenAI, Kimi или RouterAI

По умолчанию используется OpenAI Responses API. Для Kimi задайте `LLM_PROVIDER=kimi`, `KIMI_API_KEY` и модели Kimi в `ROLE_MODEL` / `GRADER_MODEL`; Kimi вызывается только с сервера через совместимый Chat Completions API. Для любого OpenAI-совместимого Chat Completions (YandexGPT, GigaChat, RouterAI, DeepSeek) задайте `LLM_PROVIDER=chat`, `CHAT_API_KEY`, `CHAT_BASE_URL`, при необходимости `CHAT_DEFAULT_HEADERS_JSON` и `CHAT_JSON_MODE`, а модели — в `ROLE_MODEL` / `GRADER_MODEL`. RouterAI можно подключить и через `LLM_PROVIDER=openai` с `OPENAI_BASE_URL=https://routerai.ru/api/v1`; для российских моделей GigaChat данные остаются в дата-центрах РФ. Ключи ни при каких настройках не передаются в браузер.

Проверить выбранное подключение можно командой `npm run check:llm` после настройки `.env`.

### Если нужно заменить ключ

Файл: `.env` в корне проекта. Его можно открыть обычным Notepad:

```powershell
notepad .env
```

Замените строку `OPENAI_API_KEY=...`, сохраните файл и перезапустите сервер.

Или используйте helper, который сам сделает резервную копию и обновит ключ:

```powershell
# OpenAI
.\scripts\set-llm-key.ps1

# RouterAI / GigaChat
.\scripts\set-llm-key.ps1 -RouterAI
```

Ключ вводится скрыто. После обновления:

```powershell
npm run check:llm
```

## Российский деплой: Yandex Cloud + GigaChat

Приложение можно разместить в Yandex Cloud по инструкции [deploy/yandex-cloud.md](deploy/yandex-cloud.md).
Рекомендуемая LLM — RouterAI с моделями GigaChat в дата-центрах РФ:

```env
LLM_PROVIDER=openai
OPENAI_BASE_URL=https://routerai.ru/api/v1
ROLE_MODEL=sber/gigachat-3-pro
GRADER_MODEL=sber/gigachat-3.5-ultra
```

Для сборки образа: `Dockerfile`. Проверка живости: `/api/health`.
Для SSE за reverse proxy отключите буферизацию (см. `deploy/Caddyfile`).
Если Managed PostgreSQL дорого, есть дешёвый вариант: `deploy/docker-compose.yml`
с PostgreSQL на той же VM; шаблон env — `deploy/.env.example`.

Если iMpact открывает ссылку в iframe Bitrix24, задайте
`ALLOWED_FRAME_ANCESTORS="https://company.bitrix24.ru"` и `COOKIE_SAME_SITE="none"`
(только HTTPS). Иначе используйте новую вкладку.

## Стоимость попытки

Оценка считается по формуле:

```text
стоимость = (input_tokens / 1_000_000 * цена_входа_модели)
          + (output_tokens / 1_000_000 * цена_выхода_модели)
```

Для одной попытки на 40 реплик нужно сложить все role-вызовы и один grader-вызов. Фактические токены и стоимость сохраняются в `LlmCall`; для GigaChat стоимость считается в рублях, для OpenAI/Kimi — в долларах. Отчёт `npm run costs` показывает обе валюты.

## Что ещё проверить перед запуском

- Прогнать `npm run eval -- <simId>` для всех девяти симуляций и вручную проверить качество русскоязычных реплик.
- Проверить сценарий аттестации и трёхдневную паузу на тестовом ученике.
- Провести визуальный QA на desktop и мобильной ширине.
