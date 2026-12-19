#!/usr/bin/env bash
# One-time copy of the VPS photo folder into the Supabase Storage bucket the Vercel deployment reads (api/src/filestore.js):
# data/photos/<path> -> <bucket>/photos/<path> (same <path> as kept in the database). Existing objects are never overwritten.
#   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_KEY_FILE=keys/supabase-service.key bash tools/copy_photos_supabase.sh [data/photos]
# SUPABASE_KEY_FILE: file (chmod 600) with the service-role / secret key; the key is never put on a command line.
set -euo pipefail
SRC="${1:-$(cd "$(dirname "$0")/.." && pwd)/data/photos}"; BUCKET="${FILE_BUCKET:-fuelcenter}"
[ -d "$SRC" ] || { echo "no folder $SRC"; exit 1; }
[ -n "${SUPABASE_URL:-}" ] || { echo "SUPABASE_URL is required"; exit 1; }
[ -n "${SUPABASE_KEY_FILE:-}" ] && [ -r "$SUPABASE_KEY_FILE" ] || { echo "SUPABASE_KEY_FILE must name a readable file with the service key"; exit 1; }
BASE="${SUPABASE_URL%/}/storage/v1/object/$BUCKET/photos"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; umask 077
KEY=$(tr -d '\r\n' < "$SUPABASE_KEY_FILE"); printf 'apikey: %s\nauthorization: Bearer %s\n' "$KEY" "$KEY" > "$T/h"; unset KEY
ok=0; skip=0; fail=0
while IFS= read -r -d '' f; do
  rel="${f#"$SRC"/}"
  case "$rel" in *.png|*.PNG) ct=image/png ;; *) ct=image/jpeg ;; esac
  enc=$(python3 -I -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe="/"))' "$rel")
  : > "$T/r"
  code=$(curl -sS -o "$T/r" -w '%{http_code}' -X POST -H @"$T/h" -H "content-type: $ct" -H "x-upsert: false" --data-binary @"$f" "$BASE/$enc" || true)
  if [ "$code" = 200 ]; then ok=$((ok+1))
  elif [ "$code" != 200 ] && [ -n "$code" ] && [ "$code" != 000 ] && grep -qiE 'duplicate|already exists' "$T/r" 2>/dev/null; then skip=$((skip+1))
  else fail=$((fail+1)); echo "FAILED $rel: HTTP $code $(head -c 200 "$T/r")"; fi
done < <(find "$SRC" -type f -print0)
echo "copied=$ok already-there=$skip failed=$fail"
[ "$fail" = 0 ]
