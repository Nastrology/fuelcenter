-- 018 Non-PO movements (menu NON-PO, 2026-12-07): transfer antar storage + pasok tanpa PO.
-- Jenis TRANSFER: dari/ke storage. Jenis PASOK: ke maintank/FT, sumber BIB (luar) atau UNIT (pengurasan dari unit tertentu).
-- Foto opsional di non_po_photos (slot 1-2, pola receiving_photos). Idempotent.
CREATE TABLE IF NOT EXISTS non_po_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal date NOT NULL, shift smallint NOT NULL CHECK (shift IN (1,2)),
  jenis text NOT NULL CHECK (jenis IN ('TRANSFER','PASOK')),
  dari text REFERENCES storages(kode),
  ke text NOT NULL REFERENCES storages(kode),
  jalur text REFERENCES jalur(kode),
  flow_awal numeric(14,2), flow_akhir numeric(14,2),
  qty numeric(14,2) NOT NULL CHECK (qty > 0),
  no_dokumen text, sumber text CHECK (sumber IN ('BIB','UNIT')),
  unit_sumber text, alasan text NOT NULL CHECK (alasan <> ''), keterangan text,
  flow_prev numeric(14,2), rev_alasan text, rev_gl text,
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id), updated_at timestamptz, deleted_at timestamptz,
  CHECK (dari IS NULL OR dari <> ke),
  CHECK (flow_akhir IS NULL OR flow_awal IS NULL OR flow_akhir >= flow_awal),
  CHECK (jalur IS NULL OR (flow_awal IS NOT NULL AND flow_akhir IS NOT NULL)),
  CHECK (jenis = 'TRANSFER' OR sumber IS NOT NULL),
  CHECK (jenis = 'TRANSFER' OR (sumber = 'BIB' AND unit_sumber IS NULL) OR (sumber = 'UNIT' AND unit_sumber IS NOT NULL)),
  CHECK (jenis = 'TRANSFER' OR (no_dokumen IS NOT NULL AND no_dokumen <> '')),
  CHECK (jenis = 'PASOK' OR dari IS NOT NULL),
  CHECK (jenis = 'PASOK' OR sumber IS NULL)
);
CREATE TABLE IF NOT EXISTS non_po_photos (
  non_po_id uuid NOT NULL REFERENCES non_po_movements(id) ON DELETE CASCADE,
  slot smallint NOT NULL CHECK (slot IN (1, 2)),
  foto_path text NOT NULL,
  PRIMARY KEY (non_po_id, slot)
);
CREATE INDEX IF NOT EXISTS non_po_tanggal ON non_po_movements (tanggal, shift);
