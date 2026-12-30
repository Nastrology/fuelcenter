-- Riwayat sensor tangki dari InTank (level, suhu, volume), ditarik otomatis oleh api/src/intank.js.
-- Hanya pembanding: tidak dipakai menghitung stok, sounding, closing, coverage, atau plan order.
CREATE TABLE IF NOT EXISTS tank_sensor (
  kode      text        NOT NULL,
  waktu     timestamptz NOT NULL,
  level_mm  numeric(9,2),
  suhu      numeric(6,2),
  volume    numeric(12,2),
  persen    numeric(6,2),
  com_ok    boolean     NOT NULL DEFAULT true,
  dibuat    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kode, waktu)
);
