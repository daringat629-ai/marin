#!/bin/sh
# Freelance Hub на Arch / Omarchy: Postgres + Node + сервисы systemd. Без Docker.
set -e
DIR=/opt/freelance-hub
REPO=https://github.com/daringat629-ai/marin
TTY=/dev/tty
ask() { printf "%s" "$1" > $TTY; read -r REPLY < $TTY; echo "$REPLY"; }
ask_secret() { printf "%s" "$1" > $TTY; stty -echo < $TTY; read -r REPLY < $TTY; stty echo < $TTY; echo > $TTY; echo "$REPLY"; }
say() { printf "\n\033[1;32m==> %s\033[0m\n" "$1"; }
[ "$(id -u)" = 0 ] || { echo "Запусти через sudo: sudo env PATH="$PATH" sh install-arch.sh"; exit 1; }

FREE=$(df -m /opt | awk 'NR==2{print $4}')
[ "$FREE" -lt 2000 ] && { echo "Мало места: ${FREE} МБ, нужно хотя бы 2000 МБ"; exit 1; }

say "Пакеты"
command -v node >/dev/null || { echo "Node.js не найден. Запусти так: sudo env PATH=\"\$PATH\" sh /tmp/a.sh"; exit 1; }
NODEDIR=$(dirname "$(command -v node)")
command -v docker >/dev/null || { echo "Нужен Docker для базы. Поставь: sudo pacman -S --needed docker (если упрётся в openssl — напиши мне)"; exit 1; }
systemctl enable --now docker >/dev/null 2>&1
docker info >/dev/null 2>&1 || { echo "Docker не запущен: systemctl status docker"; exit 1; }
NV=$(node -p 'process.versions.node.split(".")[0]')
[ "$NV" -ge 18 ] || { echo "Node.js слишком старый ($NV), нужен 18+"; exit 1; }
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
  docker rm -f fh-db >/dev/null 2>&1 || true
  docker volume rm fh-pgdata >/dev/null 2>&1 || true
  docker run -d --name fh-db --restart always -e POSTGRES_USER=fhub -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=fhub -p 127.0.0.1:5432:5432 -v fh-pgdata:/var/lib/postgresql/data postgres:16-alpine >/dev/null
  i=0; until docker exec fh-db pg_isready -U fhub -d fhub >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 30 ] && { echo "Postgres не стартовал: docker logs fh-db"; exit 1; }; sleep 2; done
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

say "Сервисы (автозапуск и перезапуск при падении)"
mk() {
cat > /etc/systemd/system/$1.service <<SVC
[Unit]
Description=Freelance Hub $1
After=network-online.target docker.service
Wants=network-online.target
Requires=docker.service
[Service]
WorkingDirectory=$DIR
EnvironmentFile=$DIR/.env
Environment=PATH=$NODEDIR:/usr/local/bin:/usr/bin:/bin
ExecStart=$2
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
SVC
}
mk fh-web "$DIR/node_modules/.bin/next start -p 3000 -H 127.0.0.1"
mk fh-worker "$DIR/node_modules/.bin/tsx worker/index.ts"
mk fh-bot "$DIR/node_modules/.bin/tsx bot/index.ts"
systemctl daemon-reload
systemctl enable fh-web fh-worker fh-bot >/dev/null 2>&1
systemctl restart fh-web fh-worker fh-bot

say "Проверка"
i=0; until curl -fs http://127.0.0.1:3000/api/health | grep -q ok; do
  i=$((i+1)); [ $i -gt 30 ] && { echo "Сервер не ответил. Лог: journalctl -u fh-web -n 50"; exit 1; }; sleep 2
done
systemctl --no-pager --plain is-active fh-web fh-worker fh-bot
printf "\n\033[1;32mГотово.\033[0m Сервер: http://127.0.0.1:3000  Бот: @%s (напиши ему /start)\n" "$BOT_USERNAME"
echo "Логи: journalctl -u fh-web -f   Обновление: запусти этот скрипт снова"
