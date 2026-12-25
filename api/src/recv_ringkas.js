// Ringkasan penerimaan khusus Mode Receiving (menu "Ringkasan Penerimaan" penerima lapangan):
// total per jalur, per PO, per transportir/vendor, dan deviasi per PO, dengan filter jalur, transportir, tandon, PO.
// Read-only di atas receivings (draft di receiving_drafts tidak ikut). Agregasi murni di computeRingkasFromRows agar bisa dites.
//
// Definisi:
// - Volume diterima = qty_flow (flowmeter akhir - awal). Ritase tanpa qty tetap dihitung, volume 0.
// - Qty DO = kapasitas (qty di dokumen DO).
// - Deviasi DO = qty_flow - qty DO; deviasi tera = vol_tera - qty_flow (sama dengan kolom di form/daftar penerimaan).
// - Persen deviasi tertimbang volume: sum(deviasi) / sum(qty_flow) dari ritase yang deviasinya ada.
// - Lewat batas = ritase dengan |deviasi tera| atau |deviasi DO| di atas 0,30% dari qty flow (aturan "merah" form).
import { FAME } from "./receiving.js";
import { Bad, isDate, makassarToday } from "./util.js";

export const RINGKAS_MAX_DAYS = 93;
export const EMPTY = "(kosong)";

/** Label rapi: huruf besar, spasi tunggal; kosong = "(kosong)". Sama dengan rekap penerimaan Dashboard Tangki. */
export const labelOf = (v) => String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim().toUpperCase() || EMPTY;
const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

export function ringkasQueryError(q, today = makassarToday()) {
  const { from, to } = q || {};
  if (!isDate(from) || !isDate(to)) return "from dan to (YYYY-MM-DD) wajib diisi";
  if (to < from) return "Tanggal akhir harus sama atau sesudah tanggal awal.";
  if (to > today) return "Tanggal akhir tidak boleh melewati hari ini (WITA).";
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  if (days > RINGKAS_MAX_DAYS) return `Rentang maksimal ${RINGKAS_MAX_DAYS} hari.`;
  return null;
}

export function cleanRingkasFilters(q) {
  const t = (v) => (v === null || v === undefined || String(v).trim() === "" ? "" : labelOf(v).slice(0, 120));
  return { jalur: t(q.jalur), transportir: t(q.transportir), storage: t(q.storage), po: t(q.po), shift: [1, 2].includes(Number(q.shift)) ? Number(q.shift) : "" };
}

function blank() {
  return { ritase: 0, volume: 0, qtyDo: 0, volTera: 0, devDo: 0, devDoVol: 0, devDoN: 0, devTera: 0, devTeraVol: 0, devTeraN: 0, lewatBatas: 0 };
}
function addRow(o, r) {
  const q = n(r.qty_flow), kap = n(r.kapasitas), vt = n(r.vol_tera), dd = n(r.dev_do), da = q === null || vt === null ? null : q - vt;
  o.ritase += 1;
  o.volume += q || 0;
  o.qtyDo += kap || 0;
  o.volTera += vt || 0;
  if (dd !== null && q !== null) { o.devDo += dd; o.devDoVol += q; o.devDoN += 1; }
  if (da !== null && q !== null) { o.devTera += da; o.devTeraVol += q; o.devTeraN += 1; }
  if (q && ((da !== null && Math.abs(da / q) > FAME.dev) || (dd !== null && Math.abs(dd / q) > FAME.dev))) o.lewatBatas += 1;
}
function finish(o) {
  const { devDoVol, devTeraVol, ...rest } = o;
  return { ...rest,
    devDoPct: devDoVol ? (o.devDo / devDoVol) * 100 : null,
    devTeraPct: devTeraVol ? (o.devTera / devTeraVol) * 100 : null };
}
const byVolume = (a, b) => b.volume - a.volume || b.ritase - a.ritase || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
// jalur dibaca berurutan (Jalur 1, 2 ... 10), "(kosong)" terakhir
const byJalur = (a, b) => {
  if (a.label === EMPTY || b.label === EMPTY) return a.label === b.label ? 0 : a.label === EMPTY ? 1 : -1;
  const na = /(\d+)/.exec(a.label), nb = /(\d+)/.exec(b.label);
  if (na && nb && +na[1] !== +nb[1]) return +na[1] - +nb[1];
  return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
};

/**
 * rows: penerimaan rentang tanggal (deleted_at null), kolom tanggal, transportir, jalur, storage, no_po, kapasitas, qty_flow, vol_tera, dev_do, dev_actual.
 * filters: { jalur, transportir, storage, po } (label rapi atau "" = semua). Pilihan filter dihitung dari semua baris rentang.
 */
export function computeRingkasFromRows(rows, filters = {}) {
  const f = cleanRingkasFilters(filters);
  const opt = { jalur: new Set(), transportir: new Set(), storage: new Set(), po: new Set() };
  const total = blank(), jl = new Map(), tr = new Map(), po = new Map(), sh = new Map(), hari = new Map(), poHari = new Map(), dates = new Set();
  const grp = (m, k, extra) => { if (!m.has(k)) m.set(k, { label: k, ...blank(), ...extra }); return m.get(k); };
  for (const r of rows || []) {
    if (r.deleted_at) continue;
    const L = { jalur: labelOf(r.jalur), transportir: labelOf(r.transportir), storage: labelOf(r.storage), po: labelOf(r.no_po) };
    for (const k of Object.keys(opt)) opt[k].add(L[k]);
    if (f.shift && Number(r.shift) !== f.shift) continue;
    if (["jalur", "transportir", "storage", "po"].some((k) => f[k] && f[k] !== L[k])) continue;
    addRow(total, r);
    addRow(grp(jl, L.jalur), r);
    const t = grp(tr, L.transportir, { storageMap: new Map() });
    addRow(t, r);
    addRow(grp(t.storageMap, L.storage), r);
    const p = grp(po, L.po, { transportirSet: new Set(), awal: null, akhir: null });
    addRow(p, r);
    p.transportirSet.add(L.transportir);
    const tg = r.tanggal ? String(r.tanggal).slice(0, 10) : null;
    if (tg) { if (!p.awal || tg < p.awal) p.awal = tg; if (!p.akhir || tg > p.akhir) p.akhir = tg; }
    addRow(grp(sh, r.shift ? `Shift ${r.shift}` : EMPTY), r);
    if (tg) {
      dates.add(tg);
      addRow(grp(hari, tg), r);
      if (!poHari.has(L.po)) poHari.set(L.po, new Map());
      const m = poHari.get(L.po);
      if (!m.has(tg)) m.set(tg, blank());
      addRow(m.get(tg), r);
    }
  }
  const share = (x) => ({ ...x, sharePct: total.volume ? (x.volume / total.volume) * 100 : null });
  const perPo = [...po.values()].map(({ transportirSet, ...x }) => share({ ...finish(x), transportir: [...transportirSet].sort() })).sort(byVolume);
  const sortOpt = (s, cmp) => [...s].map((label) => ({ label })).sort(cmp).map((x) => x.label);
  return {
    filters: f,
    total: finish(total),
    perJalur: [...jl.values()].map((x) => share(finish(x))).sort(byJalur),
    // perStorage: rincian tandon yang menerima saja (FS11, FS12, ...), untuk laporan per vendor
    perTransportir: [...tr.values()].map(({ storageMap, ...x }) => ({
      ...share(finish(x)),
      perStorage: [...storageMap.values()].map((s) => finish(s)).sort(byJalur),
    })).sort(byVolume),
    perPo,
    perShift: [...sh.values()].map((x) => share(finish(x))).sort((a, b) => a.label < b.label ? -1 : 1),
    perHari: [...hari.values()].map((x) => share(finish(x))).sort((a, b) => a.label < b.label ? -1 : 1),
    poPerHari: {
      tanggal: [...dates].sort(),
      rows: perPo.map((x) => ({ po: x.label, total: x.volume, ritase: x.ritase,
        perTanggal: Object.fromEntries([...(poHari.get(x.label) || new Map())].map(([d, v]) => [d, finish(v).volume])) })),
    },
    // deviasi per PO: PO dengan deviasi terbesar (mutlak, persen DO) di atas
    deviasiPo: perPo.filter((x) => x.devDoN || x.devTeraN)
      .slice().sort((a, b) => Math.abs(b.devDoPct ?? 0) - Math.abs(a.devDoPct ?? 0) || byVolume(a, b)),
    options: {
      jalur: sortOpt(opt.jalur, byJalur),
      transportir: sortOpt(opt.transportir, (a, b) => (a.label < b.label ? -1 : 1)),
      storage: sortOpt(opt.storage, (a, b) => (a.label < b.label ? -1 : 1)),
      po: sortOpt(opt.po, (a, b) => (a.label < b.label ? -1 : 1)),
    },
  };
}

export async function computeRingkas(pool, query, today = makassarToday()) {
  const err = ringkasQueryError(query, today);
  if (err) throw new Bad(err);
  const { rows } = await pool.query(
    `SELECT to_char(r.tanggal,'YYYY-MM-DD') AS tanggal, r.shift, r.transportir, r.jalur, r.storage, r.no_po,
       r.kapasitas::float AS kapasitas, r.qty_flow::float AS qty_flow, r.vol_tera::float AS vol_tera,
       r.dev_do::float AS dev_do, r.dev_actual::float AS dev_actual
     FROM receivings r WHERE r.deleted_at IS NULL AND r.tanggal BETWEEN $1 AND $2`, [query.from, query.to]);
  return { meta: { from: query.from, to: query.to, today, batasPct: FAME.dev * 100 }, ...computeRingkasFromRows(rows, query) };
}
