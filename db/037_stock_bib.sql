-- Stock BIB (menu Stock BIB): stok solar per kategori GA, ENVIRO, ASI, HBSM.
-- Impor historis 2025-2026 dari BIBWOOO.xlsx; penerimaan HBSM historis turunan pemakaian POMPA/A2B HBSM.
-- Aman dijalankan berulang. Hanya aditif, tidak mengubah tabel lama.
CREATE TABLE IF NOT EXISTS stock_bib_movements (
  id bigserial PRIMARY KEY,
  kategori text NOT NULL CHECK (kategori IN ('GA','ENVIRO','ASI','HBSM')),
  jenis text NOT NULL CHECK (jenis IN ('terima','pakai')),
  tanggal date,
  tahun smallint NOT NULL,
  bulan smallint NOT NULL CHECK (bulan BETWEEN 1 AND 12),
  periode text,
  periode_teks text,
  ft text,
  pengembalian_ke text,
  mat_doc text,
  qty numeric(14,2) NOT NULL DEFAULT 0,
  keterangan text,
  sumber text,
  import_key text UNIQUE,
  oleh text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS stock_bib_kat ON stock_bib_movements (kategori, tahun, bulan) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS stock_bib_matdoc ON stock_bib_movements (kategori, jenis, mat_doc)
  WHERE mat_doc IS NOT NULL AND deleted_at IS NULL;
INSERT INTO settings (key, value) VALUES ('STOCK_BIB_CFG', '{"stokAwal":{"GA":33199,"ENVIRO":0,"ASI":0,"HBSM":0}}'::jsonb)
  ON CONFLICT (key) DO NOTHING;
