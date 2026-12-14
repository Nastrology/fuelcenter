-- 020 Upload transfer replace (2026-12-11): spreadsheet upload replaces by
-- tanggal + KE (FT) + total qty (flow_akhir-flow_awal) + flow_awal + flow_akhir.
-- That key can legitimately sit beside a row with the same old manual key
-- (tanggal+dari+jalur+flow_awal), so the old UNIQUE index cannot stay.
-- Manual form, Transfer mode, and field sync enforce the old duplicate key in
-- application code while holding the transfers advisory lock. Keep a plain
-- index with the same columns for those lookups. Idempotent.
BEGIN;

DROP INDEX IF EXISTS transfers_kunci;
CREATE INDEX IF NOT EXISTS transfers_kunci
  ON transfers (tanggal, dari, jalur, flow_awal)
  WHERE deleted_at IS NULL AND flow_awal IS NOT NULL;
CREATE INDEX IF NOT EXISTS transfers_upload_replace_idx
  ON transfers (tanggal, ke, flow_awal, flow_akhir)
  WHERE deleted_at IS NULL AND flow_awal IS NOT NULL AND flow_akhir IS NOT NULL;

COMMIT;
