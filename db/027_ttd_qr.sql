-- QR tanda tangan semua approval: token acak per tanda tangan, halaman verifikasi publik 5 baris.
CREATE TABLE IF NOT EXISTS ttd_qr (
  token text PRIMARY KEY, kunci text UNIQUE NOT NULL, no text NOT NULL, perihal text NOT NULL,
  nama text NOT NULL, jabatan text NOT NULL DEFAULT '', waktu text NOT NULL,
  created_at timestamptz DEFAULT now());
