-- Master Unit: AKTIF flag per unit (true = unit had an SS6 or SAP transaction in Nov-Dec 2026).
-- Seeded from transaction data; editable in the Master Unit form afterwards.
-- Applied manually with psql (db/ is only auto-run on first DB init).
ALTER TABLE units ADD COLUMN IF NOT EXISTS aktif boolean NOT NULL DEFAULT true;
