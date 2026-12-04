-- 010 Field-app sync hardening (sync.js). Idempotent; apply BEFORE restarting the API with the new sync.js
-- (sync.js writes sync_events.foto_path for rejected / unlinked photos).

-- M4: photo of an event that could not be applied (photos/rejected/yyyy/mm/...) or an FM-awal photo that did not land on a slot,
-- relative to PHOTO_DIR, so the admin can still see the evidence.
ALTER TABLE sync_events ADD COLUMN IF NOT EXISTS foto_path text;

-- H2: an FT report slot can never hold a flow akhir below its flow awal (negative qty flow inflates stock).
-- Checked 2026-11-20: ft_reports has 0 rows violating it (0 rows in total). NOT VALID first (no long lock), then VALIDATE.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ft_reports_flow_check' AND conrelid = 'ft_reports'::regclass) THEN
    ALTER TABLE ft_reports ADD CONSTRAINT ft_reports_flow_check
      CHECK (flow_akhir IS NULL OR flow_awal IS NULL OR flow_akhir >= flow_awal) NOT VALID;
  END IF;
END $$;
ALTER TABLE ft_reports VALIDATE CONSTRAINT ft_reports_flow_check;
