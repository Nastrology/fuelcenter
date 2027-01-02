// Berita acara (BA): unit lists, SS6/SAP data per unit, saved BA documents with revisions, print counters.
// SS6 di BA sama dengan Presisi Laporan vs SAP: hanya transaksi SS6 asli (ID DA03/...), mirror APK tidak ikut.
// Port of apiBa* from Fuel.gs.txt. BA_DOC's JSON-in-6-cells trick is gone: the body is one jsonb column.
import { Router } from "express";
import * as P from "./presisi_core.js";
import { Bad, isDate, uuidRe, blockReceivingMode } from "./util.js";
import { loadMaster } from "./presisi.js";
import { toLedgerInput } from "./fuel.js";
import { ledger, keyAdd } from "./ledger.js";
import { discrepancy } from "./discrepancy.js";
import { canonFt } from "./ftalias.js";
import { SHE22B } from "./she22b_data.js";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const RESERVED = ["id", "key", "mode", "nomor", "from", "to", "rev", "createdAt", "createdBy", "updatedAt", "updatedBy", "_row"];
const MAX_BODY = 2_000_000;   // chars of JSON; the sheet allowed ~270k, a database row does not need that limit

// timestamps leave the API as local (WITA) text 'yyyy-MM-dd HH:mm:ss', like the sheets stored them
const wita = (d) => (d ? new Date(new Date(d).getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ") : "");
const nowWita = () => wita(new Date());

/** "/FUEL/PPA-SITE/<roman month>/<year>" for a WITA timestamp text 'yyyy-MM-dd ...' */
export const baSuffix = (now) => "/FUEL/PPA-SITE/" + ROMAN[+now.slice(5, 7) - 1] + "/" + now.slice(0, 4);
/** BA number: at least 2 digits, never truncated (100, 101 ... stay unique) */
export const baNomor = (seq, now) => String(seq).padStart(2, "0") + baSuffix(now);

function docOut(r) {
  const doc = { ...(r.isi || {}) };
  Object.assign(doc, { id: r.id, key: r.key, mode: r.mode, nomor: r.nomor, from: r.dari || "", to: r.sampai || "", rev: r.rev,
    createdAt: wita(r.created_at), createdBy: r.created_by || "", updatedAt: wita(r.updated_at), updatedBy: r.updated_by || "" });
  return doc;
}

// Backcharge BIB dipisah per kategori pengeluaran Stock BIB:
// GA = BIB, Enviro = ENVIRO (termasuk pompa HBSM), Project GTA = ASI (sarana ASI + auger).
// PO adalah penerimaan DO tangki, bukan pengeluaran unit, jadi tidak masuk laporan backcharge.
export const kategoriBackcharge = (manager, tipe) => {
  if (String(tipe || "").trim().toUpperCase() === "PO") return "";
  const m = String(manager || "").trim().toUpperCase();
  if (m === "GA") return "BIB";
  if (m === "ENVIRO") return "ENVIRO";
  if (m === "PROJECT GTA") return "ASI";
  return "";
};

// BA juga dipisah per subkategori unit:
// ASI = Sarana / Excha / Dozer / Tangki FS; BIB = Sarana / Drilling / Radar / FT
// (FT = BIB 0120 / FT-BIB-120); ENVIRO = HBSM FT / Sarana.
// Unit baru yang tidak dikenal masuk LAINNYA, tidak hilang dan tidak ditebak.
export const SUBKATEGORI_BACKCHARGE = {
  ASI: ["SARANA", "EXCHA", "DOZER", "TANGKI FS"],
  BIB: ["SARANA", "DRILLING", "RADAR", "FT"],
  ENVIRO: ["HBSM FT", "SARANA"],
};
export const subkategoriBackcharge = (kategori, unit, namaUnit, jenisUnit) => {
  const u = [unit, namaUnit, jenisUnit].map((v) => String(v || "").trim().toUpperCase()).join(" ");
  if (kategori === "ASI") {
    if (/\bFS[-\s]?0*\d|FUEL\s*SKID|TANGKI\s*FS/.test(u)) return "TANGKI FS";
    if (/\bEX[-\s]?\d|EXCHA|BMEX|E0*1ASI|E-BIB-ASI|BMT\s+EX/.test(u)) return "EXCHA";
    if (/\bDZ[-\s]?\d|DOZER|BMDZ/.test(u)) return "DOZER";
    if (/\bLV\b|ASI\s+LV|LV\s+ASI/.test(u)) return "SARANA";
    return "LAINNYA";
  }
  if (kategori === "BIB") {
    if (/DRILL|RIG\b|JERIGEN|DERIGEN/.test(u)) return "DRILLING";
    if (/RADAR/.test(u)) return "RADAR";
    if (/FT-BIB|FIRE\s*TRUCK|\bBIB\s*0*120\b/.test(u)) return "FT";
    if (/GENSET|POMPA/.test(u)) return "LAINNYA";
    return "SARANA";
  }
  if (kategori === "ENVIRO") {
    if (/HBSM[-\s]*FT/.test(u)) return "HBSM FT";
    return "SARANA";
  }
  return "";
};

// Rencana solar 2026 dari file Rencana dan Realisasi Fuel PT PPA (sheet monthly).
export const RENCANA_SOLAR_2026 = [21041708,19214000,21253671,22388370,23397093,20415572,23024470,21922109,23271812,26198883,24042369,24667584];
// BA Stock Opname Start-End: satu baris per storage/FT dari ledger existing.
// Stock Awal = saldo administrasi sebelum Start; IN/OUT = terima/keluar ledger
// selama Start-End; Administrasi = Awal+IN-OUT; Actual = sounding slot terakhir End.
export const stockOpnameRows = (storages, L, dari, sampai) => (storages || []).map((st) => {
  const slots = ((L[st.kode] || {}).slots || []).filter((o) => o.d >= dari && o.d <= sampai);
  if (!slots.length) return null;
  const awal = Math.round(slots[0].awal || 0);
  const totalIn = Math.round(slots.reduce((a, o) => a + (Number(o.terima) || 0), 0));
  const totalOut = Math.round(slots.reduce((a, o) => a + (Number(o.keluar) || 0), 0));
  const administrasi = awal + totalIn - totalOut;
  const last = slots[slots.length - 1];
  const actual = last.qty === "" || last.qty === null || last.qty === undefined ? null : Math.round(Number(last.qty));
  return { kode: st.kode, nama: st.nama || st.kode, jenis: st.jenis || "", awal, totalIn, totalOut,
    administrasi, actual, deviasi: actual === null ? null : actual - administrasi };
}).filter(Boolean);
export const BA_WORDING_TYPES = ["stock-opname","stock-opname-monthly","rencana","backcharge-asi","backcharge-bib","backcharge-enviro","sarana","backcharger","presisi-unit","presisi-flowmeter","she-rekap","she-takeout","she-dihitung","bast","form-refueling","rekapan-transfer","penerimaan","limbah","rkb","nonpo","kelengkapan"];
export const cleanBaWording = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const txt = (x, n) => String(x === null || x === undefined ? "" : x).slice(0, n);
  const sg = (Array.isArray(v.sg) ? v.sg : []).slice(0, 5).map((x) => [txt(Array.isArray(x) ? x[0] : "", 120), txt(Array.isArray(x) ? x[1] : "", 120)]);
  return { judul: txt(v.judul, 300), perihal: txt(v.perihal, 500), intro: txt(v.intro, 5000), penutup: txt(v.penutup, 3000), sg };
};
export const rencanaSolar = (bulan) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(bulan || ""));
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  const dari = `${m[1]}-${m[2]}-01`;
  const sampai = new Date(Date.UTC(+m[1], +m[2], 0)).toISOString().slice(0, 10);
  return { bulan: `${m[1]}-${m[2]}`, dari, sampai,
    rencana: m[1] === "2026" ? RENCANA_SOLAR_2026[+m[2] - 1] : null };
};


// SHE 22B (template Okt/Nov 2026 dari nanas): unit masuk perhitungan = sheet LIST
// (klasifikasi PENAMBANGAN/PENUNJANG/FASILITAS + owner/vendor), unit dikeluarkan =
// sheet TAKEOUT. Qty refuelling dari SS6 DA03; penerimaan PO = GR SAP maintank
// FS11-FS15 (101+102 net); penerimaan Non PO = SAP movement 202 (pengembalian).
export const normShe22b = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const sheExact = {}, sheNorm = {};
for (const [unit, type, owner, klas] of SHE22B.list) {
  const row = { unit, type, owner, klasifikasi: klas, status: "DIHITUNG" };
  if (!sheExact[unit.toUpperCase()]) sheExact[unit.toUpperCase()] = row;
  if (!sheNorm[normShe22b(unit)]) sheNorm[normShe22b(unit)] = row;
}
for (const [unit, owner, alasan, catatan] of SHE22B.takeout) {
  const row = { unit, type: "", owner, klasifikasi: "", alasan, catatan, status: "TAKE OUT" };
  if (!sheExact[unit.toUpperCase()]) sheExact[unit.toUpperCase()] = row;
  if (!sheNorm[normShe22b(unit)]) sheNorm[normShe22b(unit)] = row;
}
export const klasifikasiShe22b = (unitRaw) =>
  sheExact[String(unitRaw || "").trim().toUpperCase()] || sheNorm[normShe22b(unitRaw)] || null;

// Rekonsiliasi SHE 22B ke Closing Stock (sumber sama menu Discrepancy):
// stock awal ADM + PO GR + Non PO SAP 202 - total SS6
// + selisih penerimaan closing (flow vendor - PO - Non PO)
// + BA/koreksi stok closing - selisih keluar flowmeter vs SS6
// = stock akhir ADM closing. Aktual memakai gerakan sama + selisih pengukuran.
export const closingShe22b = (x) => {
  const r = (v) => Math.round(Number(v) || 0);
  const awalAdm = r(x.awalAdm), akhirAdm = r(x.akhirAdm);
  const awalAktual = x.awalAktual === null || x.awalAktual === undefined ? null : r(x.awalAktual);
  const akhirAktual = x.akhirAktual === null || x.akhirAktual === undefined ? null : r(x.akhirAktual);
  const penerimaanPo = r(x.penerimaanPo), penerimaanNonPo = r(x.penerimaanNonPo), totalSs6 = r(x.totalSs6);
  const masukVendor = r(x.masukVendor), ba = r(x.ba), keluarFlow = r(x.keluarFlow);
  const selisihPenerimaan = masukVendor - penerimaanPo - penerimaanNonPo;
  const selisihKeluarFlow = keluarFlow - totalSs6;
  const gerakan = penerimaanPo + penerimaanNonPo - totalSs6 + selisihPenerimaan + ba - selisihKeluarFlow;
  const koreksiPembulatanAdm = akhirAdm - (awalAdm + gerakan);
  const deviasi = x.deviasi === null || x.deviasi === undefined ? null : r(x.deviasi);
  const koreksiPembulatanAktual = awalAktual === null || akhirAktual === null || deviasi === null
    ? null : akhirAktual - (awalAktual + gerakan + deviasi);
  return { tersedia: true, sampaiTanggal: x.sampaiTanggal, sampaiShift: x.sampaiShift,
    lengkap: !!x.lengkap, sumberAktualAwal: x.sumberAktualAwal || "",
    awalAdm, penerimaanPo, penerimaanNonPo, totalSs6, masukVendor, selisihPenerimaan,
    ba, keluarFlow, selisihKeluarFlow, gerakan, koreksiPembulatanAdm,
    hitungAkhirAdm: awalAdm + gerakan + koreksiPembulatanAdm, akhirAdm,
    cocokAdm: awalAdm + gerakan + koreksiPembulatanAdm === akhirAdm,
    awalAktual, deviasi, koreksiPembulatanAktual,
    hitungAkhirAktual: awalAktual === null || deviasi === null || koreksiPembulatanAktual === null
      ? null : awalAktual + gerakan + deviasi + koreksiPembulatanAktual,
    akhirAktual,
    cocokAktual: awalAktual !== null && deviasi !== null && koreksiPembulatanAktual !== null
      && awalAktual + gerakan + deviasi + koreksiPembulatanAktual === akhirAktual };
};

export function baRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  // writes: staff only (ADMIN/SCM/GL: never fuelmen, never VIEWER), and only in General mode — as the old session check did
  const writer = [auth(), (req, res, next) => (!["ADMIN", "SCM", "GL"].includes(req.user.role) ? bad(res, req.user.role === "FUELMAN" ? "Login dengan Mode General untuk mengubah data BA." : "Akun ini hanya bisa melihat data (tidak bisa mengubah data BA).", 403)
    : req.user.mode !== "GENERAL" ? bad(res, "Login dengan Mode General untuk mengubah data BA.", 403) : next())];

  const unitsOf = async (key) => (await pool.query("SELECT owner, kode_unit AS code, std, jenis FROM ba_units WHERE key=$1 ORDER BY urut", [key]))
    .rows.map((x) => ({ owner: x.owner || "", code: x.code || "", std: x.std || "", jenis: x.jenis || "" }));

  r.get("/units", auth(), wrap(async (req, res) => { if (blockReceivingMode(req, res)) return; res.json({ rows: await unitsOf(String(req.query.key || "")) }); }));

  // check codes against the master: ok = found (canonical code), bad = not found + suggestions
  r.post("/units/check", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const M = await loadMaster(pool), ok = [], badRows = [];
    for (const row of Array.isArray((req.body || {}).rows) ? req.body.rows : []) {
      const code = String(row.code === null || row.code === undefined ? "" : row.code).trim();
      if (!code) continue;
      const std = P.lookupStd(code, M);
      if (P.inMaster(std, M)) { const info = M.info[P.norm(std)]; ok.push({ owner: String(row.owner || "").trim() || info.o || "", code: info.c, std: info.c, jenis: info.j || "", asal: code }); }
      else badRows.push({ owner: String(row.owner || "").trim(), code, recs: P.recommend(code, M, 5) });
    }
    res.json({ ok, bad: badRows });
  }));

  // replace the unit list of one BA type
  r.post("/units", ...writer, wrap(async (req, res) => {
    const key = String((req.body || {}).key || "").trim(), list = Array.isArray((req.body || {}).list) ? req.body.list : [];
    if (!key) return bad(res, "key wajib diisi.");
    const M = await loadMaster(pool), client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM ba_units WHERE key=$1", [key]);
      for (let i = 0; i < list.length; i++) {
        const u = list[i] || {}, std = String(u.std || u.code || "").trim();
        await client.query("INSERT INTO ba_units (key, urut, owner, kode_unit, std, jenis, unit_id) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [key, i + 1, u.owner || "", u.code || u.std || "", std, u.jenis || "", P.resolveUnit(std, M)]);
      }
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'UBAH','ba_units',$2,$3)", [req.user.id, key, { n: list.length }]);
      await client.query("COMMIT");
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
    res.json({ rows: await unitsOf(key) });
  }));

  // SS6 / SAP per unit per day for a list of standard codes; SARANA mode also returns the raw SS6 transactions
  r.post("/data", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { stds, from, to, mode } = req.body || {};
    const out = { grid: {}, trx: [] };
    if (!Array.isArray(stds) || !isDate(from) || !isDate(to)) return res.json(out);
    const M = await loadMaster(pool), byId = {};
    stds.forEach((c) => { const info = M.info[P.norm(c)]; if (info) byId[info.id] = String(c); });
    const ids = Object.keys(byId); if (!ids.length) return res.json(out);
    const add = (id, d, k, v) => { const c = byId[id], o = out.grid[c] || (out.grid[c] = {}), x = o[d] || (o[d] = { s: 0, a: 0 }); x[k] += v; };
    (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, unit_id, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND transaction_id LIKE 'DA03%' AND unit_id = ANY($1::uuid[]) AND tanggal BETWEEN $2 AND $3 GROUP BY 1,2", [ids, from, to])).rows.forEach((x) => add(x.unit_id, x.d, "s", x.v));
    (await pool.query("SELECT to_char(doc_date,'YYYY-MM-DD') d, unit_id, (-sum(qty))::float v FROM sap_movements WHERE unit_id = ANY($1::uuid[]) AND doc_date BETWEEN $2 AND $3 GROUP BY 1,2", [ids, from, to])).rows.forEach((x) => add(x.unit_id, x.d, "a", x.v));
    if (mode === "SARANA") {
      out.trx = (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, unit_id, volume::float v, hm::float hm, shift, to_char(jam,'HH24:MI:SS') t, transaction_id FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND transaction_id LIKE 'DA03%' AND unit_id = ANY($1::uuid[]) AND tanggal BETWEEN $2 AND $3 ORDER BY tanggal, jam, transaction_id", [ids, from, to]))
        .rows.map((x) => ({ d: x.d, unit: byId[x.unit_id], vol: x.v, hm: x.hm || 0, shift: Math.round(x.shift || 0) || "", time: x.t || "", trx: x.transaction_id }));
    }
    res.json(out);
  }));

  r.get("/docs", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const key = String(req.query.key || "");
    const { rows } = key === "*"
      ? await pool.query("SELECT * FROM ba_documents ORDER BY created_at DESC, nomor DESC LIMIT 5000")
      : await pool.query("SELECT * FROM ba_documents WHERE key=$1 ORDER BY created_at DESC, nomor DESC", [key]);
    res.json({ rows: rows.map(docOut) });
  }));

  // new BA = automatic number (sequence per month of saving); edit = needs {pengganti, alasan, gl}, revision +1
  r.post("/docs", ...writer, wrap(async (req, res) => {
    const doc = { ...((req.body || {}).doc || {}) }, ed = (req.body || {}).ed || null;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('ba_documents'))");
      const old = doc.id ? (uuidRe.test(String(doc.id)) ? (await client.query("SELECT * FROM ba_documents WHERE id=$1", [doc.id])).rows[0] : null) : null;
      if (doc.id && !old) throw new Bad("BA tidak ditemukan.");
      const now = nowWita(), who = req.user.nama;
      let nomor, rev, edits;
      if (old) {
        if (!ed || !String(ed.pengganti || "").trim() || !String(ed.alasan || "").trim() || !String(ed.gl || "").trim()) throw new Bad("Isi nama pengganti, alasan, dan GL yang mengetahui.");
        nomor = old.nomor; rev = old.rev + 1;
        edits = ((old.isi || {}).edits || []).concat([{ at: now, rev, pengganti: ed.pengganti, alasan: ed.alasan, gl: ed.gl, user: who }]);
      } else {
        // next number of this month = highest existing number + 1 (count+1 collided after a delete); under the advisory lock above; 100+ allowed
        const suffix = baSuffix(now);
        const max = (await client.query("SELECT max(substring(nomor from '^([0-9]+)/')::int) m FROM ba_documents WHERE nomor ~ '^[0-9]+/' AND substring(nomor from '^[0-9]+(/.*)$') = $1", [suffix])).rows[0].m;
        nomor = baNomor((max || 0) + 1, now);
        rev = 0; edits = [];
      }
      const from = doc.from || (old ? old.dari : null), to = doc.to || (old ? old.sampai : null);
      if ((from && !isDate(String(from).slice(0, 10))) || (to && !isDate(String(to).slice(0, 10)))) throw new Bad("Tanggal BA tidak valid.");
      const body = {}; Object.keys(doc).forEach((k) => { if (!RESERVED.includes(k)) body[k] = doc[k]; });
      body.edits = edits;
      if (JSON.stringify(body).length > MAX_BODY) throw new Bad("Isi BA terlalu besar, kurangi rentang tanggal / jumlah unit.");
      let row;
      if (old) {
        row = (await client.query("UPDATE ba_documents SET key=$2, mode=$3, dari=$4, sampai=$5, rev=$6, isi=$7::jsonb, updated_at=now(), updated_by=$8 WHERE id=$1 RETURNING *",
          [old.id, doc.key || old.key, doc.mode || old.mode, from ? String(from).slice(0, 10) : null, to ? String(to).slice(0, 10) : null, rev, JSON.stringify(body), who])).rows[0];
        await client.query("INSERT INTO ba_edit_log (ba_nomor, rev, pengganti, alasan, gl, user_id, user_name) VALUES ($1,$2,$3,$4,$5,$6,$7)", [nomor, rev, ed.pengganti, ed.alasan, ed.gl, req.user.id, who]);
      } else {
        row = (await client.query("INSERT INTO ba_documents (nomor, key, mode, dari, sampai, rev, isi, created_by) VALUES ($1,$2,$3,$4,$5,0,$6::jsonb,$7) RETURNING *",
          [nomor, doc.key || null, doc.mode || null, from ? String(from).slice(0, 10) : null, to ? String(to).slice(0, 10) : null, JSON.stringify(body), who])).rows[0];
      }
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'ba_documents',$3,$4)", [req.user.id, old ? "UBAH" : "TAMBAH", row.id, { nomor, rev }]);
      await client.query("COMMIT");
      res.json(docOut(row));
    } catch (e) {
      await client.query("ROLLBACK");
      if (e instanceof Bad) return bad(res, e.message);
      throw e;
    } finally { client.release(); }
  }));

  // print counter: every call returns the next "cetak ke-n" for this (type, range)
  r.post("/nomor", ...writer, wrap(async (req, res) => {
    const { jenis, from, to } = req.body || {};
    const key = `${jenis}|${from}|${to}`;
    const { rows } = await pool.query(
      `INSERT INTO ba_print_log (key, jenis, dari, sampai, jumlah_cetak, terakhir, terakhir_oleh) VALUES ($1,$2,$3,$4,1,now(),$5)
       ON CONFLICT (key) DO UPDATE SET jumlah_cetak = ba_print_log.jumlah_cetak + 1, terakhir = now(), terakhir_oleh = EXCLUDED.terakhir_oleh RETURNING jumlah_cetak`,
      [key, String(jenis || ""), String(from || ""), String(to || ""), req.user.nama]);
    res.json({ n: rows[0].jumlah_cetak });
  }));
  // Laporan backcharge per kategori (ASI / BIB / ENVIRO terpisah) dari voucher iServe
  // yang sudah tersimpan di database (iserve_voucher). Export report dilakukan dari
  // menu Berita Acara di frontend memakai data ini.
  r.get("/backcharge", auth("ADMIN", "SCM", "GL"), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk laporan backcharge.", 403);
    const dari = String(req.query.dari || ""), sampai = String(req.query.sampai || "");
    if (!isDate(dari) || !isDate(sampai) || dari > sampai) return bad(res, "Tanggal dari/sampai tidak valid.");
    if ((Date.parse(sampai) - Date.parse(dari)) / 86400e3 > 92) return bad(res, "Rentang maksimal 93 hari sekali laporan.");
    const ada = (await pool.query("SELECT to_regclass('iserve_voucher') t")).rows[0].t;
    if (!ada) return res.json({ dari, sampai, ringkas: {}, rows: [] });
    const { rows } = await pool.query(
      `SELECT nomor, to_char(tanggal,'YYYY-MM-DD') tanggal, jam, station, fuel_type "fuelType", tipe,
         liter::float liter, no_lambung "noLambung", nama_unit "namaUnit", odometer::float odometer,
         pic_spbu "picSpbu", pic_bib "picBib", keterangan, manager, jenis_unit "jenisUnit"
       FROM iserve_voucher WHERE tanggal BETWEEN $1 AND $2
       ORDER BY tanggal, jam, nomor`, [dari, sampai]);
    const out = [], ringkas = {}, unitSet = {}, subUnitSet = {};
    for (const k of ["ASI", "BIB", "ENVIRO"]) {
      ringkas[k] = { transaksi: 0, liter: 0, unit: 0, sub: {} };
      unitSet[k] = new Set(); subUnitSet[k] = {};
      for (const s of SUBKATEGORI_BACKCHARGE[k]) { ringkas[k].sub[s] = { transaksi: 0, liter: 0, unit: 0 }; subUnitSet[k][s] = new Set(); }
    }
    for (const x of rows) {
      const kategori = kategoriBackcharge(x.manager, x.tipe);
      if (!kategori) continue;
      const unit = String(x.noLambung || x.namaUnit || "").trim();
      const subkategori = subkategoriBackcharge(kategori, unit, x.namaUnit, x.jenisUnit);
      if (!ringkas[kategori].sub[subkategori]) { ringkas[kategori].sub[subkategori] = { transaksi: 0, liter: 0, unit: 0 }; subUnitSet[kategori][subkategori] = new Set(); }
      out.push({ ...x, kategori, subkategori, unit });
      ringkas[kategori].transaksi++; ringkas[kategori].liter += x.liter;
      ringkas[kategori].sub[subkategori].transaksi++; ringkas[kategori].sub[subkategori].liter += x.liter;
      if (unit) { unitSet[kategori].add(unit.toUpperCase()); subUnitSet[kategori][subkategori].add(unit.toUpperCase()); }
    }
    for (const k of Object.keys(ringkas)) {
      ringkas[k].unit = unitSet[k].size;
      for (const s of Object.keys(ringkas[k].sub)) ringkas[k].sub[s].unit = subUnitSet[k][s].size;
    }
    res.json({ dari, sampai, ringkas, rows: out });
  }));

  
  // BA Stock Akhir Fuel BIB + BA Monthly Rencana/Realisasi Fuel.
  // Diterima = total solar diterima GR SAP maintank FS11-FS15 (101+102, net).
  // Dipakai + biaya = SAP movements posting date bulan itu: -qty dan -Amount in LC.
  // November 2026: diterima 17.155.894 persis file; dipakai SAP 17.406.980
  // (file 17.396.547 = 17.406.980-10.433 manual); biaya SAP Rp341.241.561.004
  // (file Rp341.241.569.264, selisih Rp8.260).
  r.get("/stock-rencana", auth("ADMIN", "SCM", "GL"), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk BA stock/rencana fuel.", 403);
    const info = rencanaSolar(req.query.bulan);
    if (!info) return bad(res, "Bulan tidak valid (YYYY-MM).");
    const { dari, sampai } = info;
    const gr = (await pool.query(
      `SELECT coalesce(sum(qty),0)::float diterima, coalesce(sum(amount),0)::float "diterimaBiaya", count(*)::int trx
       FROM gr_sap WHERE tanggal BETWEEN $1 AND $2 AND storage IN ('FS11','FS12','FS13','FS14','FS15')`, [dari, sampai])).rows[0];
    const sap = (await pool.query(
      `SELECT coalesce(-sum(qty),0)::float dipakai, coalesce(-sum(amount),0)::float biaya, count(*)::int trx
       FROM sap_movements WHERE posting_date BETWEEN $1 AND $2`, [dari, sampai])).rows[0];
    const D = await toLedgerInput(pool);
    const dariLedger = new Date(Date.parse(dari + "T00:00:00Z") - 180 * 86400000).toISOString().slice(0, 10);
    const L = ledger(D, dariLedger, sampai);
    const stock = (D.sto || []).map((st) => {
      const slots = ((L[st.kode] || {}).slots || []).filter((o) => o.d === sampai);
      const last = slots[slots.length - 1];
      if (!last) return null;
      const admin = Math.round(last.akhir || 0);
      const fisik = last.qty === "" || last.qty === null || last.qty === undefined ? null : Math.round(Number(last.qty));
      const deviasi = fisik === null ? null : fisik - admin;
      return { kode: st.kode, jenis: st.jenis || "", admin, fisik, deviasi,
        persen: deviasi === null || !admin ? null : deviasi / admin };
    }).filter(Boolean);
    const total = stock.reduce((a, x) => ({ admin: a.admin + x.admin,
      fisik: a.fisik + (x.fisik || 0), adaFisik: a.adaFisik + (x.fisik === null ? 0 : 1) }),
      { admin: 0, fisik: 0, adaFisik: 0 });
    total.deviasi = total.adaFisik ? total.fisik - stock.filter((x) => x.fisik !== null).reduce((a, x) => a + x.admin, 0) : null;
    res.json({ ...info, supplier: "PT Pertamina Patra Niaga",
      diterima: Math.round(gr.diterima), diterimaBiaya: Math.round(gr.diterimaBiaya), grTrx: gr.trx,
      dipakai: Math.round(sap.dipakai), biaya: Math.round(sap.biaya), sapTrx: sap.trx,
      stock, total });
  }));

  // BA Stock Opname Start-End + Edit Kata-Kata per jenis BA.
  // Wording disimpan di settings existing BA_WORDING_V1: deploy biasa, tanpa migrasi.
  r.get("/stock-opname", auth("ADMIN", "SCM", "GL"), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk BA Stock Opname.", 403);
    const dari = String(req.query.dari || ""), sampai = String(req.query.sampai || "");
    if (!isDate(dari) || !isDate(sampai) || dari > sampai) return bad(res, "Tanggal Start/End tidak valid.");
    if ((Date.parse(sampai) - Date.parse(dari)) / 86400e3 > 366) return bad(res, "Rentang maksimal 367 hari sekali laporan.");
    const D = await toLedgerInput(pool);
    const dariLedger = new Date(Date.parse(dari + "T00:00:00Z") - 180 * 86400000).toISOString().slice(0, 10);
    const rows = stockOpnameRows(D.sto || [], ledger(D, dariLedger, sampai), dari, sampai);
    const total = rows.reduce((a, x) => ({ awal: a.awal + x.awal, totalIn: a.totalIn + x.totalIn,
      totalOut: a.totalOut + x.totalOut, administrasi: a.administrasi + x.administrasi,
      actual: a.actual + (x.actual || 0), adaActual: a.adaActual + (x.actual === null ? 0 : 1) }),
      { awal: 0, totalIn: 0, totalOut: 0, administrasi: 0, actual: 0, adaActual: 0 });
    total.deviasi = total.adaActual ? total.actual - rows.filter((x) => x.actual !== null).reduce((a, x) => a + x.administrasi, 0) : null;
    res.json({ dari, sampai, rows, total });
  }));
  const wordingBaca = async (q = pool) => {
    const row = (await q.query("SELECT value FROM settings WHERE key='BA_WORDING_V1'")).rows[0];
    return row && row.value && typeof row.value === "object" ? row.value : {};
  };
  r.get("/wording", auth("ADMIN", "SCM", "GL"), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk Edit Kata-Kata BA.", 403);
    res.json({ wording: await wordingBaca() });
  }));
  r.post("/wording", ...writer, wrap(async (req, res) => {
    const type = String((req.body || {}).type || "");
    if (!BA_WORDING_TYPES.includes(type)) return bad(res, "Jenis BA tidak dikenal.");
    const reset = !!(req.body || {}).reset;
    const value = reset ? null : cleanBaWording((req.body || {}).value);
    if (!reset && !value) return bad(res, "Kata-kata BA tidak valid.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('BA_WORDING_V1'))");
      const all = await wordingBaca(client);
      if (reset) delete all[type]; else all[type] = value;
      await client.query("INSERT INTO settings (key,value) VALUES ('BA_WORDING_V1',$1::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [JSON.stringify(all)]);
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'settings','BA_WORDING_V1',$3)", [req.user.id, reset ? "RESET" : "UBAH", { type }]);
      await client.query("COMMIT");
      res.json({ wording: all });
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
  }));

  // SHE 22B: rekap qty per klasifikasi + penerimaan PO/Non PO + refuelling per
  // vendor, daftar unit take out, dan daftar unit dihitung, per bulan.
  r.get("/she22b", auth("ADMIN", "SCM", "GL"), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk BA SHE 22B.", 403);
    const info = rencanaSolar(req.query.bulan);
    if (!info) return bad(res, "Bulan tidak valid (YYYY-MM).");
    const { bulan, dari, sampai } = info;
    const ss6 = (await pool.query(
      `SELECT unit_raw unit, count(*)::int trx, coalesce(sum(volume),0)::float qty,
              min(hm) FILTER (WHERE hm > 0)::float "hmMin", max(hm)::float "hmMax"
       FROM ss6_transactions
       WHERE transaction_id LIKE 'DA03%' AND tanggal BETWEEN $1 AND $2
       GROUP BY unit_raw`, [dari, sampai])).rows;
    const po = (await pool.query(
      `SELECT coalesce(sum(qty),0)::float qty, count(*)::int trx FROM gr_sap
       WHERE tanggal BETWEEN $1 AND $2 AND storage IN ('FS11','FS12','FS13','FS14','FS15')`,
      [dari, sampai])).rows[0];
    const nonPo = (await pool.query(
      `SELECT coalesce(sum(qty),0)::float qty, count(*)::int trx FROM sap_movements
       WHERE mvt_type = '202' AND posting_date BETWEEN $1 AND $2`, [dari, sampai])).rows[0];
    const perUnit = {};
    for (const x of ss6) {
      const k = klasifikasiShe22b(x.unit);
      const key = k ? k.status + "|" + k.unit.toUpperCase() : "BELUM|" + String(x.unit || "").trim().toUpperCase();
      const o = perUnit[key] || (perUnit[key] = { trx: 0, qty: 0, hmMin: null, hmMax: null });
      o.trx += x.trx; o.qty += x.qty;
      if (x.hmMin != null) o.hmMin = o.hmMin == null ? x.hmMin : Math.min(o.hmMin, x.hmMin);
      if (x.hmMax != null) o.hmMax = o.hmMax == null ? x.hmMax : Math.max(o.hmMax, x.hmMax);
    }
    const isi = (status, unit) => perUnit[status + "|" + unit.toUpperCase()] || { trx: 0, qty: 0, hmMin: null, hmMax: null };
    const dihitung = SHE22B.list.map(([unit, type, owner, klasifikasi]) => {
      const o = isi("DIHITUNG", unit);
      return { unit, type, vendor: owner, klasifikasi, trx: o.trx, qty: Math.round(o.qty),
        hmMin: o.hmMin, hmMax: o.hmMax,
        totalHmKm: o.hmMin != null && o.hmMax != null ? Math.round((o.hmMax - o.hmMin) * 10) / 10 : null };
    });
    const takeout = SHE22B.takeout.map(([unit, owner, alasan, catatan]) => {
      const o = isi("TAKE OUT", unit);
      return { unit, owner, alasan, catatan, trx: o.trx, qty: Math.round(o.qty),
        hmMin: o.hmMin, hmMax: o.hmMax,
        totalHmKm: o.hmMin != null && o.hmMax != null ? Math.round((o.hmMax - o.hmMin) * 10) / 10 : null };
    });
    const belum = Object.keys(perUnit).filter((k) => k.startsWith("BELUM|"))
      .map((k) => ({ unit: k.slice(6), trx: perUnit[k].trx, qty: Math.round(perUnit[k].qty) }))
      .filter((x) => x.qty !== 0 || x.trx > 1).sort((a, b) => b.qty - a.qty);
    const perKlas = {}, perVendor = {};
    for (const u of dihitung) {
      const a = perKlas[u.klasifikasi] || (perKlas[u.klasifikasi] = { klasifikasi: u.klasifikasi, unit: 0, unitAktif: 0, trx: 0, qty: 0 });
      a.unit++; if (u.qty) a.unitAktif++; a.trx += u.trx; a.qty += u.qty;
      const b = perVendor[u.vendor] || (perVendor[u.vendor] = { vendor: u.vendor, unit: 0, unitAktif: 0, trx: 0, qty: 0 });
      b.unit++; if (u.qty) b.unitAktif++; b.trx += u.trx; b.qty += u.qty;
    }
    const totalSs6 = ss6.reduce((a, x) => a + x.qty, 0);
    // Closing Stock bulan ini dari perhitungan Discrepancy yang sama:
    // hanya sampai shift terakhir yang closing-nya lengkap. Gerakan SHE
    // (PO/Non PO/SS6) untuk jembatan dipotong sampai slot closing itu,
    // supaya stock awal -> stock akhir selalu satu periode yang sama.
    let closing = { tersedia: false,
      alasan: "Closing Stock bulan ini belum ada / belum lengkap di web, rekonsiliasi belum bisa dihitung." };
    const hariIni = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const sampaiClosing = sampai < hariIni ? sampai : hariIni;
    if (sampaiClosing >= dari) {
      const D = await toLedgerInput(pool);
      const L = ledger(D, keyAdd(dari, -7), sampaiClosing);
      const npo = await pool.query(
        `SELECT to_char(tanggal,'YYYY-MM-DD') tanggal, shift, unit_sumber, qty::float qty
         FROM non_po_movements WHERE deleted_at IS NULL AND jenis='PASOK' AND sumber='UNIT'
           AND tanggal BETWEEN $1 AND $2`, [dari, sampaiClosing])
        .then((x) => x.rows).catch(() => []);
      const ss6Map = {};
      if (npo.length) (await pool.query(
        `SELECT to_char(tanggal,'YYYY-MM-DD') d, shift, gas_station g, sum(volume)::float v
         FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2
         GROUP BY 1,2,3`, [dari, sampaiClosing]).catch(() => ({ rows: [] }))).rows
        .forEach((x) => { const k = `${x.d}|${x.shift}|${canonFt(x.g)}`; ss6Map[k] = (ss6Map[k] || 0) + x.v; });
      const disc = discrepancy(D, L, bulan, sampaiClosing, npo, ss6Map);
      if (disc.rows.length) {
        const last = disc.rows[disc.rows.length - 1];
        const jumlah = (f) => disc.rows.reduce((a, x) => a + (Number(x[f]) || 0), 0);
        const adaDeviasi = disc.rows.every((x) => x.dev !== null && x.dev !== undefined);
        const gerak = (await pool.query(
          `SELECT
             (SELECT coalesce(sum(qty),0)::float FROM gr_sap
               WHERE tanggal BETWEEN $1 AND $2 AND storage IN ('FS11','FS12','FS13','FS14','FS15')) po,
             (SELECT coalesce(sum(qty),0)::float FROM sap_movements
               WHERE mvt_type='202' AND posting_date BETWEEN $1 AND $2) "nonPo",
             (SELECT coalesce(sum(volume),0)::float FROM ss6_transactions
               WHERE transaction_id LIKE 'DA03%'
                 AND ((tanggal BETWEEN $1 AND $2 - 1) OR (tanggal = $2 AND shift <= $3))) ss6`,
          [dari, last.d, last.s])).rows[0];
        closing = closingShe22b({
          sampaiTanggal: last.d, sampaiShift: last.s,
          lengkap: last.d === sampai && last.s === 2,
          sumberAktualAwal: disc.awal.sumber,
          awalAdm: disc.awal.adm, akhirAdm: last.akhir,
          awalAktual: disc.awal.aktual, akhirAktual: last.aktual,
          masukVendor: jumlah("masuk"), ba: jumlah("ba"), keluarFlow: jumlah("keluar"),
          deviasi: adaDeviasi ? jumlah("dev") : null,
          penerimaanPo: gerak.po, penerimaanNonPo: gerak.nonPo, totalSs6: gerak.ss6,
        });
      }
    }
    res.json({ bulan, dari, sampai, sumber: SHE22B.sumber, closing,
      totalSs6: Math.round(totalSs6),
      totalDihitung: dihitung.reduce((a, u) => a + u.qty, 0),
      totalTakeout: takeout.reduce((a, u) => a + u.qty, 0),
      totalBelum: belum.reduce((a, u) => a + u.qty, 0),
      perKlasifikasi: ["PENAMBANGAN", "PENUNJANG", "FASILITAS"].map((k) => perKlas[k]).filter(Boolean),
      perVendor: Object.values(perVendor).sort((a, b) => b.qty - a.qty),
      penerimaanPo: { qty: Math.round(po.qty), trx: po.trx },
      penerimaanNonPo: { qty: Math.round(nonPo.qty), trx: nonPo.trx },
      dihitung, takeout, belum });
  }));

  return r;
}
