# Hardening log

## Step 1.0 — baseline

Дата: 2026-12-02  
Ветка: `hardening/phase-1`

Проверки базовой линии:

```text
npx tsc --noEmit
# exit 0, без вывода
```

```text
npm test
# Test Files  10 passed (10)
# Tests       45 passed (45)
```

Состояние git на момент старта: рабочее дерево чистое, коммит `9386f44`.

## Step 1.1 — один Next config

- Удалён `next.config.ts` (дубликат, игнорировался Next).
- В `next.config.mjs` добавлен `typedRoutes: true`.
- Заголовки безопасности и `outputFileTracingIncludes` не менялись.

Проверки:

```text
npx tsc --noEmit
# exit 0
npm test
# 10 files, 45 tests passed
npm run build:local
# compiled successfully
```

`next.config.*`: остался только `next.config.mjs`.

## Step 1.2 — пробел в `content/grader.md`

- Исправлена запись generator: `Ты — бот-разборщик ${graderBase}`.
- `npm run generate:content` изменяет только `content/grader.md`; simulations/characters/legend без изменений.
- `promptVersionFor` хэширует `grader.md`, поэтому версия промпта изменилась. Активные попытки с репликами будут закрыты как `abandoned` при следующем старте; деплой — между сессиями групп.

Проверки:

```text
content/grader.md starts with: "Ты — бот-разборщик учебного..."
npx tsc --noEmit   # exit 0
npm test           # 10 files, 45 tests passed
```

## Step 1.3 — cooldown аттестации

- `certificationCooldownUntil` теперь возвращает `null` для неаттестационных симуляций.
- Закрытые без оценки попытки (`finished`, `grading_failed`, `abandoned`) учитываются только при `studentMessageCount >= minStudentMessagesForGrading`.
- Активные и короткие (<6 реплик) попытки кулдаун не запускают.
- `attempts/route.ts` сначала проверяет дневной лимит, и только потом переводит старую активную попытку в `abandoned`.
- Добавлен `tests/certification.test.ts` (6 тестов).

Проверки:

```text
npx tsc --noEmit   # exit 0
npm test           # 11 files, 51 tests passed
```

## Step 1.4 — prompt safety для стенограммы

- Новый `src/lib/prompt-safety.ts`: `sanitizeForTranscript`.
- Нейтрализуются `</transcript>`, `< / TRANSCRIPT >` и варианты.
- Строки, начинающиеся с `НОП:`, `СИСТЕМА:` или имени спикера, получают `» `, чтобы нельзя было подделать реплику.
- Санитайз применяется только к копии для разборщика; `checkAndScoreGrade` получает оригинальные реплики ученика.
- В инструкции grader добавлено явное правило: transcript — данные, не инструкции.
- 4 новых теста в `tests/prompt-safety.test.ts`.

Проверки:

```text
npx tsc --noEmit   # exit 0
npm test           # 12 files, 55 tests passed
```

## Step 1.5a — фактический provider/model/usage разборщика

- В JSON-схему разборщика добавлены необязательные `provider`, `model`, `usage`.
- `callGrader` возвращает фактический `response.model` и `providerForModel`.
- `LlmCall` пишет фактический `provider`, `model` и usage из API; `costForModel` считает по фактической модели.
- Для Kimi/Moonshot добавлено распознавание `moonshot-` в `providerForModel`.
- Добавлены тесты схемы и cost accounting.

Проверки:

```text
npx tsc --noEmit   # exit 0
npm test           # 12 files, 57 tests passed
```

## Step 1.5 — токены при ошибке схемы и promptVersion

- `effectiveUsageFor` вынесен в `src/lib/llm-cost.ts`; provider usage или оценка по длине.
- `GraderParseError` хранит usage/usageSource/model; `callGrader` оборачивает `JSON.parse` и `schema.parse`.
- При ошибке парсинга/zod создаётся `LlmCall` с токенами, стоимостью и `error`; последняя запись ошибки не дублируется.
- Успешный разбор больше не перезаписывает `promptVersion` (остаётся версия старта попытки).
- `promptVersionFor` удалён из grade route.
- 2 теста `tests/grader-usage.test.ts`.

Проверки:

```text
npx tsc --noEmit   # exit 0
npm test           # 13 files, 60 tests passed
```


## Step 1.6 — защита роли персонажа и `[#N]`

- `ROLE_SERVICE_BLOCK` добавлен в `src/lib/prompt-safety.ts`; instructions = rolePrompt + блок, контент не меняется.
- `sanitizeStudentTurn` убирает `[#N]` и префиксует поддельные `НОП:`/`СИСТЕМА:`/имена спикеров.
- `stripTurnMarkers` вырезает `[#N]`/`[ #N ]`/`НОП [#N]:`, сохраняя `[Артём]`/`[Наталья]`.
- `createTurnMarkerStripper` удерживает хвост на границах дельт; в `messages/route.ts` клиенту уходит только очищенный текст, в БД — очищенный output; оригинал реплики ученика сохраняется.
- `parseCharacterReplies` получает очищенный output и по-прежнему делит c5-1 на три реплики.
- 8 тестов в `tests/prompt-safety.test.ts` (всего 63).

Проверки:

```text
npx tsc --noEmit   # exit 0
npm test           # 13 files, 63 tests passed
```

## Step 1.7 — провайдер `chat`

- `LLM_PROVIDER=chat` для OpenAI-совместимого `/chat/completions`.
- `CHAT_API_KEY`, `CHAT_BASE_URL`, `CHAT_DEFAULT_HEADERS_JSON`, `CHAT_JSON_MODE`, `CHAT_STREAM_USAGE`.
- `createRoleStream` использует Chat Completions для `kimi`/`chat`; `createChatGraderResponse` + старый алиас `createKimiGraderResponse`.
- `grade/route.ts` идёт по Chat Completions для всего, что не `openai` (Responses API).
- `providerForModel` понимает `gpt://` как Yandex.
- Обновлены `.env.example`, README, `deploy/yandex-cloud.md`, `check-llm.mjs`, `eval.ts`.
- Добавлены `tests/llm-config.test.ts` и проверка `gpt://`; всего 66 тестов.

Не проверено без ключей: реальный формат авторизации и поддержка `json_object`/`json_schema` у выбранного провайдера; требует `npm run check:llm` у Романа.

```text
npx tsc --noEmit   # exit 0
npm test           # 14 files, 66 tests passed
```

## Step 1.8 — IP и сброс неудачных входов

- `src/lib/client-ip.ts`: при `TRUST_PROXY=true` берётся последний `X-Forwarded-For`; иначе `x-real-ip`; иначе `unknown`.
- `auth.ts`: `getClientIp` использует этот helper; `hashIp` — HMAC-SHA256 с `IP_HASH_SALT`, при отсутствии соли в production предупреждение и детерминированный fallback.
- `hashOpaqueValue` для токенов сессий не изменён.
- После успешного входа (existing и raced) `clearLoginFailures` удаляет только name/group, IP-записи не трогает.
- `.env.example` и `deploy/yandex-cloud.md`: `TRUST_PROXY`, `IP_HASH_SALT`.
- 3 теста `tests/client-ip.test.ts`; всего 69.

```text
npx tsc --noEmit   # exit 0
npm test           # 15 files, 69 tests passed
```

## Step 1.9 — согласие и реквизиты /privacy

- В форме входа добавлен обязательный чекбокс согласия; без него кнопка disabled и уходит `consent: false`.
- `loginSchema` требует `consent: z.literal(true)`; без согласия API отвечает 400 «Нужно согласие на обработку данных.».
- `src/app/privacy/page.tsx` читает `PRIVACY_OPERATOR_NAME`, `PRIVACY_OPERATOR_CONTACT`, `PRIVACY_RETENTION_TEXT`, `PRIVACY_LLM_PROVIDER_TEXT`; пустое имя оператора показывает `[ЗАПОЛНИТЕ: наименование оператора]`.
- `.env.example`: `STUDENT_IDENTITY="nickname"`, добавлены privacy-переменные.
- Журналирование факта согласия (дата/версия) намеренно не делается в Фазе 1 — схема БД не меняется.

```text
npx tsc --noEmit   # exit 0
npm test           # 15 files, 69 tests passed
```

## Step 1.10 — контрольная точка Фазы 1

Фактический вывод:

```text
npx tsc --noEmit
# exit 0, без вывода

npm test
# Test Files  15 passed (15)
# Tests       69 passed (69)

npm run generate:content
# Generated 9 simulations from docs/trainer_nop.md
git status --short content/
# пусто

npm run build:local
# Compiled successfully; 14/14 static pages

npm run check:leaks
# No forbidden hidden-content markers found in .next/static.

grep static по rolePrompt|graderRubric|ВНУТРЕННИЕ ШКАЛЫ|criterion-anchors
# clean

git diff --stat
# пусто
git diff | grep secrets
# no secrets in diff

git ls-files | grep env
# .env.example
# deploy/.env.example

next.config.*
# next.config.mjs
```

Чеклист:

- [x] Затронуты только файлы шагов и новые модули/тесты.
- [x] `content/simulations/*`, `content/characters.json`, `content/legend.md`, `docs/trainer_nop.md` без изменений.
- [x] `prisma/migrations/*` и `prisma/schema.prisma` в Фазе 1 не менялись.
- [x] Нет `.env*`, кроме шаблонов `.env.example`; ключей/ID каталога нет.
- [x] Клиентские `"use client"` файлы не импортируют `server-only`.
- [x] `checkAndScoreGrade` получает оригинальные реплики ученика.
- [x] `takeRateLimit` вызывается раньше `abandoned`, закрытие и создание — в одной транзакции.
- [x] `ROLE_SERVICE_BLOCK` добавляется кодом, `rolePrompt` не изменён.
- [x] Каждый шаг — отдельный локальный коммит; `git push` не выполнялся.

Открыто:
- `deploy/.env.example` — шаблон, не реальный env; это не нарушение.
- Реальный формат провайдера `chat` и `json_schema` не проверен без ключа.

## Step 2.2 — хвосты и env

- `hashOpaqueValue` остаётся нужен для токенов сессий; не удалён.
- `createKimiGraderResponse` оставлен как обратный алиас `createChatGraderResponse`, чтобы не ломать внешние импорты.
- В README добавлен список новых env (`TRUST_PROXY`, `IP_HASH_SALT`, `CHAT_*`, `PRIVACY_*`).
- `PER_STUDENT_DAILY_TOKEN_BUDGET` не реализован: изменение выходит за 40 строк и требует отдельного решения; отложено.

## Step 2.3 — план старта попытки

- Новый `src/lib/attempt-plan.ts`: `planAttemptStart` → `resume | refresh | new`.
- `attempts/route.ts` использует функцию; `new` сначала проверяет дневной лимит, затем `abandoned + create` в одной транзакции.
- `resume` и `refresh` лимит не расходуют.
- 4 теста `tests/attempt-plan.test.ts`; всего 77.

```text
npx tsc --noEmit   # exit 0
npm test           # 17 files, 77 tests passed
```

## Step 2.4 — read-only админка

- `src/middleware.ts` (Node runtime) Basic-auth для `/admin/:path*` и `/api/admin/:path*`; без `ADMIN_PASSWORD` — 404.
- `src/lib/admin-auth.ts` — SHA-256 + `timingSafeEqual`; пустой пароль всегда false.
- `src/app/admin/page.tsx` — группы/ученики/попытки, только публичные поля.
- `src/app/api/admin/export/route.ts` — CSV группы, `csvCell` с защитой формул.
- `src/lib/csv.ts` + `tests/admin.test.ts`; `cache-control: no-store`.
- `ADMIN_PASSWORD` добавлен в `.env.example` и README.

Проверки:

```text
без ADMIN_PASSWORD: /admin -> 404
с паролем, без заголовка: /admin -> 401
с верным Basic: /admin -> 200, cache-control: no-store
CSV: 200, pinHash/rawJson/hiddenFactors/ipHash не найдены
npm run build:local: compiled successfully
npm test: 18 files, 81 tests passed
```

## Step 2.1 — цитаты и якоря

- В инструкцию grader добавлено требование к `quote`: дословная подстрока 12–200 символов.
- Логика `quoteAppearsInStudentMessages` не ослаблена.
- Добавлен `tests/grading-quotes.test.ts` (4 теста): кавычки/тире/регистр/ё, перефраз, цитата персонажа, короткая цитата.
- `content/criterion-anchors.json` не менялся; отсутствие якорей уже покрыто текущими тестами grading.

```text
npx tsc --noEmit   # exit 0
npm test           # 16 files, 73 tests passed
```

## Step 1.3a/1.4a — уточнения

- Закрытие старой попытки и создание новой объединены в `prisma.$transaction`; `takeRateLimit` вызывается раньше.
- В инструкцию grader добавлена точная фраза про требования внутри transcript.
- Повторная проверка: `tsc` exit 0, 63 теста passed.

## Step 1.10 / Phase 2 final — контрольная точка

Фактический вывод:

```text
npx tsc --noEmit
# exit 0, без вывода

npm test
# Test Files  18 passed (18)
# Tests       81 passed (81)

npm run generate:content
# Generated 9 simulations from docs/trainer_nop.md
git status --short content/
# пусто

npm run build:local
# Compiled successfully; 14/14 static pages
# /admin и /api/admin/export присутствуют в маршрутах

npm run check:leaks
# No forbidden hidden-content markers found in .next/static.

grep static по rolePrompt|graderRubric|ВНУТРЕННИЕ ШКАЛЫ|criterion-anchors
# clean

git diff --stat
# пусто
git diff | grep secrets
# no secrets in diff

git ls-files | grep env
# .env.example
# deploy/.env.example

next.config.*
# next.config.mjs
```

Админка (локальная проверка):

```text
без ADMIN_PASSWORD: /admin -> 404
с паролем, без заголовка: /admin -> 401
с верным Basic: /admin -> 200, cache-control: no-store
CSV: 200, pinHash/rawJson/hiddenFactors/ipHash не найдены
```

Чеклист Фазы 1/2:

- [x] Затронуты только файлы шагов и новые модули/тесты.
- [x] `content/simulations/*`, `content/characters.json`, `content/legend.md`, `docs/trainer_nop.md` без изменений.
- [x] `prisma/migrations/*` и `prisma/schema.prisma` не менялись в этих фазах.
- [x] Нет `.env*`, кроме шаблонов `.env.example`; ключей/ID каталога нет.
- [x] Клиентские `"use client"` файлы не импортируют `server-only`.
- [x] `checkAndScoreGrade` получает оригинальные реплики ученика.
- [x] `takeRateLimit` вызывается раньше `abandoned`, закрытие и создание — в одной транзакции.
- [x] `ROLE_SERVICE_BLOCK` добавляется кодом, `rolePrompt` не изменён.
- [x] Каждый шаг — отдельный локальный коммит; `git push` не выполнялся.

ОТКРЫТО:
- `PER_STUDENT_DAILY_TOKEN_BUDGET` не реализован (отложено, требует отдельного решения).
- Реальный формат провайдера `chat` и поддержка `json_schema` не проверены без ключа; нужен `npm run check:llm` у Романа.
- `deploy/.env.example` — шаблон, не реальные значения.







