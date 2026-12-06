-- HM readings (017): rebuild from snapshot (one HM per unit per day) to awal+akhir per work segment.
-- The real source file (SS6_HM_DATA, 1.086 rows, all 05-12-2026) has HM Start + HM Stop per unit/shift/operator
-- segment; the snapshot column `hm` cannot hold it. Table is EMPTY (0 rows), so the column swap loses no data.
-- SUMBER is not in the file (stays nullable, NULL when absent); fuel_truck/lokasi columns stay but are unused.
-- Applied manually with psql (db/ is only auto-run on first DB init).
ALTER TABLE hm_readings DROP COLUMN IF EXISTS hm;
ALTER TABLE hm_readings ADD COLUMN IF NOT EXISTS hm_awal numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE hm_readings ADD COLUMN IF NOT EXISTS hm_akhir numeric(12,2);
ALTER TABLE hm_readings ADD COLUMN IF NOT EXISTS shift text;
ALTER TABLE hm_readings ADD COLUMN IF NOT EXISTS nrp text;
ALTER TABLE hm_readings ADD COLUMN IF NOT EXISTS nama text;
ALTER TABLE hm_readings ADD COLUMN IF NOT EXISTS dept text;
ALTER TABLE hm_readings ADD COLUMN IF NOT EXISTS activity text;
ALTER TABLE hm_readings ALTER COLUMN hm_awal DROP DEFAULT;
-- hm_akhir NULL = segment still open (18 rows in the source file); never below hm_awal.
ALTER TABLE hm_readings DROP CONSTRAINT IF EXISTS hm_readings_hm_akhir_check;
ALTER TABLE hm_readings ADD CONSTRAINT hm_readings_hm_akhir_check CHECK (hm_akhir IS NULL OR hm_akhir >= hm_awal);
ALTER TABLE hm_readings DROP CONSTRAINT IF EXISTS hm_readings_hm_awal_check;
ALTER TABLE hm_readings ADD CONSTRAINT hm_readings_hm_awal_check CHECK (hm_awal >= 0);
-- Drop the old snapshot key, add the segment key: the same unit + date + shift + NRP + HM Start recorded twice
-- (open then closed, closed then open, or twice closed with different stops — file order is not chronological,
-- so an empty HM Stop must never erase a known stop; see dedupHmRows + the hm_akhir upsert rule) is ONE segment.
ALTER TABLE hm_readings DROP CONSTRAINT IF EXISTS hm_readings_unit_raw_tanggal_key;
ALTER TABLE hm_readings DROP CONSTRAINT IF EXISTS hm_readings_unit_raw_tanggal_shift_nrp_hm_awal_key;
ALTER TABLE hm_readings ADD CONSTRAINT hm_readings_unit_raw_tanggal_shift_nrp_hm_awal_key UNIQUE (unit_raw, tanggal, shift, nrp, hm_awal);
