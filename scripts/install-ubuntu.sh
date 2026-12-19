#!/bin/sh
# Freelance Hub в Ubuntu (proot-distro в Termux, без systemd и Docker): Postgres + Node + скрипты запуска.
set -e
DIR=/opt/freelance-hub
REPO=https://github.com/daringat629-ai/marin
TTY=/dev/tty
ask() { printf "%s" "$1" > $TTY; read -r REPLY < $TTY; echo "$REPLY"; }
ask_secret() { printf "%s" "$1" > $TTY; stty -echo < $TTY; read -r REPLY < $TTY; stty echo < $TTY; echo > $TTY; echo "$REPLY"; }
say() { printf "\n\033[1;32m==> %s\033[0m\n" "$1"; }
[ "$(id -u)" = 0 ] || { echo "Запусти от root внутри Ubuntu"; exit 1; }

FREE=$(df -m /opt | awk 'NR==2{print $4}')
[ "$FREE" -lt 2000 ] && { echo "Мало места: ${FREE} МБ, нужно хотя бы 2000 МБ"; exit 1; }

say "Пакеты (apt)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq postgresql git openssl curl ca-certificates procps nodejs npm >/dev/null
NV=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$NV" -lt 18 ]; then
  say "Node.js $NV старый, ставлю 20"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
PGV=$(ls /etc/postgresql | head -1)
pg_lsclusters | grep -q online || pg_ctlcluster "$PGV" main start
sleep 3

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
npm cache clean --force >/dev/null 2>&1 || true

say "Скрипты запуска"
cat > /usr/local/bin/fh-start <<START
#!/bin/sh
cd $DIR
pg_lsclusters | grep -q online || pg_ctlcluster $PGV main start
sleep 2
fh-stop >/dev/null 2>&1
run() { ( while true; do sh -c "set -a; . $DIR/.env; set +a; exec \$1" >> $DIR/logs/\$2.log 2>&1; sleep 5; done ) & echo \$! >> /tmp/fh-loops.pid; }
run "$DIR/node_modules/.bin/next start -p 3000 -H 127.0.0.1" web
run "$DIR/node_modules/.bin/tsx worker/index.ts" worker
run "$DIR/node_modules/.bin/tsx bot/index.ts" bot
echo "Запущено. Логи: $DIR/logs/"
START
cat > /usr/local/bin/fh-stop <<STOP
#!/bin/sh
[ -f /tmp/fh-loops.pid ] && kill \$(cat /tmp/fh-loops.pid) 2>/dev/null; rm -f /tmp/fh-loops.pid
pkill -f "next start" 2>/dev/null
pkill -f "worker/index.ts" 2>/dev/null
pkill -f "bot/index.ts" 2>/dev/null
echo "Остановлено"
STOP
chmod +x /usr/local/bin/fh-start /usr/local/bin/fh-stop
fh-start

say "Проверка"
i=0; until curl -fs http://127.0.0.1:3000/api/health | grep -q ok; do
  i=$((i+1)); [ $i -gt 40 ] && { echo "Сервер не ответил. Лог: tail -50 $DIR/logs/web.log"; exit 1; }; sleep 2
done
printf "\n\033[1;32mГотово.\033[0m Сервер: http://127.0.0.1:3000  Бот: @%s (напиши ему /start)\n" "$BOT_USERNAME"
echo "Старт: fh-start   Стоп: fh-stop   Логи: tail -f $DIR/logs/bot.log"
echo "В Termux держи включённым: termux-wake-lock"
