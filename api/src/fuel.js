// Fuel input tables (port of FUEL.TABLES / fuClean_ / fuSaveMany_ / apiFuel* from Fuel.gs.txt)
import { Router } from "express";
import { ledger, MAINTANK } from "./ledger.js";
import { Bad, isDate, toNum, uuidRe, makassarToday, STORAGE_CODE_RE } from "./util.js";
import { teraFill, teraTable } from "./tera.js";
import { receivingRouter } from "./receiving.js";
import { nonpoRouter } from "./nonpo.js";
import { resolveJalur, fmAwalFor } from "./jalur.js";
import { transferPrep, transferEnforce, TRANSFER_META } from "./transfer.js";
import { keyAdd } from "./ledger.js";

const DEFAULT_FT = ["FS10", "2505", "2506", "2514", "2519", "2522", "2527", "2544", "2545", "2549", "2550", "2552", "2553",
  "2558", "2609", "2633", "2635", "5601", "5602", "A502", "A520", "A528", "A531", "A533", "A534"];

// name -> db column, type; key = natural key used for upsert (matches the partial unique indexes)
const T = {
  // key = unique index transfers_kunci (db/009): two jalur from the same tandon may both start at the same flow; jalur may be NULL (NULLS NOT DISTINCT)
  TRANSFER: { table: "transfers", audit: true, soft: true, key: ["tanggal", "dari", "jalur", "flow_awal"], keyOptional: true, keyNullable: ["jalur"],
    req: ["tanggal", "shift", "pengisian", "dari", "ke"], mode: "TRANSFER", cols: {
      tanggal: "date", shift: "int", pengisian: "int", dari: "code", ke: "code", jalur: "text", flow_awal: "num", flow_akhir: "num",
      snd_awal: "num", qty_awal: "num", snd_akhir: "num", qty_akhir: "num", keterangan: "text", approval_gl: "text", alasan_gl: "text",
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
    no_po: "text", supplier: "code", keterangan: "text" } },
};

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
  for (const k of t.req) if (o[k] === null || o[k] === undefined) throw new Bad(`Kolom ${k.replace(/_/g, " ").toUpperCase()} wajib diisi.`);
  if (name === "STORAGE" && !STORAGE_CODE_RE.test(o.kode)) throw new Bad(`Kode storage "${o.kode}" tidak valid: 2–12 karakter (huruf besar, angka, minus), contoh: FS16 atau 2505.`);
  if ("shift" in o && o.shift !== null && o.shift !== 1 && o.shift !== 2) throw new Bad("Shift harus 1 atau 2.");
  if ("pengisian" in o && o.pengisian !== null && o.pengisian !== 1 && o.pengisian !== 2) throw new Bad("Pengisian harus 1 atau 2.");
  if (name === "TRANSFER") {
    if (o.dari === o.ke) throw new Bad("Dari dan Ke tidak boleh sama.");
    if (o.flow_awal !== null && o.flow_akhir !== null && o.flow_akhir < o.flow_awal) throw new Bad("End flow lebih kecil dari start flow.");
  }
  if (name === "FT" && o.flow_awal !== null && o.flow_akhir !== null && o.flow_akhir < o.flow_awal) throw new Bad(`Flowmeter akhir lebih kecil dari awal (${o.ft}).`);
  return o;
}

/** Which tables a login mode may touch (same as apiFuelSave / apiFuelDelete). */
// flowmeter work = the Fuel Truck Report page, which saves FT and LOKASI together
const FLOWMETER_TABLES = ["TRANSFER", "FT", "LOKASI"];
export function modeAllows(mode, name, isDelete) {
  if (mode === "TRANSFER") return !isDelete && FLOWMETER_TABLES.includes(name);
  if (mode === "RECEIVING") return false;   // receiving is not ported yet
  return true;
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

export function fuelRouter({ pool, auth, wrap }) {
  const r = Router();
  r.use(receivingRouter({ pool, auth, wrap }));   // PENERIMAAN (must come before the generic /:table routes)
  r.use(nonpoRouter({ pool, auth, wrap }));        // NON-PO (same: before the generic /:table routes)
  r.get("/tera/:code", auth(), wrap(async (req, res) => res.json(await teraTable(pool, req.params.code))));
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
    const { rows: po } = await pool.query("SELECT no_po, supplier FROM purchase_orders ORDER BY no_po");
    const { rows: lok } = await pool.query("SELECT DISTINCT lokasi FROM ft_locations WHERE lokasi IS NOT NULL AND deleted_at IS NULL ORDER BY 1");
    // forms offer ACTIVE tandon and all jalur (inactive ones stay listed for the jalur report; forms filter on `aktif`)
    const { rows: mt } = await pool.query("SELECT kode FROM storages WHERE jenis='MAINTANK' AND aktif ORDER BY urut NULLS LAST, kode");
    const { rows: jl } = await pool.query("SELECT kode, nama, tandon_default AS tandon, aktif, transfer, bongkar, urut FROM jalur ORDER BY urut NULLS LAST, kode");
    res.json({ storages: sto, maintank: mt.map((x) => x.kode), jalur: jl, po, lokasi: lok.map((x) => x.lokasi) });
  }));

  r.get("/:table", auth(), wrap(async (req, res) => {
    const name = String(req.params.table).toUpperCase(), t = tableOr404(req, res); if (!t) return;
    const { from, to } = req.query;
    if ((from && !isDate(from)) || (to && !isDate(to))) return res.status(400).json({ error: "from/to harus YYYY-MM-DD" });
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
    if (!modeAllows(req.user.mode, name, false)) return res.status(403).json({ error: `Mode ${req.user.mode} tidak boleh input ${name}.` });
    const recs = Array.isArray(req.body) ? req.body : [req.body];
    if (!recs.length || recs.length > 500) return res.status(400).json({ error: "1-500 record per kiriman" });
    const client = await pool.connect();
    let cur = null;   // the record being written (for a readable conflict message)
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [t.table]);
      const saved = [];
      const tmode = req.user.mode === "TRANSFER";                      // Transfer-mode session (all fuelmen; staff may choose it)
      const tftTable = tmode && (name === "FT" || name === "LOKASI");   // the FT the login picked is the only FT it may write
      for (const rec0 of recs) {
        let rec = rec0 && typeof rec0 === "object" ? rec0 : {};
        // a Transfer-mode login only chooses the jalur and the readings; everything else is decided here
        if (name === "TRANSFER" && tmode) rec = await transferEnforce(client, req.user, rec);
        if (tftTable) {
          if (!req.user.ft) throw new Bad("Pilih FT dulu (tombol Ganti FT di pojok kanan atas).");
          const sent = String(rec.ft === undefined || rec.ft === null ? "" : rec.ft).trim().toUpperCase();
          if (sent && sent !== req.user.ft) throw new Bad(`Mode Transfer hanya bisa mengisi FT ${req.user.ft} (FT yang dipilih saat login). Ganti FT dulu bila perlu.`);
          rec = { ...rec, ft: req.user.ft };
        }
        const meta = rec[TRANSFER_META];                              // only ever set by transferEnforce, never by the request body
        const o = clean(name, rec);
        if (meta && meta.waktu) o.waktu_input = meta.waktu;          // the real moment of entry (not typed by the user)
        if (meta && meta.manualShift) o.keterangan = ("[shift dipilih manual] " + (o.keterangan || "")).trim();
        if (tftTable && !transferModeDateOk(o.tanggal)) throw new Bad("Mode Transfer hanya bisa mengisi data hari ini atau kemarin.");
        // same jalur spelling as the master before matching the natural key (resolveJalur below still validates it)
        if (name === "TRANSFER" && o.jalur) { const j = (await client.query("SELECT kode FROM jalur WHERE lower(kode) = lower($1)", [o.jalur])).rows[0]; if (j) o.jalur = j.kode; }
        // find existing: by id/pk, else by natural key (an empty optional key part always means a new row).
        // A NEW Transfer-mode transfer is always inserted: it may never overwrite an existing row through the natural key.
        let old = null;
        const idv = t.pk ? o[t.pk] : rec.id;
        if (t.pk) old = (await client.query(`SELECT * FROM ${t.table} WHERE ${t.pk}=$1`, [idv])).rows[0];
        else if (rec.id && uuidRe.test(String(rec.id))) old = (await client.query(`SELECT * FROM ${t.table} WHERE id=$1 ${t.soft ? "AND deleted_at IS NULL" : ""}`, [rec.id])).rows[0];
        const nullable = t.keyNullable || [];
        if (!old && t.key && !(name === "TRANSFER" && tmode) && !(t.keyOptional && t.key.some((k) => o[k] === null && !nullable.includes(k)))) {
          const vals = [];
          const cond = t.key.map((k) => (o[k] === null ? `${k} IS NULL` : (vals.push(o[k]), `${k}=$${vals.length}`))).join(" AND ");
          old = (await client.query(`SELECT * FROM ${t.table} WHERE ${cond} ${t.soft ? "AND deleted_at IS NULL" : ""}`, vals)).rows[0];
        }
        if (tftTable && old && (old.ft !== req.user.ft || !transferModeDateOk(old.tanggal))) throw new Bad(`Mode Transfer hanya bisa mengubah data FT ${req.user.ft} hari ini atau kemarin.`);
        // columns not sent by the client keep their old value (e.g. imported TERIMA_LAIN)
        if (old) for (const c of Object.keys(t.cols)) if (!(c in rec)) o[c] = old[c];
        await teraFill(client, name, rec, o);                       // liters from sounding when not sent
        if (name === "TRANSFER") o.jalur = await resolveJalur(client, o.jalur, "transfer", old ? old.jalur : null);   // only the admin's registered, active jalur
        // Transfer mode: rows entered by someone else can only be changed by that person or in General mode.
        // The FT form re-sends the other pengisian slot unchanged: such an untouched row is passed over instead of refused.
        if (tmode && FLOWMETER_TABLES.includes(name) && old && old.created_by && old.created_by !== req.user.id) {
          if (name !== "TRANSFER" && Object.keys(t.cols).every((c) => same(o[c], old[c]))) {
            saved.push(t.audit ? (await client.query(`SELECT x.*, cu.nama AS created_by_name, uu.nama AS updated_by_name FROM ${t.table} x LEFT JOIN users cu ON cu.id=x.created_by LEFT JOIN users uu ON uu.id=x.updated_by WHERE x.id=$1`, [old.id])).rows[0] : old);
            continue;
          }
          throw new Bad("Data ini diinput oleh user lain; hanya bisa diubah olehnya atau lewat Mode General.");
        }
        cur = { name, o };
        const cols = Object.keys(o);
        let row;
        if (old) {
          const sets = cols.map((c, i) => `${c}=$${i + 1}`); const vals = cols.map((c) => o[c]);
          if (t.audit) { sets.push(`updated_by=$${vals.length + 1}`, "updated_at=now()"); vals.push(req.user.id); }
          vals.push(t.pk ? old[t.pk] : old.id);
          row = (await client.query(`UPDATE ${t.table} SET ${sets.join(",")} WHERE ${t.pk || "id"}=$${vals.length} RETURNING *`, vals)).rows[0];
        } else {
          const c2 = [...cols], v2 = cols.map((c) => o[c]);
          if (t.audit || t.owner) { c2.push("created_by"); v2.push(req.user.id); }
          row = (await client.query(`INSERT INTO ${t.table} (${c2.join(",")}) VALUES (${c2.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING *`, v2)).rows[0];
        }
        if (t.audit) row = (await client.query(`SELECT x.*, cu.nama AS created_by_name, uu.nama AS updated_by_name FROM ${t.table} x LEFT JOIN users cu ON cu.id=x.created_by LEFT JOIN users uu ON uu.id=x.updated_by WHERE x.id=$1`, [row.id])).rows[0];
        await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,$3,$4,$5)",
          [req.user.id, old ? "UBAH" : "TAMBAH", t.table, String(row[t.pk || "id"]), o]);
        saved.push(row);
      }
      await client.query("COMMIT");
      res.json({ saved });
    } catch (e) {
      await client.query("ROLLBACK");
      if (e instanceof Bad) return res.status(400).json({ error: e.message });
      if (e.code === "23505" && cur && cur.name === "TRANSFER") { const x = cur.o; return res.status(409).json({ error: `Transfer ${x.dari}${x.jalur ? " " + x.jalur : ""} tanggal ${x.tanggal} dengan flow awal ${x.flow_awal} sudah ada (mungkin sudah diinput). Muat ulang data lalu ubah transfer yang ada.` }); }
      if (e.code === "23505") return res.status(409).json({ error: "Data dengan kunci yang sama sudah ada." });
      if (e.code === "23503") return res.status(400).json({ error: "Referensi tidak ditemukan (storage/jalur/PO belum terdaftar)." });
      throw e;
    } finally { client.release(); }
  }));

  r.delete("/:table/:id", auth(), wrap(async (req, res) => {
    const name = String(req.params.table).toUpperCase(), t = tableOr404(req, res); if (!t) return;
    if (!roleAllows(req.user.role, name, true)) return res.status(403).json({ error: req.user.role === "FUELMAN" ? "Hapus data hanya bisa lewat Mode General." : roleDenied(req.user.role) });
    if (!modeAllows(req.user.mode, name, true)) return res.status(403).json({ error: "Hapus data hanya bisa lewat Mode General." });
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
  const q = (s) => pool.query(s).then((x) => x.rows);
  const [trf, rec, ft, snd, lok, awal, sto, npo] = await Promise.all([
    q("SELECT tanggal,shift,pengisian,dari,ke,flow_awal,flow_akhir FROM transfers WHERE deleted_at IS NULL"),
    q("SELECT r.tanggal,r.shift,r.storage,r.transportir,r.flow_awal,r.flow_akhir,r.no_po,upper(po.supplier) AS supplier FROM receivings r LEFT JOIN purchase_orders po ON po.no_po=r.no_po WHERE r.deleted_at IS NULL"),
    q("SELECT id,tanggal,shift,pengisian,ft,transfer_in,flow_awal,flow_akhir,groundtest,transfer_out,sounding,sounding_qty,keterangan FROM ft_reports WHERE deleted_at IS NULL"),
    q("SELECT id,tanggal,shift,storage,sounding,qty,temp,terima_lain,keluar_lain,keterangan FROM fs_soundings WHERE deleted_at IS NULL"),
    q("SELECT tanggal,shift,ft,lokasi FROM ft_locations WHERE deleted_at IS NULL"),
    q("SELECT storage,tanggal,qty FROM stock_openings WHERE deleted_at IS NULL"),
    q("SELECT kode, jenis, aktif, urut FROM storages ORDER BY urut NULLS LAST, kode"),
    // Non-PO: TRANSFER seperti transfer biasa; PASOK seperti penerimaan non-PO (supplier/transportir NON-PO).
    // PASOK ke FT/FS10 masuk pen untuk split laporan DAN sebagai transfer dari 'NONPO' supaya stok FT ikut
    // (penIn hanya dibaca ledger untuk maintank); PASOK ke maintank cukup lewat pen.
    q("SELECT n.tanggal,n.shift,n.jenis,n.dari,n.ke,n.flow_awal,n.flow_akhir,n.qty,s.jenis AS ke_jenis FROM non_po_movements n JOIN storages s ON s.kode=n.ke WHERE n.deleted_at IS NULL"),
  ]);
  const nz = (v) => (v === null || v === undefined ? "" : v);
  const up = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toUpperCase(), nz(v)]));
  const trfNpo = [], penNpo = [];
  for (const x of npo) {
    if (x.jenis === "TRANSFER") trfNpo.push(up({ tanggal: x.tanggal, shift: x.shift, pengisian: 1, dari: x.dari, ke: x.ke, start_flow: x.flow_awal ?? 0, end_flow: x.flow_akhir ?? x.qty }));
    else {
      penNpo.push(up({ tanggal: x.tanggal, shift: x.shift, storage: x.ke, start_flow: 0, end_flow: x.qty, supplier: "NON-PO", transportir: "NON-PO" }));
      if (x.ke_jenis !== "MAINTANK") trfNpo.push(up({ tanggal: x.tanggal, shift: x.shift, pengisian: 1, dari: "NONPO", ke: x.ke, start_flow: 0, end_flow: x.qty }));
    }
  }
  return {
    trf: [...trf.map((x) => up({ ...x, start_flow: x.flow_awal, end_flow: x.flow_akhir })), ...trfNpo],
    pen: [...rec.map((x) => up({ ...x, start_flow: x.flow_awal, end_flow: x.flow_akhir })), ...penNpo],
    ft: ft.map(up), snd: snd.map(up), lok: lok.map(up), awal: awal.map(up), sto: sto.map((s) => ({ kode: s.kode, jenis: s.jenis, aktif: s.aktif, urut: s.urut })),
  };
}

export { ledger, DEFAULT_FT, MAINTANK };
