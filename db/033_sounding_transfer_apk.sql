-- Sounding transfer APK lama tidak masuk Daftar transfer: APK mengirim
-- tangkiTera berawalan FT (FT2545), master tanpa awalan (2545), server lama
-- membandingkan apa adanya sehingga sounding hanya jadi catatan keterangan.
-- Payload event masih tersimpan di sync_events: lengkapi baris transfer yang
-- sounding-nya kosong dari payload itu (idempotent, tidak menimpa yang terisi).
WITH src AS (
  SELECT t.id,
         CASE WHEN (e.payload->'record'->>'teraAwal')  ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN (e.payload->'record'->>'teraAwal')::numeric END AS sa,
         CASE WHEN (e.payload->'record'->>'teraAkhir') ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN (e.payload->'record'->>'teraAkhir')::numeric END AS sb,
         CASE WHEN (e.payload->'record'->>'teraAwalL')  ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN (e.payload->'record'->>'teraAwalL')::numeric END AS qa,
         CASE WHEN (e.payload->'record'->>'teraAkhirL') ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN (e.payload->'record'->>'teraAkhirL')::numeric END AS qb,
         COALESCE(NULLIF(s.kode_tera, ''),
                  CASE t.ke WHEN '5601' THEN '52505' WHEN '5602' THEN '2538' ELSE t.ke END) AS kode_tera
    FROM transfers t
    JOIN sync_events e
      ON e.tipe = 'transfer'
     AND e.payload->'record'->>'id' = t.client_id
     AND CASE WHEN upper(coalesce(e.payload->'record'->>'tangkiTera', '')) ~ '^FT[0-9]'
              THEN substring(upper(e.payload->'record'->>'tangkiTera') FROM 3)
              ELSE upper(coalesce(e.payload->'record'->>'tangkiTera', '')) END = upper(t.ke)
    LEFT JOIN storages s ON s.kode = t.ke
   WHERE t.deleted_at IS NULL
     AND (t.snd_awal IS NULL OR t.snd_akhir IS NULL)
)
UPDATE transfers t
   SET snd_awal  = COALESCE(t.snd_awal, src.sa),
       snd_akhir = COALESCE(t.snd_akhir, src.sb),
       qty_awal  = COALESCE(t.qty_awal, src.qa,
                     (SELECT round(p.liter) FROM tera_points p
                       LEFT JOIN tera_coefficients c ON c.kode_tera = src.kode_tera
                      WHERE p.kode_tera = src.kode_tera AND src.sa IS NOT NULL
                        AND p.dip_cm = floor((src.sa + coalesce(c.koefisien, 0)) * 10) / 10)),
       qty_akhir = COALESCE(t.qty_akhir, src.qb,
                     (SELECT round(p.liter) FROM tera_points p
                       LEFT JOIN tera_coefficients c ON c.kode_tera = src.kode_tera
                      WHERE p.kode_tera = src.kode_tera AND src.sb IS NOT NULL
                        AND p.dip_cm = floor((src.sb + coalesce(c.koefisien, 0)) * 10) / 10)),
       updated_at = now()
  FROM src
 WHERE t.id = src.id
   AND (src.sa IS NOT NULL OR src.sb IS NOT NULL);
