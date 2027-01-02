// SLA Pengisian HD (keputusan Joseph 2026-12-26): ketercapaian pengisian
// HD/H5/SRT per shift per cluster. Tabel Semua Unit dihapus 2027-01-01;
// klik unit membuka detail lengkap (OFA di frontend + endpoint detail di
// sini: master, pengisian SS6 62 hari, breakdown/service/RFU/uptime, dan
// backup fuel dari perbandingan pengisian + HM).
// beda dari SLA Unit (standar liter/HM boros/tidak). Lokasi unit di-upload
// Joseph tiap awal shift lewat card Upload (LOKASI HD); unit terisi dibaca
// otomatis dari ss6_transactions (input teman/APK + upload SS6). Estimasi
// mati dari kapasitas tangki 1.130 liter dan liter/HM antar pengisian full.
// Tabel lokasi dibuat otomatis dari kode; bila DDL ditolak izin, fallback
// settings SLA_HD_LOKASI supaya Nanas cukup deploy biasa, tanpa migrasi.
import { Router } from "express";
import { blockReceivingMode } from "./util.js";

export const SLAHD_CLUSTERS = ["Camar", "Falcon", "Elang", "Muray", "Rajawali", "Nuri"];
/** Template baru Joseph 2026-12-28: sheet RFU 6 lokasi ini + sheet BD. */
export const SLAHD_LOKASI6 = ["WORKSHOP HD", "WORKSHOP FMC", "PITSTOP SELATAN", "PITSTOP TENGAH", "PITSTOP UTARA", "RANGKONG"];
export const SLAHD_KAPASITAS = 1130;
const FALLBACK_KEY = "SLA_HD_LOKASI";

export const slahdToday = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
export const slahdNorm = (s) => String(s == null ? "" : s).toUpperCase().replace(/[\s\-_./]/g, "");
/** Mulai HD/H5/SRT saja (PC2000/dozer menyusul, keputusan Joseph). */
export const slahdIsUnit = (s) => /^(HD|H5|SRT)[0-9]/.test(slahdNorm(s));
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const r1 = (v) => Math.round(v * 10) / 10;
const addDays = (k, n) => { const d = new Date(k + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
/** Normalisasi defensif: data lama/kosong/rusak tidak boleh bikin .map
 *  meledak. Array lolos; objek lama {cluster:[unit]} / {unit:cluster} /
 *  {unit:{...}} diubah jadi baris; selain itu []. */
export function slahdArr(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === "object") {
    const out = [];
    for (const [k, val] of Object.entries(v)) {
      if (Array.isArray(val)) val.forEach((u) => out.push(typeof u === "object" && u ? { cluster: k, ...u } : { cluster: k, unit: u }));
      else if (val && typeof val === "object") out.push({ unit: k, ...val });
      else if (typeof val === "string") out.push({ unit: k, cluster: val });
    }
    return out;
  }
  return [];
}

/** Baris upload lokasi dibersihkan: cluster harus 6 nama resmi, unit
 *  HD/H5/SRT, satu unit satu cluster (baris terakhir menang). */
export function slahdClusterName(v) {
  const raw = String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, 40);
  if (!raw) return "";
  const known = SLAHD_CLUSTERS.find((c) => c.toUpperCase() === raw.toUpperCase());
  return known || raw.toLowerCase().replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
}
/** Pilih snapshot lokasi: yang dipakai = terbaru pada/sebelum tanggal+shift
 *  diminta; lokasiTerakhir = upload paling baru keseluruhan (bisa sesudah
 *  tanggal yang sedang dilihat, mis. upload pagi ini tanggal 27 sedangkan
 *  dashboard masih membuka 26 — dulu tampilannya cuma "belum diupload").
 *  Sumber tabel menang atas fallback settings untuk tanggal+shift sama. */
export function slahdPickSnapshot(snaps, tanggal, shift) {
  const key = (s) => s.tanggal + "|" + s.shift;
  const byKey = new Map();
  for (const s of snaps || []) {
    if (!s || !isDate(s.tanggal) || ![1, 2].includes(Number(s.shift))) continue;
    const cur = byKey.get(key(s));
    if (!cur || (s.source === "table" && cur.source !== "table"))
      byKey.set(key(s), { tanggal: s.tanggal, shift: Number(s.shift), rows: slahdArr(s.rows), source: s.source });
  }
  const all = [...byKey.values()].sort((a, b) => key(a).localeCompare(key(b)));
  const eligible = all.filter((s) => s.tanggal < tanggal || (s.tanggal === tanggal && s.shift <= Number(shift)));
  return { snap: eligible[eligible.length - 1] || null, latest: all[all.length - 1] || null };
}
export function slahdLokasi6Name(v) {
  const raw = String(v == null ? "" : v).trim().replace(/\s+/g, " ").toUpperCase();
  return SLAHD_LOKASI6.find((c) => c === raw) || "";
}
/** Status disimpan menempel di kolom cluster lama ("RFU:WORKSHOP HD" /
 *  "BD:Workshop HD") supaya tanpa migrasi; baris lama tanpa awalan = RFU. */
export function slahdEncodeRow(x) {
  const status = String(x && x.status || "RFU").toUpperCase() === "BD" ? "BD" : "RFU";
  const lokasi = status === "BD" ? String(x.lokasi || x.cluster || "").trim() : String(x.cluster || x.lokasi || "").trim();
  return { cluster: status + ":" + lokasi, unit: x.unit };
}
export function slahdDecodeRow(x) {
  const raw = String(x && x.cluster || "");
  const m = raw.match(/^(RFU|BD):(.*)$/);
  if (m) return { cluster: m[2], lokasi: m[2], unit: x.unit, status: m[1] };
  return { cluster: raw, lokasi: raw, unit: x && x.unit, status: String(x && x.status || "RFU").toUpperCase() === "BD" ? "BD" : "RFU" };
}
export function slahdCleanRows(raw) {
  const byUnit = new Map(), skipped = [], konflik = [];
  (Array.isArray(raw) ? raw : []).forEach((x, i) => {
    const status = String(x && (x.status || x.STATUS) || "RFU").trim().toUpperCase() === "BD" ? "BD" : "RFU";
    const cluster = status === "BD"
      ? String(x && (x.lokasi || x.LOKASI || x.cluster) || "").trim().replace(/\s+/g, " ").slice(0, 60)
      : (slahdLokasi6Name(x && (x.cluster || x.lokasi)) || slahdClusterName(x && (x.cluster || x.lokasi)));
    const unit = String(x && x.unit || "").trim().toUpperCase().replace(/\s+/g, "");
    if (status === "RFU" && !cluster) { skipped.push({ baris: i + 2, unit, alasan: "Nama sheet / CLUSTER wajib diisi (nama lokasi)" }); return; }
    if (!slahdIsUnit(unit)) { skipped.push({ baris: i + 2, unit, alasan: "UNIT harus HD/H5/SRT (tidak dikenal)" }); return; }
    const norm = slahdNorm(unit), prev = byUnit.get(norm);
    if (prev && prev.status !== status) {
      konflik.push({ baris: i + 2, unit, alasan: "Unit ada di RFU dan BD, dipakai BD (tidak dihitung SLA)" });
      byUnit.set(norm, { cluster: status === "BD" ? cluster : prev.cluster, lokasi: status === "BD" ? cluster : prev.lokasi, unit, status: "BD" });
      return;
    }
    byUnit.set(norm, { cluster, lokasi: cluster, unit, status });
  });
  return { rows: [...byUnit.values()], skipped, konflik };
}

/** Liter/HM + sisa estimasi satu unit dari riwayat pengisian (dianggap full
 *  tiap isi, catat HM): liter/HM = volume isi berikutnya / selisih HM
 *  (median 5 pasangan terakhir yang masuk akal). Sisa sekarang diestimasi
 *  dari kapasitas 1.130 dikurangi pemakaian sejak isi terakhir
 *  (HM per hari dari riwayat × hari berlalu × liter/HM). */
export function slahdEstimasi(txns, tanggal, shift) {
  const rows = [...slahdArr(txns)].sort((a, b) =>
    (a.tanggal + " " + (a.jam || "")).localeCompare(b.tanggal + " " + (b.jam || "")));
  const last = rows[rows.length - 1] || null;
  const lhmList = [], hmPerHariList = [];
  for (let i = 1; i < rows.length; i++) {
    const dHm = Number(rows[i].hm) - Number(rows[i - 1].hm);
    const vol = Number(rows[i].volume) || 0;
    const hari = (new Date(rows[i].tanggal + "T00:00:00Z") - new Date(rows[i - 1].tanggal + "T00:00:00Z")) / 86400000;
    if (dHm > 0 && dHm <= 500 && vol > 0) {
      const lhm = vol / dHm;
      if (lhm >= 0.5 && lhm <= 60) lhmList.push(lhm);
      if (hari > 0) hmPerHariList.push(dHm / hari);
    }
  }
  const literPerHm = median(lhmList.slice(-5));
  if (!last || literPerHm == null) return { last, literPerHm: null, sisa: null, sisaPersen: null, estimasiMatiHm: null, ketahananJam: null, habis: null };
  const hmPerHari = median(hmPerHariList.slice(-5)) || 20;
  // Tanpa jam: jarak dihitung tanggal + setengah hari per beda shift.
  const bedaShift = ([1, 2].includes(Number(shift)) && [1, 2].includes(Number(last.shift)))
    ? (Number(shift) - Number(last.shift)) * 0.5 : 0;
  const hariLalu = Math.max(0, (new Date(tanggal + "T00:00:00Z") - new Date(last.tanggal + "T00:00:00Z")) / 86400000 + bedaShift);
  const sisa = Math.max(0, Math.min(SLAHD_KAPASITAS, SLAHD_KAPASITAS - literPerHm * hmPerHari * hariLalu));
  const perJam = literPerHm * hmPerHari / 24;
  const ketahananJam = perJam > 0 ? Math.round(sisa / perJam) : null;
  // Perkiraan habis dari awal shift yang sedang dilihat (S1 06.00, S2 18.00 WITA).
  let habis = null;
  if (ketahananJam != null) {
    const base = new Date(tanggal + "T00:00:00Z").getTime() + (Number(shift) === 2 ? 18 : 6) * 3600e3;
    const t = new Date(base + ketahananJam * 3600e3);
    const jam = t.getUTCHours();
    habis = { tanggal: t.toISOString().slice(0, 10), shift: jam >= 6 && jam < 18 ? 1 : 2 };
  }
  return { last, literPerHm: r1(literPerHm), sisa: Math.round(sisa),
    sisaPersen: Math.round((sisa / SLAHD_KAPASITAS) * 100),
    estimasiMatiHm: Math.round(sisa / literPerHm), ketahananJam, habis };
}

/** Hitung dashboard satu tanggal+shift dari snapshot lokasi + transaksi SS6
 *  (60 hari terakhir untuk estimasi, 7 hari untuk grafik). */
export function slahdCompute({ assignments, txns, tanggal, shift }) {
  const decoded = slahdArr(assignments).map(slahdDecodeRow);
  const bdUnits = decoded.filter((a) => a.status === "BD")
    .map((a) => ({ cluster: a.cluster, lokasi: a.lokasi, unit: a.unit, norm: slahdNorm(a.unit), status: "BD" }));
  const units = decoded.filter((a) => a.status !== "BD")
    .map((a) => ({ cluster: a.cluster, lokasi: a.lokasi, unit: a.unit, norm: slahdNorm(a.unit), status: "RFU" }));
  const formatBaru = units.some((u) => SLAHD_LOKASI6.includes(String(u.cluster).toUpperCase()));
  const byNorm = new Map([...units, ...bdUnits].map((u) => [u.norm, u]));
  const hist = new Map();   // norm -> [txn]
  const filledShift = new Set();
  const filledDay = new Map();   // tanggal -> Set(norm)
  for (const t of slahdArr(txns)) {
    const norm = slahdNorm(t.unit_raw);
    if (!byNorm.has(norm) || !(Number(t.volume) > 0)) continue;
    if (!hist.has(norm)) hist.set(norm, []);
    hist.get(norm).push(t);
    if (!filledDay.has(t.tanggal)) filledDay.set(t.tanggal, new Set());
    filledDay.get(t.tanggal).add(norm);
    if (t.tanggal === tanggal && String(t.shift) === String(shift)) filledShift.add(norm);
  }
  const urut = formatBaru ? SLAHD_LOKASI6 : SLAHD_CLUSTERS;
  const clusterNames = (formatBaru ? [...SLAHD_LOKASI6] : [...new Set(units.map((u) => u.cluster))]).sort((a, b) => {
    const ia = urut.indexOf(String(a).toUpperCase()), ib = urut.indexOf(String(b).toUpperCase());
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const clusters = clusterNames.map((nama) => {
    const list = units.filter((u) => u.cluster === nama);
    const sudah = list.filter((u) => filledShift.has(u.norm));
    const belum = list.filter((u) => !filledShift.has(u.norm));
    return { nama, total: list.length, sudah: sudah.length, belum: belum.length,
      persen: list.length ? Math.round((sudah.length / list.length) * 100) : 0,
      belumUnits: belum.map((u) => u.unit).sort() };
  });
  const total = units.length, sudah = filledShift.size, belum = total - sudah;
  const grafik = [];
  for (let i = 6; i >= 0; i--) {
    const tgl = addDays(tanggal, -i);
    const n = (filledDay.get(tgl) || new Set()).size;
    grafik.push({ tanggal: tgl, terisi: n, persen: total ? Math.round((n / total) * 100) : 0 });
  }
  const detail = (u) => {
    const e = slahdEstimasi(hist.get(u.norm) || [], tanggal, shift);
    return { unit: u.unit, cluster: u.cluster, lokasi: u.lokasi || u.cluster, statusUnit: u.status,
      terakhirIsi: e.last ? { tanggal: e.last.tanggal, shift: e.last.shift, liter: Math.round(Number(e.last.volume) || 0) } : null,
      literPerHm: e.literPerHm, sisa: e.sisa, sisaPersen: e.sisaPersen,
      estimasiMatiHm: e.estimasiMatiHm, ketahananJam: e.ketahananJam, habis: e.habis,
      status: e.sisaPersen == null ? "CEK DATA" : e.sisaPersen < 20 ? "KRITIS" : e.sisaPersen <= 40 ? "WASPADA" : "AMAN" };
  };
  const urutKritis = (a, b) => (a.sisaPersen == null ? 999 : a.sisaPersen) - (b.sisaPersen == null ? 999 : b.sisaPersen)
    || a.unit.localeCompare(b.unit);
  const kritis = units.filter((u) => !filledShift.has(u.norm)).map(detail).sort(urutKritis);
  const lokasiDetail = clusters.map((c) => ({ ...c,
    belumDetail: kritis.filter((k) => k.cluster === c.nama) }));
  const bd = bdUnits.map(detail).sort((a, b) => a.unit.localeCompare(b.unit));
  return { tanggal, shift: Number(shift), kapasitas: SLAHD_KAPASITAS, formatBaru,
    total, sudah, belum, bdTotal: bd.length,
    persenTidakIsi: total ? Math.round((belum / total) * 100) : 0,
    persenTerisi: total ? Math.round((sudah / total) * 100) : 0,
    unitKritis: kritis.filter((k) => k.status === "KRITIS").length,
    clusters, lokasiDetail, bd, grafik, kritis: kritis.slice(0, 30) };
}

const bdStatus = (x) => {
  const t = String(x && (x.status_text || x.statusText) || "").toUpperCase();
  const n = Number(x && x.status);
  if (/CANCEL/.test(t) || n === 4) return "CANCEL";
  if (/RFU/.test(t) || n === 1 || n === 3) return "RFU";
  if (/REJECT/.test(t) || n === 5) return "BD";
  return "BD";
};
const bdTime = (x) => String(x && (x.rfu_date || x.breakdown_date || x.start_date || x.tanggal || x.created_at) || "");
const isService = (x) => /SERVICE|\bSCHEDULED?\b|PREVENTIVE|\bPM\b|PERIODIC/i.test(
  [x && x.category, x && x.problem_report, x && x.wo, x && x.status_text].filter(Boolean).join(" "));

/** Semua unit: master aktif + unit yang hanya ada di SS6/snapshot/breakdown.
 *  Breakdown 62 hari dipakai untuk service, RFU terakhir, BD kini, downtime
 *  dan uptime estimasi. Tanpa tabel breakdown, uptime null (tidak dikarang)
 *  dan RFU/BD jatuh ke snapshot upload terakhir. */
export function slahdSemuaUnit({ units, txns, assignments, breakdown, tanggal, shift, sumberBreakdown = null }) {
  const byNorm = new Map();
  const ensure = (unit, extra = {}) => {
    const norm = slahdNorm(unit); if (!norm) return null;
    if (!byNorm.has(norm)) byNorm.set(norm, { unit: String(unit).trim(), norm, jenis: "-", tipe: "-", owner: "-",
      kategori: "-", master: false, terisiShift: false, transaksi62: 0, liter62: 0, terakhirIsi: null,
      status: "-", lokasi: "-", rfuTerakhir: null, bdTerakhir: null, serviceTerakhir: null,
      breakdown62: 0, service62: 0, downtimeJam62: 0, uptime62: null });
    return Object.assign(byNorm.get(norm), extra);
  };
  for (const u of slahdArr(units)) ensure(u.kode_standar || u.unit, { jenis: u.jenis || "-", tipe: u.tipe || "-",
    owner: u.owner || "-", kategori: u.kategori2 || u.kategori1 || "-", master: true });
  for (const a0 of slahdArr(assignments)) {
    const a = slahdDecodeRow(a0), u = ensure(a.unit); if (!u) continue;
    u.status = a.status === "BD" ? "BD" : "RFU"; u.lokasi = a.lokasi || a.cluster || "-";
  }
  for (const t of slahdArr(txns)) {
    if (!(Number(t.volume) > 0)) continue;
    const u = ensure(t.unit_raw); if (!u) continue;
    u.transaksi62++; u.liter62 += Number(t.volume) || 0;
    if (t.tanggal === tanggal && String(t.shift) === String(shift)) u.terisiShift = true;
    const key = t.tanggal + " " + (t.jam || "");
    if (!u.terakhirIsi || key > u.terakhirIsi.key)
      u.terakhirIsi = { key, tanggal: t.tanggal, shift: t.shift, liter: Math.round(Number(t.volume) || 0) };
  }
  const bdRows = slahdArr(breakdown).filter((x) => x && (x.cn || x.unit || x.unit_code || x.kode_unit));
  const latestBd = new Map();
  for (const x of bdRows) {
    const u = ensure(x.cn || x.unit || x.unit_code || x.kode_unit,
      { tipe: x.model || undefined }); if (!u) continue;
    if (u.tipe === "-" && x.model) u.tipe = x.model;
    u.breakdown62++;
    u.downtimeJam62 += Math.max(0, Number(x.downtime) || 0);
    if (isService(x)) { u.service62++;
      if (!u.serviceTerakhir || bdTime(x) > u.serviceTerakhir) u.serviceTerakhir = bdTime(x) || null; }
    if (x.rfu_date && (!u.rfuTerakhir || String(x.rfu_date) > u.rfuTerakhir)) u.rfuTerakhir = String(x.rfu_date);
    if (x.breakdown_date && (!u.bdTerakhir || String(x.breakdown_date) > u.bdTerakhir)) u.bdTerakhir = String(x.breakdown_date);
    const prev = latestBd.get(u.norm);
    if (!prev || bdTime(x) >= bdTime(prev)) latestBd.set(u.norm, x);
  }
  for (const [norm, x] of latestBd) {
    const u = byNorm.get(norm); if (!u) continue;
    const st = bdStatus(x);
    if (st !== "CANCEL") u.status = st;
    if (x.lokasi) u.lokasi = x.lokasi;
  }
  const list = [...byNorm.values()].map((u) => {
    const { key, ...terakhirIsi } = u.terakhirIsi || {};
    return { ...u, liter62: Math.round(u.liter62), downtimeJam62: r1(u.downtimeJam62),
      uptime62: sumberBreakdown ? Math.max(0, Math.min(100, r1(100 - (u.downtimeJam62 / (62 * 24)) * 100))) : null,
      terakhirIsi: u.terakhirIsi ? terakhirIsi : null };
  }).sort((a, b) => a.unit.localeCompare(b.unit, undefined, { numeric: true }));
  return { periode62: { dari: addDays(tanggal, -62), sampai: tanggal }, sumberBreakdown,
    ringkas: { total: list.length, master: list.filter((u) => u.master).length,
      adaSs6: list.filter((u) => u.transaksi62 > 0).length,
      terisiShift: list.filter((u) => u.terisiShift).length,
      rfu: list.filter((u) => u.status === "RFU").length,
      bd: list.filter((u) => u.status === "BD").length,
      service62: list.reduce((a, u) => a + u.service62, 0),
      breakdown62: bdRows.length,
      unitBreakdown62: new Set(bdRows.map((x) => slahdNorm(x.cn || x.unit || x.unit_code || x.kode_unit))).size },
    units: list };
}


/** Detail satu unit saat diklik: master (kode/alias), snapshot RFU/BD,
 *  pengisian SS6 62 hari, breakdown/service/RFU/uptime 62 hari, dan
 *  backup fuel bila OFA tidak mengirim fuel: estimasi sisa dari
 *  perbandingan pengisian SS6 + HM seperti sebelumnya (kapasitas
 *  1.130 L, liter/HM antar pengisian). Fuel OFA sendiri dibaca frontend
 *  dari /api/ofa/unit, tidak diduplikasi di sini. */
export function slahdDetailUnit({ unit, master = null, aliases = [], txns = [], assignments = [], breakdown = [], tanggal, shift, sumberBreakdown = null }) {
  const codes = new Set([slahdNorm(unit)]);
  if (master && master.kode_standar) codes.add(slahdNorm(master.kode_standar));
  for (const a of slahdArr(aliases)) codes.add(slahdNorm(a && a.alias || a));
  codes.delete("");
  const cocok = (v) => codes.has(slahdNorm(v));
  const isi = slahdArr(txns).filter((t) => cocok(t.unit_raw) && Number(t.volume) > 0)
    .sort((a, b) => (a.tanggal + " " + (a.jam || "")).localeCompare(b.tanggal + " " + (b.jam || "")));
  const est = slahdEstimasi(isi, tanggal, shift);
  const snapRow = slahdArr(assignments).map(slahdDecodeRow).find((a) => cocok(a.unit)) || null;
  const bd = slahdArr(breakdown).filter((x) => x && cocok(x.cn || x.unit || x.unit_code || x.kode_unit))
    .sort((a, b) => bdTime(b).localeCompare(bdTime(a)));
  const downtime = bd.reduce((a, x) => a + Math.max(0, Number(x.downtime) || 0), 0);
  const terbaru = (f) => bd.map((x) => x[f]).filter(Boolean).map(String).sort().pop() || null;
  const service = bd.filter(isService);
  return {
    unit: (master && master.kode_standar) || String(unit || "").trim().toUpperCase(),
    diminta: String(unit || "").trim().toUpperCase(),
    master: master ? { kode: master.kode_standar, jenis: master.jenis || "-", tipe: master.tipe || "-",
      owner: master.owner || "-", kategori: master.kategori2 || master.kategori1 || "-",
      aktif: master.aktif !== false } : null,
    alias: slahdArr(aliases).map((a) => String(a && a.alias || a)).filter(Boolean),
    snapshot: snapRow ? { status: snapRow.status, lokasi: snapRow.lokasi || snapRow.cluster || "-" } : null,
    fuelBackup: { sumber: "perbandingan pengisian SS6 + HM", kapasitas: SLAHD_KAPASITAS,
      sisa: est.sisa, sisaPersen: est.sisaPersen, literPerHm: est.literPerHm,
      hmTerakhir: est.last && est.last.hm != null ? Number(est.last.hm) : null,
      ketahananJam: est.ketahananJam, habis: est.habis,
      status: est.sisaPersen == null ? "CEK DATA" : est.sisaPersen < 20 ? "KRITIS" : est.sisaPersen <= 40 ? "WASPADA" : "AMAN" },
    pengisian: { transaksi62: isi.length,
      liter62: Math.round(isi.reduce((a, t) => a + (Number(t.volume) || 0), 0)),
      terisiShift: isi.some((t) => t.tanggal === tanggal && String(t.shift) === String(shift)),
      terakhir: isi.slice().reverse().map((t) => ({ tanggal: t.tanggal, shift: t.shift,
        jam: t.jam || null, liter: Math.round(Number(t.volume) || 0),
        hm: t.hm == null ? null : Number(t.hm), ft: t.ft || null, lokasi: t.lokasi || null })) },
    breakdown: { sumber: sumberBreakdown, kejadian62: bd.length, service62: service.length,
      downtimeJam62: r1(downtime),
      uptime62: sumberBreakdown ? Math.max(0, Math.min(100, r1(100 - (downtime / (62 * 24)) * 100))) : null,
      rfuTerakhir: terbaru("rfu_date"), bdTerakhir: terbaru("breakdown_date"),
      serviceTerakhir: service.map((x) => bdTime(x)).filter(Boolean).sort().pop() || null,
      statusTerakhir: bd.length ? bdStatus(bd[0]) : null,
      lokasiTerakhir: (bd.find((x) => x.lokasi) || {}).lokasi || null,
      riwayat: bd.map((x) => ({ kategori: x.category || "-", problem: x.problem_report || "-",
        status: bdStatus(x), statusText: x.status_text || null, lokasi: x.lokasi || "-",
        breakdown: x.breakdown_date || null, rfu: x.rfu_date || null,
        downtimeJam: Math.max(0, Number(x.downtime) || 0), service: isService(x) })) },
  };
}

const identOk = (s) => /^[a-z_][a-z0-9_]*$/i.test(String(s || ""));
/** Baca tabel breakdown hasil tarik portal bila sudah dibuat agent sync.
 *  Nama/kolom dicocokkan defensif; belum ada tabel = rows kosong. */
async function breakdownDariDb(pool, tanggal) {
  try {
    const cols = (await pool.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema='public' AND (table_name ILIKE '%breakdown%' OR table_name ILIKE '%service_unit%')
        ORDER BY table_name, ordinal_position`)).rows;
    const tables = new Map();
    for (const c of cols) { if (!tables.has(c.table_name)) tables.set(c.table_name, []); tables.get(c.table_name).push(c.column_name); }
    for (const [table, names] of tables) {
      if (!identOk(table)) continue;
      const has = (...xs) => xs.find((x) => names.includes(x));
      const unitCol = has("cn", "unit", "unit_code", "kode_unit", "equipment");
      const dateCol = has("breakdown_date", "start_date", "tanggal", "created_at", "rfu_date");
      const jsonCol = has("data", "payload", "raw", "detail");
      if (!unitCol && !jsonCol) continue;
      const pick = (alias, ...xs) => { const c = has(...xs); return c && identOk(c) ? `"${c}" AS ${alias}` : `NULL AS ${alias}`; };
      const where = dateCol && identOk(dateCol)
        ? `WHERE "${dateCol}"::date BETWEEN $1::date AND $2::date` : "";
      const rows = (await pool.query(
        `SELECT ${pick("cn", "cn", "unit", "unit_code", "kode_unit", "equipment")},
                ${pick("model", "model", "tipe", "type")}, ${pick("category", "category", "kategori")},
                ${pick("problem_report", "problem_report", "problem", "damage")},
                ${pick("wo", "wo", "work_order")}, ${pick("status", "status")},
                ${pick("status_text", "status_text", "status_bd")},
                ${pick("breakdown_date", "breakdown_date", "start_date", "tanggal", "created_at")},
                ${pick("rfu_date", "rfu_date", "finish_date", "finished_at")},
                ${pick("downtime", "downtime", "downtime_jam", "duration")},
                ${pick("lokasi", "lokasi", "location")}
                ${jsonCol && identOk(jsonCol) ? `, "${jsonCol}" AS _json` : ""}
           FROM "${table}" ${where} LIMIT 50000`,
        where ? [addDays(tanggal, -62), tanggal] : [])).rows;
      const unpacked = rows.map((x) => x._json && typeof x._json === "object" ? { ...x._json, ...x } : x);
      return { rows: unpacked, sumber: unpacked.length ? table : null };
    }
  } catch (e) { console.error("sla_hd breakdown degrade:", e.message); }
  return { rows: [], sumber: null };
}

export function slaHdRouter({ pool, auth, wrap }) {
  const r = Router();
  let tableOk = null;
  async function ensure() {
    if (tableOk !== null) return tableOk;
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS sla_hd_lokasi (
        tanggal date NOT NULL, shift int NOT NULL, cluster text NOT NULL,
        unit text NOT NULL, unit_norm text NOT NULL,
        updated_by text, updated_at timestamptz DEFAULT now(),
        PRIMARY KEY (tanggal, shift, unit_norm))`);
      tableOk = true;
    } catch (e) {
      console.error("sla_hd ensure (fallback settings):", e.message);
      tableOk = false;
    }
    return tableOk;
  }
  /** Snapshot lokasi dari tabel DAN fallback settings digabung: upload yang
   *  tersimpan di fallback (DDL pernah ditolak) tetap tampil walau tabel
   *  kemudian bisa dibuat, dan sebaliknya. */
  async function snapshots(tanggal, shift) {
    const snaps = [];
    if (await ensure()) {
      try {
        const heads = (await pool.query(
          `SELECT to_char(tanggal,'YYYY-MM-DD') tanggal, shift FROM (
             (SELECT tanggal, shift FROM sla_hd_lokasi
               WHERE tanggal < $1 OR (tanggal = $1 AND shift <= $2)
               ORDER BY tanggal DESC, shift DESC LIMIT 1)
             UNION
             (SELECT tanggal, shift FROM sla_hd_lokasi
               ORDER BY tanggal DESC, shift DESC LIMIT 1)
           ) h`, [tanggal, shift])).rows;
        for (const head of heads) {
          const rows = (await pool.query(
            "SELECT cluster, unit FROM sla_hd_lokasi WHERE tanggal=$1 AND shift=$2 ORDER BY cluster, unit",
            [head.tanggal, head.shift])).rows;
          snaps.push({ tanggal: head.tanggal, shift: head.shift, rows, source: "table" });
        }
      } catch (e) { console.error("sla_hd snapshot tabel gagal, fallback:", e.message); tableOk = false; }
    }
    try {
      const row = (await pool.query("SELECT value FROM settings WHERE key=$1", [FALLBACK_KEY])).rows[0];
      const saved = row && row.value && typeof row.value === "object" ? row.value : {};
      for (const [k, rows] of Object.entries(saved)) {
        const [t, sh] = k.split("|");
        snaps.push({ tanggal: t, shift: Number(sh), rows: slahdArr(rows), source: "settings" });
      }
    } catch (e) { console.error("sla_hd snapshot settings gagal:", e.message); }
    return slahdPickSnapshot(snaps, tanggal, shift);
  }
  async function saveSnapshot(tanggal, shift, rows, oleh) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('sla_hd_lokasi'))");
      if (await ensure()) {
        await client.query("DELETE FROM sla_hd_lokasi WHERE tanggal=$1 AND shift=$2", [tanggal, shift]);
        for (const x0 of rows) { const x = slahdEncodeRow(x0); await client.query(
          `INSERT INTO sla_hd_lokasi (tanggal,shift,cluster,unit,unit_norm,updated_by)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tanggal,shift,unit_norm)
           DO UPDATE SET cluster=EXCLUDED.cluster, unit=EXCLUDED.unit, updated_by=EXCLUDED.updated_by, updated_at=now()`,
          [tanggal, shift, x.cluster, x.unit, slahdNorm(x.unit), oleh]); }
      } else {
        const row = (await client.query("SELECT value FROM settings WHERE key=$1", [FALLBACK_KEY])).rows[0];
        const snaps = row && row.value && typeof row.value === "object" ? row.value : {};
        snaps[tanggal + "|" + shift] = rows.map(slahdEncodeRow);
        await client.query(
          "INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
          [FALLBACK_KEY, JSON.stringify(snaps)]);
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { client.release(); }
  }

  r.get("/", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const tanggal = isDate(req.query.tanggal) ? req.query.tanggal : slahdToday();
    const shift = String(req.query.shift) === "2" ? 2 : 1;
    const { snap, latest } = await snapshots(tanggal, shift);
    let txns = [];
    try {
      txns = (await pool.query(
        `SELECT unit_raw, to_char(tanggal,'YYYY-MM-DD') tanggal, shift,
                to_char(jam,'HH24:MI:SS') jam, volume::float volume, hm::float hm
           FROM ss6_transactions
          WHERE coalesce(volume,0) > 0 AND tanggal BETWEEN $1 AND $2
          ORDER BY tanggal, jam, transaction_id`, [addDays(tanggal, -62), tanggal])).rows;
    } catch (e) { console.error("sla_hd txns degrade:", e.message); }
    res.json({ ...slahdCompute({ assignments: snap ? snap.rows : [], txns, tanggal, shift }),
      lokasi: snap ? { tanggal: snap.tanggal, shift: snap.shift, unit: snap.rows.length } : null,
      lokasiTerakhir: latest ? { tanggal: latest.tanggal, shift: latest.shift, unit: latest.rows.length } : null,
      clustersNama: SLAHD_CLUSTERS, lokasiNama: SLAHD_LOKASI6 });
  }));


  /** Detail lengkap satu unit (klik unit di dashboard): master + alias,
   *  pengisian SS6 62 hari, breakdown/service/RFU/uptime, backup fuel
   *  perbandingan + HM. Fuel/fleet/lokasi live OFA dibaca frontend dari
   *  /api/ofa/unit lalu digabung di modal detail. */
  r.get("/detail", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const unit = String(req.query.unit || "").trim().toUpperCase().slice(0, 40);
    if (!unit) return bad(res, "Unit wajib diisi.");
    const tanggal = isDate(req.query.tanggal) ? req.query.tanggal : slahdToday();
    const shift = String(req.query.shift) === "2" ? 2 : 1;
    const normSql = (col) => `regexp_replace(upper(${col}), '[\\s\\-_./]', '', 'g')`;
    let master = null, aliases = [];
    try {
      master = (await pool.query(
        `SELECT u.id, u.kode_standar, u.jenis, u.owner, u.tipe, u.kategori1, u.kategori2, u.aktif
           FROM units u WHERE ${normSql("u.kode_standar")} = $1
              OR u.id IN (SELECT unit_id FROM unit_aliases WHERE ${normSql("alias")} = $1)
          ORDER BY u.aktif DESC LIMIT 1`, [slahdNorm(unit)])).rows[0] || null;
      if (master) aliases = (await pool.query(
        "SELECT alias FROM unit_aliases WHERE unit_id=$1 ORDER BY alias", [master.id])).rows;
    } catch (e) { console.error("sla_hd detail master degrade:", e.message); }
    const codes = [...new Set([slahdNorm(unit),
      ...(master ? [slahdNorm(master.kode_standar)] : []),
      ...aliases.map((a) => slahdNorm(a.alias))])].filter(Boolean);
    let txns = [];
    try {
      txns = (await pool.query(
        `SELECT unit_raw, to_char(tanggal,'YYYY-MM-DD') tanggal, shift,
                to_char(jam,'HH24:MI:SS') jam, volume::float volume, hm::float hm,
                gas_station AS ft, lokasi
           FROM ss6_transactions
          WHERE coalesce(volume,0) > 0 AND tanggal BETWEEN $1 AND $2
            AND ${normSql("unit_raw")} = ANY($3)
          ORDER BY tanggal, jam, transaction_id`,
        [addDays(tanggal, -62), tanggal, codes])).rows;
    } catch (e) { console.error("sla_hd detail txns degrade:", e.message); }
    const { snap, latest } = await snapshots(tanggal, shift);
    const bdDb = await breakdownDariDb(pool, tanggal);
    res.json(slahdDetailUnit({ unit, master, aliases, txns,
      assignments: latest ? latest.rows : (snap ? snap.rows : []),
      breakdown: bdDb.rows, tanggal, shift, sumberBreakdown: bdDb.sumber }));
  }));

  /** Upload lokasi dari card Upload: baris TANGGAL/SHIFT/CLUSTER/UNIT,
   *  satu file boleh beberapa tanggal+shift; tiap kelompok mengganti
   *  snapshot tanggal+shift itu (daftar lengkap awal shift). */
  r.post("/lokasi", auth("ADMIN", "SCM", "GL"), wrap(async (req, res) => {
    const raw = Array.isArray((req.body || {}).rows) ? req.body.rows : [];
    const bodyTanggal = String((req.body || {}).tanggal || "").slice(0, 10);
    const bodyShift = Number((req.body || {}).shift);
    if (!raw.length) return bad(res, "Tidak ada baris lokasi HD yang bisa diupload.");
    if (raw.length > 3000) return bad(res, "Maksimal 3.000 baris per upload lokasi HD.");
    const groups = new Map(), errors = [];
    raw.forEach((x, i) => {
      const tanggal = String(x && (x.tanggal || x.TANGGAL) || bodyTanggal || "").slice(0, 10);
      const shiftRaw = String(x && (x.shift != null ? x.shift : x.SHIFT) == null ? "" : (x.shift != null ? x.shift : x.SHIFT)).trim();
      const shift = /^[12]$/.test(shiftRaw) ? Number(shiftRaw) : (/shift\s*([12])/i.test(shiftRaw) ? Number(shiftRaw.match(/shift\s*([12])/i)[1]) : bodyShift);
      if (!isDate(tanggal) || ![1, 2].includes(shift)) {
        errors.push({ baris: i + 2, unit: String(x && (x.unit || x.UNIT) || ""), alasan: "TANGGAL/SHIFT tidak valid" });
        return;
      }
      const k = tanggal + "|" + shift;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ cluster: x.cluster || x.CLUSTER, lokasi: x.lokasi || x.LOKASI, status: x.status || x.STATUS, unit: x.unit || x.UNIT });
    });
    let saved = 0;
    for (const [k, rows] of groups) {
      const [tanggal, shift] = k.split("|");
      const clean = slahdCleanRows(rows);
      errors.push(...clean.skipped, ...(clean.konflik || []));
      if (!clean.rows.length) continue;
      await saveSnapshot(tanggal, Number(shift), clean.rows, req.user.nama);
      saved += clean.rows.length;
    }
    if (!saved) return bad(res, "Tidak ada baris lokasi HD yang valid. " +
      (errors[0] ? `Baris ${errors[0].baris}: ${errors[0].alasan}` : ""));
    res.json({ saved, errors });
  }));
  return r;
}
