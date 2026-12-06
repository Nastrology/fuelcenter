#!/usr/bin/env bash
# End-to-end test of /api/fuel + /api/reports/ledger. Uses date 2030-01-01 and TEST users; cleanup.sh removes everything.
set -u
if [ -f "$(dirname "$0")/../../.env" ]; then set -a; . "$(dirname "$0")/../../.env" >/dev/null 2>&1; set +a; fi
: "${TEST_USER_PASSWORD:?TEST_USER_PASSWORD belum di-set di .env}"
: "${TEST_NEW_PASSWORD:?TEST_NEW_PASSWORD belum di-set di .env}"
A=${API:-localhost:3100}; D=2030-01-01
q() { docker exec fuelcenter-db psql -U fuelcenter -d fuelcenter -Atc "$1"; }
J='content-type: application/json'
HASH=$(cd "$(dirname "$0")/.." && node --input-type=module -e 'import b from "bcryptjs";console.log(b.hashSync(process.env.TEST_USER_PASSWORD,10))')
bash "$(dirname "$0")/cleanup.sh" >/dev/null 2>&1
q "insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
  ('TEST001','T ADMIN','ADMIN','GENERAL','$HASH',false),
  ('TEST002','T FM A','FUELMAN','TRANSFER','$HASH',false),
  ('TEST003','T FM B','FUELMAN','TRANSFER','$HASH',false),
  ('TEST004','T RECV','SCM','RECEIVING','$HASH',false)" >/dev/null
tok() { curl -s -H "$J" -d "{\"nrp\":\"$1\",\"password\":\"$TEST_USER_PASSWORD\"}" $A/api/auth/login | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])'; }
TA=$(tok TEST001); T2=$(tok TEST002); T3=$(tok TEST003); T4=$(tok TEST004)
post() { curl -s -w ' [%{http_code}]' -H "$J" -H "authorization: Bearer $1" -d "$3" $A/api/fuel/$2 | sed 's/"saved":\[.*\]/"saved":[...]/' | cut -c1-150; }

echo "1  stock awal FS11=10000, 2505=0      : $(post $TA STOCK_AWAL "[{\"storage\":\"FS11\",\"tanggal\":\"$D\",\"qty\":\"10000\",\"keterangan\":\"TEST\"},{\"storage\":\"2505\",\"tanggal\":\"$D\",\"qty\":0,\"keterangan\":\"TEST\"}]")  (expect 200)"
echo "2  sounding FS11 terima_lain 5000     : $(post $TA SOUNDING "{\"tanggal\":\"$D\",\"shift\":1,\"storage\":\"fs11\",\"terima_lain\":\"5.000,5\",\"keterangan\":\"TEST\"}")  (expect 200; '5.000,5' = 5000.5)"
echo "3  transfer FS11->2505 0..2000 (admin, General mode, explicit fields): $(post $TA TRANSFER "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"dari\":\"FS11\",\"ke\":\"2505\",\"flow_awal\":0,\"flow_akhir\":2000}")  (expect 200)"
echo "4  FT report 2505 0..1500, sounding 520 : $(post $TA FT "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"ft\":\"2505\",\"flow_awal\":0,\"flow_akhir\":1500,\"sounding_qty\":520,\"keterangan\":\"TEST\"}")  (expect 200)"
echo "5  ledger (FS11 akhir=13000.5, 2505 akhir=500 dev=20, pengisian 2 awal=500):"
curl -s -H "authorization: Bearer $TA" "$A/api/reports/ledger?from=$D&to=$D" | python3 -c '
import json,sys
L=json.load(sys.stdin)["ledger"]
f=[s for s in L["FS11"]["slots"] if s["s"]==1][0]; a=[s for s in L["2505"]["slots"] if s["s"]==1 and s["p"]==1][0]; b=[s for s in L["2505"]["slots"] if s["s"]==1 and s["p"]==2][0]
print("   FS11 awal=%s terima=%s keluar=%s akhir=%s"%(f["awal"],f["terima"],f["keluar"],f["akhir"]))
print("   2505 p1 terimaFS=%s qtyFlow=%s akhir=%s dev=%s | p2 awal=%s"%(a["terimaFS"],a["qtyFlow"],a["akhir"],a["dev"],b["awal"]))'
echo "6  upsert same FT key (no duplicate)  : $(post $TA FT "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"ft\":\"2505\",\"flow_akhir\":1600}")  rows now: $(q "select count(*) from ft_reports where tanggal='$D' and deleted_at is null") (expect 1); flow_awal kept: $(q "select flow_awal from ft_reports where tanggal='$D'") (expect 0.00)"
echo "--- validation"
echo "7  shift 3                            : $(post $TA FT "{\"tanggal\":\"$D\",\"shift\":3,\"pengisian\":1,\"ft\":\"2505\"}")  (expect 400)"
echo "8  dari = ke                          : $(post $TA TRANSFER "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"dari\":\"FS11\",\"ke\":\"FS11\"}")  (expect 400)"
echo "9  flow akhir < awal                  : $(post $TA TRANSFER "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":2,\"dari\":\"FS11\",\"ke\":\"2505\",\"flow_awal\":500,\"flow_akhir\":100}")  (expect 400)"
echo "10 unknown storage                    : $(post $TA FT "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"ft\":\"ZZZ9\"}")  (expect 400)"
echo "11 bad date                           : $(post $TA FT "{\"tanggal\":\"2030-13-45\",\"shift\":1,\"pengisian\":1,\"ft\":\"2505\"}")  (expect 400)"
echo "--- login modes"
echo "12 TRANSFER mode posts SOUNDING       : $(post $T2 SOUNDING "{\"tanggal\":\"$D\",\"shift\":1,\"storage\":\"FS11\"}")  (expect 403)"
# Transfer mode: FT/LOKASI only for the FT picked after login (/api/auth/ft), dated today/yesterday WITA. Real dates, so use an FT
# without any row on those days (never touches real data); cleanup.sh deletes rows created by TEST users.
TODAY=$(q "select (now() at time zone 'Asia/Makassar')::date")
FTT=$(q "select s.kode from storages s where s.jenis = 'FT' and s.aktif and not exists (select 1 from ft_reports r where r.ft=s.kode and r.tanggal >= date '$TODAY' - 1) and not exists (select 1 from ft_locations l where l.ft=s.kode and l.tanggal >= date '$TODAY' - 1) order by s.kode desc limit 1")
echo "12a fuelman without a picked FT posts FT : $(post $T2 FT "{\"tanggal\":\"$TODAY\",\"shift\":1,\"pengisian\":2,\"ft\":\"$FTT\"}")  (expect 400 Pilih FT dulu)"
T2F=$(curl -s -H "$J" -H "authorization: Bearer $T2" -d "{\"ft\":\"$FTT\"}" $A/api/auth/ft | python3 -c 'import json,sys;print(json.load(sys.stdin).get("token",""))')
echo "12b fuelman (FT $FTT picked) posts FT (flowmeter) + LOKASI today: $(post $T2F FT "{\"tanggal\":\"$TODAY\",\"shift\":1,\"pengisian\":2,\"ft\":\"$FTT\"}" | grep -o '"saved"') $(post $T2F LOKASI "{\"tanggal\":\"$TODAY\",\"shift\":1,\"ft\":\"$FTT\",\"lokasi\":\"TESTLOK\"}" | grep -o '"saved"')  (expect "saved" "saved")"
echo "12c same fuelman, FT row dated $D      : $(post $T2F FT "{\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":2,\"ft\":\"$FTT\"}")  (expect 400 hari ini atau kemarin)"
echo "12d same fuelman, LOKASI for FT 2505    : $(post $T2F LOKASI "{\"tanggal\":\"$TODAY\",\"shift\":2,\"ft\":\"$([ "$FTT" = 2505 ] && echo 2506 || echo 2505)\",\"lokasi\":\"TESTLOK\"}")  (expect 400 hanya bisa mengisi FT $FTT)"
echo "13 RECEIVING mode posts transfer      : $(post $T4 TRANSFER "{\"tanggal\":\"$D\",\"shift\":2,\"pengisian\":1,\"dari\":\"FS11\",\"ke\":\"2505\"}")  (expect 403)"
TID=$(q "select id from transfers where tanggal='$D' and deleted_at is null limit 1")
echo "14 a TRANSFER-mode user edits a transfer made by someone else: $(post $T3 TRANSFER "{\"id\":\"$TID\",\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"dari\":\"FS11\",\"ke\":\"2505\",\"flow_awal\":0,\"flow_akhir\":999}")  (expect 400)"
echo "15 admin (General mode) edits it            : $(post $TA TRANSFER "{\"id\":\"$TID\",\"tanggal\":\"$D\",\"shift\":1,\"pengisian\":1,\"dari\":\"FS11\",\"ke\":\"2505\",\"flow_awal\":0,\"flow_akhir\":2100}")  (expect 200)"
echo "16 TRANSFER mode deletes              : $(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "authorization: Bearer $T2" $A/api/fuel/TRANSFER/$TID)  (expect 403)"
echo "17 admin deletes (soft)               : $(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "authorization: Bearer $TA" $A/api/fuel/TRANSFER/$TID)  (expect 200); still in db: $(q "select count(*) from transfers where id='$TID'") (expect 1), visible: $(curl -s -H "authorization: Bearer $TA" "$A/api/fuel/TRANSFER?from=$D&to=$D" | python3 -c 'import json,sys;print(len(json.load(sys.stdin)["rows"]))') (expect 0)"
echo "18 list unknown table                 : $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $TA" $A/api/fuel/NOPE)  (expect 404)"
echo "19 audit rows written                 : $(q "select count(*) from audit_log where tabel in ('transfers','ft_reports','fs_soundings','stock_openings')") (expect >= 7)"
