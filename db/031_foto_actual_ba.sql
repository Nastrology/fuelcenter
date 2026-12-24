-- 031 Foto Actual BA penerimaan (2026-12-24): slot 3 di receiving_photos
-- (slot 1 = foto flow, slot 2 = foto sample solar, slot 3 = foto actual BA). Idempotent.
CREATE TABLE IF NOT EXISTS receiving_photos (
  receiving_id uuid NOT NULL REFERENCES receivings(id) ON DELETE CASCADE,
  slot smallint NOT NULL CHECK (slot IN (1, 2, 3)),
  foto_path text NOT NULL,
  PRIMARY KEY (receiving_id, slot)
);
DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'receiving_photos'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%slot%'
  LOOP
    EXECUTE format('ALTER TABLE receiving_photos DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE receiving_photos ADD CONSTRAINT receiving_photos_slot_check CHECK (slot IN (1, 2, 3));
