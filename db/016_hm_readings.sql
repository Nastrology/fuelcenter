-- HM readings (016): snapshot Hour Meter per unit per day, uploaded from UPLOAD DATA BASE (menu HOUR METER).
-- One HM per unit per day: UNIQUE (unit_raw, tanggal), re-upload updates (last wins).
-- unit_id NULL = unit not in the master list yet (same pattern as SS6/SAP); resolved on upload / master change / rebuild.
-- unit_raw is stored normalised (upper case, single spaces) by the upload route before the upsert.
CREATE TABLE IF NOT EXISTS hm_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_raw text NOT NULL,
  unit_id uuid REFERENCES units(id),
  tanggal date NOT NULL,
  hm numeric(12,1) NOT NULL CHECK (hm >= 0),
  sumber text CHECK (sumber IS NULL OR sumber IN ('MANUAL', 'LAPANGAN')),
  fuel_truck text,
  lokasi text,
  uploaded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (unit_raw, tanggal)
);
CREATE INDEX IF NOT EXISTS hm_readings_tanggal_unit_idx ON hm_readings (tanggal, unit_id);
