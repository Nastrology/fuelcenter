// SLA per unit (Dashboard Daily v2) — port of computeUnit / lookupHm / periodKey / statusOf_
// from the reference Apps Script (~/workspace/user/files/code.gs.txt).
// Pure functions only (same pattern as presisi_core.js): no DB, no I/O, so they can be
// unit-tested without a database. All "empty" numerics are null in the result (contract §7.2
// of docs/daily-dashboard-plan.md), not '' as in the reference.
import { buildMaster, lookupStd, norm } from "./presisi_core.js";

export const JUMP_FACTOR = 10;
export const JUMP_MIN = 50;
export const HM_SHIFT_MAP = {};   // empty = match by date only (decision §5b, option b1)

/** "MH 1508" / "MH-1508" / "mh1508 " -> "MH1508" (normUnit of the reference). */
export const normUnit = (s) => String(s == null ? "" : s).toUpperCase().replace(/[\s\-_./]/g, "");

/** "LV EKA-1002" -> "LV", "D85162" -> "D", "WT-BTN-1810" -> "WT" (prefixOf of the reference). */
export function prefixOf(s) {
  const m = String(s == null ? "" : s).toUpperCase().trim().match(/^[A-Z]+/);
  return m ? m[0] : "";
}

const pad2 = (n) => String(n).padStart(2, "0");
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Period key: D = date, W = Monday starting that week, M = YYYY-MM (periodKey of the reference). */
export function periodKey(tgl, gran) {
  if (gran === "M") return tgl.slice(0, 7);
  if (gran === "W") {
    const d = new Date(Date.UTC(+tgl.slice(0, 4), +tgl.slice(5, 7) - 1, +tgl.slice(8, 10)));
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }
  return tgl;
}

/** All period keys between from..to (inclusive) for a granularity, in order. */
export function periodList(from, to, gran) {
  const out = [];
  const d = new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10)));
  const end = new Date(Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)));
  let last = "";
  for (; d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const t = d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
    const k = periodKey(t, gran);
    if (k !== last) { out.push(k); last = k; }
  }
  return out;
}

/* ---------- HM fallback index (buildHmIndex of the reference) ---------- */
/**
 * segments: [{ unit_raw, tanggal, shift, hm_awal, hm_akhir }] (hm_readings rows).
 * Open segments (hm_akhir null) enter the index with stop = start = hm_awal (decision §5b),
 * so their fallback value is hm_awal, still counted as dariHm.
 */
export function buildHmIndex(segments) {
  const idx = {};
  for (const s of segments || []) {
    const unit = normUnit(s.unit_raw), tgl = s.tanggal;
    if (!unit || !tgl) continue;
    let a = Number(s.hm_awal), b = s.hm_akhir == null ? null : Number(s.hm_akhir);
    if (!(a > 0) && b > 0) a = b;
    if (!(b > 0)) b = a;
    if (!(a > 0)) continue;
    const k = unit + "|" + tgl;
    (idx[k] || (idx[k] = [])).push({ shift: String(s.shift == null ? "" : s.shift).trim().toUpperCase(),
      start: Math.min(a, b), stop: Math.max(a, b) });
  }
  return idx;
}

/**
 * Fallback HM for one SS6 record: (start + stop) / 2, 1 decimal (lookupHm of the reference).
 * HM_SHIFT_MAP is empty, so no shift filter; shift '2' takes the segment with the biggest
 * stop, anything else the segment with the smallest start. Returns null when no segment.
 */
export function lookupHm(hmIdx, unitNorm, tgl, shift) {
  let list = (hmIdx || {})[unitNorm + "|" + tgl];
  if (!list || !list.length) return null;
  const map = HM_SHIFT_MAP[String(shift)];
  if (map && map.length) {
    const m = list.filter((x) => map.indexOf(x.shift) >= 0);
    if (m.length) list = m;
  }
  let pick = list[0];
  for (const x of list) {
    if (String(shift) === "2" ? x.stop > pick.stop : x.start < pick.start) pick = x;
  }
  return r1((pick.start + pick.stop) / 2);
}

/* ---------- core SLA (computeUnit of the reference) ---------- */
/**
 * recs: [{ key, tgl, vol, hm, fromHm }] — key = "tanggal jam transaction_id" (sort key).
 * The function sorts recs in place and marks each rec with inChain / jump, like the reference.
 * Returns { n, liter, hmAwal, hmAkhir, totalHm, lhm, hml, dibuang, dariHm, daily }.
 * daily[tgl] = { n, liter, hm, awal, akhir, buang, dariHm } (awal/akhir null when empty).
 * Chain = LONGEST non-decreasing subsequence of HM points > 0; ties in length take the
 * LATER index (len[i] >= len[best]). Jump filter: delta > MAX(50, median-atas × 10) is
 * dropped, where median-atas = element floor(n/2) of the positive deltas sorted ascending.
 */
export function computeUnit(recs, jumpFactor = JUMP_FACTOR, jumpMin = JUMP_MIN) {
  recs.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let liter = 0, dariHm = 0;
  const daily = {};
  for (const r of recs) {
    liter += r.vol;
    const d = daily[r.tgl] || (daily[r.tgl] = { n: 0, liter: 0, hm: 0, awal: null, akhir: null, buang: 0, dariHm: 0 });
    d.n++; d.liter += r.vol;
    if (r.fromHm) { dariHm++; d.dariHm++; }
  }
  const pts = recs.filter((r) => r.hm != null && r.hm > 0);
  const n = pts.length, len = [], prev = [];
  let best = -1;
  for (let i = 0; i < n; i++) {
    len[i] = 1; prev[i] = -1;
    for (let j = 0; j < i; j++) {
      if (pts[j].hm <= pts[i].hm && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
    }
    if (best < 0 || len[i] >= len[best]) best = i;
  }
  const chain = [];
  for (let k = best; k >= 0; k = prev[k]) chain.unshift(pts[k]);
  for (const p of chain) p.inChain = true;
  const deltas = [];
  for (let q = 1; q < chain.length; q++) deltas.push(chain[q].hm - chain[q - 1].hm);
  const pos = deltas.filter((x) => x > 0).sort((a, b) => a - b);
  const med = pos.length ? pos[Math.floor(pos.length / 2)] : 0;
  const limit = Math.max(jumpMin, med * jumpFactor);
  let totalHm = 0, jumps = 0, hmAwal = null, hmAkhir = null;
  for (let q = 1; q < chain.length; q++) {
    const dl = deltas[q - 1];
    if (dl > limit) { jumps++; (hmAwal === null ? chain[q - 1] : chain[q]).jump = true; continue; }
    if (hmAwal === null) hmAwal = chain[q - 1].hm;
    hmAkhir = chain[q].hm;
    totalHm += dl;
    const dd = daily[chain[q].tgl];
    dd.hm += dl;
    if (dd.awal === null) dd.awal = chain[q - 1].hm;
    dd.akhir = chain[q].hm;
  }
  for (const p of pts) if (!p.inChain || p.jump) daily[p.tgl].buang++;
  if (hmAwal === null && chain.length) { hmAwal = chain[0].hm; hmAkhir = chain[chain.length - 1].hm; }
  totalHm = r1(totalHm);
  return {
    n: recs.length, liter, hmAwal, hmAkhir, totalHm,
    lhm: totalHm > 0 ? r2(liter / totalHm) : null,
    hml: liter > 0 && totalHm > 0 ? r3(totalHm / liter) : null,
    dibuang: (pts.length - chain.length) + jumps, dariHm, daily,
  };
}

/** Status precedence (§3.2): TIDAK ISI → DISPENSER → NO HM → '-' → OVER / OK. */
export function statusOf(lhm, std, totalHm, n, isDispenser = false) {
  if (!n) return "TIDAK ISI";
  if (isDispenser) return "DISPENSER";
  if (!(totalHm > 0)) return "NO HM";
  if (std == null || std === "") return "-";
  return lhm > std ? "OVER" : "OK";
}

/**
 * Dimension filter match (shared with the browser copy in index.html slaApply — see the
 * parity test in test/sla.test.js): "" = any, "(belum terdaftar)" = unit_id null,
 * "(tanpa kategori)" = a REGISTERED unit with an empty value. An unregistered unit is
 * not "tanpa kategori", it is "belum terdaftar" (review finding F2).
 */
export function dimMatch(want, value, terdaftar) {
  if (!want) return true;
  if (want === "(belum terdaftar)") return !terdaftar;
  if (want === "(tanpa kategori)") return terdaftar && !value;
  return value === want;
}

/** Master info for a unit id (or null): { jenis, owner, tipe, kategori1, kategori2 }. */
export function masterInfo(master, unitId) {
  if (!master || !unitId) return null;
  for (const ks of Object.keys(master.info)) {
    const info = master.info[ks];
    if (info.id === unitId) return { jenis: info.j || "", owner: info.o || "", tipe: info.t || "", kat1: info.k1 || "", kat2: info.k2 || "" };
  }
  return null;
}

/**
 * DISPENSER marker (decision §5g): units.jenis = 'FUEL TRUCK'.
 * VERIFIED against the live DB 2026-12-07: 31 units carry the marker and it catches the
 * registered dispenser (BIB-MNK-FT- 01), but it MISSES FT40107 (1 SS6 row, unit_id NULL) —
 * so the marker is not reliable for unregistered units. Until that gap is closed, Fase 1
 * runs the explicit (g2) fallback: isDispenser is always false (see DISPENSER_ACTIVE).
 * Flip this to true only after the marker is proven to catch every dispenser.
 */
export const DISPENSER_ACTIVE = false;
export const isDispenserInfo = (info) => !!info && norm(info.jenis) === "FUEL TRUCK";

/* ---------- range computation (api_getRange of the reference, on-the-fly) ---------- */
/**
 * ss6 rows: [{ transaction_id, unit_raw, unit_id, tanggal, shift, jam, volume, hm,
 *               gas_station, lokasi, fuelman }] (S1, already limited to from..to).
 * hm segments: hm_readings rows in the same range (S2). master: buildMaster() output (S3).
 * opts: { from, to, gran, shift ('1'|'2'|''), ft (gas_station or '') }.
 * The chain is computed PER (unit, month) (§3.5); the range aggregates the daily rows.
 * Returns { rows, periods, belumTerdaftar, daily, ft, info }.
 * rows[]: { unit, tipe, model, owner, kat, kat1, kat2, n, liter, hmAwal, hmAkhir, totalHm,
 *           lhm, hml, std, status, dibuang, dariHm, terdaftar, b: { period: [liter, hm, n] } }
 * daily[]: flat daily rows { unit, tgl, n, liter, hm, awal, akhir, buang, dariHm } (for detail).
 * ft[]: per gas_station { gs, s1trx, s1liter, s2trx, s2liter, liter, units, fuelmen, maxVol, jamMin, jamMax }.
 * info: { ftCount, shift1: {trx, liter}, shift2: {trx, liter}, avgPerTrx, multiFt, multiFtPct }.
 */
export function computeRange(ss6, hmSegments, master, { from, to, gran, shift = "", ft = "" } = {}) {
  const hmIdx = buildHmIndex(hmSegments);
  const rows0 = (ss6 || []).filter((r) => (!shift || String(r.shift) === String(shift)) && (!ft || norm(r.gas_station) === norm(ft)));
  // group per (normUnit, month); display unit = most frequent raw spelling in the group
  const groups = new Map();
  for (const r of rows0) {
    const unit = normUnit(r.unit_raw);
    if (!unit) continue;
    const bln = String(r.tanggal).slice(0, 7);
    const k = bln + "|" + unit;
    let g = groups.get(k);
    if (!g) { g = { bln, unit, raws: new Map(), ids: new Map(), recs: [] }; groups.set(k, g); }
    g.raws.set(r.unit_raw, (g.raws.get(r.unit_raw) || 0) + 1);
    if (r.unit_id) g.ids.set(r.unit_id, (g.ids.get(r.unit_id) || 0) + 1);
    const hmRaw = r.hm == null ? null : Number(r.hm);
    let hm = hmRaw, fromHm = false;
    if (!(hm > 0)) {
      const alt = lookupHm(hmIdx, unit, r.tanggal, r.shift);
      if (alt != null) { hm = alt; fromHm = true; }
    }
    g.recs.push({ key: r.tanggal + " " + (r.jam || "00:00:00") + " " + r.transaction_id,
      tgl: r.tanggal, vol: Number(r.volume) || 0, hm, fromHm });
  }
  const periods = periodList(from, to, gran);
  const agg = new Map();   // unit norm -> aggregated row
  const daily = [];
  for (const g of groups.values()) {
    const c = computeUnit(g.recs);
    const display = [...g.raws.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    let unitId = null;
    if (g.ids.size) unitId = [...g.ids.entries()].sort((a, b) => b[1] - a[1])[0][0];
    else if (master) { const info = master.info[norm(lookupStd(display, master))]; unitId = info ? info.id : null; }
    const info = masterInfo(master, unitId);
    const isDisp = DISPENSER_ACTIVE && isDispenserInfo(info);
    let a = agg.get(g.unit);
    if (!a) {
      a = { unit: display, unitNorm: g.unit, tipe: prefixOf(display), model: info ? info.tipe : "",
        owner: info ? info.owner : "", kat: info ? info.jenis : "", kat1: info ? info.kat1 : "",
        kat2: info ? info.kat2 : "", n: 0, liter: 0, hmAwal: null, hmAkhir: null, totalHm: 0,
        std: null, dibuang: 0, dariHm: 0, terdaftar: !!unitId, isDispenser: isDisp, b: {} };
      agg.set(g.unit, a);
    }
    a.n += c.n; a.liter += c.liter; a.totalHm = r1(a.totalHm + c.totalHm);
    a.dibuang += c.dibuang; a.dariHm += c.dariHm;
    for (const tgl of Object.keys(c.daily).sort()) {
      const d = c.daily[tgl];
      daily.push({ unit: display, unitNorm: g.unit, tgl, n: d.n, liter: d.liter, hm: r1(d.hm),
        awal: d.awal, akhir: d.akhir, buang: d.buang, dariHm: d.dariHm });
      if (a.hmAwal === null && d.awal !== null) a.hmAwal = d.awal;
      if (d.akhir !== null) a.hmAkhir = d.akhir;
      const p = periodKey(tgl, gran);
      const bb = a.b[p] || (a.b[p] = [0, 0, 0]);
      bb[0] += d.liter; bb[1] = r1(bb[1] + d.hm); bb[2] += d.n;
    }
  }
  const rows = [...agg.values()].map((a) => {
    a.liter = Math.round(a.liter * 100) / 100;
    a.lhm = a.totalHm > 0 ? r2(a.liter / a.totalHm) : null;
    a.hml = a.liter > 0 && a.totalHm > 0 ? r3(a.totalHm / a.liter) : null;
    a.status = statusOf(a.lhm, a.std, a.totalHm, a.n, a.isDispenser);
    return a;
  });
  // per-FT summary (S4) from the same shift/ft-filtered transactions
  const ftMap = new Map();
  const shiftAgg = { 1: { trx: 0, liter: 0 }, 2: { trx: 0, liter: 0 } };
  const unitFt = new Map();   // unit norm -> Set of gas_station
  for (const r of rows0) {
    const gs = String(r.gas_station || "").trim().toUpperCase() || "(KOSONG)";
    let f = ftMap.get(gs);
    if (!f) { f = { gs, s1trx: 0, s1liter: 0, s2trx: 0, s2liter: 0, liter: 0, units: new Set(), fuelmen: new Set(), maxVol: 0, jamMin: null, jamMax: null }; ftMap.set(gs, f); }
    const v = Number(r.volume) || 0;
    if (String(r.shift) === "1") { f.s1trx++; f.s1liter += v; }
    if (String(r.shift) === "2") { f.s2trx++; f.s2liter += v; }
    f.liter += v; f.units.add(normUnit(r.unit_raw));
    if (r.fuelman) f.fuelmen.add(norm(String(r.fuelman)));
    if (v > f.maxVol) f.maxVol = v;
    if (r.jam) { if (f.jamMin === null || r.jam < f.jamMin) f.jamMin = r.jam; if (f.jamMax === null || r.jam > f.jamMax) f.jamMax = r.jam; }
    if (shiftAgg[r.shift]) { shiftAgg[r.shift].trx++; shiftAgg[r.shift].liter += v; }
    const u = normUnit(r.unit_raw);
    let s = unitFt.get(u); if (!s) { s = new Set(); unitFt.set(u, s); }
    s.add(gs);
  }
  const ftRows = [...ftMap.values()].map((f) => ({ gs: f.gs, s1trx: f.s1trx, s1liter: Math.round(f.s1liter * 100) / 100,
    s2trx: f.s2trx, s2liter: Math.round(f.s2liter * 100) / 100, liter: Math.round(f.liter * 100) / 100,
    units: f.units.size, fuelmen: f.fuelmen.size, maxVol: f.maxVol, jamMin: f.jamMin, jamMax: f.jamMax }))
    .sort((a, b) => b.liter - a.liter);
  let multiFt = 0;
  for (const s of unitFt.values()) if (s.size > 1) multiFt++;
  const totalTrx = rows0.length;
  const totalLiter = rows0.reduce((a, r) => a + (Number(r.volume) || 0), 0);
  const info = { ftCount: ftRows.length,
    shift1: { trx: shiftAgg[1].trx, liter: Math.round(shiftAgg[1].liter * 100) / 100 },
    shift2: { trx: shiftAgg[2].trx, liter: Math.round(shiftAgg[2].liter * 100) / 100 },
    avgPerTrx: totalTrx ? r2(totalLiter / totalTrx) : null,
    multiFt, multiFtPct: unitFt.size ? r2((multiFt / unitFt.size) * 100) : 0 };
  return { rows, periods, belumTerdaftar: rows.filter((r) => !r.terdaftar).length, daily, ft: ftRows, info };
}

/** Re-exported for routes that need a master without importing presisi.js (avoids a cycle). */
export function loadMasterFromRows(units, aliases) {
  return buildMaster(units, aliases);
}
