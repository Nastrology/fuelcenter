-- Qty manual transfer FT ke FS tanpa flow (pengurasan/hydrotest).
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS qty numeric;
