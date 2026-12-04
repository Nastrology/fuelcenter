-- Presisi/dashboard port: master ordering (as in the old UNIT STANDAR sheet), upload staging, batch status.
ALTER TABLE units ADD COLUMN IF NOT EXISTS seq bigserial;
ALTER TABLE unit_aliases ADD COLUMN IF NOT EXISTS seq bigserial;
ALTER TABLE upload_batches ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'DONE';
CREATE TABLE IF NOT EXISTS upload_staging (
  batch_id uuid NOT NULL REFERENCES upload_batches(id) ON DELETE CASCADE,
  seq int NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (batch_id, seq)
);
CREATE INDEX IF NOT EXISTS sap_doc_date_unit ON sap_movements (doc_date, unit_id);
CREATE INDEX IF NOT EXISTS ss6_unit_raw ON ss6_transactions (unit_raw);
CREATE INDEX IF NOT EXISTS sap_unit_raw ON sap_movements (unit_raw);
