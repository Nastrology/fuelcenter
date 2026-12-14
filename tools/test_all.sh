#!/usr/bin/env bash
# One entry point for the tests.
#   bash tools/test_all.sh          unit tests only (safe anywhere, no database)
#   bash tools/test_all.sh --e2e    unit tests, then every end-to-end suite one at a time, then cleanup.sh
# The --e2e suites run against the LIVE database (see README-OPS.md "Tests"): only on the VPS, only with a fresh backup.
set -u
cd "$(dirname "$0")/.."
fail=()
run() { echo; echo "=== $*"; "$@" || fail+=("$*"); }

run bash -c "cd api && npm test"

if [ "${1:-}" = "--e2e" ]; then
  for x in rpc presisi ba exposure settings sync transfer public admin ftphoto fmawal dbview terima; do run python3 "api/test/${x}_test.py"; done
  for x in smoke fuel receiving reports upload; do run bash "api/test/$x.sh"; done
  for x in ui_transfer ui_admin ui_ftphoto; do run node "api/test/$x.mjs"; done      # need: cd api && npm i --no-save jsdom
  for x in ui_data ui_terima; do run python3 "api/test/$x.py"; done
  run bash api/test/cleanup.sh
fi

echo
if [ ${#fail[@]} -eq 0 ]; then echo "ALL PASSED"; else printf 'FAILED: %s\n' "${fail[@]}"; exit 1; fi
