#!/bin/sh
# Freelance Hub на Alpine БЕЗ Docker (для контейнеров, где Docker не запускается).
# Postgres + сервер + бот + воркер как сервисы OpenRC. Спрашивает 3-4 значения.
set -e
DIR=/opt/freelance-hub
REPO=https://github.com/daringat629-ai/marin
TTY=/dev/tty
ask() { printf "%s" "$1" > $TTY; read -r REPLY < $TTY; echo "$REPLY"; }
ask_secret() { printf "%s" "$1" > $TTY; stty -echo < $TTY; read -r REPLY < $TTY; stty echo < $TTY; echo > $TTY; echo "$REPLY"; }
say() { printf "\n\033[1;32m==> %s\033[0m\n" "$1"; }
[ "$(id -u)" = 0 ] || { echo "Запусти от root"; exit 1; }

FREE=$(df -m / | awk 'NR==2{print $4}')
[ "$FREE" -lt 1500 ] && { echo "Мало места: ${FREE} МБ свободно, нужно хотя бы 1500 МБ"; exit 1; }

say "Пакеты: Node.js, PostgreSQL"
apk update -q
apk add -q nodejs npm postgresql postgresql-contrib openssl git

say "База данных"
if [ ! -d /var/lib/postgresql/data/base ] && [ ! -d /var/lib/postgresql/*/data/base ]; then
  /etc/init.d/postgresql setup >/dev/null 2>&1 || true
fi
rc-update add postgresql default >/dev/null 2>&1 || true
rc-service postgresql start >/dev/null 2>&1 || rc-service postgresql restart
sleep 2

say "Код проекта"
if [ -d "$DIR/.git" ]; then git -C "$DIR" fetch -q --depth 1 origin freelance-hub && git -C "$DIR" reset -q --hard origin/freelance-hub
else rm -rf "$DIR"; git clone -q -b freelance-hub --depth 1 "$REPO" "$DIR"; fi
cd "$DIR"

if [ -f .env ] && [ "$(ask '.env уже есть. Перезаписать? (y/N): ')" != "y" ]; then
  echo "Оставляю старый .env"
else
  say "Настройки"
  BT=$(ask_secret "1) Токен бота от @BotFather (ввод скрыт): ")
  echo "$BT" | grep -qE '^[0-9]+:[A-Za-z0-9_-]{30,}$' || { echo "Токен не похож на настоящий"; exit 1; }
  BU=$(ask "2) Имя бота без @: " | sed 's/^@//')
  TID=$(ask "3) Твой Telegram ID (узнать у @userinfobot): ")
  echo "$TID" | grep -qE '^[0-9]+$' || { echo "ID — только цифры"; exit 1; }
  DOM=$(ask "4) Домен, если есть (Enter — пока без домена): " | sed -e 's|^https\?://||' -e 's|/.*||')
  PW=$(openssl rand -hex 16)
  su postgres -c "psql -q -c \"DO \\\$\\\$BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fhub') THEN CREATE ROLE fhub LOGIN; END IF; END\\\$\\\$;\""
  su postgres -c "psql -q -c \"ALTER ROLE fhub PASSWORD '$PW';\""
  su postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='fhub'\"" | grep -q 1 || su postgres -c "createdb -O fhub fhub"
  if [ -n "$DOM" ]; then URL="https://$DOM"; MODE=webhook; else URL="http://127.0.0.1:3000"; MODE=polling; fi
  umask 077
  cat > .env <<ENV
DATABASE_URL=postgresql://fhub:$PW@127.0.0.1:5432/fhub
BOT_TOKEN=$BT
BOT_USERNAME=$BU
APP_URL=$URL
DOMAIN=$DOM
BOT_MODE=$MODE
WEBHOOK_SECRET=$(openssl rand -hex 32)
SESSION_SECRET=$(openssl rand -hex 32)
INIT_DATA_MAX_AGE=86400
SUPERADMIN_TELEGRAM_ID=$TID
SUPPORT_CONTACT=@$BU
UPLOAD_DIR=$DIR/uploads
NODE_ENV=production
ENV
fi
set -a; . ./.env; set +a

say "Зависимости и сборка (5-10 минут)"
npm ci --include=dev --no-audit --no-fund --loglevel=error
npx prisma generate >/dev/null
npx prisma migrate deploy
npx tsx prisma/seed.ts
NEXT_TELEMETRY_DISABLED=1 npx next build >/tmp/fh-build.log 2>&1 || { tail -30 /tmp/fh-build.log; exit 1; }
mkdir -p uploads logs
adduser -S -D -H -s /sbin/nologin fhub 2>/dev/null || true
chown -R fhub:nogroup "$DIR" 2>/dev/null || chown -R fhub "$DIR"
chmod 600 "$DIR/.env"
npm cache clean --force >/dev/null 2>&1 || true

say "Сервисы (автозапуск и перезапуск при падении)"
mk() { # имя команда
cat > /etc/init.d/$1 <<SVC
#!/sbin/openrc-run
description="Freelance Hub: $1"
directory="$DIR"
command="/bin/sh"
command_user="fhub"
command_args="-c 'set -a; . $DIR/.env; set +a; exec $2'"
pidfile="/run/$1.pid"
output_log="$DIR/logs/$1.log"
error_log="$DIR/logs/$1.log"
supervisor=supervise-daemon
respawn_delay=5
respawn_max=0
depend() { need net postgresql; }
SVC
chmod +x /etc/init.d/$1; rc-update add $1 default >/dev/null 2>&1 || true; rc-service $1 restart >/dev/null 2>&1 || rc-service $1 start
}
mk fh-web "$DIR/node_modules/.bin/next start -p 3000 -H 127.0.0.1"
mk fh-worker "$DIR/node_modules/.bin/tsx worker/index.ts"
mk fh-bot "$DIR/node_modules/.bin/tsx bot/index.ts"

say "Проверка"
i=0; until wget -qO- http://127.0.0.1:3000/api/health 2>/dev/null | grep -q ok; do
  i=$((i+1)); [ $i -gt 30 ] && { echo "Сервер не ответил. Лог: tail -50 $DIR/logs/fh-web.log"; exit 1; }; sleep 2
done
rc-status default | grep -E "fh-|postgresql"
printf "\n\033[1;32mГотово.\033[0m Сервер: http://127.0.0.1:3000  Бот: @%s (напиши ему /start)\n" "$BOT_USERNAME"
[ "$BOT_MODE" = polling ] && echo "Домена нет — бот работает через polling. Mini App и APK заработают после подключения HTTPS (deploy/ALPINE.md, шаг 4)."
echo "Логи: $DIR/logs/   Обновление: запусти этот скрипт снова"
