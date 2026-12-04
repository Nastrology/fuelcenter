-- Field app sync: a note column for events that were applied with a remark, and an index for the admin's problem list.
ALTER TABLE sync_events ADD COLUMN IF NOT EXISTS catatan text;
CREATE INDEX IF NOT EXISTS sync_events_diterima ON sync_events (diterima DESC);
