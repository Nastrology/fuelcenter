-- Form Refueling: operator + fuelman pendamping opsional, sounding closing; QR dokumen sah menampilkan keduanya.
ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS operator text DEFAULT '';
ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS fuelman_pendamping text DEFAULT '';
ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS sounding_closing numeric;
ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS sounding_qty numeric;
ALTER TABLE ttd_qr ADD COLUMN IF NOT EXISTS operator text;
ALTER TABLE ttd_qr ADD COLUMN IF NOT EXISTS fuelman_pendamping text;
