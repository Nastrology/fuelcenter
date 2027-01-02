// Rekap Daily (keputusan Ocep 2026-12-30): Input Flowmeter + Closing Stock,
// tabel persis rekap teman-teman. Murni, tanpa DB, supaya bisa dites.
import { canonFt } from "./ftalias.js";

export const KEY = "REKAP_DAILY_V1";
// Nomor FT persis tabel rekap teman (30/12/2026 Shift 1), urutan sama.
export const FT_TAMPIL = ["2633", "2635", "52505", "2505", "2506", "2514", "2519",
  "2522", "2527", "2538", "2544", "2545", "2549", "2550", "2552", "2553", "2558",
  "2562", "52502", "52520", "52528", "52531", "52533", "52534", "52541", "FS10"];
export const FS_TAMPIL = ["FS10", "FS11", "FS12", "FS13", "FS14", "FS15"];
// Kode tampil -> kode kanonis web (26 unit fisik). 52505 = 5601, 52502 = A502,
// 52520/28/31/33/34/41 = A520/A528/A531/A533/A534/A541, 2538 = 5602.
const KANON = { "52505": "5601", "52502": "A502", "52520": "A520", "52528": "A528",
  "52531": "A531", "52533": "A533", "52534": "A534", "52541": "A541" };
export const kanon = (v) => {
  const b = String(v ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/^FT(?=\d)/, "").replace(/AMM$/, "");
  return KANON[b] || canonFt(b);
};
export const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""))
  && !Number.isNaN(Date.parse(v + "T00:00:00Z"));
export const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

/** Tambahan liter: "1000+1200+1029", "1.000+1.200", koma desimal,
 * spasi dan "+" berlebih di awal/akhir/tengah diterima -> {expr,total}. */
export function parseTambahan(expr) {
  const raw = String(expr ?? "").trim().replace(/^=/, "").replace(/\s+/g, "");
  if (!raw || raw.length > 500) return null;
  const tokens = raw.split("+").filter(Boolean);
  if (!tokens.length) return null;
  const parts = [];
  for (const tok of tokens) {
    // Indonesia: titik ribuan (1.000.000), koma desimal (1.000,5).
    if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/.test(tok)) return null;
    const n = Number(tok.replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 99999999) return null;
    parts.push(n);
  }
  const total = Math.round(parts.reduce((a, b) => a + b, 0) * 1000) / 1000;
  return { expr: parts.join("+"), total };
}

/** Slot sebelumnya: shift 2 -> shift 1 hari sama; shift 1 -> shift 2 kemarin. */
export function slotSebelumnya(tanggal, shift) {
  if (Number(shift) === 2) return { tanggal, shift: 1 };
  const d = new Date(Date.parse(tanggal + "T00:00:00Z") - 86400000);
  return { tanggal: d.toISOString().slice(0, 10), shift: 2 };
}

/** Satu sel pengisian: deviasi = Total SS6 - Qty Flow (tetap terbaca, qty 0 bila belum input). */
export function selHitung({ flowAwal = null, flowAkhir = null, ss6 = 0, stb = false } = {}) {
  const qtyFlow = stb ? 0
    : (flowAwal === null || flowAkhir === null ? 0 : flowAkhir - flowAwal);
  return { qtyFlow, deviasi: (Number(ss6) || 0) - qtyFlow };
}

/** Baris closing: ADM akhir, total deviasi, deviasi per shift, persen dari aktual. */
export function closingHitung({ admAwal = 0, masuk = 0, keluar = 0, aktual = null, devPrev = null } = {}) {
  const admAkhir = admAwal + masuk - keluar;
  const totalDeviasi = aktual === null || aktual === undefined ? null : aktual - admAkhir;
  const deviasiPerShift = totalDeviasi === null || devPrev === null || devPrev === undefined
    ? null : totalDeviasi - devPrev;
  const pct = (v) => (v === null || !aktual ? null : v / aktual);
  return { admAkhir, totalDeviasi, deviasiPerShift,
    persenPerShift: pct(deviasiPerShift), totalPersen: pct(totalDeviasi) };
}

export function cleanFlow(body) {
  const b = body || {};
  const tanggal = String(b.tanggal || "").slice(0, 10);
  const shift = Number(b.shift), pengisian = Number(b.pengisian);
  const ft = String(b.ft || "").trim().toUpperCase();
  if (!isDate(tanggal)) return { error: "Tanggal tidak valid." };
  if (![1, 2].includes(shift)) return { error: "Shift harus 1 atau 2." };
  if (![1, 2].includes(pengisian)) return { error: "Pengisian harus 1 atau 2." };
  if (!FT_TAMPIL.includes(ft)) return { error: "FT tidak ada di daftar Rekap Daily." };
  const flowAwal = Number(b.flowAwal);
  if (!Number.isFinite(flowAwal) || flowAwal < 0) return { error: "Flow awal tidak valid." };
  if (b.stb) return { tanggal, shift, pengisian, ft, flowAwal, stb: true, expr: "", tambahan: 0, flowAkhir: flowAwal };
  const t = parseTambahan(b.expr);
  if (!t) return { error: "Tambahan liter tidak valid. Contoh: 1.000+1.200+1029 (titik ribuan, koma desimal)." };
  const flowAkhir = flowAwal + t.total;
  if (flowAkhir < flowAwal) return { error: "Flow akhir lebih kecil dari flow awal." };
  return { tanggal, shift, pengisian, ft, flowAwal, stb: false, expr: t.expr, tambahan: t.total, flowAkhir };
}

/** Closing STB: aktual otomatis = Total Aktual shift sebelumnya.
 * Aktual manual selalu menang, tidak ditimpa. */
export function aktualClosingStb({ aktualManual = null, stb = false, aktualSebelumnya = null } = {}) {
  if (aktualManual !== null && aktualManual !== undefined)
    return { aktual: Number(aktualManual), aktualOtomatisStb: false };
  if (stb && aktualSebelumnya !== null && aktualSebelumnya !== undefined)
    return { aktual: Number(aktualSebelumnya), aktualOtomatisStb: true };
  return { aktual: null, aktualOtomatisStb: false };
}
