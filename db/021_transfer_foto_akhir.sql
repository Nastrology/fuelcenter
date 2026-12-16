-- 021 Foto flowmeter akhir pada transfer (2026-12-16): path relatif (di bawah PHOTO_DIR) foto flowmeter akhir
-- satu transfer. Diisi oleh aplikasi lapangan lewat /sync (event transfer dengan foto) atau oleh web
-- (POST /api/transfer-photo/:id). Idempotent.
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS foto_akhir text;
