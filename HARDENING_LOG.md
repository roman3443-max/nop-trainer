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


