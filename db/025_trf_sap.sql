-- 025 Transfer SAP (2026-12-23): baris transfer/cancel dari upload SAP Transfer. Idempotent.
CREATE TABLE IF NOT EXISTS trf_sap (
  md text NOT NULL, item text NOT NULL DEFAULT '1', tanggal date, storage text,
  qty numeric, movement text, material text, fm text, shift text, teks text,
  PRIMARY KEY (md, item));
