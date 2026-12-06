-- Master Unit: KATEGORI 1 and KATEGORI 2 per unit (from the MASTER UNIT workbook).
-- Applied manually with psql (db/ is only auto-run on first DB init).
ALTER TABLE units ADD COLUMN IF NOT EXISTS kategori1 text;
ALTER TABLE units ADD COLUMN IF NOT EXISTS kategori2 text;
