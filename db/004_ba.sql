-- Berita acara (BA): columns the old BA_UNIT / BA_DOC / LOG_BA sheets had and the first schema lacked.
ALTER TABLE ba_units ADD COLUMN IF NOT EXISTS std text, ADD COLUMN IF NOT EXISTS jenis text;
ALTER TABLE ba_documents
  ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_by text;
CREATE UNIQUE INDEX IF NOT EXISTS ba_documents_id ON ba_documents (id);
CREATE INDEX IF NOT EXISTS ba_documents_key ON ba_documents (key, created_at DESC);
ALTER TABLE ba_edit_log ADD COLUMN IF NOT EXISTS user_name text;
-- print counter per (type, date range): the number printed on the BA ("cetak ke-n")
CREATE TABLE IF NOT EXISTS ba_print_log (
  key text PRIMARY KEY, jenis text, dari text, sampai text,
  jumlah_cetak int NOT NULL DEFAULT 0, terakhir timestamptz, terakhir_oleh text
);
