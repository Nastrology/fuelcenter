// BAST PO Kapal: catatan BAST per PO (settings BAST_HISTORI) dan file yang sudah ditandatangani.
// File disimpan di baris settings sendiri (BAST_FILE:<id>), supaya daftar BAST tetap ringan. File lama yang masih menempel
// di daftar tetap terbaca. Semua tulis lewat satu kunci, jadi dua admin yang menyimpan bersamaan tidak saling menimpa.
import { Bad, isDate } from "./util.js";

const KEY = "BAST_HISTORI", fileKey = (id) => "BAST_FILE:" + id;
const MAX_DATA = 8.4 * 1024 * 1024;   // file 6 MB dalam base64
const S = (v, n = 120) => String(v ?? "").trim().slice(0, n);
export const bastMeta = (x) => ({ ...x, feedback: x.feedback ? { name: x.feedback.name, type: x.feedback.type } : null });

export function bastClean(x) {
  const o = { id: S(x && x.id, 60), dibuat: S(x && x.dibuat, 10), dari: S(x && x.dari, 10), sampai: S(x && x.sampai, 10), noPo: S(x && x.noPo, 40),
    kapal: S(x && x.kapal), gl: S(x && x.gl), buat: S(x && x.buat), supplier: S(x && x.supplier), dept: S(x && x.dept) };
  if (!/^[A-Za-z0-9_-]+$/.test(o.id)) throw new Bad("ID BAST tidak valid.");
  if (!o.noPo) throw new Bad("No. PO wajib diisi.");
  if (!isDate(o.dari) || !isDate(o.sampai) || o.sampai < o.dari) throw new Bad("Periode BAST tidak valid.");
  return o;
}
export function bastFile(f) {
  const data = String((f && f.data) || ""), m = data.match(/^data:(application\/pdf|image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/=]+$/);
  if (!m) throw new Bad("File BAST harus PDF atau foto (JPG, PNG).");
  if (data.length > MAX_DATA) throw new Bad("File BAST terlalu besar, maksimal 6 MB.");
  return { name: S(f.name, 160) || "BAST", type: m[1], data };
}
/** Penerimaan ber-PO. Diterima = flow akhir - flow awal, sama dengan daftar penerimaan dan cetakan (bukan kolom qty_flow tersimpan). */
export async function bastPenerimaan(q, noPo = null) {
  return (await q.query(`SELECT id::text AS id, no_po, to_char(tanggal,'YYYY-MM-DD') AS tanggal, coalesce(kapasitas,0)::float AS kirim,
    (coalesce(flow_akhir,0) - coalesce(flow_awal,0))::float AS terima FROM receivings
    WHERE deleted_at IS NULL AND no_po IS NOT NULL AND ($1::text IS NULL OR no_po=$1) ORDER BY tanggal`, [noPo])).rows;
}
export async function bacaBast(q) {
  const r = (await q.query("SELECT value FROM settings WHERE key=$1", [KEY])).rows[0];
  return r && Array.isArray(r.value) ? r.value : [];
}
/** Total dibulatkan per hari, seperti tabel di cetakan BAST. */
export function bastJumlah(rows) {
  const h = {};
  for (const r of rows) { const x = (h[r.tanggal] = h[r.tanggal] || [0, 0]); x[0] += r.kirim; x[1] += r.terima; }
  return Object.values(h).reduce((a, x) => ({ kirim: a.kirim + Math.round(x[0]), terima: a.terima + Math.round(x[1]) }), { kirim: 0, terima: 0 });
}
/** id penerimaan -> BAST-nya. BAST menyimpan daftar penerimaannya (recv); catatan lama tanpa daftar memakai periode. */
export function bastPeta(rows, list) {
  const m = new Map();
  for (const x of list) for (const id of x.recv || []) if (!m.has(id)) m.set(id, x);
  const lama = list.filter((x) => !x.recv);
  for (const r of rows) if (!m.has(r.id)) { const x = lama.find((y) => y.noPo === r.no_po && r.tanggal >= y.dari && r.tanggal <= y.sampai); if (x) m.set(r.id, x); }
  return m;
}
/** Penerimaannya diedit, digeser tanggalnya, atau dihapus sesudah BAST dibuat? Catatan lama tanpa angka tidak bisa dinilai. */
export function bastBeda(x, rows, peta) {
  if (x.terima == null) return false;
  const isi = rows.filter((r) => peta.get(r.id) === x), t = bastJumlah(isi);
  if (isi.some((r) => r.tanggal < x.dari || r.tanggal > x.sampai)) return true;   // tanggalnya digeser keluar periode BAST
  return Math.abs(t.kirim - x.kirim) >= 1 || Math.abs(t.terima - x.terima) >= 1;
}
/** Ringkasan satu PO untuk Monitoring PO. Tanggal dihitung sudah BA bila semua penerimaan hari itu masuk BAST. */
export function bastRingkas(rows, list) {
  const peta = bastPeta(rows, list), hari = [...new Set(rows.map((r) => r.tanggal))].sort();
  const sisa = hari.filter((d) => rows.some((r) => r.tanggal === d && !peta.has(r.id))), ttd = list.filter((x) => !x.feedback).length;
  return { ...bastJumlah(rows), terakhir: hari[hari.length - 1] || null, hari: hari.length, sisa, ttd, jumlah: list.length,
    beda: list.some((x) => bastBeda(x, rows, peta)), st: sisa.length ? "siap" : ttd ? "ttd" : list.length ? "selesai" : "kosong" };
}
/** Ringkasan semua PO: Map no_po -> bastRingkas. */
export async function bastSemua(q) {
  const [rows, list] = [await bastPenerimaan(q), await bacaBast(q)], r = new Map(), l = new Map(), out = new Map();
  const isi = (m, k, v) => (m.has(k) ? m.get(k).push(v) : m.set(k, [v]));
  rows.forEach((x) => isi(r, x.no_po, x)); list.forEach((x) => isi(l, x.noPo, x));
  for (const k of new Set([...r.keys(), ...l.keys()])) out.set(k, bastRingkas(r.get(k) || [], l.get(k) || []));
  return out;
}
/** Satu PO: penerimaan mana masuk BAST mana, dan daftar BAST-nya. */
export async function bastSatu(q, noPo) {
  const rows = await bastPenerimaan(q, noPo), list = (await bacaBast(q)).filter((x) => x.noPo === noPo), peta = bastPeta(rows, list);
  return { ba: Object.fromEntries([...peta].map(([id, x]) => [id, x.id])), bast: list.map((x) => ({ ...bastMeta(x), beda: bastBeda(x, rows, peta) })) };
}
/** Penerimaan untuk satu BAST: yang dicentang, atau semua yang belum masuk BAST lain dalam periode. */
export function bastPilih(x, recv, rows, lain) {
  const peta = bastPeta(rows, lain);
  if (recv) {
    const pilih = rows.filter((r) => recv.includes(r.id));
    if (!pilih.length || pilih.length !== new Set(recv).size) throw new Bad("Ada penerimaan yang sudah berubah atau dihapus. Buka ulang PO-nya.");
    if (pilih.some((r) => peta.has(r.id))) throw new Bad("Ada penerimaan yang sudah masuk BAST lain. Buka ulang PO-nya.");
    return pilih;
  }
  const masuk = rows.filter((r) => r.tanggal >= x.dari && r.tanggal <= x.sampai), bebas = masuk.filter((r) => !peta.has(r.id));
  if (!bebas.length) throw new Bad(masuk.length ? "Semua penerimaan pada periode itu sudah masuk BAST lain." : `Tidak ada penerimaan PO ${x.noPo} pada periode itu.`);
  return bebas;
}

export function bastRoutes(r, { pool, auth, wrap, admin, bad, getSetting, putSetting, blockReceivingMode }) {
  const baca = bacaBast;
  /** fn(list, client) mengembalikan {list, log}; baca-ubah-tulis dalam satu transaksi terkunci. */
  const ubah = (res, req, fn) => (async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtext('bast_histori'))");
      const { list, log } = await fn(await baca(c), c);
      await putSetting(c, KEY, list);
      await c.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'UBAH','settings',$2)", [req.user.id, { BAST_HISTORI: list.length, ...log }]);
      await c.query("COMMIT");
      res.json(list.map(bastMeta));
    } catch (e) { await c.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { c.release(); }
  })();
  /** Catatan BAST + penerimaannya. Angka web saat dibuat ikut disimpan, untuk tahu bila penerimaan diubah sesudah itu. */
  const isi = async (c, b, list) => {
    const lama = list.find((y) => y.id === (b || {}).id), x = bastClean(b), rows = await bastPenerimaan(c, x.noPo);
    if (lama && lama.noPo !== x.noPo) throw new Bad("No. PO pada BAST yang sudah tersimpan tidak bisa diganti.");
    let recv = Array.isArray(b.recv) ? b.recv.slice(0, 2000).map(String) : null;
    // edit nama/kapal tanpa mengubah periode: daftar penerimaannya tetap (yang sudah dihapus dilepas)
    if (!recv && lama && lama.recv && lama.dari === x.dari && lama.sampai === x.sampai) recv = lama.recv.filter((id) => rows.some((r) => r.id === id));
    const pilih = bastPilih(x, recv, rows, list.filter((y) => y.id !== x.id)), tgl = pilih.map((r) => r.tanggal).sort();
    // file bertanda tangan memuat angka lama: edit nama kapal tidak boleh menghapus tanda "Angka berubah"
    const tetap = lama && lama.feedback && lama.terima != null && lama.dari === x.dari && lama.sampai === x.sampai;
    const angka = tetap ? { kirim: lama.kirim, terima: lama.terima } : bastJumlah(pilih);
    return { ...x, dari: tgl[0], sampai: tgl[tgl.length - 1], dibuat: (lama && lama.dibuat) || x.dibuat, recv: pilih.map((r) => r.id), ...angka, feedback: (lama && lama.feedback) || null };
  };
  const pasang = (list, x) => (list.some((y) => y.id === x.id) ? list.map((y) => (y.id === x.id ? x : y)) : [x, ...list]);

  r.get("/bast", auth(), wrap(async (req, res) => { if (blockReceivingMode(req, res)) return; res.json((await baca(pool)).map(bastMeta)); }));
  r.get("/bast/feedback/:id", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const x = (await baca(pool)).find((y) => y.id === req.params.id);
    const f = x && x.feedback && (x.feedback.data ? x.feedback : await getSetting(pool, fileKey(x.id)));
    if (!f) return bad(res, "File BAST belum ada.", 404);
    res.json(f);
  }));
  r.post("/bast/simpan", ...admin, wrap((req, res) => ubah(res, req, async (list, c) => {
    const b = (req.body || {}).item || {}, x = await isi(c, b, list);
    return { list: pasang(list, x), log: { simpan: x.id, noPo: x.noPo } };
  })));
  r.post("/bast/file", ...admin, wrap((req, res) => ubah(res, req, async (list, c) => {
    const b = req.body || {}, f = bastFile(b.file), id = S((b.item || {}).id, 60), lama = list.find((y) => y.id === id);
    const x = lama ? { ...lama } : await isi(c, b.item, list);   // BAST yang dibuat di luar web: catatannya dibuat saat upload
    if (lama) { const rows = await bastPenerimaan(c, lama.noPo), peta = bastPeta(rows, list); Object.assign(x, bastJumlah(rows.filter((r) => peta.get(r.id) === lama))); }
    await putSetting(c, fileKey(x.id), f);
    x.feedback = { name: f.name, type: f.type };
    return { list: pasang(list, x), log: { upload: x.id, noPo: x.noPo, file: f.name } };
  })));
  r.post("/bast/hapus", ...admin, wrap((req, res) => ubah(res, req, async (list, c) => {
    const id = S((req.body || {}).id, 60), x = list.find((y) => y.id === id);
    if (!x) throw new Bad("BAST tidak ditemukan (mungkin sudah dihapus).");
    await c.query("DELETE FROM settings WHERE key=$1", [fileKey(id)]);
    return { list: list.filter((y) => y.id !== id), log: { hapus: id, noPo: x.noPo } };
  })));
}
