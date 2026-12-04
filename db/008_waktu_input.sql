-- The moment a transfer was really entered (phone clock for the field app, server clock for the web). created_at stays "when stored".
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS waktu_input timestamptz;
