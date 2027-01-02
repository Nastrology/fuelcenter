-- 042 Breakdown unit SS6 portal (base_control/new_report_breakdown), 1 Jan 2027.
-- Ditarik ikut update data portal SS6: awal 2 bulan terakhir, update berikutnya
-- hanya menimpa hari itu, data 2 bulan terakhir disisakan (rolling).
-- Hanya tabel baru, data menu lain tidak diubah. Idempotent.
BEGIN;
CREATE TABLE IF NOT EXISTS ss6_breakdown (
  id text PRIMARY KEY, cn text, model text, problem text, created_by text,
  nama_pelapor text, nrp_pelapor text, dept_pelapor text, category text,
  hm_bd numeric(16,2), hm_rfu numeric(16,2), hm_used numeric(16,2), downtime numeric(16,2),
  wo text, status integer, status_text text,
  breakdown_date timestamp NOT NULL, rfu_date timestamp, lokasi text,
  ditarik_pada timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ss6_breakdown_tanggal ON ss6_breakdown (breakdown_date);
CREATE INDEX IF NOT EXISTS ss6_breakdown_cn ON ss6_breakdown (cn);
CREATE TABLE IF NOT EXISTS ss6_breakdown_sync (
  tanggal date PRIMARY KEY, jumlah integer NOT NULL DEFAULT 0,
  pada timestamptz NOT NULL DEFAULT now());
COMMIT;
