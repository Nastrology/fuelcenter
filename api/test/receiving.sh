#!/usr/bin/env bash
# E2E: DATA UNIT, receiving formulas, doc-number rules, calibration copy, modes, tera auto-fill, ledger. Cleans up after itself.
set -u
if [ -f "$(dirname "$0")/../../.env" ]; then set -a; . "$(dirname "$0")/../../.env" >/dev/null 2>&1; set +a; fi
: "${TEST_USER_PASSWORD:?TEST_USER_PASSWORD belum di-set di .env}"
: "${TEST_NEW_PASSWORD:?TEST_NEW_PASSWORD belum di-set di .env}"
A=${API:-localhost:3100}; D=2030-01-01
q() { docker exec fuelcenter-db psql -U fuelcenter -d fuelcenter -Atc "$1"; }
J='content-type: application/json'
HASH=$(cd "$(dirname "$0")/.." && node --input-type=module -e 'import b from "bcryptjs";console.log(b.hashSync(process.env.TEST_USER_PASSWORD,10))')
bash "$(dirname "$0")/cleanup.sh" >/dev/null 2>&1
# row counts before the test (after removing leftovers of earlier runs): check 25 compares against these, not against constants
CNT_SQL="select (select count(*) from receivings)||' '||(select count(*) from transport_trucks)||' '||(select count(*) from users)||' '||(select count(*) from storages)||' '||(select count(*) from tera_points)||' '||(select count(*) from purchase_orders)||' '||(select count(*) from jalur)"
BEFORE=$(q "$CNT_SQL")
q "insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','$HASH',false),('TEST002','T FM','FUELMAN','TRANSFER','$HASH',false),('TEST004','T RECV','SCM','RECEIVING','$HASH',false)" >/dev/null
q "insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 1','TESTJALUR 1',true,901,true,true),('TESTJALUR 3','TESTJALUR 3',true,903,true,false),('TESTJALUR 4','TESTJALUR 4',true,904,true,true),('TESTJALUR1','TESTJALUR1',true,905,true,true) on conflict do nothing" >/dev/null
q "insert into storages (kode,jenis,keterangan,aktif,urut) values ('TST9','FT','test',true,99);
   insert into tera_points values ('TST9',0,1000),('TST9',0.1,2000),('TST9',0.2,4567)" >/dev/null
tok() { curl -s -H "$J" -d "{\"nrp\":\"$1\",\"password\":\"$TEST_USER_PASSWORD\"}" $A/api/auth/login | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])'; }
TA=$(tok TEST001); T2=$(tok TEST002); T4=$(tok TEST004)
call() { curl -s -w ' [%{http_code}]' -H "$J" -H "authorization: Bearer $1" -X "${4:-POST}" ${3:+-d "$3"} $A$2; }
field() { python3 -c "import json,sys;d=json.load(sys.stdin);r=(d['saved'][0] if isinstance(d['saved'],list) else d['saved']) if 'saved' in d else d;print($1)" 2>/dev/null; }
RECV='"tanggal":"'$D'","shift":1,"storage":"fs11","jalur":"TESTJALUR1","no_po":"PO-TEST-1"'

echo "--- DATA UNIT"
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d '{"nopol":"TS 1234 ZZ","no_lambung":"ft-test","t2_depan":170.3,"t2_belakang":170.7,"kepekaan_depan":0.2,"kepekaan_belakang":0.25,"masa_valid":"2030-12-31"}' $A/api/units)
echo "1  add truck (nopol stored w/o spaces, status): $(echo "$R" | field "r['nopol'],r['no_lambung'],r['status']")  (expect TS1234ZZ FT-TEST TERKALIBRASI)"
echo "2  same nopol, other spelling -> update, no dup: $(call $TA /api/units '{"nopol":"ts1234zz","no_lambung":"FT-TEST","t2_depan":170.3,"t2_belakang":170.7,"kepekaan_depan":0.2,"kepekaan_belakang":0.25}' | cut -c1-30) rows=$(q "select count(*) from transport_trucks where nopol='TS1234ZZ'") (expect 1)"
echo "3  missing calibration: $(call $TA /api/units '{"nopol":"TS9999ZZ","no_lambung":"FT-TEST2"}')  (expect 400)"
echo "4  TRANSFER mode edits units: $(call $T2 /api/units '{"nopol":"TS1234ZZ","no_lambung":"FT-TEST"}' | grep -o '\[[0-9]*\]')  (expect 403)"
echo "--- receiving"
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d "{$RECV,\"nopol\":\"ts 1234 zz\",\"no_dokumen\":\"DO-TEST-1\",\"kapasitas\":32000,\"tera_depan\":170.5,\"tera_belakang\":170.6,\"flow_awal\":100,\"flow_akhir\":32100}" $A/api/fuel/PENERIMAAN)
RID=$(echo "$R" | field "r['id']")
echo "5  create: vol_tera=$(echo "$R" | field "round(r['vol_tera'],3)") qty_flow=$(echo "$R" | field "r['qty_flow']") dev_actual=$(echo "$R" | field "round(r['dev_actual'],3)") dev_do=$(echo "$R" | field "r['dev_do']") nopol=$(echo "$R" | field "r['nopol']")  (expect 32006 / 32000 / 6 / 0 / TS1234ZZ)"
echo "6  unregistered nopol: $(call $TA /api/fuel/PENERIMAAN "{$RECV,\"nopol\":\"ZZ 0000 ZZ\",\"no_dokumen\":\"DO-TEST-X\"}")  (expect 400)"
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d '{"no_dokumen":"do-test-1","keterangan":"revisi"}' $A/api/fuel/PENERIMAAN)
echo "7  same doc no (other case), partial update: same row=$([ "$(echo "$R" | field "r['id']")" = "$RID" ] && echo yes || echo no) rows=$(q "select count(*) from receivings where tanggal='$D' and deleted_at is null") ket=$(echo "$R" | field "r['keterangan']") flow_akhir kept=$(echo "$R" | field "r['flow_akhir']") vol kept=$(echo "$R" | field "round(r['vol_tera'],3)")  (expect yes 1 revisi 32100 32006)"
curl -s -H "$J" -H "authorization: Bearer $TA" -d '{"nopol":"TS1234ZZ","no_lambung":"FT-TEST","t2_depan":171.0,"t2_belakang":170.7,"kepekaan_depan":0.2,"kepekaan_belakang":0.25}' $A/api/units >/dev/null
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d '{"id":"'$RID'","keterangan":"edit2"}' $A/api/fuel/PENERIMAAN)
echo "8  truck recalibrated, receipt edited: calibration copy kept: vol=$(echo "$R" | field "round(r['vol_tera'],3)") (expect 32006)"
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d '{"id":"'$RID'","nopol":"TS1234ZZ","sync_kalibrasi":true}' $A/api/fuel/PENERIMAAN)
echo "9  sync_kalibrasi=true re-copies: vol=$(echo "$R" | field "round(r['vol_tera'],3)") (expect 31971 = 32000 + (-0.5/0.2*10) + (-0.1/0.25*10))"
call $TA /api/fuel/PENERIMAAN "{$RECV,\"nopol\":\"TS1234ZZ\",\"no_dokumen\":\"DO-TEST-2\",\"flow_awal\":0,\"flow_akhir\":10}" >/dev/null
R2=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d "{$RECV,\"nopol\":\"TS1234ZZ\",\"no_dokumen\":\"DO-TEST-3\"}" $A/api/fuel/PENERIMAAN); R2ID=$(echo "$R2" | field "r['id']")
echo "10 steal another receipt's doc no: $(call $TA /api/fuel/PENERIMAAN '{"id":"'$R2ID'","no_dokumen":"DO-TEST-1"}')  (expect 400 'sudah dipakai')"
echo "11 shift 3: $(call $TA /api/fuel/PENERIMAAN "{\"tanggal\":\"$D\",\"shift\":3,\"storage\":\"FS11\",\"nopol\":\"TS1234ZZ\"}" | cut -c1-70)  (expect 400)"
echo "12 flow reversed: $(call $TA /api/fuel/PENERIMAAN "{$RECV,\"nopol\":\"TS1234ZZ\",\"no_dokumen\":\"DO-TEST-4\",\"flow_awal\":500,\"flow_akhir\":100}" | cut -c1-70)  (expect 400)"
echo "13 unknown storage: $(call $TA /api/fuel/PENERIMAAN "{\"tanggal\":\"$D\",\"shift\":1,\"storage\":\"NOPE\",\"nopol\":\"TS1234ZZ\"}" | cut -c1-70)  (expect 400)"
echo "14 bad jam: $(call $TA /api/fuel/PENERIMAAN "{$RECV,\"nopol\":\"TS1234ZZ\",\"jam_start\":\"25:00\"}" | cut -c1-60)  (expect 400)"
echo "--- modes"
echo "15 TRANSFER mode posts receipt: $(call $T2 /api/fuel/PENERIMAAN "{$RECV,\"nopol\":\"TS1234ZZ\",\"no_dokumen\":\"DO-TEST-5\"}" | grep -o '\[[0-9]*\]')  (expect 403)"
echo "16 RECEIVING mode posts receipt: $(call $T4 /api/fuel/PENERIMAAN "{$RECV,\"nopol\":\"TS1234ZZ\",\"no_dokumen\":\"DO-TEST-6\",\"flow_awal\":1,\"flow_akhir\":2}" | grep -o '\[[0-9]*\]')  (expect 200)"
echo "17 RECEIVING mode posts FT:     $(call $T4 /api/fuel/FT "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"ft\":\"TST9\"}" | grep -o '\[[0-9]*\]')  (expect 403)"
echo "--- ledger sees the receipt (FS11 stock awal 10000; receipts: DO-TEST-1 qty 32000 [flow 100..32100], DO-TEST-2 10, DO-TEST-6 1 => terima 32011)"
call $TA /api/fuel/STOCK_AWAL "{\"storage\":\"FS11\",\"tanggal\":\"$D\",\"qty\":10000,\"keterangan\":\"TEST\"}" >/dev/null
curl -s -H "authorization: Bearer $TA" "$A/api/reports/ledger?from=$D&to=$D" | python3 -c '
import json,sys
f=[s for s in json.load(sys.stdin)["ledger"]["FS11"]["slots"] if s["s"]==1][0]
print("   FS11 s1 awal=%s terimaVendor=%s akhir=%s"%(f["awal"],f["terimaVendor"],f["akhir"]))'
echo "--- tera auto-fill (TST9: 0.2 cm -> 4567 L)"
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"ft\":\"TST9\",\"sounding\":0.2}" $A/api/fuel/FT)
echo "18 FT sounding only -> qty from tera: $(echo "$R" | field "r['sounding_qty']")  (expect 4567)"
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"ft\":\"TST9\",\"sounding\":0.2,\"sounding_qty\":4000}" $A/api/fuel/FT)
echo "19 qty sent explicitly is kept: $(echo "$R" | field "r['sounding_qty']")  (expect 4000)"
R=$(curl -s -H "$J" -H "authorization: Bearer $TA" -d "{\"tanggal\":\"$D\",\"shift\":2,\"storage\":\"TST9\",\"sounding\":0.2,\"temp\":40}" $A/api/fuel/SOUNDING)
echo "20 SOUNDING with temp 40: $(echo "$R" | field "r['qty']")  (expect 4568)"
echo "21 tera table endpoint: $(curl -s -H "authorization: Bearer $TA" $A/api/fuel/tera/TST9)  (expect vals [1000,2000,4567])"
echo "--- misc"
echo "22 list receipts has nopol + pct: $(curl -s -H "authorization: Bearer $TA" "$A/api/fuel/PENERIMAAN?from=$D&to=$D" | python3 -c 'import json,sys;r=json.load(sys.stdin)["rows"];print(len(r),"rows; first nopol",r[0]["nopol"],"lost_pct" in r[0])')  (expect 4 rows; ... True)"
echo "23 RECEIVING deletes receipt: $(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "authorization: Bearer $T4" $A/api/fuel/PENERIMAAN/$R2ID) (expect 200); again: $(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "authorization: Bearer $T4" $A/api/fuel/PENERIMAAN/$R2ID) (expect 404); TRANSFER deletes: $(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "authorization: Bearer $T2" $A/api/fuel/PENERIMAAN/$RID) (expect 403)"
echo "24 GL list: $(curl -s -H "authorization: Bearer $TA" $A/api/gl | python3 -c 'import json,sys;print(len(json.load(sys.stdin)["rows"]))') rows (expect 10)"
bash "$(dirname "$0")/cleanup.sh" >/dev/null 2>&1
AFTER=$(q "$CNT_SQL")
echo "25 cleanup (receivings trucks users storages tera_points po jalur): now [$AFTER] before [$BEFORE] -> $([ "$AFTER" = "$BEFORE" ] && echo OK || echo DIFFERENT)  (expect OK)"
