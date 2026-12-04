#!/usr/bin/env bash
# Nightly FuelCenter backup (cron 02:15): DB dump + files (APK signing key, .env, photos). Keeps the last 7 of each.
# Files are written to a temp name and renamed only on success, so a failed run never replaces a good backup.
# Off-server copy still needs to be configured (rclone).
set -euo pipefail
umask 077
R="$(cd "$(dirname "$0")/.." && pwd)"; D="$R/backups"; T="$(date +%F)"
mkdir -p "$D"; chmod 700 "$D"
docker exec fuelcenter-db pg_dump -U fuelcenter fuelcenter | gzip > "$D/.db.tmp"
gzip -t "$D/.db.tmp" && mv -f "$D/.db.tmp" "$D/fuelcenter-$T.sql.gz"
tar czf "$D/.files.tmp" -C "$R" keys .env data/photos data/app-version.json 2>/dev/null || [ $? -eq 1 ]
mv -f "$D/.files.tmp" "$D/files-$T.tgz"
ls -1t "$D"/fuelcenter-*.sql.gz | tail -n +8 | xargs -r rm -f --
ls -1t "$D"/files-*.tgz | tail -n +8 | xargs -r rm -f --
