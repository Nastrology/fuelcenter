// Data yang sudah dihapus admin di Belum Terkirim tidak boleh masuk lagi lewat id baru
// (kiriman ulang HP atau Input Admin) bila tanggal, FT, unit, dan volume sama.
// Volume asli tersimpan di audit_log (aksi HAPUS) karena baris hapus di refuel_mirror diberi volume 0.
// Mengembalikan client_id baris hapus yang cocok, atau null.
export async function sudahDihapusAdmin(db, { cn, ft, volume, tanggal }) {
  const unit = String(cn || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const vol = Number(volume);
  if (!unit || !ft || !(vol > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || ""))) return null;
  const r = await db.query(
    `SELECT m.client_id FROM refuel_mirror m
       JOIN LATERAL (SELECT a.data FROM audit_log a
                      WHERE a.tabel='belum_terkirim' AND a.aksi='HAPUS' AND a.record_id=m.client_id
                      ORDER BY a.id DESC LIMIT 1) a ON true
      WHERE upper(m.status)='DIHAPUS ADMIN'
        AND regexp_replace(upper(coalesce(m.cn,'')),'[^A-Z0-9]','','g')=$1
        AND upper(coalesce(m.ft,''))=upper($2)
        AND (m.waktu_isi AT TIME ZONE 'Asia/Makassar')::date = $3::date
        AND abs(coalesce((a.data->>'volume')::float, 0) - $4) < 0.01
      LIMIT 1`,
    [unit, String(ft), tanggal, vol]);
  return r.rows[0] ? r.rows[0].client_id : null;
}
