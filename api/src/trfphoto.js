// Photo of the flowmeter akhir on a transfer (web Form Transfer). The field app sends the same photo with its transfer event (/sync).
// Files live under PHOTO_DIR/transfer/yyyy/mm/<id>-akhir.jpg; the path is kept in transfers.foto_akhir (db/021).
import { Router } from "express";
import path from "node:path";
import { makassarToday } from "./util.js";
import { keyAdd } from "./ledger.js";
import { photoStore } from "./filestore.js";
import { canonFt } from "./ftalias.js";
import { fieldReceiver } from "./receiving.js";
const store = photoStore();   // local disk (PHOTO_DIR) or Supabase Storage (filestore.js)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (res, code, msg) => res.status(code).json({ error: msg });

export function trfPhotoRouter({ pool, auth, wrap }) {
  const r = Router();
  r.use(auth());
  r.use((req, res, next) => (req.user && req.user.mode === "RECEIVING" && !fieldReceiver(req.user) ? bad(res, 403, "Mode ini tidak boleh membuka foto flowmeter transfer.") : next()));

  r.post("/:id", wrap(async (req, res) => {
    if (!UUID.test(req.params.id)) return bad(res, 400, "ID tidak valid.");
    if (!["ADMIN", "SCM", "GL", "FUELMAN"].includes(req.user.role)) return bad(res, 403, "Akun ini hanya bisa melihat data (tidak bisa mengunggah foto).");   // VIEWER: read-only
    const buf = Buffer.from(String((req.body && req.body.image) || "").replace(/^data:image\/\w+;base64,/, ""), "base64");
    if (buf.length < 100) return bad(res, 400, "Foto rusak (terlalu kecil).");
    if (buf.length > 6 * 1024 * 1024) return bad(res, 413, "Foto terlalu besar (maks 6 MB).");
    if (!(buf[0] === 0xff && buf[1] === 0xd8)) return bad(res, 400, "Foto harus JPEG.");
    const row = (await pool.query("SELECT tanggal::text AS t, ke, created_by FROM transfers WHERE id=$1 AND deleted_at IS NULL", [req.params.id])).rows[0];
    if (!row) return bad(res, 404, "Transfer tidak ditemukan.");
    if (req.user.mode === "TRANSFER") {   // same rules as saving a transfer in Transfer mode (fuel.js / transfer.js)
      if (!req.user.ft) return bad(res, 400, "Pilih FT dulu (tombol Ganti FT di pojok kanan atas).");
      if (canonFt(row.ke) !== canonFt(req.user.ft)) return bad(res, 403, `Mode Transfer hanya bisa mengunggah foto transfer ke FT ${req.user.ft} (FT yang dipilih saat login).`);
      const today = makassarToday();
      if (row.t !== today && row.t !== keyAdd(today, -1)) return bad(res, 403, "Mode Transfer hanya bisa mengunggah foto untuk data hari ini atau kemarin.");
      if (row.created_by && row.created_by !== req.user.id) return bad(res, 403, "Data ini diinput oleh user lain; hanya bisa diubah olehnya atau lewat Mode General.");
    }
    if (fieldReceiver(req.user)) {   // sama dengan aturan simpan transfer di web Receiving (fuel.js)
      const today = makassarToday();
      if (row.t !== today && row.t !== keyAdd(today, -1)) return bad(res, 403, "Mode Receiving hanya bisa mengunggah foto untuk data hari ini atau kemarin.");
      if (row.created_by !== req.user.id) return bad(res, 403, "Data ini diinput oleh user lain; hanya bisa diubah olehnya atau lewat Mode General.");
    }
    const rel = path.join("transfer", row.t.slice(0, 4), row.t.slice(5, 7), `${req.params.id}-akhir.jpg`);
    await store.put(rel, buf, { contentType: "image/jpeg" });
    await pool.query("UPDATE transfers SET foto_akhir=$2 WHERE id=$1", [req.params.id, rel]);
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'foto','transfers',$2,$3)",
      [req.user.id, req.params.id, { slot: "akhir", path: rel, bytes: buf.length, ke: row.ke, tanggal: row.t }]);
    res.json({ ok: true });
  }));

  r.get("/:id", wrap(async (req, res, next) => {
    if (!UUID.test(req.params.id)) return bad(res, 400, "ID tidak valid.");
    const row = (await pool.query("SELECT foto_akhir AS f, created_by FROM transfers WHERE id=$1 AND deleted_at IS NULL", [req.params.id])).rows[0];
    if (!row || !row.f) return bad(res, 404, "Belum ada foto.");
    if (fieldReceiver(req.user) && row.created_by !== req.user.id) return bad(res, 403, "Foto transfer user lain tidak bisa dibuka di Mode Receiving.");
    res.set("Cache-Control", "private, max-age=300").type(/\.png$/i.test(row.f) ? "image/png" : "image/jpeg");
    store.send(res, row.f, () => bad(res, 404, "File foto tidak ada."), next);
  }));
  return r;
}
