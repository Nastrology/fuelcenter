-- 022 Draft penerimaan (2026-12-18): isian form penerimaan yang belum lengkap, disimpan dulu di server.
-- Terpisah dari receivings, jadi draft TIDAK ikut total, stok, laporan, dashboard atau ekspor apa pun.
-- data = isian form apa adanya (kunci gaya sheet: TANGGAL, NOPOL, NO_DOKUMEN, ...). Saat penerimaan final tersimpan
-- dengan draft_id, draft ini dihapus dalam transaksi yang sama. Idempotent.
CREATE TABLE IF NOT EXISTS receiving_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES users(id),
  updated_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receiving_drafts_created_by_idx ON receiving_drafts (created_by);
