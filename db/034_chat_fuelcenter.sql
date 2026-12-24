-- Chat FuelCenter (2026-12-25): pesan antar admin/GL/FT login/penerimaan.
-- Presence online tidak disimpan (heartbeat polling di memori api).
CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES users(id),
  recipient_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  sender_ft text,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','apk')),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS chat_messages_pair_idx
  ON chat_messages (sender_id, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_messages_unread_idx
  ON chat_messages (recipient_id, read_at) WHERE read_at IS NULL;
