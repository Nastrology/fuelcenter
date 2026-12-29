// Logika murni Cleanliness (tanpa express, supaya tes jalan).
import { cleanRel } from "./filestore.js";
export const CL_TARGET = { TRANSPORTIR: [20, 18, 17], JALUR: [18, 16, 13], UNIT: [18, 16, 13] };
export const CL_JENIS = ["TRANSPORTIR", "JALUR", "UNIT", "GANTI_FILTER"];
const KEY = "CLEANLINESS_RECORDS";
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const bad = (res, m, c = 400) => res.status(c).json({ error: m });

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
const status = (avg, target) => !avg ? "Belum sample"
  : avg.every((v, i) => v <= target[i]) ? "Good" : "Monitor Filter";
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export function clDashboard(records, tanggal, shift) {
  const rec = (records || []).filter((r) => r && isDate(r.tanggal));
  const mtdFrom = tanggal.slice(0, 7) + "-01", weekFrom = addDays(tanggal, -6);
  const grp = (jenis) => {
    const rows = rec.filter((r) => r.jenis === jenis && r.nilai);
    const daily = avg3(rows.filter((r) => r.tanggal === tanggal));
    const weekly = avg3(rows.filter((r) => r.tanggal >= weekFrom && r.tanggal <= tanggal));
    const mtd = avg3(rows.filter((r) => r.tanggal >= mtdFrom && r.tanggal <= tanggal));
    const t = CL_TARGET[jenis];
    return { target: t, daily, weekly, mtd,
      statusDaily: status(daily, t), statusWeekly: status(weekly, t), statusMtd: status(mtd, t),
      sampleHariIni: rows.filter((r) => r.tanggal === tanggal).length };
  };
  // bawah: HANYA unit ada update CL tanggal+shift terpilih, kosong disembunyikan
  const unitUpdate = rec.filter((r) => r.jenis === "UNIT" && r.tanggal === tanggal && +r.shift === +shift)
    .sort((a, b) => String(a.lokasi).localeCompare(String(b.lokasi)));
  const ganti = rec.filter((r) => r.jenis === "GANTI_FILTER" && r.tanggal >= mtdFrom && r.tanggal <= tanggal);
  const cost = (pred) => { const g = ganti.filter(pred);
    return { kali: g.length, totalBiaya: g.reduce((s, r) => s + (r.biaya || 0), 0) }; };
  return { tanggal, shift: +shift, periode: { dari: mtdFrom, sampai: tanggal },
    transportir: grp("TRANSPORTIR"), jalur: grp("JALUR"), unit: grp("UNIT"),
    unitUpdate, costJalur: cost((r) => /^JALUR/.test(r.lokasi)),
    costFt: cost((r) => !/^JALUR/.test(r.lokasi)),
    costPerUnit: unitUpdate.map((r) => ({ lokasi: r.lokasi, nilai: r.nilai, foto: r.foto || "",
      ganti: cost((g) => g.lokasi === r.lokasi) })) };
}

