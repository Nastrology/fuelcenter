// Draft penerimaan: isian form penerimaan yang belum lengkap, disimpan dulu di server (tabel receiving_drafts, db/022).
// Draft tidak pernah masuk receivings, jadi tidak ikut total, stok, laporan atau dashboard. Saat penerimaan final
// tersimpan dengan draft_id, draft dihapus dalam transaksi yang sama (lihat receivingRouter POST /PENERIMAAN).
// Siapa: sama dengan yang boleh input penerimaan (canEnterReceiving). Fuelman melihat/mengubah draft miliknya saja;
// ADMIN/SCM/GL melihat semua draft dan boleh menghapus draft siapa pun.
import { Router } from "express";
import { Bad, uuidRe } from "./util.js";
import { canEnterReceiving, refuseReceiving, STAFF } from "./receiving.js";

/** Kunci form yang boleh disimpan di draft (gaya sheet, sama dengan rec di recvForm). */
export const DRAFT_KEYS = ["TANGGAL", "SHIFT", "TRANSPORTIR", "DRIVER", "NOPOL", "NO_DOKUMEN", "NO_PO", "KAPASITAS",
  "TERA_DEPAN", "TERA_BELAKANG", "VISUAL", "DENSITY", "TEMP", "JALUR", "STORAGE", "JAM_START", "JAM_STOP",
  "START_FLOW", "END_FLOW", "KETERANGAN"];
export const MAX_DRAFTS_PER_USER = 30;

/** Ambil kunci yang dikenal saja, nilai jadi teks pendek. Draft kosong ditolak. */
export function cleanDraft(data) {
  const o = {};
  for (const k of DRAFT_KEYS) {
    const v = data && data[k];
    if (v === null || v === undefined) continue;
    const s = String(v).replace(/\s+/g, " ").trim().slice(0, 200);
    if (s) o[k] = s;
  }
  // tanggal/shift/visual selalu terisi bawaan di form; draft baru berarti ada isian lain
  if (!Object.keys(o).some((k) => !["TANGGAL", "SHIFT", "VISUAL"].includes(k))) throw new Bad("Draft masih kosong. Isi minimal satu kolom.");
  return o;
}

/** Boleh mengubah/menghapus draft ini? Pemilik, atau ADMIN/SCM/GL (bukan mode TRANSFER). */
export const bolehUbahDraft = (u, draft) => !!u && !!draft && (draft.created_by === u.id || (STAFF.includes(u.role) && u.mode !== "TRANSFER"));

const ROW = `SELECT d.id, d.data, d.created_by, cu.nama AS created_by_name, uu.nama AS updated_by_name, d.created_at, d.updated_at
  FROM receiving_drafts d LEFT JOIN users cu ON cu.id = d.created_by LEFT JOIN users uu ON uu.id = d.updated_by`;
const out = (r, u) => ({ id: r.id, data: r.data || {}, created_by_name: r.created_by_name || "", updated_by_name: r.updated_by_name || "",
  created_at: r.created_at, updated_at: r.updated_at, milik_saya: r.created_by === u.id });

export function recvDraftRouter({ pool, auth, wrap }) {
  const r = Router();
  const deny = (req, res) => res.status(403).json({ error: refuseReceiving(req.user) });

  r.get("/", auth(), wrap(async (req, res) => {
    if (!canEnterReceiving(req.user)) return deny(req, res);
    const all = STAFF.includes(req.user.role);
    const { rows } = await pool.query(`${ROW} ${all ? "" : "WHERE d.created_by = $1"} ORDER BY d.updated_at DESC LIMIT 200`, all ? [] : [req.user.id]);
    res.json({ rows: rows.map((x) => out(x, req.user)) });
  }));

  r.post("/", auth(), wrap(async (req, res) => {
    if (!canEnterReceiving(req.user)) return deny(req, res);
    const b = req.body || {};
    let data;
    try { data = cleanDraft(b.data); } catch (e) { if (e instanceof Bad) return res.status(400).json({ error: e.message }); throw e; }
    const id = b.id ? String(b.id) : "";
    if (id) {
      if (!uuidRe.test(id)) return res.status(404).json({ error: "Draft tidak ditemukan." });
      const old = (await pool.query("SELECT id, created_by FROM receiving_drafts WHERE id=$1", [id])).rows[0];
      if (!old) return res.status(404).json({ error: "Draft tidak ditemukan (mungkin sudah disimpan final atau dihapus)." });
      if (!bolehUbahDraft(req.user, old)) return res.status(403).json({ error: "Draft ini milik user lain." });
      await pool.query("UPDATE receiving_drafts SET data=$1, updated_by=$2, updated_at=now() WHERE id=$3", [data, req.user.id, id]);
      return res.json({ saved: out((await pool.query(`${ROW} WHERE d.id=$1`, [id])).rows[0], req.user) });
    }
    const n = (await pool.query("SELECT count(*)::int n FROM receiving_drafts WHERE created_by=$1", [req.user.id])).rows[0].n;
    if (n >= MAX_DRAFTS_PER_USER) return res.status(400).json({ error: `Draft Anda sudah ${n}. Selesaikan atau hapus draft lama dulu.` });
    const nid = (await pool.query("INSERT INTO receiving_drafts (data, created_by) VALUES ($1,$2) RETURNING id", [data, req.user.id])).rows[0].id;
    res.json({ saved: out((await pool.query(`${ROW} WHERE d.id=$1`, [nid])).rows[0], req.user) });
  }));

  r.delete("/:id", auth(), wrap(async (req, res) => {
    if (!canEnterReceiving(req.user)) return deny(req, res);
    if (!uuidRe.test(req.params.id)) return res.status(404).json({ error: "Draft tidak ditemukan." });
    const old = (await pool.query("SELECT id, created_by FROM receiving_drafts WHERE id=$1", [req.params.id])).rows[0];
    if (!old) return res.status(404).json({ error: "Draft tidak ditemukan (mungkin sudah dihapus)." });
    if (!bolehUbahDraft(req.user, old)) return res.status(403).json({ error: "Draft ini milik user lain." });
    await pool.query("DELETE FROM receiving_drafts WHERE id=$1", [old.id]);
    res.json({ ok: true });
  }));
  return r;
}

/** Hapus draft yang baru saja jadi penerimaan final (dalam transaksi pemanggil). Draft orang lain hanya boleh oleh staf. */
export async function dropDraftAfterSave(client, draftId, user) {
  if (!draftId || !uuidRe.test(String(draftId))) return false;
  const old = (await client.query("SELECT id, created_by FROM receiving_drafts WHERE id=$1", [draftId])).rows[0];
  if (!old || !bolehUbahDraft(user, old)) return false;
  await client.query("DELETE FROM receiving_drafts WHERE id=$1", [old.id]);
  return true;
}
