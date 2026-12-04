-- FuelCenter schema v1 (PostgreSQL 16). Derived from the audit plan, 2026-11-16.
-- NOT yet validated against a live Postgres; DAILY REPORT FUEL columns are from code, not real data.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ===== Master & access =====
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nrp text NOT NULL UNIQUE,
  nama text NOT NULL,
  jabatan text,
  role text NOT NULL DEFAULT 'VIEWER' CHECK (role IN ('ADMIN','GL','FUELMAN','SCM','VIEWER')),
  mode text NOT NULL DEFAULT 'GENERAL' CHECK (mode IN ('GENERAL','TRANSFER','RECEIVING')),
  password_hash text NOT NULL,
  aktif boolean NOT NULL DEFAULT true,
  wajib_ganti_password boolean NOT NULL DEFAULT true,
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode_hp text NOT NULL UNIQUE,
  user_id uuid REFERENCES users(id),
  token_hash text,
  is_jembatan boolean NOT NULL DEFAULT false,
  revoked_at timestamptz,
  terakhir_aktif timestamptz
);

CREATE TABLE storages (
  kode text PRIMARY KEY,
  jenis text NOT NULL CHECK (jenis IN ('MAINTANK','FS10','FT')),
  keterangan text,
  aktif boolean NOT NULL DEFAULT true,
  urut int,
  kode_tera text
);

CREATE TABLE units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode_standar text NOT NULL UNIQUE,
  jenis text, owner text, tipe text
);

CREATE TABLE unit_aliases (
  alias text PRIMARY KEY,
  unit_id uuid NOT NULL REFERENCES units(id),
  catatan text
);

CREATE TABLE transport_trucks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no_lambung text, unit text,
  nopol text NOT NULL UNIQUE,          -- stored without spaces
  t2_depan numeric, t2_belakang numeric,
  kepekaan_depan numeric, kepekaan_belakang numeric,
  tgl_kalibrasi date, masa_valid date
);

CREATE TABLE purchase_orders (
  no_po text PRIMARY KEY, supplier text, keterangan text
);

CREATE TABLE jalur (
  kode text PRIMARY KEY, nama text, tandon_default text, aktif boolean NOT NULL DEFAULT true
);

CREATE TABLE tera_points (
  kode_tera text NOT NULL, dip_cm numeric(8,2) NOT NULL, liter numeric(12,2) NOT NULL,
  PRIMARY KEY (kode_tera, dip_cm)
);

CREATE TABLE tera_coefficients (
  kode_tera text PRIMARY KEY, koefisien numeric NOT NULL
);

CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);

-- ===== Fuel transactions =====
CREATE TABLE receivings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal date NOT NULL, shift smallint CHECK (shift IN (1,2)),
  transportir text, driver text,
  truck_id uuid REFERENCES transport_trucks(id),
  no_dokumen text NOT NULL, no_po text REFERENCES purchase_orders(no_po),
  kapasitas numeric, tera_depan numeric, tera_belakang numeric,
  visual text, density numeric, temp numeric,
  jalur text REFERENCES jalur(kode), storage text REFERENCES storages(kode),
  jam_start time, jam_stop time, flow_awal numeric(14,2), flow_akhir numeric(14,2),
  keterangan text, approval_gl text, catatan_approval text,
  flow_prev numeric(14,2), rev_alasan text, rev_gl text,
  -- calibration copied at input time (old rows must not change when truck calibration changes)
  t2_depan numeric, t2_belakang numeric, kepekaan_depan numeric, kepekaan_belakang numeric,
  -- computed server-side
  selisih_depan numeric, selisih_belakang numeric, vol_tera numeric, qty_flow numeric,
  dev_actual numeric, dev_do numeric,
  source text NOT NULL DEFAULT 'WEB' CHECK (source IN ('WEB','APK')),
  client_id text UNIQUE, device_id uuid REFERENCES devices(id),
  lat numeric(9,6), lon numeric(9,6), akurasi_gps numeric(7,1),
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id), updated_at timestamptz, deleted_at timestamptz
);
CREATE UNIQUE INDEX receivings_no_dokumen ON receivings (no_dokumen) WHERE deleted_at IS NULL;

CREATE TABLE transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal date NOT NULL, shift smallint NOT NULL CHECK (shift IN (1,2)),
  pengisian smallint NOT NULL CHECK (pengisian IN (1,2)),
  dari text NOT NULL REFERENCES storages(kode), ke text NOT NULL REFERENCES storages(kode),
  jalur text REFERENCES jalur(kode),
  flow_awal numeric(14,2), flow_akhir numeric(14,2),
  snd_awal numeric(8,2), qty_awal numeric(12,2), snd_akhir numeric(8,2), qty_akhir numeric(12,2),
  keterangan text, approval_gl text, alasan_gl text,
  flow_prev numeric(14,2), rev_alasan text, rev_gl text,
  source text NOT NULL DEFAULT 'WEB' CHECK (source IN ('WEB','APK')),
  client_id text UNIQUE, device_id uuid REFERENCES devices(id),
  lat numeric(9,6), lon numeric(9,6), akurasi_gps numeric(7,1),
  created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id), updated_at timestamptz, deleted_at timestamptz,
  CHECK (dari <> ke),
  CHECK (flow_akhir IS NULL OR flow_awal IS NULL OR flow_akhir >= flow_awal)
);
CREATE UNIQUE INDEX transfers_kunci ON transfers (tanggal, dari, flow_awal)
  WHERE deleted_at IS NULL AND flow_awal IS NOT NULL;
CREATE INDEX transfers_tanggal ON transfers (tanggal, shift);

CREATE TABLE ft_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal date NOT NULL, shift smallint NOT NULL CHECK (shift IN (1,2)),
  pengisian smallint NOT NULL CHECK (pengisian IN (1,2)),
  ft text NOT NULL REFERENCES storages(kode),
  transfer_in numeric, flow_awal numeric(14,2), flow_akhir numeric(14,2),
  groundtest numeric, transfer_out numeric, sounding numeric, sounding_qty numeric,
  keterangan text,
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id), updated_at timestamptz, deleted_at timestamptz
);
CREATE UNIQUE INDEX ft_reports_kunci ON ft_reports (tanggal, shift, pengisian, ft) WHERE deleted_at IS NULL;

CREATE TABLE flowmeter_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id text NOT NULL UNIQUE,
  waktu timestamptz NOT NULL, ft text NOT NULL REFERENCES storages(kode),
  fm_akhir numeric(14,2) NOT NULL, keterangan text, foto_path text,
  ft_report_id uuid REFERENCES ft_reports(id), device_id uuid REFERENCES devices(id),
  lat numeric(9,6), lon numeric(9,6), akurasi_gps numeric(7,1),
  created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fs_soundings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal date NOT NULL, shift smallint NOT NULL, storage text NOT NULL REFERENCES storages(kode),
  sounding numeric, qty numeric, temp numeric, terima_lain numeric, keluar_lain numeric, keterangan text,
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id), updated_at timestamptz, deleted_at timestamptz
);
CREATE UNIQUE INDEX fs_soundings_kunci ON fs_soundings (tanggal, shift, storage) WHERE deleted_at IS NULL;

CREATE TABLE ft_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal date NOT NULL, shift smallint NOT NULL, ft text NOT NULL REFERENCES storages(kode), lokasi text,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ft_locations_kunci ON ft_locations (tanggal, shift, ft) WHERE deleted_at IS NULL;

CREATE TABLE stock_openings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage text NOT NULL REFERENCES storages(kode), tanggal date NOT NULL,
  sounding numeric, qty numeric, keterangan text, deleted_at timestamptz
);
CREATE UNIQUE INDEX stock_openings_kunci ON stock_openings (storage, tanggal) WHERE deleted_at IS NULL;

CREATE TABLE stock_ledger (
  storage text NOT NULL REFERENCES storages(kode), tanggal date NOT NULL,
  shift smallint NOT NULL, pengisian smallint NOT NULL,
  awal numeric, terima numeric, keluar numeric, akhir numeric, qty_sounding numeric, deviasi numeric,
  PRIMARY KEY (storage, tanggal, shift, pengisian)
);

-- ===== Presisi SS6 vs SAP =====
CREATE TABLE upload_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jenis text NOT NULL CHECK (jenis IN ('SS6','SAP')), nama_file text,
  jumlah_baris int, baru int, diperbarui int,
  user_id uuid REFERENCES users(id), waktu timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ss6_transactions (
  transaction_id text PRIMARY KEY,
  unit_raw text NOT NULL, unit_id uuid REFERENCES units(id),
  material text, tanggal date NOT NULL, shift smallint, jam time,
  volume numeric(12,2) NOT NULL, hm numeric(12,1),
  gas_station text NOT NULL, lokasi text, fuelman text, input_by text,
  dibuat_pada timestamptz, batch_id uuid REFERENCES upload_batches(id)
);
CREATE INDEX ss6_tanggal_unit ON ss6_transactions (tanggal, unit_id);
CREATE INDEX ss6_tanggal_ft ON ss6_transactions (tanggal, gas_station, shift);

CREATE TABLE sap_movements (
  material_document text NOT NULL, doc_item text NOT NULL,
  material text, plant text, sloc text, mvt_type text, posting_date date, qty numeric(14,3),
  uom text, amount numeric(16,2), header_text text, user_name text, order_no text,
  doc_date date, cost_center text, text text, reference text, time_of_entry time, entry_date date,
  unit_raw text, unit_id uuid REFERENCES units(id), batch_id uuid REFERENCES upload_batches(id),
  PRIMARY KEY (material_document, doc_item)
);
CREATE INDEX sap_posting_unit ON sap_movements (posting_date, unit_id);

CREATE TABLE refuel_mirror (
  client_id text PRIMARY KEY, waktu_isi timestamptz, nrp text, ft text, cn text, lokasi text,
  hm numeric, volume numeric, status text, cara_kirim text, lat numeric(9,6), lon numeric(9,6)
);

-- ===== Documents, logs, sync =====
CREATE TABLE ba_units (
  key text NOT NULL, urut int NOT NULL, owner text, kode_unit text, unit_id uuid REFERENCES units(id),
  PRIMARY KEY (key, urut)
);

CREATE TABLE ba_documents (
  nomor text PRIMARY KEY, key text, mode text, dari date, sampai date, rev int NOT NULL DEFAULT 0,
  isi jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE ba_edit_log (
  id bigserial PRIMARY KEY, ba_nomor text REFERENCES ba_documents(nomor), rev int, pengganti text,
  alasan text, gl text, user_id uuid REFERENCES users(id), waktu timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY, waktu timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id), aksi text NOT NULL, tabel text, record_id text, data jsonb
);

CREATE TABLE sync_events (
  eid text PRIMARY KEY, tipe text NOT NULL, device_id uuid REFERENCES devices(id),
  payload jsonb NOT NULL, diterima timestamptz NOT NULL DEFAULT now(), diproses timestamptz, error text
);
