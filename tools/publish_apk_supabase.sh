#!/usr/bin/env bash
# Publish an already built + signed field-app APK for the Vercel deployment: the APK and app-version.json go to the private
# Supabase Storage bucket the API reads (api/src/filestore.js). Phones see the release in https://<host>/app/version.json and
# download it through https://<host>/app/download/<name> (a short-lived Supabase link; the file never passes through Vercel).
#
#   NOPUBLISH=1 OUT=dist/fuel-v9.4.4.apk VER=9.4.4 bash tools/build_fuelapk.sh          # build + sign (VPS: source APK + key live there)
#   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_KEY_FILE=keys/supabase-service.key \
#     VER=9.4.4 NOTES="apa yang berubah" bash tools/publish_apk_supabase.sh dist/fuel-v9.4.4.apk
#
# SUPABASE_KEY_FILE: a file (chmod 600) holding the service-role / secret key; the key is never put on a command line.
# FILE_BUCKET (default fuelcenter) and FC_HOST (default fuel.nastrology.my.id: the host the APK already talks to) can be changed.
# VER must be higher than the version already published in the bucket (same comparison as the app's update check).
set -euo pipefail
APK="${1:-}"; VER="${VER:-}"; NOTES="${NOTES:-}"
BUCKET="${FILE_BUCKET:-fuelcenter}"; HOST="${FC_HOST:-fuel.nastrology.my.id}"
[ -n "$APK" ] && [ -f "$APK" ] || { echo "usage: VER=9.4.4 NOTES=\"...\" bash $0 <signed.apk>"; exit 1; }
[[ "$VER" =~ ^[0-9]+(\.[0-9]+){1,3}$ ]] || { echo "VER must look like 9.4.4 (got '$VER')"; exit 1; }
[ -n "${SUPABASE_URL:-}" ] || { echo "SUPABASE_URL is required"; exit 1; }
[ -n "${SUPABASE_KEY_FILE:-}" ] && [ -r "$SUPABASE_KEY_FILE" ] || { echo "SUPABASE_KEY_FILE must name a readable file with the service key"; exit 1; }
BASE="${SUPABASE_URL%/}/storage/v1/object"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; umask 077
KEY=$(tr -d '\r\n' < "$SUPABASE_KEY_FILE"); printf 'apikey: %s\nauthorization: Bearer %s\n' "$KEY" "$KEY" > "$T/h"; unset KEY

# 1. version check against what is published now
code=$(curl -sS -o "$T/cur.json" -w '%{http_code}' -H @"$T/h" "$BASE/$BUCKET/app-version.json")
case "$code" in 200) ;; 400|404) echo '{}' > "$T/cur.json" ;; *) echo "reading app-version.json failed: HTTP $code"; exit 1 ;; esac
python3 -I - "$VER" "$T/cur.json" <<'EOF' || exit 1
import json, sys
ver, cur = sys.argv[1], sys.argv[2]
def parts(v): return [int(x) for x in str(v).split(".")]
def newer(a, b):                       # same as the APK's update check
    a, b = parts(a), parts(b)
    for i in range(max(len(a), len(b))):
        x, y = (a[i] if i < len(a) else 0), (b[i] if i < len(b) else 0)
        if x != y: return x > y
    return False
if any(x >= 100 for x in parts(ver)[1:]): sys.exit("VER parts after the first must be < 100 (versionCode scheme)")
try: old = json.load(open(cur)).get("version")
except Exception: old = None
if old and not newer(ver, old): sys.exit(f"VER {ver} is not higher than the published {old}")
print("version check ok:", ver, ">", old or "nothing published")
EOF

# 2. the APK under an unguessable name (never overwrites)
TOK=$(head -c 9 /dev/urandom | base64 | tr -d '/+=' | tr 'A-Z' 'a-z'); NAME="fuel-v$VER-$TOK.apk"
code=$(curl -sS -o "$T/r" -w '%{http_code}' -X POST -H @"$T/h" -H "content-type: application/vnd.android.package-archive" -H "x-upsert: false" \
  --data-binary @"$APK" "$BASE/$BUCKET/apk/$NAME")
[ "$code" = 200 ] || { echo "APK upload failed: HTTP $code $(head -c 300 "$T/r")"; exit 1; }

# 3. tell the apps (overwrites app-version.json)
URL="https://$HOST/app/download/$NAME"
python3 -I -c 'import json,sys,datetime
json.dump({"version":sys.argv[1],"url":sys.argv[2],"notes":sys.argv[3],"built":datetime.datetime.now().isoformat(timespec="seconds")},open(sys.argv[4],"w"),ensure_ascii=False)' \
  "$VER" "$URL" "$NOTES" "$T/v.json"
code=$(curl -sS -o "$T/r" -w '%{http_code}' -X POST -H @"$T/h" -H "content-type: application/json" -H "x-upsert: true" \
  --data-binary @"$T/v.json" "$BASE/$BUCKET/app-version.json")
[ "$code" = 200 ] || { echo "app-version.json upload failed: HTTP $code $(head -c 300 "$T/r") (the APK is uploaded as apk/$NAME)"; exit 1; }
echo "published $URL (v$VER); app-version.json updated in bucket $BUCKET"
