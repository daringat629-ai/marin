#!/bin/sh
# Установка Freelance Hub на Alpine одной командой.
# Спрашивает 4 значения, остальное (пароли, секреты) генерирует сам.
set -e
DIR=/opt/freelance-hub
REPO=https://github.com/daringat629-ai/marin
TTY=/dev/tty

ask() { printf "%s" "$1" > $TTY; read -r REPLY < $TTY; echo "$REPLY"; }
ask_secret() { printf "%s" "$1" > $TTY; stty -echo < $TTY; read -r REPLY < $TTY; stty echo < $TTY; echo > $TTY; echo "$REPLY"; }
say() { printf "\n\033[1;32m==> %s\033[0m\n" "$1"; }

[ "$(id -u)" = 0 ] || { echo "Запусти от root"; exit 1; }

say "Docker и инструменты"
grep -q "^[^#].*community" /etc/apk/repositories || sed -i 's|^#\(.*community\)|\1|' /etc/apk/repositories
apk update -q
apk add -q docker docker-cli-compose git openssl
rc-update add docker default >/dev/null 2>&1 || true
service docker start >/dev/null 2>&1 || true
sleep 2

say "Код проекта"
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull -q; else git clone -q -b freelance-hub --depth 1 "$REPO" "$DIR"; fi
cd "$DIR"

if [ -f .env ] && [ "$(ask '.env уже есть. Перезаписать? (y/N): ')" != "y" ]; then
  echo "Оставляю старый .env"
else
  say "Настройки (4 вопроса)"
  BT=$(ask_secret "1) Токен бота от @BotFather (ввод скрыт): ")
  echo "$BT" | grep -qE '^[0-9]+:[A-Za-z0-9_-]{30,}$' || { echo "Токен не похож на настоящий"; exit 1; }
  BU=$(ask "2) Имя бота без @: " | sed 's/^@//')
  TID=$(ask "3) Твой Telegram ID (узнать у @userinfobot): ")
  echo "$TID" | grep -qE '^[0-9]+$' || { echo "ID — только цифры"; exit 1; }
  DOM=$(ask "4) Домен (например hub.site.kg): " | sed -e 's|^https\?://||' -e 's|/.*||')
  PW=$(openssl rand -hex 16)
  umask 077
  cat > .env <<ENV
POSTGRES_USER=fhub
POSTGRES_PASSWORD=$PW
POSTGRES_DB=fhub
DATABASE_URL=postgresql://fhub:$PW@db:5432/fhub
BOT_TOKEN=$BT
BOT_USERNAME=$BU
APP_URL=https://$DOM
DOMAIN=$DOM
BOT_MODE=webhook
WEBHOOK_SECRET=$(openssl rand -hex 32)
SESSION_SECRET=$(openssl rand -hex 32)
INIT_DATA_MAX_AGE=86400
SUPERADMIN_TELEGRAM_ID=$TID
SUPPORT_CONTACT=@$BU
UPLOAD_DIR=/data/uploads
ENV
  echo ".env создан (доступ только root)"
fi

say "Сборка и запуск (первый раз 5-10 минут)"
docker compose up -d --build

say "Проверка"
i=0; until wget -qO- http://127.0.0.1:3000/api/health 2>/dev/null | grep -q ok; do
  i=$((i+1)); [ $i -gt 40 ] && { echo "Сервер не ответил. Логи: docker compose logs web"; exit 1; }; sleep 3
done
docker compose ps --format "table {{.Service}}\t{{.Status}}"
. ./.env
printf "\n\033[1;32mГотово.\033[0m Сервер работает: http://127.0.0.1:3000\nСнаружи будет доступен по https://%s после настройки домена или туннеля (deploy/ALPINE.md, шаг 4).\n" "$DOMAIN"
