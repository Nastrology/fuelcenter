// Stock BIB: hitungan murni (tanpa database) supaya bisa dites.
// Kategori stok sendiri: GA, ENVIRO, ASI, HBSM. Total BIB = GA+ENVIRO+ASI.
export const KATEGORI = ["GA", "ENVIRO", "ASI", "HBSM"];
export const STOK_AWAL = { GA: 33199, ENVIRO: 0, ASI: 0, HBSM: 0 };   // stok akhir Des 2024 dari BIBWOOO.xlsx
export const BULAN = ["JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];
export const bulanDariNama = (s) => BULAN.indexOf(String(s || "").trim().toUpperCase()) + 1;   // 0 bila tidak dikenal

const kunciBulan = (r) => (Number(r.tahun) || 0) * 100 + (Number(r.bulan) || 0);

/** Ringkasan satu kategori untuk periode filter (tahun/bulan kosong = semua).
 *  stokAwal = stok awal Des 2024 + gerak sebelum periode; closing = stokAwal + terima - pakai periode. */
export function ringkasKategori(rows, stokAwal, tahun, bulan) {
  const awal = Number(stokAwal) || 0;
  const dari = tahun ? tahun * 100 + (bulan || 1) : 0;
  const sampai = tahun ? tahun * 100 + (bulan || 12) : 999999;
  let sebelum = 0, terima = 0, pakai = 0, pengembalian = 0;
  for (const r of rows) {
    const k = kunciBulan(r), q = Number(r.qty) || 0, tanda = r.jenis === "terima" ? q : -q;
    if (k < dari) sebelum += tanda;
    else if (k <= sampai) { if (r.jenis === "terima") terima += q; else pakai += q; if (r.pengembalian_ke) pengembalian += q; }
  }
  const stokAwalPeriode = awal + sebelum, closing = stokAwalPeriode + terima - pakai;
  return { pengembalian, stokAwal: stokAwalPeriode, penerimaan: terima, pengeluaran: pakai, closing, status: closing < 0 ? "DEFISIT" : "SURPLUS" };
}

/** Tabel bulanan satu kategori: opening/terima/pakai/closing berurutan dari bulan pertama ada data. */
export function bulananKategori(rows, stokAwal) {
  const peta = new Map();
  for (const r of rows) {
    const k = kunciBulan(r); if (!k) continue;
    if (!peta.has(k)) peta.set(k, { tahun: Number(r.tahun), bulan: Number(r.bulan), terima: 0, pakai: 0 });
    const m = peta.get(k); if (r.jenis === "terima") m.terima += Number(r.qty) || 0; else m.pakai += Number(r.qty) || 0;
  }
  let jalan = Number(stokAwal) || 0;
  return [...peta.values()].sort((a, b) => a.tahun * 100 + a.bulan - (b.tahun * 100 + b.bulan)).map((m) => {
    const opening = jalan; jalan = opening + m.terima - m.pakai;
    return { ...m, namaBulan: BULAN[m.bulan - 1] || "", opening, closing: jalan, status: jalan < 0 ? "DEFISIT" : "SURPLUS" };
  });
}

/** Total BIB = GA+ENVIRO+ASI. */
export function totalTanpaHbsm(ringkas) {
  const t = { pengembalian: 0, stokAwal: 0, penerimaan: 0, pengeluaran: 0, closing: 0 };
  for (const k of ["GA", "ENVIRO", "ASI"]) if (ringkas[k]) for (const f of Object.keys(t)) t[f] += ringkas[k][f] || 0;
  t.status = t.closing < 0 ? "DEFISIT" : "SURPLUS";
  return t;
}

/** Ringkasan rentang bulan (dariKey/sampaiKey = tahun*100+bulan, 0 = tanpa batas). */
export function ringkasRentang(rows, stokAwal, dariKey, sampaiKey) {
  const awal = Number(stokAwal) || 0;
  let sebelum = 0, terima = 0, pakai = 0, pengembalian = 0;
  for (const r of rows) {
    const k = kunciBulan(r), q = Number(r.qty) || 0, tanda = r.jenis === "terima" ? q : -q;
    if (dariKey && k < dariKey) sebelum += tanda;
    else if (!sampaiKey || k <= sampaiKey) { if (r.jenis === "terima") terima += q; else pakai += q; if (r.pengembalian_ke) pengembalian += q; }
  }
  const stokAwalPeriode = awal + sebelum, closing = stokAwalPeriode + terima - pakai;
  return { pengembalian, stokAwal: stokAwalPeriode, penerimaan: terima, pengeluaran: pakai, closing, status: closing < 0 ? "DEFISIT" : "SURPLUS" };
}
