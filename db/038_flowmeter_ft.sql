CREATE TABLE IF NOT EXISTS flowmeter_ft (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ft text NOT NULL, tanggal date NOT NULL, shift smallint NOT NULL CHECK (shift IN (1,2)),
  flow_awal numeric(14,2) NOT NULL, flow_akhir numeric(14,2) NOT NULL, qty numeric(14,2) NOT NULL,
  foto_awal text NOT NULL, foto_akhir text NOT NULL, input_by text, user_id uuid,
  client_id text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS flowmeter_ft_tgl ON flowmeter_ft (tanggal, ft, shift);
