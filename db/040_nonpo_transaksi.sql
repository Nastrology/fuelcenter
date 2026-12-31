-- 040 Non-PO "Form Transaksi" (31 Des 2026): enam jenis di satu form, approve GL, BA otomatis setelah approve.
-- Nomor 040 sengaja loncat: 037-039 bisa sudah dipakai di server (Stock BIB, Flowmeter FT) dan belum ada di repo.
-- Hanya menambah kolom dan melonggarkan CHECK. Baris lama tidak diubah (kategori tetap NULL). Idempotent.
--
-- jenis = pengaruh stok (dibaca ledger dan laporan), kategori = pilihan Jenis di form:
--   TRANSFER dari -> ke | PASOK hanya menambah ke | LIMBAH / KELUAR hanya mengurangi dari | CATATAN tanpa pengaruh stok
BEGIN;
ALTER TABLE non_po_movements
  ADD COLUMN IF NOT EXISTS kategori text,
  ADD COLUMN IF NOT EXISTS kategori_bib text,
  ADD COLUMN IF NOT EXISTS detail jsonb,
  ADD COLUMN IF NOT EXISTS flow_ft text,
  ADD COLUMN IF NOT EXISTS flow_ft_awal numeric(14,2),
  ADD COLUMN IF NOT EXISTS flow_ft_akhir numeric(14,2),
  ADD COLUMN IF NOT EXISTS no_ba text,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

ALTER TABLE non_po_movements
  DROP CONSTRAINT IF EXISTS non_po_jenis_chk,
  DROP CONSTRAINT IF EXISTS non_po_dari_chk,
  DROP CONSTRAINT IF EXISTS non_po_ke_chk,
  DROP CONSTRAINT IF EXISTS non_po_pasok_ba_chk,
  DROP CONSTRAINT IF EXISTS non_po_kategori_chk,
  DROP CONSTRAINT IF EXISTS non_po_kategori_bib_chk,
  DROP CONSTRAINT IF EXISTS non_po_approve_chk;
ALTER TABLE non_po_movements
  ADD CONSTRAINT non_po_jenis_chk CHECK (jenis IN ('TRANSFER','PASOK','LIMBAH','KELUAR','CATATAN')),
  ADD CONSTRAINT non_po_dari_chk CHECK (jenis IN ('PASOK','CATATAN') OR dari IS NOT NULL),
  ADD CONSTRAINT non_po_ke_chk CHECK (jenis IN ('LIMBAH','KELUAR','CATATAN') OR ke IS NOT NULL),
  ADD CONSTRAINT non_po_pasok_ba_chk CHECK (jenis <> 'PASOK' OR kategori IS NOT NULL OR (no_dokumen IS NOT NULL AND no_dokumen <> '')),
  ADD CONSTRAINT non_po_kategori_chk CHECK (kategori IS NULL OR kategori IN ('PENERIMAAN','TRANSFER','KURAS','IBC','SESUAI','LIMBAH')),
  ADD CONSTRAINT non_po_kategori_bib_chk CHECK (kategori_bib IS NULL OR kategori_bib IN ('GA','ENVIRO','ASI','HBSM')),
  ADD CONSTRAINT non_po_approve_chk CHECK (approved_at IS NULL OR (approved_by IS NOT NULL AND no_ba IS NOT NULL));

ALTER TABLE non_po_photos DROP CONSTRAINT IF EXISTS non_po_photos_slot_check;
ALTER TABLE non_po_photos ADD CONSTRAINT non_po_photos_slot_check CHECK (slot IN (1,2,3));

CREATE UNIQUE INDEX IF NOT EXISTS non_po_no_ba ON non_po_movements (no_ba) WHERE no_ba IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS non_po_flow_ft ON non_po_movements (flow_ft, tanggal) WHERE flow_ft IS NOT NULL AND deleted_at IS NULL;
COMMIT;
