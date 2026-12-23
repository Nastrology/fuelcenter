import { Router } from "express";
import { toLedgerInput } from "./fuel.js";
import { ledger, keyAdd } from "./ledger.js";
import * as R from "./reports.js";
import { isDate, rangeError, makassarToday, blockReceivingMode } from "./util.js";
import * as SLA from "./sla.js";
import { buildMaster } from "./presisi_core.js";
import { computeRecvDashboard, validateRecvDashQuery } from "./recv_dashboard.js";
import { computeTangkiDashboard, bolehLihatTangki, tangkiFieldRangeError } from "./tangki_dashboard.js";
import { computeRingkas, ringkasQueryError } from "./recv_ringkas.js";
import { sapGrSheet, materialMap } from "./recv_sap.js";
import { fieldReceiver } from "./receiving.js";

const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");
// Tabel/kolom baru belum ada di server (mis. transfers.qty): degrade kosong, jangan 500.
// Input Fuel Truck (/ft) dan laporan lain membaca ledger yang sama.
const missingRel = (e) => e && (e.code === "42P01" || e.code === "42703" || e.code === "42501");
const safeRows = async (pool, sql, params = []) => {
  try { return (await pool.query(sql, params)).rows; }
  catch (e) { if (missingRel(e)) { console.error("report degrade", e.message); return []; } throw e; }
};
const EMPTY_LEDGER = () => ({ trf: [], pen: [], ft: [], snd: [], lok: [], awal: [], sto: [] });
const MAX_RANGE = 93;   // days per ft / flow request (the page asks month-to-date by default); every day is computed in memory

/** Master unit (same query as presisi.js loadMaster, local copy to avoid a require cycle). */
async function loadMasterSla(pool) {
  const units = await safeRows(pool, "SELECT id, kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif FROM units ORDER BY seq");
  const aliases = await safeRows(pool, "SELECT a.seq::int AS seq, a.alias, u.kode_standar, a.catatan FROM unit_aliases a JOIN units u ON u.id = a.unit_id ORDER BY a.seq");
  return buildMaster(units, aliases);
}
/** GENERAL mode only: ADMIN/SCM/GL/VIEWER pass, TRANSFER/RECEIVING get 403 (§8 v1, plan §7.2). */
export const generalOnly = (req, res) => {
  if (req.user.mode !== "GENERAL") { res.status(403).json({ error: "Menu ini hanya untuk Mode General." }); return false; }
  return true;
};
const S1_SQL = `SELECT transaction_id, unit_raw, unit_id, to_char(tanggal,'YYYY-MM-DD') tanggal, shift,
  jam::text jam, volume::float volume, hm::float hm, gas_station, lokasi, fuelman
  FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 ORDER BY unit_raw, tanggal, jam, transaction_id`;
const S2_SQL = `SELECT unit_raw, to_char(tanggal,'YYYY-MM-DD') tanggal, shift, nrp,
  hm_awal::float hm_awal, hm_akhir::float hm_akhir FROM hm_readings WHERE tanggal BETWEEN $1 AND $2`;
async function slaMeta(pool) {
  const m = (await safeRows(pool, "SELECT to_char(min(tanggal),'YYYY-MM-DD') mn, to_char(max(tanggal),'YYYY-MM-DD') mx, array_agg(DISTINCT to_char(tanggal,'YYYY-MM')) months FROM ss6_transactions WHERE coalesce(volume,0) <> 0"))[0] || {};
  const upd = (await safeRows(pool, "SELECT to_char(max(waktu) AT TIME ZONE 'Asia/Makassar','DD/MM/YYYY HH24:MI') u FROM upload_batches"))[0] || {};
  return { months: (m.months || []).sort(), min: m.mn, max: m.mx, updated: upd.u || null };
}
const cleanRow = (r) => {
  const { unitNorm, isDispenser, ...out } = r;
  return out;
};

/** Validate the /sla/range query (gran D/W/M, shift 1/2/empty, to >= from, max 93 days,
 *  from/to must be YYYY-MM-DD). Returns an Indonesian error message, or null when valid. */
export function validateSlaRangeQuery(q) {
  const { from, to, gran = "D", shift = "" } = q || {};
  if (!isDate(from) || !isDate(to)) return "from and to (YYYY-MM-DD) required";
  if (to < from) return "to harus >= from";
  const re = rangeError(from, to, MAX_RANGE);
  if (re) return re;
  if (!["D", "W", "M"].includes(gran)) return "gran harus D, W, atau M";
  if (shift !== "" && !["1", "2"].includes(String(shift))) return "shift harus 1, 2, atau kosong";
  return null;
}

/** SS6 / SAP per FT, as the old _REKAP_FT / _REKAP_FT_SHIFT sheets (validated against the workbook: 341 + 613 rows, 0 diff). */
export async function loadRekap(pool, from, to) {
  const ss6 = {}, ss6s = {}, ss6Ft = {}, sapFt = {};
  const a = { rows: await safeRows(pool, "SELECT to_char(tanggal,'YYYY-MM-DD') d, upper(gas_station) g, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 GROUP BY 1,2", [from, to]) };
  a.rows.forEach((r) => { ss6[r.d + "|" + r.g] = r.v; ss6Ft[r.g] = (ss6Ft[r.g] || 0) + r.v; });
  const b = { rows: await safeRows(pool, "SELECT to_char(tanggal,'YYYY-MM-DD') d, shift, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 AND shift IS NOT NULL GROUP BY 1,2", [from, to]) };
  b.rows.forEach((r) => { ss6s[r.d + "|" + r.shift] = r.v; });
  const c = { rows: await safeRows(pool, "SELECT upper(sloc) s, (-sum(qty))::float v FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 GROUP BY 1", [from, to]) };
  c.rows.forEach((r) => { sapFt[r.s] = r.v; });
  return { ss6, ss6s, ss6Ft, sapFt };
}

/** flowmeter vs SS6/SAP per FT over a range (also used by the dashboard) */
export async function flowReport(pool, from, to) {
  const D = await toLedgerInput(pool).catch((e) => { if (missingRel(e)) return EMPTY_LEDGER(); throw e; });
  const recs = D.ft.filter((x) => x.TANGGAL >= from && x.TANGGAL <= to);
  const { ss6Ft, sapFt } = await loadRekap(pool, from, to);
  const upd = (await safeRows(pool, "SELECT to_char(max(waktu) AT TIME ZONE 'Asia/Makassar','DD/MM/YYYY HH24:MI') u FROM upload_batches"))[0] || {};
  return { ...R.flowRange(D, recs, from, to, ss6Ft, sapFt), updated: upd.u };
}

export function reportRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m) => res.status(400).json({ error: m });
  const withLedger = async (from, to, only) => {
    const D = await toLedgerInput(pool).catch((e) => { if (missingRel(e)) { console.error("withLedger degrade", e.message); return EMPTY_LEDGER(); } throw e; });
    if (only) D.sto = D.sto.filter((s) => s.kode === only);
    return { D, L: ledger(D, from, to) };
  };

  r.get("/grid", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.grid(D, L, req.query.day, req.query.shift));
  }));
  r.get("/ft", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    let { code, from, to } = req.query;
    if (!code || !isDate(from)) return bad(res, "Pilih FT dan tanggal.");
    if (!isDate(to)) to = from; if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const { D, L } = await withLedger(from, to);
    res.json(R.ftRange(D, L, code, from, to));
  }));
  r.get("/daily", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.daily(D, L, req.query.day));
  }));
  r.get("/closing", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.closing(D, L, req.query.day));
  }));
  r.get("/stock", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { code, month } = req.query;
    if (!code || !isMonth(month)) return bad(res, "code and month (YYYY-MM) required");
    if (rangeError(`${month}-01`, `${month}-01`)) return bad(res, rangeError(`${month}-01`, `${month}-01`));
    const { D, L } = await withLedger(`${month}-01`, R.lastDayKey(month), String(code).trim().toUpperCase());
    const out = R.stock(D, L, code, month);
    if (!out) return res.status(404).json({ error: `Storage ${code} tidak ada di master.` });
    res.json(out);
  }));
  r.get("/monthly", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { month } = req.query;
    if (!isMonth(month)) return bad(res, "month (YYYY-MM) required");
    if (rangeError(`${month}-01`, `${month}-01`)) return bad(res, rangeError(`${month}-01`, `${month}-01`));
    const from = `${month}-01`, to = R.lastDayKey(month);
    const { D, L } = await withLedger(from, to);
    const { ss6, ss6s } = await loadRekap(pool, from, to);
    res.json(R.monthly(D, L, month, ss6, ss6s));
  }));
  r.get("/flow", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    let { from, to } = req.query;
    if (!isDate(from)) return bad(res, "Pilih tanggal.");
    if (!isDate(to)) to = from; if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    res.json(await flowReport(pool, from, to));
  }));

  /* ---------- Dashboard Daily v2: SLA per unit (docs/daily-dashboard-plan.md §7.2) ---------- */
  r.get("/sla/meta", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    res.json(await slaMeta(pool));
  }));
  r.get("/sla/range", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    let { from, to, gran = "D", kat1 = "", kat2 = "", jenis = "", owner = "", model = "", shift = "", ft = "", q = "", onlyHm = "" } = req.query;
    const vErr = validateSlaRangeQuery(req.query);
    if (vErr) return bad(res, vErr);
    const [ss6, hm, master, meta] = await Promise.all([
      safeRows(pool, S1_SQL, [from, to]),
      safeRows(pool, S2_SQL, [from, to]),
      loadMasterSla(pool), slaMeta(pool),
    ]);
    const out = SLA.computeRange(ss6, hm, master, { from, to, gran, shift: String(shift || ""), ft: String(ft || "") });
    // master-dimension filters + search + onlyHm apply to the computed rows (kat1/kat2 groups:
    // "" = any, "(tanpa kategori)" = empty value, "(belum terdaftar)" = unit_id null)
    const dimMatch = SLA.dimMatch;
    const qn = SLA.normUnit(q);
    let rows = out.rows.filter((x) => {
      if (!dimMatch(kat1, x.kat1, x.terdaftar)) return false;
      if (!dimMatch(kat2, x.kat2, x.terdaftar)) return false;
      if (!dimMatch(jenis, x.kat, x.terdaftar)) return false;
      if (owner && x.owner !== owner) return false;
      if (model && x.model !== model) return false;
      if (onlyHm === "1" && !(x.totalHm > 0)) return false;
      if (qn && SLA.normUnit(x.unit).indexOf(qn) < 0) return false;
      return true;
    });
    res.json({ from, to, gran, periods: out.periods, belumTerdaftar: out.belumTerdaftar,
      rows: rows.map(cleanRow), ft: out.ft, info: out.info, updated: meta.updated, dataMax: meta.max });
  }));
  r.get("/sla/unit/:unit/transactions", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    let { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return bad(res, "from and to (YYYY-MM-DD) required");
    if (to < from) return bad(res, "to harus >= from");
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1), perPage = 100;
    const want = SLA.normUnit(decodeURIComponent(req.params.unit));
    const [ss6, hm] = await Promise.all([safeRows(pool, S1_SQL, [from, to]), safeRows(pool, S2_SQL, [from, to])]);
    const hmIdx = SLA.buildHmIndex(hm);
    const mine = ss6.filter((r) => SLA.normUnit(r.unit_raw) === want);
    // mark abaikan / fromHm per (unit, month), like the reference api_getUnitTransactions
    const byMonth = new Map();
    for (const r of mine) {
      const hmRaw = r.hm == null ? null : Number(r.hm);
      let hmEff = hmRaw, fromHm = false;
      if (!(hmEff > 0)) { const alt = SLA.lookupHm(hmIdx, want, r.tanggal, r.shift); if (alt != null) { hmEff = alt; fromHm = true; } }
      const rec = { key: r.tanggal + " " + (r.jam || "00:00:00") + " " + r.transaction_id, tgl: r.tanggal, vol: Number(r.volume) || 0, hm: hmEff, fromHm, src: r, hmAsli: hmRaw };
      const k = String(r.tanggal).slice(0, 7);
      if (!byMonth.has(k)) byMonth.set(k, []);
      byMonth.get(k).push(rec);
    }
    const all = [];
    for (const recs of byMonth.values()) {
      SLA.computeUnit(recs);
      for (const x of recs) all.push({ tid: x.src.transaction_id, tgl: x.src.tanggal, jam: x.src.jam, shift: x.src.shift,
        liter: Number(x.src.volume) || 0, hmAsli: x.hmAsli, hm: x.hm, fromHm: x.fromHm,
        abaikan: x.hm != null && x.hm > 0 && (!x.inChain || !!x.jump), gs: x.src.gas_station, loc: x.src.lokasi });
    }
    all.sort((a, b) => (a.tgl < b.tgl ? -1 : a.tgl > b.tgl ? 1 : (a.jam === null) - (b.jam === null) || (a.jam < b.jam ? -1 : a.jam > b.jam ? 1 : 0) || (a.tid < b.tid ? -1 : 1)));
    const total = all.length;
    res.json({ total, page, perPage, rows: all.slice((page - 1) * perPage, page * perPage) });
  }));
  r.get("/sla/unit/:unit", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    let { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return bad(res, "from and to (YYYY-MM-DD) required");
    if (to < from) return bad(res, "to harus >= from");
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const want = SLA.normUnit(decodeURIComponent(req.params.unit));
    const [ss6, hm, master] = await Promise.all([
      safeRows(pool, S1_SQL, [from, to]),
      safeRows(pool, S2_SQL, [from, to]),
      loadMasterSla(pool),
    ]);
    const mine = ss6.filter((r) => SLA.normUnit(r.unit_raw) === want);
    if (!mine.length) return res.status(404).json({ error: `Unit ${req.params.unit} tidak ada di rentang ini.` });
    const out = SLA.computeRange(mine, hm, master, { from, to, gran: "D" });
    const row = out.rows[0];
    const daily = out.daily.filter((d) => d.unitNorm === want).sort((a, b) => (a.tgl < b.tgl ? -1 : 1))
      .map((d) => ({ tgl: d.tgl, n: d.n, liter: d.liter, hm: d.hm, awal: d.awal, akhir: d.akhir, buang: d.buang, dariHm: d.dariHm }));
    const byMonth = new Map();
    for (const d of daily) {
      const k = d.tgl.slice(0, 7);
      let m = byMonth.get(k);
      if (!m) { m = { bln: k, n: 0, liter: 0, hmAwal: null, hmAkhir: null, totalHm: 0, dibuang: 0, dariHm: 0 }; byMonth.set(k, m); }
      m.n += d.n; m.liter += d.liter; m.totalHm = Math.round((m.totalHm + d.hm) * 10) / 10; m.dibuang += d.buang; m.dariHm += d.dariHm;
      if (m.hmAwal === null && d.awal !== null) m.hmAwal = d.awal;
      if (d.akhir !== null) m.hmAkhir = d.akhir;
    }
    const monthly = [...byMonth.values()].sort((a, b) => (a.bln < b.bln ? -1 : 1)).map((m) => ({
      ...m, lhm: m.totalHm > 0 ? Math.round((m.liter / m.totalHm) * 100) / 100 : null,
      hml: m.liter > 0 && m.totalHm > 0 ? Math.round((m.totalHm / m.liter) * 1000) / 1000 : null,
      status: SLA.statusOf(m.totalHm > 0 ? Math.round((m.liter / m.totalHm) * 100) / 100 : null, null, m.totalHm, m.n, row.isDispenser),
    }));
    res.json({ unit: row.unit, tipe: row.tipe, model: row.model, owner: row.owner, kat: row.kat,
      kat1: row.kat1, kat2: row.kat2, std: row.std, status: row.status, terdaftar: row.terdaftar, daily, monthly });
  }));
  /* ---------- Dashboard Penerimaan: agregat penerimaan + kualitas (GENERAL saja) ---------- */
  r.get("/penerimaan", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    const vErr = validateRecvDashQuery(req.query);
    if (vErr) return bad(res, vErr);
    res.json(await computeRecvDashboard(pool, req.query));
  }));

  /* ---------- Rekap penerimaan format SAP (GR 101): ADMIN/SCM/GL Mode General + penerima lapangan ---------- */
  r.get("/penerimaan-sap", auth(), wrap(async (req, res) => {
    if (!fieldReceiver(req.user)) {
      if (!generalOnly(req, res)) return;
      if (!["ADMIN", "SCM", "GL"].includes(req.user.role)) return res.status(403).json({ error: "Rekap SAP hanya untuk ADMIN/SCM/GL dan penerima lapangan." });
    }
    const { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return bad(res, "from dan to (YYYY-MM-DD) wajib diisi");
    const re = rangeError(from, to, 93);
    if (re) return bad(res, re);
    const rows = (await pool.query(
      `SELECT r.id, to_char(r.tanggal,'YYYY-MM-DD') tanggal, r.shift, r.transportir, r.driver, r.no_dokumen, r.no_po, r.kapasitas::float kapasitas,
              r.storage, r.jalur, to_char(r.jam_start,'HH24:MI') jam_start, to_char(r.jam_stop,'HH24:MI') jam_stop,
              r.flow_awal::float flow_awal, r.flow_akhir::float flow_akhir, r.qty_flow::float qty_flow, r.approval_gl, t.nopol
         FROM receivings r LEFT JOIN transport_trucks t ON t.id = r.truck_id
        WHERE r.deleted_at IS NULL AND r.tanggal BETWEEN $1 AND $2`, [from, to])).rows;
    const mt = (await pool.query("SELECT upper(kode) k FROM storages WHERE jenis='MAINTANK'")).rows.map((x) => x.k);
    const mat = (await pool.query(
      `SELECT upper(trim(sloc)) sloc, trim(material) material, trim(plant) plant, count(*)::int n FROM sap_movements
        WHERE upper(trim(coalesce(sloc,''))) = ANY($1::text[]) GROUP BY 1,2,3`, [mt])).rows;
    const ids = rows.slice().sort((a, b) => a.tanggal.localeCompare(b.tanggal) || (a.shift || 0) - (b.shift || 0) ||
      String(a.jam_start || "").localeCompare(String(b.jam_start || "")) || String(a.no_dokumen || "").localeCompare(String(b.no_dokumen || ""))).map((x) => x.id);
    res.json({ nama: `GR SAP penerimaan ${from} sd ${to}`, rows: sapGrSheet(rows, materialMap(mat)), ids });
  }));

  /* ---------- Dashboard Tangki Maintank: guard §3 plan dashboard-tangki ----------
     fieldReceiver (FUELMAN RECEIVING boleh_terima) atau GENERAL ADMIN/SCM/GL/VIEWER.
     FUELMAN TRANSFER dan STAFF/VIEWER mode RECEIVING kena 403. */
  r.get("/tangki", auth(), wrap(async (req, res) => {
    if (!bolehLihatTangki(req.user)) return res.status(403).json({ error: "Menu ini hanya untuk penerima lapangan (Mode Receiving) atau Mode General." });
    const vErr = validateRecvDashQuery(req.query);
    if (vErr) return bad(res, vErr);
    const fErr = tangkiFieldRangeError(req.user, req.query);
    if (fErr) return bad(res, fErr);
    res.json(await computeTangkiDashboard(pool, req.query));
  }));

  /* ---------- Ringkasan penerimaan Mode Receiving: per jalur / PO / transportir + deviasi per PO ----------
     Penonton sama dengan Dashboard Tangki (penerima lapangan, atau ADMIN/SCM/GL/VIEWER di Mode General). */
  r.get("/penerimaan-ringkas", auth(), wrap(async (req, res) => {
    if (!bolehLihatTangki(req.user)) return res.status(403).json({ error: "Menu ini hanya untuk penerima lapangan (Mode Receiving) atau Mode General." });
    const vErr = ringkasQueryError(req.query);
    if (vErr) return bad(res, vErr);
    res.json(await computeRingkas(pool, req.query));
  }));

  /* ---------- Fase 4: mirror hari itu (v1 §8.3) ---------- */
  r.get("/daily-mirror", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    const day = isDate(req.query.day) ? req.query.day : makassarToday();
    const m = (await pool.query(
      `SELECT count(*)::int trx, coalesce(sum(volume),0)::float liter FROM refuel_mirror
        WHERE date(waktu_isi AT TIME ZONE 'Asia/Makassar') = $1`, [day])).rows[0];
    const perFt = (await pool.query(
      `SELECT regexp_replace(upper(coalesce(ft,'')), '^FT', '') ft, count(*)::int trx, coalesce(sum(volume),0)::float liter
         FROM refuel_mirror WHERE date(waktu_isi AT TIME ZONE 'Asia/Makassar') = $1 GROUP BY 1 ORDER BY 3 DESC`, [day])).rows;
    const q = (await pool.query("SELECT count(*)::int menunggu FROM bbm_review WHERE status='MENUNGGU'")).rows[0];
    res.json({ day, trx: m.trx, liter: m.liter, perFt, menunggu: q.menunggu });
  }));
  return r;
}
