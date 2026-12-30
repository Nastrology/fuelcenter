// Cleanliness Filter Fuel (keputusan Ocep 2026-12-29): teman input dari web
// saja, spreadsheet lama data awal (tidak dikarang). Dashboard atas tetap:
// Transportir/Jalur/FT&FS10 Daily-Weekly-MTD + cost filter. Bawah hanya unit
// yang ada update CL pada tanggal+shift terpilih; kosong disembunyikan.
// Simpan di settings (pola fallback kelengkapan) supaya deploy biasa tanpa
// migrasi manual. Foto kebersihan solar di photoStore cleanliness/.
// Edit/hapus data CL + ganti filter (2026-12-30): khusus ADMIN/SCM/GL Mode
// General, alasan wajib, tercatat di audit_log. Ganti filter mencatat
// flowmeter saat ganti + jumlah filter; fuel pass = selisih flowmeter
// ganti ini vs sebelumnya di lokasi sama, cost = biaya / fuel pass.
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { photoStore, cleanRel } from "./filestore.js";
import { clClean, clDashboard, clGantiPass, clFlowmeterCheck, KEY, isDate, bad }
  from "./cleanliness_core.js";
export { clClean, clDashboard };

export function cleanlinessRouter({ pool, auth, wrap }) {
  const r = Router(); const store = photoStore();
  const read = auth("ADMIN", "SCM", "GL", "VIEWER");
  const write = auth("ADMIN", "SCM", "GL");
  // Edit/hapus: role di atas DAN Mode General. FUELMAN sudah gugur di role;
  // ADMIN/SCM/GL yang login mode lain juga ditolak di sini.
  const generalOnly = (req, res, next) => {
    if (req.user.mode !== "GENERAL")
      return bad(res, "Edit/hapus Cleanliness hanya untuk ADMIN/SCM/GL Mode General.", 403);
    next();
  };
  const canEdit = (req) => ["ADMIN", "SCM", "GL"].includes(req.user.role)
    && req.user.mode === "GENERAL";
  async function list(q = pool) {
    const row = (await q.query("SELECT value FROM settings WHERE key=$1", [KEY])).rows[0];
    return row && Array.isArray(row.value) ? row.value : [];
  }
  async function save(client, rows) {
    await client.query(
      "INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
      [KEY, JSON.stringify(rows.slice(-5000))]);
  }
  // Satu transaksi terkunci untuk semua ubah data CL (tambah/edit/hapus),
  // supaya dua edit bersamaan tidak saling menimpa array settings.
  async function mutate(fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('cleanliness_records'))");
      const out = await fn(client, await list(client));
      if (out && out.rows) await save(client, out.rows);
      await client.query("COMMIT");
      return out;
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
    finally { client.release(); }
  }
  const alasanOf = (req) => String(req.body?.alasan || req.query?.alasan || "").trim().slice(0, 300);
  r.get("/", read, wrap(async (req, res) => {
    // Filter tanggal dashboard: dari..sampai. tanggal lama = sampai.
    const sampai = isDate(req.query.sampai) ? req.query.sampai
      : isDate(req.query.tanggal) ? req.query.tanggal
      : new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const dari = isDate(req.query.dari) && req.query.dari <= sampai ? req.query.dari : undefined;
    const shift = [1, 2].includes(+req.query.shift) ? +req.query.shift : 1;
    res.json(clDashboard(await list(), sampai, shift, dari));
  }));
  // Daftar record periode terpilih untuk tab Data (edit/hapus). Ganti filter
  // ikut fuel pass + cost Rp/L hasil hitungan riwayat lokasi yang sama.
  r.get("/records", read, wrap(async (req, res) => {
    const sampai = isDate(req.query.sampai) ? req.query.sampai
      : new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const dari = isDate(req.query.dari) && req.query.dari <= sampai
      ? req.query.dari : sampai.slice(0, 7) + "-01";
    const all = await list();
    const passById = new Map(clGantiPass(all).map((g) => [g.id, g]));
    const records = all
      .filter((x) => x && isDate(x.tanggal) && x.tanggal >= dari && x.tanggal <= sampai)
      .map((x) => {
        const g = passById.get(x.id);
        return g ? { ...x, fuelPass: g.fuelPass, costRpL: g.costRpL } : x;
      })
      .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal))
        || (+b.shift || 0) - (+a.shift || 0)
        || String(b.at || "").localeCompare(String(a.at || "")))
      .slice(0, 1000);
    res.json({ dari, sampai, canEdit: canEdit(req), records });
  }));
  r.post("/", write, wrap(async (req, res) => {
    const clean = clClean(req.body || {});
    if (!clean) return bad(res, "Input tidak lengkap: tanggal, jenis, lokasi/unit, nilai tiga angka 0-30, flowmeter/jumlah filter valid.");
    const out = await mutate(async (_client, rows) => {
      const err = clFlowmeterCheck(rows, clean);
      if (err) return { error: err };
      const rec = { id: randomUUID(), ...clean, by: req.user.nama || req.user.nrp || "", at: new Date().toISOString() };
      rows.push(rec);
      return { rows, record: rec };
    });
    if (out.error) return bad(res, out.error);
    res.json({ ok: true, record: out.record });
  }));
  r.put("/:id", write, generalOnly, wrap(async (req, res) => {
    const alasan = alasanOf(req);
    if (!alasan) return bad(res, "Alasan edit wajib diisi.");
    const out = await mutate(async (client, rows) => {
      const i = rows.findIndex((x) => x && x.id === req.params.id);
      if (i < 0) return { error: "Data tidak ditemukan.", code: 404 };
      const old = rows[i];
      const clean = clClean({ ...req.body, jenis: old.jenis,
        foto: req.body?.foto === undefined ? old.foto : req.body.foto,
        alasanFlowmeter: req.body?.alasanFlowmeter || alasan });
      if (!clean) return { error: "Input tidak lengkap: tanggal, lokasi/unit, nilai tiga angka 0-30, flowmeter/jumlah filter valid." };
      const err = clFlowmeterCheck(rows, clean, old.id);
      if (err) return { error: err };
      const rec = { ...old, ...clean, id: old.id, by: old.by, at: old.at,
        editedBy: req.user.nama || req.user.nrp || "",
        editedAt: new Date().toISOString(), alasanEdit: alasan };
      rows[i] = rec;
      await client.query(
        "INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'cleanliness_edit','settings',$2,$3)",
        [req.user.id, old.id, { alasan, sebelum: old, sesudah: rec }]);
      return { rows, record: rec };
    });
    if (out.error) return bad(res, out.error, out.code || 400);
    res.json({ ok: true, record: out.record });
  }));
  r.delete("/:id", write, generalOnly, wrap(async (req, res) => {
    const alasan = alasanOf(req);
    if (!alasan) return bad(res, "Alasan hapus wajib diisi.");
    const out = await mutate(async (client, rows) => {
      const i = rows.findIndex((x) => x && x.id === req.params.id);
      if (i < 0) return { error: "Data tidak ditemukan.", code: 404 };
      const [old] = rows.splice(i, 1);
      await client.query(
        "INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'cleanliness_delete','settings',$2,$3)",
        [req.user.id, old.id, { alasan, dihapus: old }]);
      return { rows, record: old };
    });
    if (out.error) return bad(res, out.error, out.code || 400);
    res.json({ ok: true, record: out.record });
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
