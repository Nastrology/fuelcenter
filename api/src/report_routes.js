import { Router } from "express";
import { toLedgerInput } from "./fuel.js";
import { ledger, keyAdd } from "./ledger.js";
import * as R from "./reports.js";
import { isDate, rangeError } from "./util.js";

const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");
const MAX_RANGE = 93;   // days per ft / flow request (the page asks month-to-date by default); every day is computed in memory

/** SS6 / SAP per FT, as the old _REKAP_FT / _REKAP_FT_SHIFT sheets (validated against the workbook: 341 + 613 rows, 0 diff). */
export async function loadRekap(pool, from, to) {
  const ss6 = {}, ss6s = {}, ss6Ft = {}, sapFt = {};
  const a = await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, upper(gas_station) g, sum(volume)::float v FROM ss6_transactions WHERE tanggal BETWEEN $1 AND $2 GROUP BY 1,2", [from, to]);
  a.rows.forEach((r) => { ss6[r.d + "|" + r.g] = r.v; ss6Ft[r.g] = (ss6Ft[r.g] || 0) + r.v; });
  const b = await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, shift, sum(volume)::float v FROM ss6_transactions WHERE tanggal BETWEEN $1 AND $2 AND shift IS NOT NULL GROUP BY 1,2", [from, to]);
  b.rows.forEach((r) => { ss6s[r.d + "|" + r.shift] = r.v; });
  const c = await pool.query("SELECT upper(sloc) s, (-sum(qty))::float v FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 GROUP BY 1", [from, to]);
  c.rows.forEach((r) => { sapFt[r.s] = r.v; });
  return { ss6, ss6s, ss6Ft, sapFt };
}

/** flowmeter vs SS6/SAP per FT over a range (also used by the dashboard) */
export async function flowReport(pool, from, to) {
  const D = await toLedgerInput(pool);
  const recs = D.ft.filter((x) => x.TANGGAL >= from && x.TANGGAL <= to);
  const { ss6Ft, sapFt } = await loadRekap(pool, from, to);
  const upd = (await pool.query("SELECT to_char(max(waktu) AT TIME ZONE 'Asia/Makassar','DD/MM/YYYY HH24:MI') u FROM upload_batches")).rows[0];
  return { ...R.flowRange(D, recs, from, to, ss6Ft, sapFt), updated: upd.u };
}

export function reportRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m) => res.status(400).json({ error: m });
  const withLedger = async (from, to, only) => {
    const D = await toLedgerInput(pool);
    if (only) D.sto = D.sto.filter((s) => s.kode === only);
    return { D, L: ledger(D, from, to) };
  };

  r.get("/grid", auth(), wrap(async (req, res) => {
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.grid(D, L, req.query.day, req.query.shift));
  }));
  r.get("/ft", auth(), wrap(async (req, res) => {
    let { code, from, to } = req.query;
    if (!code || !isDate(from)) return bad(res, "Pilih FT dan tanggal.");
    if (!isDate(to)) to = from; if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const { D, L } = await withLedger(from, to);
    res.json(R.ftRange(D, L, code, from, to));
  }));
  r.get("/daily", auth(), wrap(async (req, res) => {
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.daily(D, L, req.query.day));
  }));
  r.get("/closing", auth(), wrap(async (req, res) => {
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.closing(D, L, req.query.day));
  }));
  r.get("/stock", auth(), wrap(async (req, res) => {
    const { code, month } = req.query;
    if (!code || !isMonth(month)) return bad(res, "code and month (YYYY-MM) required");
    if (rangeError(`${month}-01`, `${month}-01`)) return bad(res, rangeError(`${month}-01`, `${month}-01`));
    const { D, L } = await withLedger(`${month}-01`, R.lastDayKey(month), String(code).trim().toUpperCase());
    const out = R.stock(D, L, code, month);
    if (!out) return res.status(404).json({ error: `Storage ${code} tidak ada di master.` });
    res.json(out);
  }));
  r.get("/monthly", auth(), wrap(async (req, res) => {
    const { month } = req.query;
    if (!isMonth(month)) return bad(res, "month (YYYY-MM) required");
    if (rangeError(`${month}-01`, `${month}-01`)) return bad(res, rangeError(`${month}-01`, `${month}-01`));
    const from = `${month}-01`, to = R.lastDayKey(month);
    const { D, L } = await withLedger(from, to);
    const { ss6, ss6s } = await loadRekap(pool, from, to);
    res.json(R.monthly(D, L, month, ss6, ss6s));
  }));
  r.get("/flow", auth(), wrap(async (req, res) => {
    let { from, to } = req.query;
    if (!isDate(from)) return bad(res, "Pilih tanggal.");
    if (!isDate(to)) to = from; if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    res.json(await flowReport(pool, from, to));
  }));
  return r;
}
