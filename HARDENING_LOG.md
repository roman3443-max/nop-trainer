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

