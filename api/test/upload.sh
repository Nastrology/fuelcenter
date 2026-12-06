#!/usr/bin/env bash
# Upload endpoint test (POST /api/presisi/upload): idempotency + role restriction. Self-contained: creates its own TEST users,
# logs in by itself, cleans up what it creates (cleanup.sh).
set -u
if [ -f "$(dirname "$0")/../../.env" ]; then set -a; . "$(dirname "$0")/../../.env" >/dev/null 2>&1; set +a; fi
: "${TEST_USER_PASSWORD:?TEST_USER_PASSWORD belum di-set di .env}"
: "${TEST_NEW_PASSWORD:?TEST_NEW_PASSWORD belum di-set di .env}"
A=${API:-localhost:3100}
if [ -n "${TMPDIR_FC:-}" ]; then OUT=$TMPDIR_FC; mkdir -p "$OUT"; else OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT; fi
q() { docker exec fuelcenter-db psql -U fuelcenter -d fuelcenter -Atc "$1"; }
J='content-type: application/json'
tok() { curl -s -H "$J" -d "{\"nrp\":\"$1\",\"password\":\"$2\"}" $A/api/auth/login | python3 -c 'import json,sys;print(json.load(sys.stdin).get("token",""))'; }

bash "$(dirname "$0")/cleanup.sh" >/dev/null 2>&1
before=$(q "select count(*) from ss6_transactions"); users_before=$(q "select count(*) from users")
# TEST001 = ADMIN (no forced password change, so the upload is not blocked by the 403 "password change required")
HASH=$(cd "$(dirname "$0")/.." && node --input-type=module -e 'import b from "bcryptjs";console.log(b.hashSync(process.env.TEST_USER_PASSWORD,10))')
q "insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','UPLOAD TEST','ADMIN','GENERAL','$HASH',false)" >/dev/null
T=$(tok TEST001 "$TEST_USER_PASSWORD")
[ -n "$T" ] || { echo "login TEST001 failed"; bash "$(dirname "$0")/cleanup.sh" >/dev/null 2>&1; exit 1; }

# 3 existing rows exactly as stored + 1 new row + 1 invalid row (no volume)
python3 - <<'EOF' > "$OUT/up.json"
import json, subprocess
rows = subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-At","-F","\t","-c",
  "select transaction_id, unit_raw, material, to_char(tanggal,'DD.MM.YYYY'), shift, jam, volume, hm, gas_station, lokasi, fuelman, input_by from ss6_transactions where transaction_id not like 'TEST/%' order by transaction_id limit 3"]).decode().splitlines()
k = ["transaction_id","unit","material","date","shift","time","vol","hm","gas_station","location","fuelman","input_by"]
data = [dict(zip(k, r.split("\t"))) for r in rows]
data.append({"transaction_id":"TEST/NEW/0001","unit":"GD7507","material":"1300000000","date":"16.11.2026","shift":"1","time":"07:00:00","vol":"123,5","hm":"1","gas_station":"2522","location":"X","fuelman":"T","input_by":"MOB"})
data.append({"transaction_id":"TEST/BAD/0001","unit":"GD7507","date":"16.11.2026","gas_station":"2522"})
print(json.dumps({"jenis":"SS6","nama_file":"test.xlsx","rows":data}))
EOF
# server.js upsert: ON CONFLICT (transaction_id) DO UPDATE -> an existing key counts as "diperbarui", a new key as "baru",
# a row without id/unit/date/volume/gas_station as "dilewati". Run B sends the same file again, so the row inserted in A
# (TEST/NEW/0001) now exists too: 4 updates, 0 new.
echo "A first upload (expect baru=1 diperbarui=3 dilewati=1):"
curl -s -H "$J" -H "authorization: Bearer $T" -d @"$OUT/up.json" $A/api/presisi/upload; echo
echo "B same again  (expect baru=0 diperbarui=4 dilewati=1):"
curl -s -H "$J" -H "authorization: Bearer $T" -d @"$OUT/up.json" $A/api/presisi/upload; echo
echo "C rows now: $before -> $(q "select count(*) from ss6_transactions") (expect +1); unit_id resolved for new row: $(q "select unit_id is not null from ss6_transactions where transaction_id='TEST/NEW/0001'")"

# role restriction: a FUELMAN must not upload
HASH=$(cd "$(dirname "$0")/.." && node --input-type=module -e 'import b from "bcryptjs";console.log(b.hashSync(process.env.TEST_USER_PASSWORD,10))')
q "delete from users where nrp='TEST002'; insert into users (nrp,nama,role,password_hash,wajib_ganti_password) values ('TEST002','FM TEST','FUELMAN','$HASH',false)" >/dev/null
T2=$(tok TEST002 "$TEST_USER_PASSWORD")
echo "D fuelman upload (expect 403): $(curl -s -o /dev/null -w '%{http_code}' -H "$J" -H "authorization: Bearer $T2" -d @"$OUT/up.json" $A/api/presisi/upload)"
echo "E fuelman can read reports (expect 200): $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $T2" "$A/api/reports/harian?from=2026-11-01&to=2026-11-01")"

bash "$(dirname "$0")/cleanup.sh" >/dev/null
echo "F after cleanup: ss6 rows=$(q "select count(*) from ss6_transactions") users=$(q "select count(*) from users") (expect $before / $users_before, the counts before the test)"
