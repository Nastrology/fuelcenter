// Draft penerimaan: isian form penerimaan yang belum lengkap, disimpan dulu di server (tabel receiving_drafts, db/022).
// Draft tidak pernah masuk receivings, jadi tidak ikut total, stok, laporan atau dashboard. Saat penerimaan final
// tersimpan dengan draft_id, draft dihapus dalam transaksi yang sama (lihat receivingRouter POST /PENERIMAAN).
// Siapa: sama dengan yang boleh input penerimaan (canEnterReceiving). Draft bersama antar akun receiving:
// penerima lapangan dan ADMIN/SCM/GL melihat, melanjutkan, mengubah, menghapus, dan menyelesaikan draft siapa pun
// (mis. draft Yogi tetap muncul saat Alfan login shift berikutnya). Akun tanpa hak input penerimaan tetap ditolak.
import { Router } from "express";
import { Bad, uuidRe } from "./util.js";
import { canEnterReceiving, refuseReceiving, fieldReceiver } from "./receiving.js";
import { photoStore } from "./filestore.js";
const fotoStore = photoStore();

/** Kunci form yang boleh disimpan di draft (gaya sheet, sama dengan rec di recvForm). */
export const DRAFT_KEYS = ["TANGGAL", "SHIFT", "TRANSPORTIR", "DRIVER", "NOPOL", "NO_DOKUMEN", "NO_PO", "KAPASITAS",
  "TERA_DEPAN", "TERA_BELAKANG", "VISUAL", "DENSITY", "TEMP", "JALUR", "STORAGE", "JAM_START", "JAM_STOP",
  "START_FLOW", "END_FLOW", "KETERANGAN", "STO_ROWS",
  // draft Non-PO (FORM=NONPO) di tabel yang sama, tanpa migrasi; daftar penerimaan tidak menampilkannya
  "FORM", "JENIS", "DARI", "KE", "FLOW_AWAL", "FLOW_AKHIR", "QTY", "SUMBER", "UNIT_SUMBER", "ALASAN",
  "REV_GL", "FLOW_PREV", "REV_ALASAN", "KATEGORI", "TRX"];   // TRX = isian Form Transaksi Non-PO (JSON)
export const draftForm = (data) => (data && data.FORM === "NONPO" ? "NONPO" : "PENERIMAAN");
/** Boleh draft Non-PO: sama dengan boleh input Non-PO (ADMIN/SCM/GL GENERAL atau penerima lapangan). */
export const canNonPoDraft = (u) => !!u && ((u.mode === "GENERAL" && ["ADMIN", "SCM", "GL"].includes(u.role)) || fieldReceiver(u));
export const canDraftForm = (u, form) => (form === "NONPO" ? canNonPoDraft(u) : canEnterReceiving(u));
export const MAX_DRAFTS_PER_USER = 30;

/** Ambil kunci yang dikenal saja, nilai jadi teks pendek. Draft kosong ditolak. */
export function cleanDraft(data, { allowEmpty = false } = {}) {
  const o = {};
  for (const k of DRAFT_KEYS) {
    const v = data && data[k];
    if (v === null || v === undefined) continue;
    const s = String(v).replace(/\s+/g, " ").trim().slice(0, k === "TRX" ? 8000 : k === "STO_ROWS" ? 2000 : 200);
    if (s) o[k] = s;
  }
  // tanggal/shift/visual selalu terisi bawaan di form; draft baru berarti ada isian lain
  if (!allowEmpty && !Object.keys(o).some((k) => !["TANGGAL", "SHIFT", "VISUAL", "FORM", "JENIS", "SUMBER", "KATEGORI"].includes(k))) throw new Bad("Draft masih kosong. Isi minimal satu kolom.");
  return o;
}

/** Boleh mengubah/menghapus draft ini? Semua akun yang boleh input penerimaan (draft bersama antar receiving). */
export const bolehUbahDraft = (u, draft) => !!draft && canDraftForm(u, draftForm(draft.data));

const ROW = `SELECT d.id, d.data, d.created_by, cu.nama AS created_by_name, uu.nama AS updated_by_name, d.created_at, d.updated_at
  FROM receiving_drafts d LEFT JOIN users cu ON cu.id = d.created_by LEFT JOIN users uu ON uu.id = d.updated_by`;
const fotoDraft = (data) => {
  const f = data && data._FOTO && typeof data._FOTO === "object" ? data._FOTO : {};
  const o = {};
  for (const slot of [1, 2, 3]) if (typeof f[slot] === "string" && f[slot]) o[slot] = f[slot];
  return o;
};
const out = (r, u) => {
  const data = { ...(r.data || {}) };
  const foto = fotoDraft(data);
  delete data._FOTO;   // path file internal tidak dikirim ke halaman
  return { id: r.id, data, foto_slots: Object.keys(foto).map(Number), foto_count: Object.keys(foto).length,
    created_by_name: r.created_by_name || "", updated_by_name: r.updated_by_name || "",
    created_at: r.created_at, updated_at: r.updated_at, milik_saya: r.created_by === u.id };
};

export function recvDraftRouter({ pool, auth, wrap }) {
  const r = Router();
  const deny = (req, res) => res.status(403).json({ error: refuseReceiving(req.user) });

  r.get("/", auth(), wrap(async (req, res) => {
    const form = req.query.form === "NONPO" ? "NONPO" : "PENERIMAAN";
    if (!canDraftForm(req.user, form)) return deny(req, res);
    const where = form === "NONPO" ? "WHERE d.data->>'FORM' = 'NONPO'" : "WHERE COALESCE(d.data->>'FORM','') <> 'NONPO'";
    const { rows } = await pool.query(`${ROW} ${where} ORDER BY d.updated_at DESC LIMIT 200`);   // draft bersama: tidak difilter pemilik
    res.json({ rows: rows.map((x) => out(x, req.user)) });
  }));

  r.post("/", auth(), wrap(async (req, res) => {
    const b = req.body || {};
    if (!canDraftForm(req.user, draftForm(b.data))) return deny(req, res);
    let data;
    try { data = cleanDraft(b.data, { allowEmpty: b.foto_baru === true }); } catch (e) { if (e instanceof Bad) return res.status(400).json({ error: e.message }); throw e; }
    const id = b.id ? String(b.id) : "";
    if (id) {
      if (!uuidRe.test(id)) return res.status(404).json({ error: "Draft tidak ditemukan." });
      const old = (await pool.query("SELECT id, created_by, data FROM receiving_drafts WHERE id=$1", [id])).rows[0];
      if (!old) return res.status(404).json({ error: "Draft tidak ditemukan (mungkin sudah disimpan final atau dihapus)." });
      if (!bolehUbahDraft(req.user, old)) return res.status(403).json({ error: "Akun ini tidak boleh mengubah draft ini." });
      if (draftForm(old.data) === "NONPO") data.FORM = "NONPO"; else delete data.FORM;   // jenis draft tidak bisa diganti lewat update
      await pool.query("UPDATE receiving_drafts SET data=$1, updated_by=$2, updated_at=now() WHERE id=$3", [{ ...data, _FOTO: fotoDraft(old.data) }, req.user.id, id]);   // foto draft lama tetap
      return res.json({ saved: out((await pool.query(`${ROW} WHERE d.id=$1`, [id])).rows[0], req.user) });
    }
    const n = (await pool.query("SELECT count(*)::int n FROM receiving_drafts WHERE created_by=$1", [req.user.id])).rows[0].n;
    if (n >= MAX_DRAFTS_PER_USER) return res.status(400).json({ error: `Draft Anda sudah ${n}. Selesaikan atau hapus draft lama dulu.` });
    const nid = (await pool.query("INSERT INTO receiving_drafts (data, created_by) VALUES ($1,$2) RETURNING id", [data, req.user.id])).rows[0].id;
    res.json({ saved: out((await pool.query(`${ROW} WHERE d.id=$1`, [nid])).rows[0], req.user) });
  }));

  const fotoSlot = (v) => ([1, 2, 3].includes(Number(v)) ? Number(v) : 0);
  const ambilDraft = async (req, res) => {
    if (!canEnterReceiving(req.user) && !canNonPoDraft(req.user)) { deny(req, res); return null; }
    const slot = fotoSlot(req.params.slot);
    if (!uuidRe.test(req.params.id) || !slot) { res.status(404).json({ error: "Draft tidak ditemukan." }); return null; }
    const old = (await pool.query("SELECT id, created_by, data FROM receiving_drafts WHERE id=$1", [req.params.id])).rows[0];
    if (!old) { res.status(404).json({ error: "Draft tidak ditemukan (mungkin sudah dihapus)." }); return null; }
    if (!bolehUbahDraft(req.user, old)) { res.status(403).json({ error: "Akun ini tidak boleh mengubah draft ini." }); return null; }
    return { old, slot };
  };
  // Foto draft: file baru path unik, _FOTO baru diganti setelah file tersimpan; gagal = foto lama tetap.
  r.post("/:id/foto/:slot", auth(), wrap(async (req, res) => {
    const hit = await ambilDraft(req, res); if (!hit) return;
    const img = String((req.body || {}).image || "").replace(/^data:image\/\w+;base64,/, "");
    if (!img || img.length > 9000000) return res.status(400).json({ error: "Foto tidak valid / terlalu besar" });
    const rel = `recv-draft/${hit.old.id}-${hit.slot}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await fotoStore.put(rel, Buffer.from(img, "base64"), { contentType: "image/jpeg" });
    const foto = { ...fotoDraft(hit.old.data), [hit.slot]: rel };
    await pool.query("UPDATE receiving_drafts SET data=jsonb_set(COALESCE(data,'{}'::jsonb),'{_FOTO}',$1::jsonb), updated_by=$2, updated_at=now() WHERE id=$3",
      [JSON.stringify(foto), req.user.id, hit.old.id]);
    res.json({ ok: true, slot: hit.slot, foto_count: Object.keys(foto).length });
  }));
  r.get("/:id/foto/:slot", auth(), wrap(async (req, res, next) => {
    const hit = await ambilDraft(req, res); if (!hit) return;
    const rel = fotoDraft(hit.old.data)[hit.slot];
    if (!rel) return res.status(404).json({ error: "Belum ada foto." });
    res.set("Cache-Control", "private, no-store").type("image/jpeg");
    fotoStore.send(res, rel, () => res.status(404).json({ error: "File foto tidak ada." }), next);
  }));
  r.delete("/:id/foto/:slot", auth(), wrap(async (req, res) => {
    const hit = await ambilDraft(req, res); if (!hit) return;
    const foto = fotoDraft(hit.old.data); delete foto[hit.slot];
    await pool.query("UPDATE receiving_drafts SET data=jsonb_set(COALESCE(data,'{}'::jsonb),'{_FOTO}',$1::jsonb), updated_by=$2, updated_at=now() WHERE id=$3",
      [JSON.stringify(foto), req.user.id, hit.old.id]);
    res.json({ ok: true, slot: hit.slot, foto_count: Object.keys(foto).length });
  }));

  r.delete("/:id", auth(), wrap(async (req, res) => {
    if (!canEnterReceiving(req.user) && !canNonPoDraft(req.user)) return deny(req, res);
    if (!uuidRe.test(req.params.id)) return res.status(404).json({ error: "Draft tidak ditemukan." });
    const old = (await pool.query("SELECT id, created_by FROM receiving_drafts WHERE id=$1", [req.params.id])).rows[0];
    if (!old) return res.status(404).json({ error: "Draft tidak ditemukan (mungkin sudah dihapus)." });
    if (!bolehUbahDraft(req.user, old)) return res.status(403).json({ error: "Akun ini tidak boleh mengubah draft ini." });
    await pool.query("DELETE FROM receiving_drafts WHERE id=$1", [old.id]);
    res.json({ ok: true });
  }));
  return r;
}

/** Hapus draft yang baru saja jadi penerimaan final (dalam transaksi pemanggil). Penerima lain boleh menyelesaikan draft bersama. */
export async function dropDraftAfterSave(client, draftId, user, receivingId = null) {
  if (!draftId || !uuidRe.test(String(draftId))) return false;
  const old = (await client.query("SELECT id, created_by, data FROM receiving_drafts WHERE id=$1", [draftId])).rows[0];
  if (!old || draftForm(old.data) !== "PENERIMAAN" || !bolehUbahDraft(user, old)) return false;
  // Foto draft ikut jadi foto penerimaan final (foto baru yang dipilih di form menimpa sesudahnya).
  if (receivingId && uuidRe.test(String(receivingId))) {
    for (const [slot, rel] of Object.entries(fotoDraft(old.data))) {
      await client.query("SAVEPOINT draft_foto");
      try {
        await client.query("INSERT INTO receiving_photos (receiving_id, slot, foto_path) VALUES ($1,$2,$3) ON CONFLICT (receiving_id, slot) DO NOTHING",
          [receivingId, Number(slot), rel]);
        await client.query("RELEASE SAVEPOINT draft_foto");
      } catch (e) {
        await client.query("ROLLBACK TO SAVEPOINT draft_foto");
        await client.query("RELEASE SAVEPOINT draft_foto");
        if (e.code !== "23514" && e.code !== "42P01") throw e;   // slot 3 sebelum db/031: penerimaan tetap tersimpan
      }
    }
  }
  await client.query("DELETE FROM receiving_drafts WHERE id=$1", [old.id]);
  return true;
}

/** Hapus draft Non-PO yang baru jadi data final; foto draft (slot 1-3) ikut jadi foto Non-PO. */
export async function dropNonPoDraftAfterSave(client, draftId, user, nonPoId = null) {
  if (!draftId || !uuidRe.test(String(draftId))) return false;
  const old = (await client.query("SELECT id, created_by, data FROM receiving_drafts WHERE id=$1", [draftId])).rows[0];
  if (!old || draftForm(old.data) !== "NONPO" || !bolehUbahDraft(user, old)) return false;
  if (nonPoId && uuidRe.test(String(nonPoId))) {
    for (const [slot, rel] of Object.entries(fotoDraft(old.data))) {
      if (![1, 2, 3].includes(Number(slot))) continue;
      await client.query("SAVEPOINT draft_nonpo_foto");
      try {
        await client.query("INSERT INTO non_po_photos (non_po_id, slot, foto_path) VALUES ($1,$2,$3) ON CONFLICT (non_po_id, slot) DO NOTHING",
          [nonPoId, Number(slot), rel]);
        await client.query("RELEASE SAVEPOINT draft_nonpo_foto");
      } catch (e) {
        await client.query("ROLLBACK TO SAVEPOINT draft_nonpo_foto");
        await client.query("RELEASE SAVEPOINT draft_nonpo_foto");
        if (e.code !== "23514" && e.code !== "42P01") throw e;
      }
    }
  }
  await client.query("DELETE FROM receiving_drafts WHERE id=$1", [old.id]);
  return true;
}
