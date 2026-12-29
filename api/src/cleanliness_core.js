// Logika murni Cleanliness (tanpa express, supaya tes jalan).
import { cleanRel } from "./filestore.js";
export const CL_TARGET = { TRANSPORTIR: [20, 18, 17], JALUR: [18, 16, 13], UNIT: [18, 16, 13] };
export const CL_JENIS = ["TRANSPORTIR", "JALUR", "UNIT", "GANTI_FILTER"];
export const KEY = "CLEANLINESS_RECORDS";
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
  return { jenis, tanggal: raw.tanggal, shift, lokasi: lokasi || "TRANSPORTIR", nilai,
    biaya: jenis === "GANTI_FILTER" ? Math.max(0, Math.round(Number(raw.biaya) || 0)) : 0,
    ket: String(raw.ket || "").trim().slice(0, 300), foto };
}
const avg3 = (rows) => rows.length
  ? [0, 1, 2].map((i) => Math.round(rows.reduce((s, r) => s + r.nilai[i], 0) / rows.length)) : null;
const status = (avg, target, jenis) => !avg ? "Belum sample"
  : avg.every((v, i) => v <= target[i]) ? "Good"
  : jenis === "TRANSPORTIR" ? "Monitor Compartement" : "Monitor Filter";
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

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
  const ganti = rec.filter((r) => r.jenis === "GANTI_FILTER" && r.tanggal >= mtdFrom && r.tanggal <= tanggal);
  const cost = (pred) => { const g = ganti.filter(pred);
    return { kali: g.length, totalBiaya: g.reduce((s, r) => s + (r.biaya || 0), 0) }; };
  // Urutan dashboard sama spreadsheet: overview cost jalur & FT, cost per
  // jalur, cost per unit. Fuel pass/due belum tercatat di form: null,
  // tampil "-" / "belum ada data", tidak dikarang.
  const gantiAll = rec.filter((r) => r.jenis === "GANTI_FILTER" && r.tanggal <= tanggal);
  const detail = (pred) => {
    const g = ganti.filter(pred), last = gantiAll.filter(pred)
      .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)))[0];
    return { kali: g.length, totalBiaya: g.reduce((s2, r) => s2 + (r.biaya || 0), 0),
      gantiTerakhir: last ? last.tanggal : null,
      lifetimeHari: last ? Math.round((Date.parse(tanggal) - Date.parse(last.tanggal)) / 864e5) : null,
      fuelPass: null, due: null, costRpL: null };
  };
  const jalurDetail = [1, 2, 3].map((j) => ({ lokasi: "JALUR " + j,
    ...detail((r) => r.lokasi === "JALUR " + j) }));
  const ftDetail = { lokasi: "FT & FS10", ...detail((r) => !/^JALUR/.test(r.lokasi)) };
  // Cost per unit: hanya unit yang ada isinya (update CL tanggal+shift atau
  // ganti filter periode ini); unit kosong tetap hidden.
  const unitLok = [...new Set([...unitUpdate.map((r) => r.lokasi),
    ...ganti.filter((r) => !/^JALUR/.test(r.lokasi)).map((r) => r.lokasi)])]
    .sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  return { tanggal, shift: +shift, periode: { dari: mtdFrom, sampai: tanggal },
    transportir: grp("TRANSPORTIR"), jalur: grp("JALUR"), unit: grp("UNIT"),
    unitUpdate, costJalur: cost((r) => /^JALUR/.test(r.lokasi)),
    costFt: cost((r) => !/^JALUR/.test(r.lokasi)),
    jalurDetail, ftDetail,
    dailyJalur: [1, 2, 3].map((j) => avg3(rec.filter((r) => r.jenis === "JALUR"
      && r.lokasi === "JALUR " + j && r.tanggal === tanggal && r.nilai))),
    dailySupplier: rec.filter((r) => r.jenis === "TRANSPORTIR" && r.tanggal === tanggal && r.nilai)
      .slice(0, 5).map((r) => r.nilai),
    costPerUnit: unitLok.map((lok) => { const u = unitUpdate.find((r) => r.lokasi === lok);
      return { lokasi: lok, nilai: u ? u.nilai : null, foto: u ? u.foto || "" : "",
        ganti: detail((g) => g.lokasi === lok) }; }) };
}

