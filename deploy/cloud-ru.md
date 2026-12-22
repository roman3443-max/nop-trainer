# Деплой в Cloud.ru (Evolution)

Схема для минимальной цены:

- одна VM Cloud.ru Evolution Compute;
- Docker Compose: `app` + `postgres` + `caddy`;
- PostgreSQL на диске VM, без Managed PostgreSQL;
- бэкапы в Cloud.ru Object Storage (S3);
- LLM — RouterAI + GigaChat, данные в РФ.

## 1. Аккаунт и проект

1. Зарегистрируйтесь в Cloud.ru и создайте проект/кабинет.
2. Привяжите способ оплаты.
3. Убедитесь, что доступен сервис **Evolution Compute**.
4. Создайте VPC/сеть и подсеть, если Cloud.ru не сделала это автоматически.

## 2. Виртуальная машина

В консоли Cloud.ru:

- **Evolution Compute → Виртуальные машины → Создать**;
- образ: Ubuntu 24.04 LTS (или 22.04);
- конфигурация: 2 vCPU, 4 ГБ RAM, 40 ГБ SSD/NVMe;
- CPU share: 30% или 100% (для сборки образа лучше 100%);
- публичный IPv4 — включить;
- SSH-ключ — добавить свой публичный ключ;
- security group:
  - входящие 22, 80, 443;
  - PostgreSQL 5432 наружу не открывать.

После создания запишите публичный IP.

## 3. DNS

У регистратора домена:

```text
A    trainer.вашдомен.ru    ->    ПУБЛИЧНЫЙ_IP
```

Если используете Cloudflare — сначала DNS only, без proxy.

Проверка:

```bash
dig +short trainer.вашдомен.ru
```

## 4. SSH

```bash
ssh ubuntu@ПУБЛИЧНЫЙ_IP
# или root@..., если образ с root-доступом
```

Дальше команды с `sudo`, если вы не root.

```bash
sudo apt update && sudo apt upgrade -y
sudo timedatectl set-timezone Europe/Moscow
```

Если RAM 2 ГБ (не наш случай, но на будущее):

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 5. Docker

```bash
sudo apt install -y curl git ufw fail2ban

curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker
sudo usermod -aG docker $USER

docker --version
docker compose version
```

После `usermod` перезайдите по SSH.

## 6. Firewall

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

В security group Cloud.ru тоже должны быть открыты 80/443.

## 7. Код

```bash
sudo mkdir -p /opt/nop-trainer
sudo chown $USER:$USER /opt/nop-trainer
git clone https://github.com/ВАШ_РЕПОЗИТОРИЙ.git /opt/nop-trainer
cd /opt/nop-trainer
```

Если Git-репозитория нет — загрузите архив без `node_modules`, `.next`, `.env`.

## 8. Env

```bash
cd /opt/nop-trainer
cp deploy/.env.example deploy/.env
nano deploy/.env
```

Заполните:

```env
DOMAIN=trainer.вашдомен.ru
POSTGRES_PASSWORD=CHANGE_ME_DB_PASSWORD
OPENAI_API_KEY=КЛЮЧ_ROUTERAI
COURSE_ACCESS_CODES="nop-01:A7K9Q2,nop-02:B3M8R5"
```

`POSTGRES_PASSWORD` — буквы/цифры, без `@ : / ?`.
`DATABASE_URL`/`DIRECT_URL` оставьте как в шаблоне: compose подставит `postgres:5432`.

```bash
chmod 600 deploy/.env
```

## 9. Запуск

Сборка на VM (4 ГБ достаточно):

```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

Если хотите собрать локально и привезти образ:

```powershell
cd <папка-проекта>
docker build -t nop-trainer:latest .
docker save -o nop-trainer.tar nop-trainer:latest
scp nop-trainer.tar ubuntu@IP:/opt/nop-trainer/
```

На VM:

```bash
cd /opt/nop-trainer
docker load -i nop-trainer.tar
docker compose -f deploy/docker-compose.yml up -d --no-build
```

Проверка:

```bash
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs -f app
curl -fsS https://trainer.вашдомен.ru/api/health
```

## 10. Первый вход

Откройте `https://trainer.вашдомен.ru`.

Введите имя/ник, код группы из `COURSE_ACCESS_CODES`, PIN.

## 11. Бэкапы в Cloud.ru Object Storage

Создайте bucket в Evolution Object Storage и ключи доступа.

Endpoint:

```text
https://s3.cloud.ru
region: ru-central-1
```

`AWS_ACCESS_KEY_ID` в Cloud.ru имеет формат `<tenant_id>:<key_id>`, `AWS_SECRET_ACCESS_KEY` — секрет ключа.

Ежедневный дамп:

```bash
docker compose -f /opt/nop-trainer/deploy/docker-compose.yml exec -T postgres \
  pg_dump -U nop_trainer -d nop_trainer -Fc \
  > /var/backups/nop_trainer-$(date +%F).dump
```

Загрузка в S3:

```bash
aws --endpoint-url=https://s3.cloud.ru \
  s3 cp /var/backups/nop_trainer-2026-11-15.dump \
  s3://ВАШ_BUCKET/nop-trainer/
```

Восстановление:

```bash
cd /opt/nop-trainer
docker compose -f deploy/docker-compose.yml stop app
docker compose -f deploy/docker-compose.yml exec -T postgres \
  pg_restore -U nop_trainer -d nop_trainer --clean --if-exists < backup.dump
docker compose -f deploy/docker-compose.yml start app
```

## 12. Обновление

```bash
cd /opt/nop-trainer
git pull
docker compose -f deploy/docker-compose.yml up -d --build
```

Перед обновлением — `pg_dump`.

## 13. Managed PostgreSQL (опционально)

Если позже понадобится SLA и автоматические бэкапы:

- создайте Evolution Managed PostgreSQL;
- минимальная конфигурация 1 vCPU / 2 ГБ / 10 ГБ;
- разместите в той же VPC;
- откройте 5432 только для VM;
- `DATABASE_URL` и `DIRECT_URL` возьмите из кластера;
- уберите сервис `postgres` из compose или переключите app на внешний URL.

Для минимального бюджета это не нужно: локальный PostgreSQL в compose дешевле.

## 14. Стоимость

Ориентир:

- VM Cloud.ru 2 vCPU / 4 ГБ / 40 ГБ — примерно 1,5–2,5 тыс. ₽/мес (смотрите калькулятор Cloud.ru);
- Object Storage для бэкапов — копейки;
- Managed PostgreSQL не используем;
- GigaChat — по токенам.

Для сравнения, FirstVDS/Timeweb на 2–4 ГБ дешевле, но Cloud.ru даёт более корпоративный compliance-профиль.

## 15. 152-ФЗ

- VM и диск — в РФ;
- Object Storage — в РФ;
- GigaChat 3 Pro / 3.5 Ultra — Cloud.ru, РФ;
- RouterAI — российская компания;
- всё равно нужны политика ПДн, согласие, уведомление РКН и договоры с обработчиками.

## 16. Bitrix24

Ссылка:

```text
https://trainer.вашдомен.ru
```

Лучше открывать в новой вкладке. Если нужен iframe, добавьте в `deploy/.env`:

```env
ALLOWED_FRAME_ANCESTORS="https://company.bitrix24.ru"
COOKIE_SAME_SITE="none"
```

`COOKIE_SAME_SITE=none` работает только по HTTPS. После изменения пересоберите образ:
`docker compose -f deploy/docker-compose.yml up -d --build`. Проверьте, что браузер
не блокирует сторонние cookie.
