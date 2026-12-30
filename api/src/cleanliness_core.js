// Logika murni Cleanliness (tanpa express, supaya tes jalan).
import { cleanRel } from "./filestore.js";
export const CL_TARGET = { TRANSPORTIR: [20, 18, 17], JALUR: [18, 16, 13], UNIT: [18, 16, 13] };
export const CL_JENIS = ["TRANSPORTIR", "JALUR", "UNIT", "GANTI_FILTER"];
export const KEY = "CLEANLINESS_RECORDS";
// Target cost filter (Rp/liter): jalur max 36, FT/FS10 max 10.
export const CL_TARGET_RPL = { JALUR: 36, FT: 10 };
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
export const bad = (res, m, c = 400) => res.status(c).json({ error: m });

export function clClean(raw) {
  const jenis = String(raw?.jenis || "").toUpperCase();
  if (!CL_JENIS.includes(jenis)) return null;
  if (!isDate(raw.tanggal)) return null;
  const shift = [1, 2].includes(+raw.shift) ? +raw.shift : 1;
  const lokasi = String(raw.lokasi || "").trim().toUpperCase().slice(0, 40);
  if (jenis !== "TRANSPORTIR" && !lokasi) return null;
  let nilai = null;
  if (jenis !== "GANTI_FILTER") {
    nilai = (Array.isArray(raw.nilai) ? raw.nilai : []).slice(0, 3).map((x) => Math.round(Number(x)));
    if (nilai.length !== 3 || nilai.some((x) => !Number.isFinite(x) || x < 0 || x > 30)) return null;
  }
  const foto = cleanRel(String(raw.foto || "")) && String(raw.foto).startsWith("cleanliness/") ? String(raw.foto) : "";
  // Ganti filter: flowmeter saat ganti (liter) + jumlah filter. Kosong =
  // null (data lama tampil "-", bukan 0). Diisi tapi tidak valid = tolak.
  let flowmeter = null, jumlahFilter = null;
  if (jenis === "GANTI_FILTER") {
    if (raw.flowmeter !== undefined && raw.flowmeter !== null && String(raw.flowmeter).trim() !== "") {
      flowmeter = Number(String(raw.flowmeter).replace(",", "."));
      if (!Number.isFinite(flowmeter) || flowmeter < 0) return null;
      flowmeter = Math.round(flowmeter * 100) / 100;
    }
    if (raw.jumlahFilter !== undefined && raw.jumlahFilter !== null && String(raw.jumlahFilter).trim() !== "") {
      jumlahFilter = Math.round(Number(raw.jumlahFilter));
      if (!Number.isFinite(jumlahFilter) || jumlahFilter < 1 || jumlahFilter > 100) return null;
    } else jumlahFilter = 1;
  }
  return { jenis, tanggal: raw.tanggal, shift, lokasi: lokasi || "TRANSPORTIR", nilai,
    biaya: jenis === "GANTI_FILTER" ? Math.max(0, Math.round(Number(raw.biaya) || 0)) : 0,
    flowmeter, jumlahFilter,
    alasanFlowmeter: jenis === "GANTI_FILTER"
      ? String(raw.alasanFlowmeter || raw.alasan || "").trim().slice(0, 300) : "",
    ket: String(raw.ket || "").trim().slice(0, 300), foto };
}
const avg3 = (rows) => rows.length
  ? [0, 1, 2].map((i) => Math.round(rows.reduce((s, r) => s + r.nilai[i], 0) / rows.length)) : null;
const status = (avg, target, jenis) => !avg ? "Belum sample"
  : avg.every((v, i) => v <= target[i]) ? "Good"
  : jenis === "TRANSPORTIR" ? "Monitor Compartement" : "Monitor Filter";
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

const gantiSort = (a, b) => String(a.tanggal).localeCompare(String(b.tanggal))
  || (+a.shift || 0) - (+b.shift || 0)
  || String(a.at || "").localeCompare(String(b.at || ""))
  || String(a.id || "").localeCompare(String(b.id || ""));
const fmOf = (r) => (r && r.flowmeter !== null && r.flowmeter !== undefined
  && Number.isFinite(Number(r.flowmeter)) ? Number(r.flowmeter) : null);
// Fuel pass satu ganti filter = flowmeter ganti ini - flowmeter ganti
// sebelumnya di lokasi yang sama. Salah satu tidak tercatat / selisih
// <= 0 = null (tampil "-"), tidak dikarang 0. Cost = biaya / fuel pass.
export function clGantiPass(records) {
  const g = (records || []).filter((r) => r && r.jenis === "GANTI_FILTER" && isDate(r.tanggal))
    .slice().sort(gantiSort);
  const prev = new Map();
  return g.map((r) => {
    const p = prev.get(r.lokasi); prev.set(r.lokasi, r);
    const fm = fmOf(r), pf = p ? fmOf(p) : null;
    const fuelPass = fm !== null && pf !== null && fm - pf > 0
      ? Math.round((fm - pf) * 100) / 100 : null;
    return { ...r, flowmeter: fm, fuelPass,
      costRpL: fuelPass ? (Number(r.biaya) || 0) / fuelPass : null };
  });
}
// Flowmeter lebih kecil dari ganti sebelumnya (atau lebih besar dari ganti
// sesudahnya) di lokasi sama ditolak, kecuali ada alasan tertulis.
export function clFlowmeterCheck(records, cand, excludeId) {
  if (!cand || cand.jenis !== "GANTI_FILTER" || cand.flowmeter === null
    || cand.flowmeter === undefined) return null;
  if (String(cand.alasanFlowmeter || "").trim()) return null;
  const same = (records || []).filter((r) => r && r.jenis === "GANTI_FILTER"
    && r.lokasi === cand.lokasi && r.id !== excludeId && fmOf(r) !== null)
    .sort(gantiSort);
  const key = { tanggal: cand.tanggal, shift: cand.shift, at: "9999", id: "" };
  const before = same.filter((r) => gantiSort(r, key) < 0).pop();
  const after = same.find((r) => gantiSort(r, key) >= 0 && r.tanggal !== cand.tanggal);
  if (before && cand.flowmeter < fmOf(before))
    return "Flowmeter " + cand.flowmeter + " lebih kecil dari ganti sebelumnya di "
      + cand.lokasi + " (" + fmOf(before) + " pada " + before.tanggal
      + "). Periksa angka, atau isi alasan flowmeter turun.";
  if (after && cand.flowmeter > fmOf(after))
    return "Flowmeter " + cand.flowmeter + " lebih besar dari ganti sesudahnya di "
      + cand.lokasi + " (" + fmOf(after) + " pada " + after.tanggal
      + "). Periksa angka, atau isi alasan flowmeter turun.";
  return null;
}

// tanggal = sampai (hari terakhir periode, DAILY/sample hari ini).
// dari = awal periode terpilih (filter tanggal); kosong = tanggal 1 bulan
// sampai (MTD seperti spreadsheet). Angka periode (rata-rata kolom ketiga,
// cost/ganti filter, cost per unit) ikut dari..sampai.
export function clDashboard(records, tanggal, shift, dari) {
  const rec = (records || []).filter((r) => r && isDate(r.tanggal));
  const mtdFrom = isDate(dari) && dari <= tanggal ? dari : tanggal.slice(0, 7) + "-01";
  const weekFrom = addDays(tanggal, -6);
  const grp = (jenis) => {
    const rows = rec.filter((r) => r.jenis === jenis && r.nilai);
    const daily = avg3(rows.filter((r) => r.tanggal === tanggal));
    const weekly = avg3(rows.filter((r) => r.tanggal >= weekFrom && r.tanggal <= tanggal));
    const mtd = avg3(rows.filter((r) => r.tanggal >= mtdFrom && r.tanggal <= tanggal));
    const t = CL_TARGET[jenis];
    return { target: t, daily, weekly, mtd,
      statusDaily: status(daily, t, jenis), statusWeekly: status(weekly, t, jenis), statusMtd: status(mtd, t, jenis),
      // sheet: Sample hari ini (transportir) / Jalur tersample / Unit tersample
      sampleHariIni: jenis === "TRANSPORTIR"
        ? rows.filter((r) => r.tanggal === tanggal).length
        : new Set(rows.filter((r) => r.tanggal === tanggal).map((r) => r.lokasi)).size };
  };
  // bawah: HANYA unit ada update CL tanggal+shift terpilih, kosong disembunyikan
  const unitUpdate = rec.filter((r) => r.jenis === "UNIT" && r.tanggal === tanggal && +r.shift === +shift)
    .sort((a, b) => String(a.lokasi).localeCompare(String(b.lokasi)));
  // Fuel pass dihitung dari seluruh riwayat (ganti sebelumnya bisa di luar
  // periode), lalu angka periode diambil dari ganti dalam periode.
  const gantiPass = clGantiPass(rec);
  const ganti = gantiPass.filter((r) => r.tanggal >= mtdFrom && r.tanggal <= tanggal);
  const agg = (g, target) => {
    const terhitung = g.filter((r) => r.fuelPass);
    const fuelPass = terhitung.length
      ? Math.round(terhitung.reduce((s, r) => s + r.fuelPass, 0) * 100) / 100 : null;
    const biayaTerhitung = terhitung.reduce((s, r) => s + (r.biaya || 0), 0);
    const costRpL = fuelPass ? biayaTerhitung / fuelPass : null;
    return { kali: g.length, totalBiaya: g.reduce((s, r) => s + (r.biaya || 0), 0),
      totalFilter: g.reduce((s, r) => s + (Number(r.jumlahFilter) || 0), 0),
      fuelPass, biayaTerhitung, costRpL, target,
      capaiTarget: costRpL === null || target === null ? null : costRpL <= target };
  };
  const cost = (pred, target) => agg(ganti.filter(pred), target);
  const gantiAll = gantiPass.filter((r) => r.tanggal <= tanggal);
  const detail = (pred, target) => {
    const last = gantiAll.filter(pred).sort(gantiSort).pop();
    return { ...agg(ganti.filter(pred), target),
      gantiTerakhir: last ? last.tanggal : null,
      flowmeterTerakhir: last ? fmOf(last) : null,
      lifetimeHari: last ? Math.round((Date.parse(tanggal) - Date.parse(last.tanggal)) / 864e5) : null,
      due: null };
  };
  const jalurDetail = [1, 2, 3].map((j) => ({ lokasi: "JALUR " + j,
    ...detail((r) => r.lokasi === "JALUR " + j, CL_TARGET_RPL.JALUR) }));
  const ftDetail = { lokasi: "FT & FS10",
    ...detail((r) => !/^JALUR/.test(r.lokasi), CL_TARGET_RPL.FT) };
  // Cost per unit: hanya unit yang ada isinya (update CL tanggal+shift atau
  // ganti filter periode ini); unit kosong tetap hidden.
  const unitLok = [...new Set([...unitUpdate.map((r) => r.lokasi),
    ...ganti.filter((r) => !/^JALUR/.test(r.lokasi)).map((r) => r.lokasi)])]
    .sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  return { tanggal, shift: +shift, periode: { dari: mtdFrom, sampai: tanggal },
    transportir: grp("TRANSPORTIR"), jalur: grp("JALUR"), unit: grp("UNIT"),
    unitUpdate, costJalur: cost((r) => /^JALUR/.test(r.lokasi), CL_TARGET_RPL.JALUR),
    costFt: cost((r) => !/^JALUR/.test(r.lokasi), CL_TARGET_RPL.FT),
    costGabungan: agg(ganti, null),
    jalurDetail, ftDetail,
    dailyJalur: [1, 2, 3].map((j) => avg3(rec.filter((r) => r.jenis === "JALUR"
      && r.lokasi === "JALUR " + j && r.tanggal === tanggal && r.nilai))),
    dailySupplier: rec.filter((r) => r.jenis === "TRANSPORTIR" && r.tanggal === tanggal && r.nilai)
      .slice(0, 5).map((r) => r.nilai),
    costPerUnit: unitLok.map((lok) => { const u = unitUpdate.find((r) => r.lokasi === lok);
      return { lokasi: lok, nilai: u ? u.nilai : null, foto: u ? u.foto || "" : "",
        ganti: detail((g) => g.lokasi === lok,
          /^JALUR/.test(lok) ? CL_TARGET_RPL.JALUR : CL_TARGET_RPL.FT) }; }) };
}

