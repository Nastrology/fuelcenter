-- 019 Dashboard Penerimaan (2026-12-11): index tanggal untuk agregasi laporan penerimaan.
-- Aditif dan idempotent; partial index hanya baris aktif (deleted_at IS NULL).
CREATE INDEX IF NOT EXISTS receivings_tanggal_idx
  ON receivings (tanggal)
  WHERE deleted_at IS NULL;
