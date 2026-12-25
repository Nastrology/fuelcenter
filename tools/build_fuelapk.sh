#!/usr/bin/env bash
# Build + publish the patched Fuel SS6 APK.
#   VER=9.4.3 NOTES="perbaikan ..." bash tools/build_fuelapk.sh [source.apk]
#   PATCHER=patch_fuelapk95.py NOPUBLISH=1 OUT=/tmp/x.apk VER=9.5.1 bash tools/build_fuelapk.sh source/fuel-v9.5.apk   (APK 9.5 patch; default patcher: patch_fuelapk.py for 9.4)
#   NOPUBLISH=1 OUT=/tmp/x.apk VER=9.4.3 bash tools/build_fuelapk.sh     build + sign only (no copy to the download folder,
#                                                                         no data/app-version.json); OUT defaults to dist/
# patch bundle + manifest version -> zipalign -> sign (keys/fuel-fuelcenter.jks) -> copy to the download folder -> data/app-version.json
# VER is required, format 9.4.3 (2-4 numbers, parts after the first < 100), and must be higher than the released version
# (data/app-version.json and the APKs already in the download folder), compared like the app's update check (newer()).
set -euo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"; IN="${1:-$R/source/fuel-v9.4.apk}"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
DLDIR=/var/www/fuel-web; VJSON="$R/data/app-version.json"
VER="${VER:-}"; NOTES="${NOTES:-}"; NOPUBLISH="${NOPUBLISH:-}"
[ -n "$VER" ] || { echo "VER is required, e.g. VER=9.4.3 NOTES=\"...\" bash $0"; exit 1; }
[[ "$VER" =~ ^[0-9]+(\.[0-9]+){1,3}$ ]] || { echo "VER must look like 9.4.3 (got '$VER')"; exit 1; }
# highest released version: app-version.json + fuel-v<ver>-*.apk in the download folder (a withdrawn release still counts:
# phones may have installed it)
python3 -I - "$VER" "$VJSON" "$DLDIR" <<'EOF' || exit 1
import json, os, re, sys
ver, vjson, dl = sys.argv[1:4]
def parts(v): return [int(x) for x in str(v).split(".")]
def newer(a, b):                       # same as the APK's update check
    a, b = parts(a), parts(b)
    for i in range(max(len(a), len(b))):
        x, y = (a[i] if i < len(a) else 0), (b[i] if i < len(b) else 0)
        if x != y: return x > y
    return False
if any(x >= 100 for x in parts(ver)[1:]): sys.exit("VER parts after the first must be < 100 (versionCode scheme)")
seen = []
try: seen.append((json.load(open(vjson))["version"], vjson))
except FileNotFoundError: pass
try:
    for f in os.listdir(dl):
        m = re.match(r"fuel-v(\d+(?:\.\d+){1,3})-.*\.apk$", f)
        if m: seen.append((m.group(1), os.path.join(dl, f)))
except FileNotFoundError: pass
for v, where in seen:
    if not newer(ver, v): sys.exit(f"VER {ver} is not higher than {v} ({where})")
print("version check ok:", ver, "> " + (max((v for v, _ in seen), key=parts) if seen else "nothing released"))
EOF
KS="$R/keys/fuel-fuelcenter.jks"; PWF="$R/keys/fuel-fuelcenter.pass"
if [ ! -f "$KS" ]; then
  [ -z "$NOPUBLISH" ] || { echo "no signing key $KS (not creating one in NOPUBLISH mode)"; exit 1; }
  umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$PWF"
  keytool -genkeypair -keystore "$KS" -storepass:file "$PWF" -keypass:file "$PWF" -alias fuelcenter -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=FuelCenter PPA-BIB, O=PPA, C=ID" >/dev/null 2>&1
  echo "new signing key: $KS (password in $PWF) - BACK BOTH UP, every future update must use this key"
fi
PATCHER="${PATCHER:-patch_fuelapk.py}"
[[ "$PATCHER" =~ ^[A-Za-z0-9_.-]+\.py$ ]] || { echo "PATCHER must be a .py file name in tools/ (got '$PATCHER')"; exit 1; }
[ -f "$R/tools/$PATCHER" ] || { echo "patcher not found: tools/$PATCHER"; exit 1; }
FUEL_APK_VERSION="$VER" python3 -I "$R/tools/$PATCHER" "$IN" "$T/unsigned.apk"
unzip -p "$T/unsigned.apk" assets/index.android.bundle > "$T/bundle.js"; node --check "$T/bundle.js"
zipalign -p -f 4 "$T/unsigned.apk" "$T/aligned.apk"
if [ -n "${OUT:-}" ]; then mkdir -p "$(dirname "$OUT")"; else mkdir -p "$R/dist"; OUT="$R/dist/fuel-v$VER-fuelcenter.apk"; fi
apksigner sign --ks "$KS" --ks-pass "file:$PWF" --ks-key-alias fuelcenter --out "$OUT" "$T/aligned.apk"
apksigner verify "$OUT"
aapt dump badging "$OUT" 2>/dev/null | head -1 || true
if [ -n "$NOPUBLISH" ]; then echo "built $OUT (v$VER), NOT published (NOPUBLISH)"; exit 0; fi
# publish (unguessable file name) + tell the apps
TOK=$(head -c 9 /dev/urandom | base64 | tr -d '/+=' | tr 'A-Z' 'a-z'); NAME="fuel-v$VER-$TOK.apk"
sudo -n install -o www-data -g www-data -m 644 "$OUT" "$DLDIR/$NAME"
URL="https://dl.nastrology.my.id/fuel-web/$NAME"
# atomic write: temp file in the same folder, then rename (the API may read it at any moment)
python3 -I -c 'import json,sys,datetime,os
p=sys.argv[4]; t=p+".tmp-"+str(os.getpid())
with open(t,"w") as f: json.dump({"version":sys.argv[1],"url":sys.argv[2],"notes":sys.argv[3],"built":datetime.datetime.now().isoformat(timespec="seconds")},f,ensure_ascii=False); f.flush(); os.fsync(f.fileno())
os.chmod(t,0o664); os.replace(t,p)' "$VER" "$URL" "$NOTES" "$VJSON"
echo "published $URL (v$VER); data/app-version.json updated"
