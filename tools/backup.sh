#!/usr/bin/env bash
# Nightly FuelCenter backup (cron 02:15): DB dump + files (APK signing key, .env, photos). Keeps the last 7 of each.
# Database is Supabase since 2026-12-19; dump uses SUPABASE_DATABASE_URL from .env, never printed.
# Local container fuelcenter-db is frozen pre-migration; do not dump it.
# Files are written to a temp name and renamed only on success, so a failed run never replaces a good backup.
# Off-server copy still needs to be configured (rclone).
set -euo pipefail
umask 077
R="$(cd "$(dirname "$0")/.." && pwd)"; D="$R/backups"; T="$(date +%F)"
mkdir -p "$D"; chmod 700 "$D"
python3 - "$R/.env" "$D/.db.tmp" <<'PY'
import gzip, os, subprocess, sys
from urllib.parse import urlparse, unquote
env_path, out_path = sys.argv[1], sys.argv[2]
url = None
for line in open(env_path):
    line = line.strip()
    if line.startswith("SUPABASE_DATABASE_URL="):
        url = line.split("=", 1)[1].strip().strip('"').strip("'")
if not url:
    sys.exit("SUPABASE_DATABASE_URL missing in .env")
u = urlparse(url)
env = dict(os.environ)
env.update(PGHOST=u.hostname or "", PGPORT=str(u.port or 5432),
           PGUSER=unquote(u.username or ""), PGPASSWORD=unquote(u.password or ""),
           PGDATABASE=(u.path or "/postgres").lstrip("/"), PGSSLMODE="require")
# Host pg_dump is v16, Supabase server is v17: dump from postgres:17-alpine.
p = subprocess.Popen(["docker", "run", "--rm", "-e", "PGHOST", "-e", "PGPORT",
                      "-e", "PGUSER", "-e", "PGPASSWORD", "-e", "PGDATABASE",
                      "-e", "PGSSLMODE", "postgres:17-alpine",
                      "pg_dump", "--schema=public", "--no-owner", "--no-privileges"],
                     env=env, stdout=subprocess.PIPE)
with gzip.open(out_path, "wb") as gz:
    while True:
        chunk = p.stdout.read(1 << 20)
        if not chunk:
            break
        gz.write(chunk)
sys.exit(p.wait())
PY
gzip -t "$D/.db.tmp" && mv -f "$D/.db.tmp" "$D/fuelcenter-$T.sql.gz"
tar czf "$D/.files.tmp" -C "$R" keys .env data/photos data/app-version.json 2>/dev/null || [ $? -eq 1 ]
mv -f "$D/.files.tmp" "$D/files-$T.tgz"
ls -1t "$D"/fuelcenter-*.sql.gz | tail -n +8 | xargs -r rm -f --
ls -1t "$D"/files-*.tgz | tail -n +8 | xargs -r rm -f --
