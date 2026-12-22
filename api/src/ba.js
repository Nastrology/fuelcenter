// Berita acara (BA): unit lists, SS6/SAP data per unit, saved BA documents with revisions, print counters.
// Port of apiBa* from Fuel.gs.txt. BA_DOC's JSON-in-6-cells trick is gone: the body is one jsonb column.
import { Router } from "express";
import * as P from "./presisi_core.js";
import { Bad, isDate, uuidRe, blockReceivingMode } from "./util.js";
import { loadMaster } from "./presisi.js";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const RESERVED = ["id", "key", "mode", "nomor", "from", "to", "rev", "createdAt", "createdBy", "updatedAt", "updatedBy", "_row"];
const MAX_BODY = 2_000_000;   // chars of JSON; the sheet allowed ~270k, a database row does not need that limit

// timestamps leave the API as local (WITA) text 'yyyy-MM-dd HH:mm:ss', like the sheets stored them
const wita = (d) => (d ? new Date(new Date(d).getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ") : "");
const nowWita = () => wita(new Date());

/** "/FUEL/PPA-SITE/<roman month>/<year>" for a WITA timestamp text 'yyyy-MM-dd ...' */
export const baSuffix = (now) => "/FUEL/PPA-SITE/" + ROMAN[+now.slice(5, 7) - 1] + "/" + now.slice(0, 4);
/** BA number: at least 2 digits, never truncated (100, 101 ... stay unique) */
export const baNomor = (seq, now) => String(seq).padStart(2, "0") + baSuffix(now);

function docOut(r) {
  const doc = { ...(r.isi || {}) };
  Object.assign(doc, { id: r.id, key: r.key, mode: r.mode, nomor: r.nomor, from: r.dari || "", to: r.sampai || "", rev: r.rev,
    createdAt: wita(r.created_at), createdBy: r.created_by || "", updatedAt: wita(r.updated_at), updatedBy: r.updated_by || "" });
  return doc;
}

export function baRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  // writes: staff only (ADMIN/SCM/GL: never fuelmen, never VIEWER), and only in General mode — as the old session check did
  const writer = [auth(), (req, res, next) => (!["ADMIN", "SCM", "GL"].includes(req.user.role) ? bad(res, req.user.role === "FUELMAN" ? "Login dengan Mode General untuk mengubah data BA." : "Akun ini hanya bisa melihat data (tidak bisa mengubah data BA).", 403)
    : req.user.mode !== "GENERAL" ? bad(res, "Login dengan Mode General untuk mengubah data BA.", 403) : next())];

  const unitsOf = async (key) => (await pool.query("SELECT owner, kode_unit AS code, std, jenis FROM ba_units WHERE key=$1 ORDER BY urut", [key]))
    .rows.map((x) => ({ owner: x.owner || "", code: x.code || "", std: x.std || "", jenis: x.jenis || "" }));

  r.get("/units", auth(), wrap(async (req, res) => { if (blockReceivingMode(req, res)) return; res.json({ rows: await unitsOf(String(req.query.key || "")) }); }));

  // check codes against the master: ok = found (canonical code), bad = not found + suggestions
  r.post("/units/check", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const M = await loadMaster(pool), ok = [], badRows = [];
    for (const row of Array.isArray((req.body || {}).rows) ? req.body.rows : []) {
      const code = String(row.code === null || row.code === undefined ? "" : row.code).trim();
      if (!code) continue;
      const std = P.lookupStd(code, M);
      if (P.inMaster(std, M)) { const info = M.info[P.norm(std)]; ok.push({ owner: String(row.owner || "").trim() || info.o || "", code: info.c, std: info.c, jenis: info.j || "", asal: code }); }
      else badRows.push({ owner: String(row.owner || "").trim(), code, recs: P.recommend(code, M, 5) });
    }
    res.json({ ok, bad: badRows });
  }));

  // replace the unit list of one BA type
  r.post("/units", ...writer, wrap(async (req, res) => {
    const key = String((req.body || {}).key || "").trim(), list = Array.isArray((req.body || {}).list) ? req.body.list : [];
    if (!key) return bad(res, "key wajib diisi.");
    const M = await loadMaster(pool), client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM ba_units WHERE key=$1", [key]);
      for (let i = 0; i < list.length; i++) {
        const u = list[i] || {}, std = String(u.std || u.code || "").trim();
        await client.query("INSERT INTO ba_units (key, urut, owner, kode_unit, std, jenis, unit_id) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [key, i + 1, u.owner || "", u.code || u.std || "", std, u.jenis || "", P.resolveUnit(std, M)]);
      }
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'UBAH','ba_units',$2,$3)", [req.user.id, key, { n: list.length }]);
      await client.query("COMMIT");
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
    res.json({ rows: await unitsOf(key) });
  }));

  // SS6 / SAP per unit per day for a list of standard codes; SARANA mode also returns the raw SS6 transactions
  r.post("/data", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { stds, from, to, mode } = req.body || {};
    const out = { grid: {}, trx: [] };
    if (!Array.isArray(stds) || !isDate(from) || !isDate(to)) return res.json(out);
    const M = await loadMaster(pool), byId = {};
    stds.forEach((c) => { const info = M.info[P.norm(c)]; if (info) byId[info.id] = String(c); });
    const ids = Object.keys(byId); if (!ids.length) return res.json(out);
    const add = (id, d, k, v) => { const c = byId[id], o = out.grid[c] || (out.grid[c] = {}), x = o[d] || (o[d] = { s: 0, a: 0 }); x[k] += v; };
    (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, unit_id, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND unit_id = ANY($1::uuid[]) AND tanggal BETWEEN $2 AND $3 GROUP BY 1,2", [ids, from, to])).rows.forEach((x) => add(x.unit_id, x.d, "s", x.v));
    (await pool.query("SELECT to_char(doc_date,'YYYY-MM-DD') d, unit_id, (-sum(qty))::float v FROM sap_movements WHERE unit_id = ANY($1::uuid[]) AND doc_date BETWEEN $2 AND $3 GROUP BY 1,2", [ids, from, to])).rows.forEach((x) => add(x.unit_id, x.d, "a", x.v));
    if (mode === "SARANA") {
      out.trx = (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, unit_id, volume::float v, hm::float hm, shift, to_char(jam,'HH24:MI:SS') t, transaction_id FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND unit_id = ANY($1::uuid[]) AND tanggal BETWEEN $2 AND $3 ORDER BY tanggal, jam, transaction_id", [ids, from, to]))
        .rows.map((x) => ({ d: x.d, unit: byId[x.unit_id], vol: x.v, hm: x.hm || 0, shift: Math.round(x.shift || 0) || "", time: x.t || "", trx: x.transaction_id }));
    }
    res.json(out);
  }));

  r.get("/docs", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { rows } = await pool.query("SELECT * FROM ba_documents WHERE key=$1 ORDER BY created_at DESC, nomor DESC", [String(req.query.key || "")]);
    res.json({ rows: rows.map(docOut) });
  }));

  // new BA = automatic number (sequence per month of saving); edit = needs {pengganti, alasan, gl}, revision +1
  r.post("/docs", ...writer, wrap(async (req, res) => {
    const doc = { ...((req.body || {}).doc || {}) }, ed = (req.body || {}).ed || null;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('ba_documents'))");
      const old = doc.id ? (uuidRe.test(String(doc.id)) ? (await client.query("SELECT * FROM ba_documents WHERE id=$1", [doc.id])).rows[0] : null) : null;
      if (doc.id && !old) throw new Bad("BA tidak ditemukan.");
      const now = nowWita(), who = req.user.nama;
      let nomor, rev, edits;
      if (old) {
        if (!ed || !String(ed.pengganti || "").trim() || !String(ed.alasan || "").trim() || !String(ed.gl || "").trim()) throw new Bad("Isi nama pengganti, alasan, dan GL yang mengetahui.");
        nomor = old.nomor; rev = old.rev + 1;
        edits = ((old.isi || {}).edits || []).concat([{ at: now, rev, pengganti: ed.pengganti, alasan: ed.alasan, gl: ed.gl, user: who }]);
      } else {
        // next number of this month = highest existing number + 1 (count+1 collided after a delete); under the advisory lock above; 100+ allowed
        const suffix = baSuffix(now);
        const max = (await client.query("SELECT max(substring(nomor from '^([0-9]+)/')::int) m FROM ba_documents WHERE nomor ~ '^[0-9]+/' AND substring(nomor from '^[0-9]+(/.*)$') = $1", [suffix])).rows[0].m;
        nomor = baNomor((max || 0) + 1, now);
        rev = 0; edits = [];
      }
      const from = doc.from || (old ? old.dari : null), to = doc.to || (old ? old.sampai : null);
      if ((from && !isDate(String(from).slice(0, 10))) || (to && !isDate(String(to).slice(0, 10)))) throw new Bad("Tanggal BA tidak valid.");
      const body = {}; Object.keys(doc).forEach((k) => { if (!RESERVED.includes(k)) body[k] = doc[k]; });
      body.edits = edits;
      if (JSON.stringify(body).length > MAX_BODY) throw new Bad("Isi BA terlalu besar, kurangi rentang tanggal / jumlah unit.");
      let row;
      if (old) {
        row = (await client.query("UPDATE ba_documents SET key=$2, mode=$3, dari=$4, sampai=$5, rev=$6, isi=$7::jsonb, updated_at=now(), updated_by=$8 WHERE id=$1 RETURNING *",
          [old.id, doc.key || old.key, doc.mode || old.mode, from ? String(from).slice(0, 10) : null, to ? String(to).slice(0, 10) : null, rev, JSON.stringify(body), who])).rows[0];
        await client.query("INSERT INTO ba_edit_log (ba_nomor, rev, pengganti, alasan, gl, user_id, user_name) VALUES ($1,$2,$3,$4,$5,$6,$7)", [nomor, rev, ed.pengganti, ed.alasan, ed.gl, req.user.id, who]);
      } else {
        row = (await client.query("INSERT INTO ba_documents (nomor, key, mode, dari, sampai, rev, isi, created_by) VALUES ($1,$2,$3,$4,$5,0,$6::jsonb,$7) RETURNING *",
          [nomor, doc.key || null, doc.mode || null, from ? String(from).slice(0, 10) : null, to ? String(to).slice(0, 10) : null, JSON.stringify(body), who])).rows[0];
      }
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'ba_documents',$3,$4)", [req.user.id, old ? "UBAH" : "TAMBAH", row.id, { nomor, rev }]);
      await client.query("COMMIT");
      res.json(docOut(row));
    } catch (e) {
      await client.query("ROLLBACK");
      if (e instanceof Bad) return bad(res, e.message);
      throw e;
    } finally { client.release(); }
  }));

  // print counter: every call returns the next "cetak ke-n" for this (type, range)
  r.post("/nomor", ...writer, wrap(async (req, res) => {
    const { jenis, from, to } = req.body || {};
    const key = `${jenis}|${from}|${to}`;
    const { rows } = await pool.query(
      `INSERT INTO ba_print_log (key, jenis, dari, sampai, jumlah_cetak, terakhir, terakhir_oleh) VALUES ($1,$2,$3,$4,1,now(),$5)
       ON CONFLICT (key) DO UPDATE SET jumlah_cetak = ba_print_log.jumlah_cetak + 1, terakhir = now(), terakhir_oleh = EXCLUDED.terakhir_oleh RETURNING jumlah_cetak`,
      [key, String(jenis || ""), String(from || ""), String(to || ""), req.user.nama]);
    res.json({ n: rows[0].jumlah_cetak });
  }));
  return r;
}
