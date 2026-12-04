#!/usr/bin/env bash
# Deploy the patched iPhone web app (output of tools/patch_fuelweb.py) to /var/www/fuel-web.
#   sudo bash tools/deploy_fuelweb.sh                    deploy fuel-web-patched/ (or SRC=<dir>)
#   sudo bash tools/deploy_fuelweb.sh rollback           list the backups
#   sudo bash tools/deploy_fuelweb.sh rollback <dir>     restore app.js/sw.js/index.html from that backup dir
#   sudo bash tools/deploy_fuelweb.sh rollback original  restore the vendor original (/var/www/fuel-web.backup-20261116-1054)
# Every deploy/rollback first copies the files it replaces into /var/www/fuel-web.backup-<timestamp>.
set -euo pipefail
DEST=/var/www/fuel-web; ORIG=/var/www/fuel-web.backup-20261116-1054
SRC="${SRC:-$(cd "$(dirname "$0")/.." && pwd)/fuel-web-patched}"; TS=$(date +%Y%m%d-%H%M%S)
FILES=(app.js sw.js index.html)

backup_current() {        # copy the live files (and stale app.js.bak-* copies, moved) into a new backup dir; prints its path
  local b="$DEST.backup-$TS"; mkdir -p "$b"
  local f; for f in "${FILES[@]}"; do [ -f "$DEST/$f" ] && cp -a "$DEST/$f" "$b/"; done
  for f in "$DEST"/app.js.bak-*; do [ -e "$f" ] && mv "$f" "$b/"; done     # old manual backups must not be served
  echo "$b"
}
install_files() {         # install $1/{app.js,sw.js} first, index.html last (it names the app.js?v= build); each via temp + mv
  local from="$1" f
  for f in app.js sw.js index.html; do
    install -o www-data -g www-data -m 644 "$from/$f" "$DEST/.$f.new"; mv -f "$DEST/.$f.new" "$DEST/$f"
  done
}

if [ "${1:-}" = "rollback" ]; then
  if [ -z "${2:-}" ]; then
    echo "backups (newest last; patched deploys too, so pick one explicitly):"
    for b in $(ls -d "$DEST".backup-* 2>/dev/null); do
      tag=$(grep -o 'fc-build" content="[0-9a-f]*' "$b/index.html" 2>/dev/null | sed 's/.*content="/build /' || true)
      [ "$b" = "$ORIG" ] && tag="VENDOR ORIGINAL"
      echo "  $b  ${tag:-patched (before build ids)}"
    done
    echo "usage: sudo bash $0 rollback <dir>|original"; exit 1
  fi
  B="$2"; [ "$B" = "original" ] && B="$ORIG"
  case "$B" in "$DEST".backup-*) ;; *) echo "not a backup dir of $DEST: $B"; exit 1;; esac
  for f in "${FILES[@]}"; do [ -f "$B/$f" ] || { echo "missing $B/$f"; exit 1; }; done
  node --check "$B/app.js"
  SAVED=$(backup_current)
  install_files "$B"
  echo "rolled back from $B (state before the rollback saved in $SAVED)"
  grep -q 'fc-build' "$B/index.html" || echo "note: this version loads plain app.js; phones may keep the previous app.js up to 4 h (Cloudflare max-age) unless they reload after that."
  exit 0
fi

for f in "${FILES[@]}"; do [ -f "$SRC/$f" ] || { echo "missing $SRC/$f"; exit 1; }; done
node --check "$SRC/app.js"; node --check "$SRC/sw.js"
# the build id in index.html must be the hash of this app.js (else phones would never see the update / loop)
H=$(sha256sum "$SRC/app.js" | cut -c1-12)
grep -q "app.js?v=$H\"" "$SRC/index.html" && grep -q "fc-build\" content=\"$H\"" "$SRC/index.html" && grep -q "fuel-web-$H" "$SRC/sw.js" \
  || { echo "$SRC/index.html or sw.js does not match app.js (build $H): re-run tools/patch_fuelweb.py"; exit 1; }
SAVED=$(backup_current)
install_files "$SRC"
echo "deployed build $H (backup: $SAVED). Phones pick it up when the app returns to the foreground with an empty form, or at the next start."
