// Photos of the flowmeter on the web Fuel Truck Report: one for flow awal, one for flow akhir, per pengisian slot.
// Files live under PHOTO_DIR/ft/yyyy/mm/<id>-<slot>.jpg; the path is kept in ft_reports.foto_awal / foto_akhir.
import { Router } from "express";
import path from "node:path";
import fsp from "node:fs/promises";
import { makassarToday } from "./util.js";
import { keyAdd } from "./ledger.js";
const PHOTO_DIR = process.env.PHOTO_DIR || "/data/photos";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COL = { awal: "foto_awal", akhir: "foto_akhir" };
const bad = (res, code, msg) => res.status(code).json({ error: msg });

export function ftPhotoRouter({ pool, auth, wrap }) {
  const r = Router();
  r.use(auth());
  r.use((req, res, next) => (req.user && req.user.mode === "RECEIVING" ? bad(res, 403, "Mode ini tidak boleh mengunggah foto flowmeter.") : next()));

  // which of these reports already have photos: ?ids=a,b -> { id: { awal, akhir } }
  r.get("/status", wrap(async (req, res) => {
    const ids = String(req.query.ids || "").split(",").filter((x) => UUID.test(x)).slice(0, 10);
    const rows = ids.length ? (await pool.query("SELECT id, foto_awal IS NOT NULL AS awal, foto_akhir IS NOT NULL AS akhir FROM ft_reports WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL", [ids])).rows : [];
    res.json(Object.fromEntries(rows.map((x) => [x.id, { awal: x.awal, akhir: x.akhir }])));
  }));

  r.post("/:id/:slot", wrap(async (req, res) => {
    const col = COL[req.params.slot];
    if (!col || !UUID.test(req.params.id)) return bad(res, 400, "Slot atau ID tidak valid.");
    if (!["ADMIN", "SCM", "GL", "FUELMAN"].includes(req.user.role)) return bad(res, 403, "Akun ini hanya bisa melihat data (tidak bisa mengunggah foto).");   // VIEWER: read-only
    const buf = Buffer.from(String((req.body && req.body.image) || "").replace(/^data:image\/\w+;base64,/, ""), "base64");
    if (buf.length < 100) return bad(res, 400, "Foto rusak (terlalu kecil).");
    if (buf.length > 6 * 1024 * 1024) return bad(res, 413, "Foto terlalu besar (maks 6 MB).");
    if (!(buf[0] === 0xff && buf[1] === 0xd8)) return bad(res, 400, "Foto harus JPEG.");
    const row = (await pool.query("SELECT tanggal::text AS t, ft, created_by FROM ft_reports WHERE id=$1 AND deleted_at IS NULL", [req.params.id])).rows[0];
    if (!row) return bad(res, 404, "Laporan FT tidak ditemukan.");
    if (req.user.mode === "TRANSFER") {   // same rules as saving the FT report in Transfer mode (fuel.js)
      if (!req.user.ft) return bad(res, 400, "Pilih FT dulu (tombol Ganti FT di pojok kanan atas).");
      if (row.ft !== req.user.ft) return bad(res, 403, `Mode Transfer hanya bisa mengunggah foto FT ${req.user.ft} (FT yang dipilih saat login).`);
      const today = makassarToday();
      if (row.t !== today && row.t !== keyAdd(today, -1)) return bad(res, 403, "Mode Transfer hanya bisa mengunggah foto untuk data hari ini atau kemarin.");
      if (row.created_by && row.created_by !== req.user.id) return bad(res, 403, "Data ini diinput oleh user lain; hanya bisa diubah olehnya atau lewat Mode General.");
    }
    const rel = path.join("ft", row.t.slice(0, 4), row.t.slice(5, 7), `${req.params.id}-${req.params.slot}.jpg`);
    await fsp.mkdir(path.dirname(path.join(PHOTO_DIR, rel)), { recursive: true });
    await fsp.writeFile(path.join(PHOTO_DIR, rel), buf);
    await pool.query(`UPDATE ft_reports SET ${col}=$2 WHERE id=$1`, [req.params.id, rel]);
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'foto','ft_reports',$2,$3)",
      [req.user.id, req.params.id, { slot: req.params.slot, path: rel, bytes: buf.length, ft: row.ft, tanggal: row.t }]);
    res.json({ ok: true, slot: req.params.slot });
  }));

  r.get("/:id/:slot", wrap(async (req, res) => {
    const col = COL[req.params.slot];
    if (!col || !UUID.test(req.params.id)) return bad(res, 400, "Slot atau ID tidak valid.");
    const row = (await pool.query(`SELECT ${col} AS f FROM ft_reports WHERE id=$1 AND deleted_at IS NULL`, [req.params.id])).rows[0];
    if (!row || !row.f) return bad(res, 404, "Belum ada foto.");
    const file = path.join(PHOTO_DIR, row.f);
    if (!file.startsWith(PHOTO_DIR + path.sep)) return bad(res, 404, "Belum ada foto.");
    res.set("Cache-Control", "private, max-age=300").type("image/jpeg");
    res.sendFile(file, (e) => { if (e && !res.headersSent) bad(res, 404, "File foto tidak ada."); });
  }));
  return r;
}
