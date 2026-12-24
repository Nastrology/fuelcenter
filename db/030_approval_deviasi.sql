-- Approval deviasi penerimaan: status pengajuan ke GL terpilih saat analisa merah.
-- MENUNGGU = menunggu GL terpilih, APPROVED / DITOLAK = keputusan GL itu.
ALTER TABLE receivings ADD COLUMN IF NOT EXISTS approval_status text;
ALTER TABLE receivings ADD COLUMN IF NOT EXISTS approval_by text;
ALTER TABLE receivings ADD COLUMN IF NOT EXISTS approval_at timestamptz;

-- Baris lama yang sudah memilih GL (analisa merah) dianggap masih menunggu approval.
UPDATE receivings SET approval_status = 'MENUNGGU'
WHERE deleted_at IS NULL AND approval_gl IS NOT NULL AND approval_gl <> '' AND approval_status IS NULL;
