// Non-PO movements (menu NON-PO): transfer antar storage + pasok tanpa PO + pembuangan limbah biosolar.
// Jenis LIMBAH: dari FS/FT, ke NULL, qty manual mengurangi stok Dari saja (tidak masuk SS6/penerimaan).
// Jenis TRANSFER: dari/ke storage (semua jenis aktif). Jenis PASOK: ke maintank/FT,
// sumber BIB (dari luar, tanpa PO) atau UNIT (penyedotan/pengurasan, unit_sumber = teks bebas: ember, tank, IBC, unit apa pun, tidak perlu terdaftar).
// - TIDAK kena hold sama sekali (tahanPenerimaan maupun tahanBBM tidak berlaku di sini).
// - Akses: ADMIN/SCM/GL mode GENERAL, plus penerima lapangan (FUELMAN mode RECEIVING boleh_terima)
//   dari halaman penerimaan (input/daftar/edit/hapus Non-PO & penyedotan; jalur penerima hanya 5/6/7).
// - Foto opsional, slot 1-2, pola receiving_photos (tabel non_po_photos, file di PHOTO_DIR/nonpo/).
// - Bila jalur diisi, qty = flow akhir - flow awal (dihitung server) dan baris ikut rantai flow
//   (lastFlow di jalur.js menggabung non_po_movements dengan transfers + receivings).
import { Router } from "express";
import path from "node:path";
import { Bad, isDate, toNum, code, text, uuidRe } from "./util.js";
import { resolveJalur } from "./jalur.js";
import { fieldReceiver } from "./receiving.js";
import { canonFt, FT_26 } from "./ftalias.js";
import { dropNonPoDraftAfterSave } from "./recv_draft.js";
import { saveTransaksi, approveTransaksi, canApproveNonPo } from "./nonpo_transaksi.js";

import { photoStore } from "./filestore.js";
const store = photoStore();   // local disk (PHOTO_DIR) or Supabase Storage (filestore.js)

export const NONPO_STAFF = ["ADMIN", "SCM", "GL"];   // siapa boleh input/edit/hapus Non-PO (Q5/Q10)
/** ADMIN/SCM/GL mode GENERAL, atau penerima lapangan (FUELMAN RECEIVING boleh_terima). */
export const canWriteNonPo = (u) => !!u && ((u.mode === "GENERAL" && NONPO_STAFF.includes(u.role)) || fieldReceiver(u));
export const refuseNonPo = (u) => (u.role === "FUELMAN" ? "Akun Anda belum diizinkan input Non-PO. Minta admin mencentang izin penerimaan di menu PENGGUNA, lalu login Mode Receiving."
  : !NONPO_STAFF.includes(u.role) ? "Akun ini hanya bisa melihat data (tidak bisa input/ubah/hapus)."
  : `Menu Non-PO hanya untuk Mode General (mode ${u.mode} tidak bisa).`);
/** Baca daftar/foto Non-PO: mode RECEIVING hanya penerima lapangan; mode lain seperti sebelumnya. */
const blockNonPoRead = (req, res) => {
  if (req.user.mode !== "RECEIVING" || fieldReceiver(req.user)) return false;
  res.status(403).json({ error: "Mode Receiving hanya untuk penerima lapangan. Login Mode General untuk menu ini." });
  return true;
};

// Tabel/kolom Non-PO belum ada / izin ditolak (migrasi belum jalan): baca degrade
// kosong, tulis balas 503 dengan migrasi yang harus dijalankan, bukan 500 generik.
const tableNotReady = (e) => e && (e.code === "42P01" || e.code === "42703" || e.code === "42501");
const nonpoNotReady = (res) => res.status(503).json({ error: "Tabel Non-PO belum ada dan server tidak bisa mengaksesnya. Minta Nanas jalankan migrasi db/018_non_po.sql dan db/040_nonpo_transaksi.sql lalu coba lagi." });

const SENT = ["tanggal", "shift", "jenis", "dari", "ke", "jalur", "flow_awal", "flow_akhir", "qty",
  "no_dokumen", "sumber", "unit_sumber", "alasan", "keterangan", "flow_prev", "rev_alasan", "rev_gl"];
const NUMS = ["flow_awal", "flow_akhir", "qty", "flow_prev"];

/** Normalise the fields that were actually sent ("not sent = unchanged", pola cleanReceiving). */
export function cleanNonPo(rec0) {
  const rec = {};
  for (const [k, v] of Object.entries(rec0 || {})) rec[String(k).toLowerCase()] = v;
  const o = {};
  for (const k of SENT) {
    if (!(k in rec) || rec[k] === undefined) continue;
    const v = rec[k];
    if (k === "tanggal") { const s = v === null ? "" : String(v).slice(0, 10); if (s && !isDate(s)) throw new Bad(`Tanggal tidak valid: ${v}`); o[k] = s || null; }
    else if (k === "shift") { const x = toNum(v); o[k] = x === null ? null : Math.round(x); }
    else if (NUMS.includes(k)) o[k] = toNum(v);
    else if (k === "dari" || k === "ke") o[k] = canonFt(code(v)) || null;
    else if (k === "jenis" || k === "sumber") o[k] = code(v) || null;
    else if (k === "unit_sumber") o[k] = String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim() || null;   // teks bebas apa adanya
    else o[k] = text(v);
  }
  if ("sudah_flowmeter" in rec) o.sudah_flowmeter = [true, 1, "1", "true", "ya"].includes(typeof rec.sudah_flowmeter === "string" ? rec.sudah_flowmeter.trim().toLowerCase() : rec.sudah_flowmeter);
  return o;
}

const ALIAS_TAMPIL = { "52505": "5601", "52502": "A502", "52520": "A520", "52528": "A528",
  "52531": "A531", "52533": "A533", "52534": "A534", "52541": "A541" };
const kanonKode = (v) => {
  const b = String(v ?? "").trim().toUpperCase().replace(/[\s-]/g, "").replace(/^FT(?=\d)/, "").replace(/AMM$/, "");
  return ALIAS_TAMPIL[b] || canonFt(b);
};
const STORAGE_KITA = new Set([...FT_26, "FS11", "FS12", "FS13", "FS14", "FS15"]);

/**
 * Storage kita yang disebut sebagai sumber teks bebas, atau null.
 * Konteks wajib jelas: "FT 2553", "FT52505", "FS 12", "dari 2553", "(5602)",
 * atau sumber persis kode/alias ("2553", "52505", "A520").
 * Angka di frasa lain tidak ditolak: "IBC 2553" dan "ember 2505" lolos.
 */
export function storageDiSumber(teks, dikenal = STORAGE_KITA) {
  const t = String(teks || "").toUpperCase().replace(/\s+/g, " ").trim();
  if (!t) return null;
  const cek = (v) => { const k = kanonKode(v); return dikenal.has(k) ? k : null; };
  for (const m of t.matchAll(/\bFT\s*-?\s*([A-Z]?\d{3,5}(?:AMM)?)\b/g)) { const k = cek(m[1]); if (k) return k; }
  for (const m of t.matchAll(/\bFS\s*-?\s*(1[0-5])\b/g)) { const k = "FS" + m[1]; if (dikenal.has(k)) return k; }
  if (/\b(IBC|EMBER)\b/.test(t)) return null;
  for (const m of t.matchAll(/\bDARI\s+(?:FT\s*-?\s*)?([A-Z]?\d{3,5}(?:AMM)?)\b/g)) { const k = cek(m[1]); if (k) return k; }
  for (const m of t.matchAll(/\(([A-Z]?\d{3,5}(?:AMM)?)\)/g)) { const k = cek(m[1]); if (k) return k; }
  return cek(t);
}

async function storageSumberKita(client, teks) {
  if (!teks) return null;
  const rows = (await client.query("SELECT kode, jenis, aktif FROM storages")).rows || [];
  const dikenal = new Set(STORAGE_KITA);
  for (const s of rows) if (["FT", "MAINTANK"].includes(String(s.jenis || "").toUpperCase()) || /^FS1[0-5]$/.test(String(s.kode || "").toUpperCase()))
    dikenal.add(kanonKode(s.kode));
  const kode = storageDiSumber(teks, dikenal);
  if (!kode) return null;
  const row = rows.find((s) => kanonKode(s.kode) === kode);
  return { kode, aktif: row ? row.aktif : null, jenis: row ? row.jenis : null };
}

const COLS = ["tanggal", "shift", "jenis", "dari", "ke", "jalur", "flow_awal", "flow_akhir", "qty",
  "no_dokumen", "sumber", "unit_sumber", "alasan", "keterangan", "flow_prev", "rev_alasan", "rev_gl"];

const SELECT = `SELECT n.*, cu.nama AS created_by_name, uu.nama AS updated_by_name,
  EXISTS (SELECT 1 FROM non_po_photos p WHERE p.non_po_id = n.id) AS foto_ada FROM non_po_movements n
  LEFT JOIN users cu ON cu.id = n.created_by LEFT JOIN users uu ON uu.id = n.updated_by`;
/** Nama GL dibaca terpisah: kolom approved_by baru ada setelah db/040, daftar tetap jalan sebelum migrasi. */
async function isiNamaGl(q, rows) {
  const ids = [...new Set(rows.map((r) => r.approved_by).filter(Boolean))];
  const nama = ids.length ? Object.fromEntries((await q.query("SELECT id, nama FROM users WHERE id = ANY($1::uuid[])", [ids])).rows.map((u) => [u.id, u.nama])) : {};
  return rows.map((r) => ({ ...r, approved_by: nama[r.approved_by] || null }));
}

/** Simpan satu baris Non-PO (baru atau edit). Pemanggil memegang transaksi + advisory lock hashtext('non_po_movements'). */
export async function saveNonPo(client, rec, user) {
  if (rec && String(rec.KATEGORI ?? rec.kategori ?? "").trim()) {   // Form Transaksi (nonpo_transaksi.js)
    const id = await saveTransaksi(client, rec, user);
    return (await isiNamaGl(client, (await client.query(`${SELECT} WHERE n.id=$1`, [id])).rows))[0];
  }
  const o = cleanNonPo(rec || {});
  let old = null;
  if (rec && rec.id !== undefined && rec.id !== null && String(rec.id).trim() !== "" && !uuidRe.test(String(rec.id).trim()))
    throw new Bad("ID Non-PO tidak valid.");
  if (rec && rec.id && uuidRe.test(String(rec.id))) old = (await client.query("SELECT * FROM non_po_movements WHERE id=$1 AND deleted_at IS NULL", [rec.id])).rows[0] || null;
  if (old && old.kategori) throw new Bad("Transaksi ini diubah lewat Form Transaksi di menu Non-PO.");
  const full = { ...(old || {}), ...o };
  for (const k of ["tanggal", "jenis"]) if (full[k] === null || full[k] === undefined) throw new Bad(`Kolom ${k.toUpperCase()} wajib diisi.`);
  if (full.shift !== 1 && full.shift !== 2) throw new Bad("Shift harus 1 atau 2.");
  if (!["TRANSFER", "PASOK", "LIMBAH"].includes(full.jenis)) throw new Bad("Jenis harus TRANSFER, PASOK, atau LIMBAH.");
  if (full.jenis === "LIMBAH" && !full.alasan) full.alasan = "Pembuangan limbah biosolar";
  if (!full.alasan) throw new Bad("Kolom ALASAN wajib diisi.");
  // jenis menentukan kolom yang berlaku: PASOK tidak punya storage asal, TRANSFER tidak punya sumber/unit
  if (full.jenis === "PASOK") { full.dari = null; }
  else { full.sumber = null; full.unit_sumber = null; }
  if (full.jenis === "LIMBAH") { full.ke = null; full.jalur = null; full.flow_awal = null; full.flow_akhir = null; full.flow_prev = null; full.rev_alasan = null; if (!full.rev_gl) throw new Bad("Pilih GL Fuel untuk PEMBUANGAN LIMBAH BIOSOLAR."); } // rev_gl = GL Fuel terpilih (tanda tangan BA limbah)
  // storage asal/tujuan harus ada; yang nonaktif ditolak kecuali nilainya tidak berubah dari baris lama
  const staffGeneral = !!user && user.mode === "GENERAL" && NONPO_STAFF.includes(user.role);
  const checkStorage = async (kode, label, oldKode, allowInactive = false) => {
    const s = (await client.query("SELECT kode, aktif FROM storages WHERE kode=$1", [kode])).rows[0];
    if (!s) throw new Bad(`Storage ${kode} belum terdaftar.`);
    if (!s.aktif && s.kode !== oldKode && !allowInactive) throw new Bad(`Storage ${kode} sedang nonaktif.`);
  };
  if (full.jenis === "TRANSFER") {
    if (!full.dari || !full.ke) throw new Bad("Kolom DARI dan KE wajib diisi untuk TRANSFER.");
    if (full.dari === full.ke) throw new Bad("Dari dan Ke tidak boleh sama.");
    // FT/FS asal nonaktif tetap boleh dikosongkan lewat TRANSFER oleh ADMIN/SCM/GL,
    // supaya arahan dari PENERIMAAN tidak jalan buntu. Tujuan tetap harus aktif.
    await checkStorage(full.dari, "DARI", old ? old.dari : null, staffGeneral);
  } else if (full.jenis === "LIMBAH") {
    if (!full.dari) throw new Bad("Kolom DARI (FS/FT) wajib diisi untuk PEMBUANGAN LIMBAH BIOSOLAR.");
    await checkStorage(full.dari, "DARI", old ? old.dari : null);
  } else {
    if (!full.ke) throw new Bad("Kolom KE wajib diisi untuk PENERIMAAN.");
  }
  if (full.jenis !== "LIMBAH") await checkStorage(full.ke, "KE", old ? old.ke : null);
  if (full.jenis === "PASOK") {
    if (!full.sumber || !["BIB", "UNIT"].includes(full.sumber)) throw new Bad("Sumber penerimaan harus BIB (luar) atau UNIT (pengurasan).");
    if (!full.no_dokumen) throw new Bad("No. BA (Berita Acara) wajib diisi untuk PENERIMAAN.");
    if (full.sumber === "UNIT") {
      // dari/sumber teks bebas (ember, tank, IBC, unit apa pun): yang penting ada, tidak perlu terdaftar
      if (!full.unit_sumber) throw new Bad("Isi dari/sumbernya (ember, tank, IBC, atau unit apa saja).");
    } else full.unit_sumber = null;
  }
  full.jalur = await resolveJalur(client, full.jalur, "nonpo", old ? old.jalur : null);   // jalur 1-7 boleh, tanpa jalur juga boleh
  // penerima lapangan hanya jalur bongkar 5/6/7 (atau tanpa jalur); baris lama ber-jalur lain tetap bisa diedit apa adanya
  if (fieldReceiver(user) && full.jalur && !["Jalur 5", "Jalur 6", "Jalur 7"].includes(full.jalur) && full.jalur !== (old ? old.jalur : null))
    throw new Bad("Penerima lapangan hanya bisa memakai Jalur 5, Jalur 6, Jalur 7, atau tanpa jalur.");
  if (full.jalur) {
    if (full.flow_awal === null || full.flow_awal === undefined || full.flow_akhir === null || full.flow_akhir === undefined)
      throw new Bad("Flowmeter awal dan akhir wajib diisi bila jalur diisi.");
    if (Number(full.flow_akhir) < Number(full.flow_awal)) throw new Bad("Flowmeter akhir lebih kecil dari awal.");
    full.qty = Number(full.flow_akhir) - Number(full.flow_awal);   // qty dihitung server, bukan diketik
  } else {
    full.flow_awal = null; full.flow_akhir = null;
    if (full.qty === null || full.qty === undefined) throw new Bad("Kolom QTY wajib diisi (tanpa jalur, qty diisi langsung).");
  }
  if (!(Number(full.qty) > 0)) throw new Bad("Qty harus lebih dari 0.");
  // PENERIMAAN hanya menambah stok Ke; stok storage asal tidak berkurang.
  // Ledger FT: keluar = qtyFlow + transferOut. Jadi TRANSFER benar hanya bila
  // keluarnya belum tercatat di flowmeter asal. Bila sudah tercatat, TRANSFER
  // memotong dua kali; jalan pengecualian terkontrol adalah flag sudah_flowmeter
  // khusus ADMIN/SCM/GL, tercatat di audit_log + penanda keterangan.
  if (full.jenis === "PASOK" && full.sumber === "UNIT") {
    const asal = await storageSumberKita(client, full.unit_sumber);
    if (asal) {
      const pesan = `Sumber ${asal.kode} adalah storage kita: PENERIMAAN hanya menambah stok ${full.ke}, stok ${asal.kode} tidak berkurang. ` +
        `Kalau keluarnya BELUM tercatat di flowmeter ${asal.kode}, pakai TRANSFER Dari ${asal.kode} ke ${full.ke}. ` +
        `Kalau SUDAH tercatat di flowmeter, jangan TRANSFER karena keluarnya dobel; ADMIN/SCM/GL centang "sudah tercatat di flowmeter" di form ini.`;
      if (o.sudah_flowmeter) {
        if (!staffGeneral) throw new Bad("Centang sudah tercatat di flowmeter hanya untuk ADMIN/SCM/GL Mode General. " + pesan);
        const tanda = `[Sudah tercatat di flowmeter ${asal.kode}]`;
        if (!String(full.keterangan || "").includes(tanda)) full.keterangan = (tanda + " " + String(full.keterangan || "")).trim();
      } else {
        const sama = (a, b) => String(a ?? "") === String(b ?? "");
        const angkaSama = (a, b) => Number(a ?? 0) === Number(b ?? 0);
        const editKeteranganSaja = old && old.jenis === "PASOK" && old.sumber === "UNIT" && old.unit_sumber === full.unit_sumber
          && sama(String(old.tanggal || "").slice(0, 10), full.tanggal) && angkaSama(old.shift, full.shift) && sama(old.ke, full.ke)
          && angkaSama(old.qty, full.qty) && sama(old.jalur, full.jalur)
          && angkaSama(old.flow_awal, full.flow_awal) && angkaSama(old.flow_akhir, full.flow_akhir);
        if (!editKeteranganSaja) throw new Bad(pesan);
      }
    }
  }
  // Nomor BA limbah otomatis bila kosong: NN/BA/PPA-FA-LOG/<bulan romawi>/<tahun>,
  // urut per tahun tanggal BA (advisory lock pemanggil menjaga dari dobel bersamaan).
  if (full.jenis === "LIMBAH" && !full.no_dokumen) {
    const th = String(full.tanggal).slice(0, 4), bl = Number(String(full.tanggal).slice(5, 7));
    const rom = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"][bl - 1];
    const c = (await client.query("SELECT count(*)::int AS n FROM non_po_movements WHERE jenis='LIMBAH' AND deleted_at IS NULL AND extract(year FROM tanggal)=$1 AND ($2::uuid IS NULL OR id<>$2)", [Number(th), old ? old.id : null])).rows[0];
    full.no_dokumen = String((c ? c.n : 0) + 1).padStart(2, "0") + "/BA/PPA-FA-LOG/" + rom + "/" + th;
  }
  const vals = COLS.map((k) => (full[k] === undefined ? null : full[k]));
  let row;
  if (old) {
    row = (await client.query(`UPDATE non_po_movements SET ${COLS.map((k, i) => `${k}=$${i + 1}`).join(",")}, updated_by=$${COLS.length + 1}, updated_at=now() WHERE id=$${COLS.length + 2} RETURNING id`,
      [...vals, user.id, old.id])).rows[0];
  } else {
    row = (await client.query(`INSERT INTO non_po_movements (${COLS.join(",")}, created_by) VALUES (${COLS.map((_, i) => "$" + (i + 1)).join(",")}, $${COLS.length + 1}) RETURNING id`,
      [...vals, user.id])).rows[0];
  }
  if (!row) throw new Error("INSERT/UPDATE non_po_movements tidak mengembalikan baris");
  await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'non_po_movements',$3,$4)",
    [user.id, old ? "UBAH" : "TAMBAH", row.id, o]);
  return (await client.query(`${SELECT} WHERE n.id=$1`, [row.id])).rows[0];
}

export function nonpoRouter({ pool, auth, wrap }) {
  const r = Router();
  r.use(auth());

  r.get("/NONPO", wrap(async (req, res) => {
    if (blockNonPoRead(req, res)) return;
    const { from, to, jenis, q } = req.query;
    if ((from && !isDate(from)) || (to && !isDate(to))) return res.status(400).json({ error: "from/to harus YYYY-MM-DD" });
    const w = ["n.deleted_at IS NULL"], p = [];
    if (from) { p.push(from); w.push(`n.tanggal >= $${p.length}`); }
    if (to) { p.push(to); w.push(`n.tanggal <= $${p.length}`); }
    if (jenis === "TRANSFER" || jenis === "PASOK" || jenis === "LIMBAH") { p.push(jenis); w.push(`n.jenis = $${p.length}`); }
    if (q) { p.push(`%${String(q).trim()}%`); w.push(`(n.no_dokumen ILIKE $${p.length} OR n.alasan ILIKE $${p.length} OR n.unit_sumber ILIKE $${p.length} OR n.dari ILIKE $${p.length} OR n.ke ILIKE $${p.length})`); }
    try {
      const { rows } = await pool.query(`${SELECT} WHERE ${w.join(" AND ")} ORDER BY n.tanggal DESC, n.shift DESC, n.created_at DESC LIMIT 5000`, p);
      res.json({ table: "NONPO", rows: await isiNamaGl(pool, rows) });
    } catch (e) { if (tableNotReady(e)) return res.json({ table: "NONPO", rows: [] }); throw e; }
  }));

  r.post("/NONPO", wrap(async (req, res) => {
    if (!canWriteNonPo(req.user)) return res.status(403).json({ error: refuseNonPo(req.user) });
    const recs = Array.isArray(req.body) ? req.body : [req.body];
    if (!recs.length || recs.length > 200) return res.status(400).json({ error: "1-200 record per kiriman" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('non_po_movements'))");
      const saved = [];
      for (const rec of recs) {
        const row = await saveNonPo(client, rec, req.user);
        if (rec && (rec.DRAFT_ID || rec.draft_id)) await dropNonPoDraftAfterSave(client, rec.DRAFT_ID || rec.draft_id, req.user, row.id);
        saved.push(row);
      }
      await client.query("COMMIT");
      res.json({ saved });
    } catch (e) {
      await client.query("ROLLBACK");
      if (e instanceof Bad) return res.status(400).json({ error: e.message });
      if (tableNotReady(e)) return nonpoNotReady(res);
      if (e.code === "23503") return res.status(400).json({ error: "Referensi tidak ditemukan (storage/jalur/unit belum terdaftar)." });
      if (e.code === "23514" || e.code === "23502") return res.status(503).json({ error: "Skema Non-PO belum lengkap. Minta Nanas jalankan migrasi db/029_nonpo_limbah.sql dan db/040_nonpo_transaksi.sql lalu coba lagi." });
      throw e;
    } finally { client.release(); }
  }));

  r.delete("/NONPO/:id", wrap(async (req, res) => {
    if (!canWriteNonPo(req.user)) return res.status(403).json({ error: refuseNonPo(req.user) });
    if (!uuidRe.test(req.params.id)) return res.status(400).json({ error: "ID Non-PO tidak valid." });
    try {
      const cek = (await pool.query("SELECT to_jsonb(n)->>'approved_at' AS a FROM non_po_movements n WHERE id=$1 AND deleted_at IS NULL", [req.params.id])).rows[0];
      if (cek && cek.a) return res.status(400).json({ error: "Transaksi sudah di-approve, tidak bisa dihapus. Minta GL batalkan approve dulu." });
      const hit = (await pool.query("UPDATE non_po_movements SET deleted_at=now() WHERE id=$1 AND deleted_at IS NULL RETURNING id, tanggal, jenis, dari, ke, qty", [req.params.id])).rows[0];
      if (!hit) return res.status(404).json({ error: "Data tidak ditemukan (mungkin sudah dihapus)." });
      await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'HAPUS','non_po_movements',$2,$3)", [req.user.id, hit.id, hit]);
      res.json({ ok: true });
    } catch (e) { if (tableNotReady(e)) return nonpoNotReady(res); throw e; }
  }));

  // approve GL: nomor BA dibuat saat approve; {batal:true} melepas approve supaya bisa dikoreksi
  r.post("/NONPO/:id/approve", wrap(async (req, res) => {
    if (!canApproveNonPo(req.user)) return res.status(403).json({ error: "Hanya GL Fuel (Mode General) yang bisa approve transaksi Non-PO." });
    if (!uuidRe.test(req.params.id)) return res.status(400).json({ error: "ID Non-PO tidak valid." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('non_po_movements'))");
      const no_ba = await approveTransaksi(client, req.params.id, req.user, (req.body || {}).batal === true);
      await client.query("COMMIT");
      res.json({ ok: true, no_ba });
    } catch (e) {
      await client.query("ROLLBACK");
      if (e instanceof Bad) return res.status(400).json({ error: e.message });
      if (tableNotReady(e)) return nonpoNotReady(res);
      throw e;
    } finally { client.release(); }
  }));

  // ---- foto opsional (slot 1-3, JPEG, pola ftphoto.js; slot 3 sejak db/040) ----
  const slotOf = (v) => (["1", "2", "3"].includes(v) ? Number(v) : 0);
  r.post("/NONPO/:id/foto/:slot", wrap(async (req, res) => {
    if (!canWriteNonPo(req.user)) return res.status(403).json({ error: refuseNonPo(req.user) });
    const slot = slotOf(req.params.slot);
    if (!slot || !uuidRe.test(req.params.id)) return res.status(400).json({ error: "Slot atau ID tidak valid." });
    const buf = Buffer.from(String((req.body && req.body.image) || "").replace(/^data:image\/\w+;base64,/, ""), "base64");
    if (buf.length < 100) return res.status(400).json({ error: "Foto rusak (terlalu kecil)." });
    if (buf.length > 6 * 1024 * 1024) return res.status(413).json({ error: "Foto terlalu besar (maks 6 MB)." });
    if (!(buf[0] === 0xff && buf[1] === 0xd8)) return res.status(400).json({ error: "Foto harus JPEG." });
    try {
      const row = (await pool.query("SELECT tanggal::text AS t, to_jsonb(n)->>'approved_at' AS a FROM non_po_movements n WHERE id=$1 AND deleted_at IS NULL", [req.params.id])).rows[0];
      if (!row) return res.status(404).json({ error: "Data Non-PO tidak ditemukan." });
      if (row.a) return res.status(400).json({ error: "Transaksi sudah di-approve, foto tidak bisa diganti." });
      const rel = path.join("nonpo", row.t.slice(0, 4), row.t.slice(5, 7), `${req.params.id}-${slot}.jpg`);
      await store.put(rel, buf, { contentType: "image/jpeg" });
      await pool.query("INSERT INTO non_po_photos (non_po_id, slot, foto_path) VALUES ($1,$2,$3) ON CONFLICT (non_po_id, slot) DO UPDATE SET foto_path=EXCLUDED.foto_path",
        [req.params.id, slot, rel]);
      await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'foto','non_po_movements',$2,$3)",
        [req.user.id, req.params.id, { slot, path: rel, bytes: buf.length }]);
      res.json({ ok: true, slot });
    } catch (e) { if (tableNotReady(e) || e.code === "23514") return nonpoNotReady(res); throw e; }
  }));

  r.get("/NONPO/:id/foto/:slot", wrap(async (req, res, next) => {
    if (blockNonPoRead(req, res)) return;
    const slot = slotOf(req.params.slot);
    if (!slot || !uuidRe.test(req.params.id)) return res.status(400).json({ error: "Slot atau ID tidak valid." });
    let row;
    try { row = (await pool.query("SELECT foto_path AS f FROM non_po_photos WHERE non_po_id=$1 AND slot=$2", [req.params.id, slot])).rows[0]; }
    catch (e) { if (tableNotReady(e)) return nonpoNotReady(res); throw e; }
    if (!row || !row.f) return res.status(404).json({ error: "Belum ada foto." });
    res.set("Cache-Control", "private, max-age=300").type("image/jpeg");
    store.send(res, row.f, () => res.status(404).json({ error: "File foto tidak ada." }), next);
  }));
  return r;
}
