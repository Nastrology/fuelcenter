-- Pengisian Sarana (menu Input Sarana). Aman dijalankan berulang; server juga mencoba membuatnya sendiri.
-- sumber: SAP = MB51 dari sheet MONITORING SARANA, DB = sheet DATABASE, WEB = input di web, RESET = KM di-reset admin.
-- Baris WEB terhubung ke antrean Belum Terkirim (bbm_review) lewat client_id; KM, liter dan status terbaru dibaca dari sana.
CREATE TABLE IF NOT EXISTS sarana_log (
  id bigserial PRIMARY KEY,
  sumber text NOT NULL CHECK (sumber IN ('SAP','DB','WEB','RESET')),
  unit text NOT NULL, tanggal date NOT NULL, shift smallint,
  km integer, qty numeric(10,2), ref text,
  rek numeric(10,2), alasan text, ft text, client_id text UNIQUE,
  oleh text, waktu timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sarana_log_unit ON sarana_log (unit, sumber, id);
