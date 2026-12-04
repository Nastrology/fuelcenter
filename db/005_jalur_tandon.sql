-- Admin-managed jalur (pipelines) and tandon (maintank storages).
-- jalur: display order, which forms may use it (transfer / bongkar = receiving), free note. tandon_default already existed.
ALTER TABLE jalur
  ADD COLUMN IF NOT EXISTS urut int,
  ADD COLUMN IF NOT EXISTS transfer boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS bongkar boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS keterangan text;
-- the seven jalur the old page had hard-coded: transfer on all of them, bongkar only on 5-7
INSERT INTO jalur (kode, nama, aktif, urut, transfer, bongkar)
SELECT 'Jalur ' || n, 'Jalur ' || n, true, n, true, n >= 5 FROM generate_series(1, 7) n
ON CONFLICT (kode) DO UPDATE SET urut = COALESCE(jalur.urut, EXCLUDED.urut), bongkar = CASE WHEN jalur.urut IS NULL THEN EXCLUDED.bongkar ELSE jalur.bongkar END;
