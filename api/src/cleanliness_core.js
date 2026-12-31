// Logika murni Cleanliness (tanpa express, supaya tes jalan).
import { cleanRel } from "./filestore.js";
import { canonFt } from "./ftalias.js";
export const CL_TARGET = { TRANSPORTIR: [20, 18, 17], JALUR: [18, 16, 13], UNIT: [18, 16, 13] };
export const CL_JENIS = ["TRANSPORTIR", "JALUR", "UNIT", "GANTI_FILTER"];
export const KEY = "CLEANLINESS_RECORDS";
// Target cost filter (Rp/liter): jalur max 36, FT/FS10 max 10.
export const CL_TARGET_RPL = { JALUR: 36, FT: 10 };
// Harga filter per merk, target, dan jumlah filter: tab Pengaturan.
export const KEY_SETTING = "CLEANLINESS_SETTING";
const isTri = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isInteger(x) && x >= 1 && x <= 30);
const posNum = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= max ? n : null; };
export const clMerk = (v) => String(v || "").trim().toUpperCase().replace(/\s+/g, " ").slice(0, 40);
export function clSetting(raw) {
  const r = raw && typeof raw === "object" ? raw : {}, t = r.target || {}, rp = r.targetRp || {}, j = r.jumlah || {};
  const harga = (Array.isArray(r.harga) ? r.harga : [])
    .map((h) => ({ merk: clMerk(h?.merk), harga: posNum(h?.harga, 1e9), mulai: h?.mulai }))
    .filter((h) => h.merk && h.harga && isDate(h.mulai))
    .sort((a, b) => a.merk.localeCompare(b.merk) || a.mulai.localeCompare(b.mulai)).slice(0, 200);
  return { harga,
    target: Object.fromEntries(Object.keys(CL_TARGET).map((k) => [k, isTri(t[k]) ? t[k].slice() : CL_TARGET[k].slice()])),
    targetRp: { JALUR: posNum(rp.JALUR, 1e5) || CL_TARGET_RPL.JALUR, FT: posNum(rp.FT, 1e5) || CL_TARGET_RPL.FT },
    jumlah: { JALUR: Math.round(posNum(j.JALUR, 100) || 8) || 1, FT: Math.round(posNum(j.FT, 100) || 1) || 1 } };
}
// Harga yang berlaku saat filter dipasang. Belum diisi = null (cost "-").
export const clHarga = (setting, merk, tanggal) => {
  const h = (setting?.harga || []).filter((x) => x.merk === merk && x.mulai <= tanggal)
    .sort((a, b) => a.mulai.localeCompare(b.mulai)).pop();
  return h ? h.harga : null;
};
export const isJalur = (l) => /^JALUR [123]$/.test(l);
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
export const bad = (res, m, c = 400) => res.status(c).json({ error: m });

// Kode FT ikut kode unit web (FT2505 -> 2505, 52528AMM -> A528).
export const clLokasi = (jenis, lokasi) =>
  (jenis === "UNIT" || (jenis === "GANTI_FILTER" && !/^JALUR/.test(lokasi)) ? canonFt(lokasi) : lokasi);

export function clClean(raw) {
  const jenis = String(raw?.jenis || "").toUpperCase();
  if (!CL_JENIS.includes(jenis)) return null;
  if (!isDate(raw.tanggal)) return null;
  const shift = [1, 2].includes(+raw.shift) ? +raw.shift : 1;
  const lokasi = String(raw.lokasi || "").trim().toUpperCase().slice(0, 40);
  if (jenis !== "TRANSPORTIR" && !lokasi) return null;
  if (jenis === "JALUR" && !isJalur(lokasi)) return null;
  // Angka opsional: kosong = null, diisi tapi tidak valid = tolak.
  let salah = false;
  const opsi = (v, max) => {
    if (v === undefined || v === null || String(v).trim() === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) { salah = true; return null; }
    return Math.round(n * 100) / 100;
  };
  const tiga = (v) => {
    if (v === undefined || v === null || (Array.isArray(v) && !v.length)) return null;
    const a = Array.isArray(v) ? v.map((x) => (x === null || x === "" ? NaN : Math.round(Number(x)))) : [];
    if (a.length !== 3 || a.some((x) => !Number.isFinite(x) || x < 0 || x > 30)) { salah = true; return null; }
    return a;
  };
  const sampel = jenis !== "GANTI_FILTER", outlet = jenis === "JALUR" || jenis === "UNIT";
  const nilai = sampel ? tiga(raw.nilai) : null;
  const totaliser = jenis === "JALUR" ? opsi(raw.totaliser, 1e12) : null;
  const kondisi = jenis === "UNIT" && !nilai && ["HUJAN", "STANDBY"].includes(raw.kondisi) ? raw.kondisi : "";
  const ekstra = {
    before: outlet ? tiga(raw.before) : null, waterBf: outlet ? opsi(raw.waterBf, 100) : null,
    waterAf: sampel ? opsi(raw.waterAf, 100) : null,
    tangki: outlet ? String(raw.tangki || "").trim().toUpperCase().slice(0, 10) : "",
    totaliser, rpm: jenis === "JALUR" ? opsi(raw.rpm, 1e5) : null, lpm: jenis === "JALUR" ? opsi(raw.lpm, 1e5) : null,
    bar: jenis === "JALUR" ? opsi(raw.bar, 1e3) : null, kondisi,
    merk: jenis === "GANTI_FILTER" ? clMerk(raw.merk) : "" };
  // Tanpa nilai CL hanya sah untuk jalur yang mengisi totaliser, atau FT hujan/standby.
  if (salah || (sampel && !nilai && totaliser === null && !kondisi)) return null;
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
  return { jenis, tanggal: raw.tanggal, shift, lokasi: clLokasi(jenis, lokasi) || "TRANSPORTIR", nilai, ...ekstra,
    biaya: jenis === "GANTI_FILTER" ? Math.max(0, Math.round(Number(raw.biaya) || 0)) : 0,
    flowmeter, jumlahFilter,
    alasanFlowmeter: jenis === "GANTI_FILTER"
      ? String(raw.alasanFlowmeter || raw.alasan || "").trim().slice(0, 300) : "",
    ket: String(raw.ket || "").trim().slice(0, 300), foto };
}
// Rata-rata dari data asli, satu desimal (tidak dibulatkan ke bawah).
const mean3 = (rows) => rows.length
  ? [0, 1, 2].map((i) => rows.reduce((s, r) => s + r.nilai[i], 0) / rows.length) : null;
const des1 = (v) => (v ? v.map((x) => Math.round(x * 10) / 10) : null);
const avg3 = (rows) => des1(mean3(rows));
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
// Merk tercatat: biaya = harga filter LAMA (yang dilepas) x jumlahnya, harga
// dari Pengaturan sesuai tanggal pasang. Data lama tanpa merk tetap memakai
// biaya yang diketik di baris ganti filternya.
export function clGantiPass(records, setting) {
  const g = (records || []).filter((r) => r && r.jenis === "GANTI_FILTER" && isDate(r.tanggal))
    .slice().sort(gantiSort);
  const prev = new Map();
  return g.map((r) => {
    const p = prev.get(r.lokasi); prev.set(r.lokasi, r);
    const fm = fmOf(r), pf = p ? fmOf(p) : null;
    const fuelPass = fm !== null && pf !== null && fm - pf > 0
      ? Math.round((fm - pf) * 100) / 100 : null;
    let biayaPakai = Number(r.biaya) || 0;
    if (p && p.merk) { const h = clHarga(setting, p.merk, p.tanggal); biayaPakai = h ? h * (p.jumlahFilter || 1) : null; }
    return { ...r, flowmeter: fm, fuelPass, biayaPakai, merkLama: p ? p.merk || "" : "",
      tanggalPasang: p ? p.tanggal : null,
      costRpL: fuelPass && biayaPakai !== null ? biayaPakai / fuelPass : null };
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

const kunci = (r) => r.tanggal + "|" + (+r.shift || 0);
export const clJalurUrut = (records, lokasi) => (records || [])
  .filter((r) => r && r.jenis === "JALUR" && r.lokasi === lokasi && isDate(r.tanggal)
    && r.totaliser !== null && r.totaliser !== undefined)
  .sort((a, b) => kunci(a).localeCompare(kunci(b)) || String(a.at || "").localeCompare(String(b.at || "")));
export const CL_MAX_SHIFT = 500000;
// Totaliser jalur wajib naik terhadap shift sebelumnya dan tidak melewati
// shift sesudahnya. Janggal = tolak, kecuali alasan diisi (tersimpan di ket).
export function clTotaliserCheck(records, cand, excludeId) {
  if (!cand || cand.jenis !== "JALUR" || cand.totaliser === null || cand.totaliser === undefined || cand.ket) return null;
  const rows = clJalurUrut(records, cand.lokasi).filter((r) => r.id !== excludeId), k = kunci(cand);
  const prev = rows.filter((r) => kunci(r) < k).pop(), next = rows.find((r) => kunci(r) > k);
  const akhir = " Cek lagi, atau isi alasannya.";
  if (prev) {
    const d = cand.totaliser - prev.totaliser;
    if (d === 0) return "Totaliser " + cand.lokasi + " sama dengan shift sebelumnya." + akhir;
    if (d < 0) return "Totaliser " + cand.lokasi + " lebih kecil dari shift sebelumnya (" + prev.totaliser + ")." + akhir;
    if (d > CL_MAX_SHIFT && kunciDekat(prev, cand)) return "Fuel pass " + cand.lokasi + " lebih dari 500.000 L dalam satu shift." + akhir;
  }
  if (next && cand.totaliser > next.totaliser)
    return "Totaliser " + cand.lokasi + " lebih besar dari shift sesudahnya (" + next.totaliser + ")." + akhir;
  return null;
}
const noShift = (r) => Date.parse(r.tanggal + "T00:00:00Z") / 432e5 + (+r.shift || 1);
const kunciDekat = (a, b) => noShift(b) - noShift(a) <= 1;
// Totaliser saat ganti filter harus cocok dengan bacaan harian jalur itu.
export function clGantiJalurCheck(records, cand) {
  if (!cand || cand.jenis !== "GANTI_FILTER" || fmOf(cand) === null || String(cand.alasanFlowmeter || "").trim()) return null;
  const rows = clJalurUrut(records, cand.lokasi);
  const prev = rows.filter((r) => r.tanggal < cand.tanggal || (r.tanggal === cand.tanggal && +r.shift < +cand.shift)).pop();
  const next = rows.find((r) => r.tanggal > cand.tanggal || (r.tanggal === cand.tanggal && +r.shift > +cand.shift));
  if ((prev && cand.flowmeter < prev.totaliser) || (next && cand.flowmeter > next.totaliser))
    return "Totaliser ganti filter " + cand.lokasi + " tidak cocok dengan bacaan harian ("
      + [prev && "sebelumnya " + prev.totaliser, next && "sesudahnya " + next.totaliser].filter(Boolean).join(", ")
      + "). Cek lagi, atau isi alasannya.";
  return null;
}
// Satu jalur/unit satu data per shift.
export const clDobel = (records, cand, excludeId) => ["JALUR", "UNIT"].includes(cand.jenis)
  && (records || []).some((r) => r && r.id !== excludeId && r.jenis === cand.jenis && r.lokasi === cand.lokasi && kunci(r) === kunci(cand));

// tanggal = sampai (hari terakhir periode, DAILY/sample hari ini).
// dari = awal periode terpilih (filter tanggal); kosong = tanggal 1 bulan
// sampai (MTD seperti spreadsheet). Angka periode (rata-rata kolom ketiga,
// cost/ganti filter, cost per unit) ikut dari..sampai.
export function clDashboard(records, tanggal, shift, dari, rawSetting) {
  const set = clSetting(rawSetting), belum = new Set();
  const rec = (records || []).filter((r) => r && isDate(r.tanggal));
  const mtdFrom = isDate(dari) && dari <= tanggal ? dari : tanggal.slice(0, 7) + "-01";
  const weekFrom = addDays(tanggal, -6);
  const grp = (jenis) => {
    const rows = rec.filter((r) => r.jenis === jenis && r.nilai);
    const t = set.target[jenis], jml = t[0] + t[1] + t[2];
    // Jalur: rata-rata tiap jalur dulu, baru dirata-rata (cara spreadsheet).
    const hitung = (from) => {
      const p = rows.filter((r) => r.tanggal >= from && r.tanggal <= tanggal);
      const per = jenis === "JALUR"
        ? [1, 2, 3].map((n) => mean3(p.filter((r) => r.lokasi === "JALUR " + n))).filter(Boolean).map((nilai) => ({ nilai })) : p;
      const m = mean3(per);
      return { nilai: des1(m), ach: m && m[0] + m[1] + m[2] ? jml / (m[0] + m[1] + m[2]) * 100 : null, n: p.length };
    };
    const D = hitung(tanggal), W = hitung(weekFrom), M = hitung(mtdFrom);
    const daily = D.nilai, weekly = W.nilai, mtd = M.nilai;
    return { target: t, daily, weekly, mtd,
      achDaily: D.ach, achWeekly: W.ach, achMtd: M.ach, nDaily: D.n, nWeekly: W.n, nMtd: M.n,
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
  const gantiPass = clGantiPass(rec, set);
  const ganti = gantiPass.filter((r) => r.tanggal >= mtdFrom && r.tanggal <= tanggal);
  const agg = (g, target) => {
    const terhitung = g.filter((r) => r.fuelPass);
    const fuelPass = terhitung.length
      ? Math.round(terhitung.reduce((s, r) => s + r.fuelPass, 0) * 100) / 100 : null;
    const tanpaHarga = terhitung.filter((r) => r.biayaPakai === null);
    tanpaHarga.forEach((r) => belum.add(r.merkLama));
    const biayaTerhitung = tanpaHarga.length ? null : terhitung.reduce((s, r) => s + r.biayaPakai, 0);
    const costRpL = fuelPass && biayaTerhitung !== null ? biayaTerhitung / fuelPass : null;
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
  // Filter yang sedang terpasang: fuel pass = totaliser terakhir - totaliser
  // saat pasang; due = sisa liter sampai cost menyentuh target.
  const berjalan = (lokasi) => {
    const g = gantiAll.filter((r) => r.lokasi === lokasi).sort(gantiSort).pop();
    const baca = clJalurUrut(rec, lokasi).filter((r) => r.tanggal <= tanggal), last = baca.pop(), prev = baca.pop();
    const fuelPassShift = last && prev ? last.totaliser - prev.totaliser : null;
    if (!g) return { merk: "", jumlahTerpasang: null, biayaPasang: null, fuelPassJalan: null, costJalan: null, dueLiter: null, fuelPassShift };
    const h = g.merk ? clHarga(set, g.merk, g.tanggal) : null;
    if (g.merk && !h) belum.add(g.merk);
    const biayaPasang = g.merk ? (h ? h * (g.jumlahFilter || 1) : null) : g.biaya || null;
    const fuelPassJalan = last && fmOf(g) !== null ? Math.max(0, last.totaliser - fmOf(g)) : null;
    return { merk: g.merk || "", jumlahTerpasang: g.jumlahFilter || null, biayaPasang, fuelPassJalan, fuelPassShift,
      costJalan: biayaPasang && fuelPassJalan ? biayaPasang / fuelPassJalan : null,
      dueLiter: biayaPasang && fuelPassJalan !== null ? biayaPasang / set.targetRp.JALUR - fuelPassJalan : null };
  };
  const jalurDetail = [1, 2, 3].map((j) => ({ lokasi: "JALUR " + j,
    ...detail((r) => r.lokasi === "JALUR " + j, set.targetRp.JALUR), ...berjalan("JALUR " + j) }));
  const ftDetail = { lokasi: "FT & FS10",
    ...detail((r) => !/^JALUR/.test(r.lokasi), set.targetRp.FT) };
  // Cost per unit: hanya unit yang ada isinya (update CL tanggal+shift atau
  // ganti filter periode ini); unit kosong tetap hidden.
  const unitLok = [...new Set([...unitUpdate.map((r) => r.lokasi),
    ...ganti.filter((r) => !/^JALUR/.test(r.lokasi)).map((r) => r.lokasi)])]
    .sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  const hasil = { tanggal, shift: +shift, periode: { dari: mtdFrom, sampai: tanggal },
    transportir: grp("TRANSPORTIR"), jalur: grp("JALUR"), unit: grp("UNIT"),
    unitUpdate, costJalur: cost((r) => /^JALUR/.test(r.lokasi), set.targetRp.JALUR),
    costFt: cost((r) => !/^JALUR/.test(r.lokasi), set.targetRp.FT),
    costGabungan: agg(ganti, null),
    jalurDetail, ftDetail,
    dailyJalur: [1, 2, 3].map((j) => avg3(rec.filter((r) => r.jenis === "JALUR"
      && r.lokasi === "JALUR " + j && r.tanggal === tanggal && r.nilai))),
    dailySupplier: rec.filter((r) => r.jenis === "TRANSPORTIR" && r.tanggal === tanggal && r.nilai)
      .slice(0, 5).map((r) => r.nilai),
    costPerUnit: unitLok.map((lok) => { const u = unitUpdate.find((r) => r.lokasi === lok);
      return { lokasi: lok, nilai: u ? u.nilai : null, foto: u ? u.foto || "" : "",
        ganti: detail((g) => g.lokasi === lok,
          /^JALUR/.test(lok) ? set.targetRp.JALUR : set.targetRp.FT) }; }) };
  // Merk yang harganya belum diisi di Pengaturan, sehingga cost tampil "-".
  hasil.belumHarga = [...belum].sort();
  return hasil;
}
