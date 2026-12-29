// Cleanliness Filter Fuel (keputusan Ocep 2026-12-29): teman input dari web
// saja, spreadsheet lama data awal (tidak dikarang). Dashboard atas tetap:
// Transportir/Jalur/FT&FS10 Daily-Weekly-MTD + cost filter. Bawah hanya unit
// yang ada update CL pada tanggal+shift terpilih; kosong disembunyikan.
// Simpan di settings (pola fallback kelengkapan) supaya deploy biasa tanpa
// migrasi manual. Foto kebersihan solar di photoStore cleanliness/.
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { photoStore, cleanRel } from "./filestore.js";
import { clClean, clDashboard, KEY, isDate, bad } from "./cleanliness_core.js";
export { clClean, clDashboard };

export function cleanlinessRouter({ pool, auth, wrap }) {
  const r = Router(); const store = photoStore();
  const read = auth("ADMIN", "SCM", "GL", "VIEWER");
  const write = auth("ADMIN", "SCM", "GL");
  async function list(q = pool) {
    const row = (await q.query("SELECT value FROM settings WHERE key=$1", [KEY])).rows[0];
    return row && Array.isArray(row.value) ? row.value : [];
  }
  r.get("/", read, wrap(async (req, res) => {
    // Filter tanggal dashboard: dari..sampai. tanggal lama = sampai.
    const sampai = isDate(req.query.sampai) ? req.query.sampai
      : isDate(req.query.tanggal) ? req.query.tanggal
      : new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const dari = isDate(req.query.dari) && req.query.dari <= sampai ? req.query.dari : undefined;
    const shift = [1, 2].includes(+req.query.shift) ? +req.query.shift : 1;
    res.json(clDashboard(await list(), sampai, shift, dari));
  }));
  r.post("/", write, wrap(async (req, res) => {
    const clean = clClean(req.body || {});
    if (!clean) return bad(res, "Input tidak lengkap: tanggal, jenis, lokasi/unit, nilai tiga angka 0-30.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('cleanliness_records'))");
      const rows = await list(client);
      const rec = { id: randomUUID(), ...clean, by: req.user.nama || req.user.nrp || "", at: new Date().toISOString() };
      rows.push(rec);
      await client.query("INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
        [KEY, JSON.stringify(rows.slice(-5000))]);
      await client.query("COMMIT");
      res.json({ ok: true, record: rec });
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
    finally { client.release(); }
  }));
  r.post("/foto", write, wrap(async (req, res) => {
    const m = /^data:image\/(jpeg|png);base64,(.+)$/.exec(String(req.body?.data || ""));
    if (!m) return bad(res, "Foto harus JPEG/PNG.");
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length || buf.length > 6 * 1024 * 1024) return bad(res, "Foto maksimal 6 MB.");
    const rel = `cleanliness/${new Date().toISOString().slice(0, 7).replace("-", "/")}/${randomUUID()}.${m[1] === "png" ? "png" : "jpg"}`;
    await store.put(rel, buf, { contentType: "image/" + m[1] });
    res.json({ ok: true, foto: rel });
  }));
  r.get("/foto", read, wrap(async (req, res) => {
    const rel = cleanRel(String(req.query.f || ""));
    if (!rel || !rel.startsWith("cleanliness/")) return bad(res, "Foto tidak ditemukan.", 404);
    store.send(res, rel, () => bad(res, "Foto tidak ditemukan.", 404));
  }));
  return r;
}
