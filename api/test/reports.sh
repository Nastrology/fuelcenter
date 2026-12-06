#!/usr/bin/env bash
# Reports against the real imported November data (SS6/SAP) — no fuel inputs yet, so monthly usage must equal SS6 totals.
set -u
if [ -f "$(dirname "$0")/../../.env" ]; then set -a; . "$(dirname "$0")/../../.env" >/dev/null 2>&1; set +a; fi
: "${TEST_USER_PASSWORD:?TEST_USER_PASSWORD belum di-set di .env}"
: "${TEST_NEW_PASSWORD:?TEST_NEW_PASSWORD belum di-set di .env}"
A=${API:-localhost:3100}; J='content-type: application/json'
q() { docker exec fuelcenter-db psql -U fuelcenter -d fuelcenter -Atc "$1"; }
HASH=$(cd "$(dirname "$0")/.." && node --input-type=module -e 'import b from "bcryptjs";console.log(b.hashSync(process.env.TEST_USER_PASSWORD,10))')
bash "$(dirname "$0")/cleanup.sh" >/dev/null 2>&1
USERS0=$(q "select count(*) from users")
q "insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','$HASH',false)" >/dev/null
T=$(curl -s -H "$J" -d '{"nrp":"TEST001","password":"'"$TEST_USER_PASSWORD"'"}' $A/api/auth/login | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
get() { curl -s -w '\n%{http_code}' -H "authorization: Bearer $T" "$A$1"; }
echo "1 monthly 2026-11: day1 totKeluar / day15 / validasi s1+s2 day1 (expect 685967 and 1100+... = day total)"
curl -s -H "authorization: Bearer $T" "$A/api/reports/monthly?month=2026-11" | python3 -c '
import json,sys
m=json.load(sys.stdin); r=m["rows"]; v=m["validasi"]
print("   rows=%d ftCodes=%d hasShift=%s"%(len(r),len(m["ftCodes"]),m["hasShift"]))
print("   day1 totKeluar=%s  akhir=%s | day1 SS6 by shift=%s+%s=%s"%(r[0]["totKeluar"],r[0]["akhir"],v[0]["s1"],v[0]["s2"],v[0]["s1"]+v[0]["s2"]))
print("   sum totKeluar 1-15 Nov=%s  (SS6 total in DB below)"%sum(x["totKeluar"] for x in r[:15]))
print("   perFt 2505 ss6=%s"%[p for p in m["perFt"] if p["kode"]=="2505"][0]["ss6"])'
echo "   DB SS6 total 1-15 Nov: $(q "select sum(volume) from ss6_transactions") ; 2505: $(q "select sum(volume) from ss6_transactions where gas_station='2505'")"
echo "2 flow range 1-15 Nov, SAP and SS6 per FT vs workbook _REKAP_FT (2505 expect equal ss6/sap since no gap)"
curl -s -H "authorization: Bearer $T" "$A/api/reports/flow?from=2026-11-01&to=2026-11-15" | python3 -c '
import json,sys
f=json.load(sys.stdin); x=[r for r in f["rows"] if r["ft"]=="2505"][0]
print("   2505 ss6=%s sap=%s | rows=%d | updated=%s"%(x["ss6"],x["sap"],len(f["rows"]),f["updated"]))'
echo "3 daily/closing/stock/grid/ft respond: $(for p in "daily?day=2026-11-05" "closing?day=2026-11-05" "stock?code=FS11&month=2026-11" "grid?day=2026-11-05&shift=1" "ft?code=2505&from=2026-11-01&to=2026-11-03"; do curl -s -o /dev/null -w '%{http_code} ' -H "authorization: Bearer $T" "$A/api/reports/$p"; done) (expect 200 x5)"
echo "4 validation: bad month $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $T" "$A/api/reports/monthly?month=2026-13") bad day $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $T" "$A/api/reports/daily?day=x") unknown storage $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $T" "$A/api/reports/stock?code=NOPE&month=2026-11") no token $(curl -s -o /dev/null -w '%{http_code}' "$A/api/reports/daily?day=2026-11-05") (expect 400 400 404 401)"
bash "$(dirname "$0")/cleanup.sh" >/dev/null 2>&1
echo "5 cleanup: users=$(q "select count(*) from users") (expect $USERS0, as before the test)"
