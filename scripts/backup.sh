#!/bin/sh
# Резервная копия PostgreSQL. Cron: 0 3 * * * /opt/freelance-hub/scripts/backup.sh
set -e
cd "$(dirname "$0")/.."
. ./.env
mkdir -p backups
F="backups/fhub_$(date +%Y%m%d_%H%M).sql.gz"
docker compose exec -T db pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip > "$F"
find backups -name 'fhub_*.sql.gz' -mtime +14 -delete
echo "backup: $F"
