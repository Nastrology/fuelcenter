// Reports on top of the stock ledger. Ports of apiFuelGrid_/FtRange_/Daily_/Closing_/Stock_/Monthly_/FlowRange_ from Fuel.gs.txt.
// Pure functions take D (ledger input) and L (ledger output: { CODE: { slots, prev, start } }).
import { keyAdd } from "./ledger.js";

export const SUPPLIERS = ["PPN", "SADP", "PPI", "BIB"];
const N = (v) => (typeof v === "number" && !Number.isNaN(v) ? v : 0);
const flowQty = (a, b) => (a === "" || b === "" || a === null || b === null || a === undefined || b === undefined ? 0 : b - a);
const code = (v) => String(v === null || v === undefined ? "" : v).trim().toUpperCase();

export function lastDayKey(month) {   // 'YYYY-MM' -> 'YYYY-MM-DD' of the last day
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0));
  return `${month}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Latest sounding available at the end of a date (or one shift).
 * A later empty slot must not erase an earlier sounding: on the current day,
 * shift 2 often has no sounding yet while shift 1 does. The returned slot
 * keeps its own date/shift so callers can label carried values honestly.
 */
export function latestSounding(entry, d, shift) {
  const all = entry ? (entry.prev ? [entry.prev] : []).concat(entry.slots) : [];
  let best = null;
  for (const o of all) {
    if (o.d > d || (o.d === d && shift && o.s > shift)) break;
    if (o.qty !== "" && o.qty !== null && o.qty !== undefined) best = o;
  }
  return best;
}

/** Summarise one storage's slots for a date (or one shift). entry = { slots, prev }. */
export function sum(entry, d, shift) {
  const L = (entry ? entry.slots : []).filter((o) => o.d === d && (!shift || o.s === shift));
  if (!L.length) return null;
  const last = L[L.length - 1], snd = latestSounding(entry, d, shift);
  const r = { awal: L[0].awal, terima: 0, keluar: 0, flow: 0, transfer: 0, akhir: last.akhir,
    qty: snd ? snd.qty : "", dev: snd ? snd.qty - last.akhir : "", devSounding: snd ? snd.dev : "",
    qtyDate: snd ? snd.d : "", qtyShift: snd ? snd.s : "",
    qtyCarried: !!snd && (snd.d < d || snd.s < (shift || 2)) };
  L.forEach((o) => { r.terima += o.terima; r.flow += o.qtyFlow !== undefined ? o.qtyFlow : o.keluar; r.transfer += N(o.transferOut); r.keluar += o.keluar; });
  return r;
}

const soundingContext = (rows) => {
  const withQty = rows.filter((r) => r.qty !== "" && r.qty !== null && r.qty !== undefined);
  const keys = withQty.map((r) => `${r.qtyDate}|${r.qtyShift}`).sort();
  return { count: withQty.length, total: rows.length,
    oldest: keys.length ? keys[0] : "", latest: keys.length ? keys[keys.length - 1] : "",
    carried: withQty.some((r) => r.qtyCarried) };
};

/** Deviation at the end of the last slot before (date, shift): basis for per-day / per-shift deviation. */
export function devBefore(entry, d, shift) {
  let best = "";
  const all = entry ? (entry.prev ? [entry.prev] : []).concat(entry.slots) : [];
  for (const o of all) {
    if (o.d > d || (o.d === d && shift && o.s >= shift) || (o.d === d && !shift)) break;
    if (o.dev !== "") best = o.dev;
  }
  return best;
}

const dec = (dev, prev) => (dev === "" ? "" : dev - (prev === "" ? 0 : prev));
/** One receiving definition everywhere: TRANSPORTIR from the PENERIMAAN transaction, not the PO supplier master. */
const transporterOf = (p) => code(p.TRANSPORTIR) || "LAINNYA";

/** Grid of FT reports and maintank soundings for one day + shift. */
export function grid(D, L, day, shift) {
  shift = Number(shift) || 1;
  const ft = [], fs = [];
  D.sto.forEach((st) => {
    const slots = ((L[st.kode] || {}).slots || []).filter((o) => o.s === shift);
    if (st.jenis === "MAINTANK") fs.push({ kode: st.kode, aktif: st.aktif, slot: slots[0] });
    else ft.push({ kode: st.kode, jenis: st.jenis, aktif: st.aktif, slots });
  });
  return { day, shift, ft, fs };
}

export function ftRange(D, L, c, from, to) {
  c = code(c);
  const st = D.sto.find((o) => o.kode === c);
  return { kode: c, jenis: st ? st.jenis : "FT", aktif: st ? st.aktif : true, from, to, slots: (L[c] || {}).slots || [] };
}

export function daily(D, L, day) {
  const g = { FT: [], FS10: [], MAINTANK: [] };
  D.sto.forEach((st) => {
    const e = L[st.kode], r = sum(e, day);
    if (!r) return;
    const perDay = dec(r.devSounding, devBefore(e, day, 0));
    const row = { kode: st.kode, aktif: st.aktif, awal: r.awal, terima: r.terima, keluar: r.flow, transfer: r.transfer, akhir: r.akhir,
      qty: r.qty, qtyDate: r.qtyDate, qtyShift: r.qtyShift, qtyCarried: r.qtyCarried, dev: r.dev, perDay };
    if (st.jenis === "MAINTANK") { row.transfer = 0; g.MAINTANK.push(row); }
    else if (st.jenis === "FS10") g.FS10.push(row); else g.FT.push(row);
  });
  const rows = [...g.FT, ...g.FS10, ...g.MAINTANK];
  return { day, groups: g, context: { day, shift: "1–2", source: "Ledger stok; aktual = sounding terakhir tersedia s/d akhir tanggal",
    sounding: soundingContext(rows) } };
}

export function closing(D, L, day) {
  const shifts = [1, 2].map((s) => {
    const rows = [];
    D.sto.forEach((st) => {
      const e = L[st.kode], r = sum(e, day, s);
      if (!r) return;
      rows.push({ kode: st.kode, jenis: st.jenis, awal: r.awal, inn: r.terima, out: r.keluar, akhir: r.akhir, qty: r.qty,
        qtyDate: r.qtyDate, qtyShift: r.qtyShift, qtyCarried: r.qtyCarried,
        akum: r.dev, shiftDev: dec(r.devSounding, devBefore(e, day, s)) });
    });
    const sup = {}; SUPPLIERS.forEach((x) => { sup[x] = 0; });
    D.pen.forEach((p) => { if (p.TANGGAL === day && p.SHIFT === s) { const k = transporterOf(p); sup[k] = (sup[k] || 0) + flowQty(p.START_FLOW, p.END_FLOW); } });
    return { shift: s, rows, transportir: sup, supplier: sup,
      context: { day, shift: s, source: "Ledger stok per shift; penerimaan per transportir transaksi; aktual = sounding terakhir tersedia s/d shift ini",
        sounding: soundingContext(rows) } };
  });
  return { day, shifts, context: { day, shift: "1–2", source: "Ledger stok per shift; penerimaan per transportir transaksi" } };
}

/** Per-shift/pengisian detail of one storage for a month (STOCK FT / STOCK FS). L must be computed for that storage only. */
export function stock(D, L, c, month) {
  c = code(c);
  const from = `${month}-01`, to = lastDayKey(month), st = D.sto.find((o) => o.kode === c);
  if (!st) return null;
  const e = L[c], days = [];
  for (let d = from; d <= to; d = keyAdd(d, 1)) {
    const r = sum(e, d); if (!r) continue;
    days.push({ d, awal: r.awal, terima: r.terima, keluar: r.keluar, akhir: r.akhir, qty: r.qty,
      qtyDate: r.qtyDate, qtyShift: r.qtyShift, qtyCarried: r.qtyCarried, dev: r.dev,
      perDay: dec(r.devSounding, devBefore(e, d, 0)) });
  }
  return { code: c, jenis: st.jenis, month, start: e.start, days, slots: e.slots,
    context: { month, source: "Ledger stok satu storage; aktual harian = sounding terakhir tersedia s/d akhir tanggal",
      sounding: soundingContext(days.map((x) => ({ qty: x.qty, qtyDate: x.qtyDate, qtyShift: x.qtyShift, qtyCarried: x.qtyCarried }))) } };
}

/**
 * Monthly recap (MTD) + flowmeter vs SS6 validation.
 * ss6[date|FT] = liters, ss6s[date|shift] = liters (all gas stations), as in the old _REKAP_FT / _REKAP_FT_SHIFT sheets.
 */
export function monthly(D, L, month, ss6, ss6s) {
  const from = `${month}-01`, to = lastDayKey(month);
  const ftCodes = D.sto.filter((s) => s.jenis !== "MAINTANK").map((s) => s.kode);
  const hasShift = Object.keys(ss6s).length > 0;
  const rows = [], val = [], perFt = {};
  ftCodes.forEach((c) => { perFt[c] = { flow: 0, ss6: 0 }; });
  let prevAkhir = null, prevDevSounding = "";
  for (let d = from; d <= to; d = keyAdd(d, 1)) {
    let awal = 0, aktual = 0, nAkt = 0, devSounding = 0;
    const sndRows = [];
    D.sto.forEach((st) => { const r = sum(L[st.kode], d); if (!r) return; awal += r.awal; sndRows.push(r);
      if (r.qty !== "") { aktual += r.qty; nAkt++; devSounding += r.devSounding === "" ? 0 : r.devSounding; } });
    const sndCtx = soundingContext(sndRows);
    const sup = {}; SUPPLIERS.forEach((x) => { sup[x] = 0; });
    D.pen.forEach((p) => { if (p.TANGGAL === d) { const k = transporterOf(p); sup[k] = (sup[k] || 0) + flowQty(p.START_FLOW, p.END_FLOW); } });
    /* Satu sumber: total penerimaan utama = quantity flow vendor (tanpa Non-PO,
       sama dengan Dashboard). Non-PO tampil terpisah; stok akhir tetap memasukkannya
       karena solarnya fisik masuk storage. */
    const terimaNonPo = sup["NON-PO"] || 0;
    const terima = Object.keys(sup).reduce((a, k) => a + (k === "NON-PO" ? 0 : sup[k]), 0);
    const keluar = {}; let totKeluar = 0;
    ftCodes.forEach((c) => { const v = ss6[d + "|" + c] || 0; keluar[c] = v; totKeluar += v; perFt[c].ss6 += v; });
    const stAwal = prevAkhir === null ? awal : prevAkhir;
    const akhir = stAwal + terima + terimaNonPo - totKeluar;
    const dev = nAkt ? aktual - akhir : "";
    const [aktualOldestDate, aktualOldestShift] = sndCtx.oldest ? sndCtx.oldest.split("|") : ["", ""];
    const [aktualDate, aktualShift] = sndCtx.latest ? sndCtx.latest.split("|") : ["", ""];
    rows.push({ d, awal: stAwal, sup, terima, terimaNonPo, keluar, totKeluar, akhir, aktual: nAkt ? aktual : "", dev,
      perDay: nAkt ? dec(devSounding, prevDevSounding) : "",
      aktualDate, aktualShift: aktualShift ? Number(aktualShift) : "", aktualOldestDate,
      aktualOldestShift: aktualOldestShift ? Number(aktualOldestShift) : "",
      aktualCount: nAkt, aktualTotal: sndRows.length, aktualCarried: sndCtx.carried });
    if (nAkt) prevDevSounding = devSounding;
    prevAkhir = akhir;
    let f1 = 0, f2 = 0;
    ftCodes.forEach((c) => (((L[c] || {}).slots) || []).forEach((o) => { if (o.d === d) { if (o.s === 1) f1 += o.qtyFlow; else f2 += o.qtyFlow; perFt[c].flow += o.qtyFlow; } }));
    val.push({ d, f1, s1: hasShift ? ss6s[d + "|1"] || 0 : "", f2, s2: hasShift ? ss6s[d + "|2"] || 0 : "" });
  }
  const hasNonPo = D.pen.some((p) => transporterOf(p) === "NON-PO");   // kolom NON-PO hanya bila ada baris non-PO di bulan itu
  const transportirs = hasNonPo ? [...SUPPLIERS, "NON-PO"] : SUPPLIERS;
  return { month, ftCodes, transportirs, suppliers: transportirs, rows, validasi: val, hasShift,
    perFt: ftCodes.map((c) => ({ kode: c, flow: perFt[c].flow, ss6: perFt[c].ss6 })),
    context: { month, source: "Penerimaan quantity flow vendor per transportir transaksi (Non-PO terpisah, tidak masuk total penerimaan utama); pengeluaran SS6; stok administrasi akhir = awal + penerimaan quantity flow + Non-PO - pengeluaran SS6; aktual = sounding terakhir tersedia per storage s/d akhir tanggal" } };
}

/** Flowmeter per FT over a range (first flow-awal .. last flow-akhir) compared with SS6 and SAP. recs = ft_reports rows; ss6/sap = {FT: liters}. */
export function flowRange(D, recs, from, to, ss6, sap) {
  recs = recs.map((r) => ({ ...r, TANGGAL: r.TANGGAL, SHIFT: N(r.SHIFT), PENGISIAN: N(r.PENGISIAN) }))
    .sort((a, b) => (a.TANGGAL < b.TANGGAL ? -1 : a.TANGGAL > b.TANGGAL ? 1 : a.SHIFT - b.SHIFT || a.PENGISIAN - b.PENGISIAN));
  const by = {};
  recs.forEach((r) => {
    const c = code(r.FT), g = by[c] || (by[c] = { awal: "", akhir: "", dAwal: "", dAkhir: "", ground: 0, n: 0 });
    if (r.FLOW_AWAL !== "" && g.awal === "") { g.awal = N(r.FLOW_AWAL); g.dAwal = r.TANGGAL; }
    if (r.FLOW_AKHIR !== "") { g.akhir = N(r.FLOW_AKHIR); g.dAkhir = r.TANGGAL; }
    g.ground += N(r.GROUNDTEST); g.n++;
  });
  const rows = D.sto.filter((s) => s.jenis !== "MAINTANK" && (s.aktif || by[s.kode] || ss6[s.kode])).map((s) => {
    const g = by[s.kode] || {};
    const q = g.awal === "" || g.akhir === "" || g.awal === undefined ? "" : g.akhir - g.awal;
    return { ft: s.kode, aktif: s.aktif, flowAwal: g.awal === undefined ? "" : g.awal, flowAkhir: g.akhir === undefined ? "" : g.akhir,
      dAwal: g.dAwal || "", dAkhir: g.dAkhir || "", qtyFlow: q, ground: g.ground || 0, ss6: ss6[s.kode] || 0, sap: sap[s.kode] || 0 };
  });
  return { from, to, rows };
}
