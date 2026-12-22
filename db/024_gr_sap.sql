-- 024 Validasi GR SAP (2026-12-23): baris GR/cancel dari upload SAP Penerimaan. Idempotent.
CREATE TABLE IF NOT EXISTS gr_sap (
  md text NOT NULL, item text NOT NULL DEFAULT '1', tanggal date, no_po text, storage text,
  qty numeric, amount numeric, movement text, material text, teks text,
  PRIMARY KEY (md, item));
