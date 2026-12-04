#!/usr/bin/env bash
# Remove everything the API tests create, restoring original import batch on re-uploaded rows.
# Transfer-mode tests must use REAL dates (today/yesterday WITA): their FT reports are found only by created_by = a TEST user.
# Remember those report ids first so their photo files (data/photos/ft/yyyy/mm/<id>-awal|akhir.jpg) can be removed too.
PHOTO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)/data/photos"
TEST_FT_IDS=$(docker exec fuelcenter-db psql -U fuelcenter -d fuelcenter -Atc "SELECT id FROM ft_reports WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%')")
docker exec -i fuelcenter-db psql -U fuelcenter -d fuelcenter -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE ss6_transactions SET batch_id = (SELECT id FROM upload_batches WHERE jenis='SS6' AND nama_file LIKE 'MASTER DATA%' ORDER BY waktu LIMIT 1)
 WHERE batch_id IN (SELECT id FROM upload_batches WHERE nama_file='test.xlsx');
DELETE FROM ss6_transactions WHERE transaction_id LIKE 'TEST/%';
DELETE FROM flowmeter_readings WHERE client_id LIKE 'TS-%';
DELETE FROM transfers WHERE client_id LIKE 'TS-%';
DELETE FROM ft_reports WHERE tanggal >= '2029-01-01' AND created_by IN (SELECT id FROM users WHERE nrp = 'APK-SYNC' OR nrp LIKE 'TEST00%');
DELETE FROM refuel_mirror WHERE client_id LIKE 'TS-%';
DELETE FROM audit_log WHERE data->>'eid' ~ ':TS-';
DELETE FROM sync_events WHERE eid ~ ':TS-' OR payload->'record'->>'id' LIKE 'TS-%';
DELETE FROM receivings WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM devices WHERE kode_hp LIKE 'TEST-%';
DELETE FROM users u WHERE u.nrp = 'APK-SYNC' AND NOT EXISTS (SELECT 1 FROM transfers t WHERE t.created_by = u.id) AND NOT EXISTS (SELECT 1 FROM flowmeter_readings f WHERE f.created_by = u.id)
  AND NOT EXISTS (SELECT 1 FROM ft_reports r WHERE r.created_by = u.id) AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.user_id = u.id);
DELETE FROM transfers WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
-- a real reading (field app) that got linked to a TEST report is kept, only unlinked; readings by TEST users go
UPDATE flowmeter_readings SET ft_report_id = NULL WHERE ft_report_id IN (SELECT id FROM ft_reports WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%'))
  AND created_by NOT IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM flowmeter_readings WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM ft_reports WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM ft_locations WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM fs_soundings WHERE created_by IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM stock_openings WHERE keterangan = 'TEST';
DELETE FROM ft_locations WHERE lokasi = 'TESTLOK';
DELETE FROM storages WHERE kode IN ('TST9','TSTT1');
DELETE FROM transport_trucks WHERE nopol LIKE 'TS1234%' OR no_lambung LIKE '%-TEST%';
DELETE FROM tera_points WHERE kode_tera IN ('TST9','TST9T','TESTT11','TEST2505');
DELETE FROM tera_coefficients WHERE kode_tera IN ('TST9','TESTT11','TEST2505');
DELETE FROM purchase_orders WHERE no_po LIKE 'PO-TEST%';
DELETE FROM jalur WHERE kode LIKE 'TESTJALUR%';
DELETE FROM sap_movements WHERE material_document LIKE 'TESTDOC%';
DELETE FROM upload_batches WHERE user_id IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM unit_aliases WHERE alias ILIKE 'TESTALIAS%' OR unit_id IN (SELECT id FROM units WHERE kode_standar LIKE 'TESTSTD%');
DELETE FROM units WHERE kode_standar LIKE 'TESTSTD%';
DELETE FROM ba_edit_log WHERE ba_nomor IN (SELECT nomor FROM ba_documents WHERE key LIKE 'TESTBA%');
DELETE FROM ba_documents WHERE key LIKE 'TESTBA%';
DELETE FROM ba_units WHERE key LIKE 'TESTBA%';
DELETE FROM ba_print_log WHERE key LIKE 'TESTBA%' OR key LIKE 'undefined|%';
DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE nrp LIKE 'TEST00%');
DELETE FROM audit_log WHERE tabel='ss6_transactions' AND record_id IN (SELECT id::text FROM upload_batches WHERE nama_file='test.xlsx');
DELETE FROM upload_batches WHERE nama_file='test.xlsx';
DELETE FROM users WHERE nrp LIKE 'TEST00%';
COMMIT;
SQL
for id in $TEST_FT_IDS; do
  case "$id" in *[!0-9a-f-]*|"") continue;; esac           # uuid only, never a glob/path
  find "$PHOTO_ROOT/ft" -type f \( -name "$id-awal.jpg" -o -name "$id-akhir.jpg" \) -delete 2>/dev/null
done
rm -rf "$(dirname "$0")/../../data/photos/ft/2029"   # photos written by the FT-photo tests
rm -rf "$(dirname "$0")/../../data/photos/2030"   # photos written by the sync tests
find "$(dirname "$0")/../../data/photos/rejected" -name '*TS-*' -type f -delete 2>/dev/null || true   # rejected-event photos from the sync tests
