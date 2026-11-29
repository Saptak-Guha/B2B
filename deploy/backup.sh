#!/usr/bin/env sh
# Nightly logical backup of the Supabase database (Supabase free tier has no PITR).
# crontab:  15 2 * * *  DATABASE_URL=... /opt/admitflow/deploy/backup.sh >> /var/log/admitflow-backup.log 2>&1
set -eu
DIR=${BACKUP_DIR:-/var/backups/admitflow}
mkdir -p "$DIR"
FILE="$DIR/admitflow-$(date +%Y%m%d-%H%M).sql.gz"
pg_dump --no-owner --no-privileges --schema=public "$DATABASE_URL" | gzip > "$FILE"
find "$DIR" -name 'admitflow-*.sql.gz' -mtime +14 -delete   # keep 14 days
echo "backup ok: $FILE"
