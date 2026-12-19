# Шлюз на Alpine (машина mari)

Всё серверное крутится в Docker на mari: API + Mini App, PostgreSQL, бот, воркер уведомлений, Caddy (HTTPS).
APK и Telegram Mini App ходят только сюда.

## 1. Docker
```sh
apk update
apk add docker docker-cli-compose git openssl
rc-update add docker default
service docker start
docker run --rm hello-world
```
Если на mari ещё не запускали `setup-alpine` — сначала его (сеть, время, репозитории). Для Docker нужен репозиторий `community` в `/etc/apk/repositories`.

## 2. Проект
```sh
git clone -b freelance-hub https://github.com/daringat629-ai/marin /opt/freelance-hub
cd /opt/freelance-hub
cp .env.example .env
vi .env
```
Заполнить в `.env`:
- `BOT_TOKEN`, `BOT_USERNAME` (без @)
- `SESSION_SECRET` и `WEBHOOK_SECRET` → `openssl rand -hex 32` (каждый свой)
- `POSTGRES_PASSWORD` и тот же пароль в `DATABASE_URL`
- `DOMAIN` и `APP_URL=https://DOMAIN`
- `SUPERADMIN_TELEGRAM_ID` — твой Telegram ID

## 3. Запуск
```sh
docker compose up -d --build
docker compose ps
wget -qO- http://localhost:3000/api/health   # {"ok":true}
```
Все контейнеры с `restart: unless-stopped`; Docker в автозапуске (rc-update) — после перезагрузки mari всё поднимется само.

## 4. Доступ из интернета
Telegram Mini App требует HTTPS с настоящим доменом. Варианты:
- **У mari белый IP**: A-запись домена → IP, пробросить порты 80/443 на роутере. Caddy сам получит сертификат.
- **Белого IP нет** (обычно у мобильного/домашнего интернета): Cloudflare Tunnel —
  ```sh
  apk add cloudflared   # или бинарник с github.com/cloudflare/cloudflared
  cloudflared tunnel login
  cloudflared tunnel create fhub
  cloudflared tunnel route dns fhub hub.ВАШДОМЕН
  cloudflared tunnel run --url http://localhost:3000 fhub
  ```
  В этом случае Caddy не нужен: `docker compose up -d db migrate web bot worker`.

## 5. APK
В GitHub: репозиторий `marin` → Settings → Secrets and variables → Actions → Variables → `APP_URL` = `https://hub.ВАШДОМЕН`.
Затем Actions → «Freelance Hub APK» → Run workflow. Готовый `FreelanceHub.apk` — в Releases.

## 6. Бэкап
```sh
crontab -e
0 3 * * * /opt/freelance-hub/scripts/backup.sh
```
