// Voucher BIB (iServe Fuel Transaction) vs SAP & SS6.
// Tarik export Excel iServe dari server, simpan ke tabel iserve_voucher
// (db/041; tarik ulang timpa per nomor), buka menu baca database. Cocokkan
// per voucher: unit sama + liter sama + tanggal SAP/SS6 di jendela H-7..H+7 dari
// tanggal voucher (SAP/SS6 bisa masuk sebelum voucher telat diinput, atau sesudah
// voucher sampai 7 hari). Akses ADMIN/SCM/GL General.
import { Router } from "express";
import zlib from "node:zlib";
import { Bad, isDate, makassarToday } from "./util.js";

const BASE = process.env.ISERVE_EXPORT_URL || "https://iserve.borneo-indobara.com/api/file/image/excel/";
const S = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const hariMs = 86400e3;
export const tambahHari = (tgl, n) => new Date(Date.parse(tgl + "T00:00:00Z") + n * hariMs).toISOString().slice(0, 10);
export const selisihHari = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / hariMs);

// ---------- parser XLSX minimal (zip + sharedStrings + sheet1), tanpa dependency ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Bad("File export iServe bukan XLSX valid.");
  const total = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16); const out = {};
  for (let i = 0; i < total; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const nama = buf.toString("utf8", p + 46, p + 46 + nlen);
    const lokal = buf.readUInt32LE(p + 42);
    const lnlen = buf.readUInt16LE(lokal + 26), lelen = buf.readUInt16LE(lokal + 28);
    const data = buf.subarray(lokal + 30 + lnlen + lelen, lokal + 30 + lnlen + lelen + csize);
    out[nama] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    p += 46 + nlen + elen + clen;
  }
  return out;
}
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
export function parseXlsx(buf) {
  const f = unzip(buf);
  const ss = [];
  if (f["xl/sharedStrings.xml"]) for (const m of f["xl/sharedStrings.xml"].toString("utf8").matchAll(/<si>([\s\S]*?)<\/si>/g))
    ss.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unesc(x[1])).join(""));
  const sheetNama = Object.keys(f).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
  if (!sheetNama) throw new Bad("Sheet export iServe tidak ditemukan.");
  const rows = [];
  for (const rm of f[sheetNama].toString("utf8").matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = {};
    for (const cm of rm[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, col, attr, isi = ""] = cm;
      const v = (isi.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const inline = [...isi.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unesc(x[1])).join("");
      row[col] = /t="s"/.test(attr) ? ss[Number(v)] ?? "" : inline || (v === undefined ? "" : unesc(v));
    }
    rows.push(row);
  }
  if (!rows.length) return [];
  const kolom = {};
  for (const [col, nama] of Object.entries(rows[0])) kolom[S(nama).toLowerCase()] = col;
  const ambil = (row, nama) => row[kolom[nama]] ?? "";
  return rows.slice(1).map((row) => {
    const serial = Number(ambil(row, "tanggal"));
    const tgl = serial > 20000 ? new Date(Math.round((serial - 25569) * hariMs)).toISOString() : "";
    return {
      nomor: S(ambil(row, "nomor"), 60), tanggal: tgl.slice(0, 10), jam: tgl.slice(11, 16),
      station: S(ambil(row, "fuel station"), 60), fuelType: S(ambil(row, "fuel type"), 40), tipe: S(ambil(row, "tipe"), 40),
      liter: Number(ambil(row, "liter")) || 0, harga: Number(ambil(row, "harga")) || 0, nominal: Number(ambil(row, "nominal")) || 0,
      noLambung: S(ambil(row, "no lambung"), 60), namaUnit: S(ambil(row, "nama unit"), 60),
      odometer: Number(ambil(row, "odometer pengisian")) || null,
      picSpbu: S(ambil(row, "pic spbu"), 80), picBib: S(ambil(row, "pic bib"), 80),
      keterangan: S(ambil(row, "keterangan"), 120), manager: S(ambil(row, "manager"), 40), jenisUnit: S(ambil(row, "jenis unit"), 40),
    };
  }).filter((x) => x.nomor && x.tanggal);
}

// ---------- pencocokan unit ----------
// Pisah huruf-angka (BMEX5316 -> BMEX 5316, E0001ASI -> E 0001 ASI, FS0002 -> FS 0002)
// dan buang keterangan kapasitas (HBSM FT-30 Volume 6000 L -> HBSM FT 30).
const token = (s) => String(s || "").toUpperCase().replace(/VOLUME\s*\d+\s*L/g, " ")
  .replace(/([A-Z])(\d)/g, "$1 $2").replace(/(\d)([A-Z])/g, "$1 $2").split(/[^A-Z0-9]+/).filter(Boolean);
// Nama voucher yang beda total dari kode SAP/SS6 (alias master BIB-JERIGEN).
const ALIAS_VOUCHER = { "RIG DRILLING": ["BIB-JERIGEN", "DRILL-RING-JACR", "DRL-JACRO-BIB"] };
export function skorUnit(voucherUnits, kandidat) {
  const kt = token(kandidat), kGabung = kt.join("");
  const kAngka = [...kt].reverse().find((t) => /^\d+$/.test(t));
  let best = 0;
  for (const vu of voucherUnits) {
    if ((ALIAS_VOUCHER[String(vu || "").toUpperCase().trim()] || []).includes(String(kandidat || "").toUpperCase().trim())) { best = Math.max(best, 95); continue; }
    const vt = token(vu); if (!vt.length) continue;
    if (vt.join("") === kGabung) { best = Math.max(best, 100); continue; }
    const vAngka = [...vt].reverse().find((t) => /^\d+$/.test(t));
    if (!vAngka || !kAngka) continue;
    const huruf = (arr) => new Set(arr.filter((t) => /[A-Z]/.test(t) && !["BIB", "LV"].includes(t)));
    const vh = huruf(vt), kh = huruf(kt);
    const sama = [...vh].some((t) => kh.has(t));
    if (Number(vAngka) === Number(kAngka)) best = Math.max(best, sama ? 85 : 55);
    // Kode SAP/SS6 kadang nomor voucher +1000 (SRA 0005 -> LV-SRA-1005, HBS LV 0025 -> LV-BIB-HBS-1025).
    else if (sama && Number(kAngka) === Number(vAngka) + 1000) best = Math.max(best, 85);
  }
  return best;
}
// Satu kandidat hanya boleh dipakai satu voucher. Urut skor tertinggi, H+ terkecil.
// Cepat: kandidat diindeks per liter (toleransi 0,01 = bucket sen k-1..k+1) dan
// token/tanggal dihitung sekali. Hasil sama dengan cek semua pasangan, tanpa
// 588 x 43 ribu putaran yang bikin loading puluhan detik.
// Alias master: nama voucher iServe (mis. "RKN 0001") -> kode standar Master Unit
// (LV-BIB-RKN-001). Tanpa ini unit yang baru ditambah di Master tidak terbaca di
// Stock BIB: voucher tampil nama iServe saja dan matching tidak kenal kode master.
export const kunciAlias = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export function petaAlias(rows) {
  const peta = new Map(), bentrok = new Set();
  for (const r of rows || []) {
    const kode = String(r.kode_standar || r.kode || "").trim(); if (!kode) continue;
    for (const nama of [r.alias, kode]) {
      const k = kunciAlias(nama); if (!k) continue;
      if (peta.has(k) && peta.get(k) !== kode) bentrok.add(k); else peta.set(k, kode);
    }
  }
  for (const k of bentrok) peta.delete(k); // kunci ambigu jangan ditebak
  return peta;
}
export function unitMasterVoucher(v, peta) {
  for (const nama of [v && v.noLambung, v && v.namaUnit]) {
    const kode = peta.get(kunciAlias(nama)); if (kode) return kode;
  }
  return "";
}
const infoUnit = (s) => { const t = token(s); return { mentah: String(s || "").toUpperCase().trim(), t, gabung: t.join(""),
  angka: [...t].reverse().find((x) => /^\d+$/.test(x)),
  huruf: new Set(t.filter((x) => /[A-Z]/.test(x) && !["BIB", "LV"].includes(x))) }; };
const tglMs = (t) => Date.parse(t + "T00:00:00Z");
function skorCepat(vUnits, c) {
  let best = 0;
  for (const vu of vUnits) {
    if ((ALIAS_VOUCHER[vu.mentah] || []).includes(c.mentah)) { best = Math.max(best, 95); continue; }
    if (!vu.t.length) continue;
    if (vu.gabung === c.gabung) { best = Math.max(best, 100); continue; }
    if (!vu.angka || !c.angka) continue;
    const sama = [...vu.huruf].some((t) => c.huruf.has(t));
    if (Number(vu.angka) === Number(c.angka)) best = Math.max(best, sama ? 85 : 55);
    else if (sama && Number(c.angka) === Number(vu.angka) + 1000) best = Math.max(best, 85);
  }
  return best;
}
export function cocokkan(vouchers, kandidat) {
  const cacheUnit = new Map();
  const infoCache = (u) => { if (!cacheUnit.has(u)) cacheUnit.set(u, infoUnit(u)); return cacheUnit.get(u); };
  const cInfo = kandidat.map((c) => ({ ...infoCache(c.unit), ms: tglMs(c.tanggal) }));
  const vInfo = vouchers.map((v) => ({ ms: tglMs(v.tanggal), units: [infoCache(v.noLambung), infoCache(v.namaUnit), infoCache(v.unitMaster || "")] }));
  const perLiter = new Map();
  kandidat.forEach((c, ci) => { const k = Math.round(c.liter * 100); if (!perLiter.has(k)) perLiter.set(k, []); perLiter.get(k).push(ci); });
  const pasangan = [];
  vouchers.forEach((v, vi) => {
    const k = Math.round(v.liter * 100);
    const calon = [...(perLiter.get(k - 1) || []), ...(perLiter.get(k) || []), ...(perLiter.get(k + 1) || [])].sort((a, b) => a - b);
    for (const ci of calon) {
      const c = kandidat[ci];
      const h = Math.round((cInfo[ci].ms - vInfo[vi].ms) / hariMs);
      if (h < -7 || h > 7 || Math.abs(v.liter - c.liter) > 0.01) continue;
      const skor = skorCepat(vInfo[vi].units, cInfo[ci]);
      if (skor >= 55) pasangan.push({ vi, ci, h, skor });
    }
  });
  pasangan.sort((a, b) => b.skor - a.skor || Math.abs(a.h) - Math.abs(b.h));
  const vDipakai = new Set(), cDipakai = new Set(), hasil = new Map();
  for (const p of pasangan) {
    if (vDipakai.has(p.vi) || cDipakai.has(p.ci)) continue;
    vDipakai.add(p.vi); cDipakai.add(p.ci); hasil.set(p.vi, { ...kandidat[p.ci], h: p.h, skor: p.skor });
  }
  // Voucher pecah: dua voucher unit sama jumlah liternya = satu baris SAP/SS6
  // (mis. 300 + 3 = 303). Satu kandidat gabungan hanya untuk sepasang voucher itu.
  const sisaV = vouchers.map((_, i) => i).filter((i) => !vDipakai.has(i));
  if (sisaV.length <= 300) {
    const gabung = [];
    for (let i = 0; i < sisaV.length; i++) for (let j = i + 1; j < sisaV.length; j++) {
      const a = vouchers[sisaV[i]], b = vouchers[sisaV[j]];
      for (const ci of perLiter.get(Math.round((a.liter + b.liter) * 100)) || []) {
        if (cDipakai.has(ci)) continue;
        const ha = Math.round((cInfo[ci].ms - vInfo[sisaV[i]].ms) / hariMs);
        const hb = Math.round((cInfo[ci].ms - vInfo[sisaV[j]].ms) / hariMs);
        if (ha < -7 || ha > 7 || hb < -7 || hb > 7) continue;
        const sa = skorCepat(vInfo[sisaV[i]].units, cInfo[ci]), sb = skorCepat(vInfo[sisaV[j]].units, cInfo[ci]);
        if (sa >= 55 && sb >= 55) gabung.push({ vi: sisaV[i], vj: sisaV[j], ci, ha, hb, skor: Math.min(sa, sb) });
      }
    }
    gabung.sort((x, y) => y.skor - x.skor || Math.abs(x.ha) + Math.abs(x.hb) - Math.abs(y.ha) - Math.abs(y.hb));
    for (const g of gabung) {
      if (vDipakai.has(g.vi) || vDipakai.has(g.vj) || cDipakai.has(g.ci)) continue;
      vDipakai.add(g.vi); vDipakai.add(g.vj); cDipakai.add(g.ci);
      hasil.set(g.vi, { ...kandidat[g.ci], h: g.ha, skor: g.skor, gabungan: true });
      hasil.set(g.vj, { ...kandidat[g.ci], h: g.hb, skor: g.skor, gabungan: true });
    }
  }
  return hasil;
}

// ---------- simpan iServe ke database, tarik ulang timpa per nomor ----------
const jalan = new Map();
let siapDb = null;
async function ensureDb(pool) {
  if (siapDb) return;
  const ada = (await pool.query("SELECT to_regclass('iserve_voucher') t")).rows[0].t;
  if (!ada) {
    await pool.query(`CREATE TABLE IF NOT EXISTS iserve_voucher (
      nomor text PRIMARY KEY, tanggal date NOT NULL, jam text, station text, fuel_type text, tipe text,
      liter numeric(14,3) NOT NULL DEFAULT 0, harga numeric(14,2) NOT NULL DEFAULT 0, nominal numeric(16,2) NOT NULL DEFAULT 0,
      no_lambung text, nama_unit text, odometer numeric(16,2), pic_spbu text, pic_bib text,
      keterangan text, manager text, jenis_unit text, ditarik_pada timestamptz NOT NULL DEFAULT now())`);
    await pool.query("CREATE INDEX IF NOT EXISTS iserve_voucher_tanggal ON iserve_voucher (tanggal)");
    await pool.query(`CREATE TABLE IF NOT EXISTS iserve_voucher_sync (
      dari date NOT NULL, sampai date NOT NULL, jumlah integer NOT NULL DEFAULT 0,
      pada timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (dari, sampai))`);
  }
  siapDb = true;
}
async function simpanDb(pool, dari, sampai, rows) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const x of rows) await client.query(
      `INSERT INTO iserve_voucher (nomor,tanggal,jam,station,fuel_type,tipe,liter,harga,nominal,no_lambung,nama_unit,odometer,pic_spbu,pic_bib,keterangan,manager,jenis_unit,ditarik_pada)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now())
       ON CONFLICT (nomor) DO UPDATE SET tanggal=EXCLUDED.tanggal,jam=EXCLUDED.jam,station=EXCLUDED.station,fuel_type=EXCLUDED.fuel_type,
         tipe=EXCLUDED.tipe,liter=EXCLUDED.liter,harga=EXCLUDED.harga,nominal=EXCLUDED.nominal,no_lambung=EXCLUDED.no_lambung,
         nama_unit=EXCLUDED.nama_unit,odometer=EXCLUDED.odometer,pic_spbu=EXCLUDED.pic_spbu,pic_bib=EXCLUDED.pic_bib,
         keterangan=EXCLUDED.keterangan,manager=EXCLUDED.manager,jenis_unit=EXCLUDED.jenis_unit,ditarik_pada=now()`,
      [x.nomor,x.tanggal,x.jam,x.station,x.fuelType,x.tipe,x.liter,x.harga,x.nominal,x.noLambung,x.namaUnit,x.odometer,x.picSpbu,x.picBib,x.keterangan,x.manager,x.jenisUnit]);
    await client.query(
      `INSERT INTO iserve_voucher_sync (dari,sampai,jumlah,pada) VALUES ($1,$2,$3,now())
       ON CONFLICT (dari,sampai) DO UPDATE SET jumlah=EXCLUDED.jumlah,pada=now()`, [dari,sampai,rows.length]);
    await client.query("COMMIT");
  } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
}
async function bacaDb(pool, dari, sampai) {
  const r = await pool.query(
    `SELECT nomor, to_char(tanggal,'YYYY-MM-DD') tanggal, jam, station, fuel_type "fuelType", tipe,
       liter::float liter, harga::float harga, nominal::float nominal, no_lambung "noLambung", nama_unit "namaUnit",
       odometer::float odometer, pic_spbu "picSpbu", pic_bib "picBib", keterangan, manager, jenis_unit "jenisUnit"
     FROM iserve_voucher WHERE tanggal BETWEEN $1 AND $2 ORDER BY tanggal DESC, jam DESC, nomor DESC`, [dari, sampai]);
  const sync = (await pool.query(
    `SELECT pada FROM iserve_voucher_sync WHERE dari <= $1 AND sampai >= $2 ORDER BY pada DESC LIMIT 1`, [dari, sampai])).rows[0];
  return { rows: r.rows, pada: sync ? new Date(sync.pada).getTime() : 0, tercakup: !!sync };
}
async function tarikSegar(pool, dari, sampai) {
  const kunci = dari + "|" + sampai;
  if (jalan.has(kunci)) return jalan.get(kunci);
  const janji = (async () => {
  const fmt = (t) => t.slice(5, 7) + "/" + t.slice(8) + "/" + t.slice(0, 4);
  const url = BASE + "?start=" + encodeURIComponent(fmt(dari)) + "&end=" + encodeURIComponent(fmt(tambahHari(sampai, 1)))
    + "&input=&manager=&order_by=desc&order_by_column=tanggal";
  let resp;
  try { resp = await fetch(url, { signal: AbortSignal.timeout(45000), headers: { "User-Agent": "FuelCenter-VoucherBIB" } }); }
  catch (e) { throw new Bad("Gagal tarik iServe: " + e.message, 502); }
  if (!resp.ok) throw new Bad("iServe balas HTTP " + resp.status + " saat tarik export.", 502);
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length < 100 || buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Bad("Export iServe bukan file Excel (mungkin sesi/login berubah).", 502);
  const rows = parseXlsx(buf).filter((x) => x.tanggal >= dari && x.tanggal <= sampai && /PT\.?\s*PPA/i.test(x.station));
  await simpanDb(pool, dari, sampai, rows);
  return { rows, pada: Date.now(), dariDb: false };
  })();
  jalan.set(kunci, janji);
  try { return await janji; } finally { jalan.delete(kunci); }
}
async function ambilVoucher(pool, dari, sampai, paksa) {
  await ensureDb(pool);
  if (paksa) return tarikSegar(pool, dari, sampai);
  const db = await bacaDb(pool, dari, sampai);
  if (db.tercakup) {
    if (Date.now() - db.pada >= 5 * 60e3) tarikSegar(pool, dari, sampai).catch((e) => console.error("voucher segar", e.message));
    return { rows: db.rows, pada: db.pada, dariDb: true };
  }
  return tarikSegar(pool, dari, sampai);
}
function prefetchVoucher(pool) {
  const sampai = makassarToday();
  ambilVoucher(pool, tambahHari(sampai, -30), sampai, false).catch((e) => console.error("voucher prefetch", e.message));
}

export function voucherBibRouter({ pool, auth, wrap }) {
  prefetchVoucher(pool);
  setInterval(() => prefetchVoucher(pool), 5 * 60e3).unref?.();
  const r = Router();
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  const umum = (req, res, next) => (req.user.mode !== "GENERAL" ? bad(res, "Login dengan Mode General untuk Voucher BIB.", 403) : next());
  const staf = [auth("ADMIN", "SCM", "GL"), umum];
  const w = (fn) => wrap(async (req, res) => { try { await fn(req, res); } catch (e) { if (e instanceof Bad) return bad(res, e.message, e.kode || 400); throw e; } });

  r.get("/init", ...staf, w(async (req, res) => {
    const hariIni = makassarToday();
    const sampai = isDate(S(req.query.sampai, 10)) ? S(req.query.sampai, 10) : hariIni;
    const dari = isDate(S(req.query.dari, 10)) ? S(req.query.dari, 10) : tambahHari(sampai, -30);
    if (dari > sampai) throw new Bad("Start tidak boleh setelah End.");
    if (selisihHari(dari, sampai) > 92) throw new Bad("Rentang maksimal 93 hari sekali tarik.");
    const paksa = req.query.paksa === "1";
    const { rows: vouchers, pada, dariDb } = await ambilVoucher(pool, dari, sampai, paksa);
    const batas = tambahHari(sampai, 7), awal = tambahHari(dari, -7);
    const [sapR, ss6R] = await Promise.all([pool.query(
      `SELECT unit_raw unit, to_char(doc_date,'YYYY-MM-DD') tanggal, (-qty)::float liter, sloc ft, material_document doc
         FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 AND qty < 0
          AND COALESCE(sloc,'') NOT IN ('FS11','FS12','FS13','FS14','FS15')`, [awal, batas]), pool.query(
      `SELECT unit_raw unit, to_char(tanggal,'YYYY-MM-DD') tanggal, volume::float liter, gas_station ft, transaction_id doc
         FROM ss6_transactions WHERE tanggal BETWEEN $1 AND $2 AND volume > 0 AND transaction_id LIKE 'DA03%'`, [awal, batas])]);
    const sap = sapR.rows, ss6 = ss6R.rows;
    const aliasR = await pool.query(
      `SELECT a.alias, u.kode_standar FROM unit_aliases a JOIN units u ON u.id = a.unit_id WHERE u.aktif
       UNION ALL SELECT kode_standar, kode_standar FROM units WHERE aktif`);
    const peta = petaAlias(aliasR.rows);
    for (const v of vouchers) v.unitMaster = unitMasterVoucher(v, peta);
    const cocokSap = cocokkan(vouchers, sap), cocokSs6 = cocokkan(vouchers, ss6);
    const rows = vouchers.map((v, i) => {
      const a = cocokSap.get(i) || null, b = cocokSs6.get(i) || null;
      // PO = penerimaan (DO tangki), bukan pengeluaran unit ke SAP/SS6.
      return { ...v, sap: a, ss6: b, status: a && b ? "COCOK" : a ? "SAP SAJA" : b ? "SS6 SAJA" : v.tipe === "PO" ? "PO PENERIMAAN" : "BELUM ADA" };
    });
    const ringkas = { total: rows.length, liter: 0, cocok: 0, sapSaja: 0, ss6Saja: 0, belum: 0, literBelum: 0, po: 0 };
    for (const x of rows) {
      ringkas.liter += x.liter;
      if (x.status === "COCOK") ringkas.cocok++;
      else if (x.status === "SAP SAJA") ringkas.sapSaja++;
      else if (x.status === "SS6 SAJA") ringkas.ss6Saja++;
      else if (x.status === "PO PENERIMAAN") ringkas.po++;
      else { ringkas.belum++; ringkas.literBelum += x.liter; }
    }
    res.json({ dari, sampai, ditarikPada: new Date(pada).toISOString(), dariDb, dariCache: dariDb, ringkas, rows: rows.slice(0, 1500), totalBaris: rows.length });
  }));
  return r;
}
