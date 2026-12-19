#!/bin/sh
# Обновление Freelance Hub на сервере: забрать свежий код, пересобрать, перезапустить.
set -e
DIR=/opt/freelance-hub
[ "$(id -u)" = 0 ] || { echo "Запусти так: sudo env PATH=\"\$PATH\" sh update.sh"; exit 1; }
cd "$DIR"
git fetch -q --depth 1 origin freelance-hub && git reset -q --hard origin/freelance-hub
set -a; . ./.env; set +a
npm ci --include=dev --no-audit --no-fund --loglevel=error
npx prisma generate >/dev/null
npx prisma migrate deploy
NEXT_TELEMETRY_DISABLED=1 npx next build >/tmp/fh-build.log 2>&1 || { tail -30 /tmp/fh-build.log; exit 1; }
id fhub >/dev/null 2>&1 && [ ! -d /run/systemd/system ] && chown -R fhub "$DIR"
if command -v systemctl >/dev/null 2>&1; then systemctl restart fh-web fh-worker fh-bot; else rc-service fh-web restart; rc-service fh-worker restart; rc-service fh-bot restart; fi
i=0; until curl -fs http://127.0.0.1:3000/api/health 2>/dev/null | grep -q ok; do i=$((i+1)); [ $i -gt 30 ] && { echo "Сервер не ответил"; exit 1; }; sleep 2; done
echo "Обновлено и запущено."
