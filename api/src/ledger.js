// Port of fuLedger_ from Fuel.gs.txt (Apps Script). Logic kept as-is so results match the old web.
// Input D uses the old sheet-style field names (see toLedgerInput in fuel.js).
// Default tandon (only used to seed a fresh database and by older tests). The ledger itself follows the storages whose jenis is MAINTANK.
export const MAINTANK = ["FS11", "FS12", "FS13", "FS14", "FS15"];

const code = (v) => String(v === null || v === undefined ? "" : v).trim().toUpperCase();
const N = (v) => (typeof v === "number" && !Number.isNaN(v) ? v : 0);
const flowQty = (a, b) => (a === "" || b === "" || a === null || b === null || a === undefined || b === undefined ? 0 : b - a);

/**
 * Stock awal yang boleh me-reset book: baris pertama storage, tanggal 1, atau
 * keterangan "opname". Baris tengah bulan lain (mis. sisa upload closing
 * 24 Des FS12 qty 233.961) tidak memutus ledger: stock awal hari itu tetap
 * closing hari sebelumnya.
 */
export function effectiveOpenings(list) {
  return (list || []).filter((a, i) => {
    const d = String(a.TANGGAL || a.tanggal || ""), ket = String(a.KETERANGAN || a.keterangan || "");
    return i === 0 || /-01$/.test(d) || /opname/i.test(ket);
  });
}

export function keyAdd(key, n) {
  const d = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) + n * 86400000);
  return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2);
}

/**
 * Stock book per storage per slot.
 *  FT/FS10 : slot (date, shift, pengisian 1/2)   MAINTANK : slot (date, shift)
 * Returns { CODE: { slots, prev, start } } for slots within [fromKey, toKey]; prev = last slot before fromKey.
 */
export function ledger(D, fromKey, toKey) {
  const MT = {}; D.sto.forEach((st) => { if (st.jenis === "MAINTANK") MT[st.kode] = 1; });   // tandon are managed by the admin (storage jenis)
  const trfTo = {}, trfToBy = {}, trfFrom = {}, trfFtIn = {}, trfFtOut = {}, trfMtIn = {}, penIn = {}, ftRec = {}, sndRec = {}, lok = {}, awal = {}, firstAct = {};
  const isFS = (c) => !!MT[c] || /^FS/.test(c);   // a tandon the admin named without the FS prefix is still a source tank
  const act = (c, d) => { if (!firstAct[c] || d < firstAct[c]) firstAct[c] = d; };

  D.trf.forEach((r) => {
    if (!r.TANGGAL) return;
    const q = (r.START_FLOW === "" || r.END_FLOW === "" || r.START_FLOW == null || r.END_FLOW == null) ? N(r.QTY) : flowQty(r.START_FLOW, r.END_FLOW), ke = code(r.KE), dari = code(r.DARI);
    const k1 = ke + "|" + r.TANGGAL + "|" + r.SHIFT + "|" + r.PENGISIAN;
    if (MT[ke]) { const km = ke + "|" + r.TANGGAL + "|" + r.SHIFT; trfMtIn[km] = (trfMtIn[km] || 0) + q; }       // FT -> maintank
    else if (isFS(dari)) { trfTo[k1] = (trfTo[k1] || 0) + q; (trfToBy[k1] || (trfToBy[k1] = {}))[dari] = ((trfToBy[k1] || {})[dari] || 0) + q; } // received from FS
    else trfFtIn[k1] = (trfFtIn[k1] || 0) + q;                                                                   // FT -> FT / FS10 = transfer in
    if (MT[dari]) { const k2 = dari + "|" + r.TANGGAL + "|" + r.SHIFT; trfFrom[k2] = (trfFrom[k2] || 0) + q; }
    else { const k3 = dari + "|" + r.TANGGAL + "|" + r.SHIFT + "|" + r.PENGISIAN; trfFtOut[k3] = (trfFtOut[k3] || 0) + q; } // transfer out FT / FS10
    act(ke, r.TANGGAL); act(dari, r.TANGGAL);
  });
  D.pen.forEach((r) => {
    if (!r.TANGGAL) return;
    const k = code(r.STORAGE) + "|" + r.TANGGAL + "|" + r.SHIFT;
    penIn[k] = (penIn[k] || 0) + flowQty(r.START_FLOW, r.END_FLOW);
    act(code(r.STORAGE), r.TANGGAL);
  });
  D.ft.forEach((r) => { if (r.TANGGAL) { ftRec[code(r.FT) + "|" + r.TANGGAL + "|" + r.SHIFT + "|" + r.PENGISIAN] = r; act(code(r.FT), r.TANGGAL); } });
  D.snd.forEach((r) => { if (r.TANGGAL) { sndRec[code(r.STORAGE) + "|" + r.TANGGAL + "|" + r.SHIFT] = r; act(code(r.STORAGE), r.TANGGAL); } });
  (D.lok || []).forEach((r) => { lok[code(r.FT) + "|" + r.TANGGAL + "|" + r.SHIFT] = r.LOKASI; });
  D.awal.forEach((r) => { if (r.TANGGAL) (awal[code(r.STORAGE)] || (awal[code(r.STORAGE)] = [])).push(r); });
  Object.keys(awal).forEach((k) => { awal[k].sort((a, b) => (a.TANGGAL < b.TANGGAL ? -1 : 1)); });

  const out = {};
  D.sto.forEach((st) => {
    const c = st.kode, isMT = !!MT[c], list = effectiveOpenings(awal[c] || []);
    const before = list.filter((a) => a.TANGGAL <= fromKey);
    let start;
    if (before.length) start = before[before.length - 1].TANGGAL;
    else {
      start = fromKey;
      if (firstAct[c] && firstAct[c] < start) start = firstAct[c];
      if (list.length && list[0].TANGGAL < start) start = list[0].TANGGAL;
    }
    const resetAt = {}; list.forEach((a) => { resetAt[a.TANGGAL] = a; });
    let book = 0, prev = null, prevDev = "";
    const slots = [];
    for (let d = start; d <= toKey; d = keyAdd(d, 1)) {
      if (resetAt[d]) book = N(resetAt[d].QTY);
      for (let s = 1; s <= 2; s++) {
        const slotList = isMT ? [0] : [1, 2];
        for (const p of slotList) {
          let o;
          if (isMT) {
            const sr = sndRec[c + "|" + d + "|" + s];
            const tVendor = (penIn[c + "|" + d + "|" + s] || 0) + (sr ? N(sr.TERIMA_LAIN) : 0), tFT = trfMtIn[c + "|" + d + "|" + s] || 0;
            const keluar = (trfFrom[c + "|" + d + "|" + s] || 0) + (sr ? N(sr.KELUAR_LAIN) : 0);
            o = { d, s, p: 0, awal: book, terimaVendor: tVendor, terimaFT: tFT, terima: tVendor + tFT, keluar };
            o.akhir = book + o.terima - keluar;
            o.sounding = sr ? sr.SOUNDING : ""; o.qty = sr ? sr.QTY : ""; o.id = sr ? sr.ID : "";
            o.ket = sr ? sr.KETERANGAN : ""; o.temp = sr && sr.TEMP !== undefined ? sr.TEMP : "";
          } else {
            const k = c + "|" + d + "|" + s + "|" + p, r = ftRec[k] || {};
            const by = trfToBy[k] || {}, tin = (trfFtIn[k] || 0) + N(r.TRANSFER_IN), dariFS = trfTo[k] || 0;
            const tout = (trfFtOut[k] || 0) + N(r.TRANSFER_OUT);
            o = { d, s, p, awal: book, dariFS: by, terimaFS: dariFS, transferIn: tin, terima: dariFS + tin,
              flowAwal: r.FLOW_AWAL === undefined ? "" : r.FLOW_AWAL, flowAkhir: r.FLOW_AKHIR === undefined ? "" : r.FLOW_AKHIR,
              ground: r.GROUNDTEST === undefined ? "" : r.GROUNDTEST, transferOut: tout,
              sounding: r.SOUNDING === undefined ? "" : r.SOUNDING, qty: r.SOUNDING_QTY === undefined ? "" : r.SOUNDING_QTY,
              id: r.ID || "", ket: r.KETERANGAN || "", lokasi: lok[c + "|" + d + "|" + s] || "" };
            o.qtyFlow = o.flowAwal === "" || o.flowAkhir === "" ? 0 : o.flowAkhir - o.flowAwal - N(o.ground);
            o.keluar = o.qtyFlow + N(o.transferOut);
            o.akhir = book + o.terima - o.qtyFlow - N(o.transferOut);
          }
          o.dev = o.qty === "" ? "" : o.qty - o.akhir;
          o.devStep = o.dev === "" ? "" : o.dev - (prevDev === "" ? 0 : prevDev);
          o.devPct = o.dev === "" || !o.akhir ? "" : o.dev / o.akhir;
          if (o.dev !== "") prevDev = o.dev;
          book = o.akhir;
          if (d >= fromKey) slots.push(o); else prev = o;
        }
      }
    }
    out[c] = { slots, prev, start };
  });
  return out;
}
