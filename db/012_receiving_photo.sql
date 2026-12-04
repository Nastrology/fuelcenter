-- 012 Receiving photos (field app). Idempotent.
-- Q2 (2026-12-04): penerimaan = 2 foto (slot 1 = flowmeter akhir, slot 2 = sample).
-- Foto hidup di tabel terpisah, bukan kolom receivings.foto_path.
CREATE TABLE IF NOT EXISTS receiving_photos (
  receiving_id uuid NOT NULL REFERENCES receivings(id) ON DELETE CASCADE,
  slot smallint NOT NULL CHECK (slot IN (1, 2)),
  foto_path text NOT NULL,
  PRIMARY KEY (receiving_id, slot)
);
