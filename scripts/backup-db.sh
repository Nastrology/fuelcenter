#!/bin/sh
# Backup harian database FuelCenter. Jalankan dari folder repo di server.
set -eu
cd "$(dirname "$0")/.."
DIR="${BACKUP_DIR:-$HOME/fuelcenter-backup}"
mkdir -p "$DIR"
FILE="$DIR/backup-$(date +%F).sql.gz"
docker compose exec -T db pg_dump -U fuelcenter -d fuelcenter | gzip > "$FILE.tmp"
mv "$FILE.tmp" "$FILE"
find "$DIR" -name 'backup-*.sql.gz' -mtime +30 -delete
echo "Backup selesai: $FILE"
