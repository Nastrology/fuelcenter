// Closing maintank: stok maintank akhir shift (sounding) dari penerima lapangan (Mode Receiving) atau staf di Mode General.
// Disimpan ke fs_soundings (kunci tanggal + shift + storage), tabel yang sama dengan menu Input sounding, jadi ledger,
// Dashboard Tangki dan laporan langsung memakainya. Liter dihitung di server dari tabel tera (penerima lapangan tidak
// bisa membuka tabel tera); qty manual hanya dipakai bila tabel tera maintank itu belum ada / dip di luar tabel.
import { Router } from "express";
import { fieldReceiver, STAFF } from "./receiving.js";
import { teraQty } from "./tera.js";
import { appCfg, shiftOf, nowWaktu, prevDate, APP_DEFAULT } from "./appcfg.js";
import { Bad, isDate, toNum } from "./util.js";
import { toLedgerInput } from "./fuel.js";
import { ledger } from "./ledger.js";

/** Siapa boleh input closing: penerima lapangan (FUELMAN + RECEIVING + boleh_terima) atau ADMIN/SCM/GL di Mode General. */
export const bolehClosing = (u) => fieldReceiver(u) || (!!u && u.mode === "GENERAL" && STAFF.includes(u.role));

/** Slot shift sekarang dan slot sebelumnya (closing shift 2 bisa diisi sesudah pergantian shift). */
export function slotClosing(nowMs = Date.now(), cfg = APP_DEFAULT) {
  const cur = shiftOf(nowWaktu(nowMs), cfg);
  const now = { tanggal: cur.tanggal, shift: cur.shift };
  const prev = cur.shift === 2 ? { tanggal: cur.tanggal, shift: 1 } : { tanggal: prevDate(cur.tanggal), shift: 2 };
  return { now, prev };
}
const slotNo = (s) => Math.round(Date.parse(`${s.tanggal}T00:00:00Z`) / 86400000) * 2 + (Number(s.shift) - 1);

/**
 * Normalisasi + cek input closing. Penerima lapangan: hanya slot sekarang atau slot sebelumnya.
 * Staf: tanggal bebas asal tidak melewati slot sekarang. Kembalikan {tanggal, shift, storage, sounding, temp, qty, keterangan}.
 */
export function cleanClosing(body, user, slots) {
  const b = body || {};
  const storage = String(b.storage ?? "").trim().toUpperCase();
  if (!storage) throw new Bad("Pilih maintank.");
  const tanggal = String(b.tanggal ?? "").slice(0, 10) || slots.now.tanggal;
  if (!isDate(tanggal)) throw new Bad("Tanggal tidak valid.");
  const shift = b.shift === undefined || b.shift === null || b.shift === "" ? slots.now.shift : Number(b.shift);
  if (shift !== 1 && shift !== 2) throw new Bad("Shift harus 1 atau 2.");
  const slot = { tanggal, shift };
  if (slotNo(slot) > slotNo(slots.now)) throw new Bad("Shift ini belum berjalan. Closing hanya untuk shift yang sedang atau sudah berjalan.");
  if (fieldReceiver(user) && slotNo(slot) !== slotNo(slots.now) && slotNo(slot) !== slotNo(slots.prev)) {
    throw new Bad(`Closing hanya untuk shift sekarang (${slots.now.tanggal} shift ${slots.now.shift}) atau shift sebelumnya (${slots.prev.tanggal} shift ${slots.prev.shift}).`);
  }
  const sounding = toNum(b.sounding);
  if (sounding === null) throw new Bad("Sounding (cm) wajib diisi.");
  if (sounding < 0) throw new Bad("Sounding tidak boleh negatif.");
  const temp = toNum(b.temp);
  const qty = toNum(b.qty);
  if (qty !== null && qty < 0) throw new Bad("Qty tidak boleh negatif.");
  const keterangan = String(b.keterangan ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;
  return { tanggal, shift, storage, sounding, temp, qty, keterangan };
}

/** Liter closing: dari tabel tera bila ada; qty manual hanya bila tera tidak memberi angka. */
export function pilihQty(qtyTera, qtyManual) {
  if (qtyTera !== null && qtyTera !== undefined) return { qty: qtyTera, sumber: "tera" };
  if (qtyManual !== null && qtyManual !== undefined) return { qty: qtyManual, sumber: "manual" };
  throw new Bad("Tabel tera maintank ini belum ada atau sounding di luar tabel. Isi Qty (L) manual.");
}

/** Stock buku akhir slot (sebelum dibandingkan dengan sounding) dari ledger. Null bila slot tidak ada. */
export function akhirBukuSlot(L, storage, tanggal, shift) {
  const slots = (L[storage] || { slots: [] }).slots || [];
  const o = slots.find((x) => x.d === tanggal && Number(x.s) === Number(shift));
  if (!o) return null;
  const v = Number(o.akhir);
  return Number.isFinite(v) ? v : null;
}

const ROW = `SELECT s.id, s.storage, to_char(s.tanggal,'YYYY-MM-DD') tanggal, s.shift, s.sounding::float sounding, s.qty::float qty,
  s.temp::float temp, s.keterangan, s.created_by, cu.nama created_by_name, uu.nama updated_by_name, s.created_at, s.updated_at
  FROM fs_soundings s LEFT JOIN users cu ON cu.id=s.created_by LEFT JOIN users uu ON uu.id=s.updated_by`;

export function closingRouter({ pool, auth, wrap }) {
  const r = Router();
  const deny = (res) => res.status(403).json({ error: "Closing maintank hanya untuk penerima lapangan (Mode Receiving) atau ADMIN/SCM/GL di Mode General." });

  // slot yang boleh diisi + maintank aktif + closing yang sudah ada di dua slot itu
  r.get("/", auth(), wrap(async (req, res) => {
    if (!bolehClosing(req.user)) return deny(res);
    const slots = slotClosing(Date.now(), await appCfg(pool));
    const maintank = (await pool.query("SELECT kode FROM storages WHERE jenis='MAINTANK' AND aktif ORDER BY urut NULLS LAST, kode")).rows.map((x) => x.kode);
    const { rows } = await pool.query(
      `${ROW} WHERE s.deleted_at IS NULL AND s.storage = ANY($1::text[]) AND ((s.tanggal=$2 AND s.shift=$3) OR (s.tanggal=$4 AND s.shift=$5))
       ORDER BY s.tanggal DESC, s.shift DESC, s.storage`,
      [maintank, slots.now.tanggal, slots.now.shift, slots.prev.tanggal, slots.prev.shift]);
    res.json({ slots, maintank, rows: rows.map((x) => ({ ...x, milik_saya: x.created_by === req.user.id, created_by: undefined })) });
  }));

  r.post("/", auth(), wrap(async (req, res) => {
    if (!bolehClosing(req.user)) return deny(res);
    const field = fieldReceiver(req.user);
    const slots = slotClosing(Date.now(), await appCfg(pool));
    let o;
    try { o = cleanClosing(req.body, req.user, slots); } catch (e) { if (e instanceof Bad) return res.status(400).json({ error: e.message }); throw e; }
    const st = (await pool.query("SELECT kode FROM storages WHERE kode=$1 AND jenis='MAINTANK' AND aktif", [o.storage])).rows[0];
    if (!st) return res.status(400).json({ error: `${o.storage} bukan maintank aktif.` });
    let q;
    try { q = pilihQty(await teraQty(pool, o.storage, o.sounding, o.temp), o.qty); } catch (e) { if (e instanceof Bad) return res.status(400).json({ error: e.message }); throw e; }
    const client = await pool.connect();
    let saved;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('fs_soundings'))");
      const old = (await client.query("SELECT s.*, cu.nama created_by_name FROM fs_soundings s LEFT JOIN users cu ON cu.id=s.created_by WHERE s.tanggal=$1 AND s.shift=$2 AND s.storage=$3 AND s.deleted_at IS NULL",
        [o.tanggal, o.shift, o.storage])).rows[0];
      if (old && field && old.created_by !== req.user.id) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: `Closing ${o.storage} ${o.tanggal} shift ${o.shift} sudah diisi oleh ${old.created_by_name || "user lain"}. Minta GL/admin mengubahnya lewat Mode General.` });
      }
      const data = { tanggal: o.tanggal, shift: o.shift, storage: o.storage, sounding: o.sounding, temp: o.temp, qty: q.qty, keterangan: o.keterangan };
      let id;
      if (old) {
        id = (await client.query("UPDATE fs_soundings SET sounding=$1, temp=$2, qty=$3, keterangan=$4, updated_by=$5, updated_at=now() WHERE id=$6 RETURNING id",
          [data.sounding, data.temp, data.qty, data.keterangan, req.user.id, old.id])).rows[0].id;
      } else {
        id = (await client.query("INSERT INTO fs_soundings (tanggal, shift, storage, sounding, temp, qty, keterangan, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [data.tanggal, data.shift, data.storage, data.sounding, data.temp, data.qty, data.keterangan, req.user.id])).rows[0].id;
      }
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'fs_soundings',$3,$4)",
        [req.user.id, old ? "UBAH" : "TAMBAH", String(id), { ...data, _closing: true, _qty_sumber: q.sumber }]);
      await client.query("COMMIT");
      saved = (await pool.query(`${ROW} WHERE s.id=$1`, [id])).rows[0];
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      if (e.code === "23505") return res.status(409).json({ error: "Closing shift ini baru saja diisi orang lain. Muat ulang." });
      throw e;
    } finally { client.release(); }
    // stock buku slot itu untuk ditampilkan sebagai selisih (sounding - buku); gagal hitung tidak membatalkan simpan
    let akhirBuku = null;
    try { const L = ledger(await toLedgerInput(pool), o.tanggal, o.tanggal); akhirBuku = akhirBukuSlot(L, o.storage, o.tanggal, o.shift); } catch { /* biarkan null */ }
    res.json({ saved: { ...saved, created_by: undefined }, qty_sumber: q.sumber, akhir_buku: akhirBuku,
      selisih: akhirBuku === null ? null : q.qty - akhirBuku, baru: !saved.updated_at });
  }));
  return r;
}
