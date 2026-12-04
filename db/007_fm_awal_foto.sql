-- Admin-set starting flowmeter per jalur (used when there is no transfer yet, or when the admin resets it after the last one),
-- and photo paths on the FT report slot (flowmeter awal / akhir).
ALTER TABLE jalur ADD COLUMN IF NOT EXISTS fm_awal numeric(14,2), ADD COLUMN IF NOT EXISTS fm_awal_at timestamptz;
ALTER TABLE ft_reports ADD COLUMN IF NOT EXISTS foto_awal text, ADD COLUMN IF NOT EXISTS foto_akhir text;
