-- 026 Form Rekapan Refueling (2026-12-23): nomor + alur approve. Idempotent.
CREATE TABLE IF NOT EXISTS rekapan_forms (
  id text PRIMARY KEY, no int NOT NULL, ft text NOT NULL, tanggal date NOT NULL, shift int NOT NULL,
  gl text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'MENUNGGU CHECK',
  created_by text, created_at timestamptz DEFAULT now(),
  checked_by text, checked_at timestamptz, approved_by text, approved_at timestamptz,
  hist jsonb NOT NULL DEFAULT '[]'::jsonb, UNIQUE (ft, tanggal, shift));
