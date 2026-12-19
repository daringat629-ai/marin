# Freelance Hub

Биржа фриланса для Кыргызстана и Центральной Азии: Telegram-бот + Telegram Mini App + API на одной базе PostgreSQL.
Стиль интерфейса: чёрно-белый, анимации, без эмодзи, только SVG-иконки. Базовые функции бесплатны.

## Состав

| Часть | Где | Запуск |
|---|---|---|
| Mini App + API + админка | `src/` (Next.js 14) | `npm run dev` / контейнер `web` |
| Telegram-бот | `bot/` (grammY) | `npm run bot` (локально polling) / webhook `/api/bot` |
| Очередь уведомлений | `worker/` | `npm run worker` / контейнер `worker` |
| Схема БД, миграции, seed | `prisma/` | `npm run db:migrate && npm run db:seed` |

Безопасность: initData проверяется на сервере (HMAC-SHA256 с bot token, `auth_date`, timing-safe сравнение) → JWT-сессия в заголовке `Authorization` (cookie не используются, поэтому CSRF неприменим). Zod на всех входах, Prisma — параметризованные запросы, React экранирует вывод, CSP-заголовки, rate limiting, проверка файлов по сигнатуре и размеру (10 МБ), права на каждом эндпоинте. Админов нельзя создать регистрацией — суперадмин задаётся `SUPERADMIN_TELEGRAM_ID` при seed, остальных назначает он.

## 1. Подготовка в Telegram

1. @BotFather → `/newbot` → получите `BOT_TOKEN`.
2. @BotFather → `/newapp` (или Bot Settings → Configure Mini App) → укажите URL `https://ВАШ_ДОМЕН`.
3. Узнайте свой Telegram ID (например, у @userinfobot) — для `SUPERADMIN_TELEGRAM_ID`.

## 2. Локальная разработка

```bash
npm install
cp .env.example .env          # DATABASE_URL на локальный Postgres, BOT_MODE=polling
npx prisma migrate deploy && npm run db:seed
npm run dev                    # Mini App на :3000
npm run bot                    # бот в режиме polling
npm run worker                 # отправка уведомлений
```
Mini App работает только внутри Telegram (нужен initData). Для теста откройте его через туннель с HTTPS (например, `cloudflared tunnel --url http://localhost:3000`) и укажите этот URL в BotFather и `APP_URL`.

## 3. Развёртывание на VPS (Ubuntu 22.04+)

```bash
# Docker
curl -fsSL https://get.docker.com | sh
# Проект
git clone <ваш-репозиторий> /opt/freelance-hub && cd /opt/freelance-hub
cp .env.example .env && nano .env
#   SESSION_SECRET и WEBHOOK_SECRET: openssl rand -hex 32
#   DOMAIN=hub.example.kg  APP_URL=https://hub.example.kg  BOT_MODE=webhook
docker compose up -d --build
docker compose logs -f web worker
```
Все сервисы с `restart: unless-stopped` — поднимутся после перезагрузки сервера. Контейнер `migrate` применяет миграции и seed, `bot` один раз регистрирует webhook и команды, апдейты принимает `web` по `/api/bot` с проверкой секрета.

### Домен и HTTPS
1. У регистратора создайте A-запись `hub.example.kg → IP вашего VPS`.
2. Откройте порты: `ufw allow 80,443/tcp`.
3. Caddy (в compose) сам получит и продлит сертификат Let's Encrypt для `DOMAIN`. Ничего настраивать не нужно.
4. Проверка webhook: `curl https://api.telegram.org/bot<TOKEN>/getWebhookInfo`.

### Резервное копирование PostgreSQL
```bash
./scripts/backup.sh                         # разовая копия в ./backups (хранит 14 дней)
crontab -e   →   0 3 * * * /opt/freelance-hub/scripts/backup.sh
# Восстановление:
gunzip -c backups/fhub_XXXX.sql.gz | docker compose exec -T db psql -U fhub fhub
```
Копируйте `backups/` и том `uploads` за пределы сервера.

### Обновление
```bash
git pull && docker compose up -d --build
```

## Тесты
```bash
npm test                                             # юнит-тесты
TEST_PG_URL=postgresql://user:pass@localhost:5432/test_db npm test   # + проверки на реальной БД (БД будет очищена!)
```

## Реальное время
Сейчас чат опрашивает сервер раз в 3 секунды (`GET /conversations/:id/messages?after=`). Для WebSocket/SSE достаточно добавить канал, публикующий событие в `sendMessage()` (`src/server/services.ts`) — клиентский код уже работает инкрементально.

## Монетизация (заготовка, не включена)
Поля `User.premiumUntil`, `User.promotedUntil`, `Order.promotedUntil`. Платёжные операции не реализованы — по ТЗ только после отдельного согласования.
