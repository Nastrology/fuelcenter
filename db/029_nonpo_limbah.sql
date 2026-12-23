-- 029 Non-PO PEMBUANGAN LIMBAH BIOSOLAR (2026-12-23): jenis LIMBAH, dari FS/FT,
-- ke NULL, qty manual mengurangi stok Dari saja. Idempotent.
ALTER TABLE non_po_movements ALTER COLUMN ke DROP NOT NULL;
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'non_po_movements'::regclass AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%jenis%' OR pg_get_constraintdef(oid) ILIKE '%sumber%'
        OR pg_get_constraintdef(oid) ILIKE '%no_dokumen%' OR pg_get_constraintdef(oid) ILIKE '%dari%')
  LOOP
    EXECUTE format('ALTER TABLE non_po_movements DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE non_po_movements
  ADD CONSTRAINT non_po_jenis_chk CHECK (jenis IN ('TRANSFER','PASOK','LIMBAH')),
  ADD CONSTRAINT non_po_dari_ke_chk CHECK (dari IS NULL OR ke IS NULL OR dari <> ke),
  ADD CONSTRAINT non_po_dari_chk CHECK (jenis = 'PASOK' OR dari IS NOT NULL),
  ADD CONSTRAINT non_po_ke_chk CHECK (jenis = 'LIMBAH' OR ke IS NOT NULL),
  ADD CONSTRAINT non_po_limbah_chk CHECK (jenis <> 'LIMBAH' OR (ke IS NULL AND sumber IS NULL AND unit_sumber IS NULL AND jalur IS NULL)),
  ADD CONSTRAINT non_po_pasok_sumber_chk CHECK (jenis <> 'PASOK' OR sumber IN ('BIB','UNIT')),
  ADD CONSTRAINT non_po_pasok_unit_chk CHECK (jenis <> 'PASOK' OR (sumber = 'BIB' AND unit_sumber IS NULL) OR (sumber = 'UNIT' AND unit_sumber IS NOT NULL)),
  ADD CONSTRAINT non_po_pasok_ba_chk CHECK (jenis <> 'PASOK' OR (no_dokumen IS NOT NULL AND no_dokumen <> '')),
  ADD CONSTRAINT non_po_sumber_chk CHECK (jenis = 'PASOK' OR sumber IS NULL);
