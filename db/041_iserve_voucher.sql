-- 041 Voucher BIB: simpan export iServe Fuel Transaction ke database (1 Jan 2027).
-- Tarik ulang timpa per nomor voucher (ON CONFLICT), buka menu baca tabel ini.
-- Hanya tabel baru, data menu lain tidak diubah. Idempotent.
BEGIN;
CREATE TABLE IF NOT EXISTS iserve_voucher (
  nomor text PRIMARY KEY, tanggal date NOT NULL, jam text, station text, fuel_type text, tipe text,
  liter numeric(14,3) NOT NULL DEFAULT 0, harga numeric(14,2) NOT NULL DEFAULT 0, nominal numeric(16,2) NOT NULL DEFAULT 0,
  no_lambung text, nama_unit text, odometer numeric(16,2), pic_spbu text, pic_bib text,
  keterangan text, manager text, jenis_unit text, ditarik_pada timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS iserve_voucher_tanggal ON iserve_voucher (tanggal);
CREATE TABLE IF NOT EXISTS iserve_voucher_sync (
  dari date NOT NULL, sampai date NOT NULL, jumlah integer NOT NULL DEFAULT 0,
  pada timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (dari, sampai));
COMMIT;
