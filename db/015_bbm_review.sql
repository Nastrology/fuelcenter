-- BBM review queue (015): when APP_CFG.tahanBBM is on, /sync refuel-family events are held
-- here for admin review in the Google Sheet (tab INPUT TAHAN) instead of refuel_mirror.
-- Approve happens in the sheet (FUEL menu -> SS6 API); the Apps Script POSTs back to
-- /api/review/bbm/done with REVIEW_KEY, which marks the row TERKIRIM/DITOLAK here.
CREATE TABLE IF NOT EXISTS bbm_review (
  id serial PRIMARY KEY,
  client_id text NOT NULL UNIQUE,
  tipe text NOT NULL,
  record jsonb NOT NULL,
  nrp text, ft text, cn text, lokasi text,
  hm numeric, volume numeric,
  tanggal date, shift int,
  waktu_isi timestamptz,
  status text NOT NULL DEFAULT 'MENUNGGU',
  sheet_sent boolean NOT NULL DEFAULT false,
  sheet_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
