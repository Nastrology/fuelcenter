// Fuel input tables (port of FUEL.TABLES / fuClean_ / fuSaveMany_ / apiFuel* from Fuel.gs.txt)
import { bastSemua, bastSatu } from "./bast.js";
import { Router } from "express";
import { ledger, MAINTANK } from "./ledger.js";
import { Bad, isDate, toNum, uuidRe, makassarToday, STORAGE_CODE_RE, blockReceivingMode } from "./util.js";
import { teraFill, teraTable } from "./tera.js";
import { receivingRouter, fieldReceiver } from "./receiving.js";
import { nonpoRouter } from "./nonpo.js";
import { resolveJalur, fmAwalFor } from "./jalur.js";
import { transferPrep, transferEnforce, TRANSFER_META } from "./transfer.js";
import { keyAdd } from "./ledger.js";
import { canonFt, isFtAlias, FT_26 } from "./ftalias.js";

const DEFAULT_FT = FT_26;

// name -> db column, type; key = natural key used for upsert (matches the partial unique indexes)
const T = {
  // key = unique index transfers_kunci (db/009): two jalur from the same tandon may both start at the same flow; jalur may be NULL (NULLS NOT DISTINCT)
  TRANSFER: { table: "transfers", audit: true, soft: true, key: ["tanggal", "dari", "jalur", "flow_awal"], keyOptional: true, keyNullable: ["jalur"],
    req: ["tanggal", "shift", "pengisian", "dari", "ke"], mode: "TRANSFER", cols: {
      tanggal: "date", shift: "int", pengisian: "int", dari: "code", ke: "code", jalur: "text", flow_awal: "num", flow_akhir: "num",
      snd_awal: "num", qty_awal: "num", snd_akhir: "num", qty_akhir: "num", qty: "num", keterangan: "text", approval_gl: "text", alasan_gl: "text",
      flow_prev: "num", rev_alasan: "text", rev_gl: "text" } },
  FT: { table: "ft_reports", audit: true, soft: true, key: ["tanggal", "shift", "pengisian", "ft"],
    req: ["tanggal", "shift", "pengisian", "ft"], cols: {
      tanggal: "date", shift: "int", pengisian: "int", ft: "code", transfer_in: "num", flow_awal: "num", flow_akhir: "num",
      groundtest: "num", transfer_out: "num", sounding: "num", sounding_qty: "num", keterangan: "text" } },
  SOUNDING: { table: "fs_soundings", audit: true, soft: true, key: ["tanggal", "shift", "storage"],
    req: ["tanggal", "shift", "storage"], cols: {
      tanggal: "date", shift: "int", storage: "code", sounding: "num", qty: "num", temp: "num", terima_lain: "num", keluar_lain: "num", keterangan: "text" } },
  LOKASI: { table: "ft_locations", soft: true, owner: true, key: ["tanggal", "shift", "ft"], req: ["tanggal", "shift", "ft"], cols: {
    tanggal: "date", shift: "int", ft: "code", lokasi: "text" } },
  STOCK_AWAL: { table: "stock_openings", soft: true, key: ["storage", "tanggal"], req: ["storage", "tanggal", "qty"], cols: {
    storage: "code", tanggal: "date", sounding: "num", qty: "num", keterangan: "text" } },
  STORAGE: { table: "storages", pk: "kode", key: ["kode"], req: ["kode", "jenis"], cols: {
    kode: "code", jenis: "code", keterangan: "text", aktif: "bool", urut: "int" } },
  PO: { table: "purchase_orders", pk: "no_po", key: ["no_po"], req: ["no_po", "supplier"], cols: {
    no_po: "text", supplier: "code", keterangan: "text", tanggal_po: "date", material: "text",
    qty_po: "num", sisa_po: "num", deletion: "text" } },
};

/** FT -> maintank (pengurasan/hydrotest): jalur opsional, flow opsional. FS10 perlakuannya seperti FT. */
export const isFtToFs = (dari, ke) => /^FS1[1-5]$/.test(String(ke || "")) && !/^FS1[1-5]$/.test(String(dari || ""));

/** Normalise + validate one record (same rules as fuClean_). Returns {col: value}. */
export function clean(name, rec) {
  const t = T[name], o = {};
  for (const [c, ty] of Object.entries(t.cols)) {
    const v = rec[c];
    if (ty === "date") { const s = v === null || v === undefined ? "" : String(v).slice(0, 10); if (s && !isDate(s)) throw new Bad(`Tanggal tidak valid: ${v}`); o[c] = s || null; }
    else if (ty === "int") { const n = toNum(v); o[c] = n === null ? null : Math.round(n); }
    else if (ty === "num") o[c] = toNum(v);
    else if (ty === "bool") o[c] = v === undefined || v === null || v === "" ? true : !["TIDAK", "FALSE", "0", "NO"].includes(String(v).toUpperCase());
    else { let s = v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim(); if (ty === "code") s = s.toUpperCase(); o[c] = s || null; }
  }
  for (const c of ["dari", "ke", "ft", "storage", "kode"]) if (c in o && o[c]) o[c] = canonFt(o[c]);
  for (const k of t.req) if (o[k] === null || o[k] === undefined) { if (name === "PO" && k === "supplier" && String(o.deletion || "").toUpperCase() === "L") continue; throw new Bad(`Kolom ${k.replace(/_/g, " ").toUpperCase()} wajib diisi.`); }
  if (name === "STORAGE" && !STORAGE_CODE_RE.test(o.kode)) throw new Bad(`Kode storage "${o.kode}" tidak valid: 2–12 karakter (huruf besar, angka, minus), contoh: FS16 atau 2505.`);
  if ("shift" in o && o.shift !== null && o.shift !== 1 && o.shift !== 2) throw new Bad("Shift harus 1 atau 2.");
  if ("pengisian" in o && o.pengisian !== null && o.pengisian !== 1 && o.pengisian !== 2) throw new Bad("Pengisian harus 1 atau 2.");
  if (name === "TRANSFER") {
    if (o.dari === o.ke) throw new Bad("Dari dan Ke tidak boleh sama.");
    if (o.flow_awal !== null && o.flow_akhir !== null && o.flow_akhir < o.flow_awal) throw new Bad("End flow lebih kecil dari start flow.");
    if ((o.flow_awal === null) !== (o.flow_akhir === null)) throw new Bad("Flow awal dan akhir diisi dua-duanya, atau kosongkan dua-duanya dan isi Qty manual.");
    if (o.flow_awal !== null) o.qty = o.flow_akhir - o.flow_awal;
    else if (isFtToFs(o.dari, o.ke) && !(o.qty > 0)) throw new Bad("Qty manual wajib diisi (lebih dari 0) bila flow kosong.");
  }
  if (name === "FT" && o.flow_awal !== null && o.flow_akhir !== null && o.flow_akhir < o.flow_awal) throw new Bad(`Flowmeter akhir lebih kecil dari awal (${o.ft}).`);
  return o;
}

/** Which tables a login mode may touch (same as apiFuelSave / apiFuelDelete). */
// flowmeter work = the Fuel Truck Report page, which saves FT and LOKASI together
const FLOWMETER_TABLES = ["TRANSFER", "FT", "LOKASI"];
export function modeAllows(mode, name, isDelete) {
  if (mode === "TRANSFER") return !isDelete && FLOWMETER_TABLES.includes(name);
  if (mode === "RECEIVING") return false;   // penerima lapangan: lihat receiverTransfer
  return true;
}
/** Form Transfer di web Receiving (30 Des 2026): hanya penerima lapangan, hanya TRANSFER, tanpa hapus. */
export const receiverTransfer = (u, name) => fieldReceiver(u) && name === "TRANSFER";
/** Daftar transfer untuk penerima lapangan: rentang wajib diisi, maksimal 30 hari ke belakang. */
export function receiverRangeError(from, to, today = makassarToday()) {
  if (!from || !to) return "Pilih tanggal transfer dulu.";
  return from < keyAdd(today, -30) || to > today || from > to ? "Daftar transfer di Mode Receiving maksimal 30 hari ke belakang." : null;
}

/** Account-level limit: VIEWER (incl. the APK-SYNC system account) reads only; fuelmen may only enter transfers and flowmeter
 *  (FT report + FT location), never delete; master tables and every delete are for ADMIN / SCM / GL. */
const MASTER_TABLES = ["STORAGE", "PO", "STOCK_AWAL"];
export const ADMIN_ROLES = ["ADMIN", "SCM", "GL"];
export function roleAllows(role, name, isDelete) {
  if (role === "FUELMAN") return !isDelete && FLOWMETER_TABLES.includes(name);
  if (isDelete || MASTER_TABLES.includes(name)) return ADMIN_ROLES.includes(role);
  return ADMIN_ROLES.includes(role);   // VIEWER and anything unknown: read-only
}
const roleDenied = (role) => (role === "FUELMAN" ? "Akun fuelman hanya boleh input Transfer dan Flowmeter (Fuel Truck Report)."
  : ADMIN_ROLES.includes(role) ? "Anda tidak punya izin untuk aksi ini." : "Akun ini hanya bisa melihat data (tidak bisa input/ubah/hapus).");

/** Transfer-mode rows may only be dated today or yesterday (WITA). */
export function transferModeDateOk(tanggal, today = makassarToday()) { return tanggal === today || tanggal === keyAdd(today, -1); }
const same = (a, b) => String(a === null || a === undefined ? "" : a) === String(b === null || b === undefined ? "" : b);

/** HTTP 409 for a duplicate that application logic (not a DB unique index) now guards. */
export class Conflict extends Error { constructor(message) { super(message); this.status = 409; } }

const round2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
/** Upload-transfer replace key: tanggal + FT (ke) + total qty + flow awal + flow akhir.
 *  Flow columns are numeric(14,2), so compare at the stored 2-decimal precision. */
export function transferUploadKey(o) {
  if (!o || !o.tanggal || !o.ke || o.flow_awal === null || o.flow_awal === undefined || o.flow_akhir === null || o.flow_akhir === undefined) return null;
  const flowAwal = round2(o.flow_awal), flowAkhir = round2(o.flow_akhir);
  return { tanggal: String(o.tanggal).slice(0, 10), ke: canonFt(o.ke), totalQty: round2(flowAkhir - flowAwal), flowAwal, flowAkhir };
}
export const sameTransferUploadKey = (a, b) => !!a && !!b && a.tanggal === b.tanggal && a.ke === b.ke &&
  a.totalQty === b.totalQty && a.flowAwal === b.flowAwal && a.flowAkhir === b.flowAkhir;

/** All active rows matching the upload key, oldest first. The caller replaces [0] and reports the rest. */
export async function findTransferUploadMatches(client, o) {
  const k = transferUploadKey({ ...o, ke: canonFt(o.ke) });
  if (!k) return [];
  const { rows } = await client.query(
    `SELECT * FROM transfers
      WHERE tanggal=$1 AND upper(ke)=$2 AND deleted_at IS NULL
        AND flow_awal IS NOT NULL AND flow_akhir IS NOT NULL
        AND round(flow_awal,2)=$3::numeric AND round(flow_akhir,2)=$4::numeric
        AND round(flow_akhir-flow_awal,2)=$5::numeric
      ORDER BY created_at ASC, id ASC`,
    [k.tanggal, k.ke, k.flowAwal, k.flowAkhir, k.totalQty]);
  return rows;
}

/** Old manual/sync duplicate key. The DB unique index was retired for upload replace (db/020),
 *  so non-upload paths enforce it here while holding the transfers advisory lock. */
export async function findTransferNaturalKeyMatch(client, o, excludeId = null) {
  if (!o || o.flow_awal === null || o.flow_awal === undefined) return null;
  const { rows } = await client.query(
    `SELECT * FROM transfers
      WHERE tanggal=$1 AND dari=$2 AND jalur IS NOT DISTINCT FROM $3
        AND round(flow_awal,2)=$4::numeric AND deleted_at IS NULL
        AND ($5::uuid IS NULL OR id <> $5::uuid)
      ORDER BY created_at ASC, id ASC LIMIT 1`,
    [o.tanggal, o.dari, o.jalur || null, round2(o.flow_awal), excludeId]);
  return rows[0] || null;
}

/** Save one already-authorised batch inside the caller's transaction (advisory lock held by caller).
 *  opts.upload=true is only for spreadsheet upload: TRANSFER then replaces by tanggal+KE+total qty+flow awal+akhir
 *  instead of the old manual natural key. Manual/Transfer-mode behaviour is unchanged. */
export async function saveFuelBatch(client, user, name, recs, { upload = false } = {}) {
  const t = T[name];
  const summary = { inserted: 0, replaced: 0, skipped: 0, failed: 0, multiMatch: 0, warnings: [] };
  let cur = null;
  const saved = [];
  try {
    const tmode = user.mode === "TRANSFER";                      // Transfer-mode session (all fuelmen; staff may choose it)
    const rmode = receiverTransfer(user, name);                  // penerima lapangan: form lengkap, tapi data sendiri + hari ini/kemarin saja
    if (rmode) upload = false;
    const uploadTransfer = upload && name === "TRANSFER" && !tmode; // spreadsheet upload only; manual form keeps old key
    const tftTable = tmode && (name === "FT" || name === "LOKASI");   // the FT the login picked is the only FT it may write
    for (const rec0 of recs) {
      let rec = rec0 && typeof rec0 === "object" ? rec0 : {};
      // a Transfer-mode login only chooses the jalur and the readings; everything else is decided here
      if (name === "TRANSFER" && tmode) rec = await transferEnforce(client, user, rec);
      if (tftTable) {
        if (!user.ft) throw new Bad("Pilih FT dulu (tombol Ganti FT di pojok kanan atas).");
        const sent = canonFt(rec.ft || "");
        if (sent && sent !== canonFt(user.ft)) throw new Bad(`Mode Transfer hanya bisa mengisi FT ${user.ft} (FT yang dipilih saat login). Ganti FT dulu bila perlu.`);
        rec = { ...rec, ft: canonFt(user.ft) };
      }
      const meta = rec[TRANSFER_META];                              // only ever set by transferEnforce, never by the request body
      const o = clean(name, rec);
      if (meta && meta.waktu) o.waktu_input = meta.waktu;          // the real moment of entry (not typed by the user)
      if (meta && meta.manualShift) o.keterangan = ("[shift dipilih manual] " + (o.keterangan || "")).trim();
      if (tftTable && !transferModeDateOk(o.tanggal)) throw new Bad("Mode Transfer hanya bisa mengisi data hari ini atau kemarin.");
      if (rmode && !transferModeDateOk(o.tanggal)) throw new Bad("Mode Receiving hanya bisa mengisi transfer hari ini atau kemarin.");
      // same jalur spelling as the master before matching the natural key (resolveJalur below still validates it)
      if (name === "TRANSFER" && o.jalur) { const j = (await client.query("SELECT kode FROM jalur WHERE lower(kode) = lower($1)", [o.jalur])).rows[0]; if (j) o.jalur = j.kode; }
      // find existing: by id/pk, else upload-transfer replace key, else natural key (empty optional part = new row).
      // A NEW Transfer-mode transfer is always inserted: it may never overwrite an existing row through the natural key.
      let old = null, uploadMatches = [];
      if (!t.pk && rec.id !== undefined && rec.id !== null && String(rec.id).trim() !== "" && !uuidRe.test(String(rec.id).trim()))
        throw new Bad("ID data tidak valid.");
      const idv = t.pk ? o[t.pk] : rec.id;
      if (t.pk) old = (await client.query(`SELECT * FROM ${t.table} WHERE ${t.pk}=$1`, [idv])).rows[0];
      else if (rec.id && uuidRe.test(String(rec.id))) old = (await client.query(`SELECT * FROM ${t.table} WHERE id=$1 ${t.soft ? "AND deleted_at IS NULL" : ""}`, [rec.id])).rows[0];
      if (uploadTransfer) {
        uploadMatches = await findTransferUploadMatches(client, o);
        if (!old && uploadMatches.length) old = uploadMatches[0]; // oldest wins; extras are reported, never silently deleted
        const extras = uploadMatches.filter((x) => !old || x.id !== old.id);
        if (extras.length) {
          summary.multiMatch += extras.length;
          summary.warnings.push(`Kunci replace ${o.tanggal} ke ${o.ke} flow ${o.flow_awal}–${o.flow_akhir} cocok dengan ${uploadMatches.length} baris aktif; baris tertua (${old.id}) di-replace, ${extras.length} baris lain tidak diubah (${extras.map((x) => x.id).join(", ")}).`);
        }
      }
      const nullable = t.keyNullable || [];
      if (!old && !uploadTransfer && t.key && !(name === "TRANSFER" && (tmode || rmode)) && !(t.keyOptional && t.key.some((k) => o[k] === null && !nullable.includes(k)))) {
        const vals = [];
        const cond = t.key.map((k) => (o[k] === null ? `${k} IS NULL` : (vals.push(o[k]), `${k}=$${vals.length}`))).join(" AND ");
        old = (await client.query(`SELECT * FROM ${t.table} WHERE ${cond} ${t.soft ? "AND deleted_at IS NULL" : ""}`, vals)).rows[0];
      }
      if (tftTable && old && (canonFt(old.ft) !== canonFt(user.ft) || !transferModeDateOk(old.tanggal))) throw new Bad(`Mode Transfer hanya bisa mengubah data FT ${user.ft} hari ini atau kemarin.`);
      if (rmode && rec.id && !old) throw new Bad("Transfer tidak ditemukan (mungkin sudah dihapus). Muat ulang data.");
      if (rmode && old && old.created_by !== user.id) throw new Bad("Data ini diinput oleh user lain; hanya bisa diubah olehnya atau lewat Mode General.");
      if (rmode && old && !transferModeDateOk(String(old.tanggal).slice(0, 10))) throw new Bad("Mode Receiving hanya bisa mengubah transfer hari ini atau kemarin.");
      // columns not sent by the client keep their old value (e.g. imported TERIMA_LAIN)
      if (old) for (const c of Object.keys(t.cols)) if (!(c in rec)) o[c] = old[c];
      if (name === "PO" && old && !o.supplier) o.supplier = old.supplier;
      // Flow lengkap (termasuk hasil merge baris lama) menentukan qty: qty kiriman/
      // qty lama yang stale tidak boleh menang atas selisih flow.
      if (name === "TRANSFER" && o.flow_awal !== null && o.flow_awal !== undefined &&
          o.flow_akhir !== null && o.flow_akhir !== undefined)
        o.qty = Number(o.flow_akhir) - Number(o.flow_awal);
      await teraFill(client, name, rec, o);                       // liters from sounding when not sent
      if (name === "TRANSFER" && !upload && !o.jalur && !(old && old.jalur) && !isFtToFs(o.dari, o.ke)) throw new Bad("Jalur wajib diisi.");
      if (name === "TRANSFER") o.jalur = await resolveJalur(client, o.jalur, "transfer", old ? old.jalur : null);   // only the admin's registered, active jalur
      // Non-upload paths keep the old duplicate key (tanggal+dari+jalur+flow_awal). Upload may create a
      // different-key row beside it; manual new entries and edits may not collide with another active row.
      if (name === "TRANSFER" && !uploadTransfer && (tmode || rmode || old)) {
        const keyChanged = !old || String(old.tanggal).slice(0, 10) !== o.tanggal || old.dari !== o.dari ||
          (old.jalur || null) !== (o.jalur || null) || round2(old.flow_awal ?? NaN) !== round2(o.flow_awal ?? NaN);
        const dup = keyChanged ? await findTransferNaturalKeyMatch(client, o, old ? old.id : null) : null;
        if (dup) throw new Conflict(`Transfer ${o.dari}${o.jalur ? " " + o.jalur : ""} tanggal ${o.tanggal} dengan flow awal ${o.flow_awal} sudah ada (mungkin sudah diinput). Muat ulang data lalu ubah transfer yang ada.`);
      }
      // Transfer mode: rows entered by someone else can only be changed by that person or in General mode.
      // The FT form re-sends the other pengisian slot unchanged: such an untouched row is passed over instead of refused.
      if (tmode && FLOWMETER_TABLES.includes(name) && old && old.created_by && old.created_by !== user.id) {
        if (name !== "TRANSFER" && Object.keys(t.cols).every((c) => same(o[c], old[c]))) {
          saved.push(t.audit ? (await client.query(`SELECT x.*, cu.nama AS created_by_name, uu.nama AS updated_by_name FROM ${t.table} x LEFT JOIN users cu ON cu.id=x.created_by LEFT JOIN users uu ON uu.id=x.updated_by WHERE x.id=$1`, [old.id])).rows[0] : old);
          summary.skipped++;
          continue;
        }
        throw new Bad("Data ini diinput oleh user lain; hanya bisa diubah olehnya atau lewat Mode General.");
      }
      cur = { name, o };
      const cols = Object.keys(o);
      let row;
      if (old) {
        const sets = cols.map((c, i) => `${c}=$${i + 1}`); const vals = cols.map((c) => o[c]);
        if (t.audit) { sets.push(`updated_by=$${vals.length + 1}`, "updated_at=now()"); vals.push(user.id); }
        vals.push(t.pk ? old[t.pk] : old.id);
        row = (await client.query(`UPDATE ${t.table} SET ${sets.join(",")} WHERE ${t.pk || "id"}=$${vals.length} RETURNING *`, vals)).rows[0];
      } else {
        const c2 = [...cols], v2 = cols.map((c) => o[c]);
        if (t.audit || t.owner) { c2.push("created_by"); v2.push(user.id); }
        row = (await client.query(`INSERT INTO ${t.table} (${c2.join(",")}) VALUES (${c2.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING *`, v2)).rows[0];
      }
      if (t.audit) row = (await client.query(`SELECT x.*, cu.nama AS created_by_name, uu.nama AS updated_by_name FROM ${t.table} x LEFT JOIN users cu ON cu.id=x.created_by LEFT JOIN users uu ON uu.id=x.updated_by WHERE x.id=$1`, [row.id])).rows[0];
      const auditData = uploadTransfer ? { ...o, _upload: true, _upload_action: old ? "replace" : "insert",
        _upload_key: transferUploadKey(o), _upload_multi_match_extra: Math.max(0, uploadMatches.length - 1) } : o;
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,$3,$4,$5)",
        [user.id, old ? "UBAH" : "TAMBAH", t.table, String(row[t.pk || "id"]), auditData]);
      if (old) summary.replaced++; else summary.inserted++;
      saved.push(row);
    }
  } catch (e) { e.cur = cur; summary.failed = recs.length; e.summary = summary; throw e; }
  return { saved, summary };
}

// Tabel SAP dibuat idempoten penuh: CREATE + kolom satu-satu + kunci unik untuk
// ON CONFLICT. Tabel lama yang skemanya kurang tidak lagi membuat insert 500;
// DDL yang ditolak server dilaporkan sekali dengan pesan jelas, bukan per baris.
const SAP_TABLES = {
  gr_sap: ["md text", "item text", "tanggal date", "no_po text", "storage text", "qty numeric",
    "amount numeric", "movement text", "material text", "teks text"],
  trf_sap: ["md text", "item text", "tanggal date", "storage text", "qty numeric",
    "movement text", "material text", "fm text", "shift text", "teks text"],
};
const sapReady = {}, sapCheckedAt = {};
async function sapTableSiap(pool, table) {
  // Tabel + semua kolom + unik (md,item) sudah ada (dibuat migrasi owner)?
  // Role aplikasi tidak punya izin DDL di schema public, jadi DDL
  // IF NOT EXISTS pun ditolak walau tabel ada; jangan DDL bila sudah siap.
  const want = SAP_TABLES[table].map((c) => c.split(" ")[0]);
  const cols = (await pool.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1",
    [table])).rows.map((r) => r.column_name);
  if (!want.every((c) => cols.includes(c))) return false;
  const uniq = (await pool.query(
    `SELECT 1 FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid
      WHERE t.relname = $1 AND i.indisunique
        AND (SELECT array_agg(a.attname::text ORDER BY k.ord)
               FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
               JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum) = ARRAY['md','item']`,
    [table])).rows.length > 0;
  return uniq;
}
function ensureSapTable(pool, table) {
  // Gagal DDL (izin ditolak) dicek ulang tiap menit: migrasi yang dijalankan
  // belakangan langsung kepakai tanpa restart, seperti chat db/034.
  if (sapReady[table] === false) {
    if (Date.now() - (sapCheckedAt[table] || 0) <= 60_000) return false;
    sapReady[table] = null;
  }
  if (!sapReady[table]) sapReady[table] = (async () => {
    if (await sapTableSiap(pool, table)) return true;
    const cols = SAP_TABLES[table];
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS ${table} (${cols.join(", ")}, PRIMARY KEY (md, item))`);
      for (const c of cols) await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${c}`);
      await pool.query(`DELETE FROM ${table} a USING ${table} b WHERE a.md = b.md AND a.item = b.item AND a.ctid < b.ctid`);
      await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_md_item_key ON ${table} (md, item)`);
    } catch (e) {
      console.error("ensureSapTable DDL", table, e.message);
      if (await sapTableSiap(pool, table)) return true;
      throw e;
    }
    return true; // DDL sukses semua: tabel+kolom+unik pasti siap
  })().catch((e) => { sapReady[table] = false; sapCheckedAt[table] = Date.now(); console.error("ensureSapTable", table, e.message); return false; });
  return sapReady[table];
}
async function kolomAda(pool, table, cols) {
  const ada = (await pool.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1",
    [table])).rows.map((r) => r.column_name);
  return cols.every((c) => ada.includes(c));
}
export const _sapResetForTest = () => { for (const k of Object.keys(sapReady)) { sapReady[k] = null; sapCheckedAt[k] = 0; } };
const ensureGrSap = (pool) => ensureSapTable(pool, "gr_sap");
const ensureTrfSap = (pool) => ensureSapTable(pool, "trf_sap");
// Tabel gr_sap/trf_sap belum ada dan DDL ditolak server: data SAP disimpan di
// settings (tabel lama sejak 001) supaya upload/validasi/presisi tetap jalan
// tanpa migrasi, Nanas cukup deploy biasa. Kalau tabel asli nanti dibuat,
// baca menggabung keduanya (tabel asli menang untuk md|item yang sama) dan
// upload baru masuk tabel asli; data fallback lama tidak hilang.
export const SAP_FALLBACK_KEYS = { gr_sap: "GR_SAP_ROWS", trf_sap: "TRF_SAP_ROWS" };
const sapCols = (table) => SAP_TABLES[table].map((c) => c.split(" ")[0]);
const sapRowObj = (table, r) => Object.fromEntries(sapCols(table).map((c, i) => [c, r[i] ?? null]));
async function sapFallbackList(pool, table) {
  const row = (await pool.query("SELECT value FROM settings WHERE key=$1", [SAP_FALLBACK_KEYS[table]])).rows[0];
  return row && Array.isArray(row.value) ? row.value.filter((x) => x && x.md) : [];
}
async function sapFallbackSave(pool, table, cols, rows) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [SAP_FALLBACK_KEYS[table]]);
    const map = new Map((await sapFallbackList(client, table)).map((x) => [`${x.md}|${x.item}`, x]));
    for (const r of rows) { const o = sapRowObj(table, r); map.set(`${o.md}|${o.item}`, o); }   // md|item sama: replace
    await client.query(
      "INSERT INTO settings (key, value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
      [SAP_FALLBACK_KEYS[table], JSON.stringify([...map.values()])]);
    await client.query("COMMIT");
  } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
  finally { client.release(); }
}
export async function sapSave(pool, res, table, cols, rows) {
  if (!rows.length) return res.json({ saved: 0 });
  const dedup = new Map();
  for (const r of rows) { const k = `${r[0]}|${r[1]}`; dedup.delete(k); dedup.set(k, r); }   // md|item sama: terakhir menang
  rows = [...dedup.values()];
  if (await ensureSapTable(pool, table)) {
    const vals = [], ph = rows.map((r, i) => `(${cols.map((_, j) => `$${i * cols.length + j + 1}`).join(",")})`);
    rows.forEach((r) => vals.push(...r));
    const upd = cols.filter((c) => c !== "md" && c !== "item").map((c) => `${c}=EXCLUDED.${c}`).join(",");
    try {
      await pool.query(`INSERT INTO ${table} (${cols.join(",")}) VALUES ${ph.join(",")}
        ON CONFLICT (md,item) DO UPDATE SET ${upd}`, vals);
      return res.json({ saved: rows.length });
    } catch (e) {
      if (!(e.code === "42P01" || e.code === "42703" || e.code === "42501")) throw e;
      sapReady[table] = false; sapCheckedAt[table] = Date.now();
    }
  }
  await sapFallbackSave(pool, table, cols, rows);
  res.json({ saved: rows.length });
}
/** Semua baris SAP: tabel asli (bila ada) digabung fallback settings. */
export async function sapList(pool, table, from, to) {
  const cols = sapCols(table);
  const map = new Map();
  for (const x of await sapFallbackList(pool, table)) map.set(`${x.md}|${x.item}`, x);
  if (await ensureSapTable(pool, table)) {
    try {
      const sel = cols.map((c) => c === "tanggal" ? "to_char(tanggal,'YYYY-MM-DD') AS tanggal"
        : (c === "qty" || c === "amount") ? `${c}::float AS ${c}` : c).join(",");
      const w = [], prm = [];
      if (from && isDate(from)) { prm.push(from); w.push(`tanggal >= $${prm.length}`); }
      if (to && isDate(to)) { prm.push(to); w.push(`tanggal <= $${prm.length}`); }
      const { rows } = await pool.query(`SELECT ${sel} FROM ${table}${w.length ? ` WHERE ${w.join(" AND ")}` : ""}`, prm);
      for (const x of rows) map.set(`${x.md}|${x.item}`, x);   // tabel asli menang
    } catch (e) {
      if (!(e.code === "42P01" || e.code === "42703" || e.code === "42501")) throw e;
      sapReady[table] = false; sapCheckedAt[table] = Date.now();
    }
  }
  let rows = [...map.values()].map((x) => {
    const o = {};
    for (const c of cols) o[c] = (c === "qty" || c === "amount") && x[c] != null ? Number(x[c]) : (x[c] ?? null);
    return o;
  });
  if (from && isDate(from)) rows = rows.filter((x) => x.tanggal && x.tanggal >= from);
  if (to && isDate(to)) rows = rows.filter((x) => x.tanggal && x.tanggal <= to);
  rows.sort((a, b) => String(a.md).localeCompare(String(b.md)) ||
    ((parseInt(a.item, 10) || 0) - (parseInt(b.item, 10) || 0)) || String(a.item).localeCompare(String(b.item)));
  return rows;
}
let poColsReady = null;
function ensurePoCols(pool) {
  // Kolom monitoring dibuat otomatis satu-satu; gagal DDL tidak boleh membuat
  // halaman Monitoring PO error 500 (query di bawah degrade ke rows kosong).
  if (!poColsReady) poColsReady = (async () => {
    if (await kolomAda(pool, "purchase_orders", ["tanggal_po", "material", "qty_po", "sisa_po", "deletion"])) return true;
    let ok = true;
    for (const c of ["tanggal_po date", "material text", "qty_po numeric", "sisa_po numeric", "deletion text"]) {
      try { await pool.query(`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ${c}`); }
      catch (e) { ok = false; console.error("ensurePoCols", c, e.message); }
    }
    if (!ok) poColsReady = null;   // coba lagi di request berikutnya (mis. setelah migrasi Nanas)
    return ok;
  })();
  return poColsReady;
}
let trfQtyReady = null;
function ensureTrfQty(pool) {
  // Dashboard membaca transfers.qty lewat toLedgerInput: DDL yang gagal
  // (izin ALTER ditolak) tidak boleh jadi 500, pemanggil degrade tanpa qty.
  if (!trfQtyReady) trfQtyReady = (async () => {
      if (await kolomAda(pool, "transfers", ["qty"])) return true;
      await pool.query("ALTER TABLE transfers ADD COLUMN IF NOT EXISTS qty numeric");
      return kolomAda(pool, "transfers", ["qty"]);
    })()
    .catch((e) => { trfQtyReady = null; console.error("ensureTrfQty", e.message); return false; });
  return trfQtyReady;
}
// 42501 = izin ditolak (DDL/akses tabel baru): degradasi sama seperti tabel/kolom belum ada.
const missingRel = (e) => e && (e.code === "42P01" || e.code === "42703" || e.code === "42501");

export function fuelRouter({ pool, auth, wrap }) {
  const r = Router();
  r.use(receivingRouter({ pool, auth, wrap }));   // PENERIMAAN (must come before the generic /:table routes)
  r.use(nonpoRouter({ pool, auth, wrap }));        // NON-PO (same: before the generic /:table routes)
  r.get("/tera/:code", auth(), wrap(async (req, res) => { if (!fieldReceiver(req.user) && blockReceivingMode(req, res)) return; res.json(await teraTable(pool, req.params.code)); }));
  // last flow-akhir on the same jalur (transfer or receiving): becomes the next entry's flow-awal (port of apiJalurLast)
  r.get("/jalur-last", auth(), wrap(async (req, res) => {
    const ex = uuidRe.test(String(req.query.exclude || "")) ? req.query.exclude : null;
    if (!String(req.query.jalur || "").match(/\d/)) return res.json(null);
    // only the admin's registered jalur have a chain (history of an inactive one is still readable: editing an old row needs it); `aktif` tells the form
    const k = (await pool.query("SELECT kode, aktif FROM jalur WHERE lower(kode) = lower($1)", [String(req.query.jalur).trim()])).rows[0];
    if (!k) return res.json(null);
    const a = await fmAwalFor(pool, k.kode, { tanggal: isDate(req.query.tanggal) ? req.query.tanggal : null, shift: req.query.shift, exclude: ex });
    if (a.sumber === "belum ada") return res.json(null);
    res.json({ end: a.awal, tanggal: a.tanggal || "", shift: a.shift ?? "", id: a.id, ref: a.ref, aktif: k.aktif });   // same shape the old form reads
  }));
  // what a Transfer-mode login will get for a jalur: FT (from login), tandon, flow awal, date/shift/fill number (all decided here, not by the browser)
  r.get("/transfer-prep", auth(), wrap(async (req, res) => {
    if (req.user.mode !== "TRANSFER") return res.status(400).json({ error: "Hanya untuk Mode Transfer." });
    try { res.json(await transferPrep(pool, req.user, req.query.jalur, req.query.shift)); } catch (e) { if (e instanceof Bad) return res.status(400).json({ error: e.message }); throw e; }
  }));
  const tableOr404 = (req, res) => { const t = T[String(req.params.table).toUpperCase()]; if (!t) { res.status(404).json({ error: "Tabel tidak dikenal" }); return null; } return t; };

  r.get("/init", auth(), wrap(async (_req, res) => {
    const { rows: sto } = await pool.query("SELECT kode, jenis, keterangan AS ket, aktif, urut FROM storages ORDER BY urut NULLS LAST, kode");
    const { rows: po } = await pool.query("SELECT no_po, supplier, keterangan FROM purchase_orders ORDER BY no_po");
    const { rows: lok } = await pool.query("SELECT DISTINCT lokasi FROM ft_locations WHERE lokasi IS NOT NULL AND deleted_at IS NULL ORDER BY 1");
    // forms offer ACTIVE tandon and all jalur (inactive ones stay listed for the jalur report; forms filter on `aktif`)
    const { rows: mt } = await pool.query("SELECT kode FROM storages WHERE jenis='MAINTANK' AND aktif ORDER BY urut NULLS LAST, kode");
    const { rows: jl } = await pool.query("SELECT kode, nama, tandon_default AS tandon, aktif, transfer, bongkar, urut FROM jalur ORDER BY urut NULLS LAST, kode");
    res.json({ storages: sto.filter((s) => !isFtAlias(s.kode)), maintank: mt.map((x) => x.kode), jalur: jl, po, lokasi: lok.map((x) => x.lokasi) });
  }));

  // Ubah Dari massal: pindah tandon asal banyak transfer sekali jalan (mis. 36 baris FS11 -> FS13).
  r.post("/transfer-ubah-dari", auth(), wrap(async (req, res) => {
    if (!ADMIN_ROLES.includes(req.user.role)) return res.status(403).json({ error: "Khusus ADMIN / SCM / GL." });
    if (req.user.mode === "TRANSFER" || req.user.mode === "RECEIVING") return res.status(403).json({ error: "Ubah Dari massal hanya bisa lewat Mode General." });
    const dari = String((req.body || {}).dari || "").trim().toUpperCase();
    // transfers.id is a uuid (db/001_schema.sql); the page sends r.ID verbatim, so keep ids as uuid strings.
    const rawIds = (req.body || {}).ids;
    if (!Array.isArray(rawIds) || rawIds.some((x) => !uuidRe.test(String(x).trim())))
      return res.status(400).json({ error: "Ada ID transfer yang tidak valid. Tidak ada yang diubah." });
    const ids = [...new Set(rawIds.map((x) => String(x).trim()))];
    if (!/^FS1[0-5]$/.test(dari)) return res.status(400).json({ error: "FS tujuan harus FS10-FS15." });
    if (!ids.length || ids.length > 500) return res.status(400).json({ error: "Pilih 1-500 baris transfer." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('transfers'))");
      const st = (await client.query("SELECT kode FROM storages WHERE upper(kode)=$1 AND aktif", [dari])).rows[0];
      if (!st) { await client.query("ROLLBACK"); return res.status(400).json({ error: `Storage ${dari} tidak terdaftar / tidak aktif.` }); }
      const old = (await client.query("SELECT * FROM transfers WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL FOR UPDATE", [ids])).rows;
      if (old.length !== ids.length) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Sebagian baris tidak ditemukan (mungkin sudah dihapus). Muat ulang data." }); }
      if (old.some((x) => String(x.ke).toUpperCase() === dari)) { await client.query("ROLLBACK"); return res.status(400).json({ error: "Ada baris yang Ke-nya sama dengan FS tujuan." }); }
      const upd = (await client.query(
        "UPDATE transfers SET dari=$1, updated_by=$2, updated_at=now() WHERE id = ANY($3::uuid[]) AND deleted_at IS NULL RETURNING *",
        [dari, req.user.id, ids])).rows;
      for (const row of upd) {
        const before = old.find((x) => String(x.id) === String(row.id));
        await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'UBAH',$2,$3,$4)",
          [req.user.id, "transfers", row.id, { sebelum: before, sesudah: row, ubah_dari_massal: dari }]);
      }
      await client.query("COMMIT");
      const qty = upd.reduce((a, x) => a + (x.flow_awal != null && x.flow_akhir != null ? Number(x.flow_akhir) - Number(x.flow_awal) : Number(x.qty) || 0), 0);
      res.json({ updated: upd.length, dari, qty });
    } catch (e) {
      await client.query("ROLLBACK");
      if (e.code === "23505") return res.status(409).json({ error: "Bentrok dengan transfer yang sudah ada (tanggal + Dari + jalur + flow awal sama). Tidak ada yang diubah." });
      throw e;
    } finally { client.release(); }
  }));
  r.post("/gr-sap", auth(), wrap(async (req, res) => {
    if (!ADMIN_ROLES.includes(req.user.role)) return res.status(403).json({ error: "Khusus ADMIN / SCM / GL." });
    const recs = Array.isArray(req.body) ? req.body : [req.body];
    if (!recs.length || recs.length > 500) return res.status(400).json({ error: "1-500 record per kiriman" });
    const rows = recs.filter((x) => String(x.md || "").trim()).map((x) => [
      String(x.md).trim(), String(x.item || "1").trim() || "1", isDate(x.tanggal) ? x.tanggal : null,
      String(x.no_po || "").trim() || null, canonFt(String(x.storage || "").trim()) || null,
      toNum(x.qty), toNum(x.amount), String(x.movement || "").trim() || null,
      String(x.material || "").trim() || null, String(x.teks || "").trim() || null]);
    await sapSave(pool, res, "gr_sap", ["md", "item", "tanggal", "no_po", "storage", "qty", "amount", "movement", "material", "teks"], rows);
  }));
  r.get("/gr-sap", auth(), wrap(async (req, res) => {
    res.json({ rows: await sapList(pool, "gr_sap", req.query.from, req.query.to) });
  }));
  r.post("/trf-sap", auth(), wrap(async (req, res) => {
    if (!ADMIN_ROLES.includes(req.user.role)) return res.status(403).json({ error: "Khusus ADMIN / SCM / GL." });
    const recs = Array.isArray(req.body) ? req.body : [req.body];
    if (!recs.length || recs.length > 500) return res.status(400).json({ error: "1-500 record per kiriman" });
    const rows = recs.filter((x) => String(x.md || "").trim()).map((x) => [
      String(x.md).trim(), String(x.item || "1").trim() || "1", isDate(x.tanggal) ? x.tanggal : null,
      canonFt(String(x.storage || "").trim()) || null, toNum(x.qty), String(x.movement || "").trim() || null,
      String(x.material || "").trim() || null, String(x.fm || "").trim() || null,
      String(x.shift || "").trim() || null, String(x.teks || "").trim() || null]);
    await sapSave(pool, res, "trf_sap", ["md", "item", "tanggal", "storage", "qty", "movement", "material", "fm", "shift", "teks"], rows);
  }));
  r.get("/trf-sap", auth(), wrap(async (req, res) => {
    res.json({ rows: await sapList(pool, "trf_sap", req.query.from, req.query.to) });
  }));
  r.get("/monitoring-po", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    await ensurePoCols(pool);
    try {
      const { rows } = await pool.query(`SELECT no_po, to_char(tanggal_po,'YYYY-MM-DD') AS tanggal, supplier,
        keterangan AS nama_po, coalesce(material, keterangan) AS material, qty_po::float AS qty_po, sisa_po::float AS sisa
        FROM purchase_orders WHERE qty_po IS NOT NULL AND coalesce(upper(deletion),'') <> 'L'
        ORDER BY tanggal_po DESC NULLS LAST, no_po DESC`);
      // tanda BAST per PO; gagal baca = kolomnya ditandai gagal, daftar PO tetap tampil
      const web = await bastSemua(pool).catch((e) => { console.error("monitoring-po bast", e.message); return null; });
      const kosong = { st: "kosong", hari: 0, sisa: [], ttd: 0, jumlah: 0, terima: 0, terakhir: null, beda: false };
      res.json({ rows: rows.map((x) => ({ ...x, b: web ? web.get(x.no_po) || kosong : null })) });
    } catch (e) { if (missingRel(e)) return res.json({ rows: [] }); throw e; }
  }));
  r.get("/monitoring-po/:noPo", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    await ensurePoCols(pool);
    try {
      const { rows } = await pool.query(`SELECT r.id::text AS id, to_char(r.tanggal,'YYYY-MM-DD') AS tanggal, r.shift, r.transportir,
        coalesce(t.no_lambung,'') AS no_lambung, r.no_dokumen, r.storage, r.flow_awal::float AS flow_awal, r.flow_akhir::float AS flow_akhir, r.qty_flow::float AS qty_flow, r.kapasitas::float AS kapasitas
        FROM receivings r LEFT JOIN transport_trucks t ON t.id = r.truck_id
        WHERE r.deleted_at IS NULL AND r.no_po = $1 ORDER BY r.tanggal, r.shift, r.created_at`, [req.params.noPo]);
      res.json({ rows, ...(await bastSatu(pool, req.params.noPo)) });
    } catch (e) { if (missingRel(e) || e.code === "42501") return res.json({ rows: [] }); throw e; }
  }));
  r.get("/:table", auth(), wrap(async (req, res) => {
    // PENERIMAAN/NONPO ditangani router khusus sebelum rute generik ini; tabel lain menu tersembunyi untuk RECEIVING.
    // Pengecualian: penerima lapangan boleh melihat TRANSFER (form Transfer di web Receiving).
    const rcv = receiverTransfer(req.user, String(req.params.table).toUpperCase());
    if (!rcv && blockReceivingMode(req, res)) return;
    const name = String(req.params.table).toUpperCase(), t = tableOr404(req, res); if (!t) return;
    const { from, to } = req.query;
    if ((from && !isDate(from)) || (to && !isDate(to))) return res.status(400).json({ error: "from/to harus YYYY-MM-DD" });
    const rngErr = rcv ? receiverRangeError(from, to) : null;
    if (rngErr) return res.status(400).json({ error: rngErr });
    const hasDate = "tanggal" in t.cols, w = [], p = [];
    if (t.soft) w.push("deleted_at IS NULL");
    if (hasDate && from) { p.push(from); w.push(`tanggal >= $${p.length}`); }
    if (hasDate && to) { p.push(to); w.push(`tanggal <= $${p.length}`); }
    const names = t.audit ? ", cu.nama AS created_by_name, uu.nama AS updated_by_name" : "", joins = t.audit ? " LEFT JOIN users cu ON cu.id = x.created_by LEFT JOIN users uu ON uu.id = x.updated_by" : "";
    const where = w.map((c) => c.replace(/^(tanggal|deleted_at)/, "x.$1"));
    const { rows } = await pool.query(`SELECT x.*${names} FROM ${t.table} x${joins} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${hasDate ? "x.tanggal DESC, " : ""}1 LIMIT 5000`, p);
    res.json({ table: name, rows });
  }));

  r.post("/:table", auth(), wrap(async (req, res) => {
    const name = String(req.params.table).toUpperCase(), t = tableOr404(req, res); if (!t) return;
    if (!roleAllows(req.user.role, name, false)) return res.status(403).json({ error: roleDenied(req.user.role) });
    if (!modeAllows(req.user.mode, name, false) && !receiverTransfer(req.user, name)) return res.status(403).json({ error: `Mode ${req.user.mode} tidak boleh input ${name}.` });
    const recs = Array.isArray(req.body) ? req.body : [req.body];
    if (!recs.length || recs.length > 500) return res.status(400).json({ error: "1-500 record per kiriman" });
    if (name === "PO") await ensurePoCols(pool);
    if (name === "TRANSFER") await ensureTrfQty(pool);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [t.table]);
      const result = await saveFuelBatch(client, req.user, name, recs, { upload: req.query.upload === "1" });
      await client.query("COMMIT");
      res.json(result);
    } catch (e) {
      await client.query("ROLLBACK");
      const cur = e.cur || null;
      if (e instanceof Conflict) return res.status(409).json({ error: e.message, summary: e.summary });
      if (e instanceof Bad) return res.status(400).json({ error: e.message, summary: e.summary });
      if (e.code === "23505" && cur && cur.name === "TRANSFER") { const x = cur.o; return res.status(409).json({ error: `Transfer ${x.dari}${x.jalur ? " " + x.jalur : ""} tanggal ${x.tanggal} dengan flow awal ${x.flow_awal} sudah ada (mungkin sudah diinput). Muat ulang data lalu ubah transfer yang ada.` }); }
      if (e.code === "23505") return res.status(409).json({ error: "Data dengan kunci yang sama sudah ada." });
      if (e.code === "23503") return res.status(400).json({ error: "Referensi tidak ditemukan (storage/jalur/PO belum terdaftar)." });
      if ((missingRel(e) || e.code === "42501") && (name === "PO" || name === "TRANSFER")) {
        const mig = name === "PO" ? "db/023_monitoring_po.sql" : "db/028_transfer_qty.sql";
        const what = name === "PO" ? "Kolom monitoring purchase_orders" : "Kolom transfers.qty";
        return res.status(503).json({ error: `${what} belum ada dan server tidak bisa membuatnya. Minta Nanas jalankan migrasi ${mig} lalu coba lagi.`, summary: e.summary });
      }
      throw e;
    } finally { client.release(); }
  }));

  r.delete("/:table/:id", auth(), wrap(async (req, res) => {
    const name = String(req.params.table).toUpperCase(), t = tableOr404(req, res); if (!t) return;
    if (!roleAllows(req.user.role, name, true)) return res.status(403).json({ error: req.user.role === "FUELMAN" ? "Hapus data hanya bisa lewat Mode General." : roleDenied(req.user.role) });
    if (!modeAllows(req.user.mode, name, true)) return res.status(403).json({ error: "Hapus data hanya bisa lewat Mode General." });
    if (!t.pk && !uuidRe.test(String(req.params.id))) return res.status(400).json({ error: "ID data tidak valid." });
    const idc = t.pk || "id";
    const q = t.soft ? `UPDATE ${t.table} SET deleted_at=now() WHERE ${idc}=$1 AND deleted_at IS NULL RETURNING *`
      : name === "STORAGE" ? `UPDATE storages SET aktif=false WHERE kode=$1 RETURNING *`   // never hard-delete a storage that rows reference
      : `DELETE FROM ${t.table} WHERE ${idc}=$1 RETURNING *`;
    let hit;
    try { hit = (await pool.query(q, [req.params.id])).rows[0]; }
    catch (e) { if (e.code === "22P02") return res.status(404).json({ error: "Data tidak ditemukan" }); if (e.code === "23503") return res.status(409).json({ error: "Masih dipakai data lain." }); throw e; }
    if (!hit) return res.status(404).json({ error: "Data tidak ditemukan (mungkin sudah dihapus)." });
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'HAPUS',$2,$3,$4)", [req.user.id, t.table, req.params.id, hit]);
    res.json({ ok: true });
  }));
  return r;
}

/** DB rows -> the sheet-style objects the ported ledger expects. */
export async function toLedgerInput(pool) {
  const hasQty = await ensureTrfQty(pool);
  const q = (s) => pool.query(s).then((x) => x.rows)
    .catch((e) => { if (missingRel(e)) { console.error("toLedgerInput degrade", e.message); return []; } throw e; });
  const [trf, rec, ft, snd, lok, awal, sto, npo] = await Promise.all([
    pool.query(`SELECT tanggal,shift,pengisian,dari,ke,flow_awal,flow_akhir,${hasQty ? "qty" : "NULL AS qty"} FROM transfers WHERE deleted_at IS NULL`)
      .then((x) => x.rows)
      .catch((e) => missingRel(e)
        ? pool.query("SELECT tanggal,shift,pengisian,dari,ke,flow_awal,flow_akhir,NULL AS qty FROM transfers WHERE deleted_at IS NULL").then((x) => x.rows).catch((e2) => { if (missingRel(e2)) return []; throw e2; })
        : Promise.reject(e)),
    q("SELECT r.tanggal,r.shift,r.storage,r.transportir,r.flow_awal,r.flow_akhir,r.no_po,upper(po.supplier) AS supplier FROM receivings r LEFT JOIN purchase_orders po ON po.no_po=r.no_po WHERE r.deleted_at IS NULL"),
    q("SELECT id,tanggal,shift,pengisian,ft,transfer_in,flow_awal,flow_akhir,groundtest,transfer_out,sounding,sounding_qty,keterangan FROM ft_reports WHERE deleted_at IS NULL"),
    q("SELECT id,tanggal,shift,storage,sounding,qty,temp,terima_lain,keluar_lain,keterangan FROM fs_soundings WHERE deleted_at IS NULL"),
    q("SELECT tanggal,shift,ft,lokasi FROM ft_locations WHERE deleted_at IS NULL"),
    q("SELECT storage,tanggal,qty,keterangan FROM stock_openings WHERE deleted_at IS NULL"),
    q("SELECT kode, jenis, aktif, urut FROM storages ORDER BY urut NULLS LAST, kode"),
    // Non-PO: TRANSFER seperti transfer biasa; PASOK seperti penerimaan non-PO (supplier/transportir NON-PO).
    // PASOK ke FT/FS10 masuk pen untuk split laporan DAN sebagai transfer dari 'NONPO' supaya stok FT ikut
    // (penIn hanya dibaca ledger untuk maintank); PASOK ke maintank cukup lewat pen.
    q("SELECT n.tanggal,n.shift,n.jenis,n.dari,n.ke,n.flow_awal,n.flow_akhir,n.qty,s.jenis AS ke_jenis FROM non_po_movements n LEFT JOIN storages s ON s.kode=n.ke WHERE n.deleted_at IS NULL"),
  ]);
  const nz = (v) => (v === null || v === undefined ? "" : v);
  const up = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toUpperCase(), nz(v)]));
  const trfNpo = [], penNpo = [];
  for (const x of npo) {
    if (x.jenis === "TRANSFER") trfNpo.push(up({ tanggal: x.tanggal, shift: x.shift, pengisian: 1, dari: x.dari, ke: x.ke, start_flow: x.flow_awal ?? 0, end_flow: x.flow_akhir ?? x.qty }));
    else if (x.jenis === "CATATAN") continue;   // tanpa pengaruh stok (mis. keluar FT yang sudah ada di flowmeter)
    else if (x.jenis === "LIMBAH" || x.jenis === "KELUAR") trfNpo.push(up({ tanggal: x.tanggal, shift: x.shift, pengisian: 1, dari: x.dari, ke: x.jenis, start_flow: 0, end_flow: x.qty }));
    else {
      penNpo.push(up({ tanggal: x.tanggal, shift: x.shift, storage: x.ke, start_flow: 0, end_flow: x.qty, supplier: "NON-PO", transportir: "NON-PO" }));
      if (x.ke_jenis !== "MAINTANK") trfNpo.push(up({ tanggal: x.tanggal, shift: x.shift, pengisian: 1, dari: "NONPO", ke: x.ke, start_flow: 0, end_flow: x.qty }));
    }
  }
  const mapCodes = (rows, fields) => rows.map((x) => { const o = up(x); for (const f of fields) if (o[f]) o[f] = canonFt(o[f]); return o; });
  return {
    trf: [...mapCodes(trf.map((x) => ({ ...x, start_flow: x.flow_awal, end_flow: x.flow_akhir })), ["DARI", "KE"]),
      ...trfNpo.map((x) => ({ ...x, DARI: canonFt(x.DARI), KE: canonFt(x.KE) }))],
    pen: [...mapCodes(rec.map((x) => ({ ...x, start_flow: x.flow_awal, end_flow: x.flow_akhir })), ["STORAGE"]),
      ...penNpo.map((x) => ({ ...x, STORAGE: canonFt(x.STORAGE) }))],
    ft: mapCodes(ft, ["FT"]), snd: mapCodes(snd, ["STORAGE"]), lok: mapCodes(lok, ["FT"]),
    awal: mapCodes(awal, ["STORAGE"]),
    // Laporan = 26 unit fisik aktif (FS10 + 25 FT); alias dan FT nonaktif (2609) tidak jadi baris sendiri.
    sto: sto.filter((s) => !isFtAlias(s.kode) && (s.jenis === "MAINTANK" || s.aktif))
      .map((s) => ({ kode: canonFt(s.kode), jenis: s.jenis, aktif: s.aktif, urut: s.urut })),
  };
}

export { ledger, DEFAULT_FT, MAINTANK };
