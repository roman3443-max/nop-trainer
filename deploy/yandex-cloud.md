# Деплой в Yandex Cloud

Целевая схема:

- VM Ubuntu 24.04 в Yandex Cloud;
- Docker-образ приложения из Yandex Container Registry;
- PostgreSQL — Yandex Managed Service for PostgreSQL;
- LLM — RouterAI с моделями GigaChat, которые работают в дата-центрах РФ;
- Caddy на VM для HTTPS и SSE;
- домен `trainer.example.ru`.

Почему VM, а не Serverless Containers: приложению нужен предсказуемый SSE-стриминг
реплик персонажа и ответы до 60 секунд. На VM с Caddy это проще проверить и отладить.
Serverless Containers тоже возможны, но сначала проверьте стриминг и таймауты.

## 1. Ресурсы Yandex Cloud

Создайте в консоли:

1. Каталог (folder).
2. Managed Service for PostgreSQL:
   - PostgreSQL 16/17;
   - класс `s2.micro` или выше;
   - БД `nop_trainer`, пользователь `nop_trainer`;
   - публичный доступ не нужен, если VM в той же VPC;
   - SSL включён.
3. Container Registry.
4. Compute Instance:
   - Ubuntu 24.04 LTS;
   - 2 vCPU, 4 ГБ RAM, 40 ГБ SSD;
   - публичный IP;
   - security group: входящие 22, 80, 443.
5. DNS-запись `trainer.example.ru` → публичный IP VM.
6. (Опционально) Certificate Manager, если TLS terminates на ALB; в этом примере TLS делает Caddy.

## 2. LLM для России

Рекомендуемый вариант:

- роль: `sber/gigachat-3-pro` — 87 ₽ / 211 ₽ за 1M входных/выходных;
- разбор: `sber/gigachat-3.5-ultra` — 115 ₽ / 346 ₽ за 1M, reasoning + structured outputs.

Обе модели на странице RouterAI размещены у провайдера Cloud.ru с серверами в России:

- https://routerai.ru/models/sber/gigachat-3-pro
- https://routerai.ru/models/sber/gigachat-3.5-ultra

API:

```env
LLM_PROVIDER=chat
CHAT_BASE_URL=https://routerai.ru/api/v1
CHAT_API_KEY=<ключ RouterAI>
CHAT_JSON_MODE=json_object
ROLE_MODEL=sber/gigachat-3-pro
GRADER_MODEL=sber/gigachat-3.5-ultra
TRUST_PROXY=true
IP_HASH_SALT=<длинная случайная строка>
```

`TRUST_PROXY=true` нужен за Caddy: приложение берёт последний `X-Forwarded-For`.
Без него все ученики за прокси делят один IP-бакет. `IP_HASH_SALT` — длинная
случайная строка для HMAC IP-хэшей, не публикуйте её.

`LLM_PROVIDER=chat` — универсальный OpenAI-совместимый Chat Completions; для
другого провайдера задайте его `CHAT_BASE_URL` и заголовки через
`CHAT_DEFAULT_HEADERS_JSON`. Формат авторизации и поддержку `json_object` /
`json_schema` проверяйте командой `npm run check:llm`.

Проверка:

```bash
npm run check:llm
```

Если `/responses` у RouterAI для GigaChat не поддержит `text.format`, временный
fallback — `LLM_PROVIDER=kimi` и тот же base URL (Chat Completions + `json_object`),
но качество разбора надо проверить отдельно.

## 3. Переменные окружения

Шаблон: [env.yandex.example](env.yandex.example). Создайте `/opt/nop-trainer/.env` на VM:

```env
NODE_ENV=production

DATABASE_URL="postgresql://nop_trainer:<пароль>@<host>:5432/nop_trainer?schema=public&sslmode=require"
DIRECT_URL="postgresql://nop_trainer:<пароль>@<host>:5432/nop_trainer?schema=public&sslmode=require"

LLM_PROVIDER=openai
OPENAI_BASE_URL=https://routerai.ru/api/v1
OPENAI_API_KEY=<ключ RouterAI>
ROLE_MODEL=sber/gigachat-3-pro
GRADER_MODEL=sber/gigachat-3.5-ultra

COURSE_ACCESS_CODES="group1:code1,group2:code2"
STUDENT_IDENTITY=nickname
DAILY_TOKEN_BUDGET=1000000

# Необязательно: переопределение цен для учёта, валюта USD или RUB.
# MODEL_PRICES_JSON='{"sber/gigachat-3-pro":{"inputPer1M":87,"outputPer1M":211,"currency":"RUB"}}'
```

Права:

```bash
chmod 600 /opt/nop-trainer/.env
```

## 4. Сборка и публикация образа

На машине с Docker:

```bash
export REGISTRY_ID=<id-реестра>
docker build -t cr.yandex/$REGISTRY_ID/nop-trainer:latest .
docker push cr.yandex/$REGISTRY_ID/nop-trainer:latest
```

Для push нужен доступ к Container Registry:

```bash
yc container registry configure-docker
```

Если `yc` не установлен, настройте Docker credential helper по инструкции Yandex Cloud
или используйте `docker login cr.yandex`.

## 5. Подготовка VM

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y docker.io caddy
sudo systemctl enable --now docker
```

Скопируйте `deploy/Caddyfile` в `/etc/caddy/Caddyfile`, замените домен и выполните:

```bash
sudo systemctl reload caddy
```

## 6. Миграции

Один раз перед запуском:

```bash
docker run --rm \
  --env-file /opt/nop-trainer/.env \
  cr.yandex/$REGISTRY_ID/nop-trainer:latest \
  npx prisma migrate deploy
```

Миграции должны выполняться одним процессом, не параллельно с несколькими репликами.

## 7. Запуск

Скопируйте `deploy/nop-trainer.service` в `/etc/systemd/system/`, замените
`REPLACE_REGISTRY_ID` и выполните:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nop-trainer
sudo systemctl status nop-trainer
```

Проверка:

```bash
curl -fsS https://trainer.example.ru/api/health
curl -I https://trainer.example.ru/login
```

`/api/health` проверяет подключение к PostgreSQL и возвращает 503, если БД недоступна.

## 8. Обновление

```bash
docker pull cr.yandex/$REGISTRY_ID/nop-trainer:latest
docker run --rm --env-file /opt/nop-trainer/.env cr.yandex/$REGISTRY_ID/nop-trainer:latest npx prisma migrate deploy
sudo systemctl restart nop-trainer
```

## 9. Бэкапы и мониторинг

- включите автоматические бэкапы Managed PostgreSQL;
- раз в месяц проверяйте восстановление на тестовой БД;
- `systemctl status nop-trainer`, `journalctl -u nop-trainer`;
- внешний uptime-check на `https://trainer.example.ru/api/health`;
- Yandex Monitoring/Logging или Telegram-алерт.

## 10. Ссылка для iMpact/Bitrix24

```text
https://trainer.example.ru
```

Рекомендуется открывать в новой вкладке. Текущие заголовки приложения запрещают iframe:
`X-Frame-Options: DENY` и `frame-ancestors 'none'` в `next.config.mjs`.
Если iMpact требует именно iframe, понадобится отдельная правка заголовков и cookie
(`SameSite=None; Secure`).

## 11. Дешёвый вариант: PostgreSQL на той же VM

Если Managed PostgreSQL дорого, можно держать базу в Docker на той же VM.
Это один сервер, но для учебного курса на десятки–сотни учеников обычно достаточно.

Схема:

- `postgres:17-alpine` с volume;
- `app` — ваш Docker-образ;
- `caddy` — HTTPS;
- PostgreSQL не публикует порт наружу, доступен только внутри Docker-сети.

На VM:

```bash
cd /opt/nop-trainer
cp deploy/.env.example deploy/.env
nano deploy/.env
```

Заполните:

- `DOMAIN` — ваш домен;
- `POSTGRES_PASSWORD` — пароль БД (лучше буквы/цифры);
- `OPENAI_API_KEY` — ключ RouterAI;
- `COURSE_ACCESS_CODES`.

`DATABASE_URL` и `DIRECT_URL` в `deploy/.env` уже указывают на `postgres:5432`
внутри compose-сети; менять их не нужно, если не меняли имя сервиса.

Запуск:

```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

При старте `app` сам выполняет `npx prisma migrate deploy`, затем запускает Next.js.
Проверка:

```bash
docker compose -f deploy/docker-compose.yml ps
curl -fsS https://trainer.example.ru/api/health
```

Логи:

```bash
docker compose -f deploy/docker-compose.yml logs -f app
```

Обновление:

```bash
git pull
docker compose -f deploy/docker-compose.yml up -d --build
```

### Бэкапы

Ежедневно:

```bash
docker compose -f deploy/docker-compose.yml exec -T postgres \
  pg_dump -U nop_trainer -d nop_trainer -Fc \
  > /var/backups/nop_trainer-$(date +%F).dump
```

Храните 14–30 дней и копируйте в Yandex Object Storage:

```bash
aws --endpoint-url=https://storage.yandexcloud.net \
  s3 cp /var/backups/nop_trainer-2026-11-15.dump \
  s3://your-bucket/nop-trainer/
```

Восстановление:

```bash
docker compose -f deploy/docker-compose.yml stop app
docker compose -f deploy/docker-compose.yml exec -T postgres \
  pg_restore -U nop_trainer -d nop_trainer --clean --if-exists < backup.dump
docker compose -f deploy/docker-compose.yml start app
```

### Ограничения

- один сервер — единая точка отказа;
- бэкапы и обновление PostgreSQL — на вас;
- при росте нагрузки или требовании SLA переезжайте на Managed PostgreSQL
  через `pg_dump`/`pg_restore`;
- если на VM 2 ГБ RAM, добавьте swap 2 ГБ и не собирайте образ на самой VM —
  собирайте локально/в CI и привозите готовый image.

## 12. 152-ФЗ

Для GigaChat 3 Pro / 3.5 Ultra провайдер — Cloud.ru с серверами в России, поэтому
содержимое запросов не уходит за границу. Это не отменяет:

- политику обработки ПДн и согласие;
- уведомление Роскомнадзора;
- договор с RouterAI и Cloud.ru как обработчиками;
- сроки хранения и удаление данных;
- защиту БД и бэкапов.

Если позже переключиться на GPT-4.1 через RouterAI, данные уйдут в США и появится
трансграничная передача.
