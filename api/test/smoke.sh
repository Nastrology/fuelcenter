#!/usr/bin/env bash
# Smoke test against a running API. Needs docker (fuelcenter-db) and node (api/node_modules).
# Creates a TEST001 admin user, exercises the API, leaves the user in place (cleanup.sh removes it).
set -u
if [ -f "$(dirname "$0")/../../.env" ]; then set -a; . "$(dirname "$0")/../../.env" >/dev/null 2>&1; set +a; fi
: "${TEST_USER_PASSWORD:?TEST_USER_PASSWORD belum di-set di .env}"
: "${TEST_NEW_PASSWORD:?TEST_NEW_PASSWORD belum di-set di .env}"
A=${API:-localhost:3100}
if [ -n "${TMPDIR_FC:-}" ]; then OUT=$TMPDIR_FC; mkdir -p "$OUT"; else OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT; fi
q() { docker exec fuelcenter-db psql -U fuelcenter -d fuelcenter -Atc "$1"; }
J='content-type: application/json'
post() { code=$(curl -s -o "$OUT/r.json" -w '%{http_code}' -H "$J" "${@:2}" "$A$1"); echo "$code $(head -c 170 "$OUT/r.json")"; }

HASH=$(cd "$(dirname "$0")/.." && node --input-type=module -e 'import b from "bcryptjs";console.log(b.hashSync(process.env.TEST_USER_PASSWORD,10))')
q "delete from audit_log where user_id in (select id from users where nrp='TEST001'); delete from users where nrp='TEST001';" >/dev/null
q "insert into users (nrp,nama,role,password_hash) values ('TEST001','API TEST','ADMIN','$HASH')" >/dev/null

echo "1  no token (expect 401):            $(curl -s -o /dev/null -w '%{http_code}' $A/api/me)"
echo "2  bad password (expect 401):        $(post /api/auth/login -d '{"nrp":"TEST001","password":"x"}')"
echo "3  good login (expect 200):          $(post /api/auth/login -d '{"nrp":"TEST001","password":"'"$TEST_USER_PASSWORD"'"}' | cut -c1-40)"
T=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["token"])' "$OUT/r.json")
# /api/me is deliberately exempt from the forced password change (the page needs it to show the change-password screen)
echo "4  /me before change (expect 200):   $(curl -s -w ' %{http_code}' -H "authorization: Bearer $T" $A/api/me)"
echo "5  weak new password (expect 400):   $(post /api/auth/change-password -H "authorization: Bearer $T" -d '{"password_lama":"'"$TEST_USER_PASSWORD"'","password_baru":"abc"}')"
echo "6  change password (expect 200):     $(post /api/auth/change-password -H "authorization: Bearer $T" -d '{"password_lama":"'"$TEST_USER_PASSWORD"'","password_baru":"'"$TEST_NEW_PASSWORD"'"}')"
# change-password revokes every older token (token_version) and returns a new one for this session
T_OLD=$T; T=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("token",""))' "$OUT/r.json")
echo "$T" > "$OUT/token"   # later steps (and anything run with TMPDIR_FC) use the post-change token
echo "7  /me after change, new token (expect 200): $(curl -s -w ' %{http_code}' -H "authorization: Bearer $T" $A/api/me | head -c 120)"
echo "7b /me with the old token (expect 401):      $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $T_OLD" $A/api/me)"
echo "8  harian 1-2 Nov (expect 685967/685967/-51765 and 366004/366004/-51742):"
curl -s -H "authorization: Bearer $T" "$A/api/reports/harian?from=2026-11-01&to=2026-11-02"; echo
echo "9  old public sync key (expect 200 {ok:false,Kode aplikasi sudah tidak berlaku...}): $(post /sync -d '{"key":"<SHEETS_SCRIPT_KEY>","events":[]}')"
# locked accounts answer exactly like a wrong password (401 "invalid credentials", no account enumeration)
echo "10 lockout, 6 wrong tries (expect 401x6): $(for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w '%{http_code} ' -H "$J" -d '{"nrp":"TEST001","password":"salah"}' $A/api/auth/login; done)"
echo "11 correct pw while locked (expect 401 invalid credentials): $(post /api/auth/login -d '{"nrp":"TEST001","password":"'"$TEST_NEW_PASSWORD"'"}')"
