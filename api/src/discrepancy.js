// Discrepancy & ITO: hitungan stok per shift, patokan Excel closing stock.
//   stok akhir ADM = awal + masuk (flow vendor) + BA - keluar (flowmeter FT), sama dengan total ledger Closing Stock
//   selisih shift  = aktual - (aktual shift sebelumnya + masuk + BA - keluar)
// Persen, minggu, MTD dan ITO dihitung di halaman dari baris per shift ini.
import { latestSounding } from "./reports.js";
import { keyAdd } from "./ledger.js";
import { canonFt } from "./ftalias.js";

const N = (v) => (typeof v === "number" && !Number.isNaN(v) ? v : 0);
const flow = (r) => (r.START_FLOW === "" || r.END_FLOW === "" || r.START_FLOW == null || r.END_FLOW == null ? 0 : r.END_FLOW - r.START_FLOW);
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * Stock aktual sebelum bulan pertama yang ada di web (sounding November belum ada di web).
 * Hanya dipakai bila sounding akhir bulan sebelumnya tidak ada; bulan berikutnya otomatis dari web.
 */
export const AKTUAL_AWAL = { "2026-12": 2589695 };
/** FT yang isinya di bawah ini tanpa sounding dianggap kosong (ledger FT kosong bisa sisa / minus puluhan liter). */
const FT_KOSONG = 500;
/** Selisih satu FT dalam satu shift sebesar ini hampir pasti salah input, bukan deviasi. */
const CEK_FT = 5000;

/** Kode FT kita dari tulisan bebas sumber Non-PO: "FT 2538 (5602)" -> 5602. Bukan FT kita -> null. */
export function ftSumber(teks, punya) {
  for (const m of String(teks || "").toUpperCase().match(/[A-Z]?\d{3,5}(?:AMM)?/g) || []) { const k = canonFt(m); if (punya.has(k)) return k; }
  return null;
}

/** Aktual satu storage di akhir slot. {qty, sendiri: sounding diisi di slot ini, tanpa: true bila FT bergerak tanpa sounding baru} */
export function aktualSlot(e, d, s) {
  const snd = latestSounding(e, d, s), semua = (e.prev ? [e.prev] : []).concat(e.slots).filter((o) => o.d < d || (o.d === d && o.s <= s));
  const akhir = semua.length ? semua[semua.length - 1].akhir : 0;
  if (!snd) return { qty: 0, sendiri: false, tanpa: false };
  if (snd.d === d && snd.s === s) return { qty: N(snd.qty), sendiri: true, tanpa: false };
  const sesudah = semua.slice(semua.indexOf(snd) + 1);
  if (!sesudah.some((o) => N(o.terima) || N(o.keluar))) return { qty: N(snd.qty), sendiri: false, tanpa: false };   // tidak bergerak: sounding lama masih benar
  const kira = akhir + N(snd.dev);   // buku sekarang + deviasi terakhir
  return { qty: kira < FT_KOSONG ? 0 : r2(kira), sendiri: false, tanpa: true };
}

/**
 * D/L = ledger input/output dengan L mulai seminggu sebelum bulan (sounding terakhir bulan lalu ikut terbaca).
 * npo = baris non_po_movements PASOK sumber UNIT; ss6 = {"tanggal|shift|FT": liter}.
 */
export function discrepancy(D, L, month, to, npo = [], ss6 = {}) {
  const from = `${month}-01`, sebelum = keyAdd(from, -1), sto = D.sto.filter((s) => L[s.kode]);
  const mt = sto.filter((s) => s.jenis === "MAINTANK"), ft = sto.filter((s) => s.jenis !== "MAINTANK"), punya = new Set(ft.map((s) => s.kode));
  const masuk = {}, slotDari = {};
  D.pen.forEach((p) => { if (p.TANGGAL >= from && p.TANGGAL <= to && String(p.TRANSPORTIR || "").toUpperCase() !== "NON-PO") { const k = `${p.TANGGAL}|${p.SHIFT}`; masuk[k] = (masuk[k] || 0) + flow(p); } });
  sto.forEach((s) => { const m = {}; L[s.kode].slots.forEach((o) => { const k = `${o.d}|${o.s}`; (m[k] || (m[k] = [])).push(o); }); slotDari[s.kode] = m; });

  const rows = [];
  let aktLalu = null, sumber = "web";
  if (sto.some((s) => latestSounding(L[s.kode], sebelum, 2))) aktLalu = sto.reduce((a, s) => a + aktualSlot(L[s.kode], sebelum, 2).qty, 0);
  else if (AKTUAL_AWAL[month] !== undefined) { aktLalu = AKTUAL_AWAL[month]; sumber = "template"; }
  const awalAktual = aktLalu;

  for (let d = from; d <= to; d = keyAdd(d, 1)) for (const s of [1, 2]) {
    const k = `${d}|${s}`;
    let awal = 0, akhir = 0, keluar = 0, aktual = 0, nFt = 0, nGerak = 0, nMt = 0;
    const tanpa = [], cek = [];
    sto.forEach((st) => {
      const sl = slotDari[st.kode][k]; if (!sl) return;
      awal += sl[0].awal; akhir += sl[sl.length - 1].akhir;
      const a = aktualSlot(L[st.kode], d, s); aktual += a.qty;
      if (st.jenis === "MAINTANK") { if (a.sendiri) nMt++; return; }
      sl.forEach((o) => { keluar += N(o.qtyFlow); });
      if (sl.some((o) => N(o.terima) || N(o.keluar))) { nGerak++; if (a.sendiri) nFt++; }
      if (a.tanpa) tanpa.push(st.kode);
    });
    // FT -> FT/tangki yang dicatat sebagai Non-PO dan juga lewat flowmeter FT asal: pindah tempat, bukan keluar dan bukan BA.
    let pindah = 0;
    npo.filter((x) => x.tanggal === d && Number(x.shift) === s).forEach((x) => {
      const c = ftSumber(x.unit_sumber, punya); if (!c) return;
      const f = (slotDari[c][k] || []).reduce((a, o) => a + N(o.qtyFlow), 0), lebih = f - N(ss6[`${k}|${c}`]);
      pindah += Math.min(N(x.qty), Math.max(0, lebih));
    });
    ft.forEach((st) => {
      const sl = slotDari[st.kode][k]; if (!sl) return;
      const o = sl.filter((x) => x.dev !== "").pop(); if (!o || rows.length === 0) return;
      if (Math.abs(o.devStep) >= CEK_FT) cek.push({ kode: st.kode, liter: r2(o.devStep), akhir: r2(o.akhir), aktual: N(o.qty) });
    });
    const m = masuk[k] || 0, kel = keluar - pindah, ba = akhir - awal - m + kel;   // BA = semua koreksi stok di luar masuk vendor dan keluar unit
    const dev = aktLalu === null ? null : aktual - (aktLalu + m + ba - kel);
    rows.push({ d, s, awal: r2(awal), masuk: r2(m), ba: r2(ba), keluar: r2(kel), akhir: r2(akhir), aktual: r2(aktual), awalAktual: aktLalu === null ? null : r2(aktLalu), dev: dev === null ? null : r2(dev),
      tutup: nMt >= mt.length && nFt >= nGerak * 0.8, tanpa, cek });
    aktLalu = aktual;
  }
  // closing lengkap = semua maintank dan minimal 80% FT yang bergerak sudah sounding di shift itu; hanya sampai shift terakhir yang closing-nya sudah masuk
  let n = rows.length; while (n && !rows[n - 1].tutup) n--;
  return { month, awal: { adm: rows.length ? rows[0].awal : 0, aktual: awalAktual, sumber }, rows: rows.slice(0, n) };
}
