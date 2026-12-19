#!/bin/sh
# Tailscale Funnel в Alpine-контейнере (mari): без /dev/net/tun, режим userspace.
set -e
[ "$(id -u)" = 0 ] || { echo "Запусти от root"; exit 1; }
HOST=${1:-mari}
apk add -q tailscale
mkdir -p /etc/conf.d
grep -q userspace /etc/conf.d/tailscale 2>/dev/null || echo 'tailscaled_options="--tun=userspace-networking"' >> /etc/conf.d/tailscale
rc-update add tailscale default >/dev/null 2>&1 || true
rc-service tailscale restart >/dev/null 2>&1 || rc-service tailscale start
sleep 3
echo "Сейчас появится ссылка для входа в Tailscale. Открой её в браузере."
tailscale up --hostname="$HOST"
tailscale funnel --bg 3000
echo; tailscale funnel status
