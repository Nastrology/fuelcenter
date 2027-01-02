import { Router } from "express";
import { toLedgerInput } from "./fuel.js";
import { ledger, keyAdd } from "./ledger.js";
import * as R from "./reports.js";
import { isDate, rangeError, makassarToday, blockReceivingMode, closingFieldDayError } from "./util.js";
import * as SLA from "./sla.js";
import { computeSlaA2bTrack, computeSlaKategori, computeSlaUnitTransactions, SLA_CATEGORIES } from "./sla_a2b_track.js";
import { portalUnitList } from "./portal.js";
import { buildMaster } from "./presisi_core.js";
import { computeRecvDashboard, validateRecvDashQuery } from "./recv_dashboard.js";
import { computeTangkiDashboard, bolehLihatTangki, tangkiFieldRangeError } from "./tangki_dashboard.js";
import { pasangSensorTangki } from "./intank.js";
import { computeRingkas, ringkasQueryError } from "./recv_ringkas.js";
import { sapGrSheet, materialMap } from "./recv_sap.js";
import { fieldReceiver } from "./receiving.js";
import { canonFt } from "./ftalias.js";
import { appCfg, shiftOf } from "./appcfg.js";
import { discrepancy } from "./discrepancy.js";

const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");
// Tabel/kolom baru belum ada di server (mis. transfers.qty): degrade kosong, jangan 500.
// Input Fuel Truck (/ft) dan laporan lain membaca ledger yang sama.
const missingRel = (e) => e && (e.code === "42P01" || e.code === "42703" || e.code === "42501");
const safeRows = async (pool, sql, params = []) => {
  try { return (await pool.query(sql, params)).rows; }
  catch (e) { if (missingRel(e)) { console.error("report degrade", e.message); return []; } throw e; }
};
const EMPTY_LEDGER = () => ({ trf: [], pen: [], ft: [], snd: [], lok: [], awal: [], sto: [] });
const MAX_RANGE = 93;   // days per ft / flow request (the page asks month-to-date by default); every day is computed in memory

/** Master unit (same query as presisi.js loadMaster, local copy to avoid a require cycle). */
async function loadMasterSla(pool) {
  const units = await safeRows(pool, "SELECT id, kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif FROM units ORDER BY seq");
  const aliases = await safeRows(pool, "SELECT a.seq::int AS seq, a.alias, u.kode_standar, a.catatan FROM unit_aliases a JOIN units u ON u.id = a.unit_id ORDER BY a.seq");
  return buildMaster(units, aliases);
}
/** GENERAL mode only: ADMIN/SCM/GL/VIEWER pass, TRANSFER/RECEIVING get 403 (§8 v1, plan §7.2). */
export const generalOnly = (req, res) => {
  if (req.user.mode !== "GENERAL") { res.status(403).json({ error: "Menu ini hanya untuk Mode General." }); return false; }
  return true;
};
const S1_SQL = `SELECT transaction_id, unit_raw, unit_id, to_char(tanggal,'YYYY-MM-DD') tanggal, shift,
  jam::text jam, volume::float volume, hm::float hm, gas_station, lokasi, fuelman
  FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 ORDER BY unit_raw, tanggal, jam, transaction_id`;
const S2_SQL = `SELECT unit_raw, to_char(tanggal,'YYYY-MM-DD') tanggal, shift, nrp,
  hm_awal::float hm_awal, hm_akhir::float hm_akhir FROM hm_readings WHERE tanggal BETWEEN $1 AND $2`;
async function slaMeta(pool) {
  const m = (await safeRows(pool, "SELECT to_char(min(tanggal),'YYYY-MM-DD') mn, to_char(max(tanggal),'YYYY-MM-DD') mx, array_agg(DISTINCT to_char(tanggal,'YYYY-MM')) months FROM ss6_transactions WHERE coalesce(volume,0) <> 0"))[0] || {};
  const upd = (await safeRows(pool, "SELECT to_char(max(waktu) AT TIME ZONE 'Asia/Makassar','DD/MM/YYYY HH24:MI') u FROM upload_batches"))[0] || {};
  return { months: (m.months || []).sort(), min: m.mn, max: m.mx, updated: upd.u || null };
}
const cleanRow = (r) => {
  const { unitNorm, isDispenser, ...out } = r;
  return out;
};

/* ---------- Report Transaksi Refueling: input APK + ID SS6 dari upload PENGELUARAN SS6 ----------
 * Baris APK (ss6_transactions transaction_id 'APK-…' dan refuel_mirror lama) dicocokkan satu-satu
 * ke baris hasil upload SS6 (batch_id terisi, transaction_id asli SS6). Pasangan yang ketemu memakai
 * Transaction ID SS6-nya; yang tidak ketemu memakai ID FuelCenter FC/FUEL/<yyyymmdd>/<urut 4 digit>,
 * urut kronologis per tanggal di antara yang tidak ketemu. Presisi/upload tidak diubah. */
const refNorm = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const refFt = (v) => refNorm(v).replace(/^FT(?=\d)/, "");
/** Kode FT sistem: FT52533AMM/52533 -> A533, FT52505AMM -> 5601, FT2538 -> 5602. */
export function canonicalFtCode(v) {
  let x = refNorm(v).replace(/^FT/, "");
  x = x.replace(/AMM$/, "");
  if (x === "52505") return "5601";
  if (x === "2538") return "5602";
  const m = /^525(\d\d)$/.exec(x);
  if (m) return "A5" + m[1];
  return x;
}
const refSec = (jam) => {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(jam || ""));
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0)) : null;
};
const refDayAdd = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const refUnitOk = (a, b) =>
  (a.unit_id && b.unit_id && String(a.unit_id) === String(b.unit_id)) || refNorm(a.unit) === refNorm(b.unit);
function refPairScore(a, b) {
  if (!refUnitOk(a, b)) return null;
  if (Math.abs(Number(a.volume) - Number(b.volume)) > 0.01) return null;
  if (canonicalFtCode(a.ft) !== canonicalFtCode(b.ft)) return null;
  if (a.shift && b.shift && Number(a.shift) !== Number(b.shift)) return null;
  const dates = new Set([a.tanggal, a.tanggal_kalender, refDayAdd(a.tanggal, 1)]);
  if (!dates.has(b.tanggal)) return null;
  const sa = refSec(a.jam), sb = refSec(b.jam);
  const jamDiff = sa === null || sb === null ? null : Math.abs(sa - sb);
  const hmOk = a.hm !== null && a.hm !== undefined && b.hm !== null && b.hm !== undefined &&
    Math.abs(Number(a.hm) - Number(b.hm)) <= 0.05;
  // Pasangan harus kuat: jam berdekatan (<= 2 menit) atau HM sama persis.
  if (!(jamDiff !== null && jamDiff <= 120) && !hmOk) return null;
  let score = (jamDiff === null ? 3600 : jamDiff) + (b.tanggal === a.tanggal ? 0 : 86400);
  if (a.hm !== null && a.hm !== undefined && b.hm !== null && b.hm !== undefined && !hmOk) score += 1800;
  if (a.lokasi && b.lokasi && refNorm(a.lokasi) !== refNorm(b.lokasi)) score += 600;
  if (a.fuelman && b.fuelman && refNorm(a.fuelman) !== refNorm(b.fuelman)) score += 300;
  return score;
}
export function matchRefuelTransactions(apkRows, ss6Rows, voidRows, nowMs) {
  const byKey = new Map();
  for (const b of ss6Rows || []) {
    const k = `${canonicalFtCode(b.ft)}|${Math.round(Number(b.volume) * 100)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(b);
  }
  const pairs = [];
  (apkRows || []).forEach((a, ai) => {
    const cands = byKey.get(`${canonicalFtCode(a.ft)}|${Math.round(Number(a.volume) * 100)}`) || [];
    for (const b of cands) {
      const score = refPairScore(a, b);
      if (score !== null) pairs.push({ ai, b, score });
    }
  });
  pairs.sort((x, y) => x.score - y.score || String(x.b.transaction_id).localeCompare(String(y.b.transaction_id)));
  const usedApk = new Set(), usedSs6 = new Set(), matched = new Map();
  for (const p of pairs) {
    if (usedApk.has(p.ai) || usedSs6.has(p.b.transaction_id)) continue;
    usedApk.add(p.ai); usedSs6.add(p.b.transaction_id); matched.set(p.ai, { b: p.b, edit: false });
  }
  // Tahap 2, hanya untuk sisa yang belum berpasangan. Indeks per unit supaya tetap cepat.
  const jd = (a, b) => { const sa = refSec(a.jam), sb = refSec(b.jam); return sa === null || sb === null ? null : Math.abs(sa - sb); };
  const dayOk = (a, b) => new Set([a.tanggal, a.tanggal_kalender, refDayAdd(a.tanggal, 1)]).has(b.tanggal);
  const shiftOk = (a, b) => !(a.shift && b.shift) || Number(a.shift) === Number(b.shift);
  const indexUnit = (list) => {
    const byN = new Map(), byI = new Map();
    for (const b of list) {
      const n = refNorm(b.unit); if (!byN.has(n)) byN.set(n, []); byN.get(n).push(b);
      if (b.unit_id) { const i = String(b.unit_id); if (!byI.has(i)) byI.set(i, []); byI.get(i).push(b); }
    }
    return (a) => [...new Set([...(byN.get(refNorm(a.unit)) || []), ...(a.unit_id ? byI.get(String(a.unit_id)) || [] : [])])];
  };
  const freeOf = indexUnit((ss6Rows || []).filter((b) => !usedSs6.has(b.transaction_id)));
  const stage2 = (kind) => {
    const ps = [];
    (apkRows || []).forEach((a, ai) => {
      if (usedApk.has(ai)) return;
      for (const b of freeOf(a)) {
        if (usedSs6.has(b.transaction_id) || !shiftOk(a, b) || !dayOk(a, b)) continue;
        const d = jd(a, b);
        if (kind === "portal") {
          // Input lewat tombol Portal: portal tidak menyimpan HM dan jamnya jam pengiriman, tetapi unit, volume, FT sama.
          if (b.hm !== null && b.hm !== undefined) continue;
          if (Math.abs(Number(a.volume) - Number(b.volume)) > 0.01 || canonicalFtCode(a.ft) !== canonicalFtCode(b.ft)) continue;
          ps.push({ ai, b, score: d === null ? 86400 : d });
        } else {
          // Diedit admin di portal (volume/FT berubah): jam tetap hampir sama (<= 2 menit).
          if (d === null || d > 120) continue;
          ps.push({ ai, b, score: d });
        }
      }
    });
    ps.sort((x, y) => x.score - y.score || String(x.b.transaction_id).localeCompare(String(y.b.transaction_id)));
    for (const p of ps) {
      if (usedApk.has(p.ai) || usedSs6.has(p.b.transaction_id)) continue;
      usedApk.add(p.ai); usedSs6.add(p.b.transaction_id); matched.set(p.ai, { b: p.b, edit: kind === "edit" });
    }
  };
  stage2("portal"); stage2("edit");
  // Tanda "belum di portal": dicatat TERINPUT di aplikasi tetapi tidak ada pasangannya di data portal hari itu.
  // Dikecualikan: dinolkan admin di portal (baris volume 0), data baru (< 30 menit, belum sempat ditarik), dan
  // hari yang belum punya data portal sama sekali (supaya periode lama tidak ikut terhitung).
  const days = new Set((ss6Rows || []).map((b) => b.tanggal));
  const voidOf = indexUnit(voidRows || []), usedVoid = new Set();
  const now = nowMs === undefined ? Date.now() : nowMs;
  const seq = {};
  const rows = (apkRows || []).map((a, ai) => {
    const m = matched.get(ai), b = m && m.b;
    if (b) {
      const row = { ...a, transaction_id: b.transaction_id, id_sumber: "SS6",
        owner: a.owner || b.owner || "", lokasi: a.lokasi || b.lokasi || "",
        fuelman: a.fuelman || b.fuelman || "", input_by: a.input_by || b.input_by || "" };
      if (m.edit) { row.volume = Number(b.volume); row.ft = b.ft || a.ft; if (row.hm === null || row.hm === undefined) row.hm = b.hm; row.diedit_portal = true; }
      return row;
    }
    seq[a.tanggal] = (seq[a.tanggal] || 0) + 1;
    const out = { ...a, transaction_id: `FC/FUEL/${String(a.tanggal).replace(/-/g, "")}/${String(seq[a.tanggal]).padStart(4, "0")}`,
      id_sumber: "FC", belum_portal: false };
    if (String(a.status || "").toUpperCase() === "TERINPUT" && days.has(a.tanggal)) {
      const v = voidOf(a).find((x) => !usedVoid.has(x.transaction_id) && shiftOk(a, x) && dayOk(a, x) && (jd(a, x) ?? 1e9) <= 120);
      if (v) { usedVoid.add(v.transaction_id); out.batal_portal = true; }
      else {
        const t = Date.parse(`${String(a.tanggal_kalender || a.tanggal)}T${a.jam || "00:00:00"}+08:00`);
        if (!Number.isFinite(t) || now - t >= 30 * 60e3) out.belum_portal = true;
      }
    }
    return out;
  });
  return { rows, ss6: matched.size, sendiri: rows.length - matched.size, matched_ss6_ids: [...usedSs6] };
}

/** Rincian pengeluaran ke unit tanpa dobel: input APK yang sudah ketemu upload SS6 dihitung
 * sekali, input APK yang belum ada di SS6 tetap masuk, dan baris upload SS6 yang tidak ada
 * pasangan APK-nya (mis. data lama) juga masuk. Groundtest bukan transaksi unit, jadi tidak
 * ada di rincian ini. */
export function dedupeRefuelTransactions(apkRows, ss6Rows) {
  const matched = matchRefuelTransactions(apkRows, ss6Rows);
  const used = new Set(matched.matched_ss6_ids || []);
  const uploadedOnly = (ss6Rows || []).filter((x) => !used.has(x.transaction_id))
    .map((x) => ({ ...x, id_sumber: "SS6", sumber: "SS6" }));
  return [...matched.rows, ...uploadedOnly].sort((a, b) =>
    String(a.tanggal).localeCompare(String(b.tanggal)) ||
    String(a.jam || "").localeCompare(String(b.jam || "")) ||
    String(a.transaction_id || "").localeCompare(String(b.transaction_id || "")));
}
/** Kelompok rincian per tanggal+shift untuk satu FT (kode sistem, mis. A533). */
export function ftPengeluaranGroups(rows, code, from, to) {
  const want = canonicalFtCode(code), groups = {};
  for (const x of rows || []) {
    if (x.tanggal < from || x.tanggal > to) continue;
    if (canonicalFtCode(x.ft) !== want) continue;
    const shift = Number(x.shift) || 0;
    if (shift !== 1 && shift !== 2) continue;
    const k = `${x.tanggal}|${shift}`;
    const g = groups[k] || (groups[k] = { tanggal: x.tanggal, shift, total: 0, rows: [] });
    g.total += Number(x.volume) || 0;
    g.rows.push({ transaction_id: x.transaction_id || "", id_sumber: x.id_sumber || "", sumber: x.sumber || "",
      unit: x.unit || "", jam: x.jam || "", volume: Number(x.volume) || 0,
      hm: x.hm === undefined ? null : x.hm, ft: x.ft || "", lokasi: x.lokasi || "",
      fuelman: x.fuelman || "", input_by: x.input_by || "" });
  }
  Object.values(groups).forEach((g) => { g.total = Math.round(g.total * 100) / 100; });
  return groups;
}

/** Muat input APK (ss6_transactions APK- + refuel_mirror lama) dan baris upload SS6
 * untuk rentang tanggal. Dipakai Report Transaksi dan validasi Rekap Fuel Transaksi. */
export async function loadRefuelData(pool, from, to) {
  const toPlus = refDayAdd(to, 1);
  const [ss6All, mirror, aliases, users, voided] = await Promise.all([
    safeRows(pool, `SELECT s.transaction_id, s.unit_raw unit, s.unit_id::text unit_id,
        to_char(s.tanggal,'YYYY-MM-DD') tanggal, s.shift, to_char(s.jam,'HH24:MI:SS') jam,
        s.volume::float volume, s.hm::float hm, s.gas_station ft, s.lokasi, s.fuelman, s.input_by,
        to_char(s.dibuat_pada AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI:SS') created,
        s.batch_id::text batch_id, u.owner,
        (SELECT m.status FROM refuel_mirror m WHERE s.transaction_id LIKE 'APK-%' AND m.client_id = substr(s.transaction_id,5) LIMIT 1) mstatus
      FROM ss6_transactions s LEFT JOIN units u ON u.id = s.unit_id
      WHERE coalesce(s.volume,0) <> 0 AND s.tanggal BETWEEN $1 AND $2
      ORDER BY s.tanggal, s.jam, s.transaction_id`, [from, toPlus]),
    safeRows(pool, `SELECT client_id, to_char(waktu_isi AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI:SS') waktu,
        nrp, ft, cn unit, lokasi, hm::float hm, volume::float volume, status
      FROM refuel_mirror
      WHERE coalesce(volume,0) <> 0 AND upper(coalesce(status,'')) <> 'DIHAPUS DI HP'
        AND date(waktu_isi AT TIME ZONE 'Asia/Makassar') BETWEEN $1 AND $2
      ORDER BY waktu_isi, client_id`, [from, toPlus]),
    safeRows(pool, `SELECT a.alias, a.unit_id::text unit_id, u.owner
      FROM unit_aliases a JOIN units u ON u.id = a.unit_id`),
    safeRows(pool, "SELECT nrp, nama FROM users WHERE nrp IS NOT NULL"),
    safeRows(pool, `SELECT s.transaction_id, s.unit_raw unit, s.unit_id::text unit_id, to_char(s.tanggal,'YYYY-MM-DD') tanggal,
        s.shift, to_char(s.jam,'HH24:MI:SS') jam
      FROM ss6_transactions s WHERE s.volume = 0 AND s.batch_id IS NOT NULL AND s.transaction_id NOT LIKE 'APK-%'
        AND s.tanggal BETWEEN $1 AND $2`, [from, toPlus]),
  ]);
  const aliasMap = new Map(aliases.map((x) => [refNorm(x.alias), x]));
  const userMap = new Map(users.map((x) => [String(x.nrp), x.nama]));
  const enrich = (row) => {
    const al = aliasMap.get(refNorm(row.unit));
    return { ...row, unit_id: row.unit_id || (al && al.unit_id) || null,
      owner: row.owner || (al && al.owner) || "" };
  };
  const apkSs6 = ss6All.filter((x) => String(x.transaction_id).startsWith("APK-") && x.tanggal <= to)
    .map((x) => enrich({ ...x, tanggal_kalender: String(x.created || x.tanggal).slice(0, 10),
      sumber: "APK", status: x.mstatus || "", source_id: String(x.transaction_id).slice(4) }));
  const seen = new Set(apkSs6.map((x) => x.source_id));
  const cfg = await appCfg(pool).catch(() => undefined);
  const apkMirror = [];
  for (const m of mirror) {
    if (!m.waktu || seen.has(String(m.client_id))) continue;
    let when; try { when = shiftOf(m.waktu, cfg); } catch { continue; }
    if (when.tanggal < from || when.tanggal > to) continue;
    apkMirror.push(enrich({ unit: m.unit || "", unit_id: null, tanggal: when.tanggal,
      tanggal_kalender: String(m.waktu).slice(0, 10), shift: when.shift,
      jam: String(m.waktu).slice(11, 19), volume: m.volume, hm: m.hm, ft: m.ft || "",
      lokasi: m.lokasi || "", fuelman: userMap.get(String(m.nrp || "")) || "",
      input_by: m.nrp || "", created: m.waktu, owner: "", sumber: "APK", status: m.status || "",
      source_id: String(m.client_id) }));
  }
  const apk = [...apkSs6, ...apkMirror]
    .sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)) ||
      String(a.jam || "").localeCompare(String(b.jam || "")) ||
      String(a.created || "").localeCompare(String(b.created || "")) ||
      String(a.source_id).localeCompare(String(b.source_id)));
  const uploaded = ss6All.filter((x) => x.batch_id && !String(x.transaction_id).startsWith("APK-"))
    .map((x) => enrich(x));
  return { apk, uploaded, voided: voided.map(enrich) };
}

/** client_id input APK yang tercatat TERINPUT tetapi tidak ada di data portal (hari ini dan hari sebelumnya). */
export async function refuelBelumDiPortal(pool, hari = 3) {
  try {
    const to = makassarToday(), from = refDayAdd(to, -(Math.max(1, hari) - 1));
    const { apk, uploaded, voided } = await loadRefuelData(pool, from, to);
    return matchRefuelTransactions(apk, uploaded, voided).rows.filter((x) => x.belum_portal && x.source_id).map((x) => String(x.source_id));
  } catch { return []; }
}

/** Belum Terkirim yang ternyata sudah ada di data portal (SS6) dalam `hari` terakhir: mirror BELUM/TERTAHAN/
 * DITOLAK SERVER/EDIT ADMIN jadi TERINPUT, antrean ditahan admin jadi TERKIRIM. Hanya baris yang cocok otomatis;
 * baris yang dihapus admin (DIHAPUS ADMIN / DIBATALKAN) tidak disentuh. Tidak pernah melempar. */
export async function tandaiSudahDiPortal(pool, hari = 3) {
  try {
    const to = makassarToday(), from = refDayAdd(to, -(Math.max(1, hari) - 1));
    const { apk, uploaded, voided } = await loadRefuelData(pool, from, to);
    const ids = [...new Set(matchRefuelTransactions(apk, uploaded, voided).rows
      .filter((x) => x.id_sumber === "SS6" && x.source_id).map((x) => String(x.source_id)))];
    if (!ids.length) return 0;
    const m = await pool.query(
      `UPDATE refuel_mirror SET status='TERINPUT' WHERE client_id = ANY($1::text[])
         AND upper(coalesce(status,'')) = ANY($2::text[])`, [ids, ["BELUM TERKIRIM", "TERTAHAN", "DITOLAK SERVER", "EDIT ADMIN"]]);
    await pool.query(
      `UPDATE bbm_review SET status='TERKIRIM', decided_at=now() WHERE client_id = ANY($1::text[]) AND status='MENUNGGU'`, [ids]);
    return m.rowCount || 0;
  } catch (e) { console.error("tandai sudah di portal", e.message); return 0; }
}

/** Validate the /sla/range query (gran D/W/M, shift 1/2/empty, to >= from, max 93 days,
 *  from/to must be YYYY-MM-DD). Returns an Indonesian error message, or null when valid. */
export function validateSlaRangeQuery(q) {
  const { from, to, gran = "D", shift = "" } = q || {};
  if (!isDate(from) || !isDate(to)) return "from and to (YYYY-MM-DD) required";
  if (to < from) return "to harus >= from";
  const re = rangeError(from, to, MAX_RANGE);
  if (re) return re;
  if (!["D", "W", "M"].includes(gran)) return "gran harus D, W, atau M";
  if (shift !== "" && !["1", "2"].includes(String(shift))) return "shift harus 1, 2, atau kosong";
  return null;
}

/** SS6 / SAP per FT, as the old _REKAP_FT / _REKAP_FT_SHIFT sheets (validated against the workbook: 341 + 613 rows, 0 diff). */
export async function loadRekap(pool, from, to) {
  const ss6 = {}, ss6s = {}, ss6Ft = {}, sapFt = {};
  const a = { rows: await safeRows(pool, "SELECT to_char(tanggal,'YYYY-MM-DD') d, upper(gas_station) g, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 GROUP BY 1,2", [from, to]) };
  a.rows.forEach((r) => { const g = canonFt(r.g); ss6[r.d + "|" + g] = (ss6[r.d + "|" + g] || 0) + r.v; ss6Ft[g] = (ss6Ft[g] || 0) + r.v; });
  const b = { rows: await safeRows(pool, "SELECT to_char(tanggal,'YYYY-MM-DD') d, shift, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 AND shift IS NOT NULL GROUP BY 1,2", [from, to]) };
  b.rows.forEach((r) => { ss6s[r.d + "|" + r.shift] = r.v; });
  const c = { rows: await safeRows(pool, "SELECT upper(sloc) s, (-sum(qty))::float v FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 GROUP BY 1", [from, to]) };
  c.rows.forEach((r) => { const s = canonFt(r.s); sapFt[s] = (sapFt[s] || 0) + r.v; });
  return { ss6, ss6s, ss6Ft, sapFt };
}

/** flowmeter vs SS6/SAP per FT over a range (also used by the dashboard) */
export async function flowReport(pool, from, to) {
  const D = await toLedgerInput(pool).catch((e) => { if (missingRel(e)) return EMPTY_LEDGER(); throw e; });
  const recs = D.ft.filter((x) => x.TANGGAL >= from && x.TANGGAL <= to);
  const { ss6Ft, sapFt } = await loadRekap(pool, from, to);
  const upd = (await safeRows(pool, "SELECT to_char(max(waktu) AT TIME ZONE 'Asia/Makassar','DD/MM/YYYY HH24:MI') u FROM upload_batches"))[0] || {};
  return { ...R.flowRange(D, recs, from, to, ss6Ft, sapFt), updated: upd.u };
}

export function reportRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m) => res.status(400).json({ error: m });
  const withLedger = async (from, to, only) => {
    const D = await toLedgerInput(pool).catch((e) => { if (missingRel(e)) { console.error("withLedger degrade", e.message); return EMPTY_LEDGER(); } throw e; });
    if (only) D.sto = D.sto.filter((s) => s.kode === canonFt(only));
    return { D, L: ledger(D, from, to) };
  };

  r.get("/grid", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.grid(D, L, req.query.day, req.query.shift));
  }));
  r.get("/ft", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    let { code, from, to } = req.query;
    if (!code || !isDate(from)) return bad(res, "Pilih FT dan tanggal.");
    if (!isDate(to)) to = from; if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const { D, L } = await withLedger(from, to);
    res.json(R.ftRange(D, L, canonFt(code), from, to));
  }));
  r.get("/daily", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.daily(D, L, req.query.day));
  }));
  r.get("/closing", auth(), wrap(async (req, res) => {
    // Closing Stock dibuka untuk penerima lapangan saja (anak receiving klik menu/report closing);
    // RECEIVING lain (staff/viewer/belum dicentang) tetap 403, mode lain tidak berubah.
    if (!fieldReceiver(req.user) && blockReceivingMode(req, res)) return;
    if (!isDate(req.query.day)) return bad(res, "day (YYYY-MM-DD) required");
    const cErr = closingFieldDayError(req.user, req.query.day);
    if (cErr) return bad(res, cErr);
    if (rangeError(req.query.day, req.query.day)) return bad(res, rangeError(req.query.day, req.query.day));
    const { D, L } = await withLedger(req.query.day, req.query.day);
    res.json(R.closing(D, L, req.query.day));
  }));
  r.get("/stock", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { code, month } = req.query;
    if (!code || !isMonth(month)) return bad(res, "code and month (YYYY-MM) required");
    if (rangeError(`${month}-01`, `${month}-01`)) return bad(res, rangeError(`${month}-01`, `${month}-01`));
    const { D, L } = await withLedger(`${month}-01`, R.lastDayKey(month), String(code).trim().toUpperCase());
    const out = R.stock(D, L, canonFt(code), month);
    if (!out) return res.status(404).json({ error: `Storage ${code} tidak ada di master.` });
    res.json(out);
  }));
  r.get("/monthly", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { month } = req.query;
    if (!isMonth(month)) return bad(res, "month (YYYY-MM) required");
    if (rangeError(`${month}-01`, `${month}-01`)) return bad(res, rangeError(`${month}-01`, `${month}-01`));
    const from = `${month}-01`, to = R.lastDayKey(month);
    const { D, L } = await withLedger(from, to);
    const { ss6, ss6s } = await loadRekap(pool, from, to);
    res.json(R.monthly(D, L, month, ss6, ss6s));
  }));
  // Discrepancy & ITO: hitungan stok per shift satu bulan (patokan Excel closing stock)
  r.get("/discrepancy", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    const { month } = req.query;
    if (!isMonth(month)) return bad(res, "month (YYYY-MM) required");
    const from = `${month}-01`;
    if (rangeError(from, from)) return bad(res, rangeError(from, from));
    const akhir = R.lastDayKey(month), hari = makassarToday(), to = akhir < hari ? akhir : hari;
    if (to < from) return res.json({ month, awal: null, rows: [] });
    const { D, L } = await withLedger(keyAdd(from, -7), to);
    const npo = await safeRows(pool, "SELECT to_char(tanggal,'YYYY-MM-DD') tanggal, shift, unit_sumber, qty::float qty FROM non_po_movements WHERE deleted_at IS NULL AND jenis='PASOK' AND sumber='UNIT' AND tanggal BETWEEN $1 AND $2", [from, to]);
    const ss6 = {};
    if (npo.length) (await safeRows(pool, "SELECT to_char(tanggal,'YYYY-MM-DD') d, shift, gas_station g, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 GROUP BY 1,2,3", [from, to]))
      .forEach((x) => { const k = `${x.d}|${x.shift}|${canonFt(x.g)}`; ss6[k] = (ss6[k] || 0) + x.v; });
    res.json(discrepancy(D, L, month, to, npo, ss6));
  }));
  r.get("/flow", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    let { from, to } = req.query;
    if (!isDate(from)) return bad(res, "Pilih tanggal.");
    if (!isDate(to)) to = from; if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    res.json(await flowReport(pool, from, to));
  }));

  /* ---------- Dashboard Daily v2: SLA per unit (docs/daily-dashboard-plan.md §7.2) ---------- */
  r.get("/sla/meta", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    res.json(await slaMeta(pool));
  }));
  const slaKategoriHandler = (catOf) => wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    const cat = catOf(req);
    if (!SLA_CATEGORIES[cat]) return bad(res, "Kategori SLA tidak dikenal.");
    const [units, aliases, txs, portal] = await Promise.all([
      safeRows(pool, "SELECT id, kode_standar, owner, tipe, jenis, kategori1, kategori2, aktif FROM units WHERE aktif ORDER BY seq"),
      safeRows(pool, "SELECT alias, unit_id FROM unit_aliases"),
      // Data dari portal: baris DA03 hasil tarik portal, unit_raw apa adanya dari portal.
      // Tidak di-JOIN master dulu supaya unit portal yang belum cocok master tetap terlihat.
      safeRows(pool, `SELECT s.transaction_id, s.unit_id, s.unit_raw, to_char(s.tanggal,'YYYY-MM-DD') tanggal, s.shift,
        s.jam::text jam, s.volume::float volume, s.hm::float hm, s.gas_station, s.lokasi, s.fuelman, s.input_by
        FROM ss6_transactions s
        WHERE s.transaction_id LIKE 'DA03/%' AND coalesce(s.volume,0) > 0
        ORDER BY s.tanggal, s.jam`),
      portalUnitList().then((unit) => ({ unit, error: "" }))
        .catch((e) => ({ unit: [], error: String((e && e.message) || e).slice(0, 160) })),
    ]);
    res.json(computeSlaKategori(units, txs, req.query, cat,
      { aliases, portalUnits: portal.unit, portalError: portal.error }));
  });
  r.get("/sla/a2b-track", auth(), slaKategoriHandler(() => "a2b-track"));
  r.get("/sla/kategori", auth(), slaKategoriHandler((req) => String(req.query.cat || "")));
  // Transaksi terakhir satu unit untuk modal detail card SLA (paginasi Show 10-150 di frontend).
  r.get("/sla/kategori/unit", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    const cat = String(req.query.cat || "");
    if (!SLA_CATEGORIES[cat]) return bad(res, "Kategori SLA tidak dikenal.");
    if (!String(req.query.unit || "").trim()) return bad(res, "unit wajib diisi.");
    const [units, aliases, txs] = await Promise.all([
      safeRows(pool, "SELECT id, kode_standar, owner, tipe, jenis, kategori1, kategori2, aktif FROM units WHERE aktif ORDER BY seq"),
      safeRows(pool, "SELECT alias, unit_id FROM unit_aliases"),
      safeRows(pool, `SELECT s.transaction_id, s.unit_id, s.unit_raw, to_char(s.tanggal,'YYYY-MM-DD') tanggal, s.shift,
        s.jam::text jam, s.volume::float volume, s.hm::float hm, s.gas_station, s.lokasi, s.fuelman, s.input_by
        FROM ss6_transactions s
        WHERE s.transaction_id LIKE 'DA03/%' AND coalesce(s.volume,0) > 0
        ORDER BY s.tanggal, s.jam`),
    ]);
    const out = computeSlaUnitTransactions(units, txs, req.query, cat, { aliases });
    if (!out) return res.status(404).json({ error: "Unit tidak ada di kategori SLA ini." });
    res.json(out);
  }));
  r.get("/sla/range", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    let { from, to, gran = "D", kat1 = "", kat2 = "", jenis = "", owner = "", model = "", shift = "", ft = "", q = "", onlyHm = "" } = req.query;
    const vErr = validateSlaRangeQuery(req.query);
    if (vErr) return bad(res, vErr);
    const [ss6, hm, master, meta] = await Promise.all([
      safeRows(pool, S1_SQL, [from, to]),
      safeRows(pool, S2_SQL, [from, to]),
      loadMasterSla(pool), slaMeta(pool),
    ]);
    const out = SLA.computeRange(ss6, hm, master, { from, to, gran, shift: String(shift || ""), ft: String(ft || "") });
    // master-dimension filters + search + onlyHm apply to the computed rows (kat1/kat2 groups:
    // "" = any, "(tanpa kategori)" = empty value, "(belum terdaftar)" = unit_id null)
    const dimMatch = SLA.dimMatch;
    const qn = SLA.normUnit(q);
    let rows = out.rows.filter((x) => {
      if (!dimMatch(kat1, x.kat1, x.terdaftar)) return false;
      if (!dimMatch(kat2, x.kat2, x.terdaftar)) return false;
      if (!dimMatch(jenis, x.kat, x.terdaftar)) return false;
      if (owner && x.owner !== owner) return false;
      if (model && x.model !== model) return false;
      if (onlyHm === "1" && !(x.totalHm > 0)) return false;
      if (qn && SLA.normUnit(x.unit).indexOf(qn) < 0) return false;
      return true;
    });
    res.json({ from, to, gran, periods: out.periods, belumTerdaftar: out.belumTerdaftar,
      rows: rows.map(cleanRow), ft: out.ft, info: out.info, updated: meta.updated, dataMax: meta.max });
  }));
  r.get("/sla/unit/:unit/transactions", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    let { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return bad(res, "from and to (YYYY-MM-DD) required");
    if (to < from) return bad(res, "to harus >= from");
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1), perPage = 100;
    const want = SLA.normUnit(decodeURIComponent(req.params.unit));
    const [ss6, hm] = await Promise.all([safeRows(pool, S1_SQL, [from, to]), safeRows(pool, S2_SQL, [from, to])]);
    const hmIdx = SLA.buildHmIndex(hm);
    const mine = ss6.filter((r) => SLA.normUnit(r.unit_raw) === want);
    // mark abaikan / fromHm per (unit, month), like the reference api_getUnitTransactions
    const byMonth = new Map();
    for (const r of mine) {
      const hmRaw = r.hm == null ? null : Number(r.hm);
      let hmEff = hmRaw, fromHm = false;
      if (!(hmEff > 0)) { const alt = SLA.lookupHm(hmIdx, want, r.tanggal, r.shift); if (alt != null) { hmEff = alt; fromHm = true; } }
      const rec = { key: r.tanggal + " " + (r.jam || "00:00:00") + " " + r.transaction_id, tgl: r.tanggal, vol: Number(r.volume) || 0, hm: hmEff, fromHm, src: r, hmAsli: hmRaw };
      const k = String(r.tanggal).slice(0, 7);
      if (!byMonth.has(k)) byMonth.set(k, []);
      byMonth.get(k).push(rec);
    }
    const all = [];
    for (const recs of byMonth.values()) {
      SLA.computeUnit(recs);
      for (const x of recs) all.push({ tid: x.src.transaction_id, tgl: x.src.tanggal, jam: x.src.jam, shift: x.src.shift,
        liter: Number(x.src.volume) || 0, hmAsli: x.hmAsli, hm: x.hm, fromHm: x.fromHm,
        abaikan: x.hm != null && x.hm > 0 && (!x.inChain || !!x.jump), gs: x.src.gas_station, loc: x.src.lokasi });
    }
    all.sort((a, b) => (a.tgl < b.tgl ? -1 : a.tgl > b.tgl ? 1 : (a.jam === null) - (b.jam === null) || (a.jam < b.jam ? -1 : a.jam > b.jam ? 1 : 0) || (a.tid < b.tid ? -1 : 1)));
    const total = all.length;
    res.json({ total, page, perPage, rows: all.slice((page - 1) * perPage, page * perPage) });
  }));
  r.get("/sla/unit/:unit", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    let { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return bad(res, "from and to (YYYY-MM-DD) required");
    if (to < from) return bad(res, "to harus >= from");
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const want = SLA.normUnit(decodeURIComponent(req.params.unit));
    const [ss6, hm, master] = await Promise.all([
      safeRows(pool, S1_SQL, [from, to]),
      safeRows(pool, S2_SQL, [from, to]),
      loadMasterSla(pool),
    ]);
    const mine = ss6.filter((r) => SLA.normUnit(r.unit_raw) === want);
    if (!mine.length) return res.status(404).json({ error: `Unit ${req.params.unit} tidak ada di rentang ini.` });
    const out = SLA.computeRange(mine, hm, master, { from, to, gran: "D" });
    const row = out.rows[0];
    const daily = out.daily.filter((d) => d.unitNorm === want).sort((a, b) => (a.tgl < b.tgl ? -1 : 1))
      .map((d) => ({ tgl: d.tgl, n: d.n, liter: d.liter, hm: d.hm, awal: d.awal, akhir: d.akhir, buang: d.buang, dariHm: d.dariHm }));
    const byMonth = new Map();
    for (const d of daily) {
      const k = d.tgl.slice(0, 7);
      let m = byMonth.get(k);
      if (!m) { m = { bln: k, n: 0, liter: 0, hmAwal: null, hmAkhir: null, totalHm: 0, dibuang: 0, dariHm: 0 }; byMonth.set(k, m); }
      m.n += d.n; m.liter += d.liter; m.totalHm = Math.round((m.totalHm + d.hm) * 10) / 10; m.dibuang += d.buang; m.dariHm += d.dariHm;
      if (m.hmAwal === null && d.awal !== null) m.hmAwal = d.awal;
      if (d.akhir !== null) m.hmAkhir = d.akhir;
    }
    const monthly = [...byMonth.values()].sort((a, b) => (a.bln < b.bln ? -1 : 1)).map((m) => ({
      ...m, lhm: m.totalHm > 0 ? Math.round((m.liter / m.totalHm) * 100) / 100 : null,
      hml: m.liter > 0 && m.totalHm > 0 ? Math.round((m.totalHm / m.liter) * 1000) / 1000 : null,
      status: SLA.statusOf(m.totalHm > 0 ? Math.round((m.liter / m.totalHm) * 100) / 100 : null, null, m.totalHm, m.n, row.isDispenser),
    }));
    res.json({ unit: row.unit, tipe: row.tipe, model: row.model, owner: row.owner, kat: row.kat,
      kat1: row.kat1, kat2: row.kat2, std: row.std, status: row.status, terdaftar: row.terdaftar, daily, monthly });
  }));
  /* ---------- Dashboard Penerimaan: agregat penerimaan + kualitas (GENERAL saja) ---------- */
  r.get("/penerimaan", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    const vErr = validateRecvDashQuery(req.query);
    if (vErr) return bad(res, vErr);
    res.json(await computeRecvDashboard(pool, req.query));
  }));

  /* ---------- Rekap penerimaan format SAP (GR 101): ADMIN/SCM/GL Mode General + penerima lapangan ---------- */
  r.get("/penerimaan-sap", auth(), wrap(async (req, res) => {
    if (!fieldReceiver(req.user)) {
      if (!generalOnly(req, res)) return;
      if (!["ADMIN", "SCM", "GL"].includes(req.user.role)) return res.status(403).json({ error: "Rekap SAP hanya untuk ADMIN/SCM/GL dan penerima lapangan." });
    }
    const { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return bad(res, "from dan to (YYYY-MM-DD) wajib diisi");
    const re = rangeError(from, to, 93);
    if (re) return bad(res, re);
    const rows = (await pool.query(
      `SELECT r.id, to_char(r.tanggal,'YYYY-MM-DD') tanggal, r.shift, r.transportir, r.driver, r.no_dokumen, r.no_po, r.kapasitas::float kapasitas,
              r.storage, r.jalur, to_char(r.jam_start,'HH24:MI') jam_start, to_char(r.jam_stop,'HH24:MI') jam_stop,
              r.flow_awal::float flow_awal, r.flow_akhir::float flow_akhir, r.qty_flow::float qty_flow, r.approval_gl, t.nopol
         FROM receivings r LEFT JOIN transport_trucks t ON t.id = r.truck_id
        WHERE r.deleted_at IS NULL AND r.tanggal BETWEEN $1 AND $2`, [from, to])).rows;
    const mt = (await pool.query("SELECT upper(kode) k FROM storages WHERE jenis='MAINTANK'")).rows.map((x) => x.k);
    const mat = (await pool.query(
      `SELECT upper(trim(sloc)) sloc, trim(material) material, trim(plant) plant, count(*)::int n FROM sap_movements
        WHERE upper(trim(coalesce(sloc,''))) = ANY($1::text[]) GROUP BY 1,2,3`, [mt])).rows;
    const ids = rows.slice().sort((a, b) => a.tanggal.localeCompare(b.tanggal) || (a.shift || 0) - (b.shift || 0) ||
      String(a.jam_start || "").localeCompare(String(b.jam_start || "")) || String(a.no_dokumen || "").localeCompare(String(b.no_dokumen || ""))).map((x) => x.id);
    res.json({ nama: `GR SAP penerimaan ${from} sd ${to}`, rows: sapGrSheet(rows, materialMap(mat)), ids });
  }));

  /* ---------- Dashboard Tangki Maintank: guard §3 plan dashboard-tangki ----------
     fieldReceiver (FUELMAN RECEIVING boleh_terima) atau GENERAL ADMIN/SCM/GL/VIEWER.
     FUELMAN TRANSFER dan STAFF/VIEWER mode RECEIVING kena 403. */
  r.get("/tangki", auth(), wrap(async (req, res) => {
    if (!bolehLihatTangki(req.user)) return res.status(403).json({ error: "Menu ini hanya untuk penerima lapangan (Mode Receiving) atau Mode General." });
    const vErr = validateRecvDashQuery(req.query);
    if (vErr) return bad(res, vErr);
    const fErr = tangkiFieldRangeError(req.user, req.query);
    if (fErr) return bad(res, fErr);
    res.json(await pasangSensorTangki(pool, await computeTangkiDashboard(pool, req.query)));
  }));

  /* ---------- Ringkasan penerimaan Mode Receiving: per jalur / PO / transportir + deviasi per PO ----------
     Penonton sama dengan Dashboard Tangki (penerima lapangan, atau ADMIN/SCM/GL/VIEWER di Mode General). */
  r.get("/penerimaan-ringkas", auth(), wrap(async (req, res) => {
    if (!bolehLihatTangki(req.user)) return res.status(403).json({ error: "Menu ini hanya untuk penerima lapangan (Mode Receiving) atau Mode General." });
    const vErr = ringkasQueryError(req.query);
    if (vErr) return bad(res, vErr);
    res.json(await computeRingkas(pool, req.query));
  }));

  /* ---------- Validasi Rekap Fuel Transaksi: rincian pengeluaran ke unit per tanggal+shift ----------
     Total pengeluaran flow (qtyFlow) sudah flow akhir-awal-groundtest, jadi pembandingnya
     rincian transaksi unit SS6/input teman tanpa dobel; groundtest di luar validasi. */
  r.get("/ft-pengeluaran", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    let { code, from, to } = req.query;
    if (!code || !isDate(from)) return bad(res, "Pilih FT dan tanggal.");
    if (!isDate(to)) to = from; if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, MAX_RANGE)) return bad(res, rangeError(from, to, MAX_RANGE));
    const { apk, uploaded } = await loadRefuelData(pool, from, to);
    if (apk.length + uploaded.length > 100000) return bad(res, "Data terlalu banyak, persempit rentang tanggal.");
    const groups = ftPengeluaranGroups(dedupeRefuelTransactions(apk, uploaded), code, from, to);
    res.json({ code: canonicalFtCode(code), from, to, groups });
  }));

  /* ---------- Report Transaksi Refueling (input APK, ID SS6 bila ketemu di upload) ---------- */
  r.get("/refueling-transactions", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    let { from, to, shift = "" } = req.query;
    if (!isDate(from)) return bad(res, "Pilih tanggal mulai.");
    if (!isDate(to)) to = from;
    if (to < from) [from, to] = [to, from];
    if (rangeError(from, to, 31)) return bad(res, rangeError(from, to, 31));
    if (shift !== "" && !["1", "2"].includes(String(shift))) return bad(res, "shift harus 1, 2, atau kosong");
    const { apk, uploaded, voided } = await loadRefuelData(pool, from, to);
    if (apk.length > 50000) return bad(res, "Data lebih dari 50.000 transaksi, persempit rentang tanggal.");
    const out = matchRefuelTransactions(apk, uploaded, voided);
    // Unggahan SS6 (termasuk input portal) yang tidak punya pasangan APK ikut tampil, sama seperti dedupeRefuelTransactions.
    const usedSs6 = new Set(out.matched_ss6_ids || []);
    const portalOnly = uploaded.filter((x) => !usedSs6.has(x.transaction_id))
      .map((x) => ({ unit: x.unit, unit_id: x.unit_id, tanggal: x.tanggal, tanggal_kalender: x.tanggal, shift: x.shift,
        jam: x.jam, volume: x.volume, hm: x.hm, ft: x.ft, lokasi: x.lokasi, fuelman: x.fuelman || "", input_by: x.input_by || "",
        created: x.created, owner: x.owner || "", sumber: "SS6", status: "TERINPUT", source_id: x.transaction_id,
        transaction_id: x.transaction_id, id_sumber: "SS6", belum_portal: false, batch_id: x.batch_id }));
    const rows = [...out.rows, ...portalOnly]
      .filter((x) => !shift || Number(x.shift) === Number(shift))
      .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)) ||
        String(b.jam || "").localeCompare(String(a.jam || "")) ||
        String(b.created || "").localeCompare(String(a.created || "")))
      .map(({ source_id, tanggal_kalender, unit_id, batch_id, ...x }) => x);
    // Rekap per FT: terkirim = sudah TERINPUT di SS6; belum terkirim = masih tertahan / ditolak / edit admin
    // (status refuel_mirror, sama dengan menu Belum Terkirim) + antrean ditahan admin (bbm_review MENUNGGU).
    const BELUM = new Set(["BELUM TERKIRIM", "TERTAHAN", "DITOLAK SERVER", "EDIT ADMIN"]);
    const perFt = {};
    const put = (ftRaw, belum, vol) => {
      const k = canonicalFtCode(ftRaw) || "-";
      const g = perFt[k] || (perFt[k] = { ft: k, total: 0, terkirim: 0, belum: 0, liter_terkirim: 0, liter_belum: 0 });
      g.total++; g[belum ? "belum" : "terkirim"]++; g[belum ? "liter_belum" : "liter_terkirim"] += Number(vol) || 0;
    };
    for (const x of rows) put(x.ft, BELUM.has(String(x.status || "").toUpperCase()) || x.belum_portal === true, x.volume);
    const holdRows = await safeRows(pool, `SELECT ft, volume::float volume, to_char(waktu_isi AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI:SS') waktu
        FROM bbm_review WHERE status='MENUNGGU' AND coalesce(volume,0) <> 0 AND waktu_isi IS NOT NULL
          AND date(waktu_isi AT TIME ZONE 'Asia/Makassar') BETWEEN $1 AND $2`, [from, refDayAdd(to, 1)]);
    const cfgRk = await appCfg(pool).catch(() => undefined);
    for (const h of holdRows) {
      let when; try { when = shiftOf(h.waktu, cfgRk); } catch { continue; }
      if (when.tanggal < from || when.tanggal > to || (shift && Number(when.shift) !== Number(shift))) continue;
      put(h.ft, true, h.volume);
    }
    const rekap_ft = Object.values(perFt).sort((a, b) => String(a.ft).localeCompare(String(b.ft), "id", { numeric: true }));
    res.json({ from, to, shift: shift ? Number(shift) : null, rows, rekap_ft,
      terkirim: rekap_ft.reduce((a, g) => a + g.terkirim, 0), belum_terkirim: rekap_ft.reduce((a, g) => a + g.belum, 0),
      total: rows.length,
      id_ss6: rows.filter((x) => x.id_sumber === "SS6").length,
      id_sendiri: rows.filter((x) => x.id_sumber === "FC").length,
      liter: rows.reduce((a, x) => a + (Number(x.volume) || 0), 0) });
  }));

  /* ---------- Fase 4: mirror hari itu (v1 §8.3) ---------- */
  r.get("/daily-mirror", auth(), wrap(async (req, res) => {
    if (!generalOnly(req, res)) return;
    const day = isDate(req.query.day) ? req.query.day : makassarToday();
    const m = (await pool.query(
      `SELECT count(*)::int trx, coalesce(sum(volume),0)::float liter FROM refuel_mirror
        WHERE date(waktu_isi AT TIME ZONE 'Asia/Makassar') = $1`, [day])).rows[0];
    const perFt = (await pool.query(
      `SELECT regexp_replace(upper(coalesce(ft,'')), '^FT', '') ft, count(*)::int trx, coalesce(sum(volume),0)::float liter
         FROM refuel_mirror WHERE date(waktu_isi AT TIME ZONE 'Asia/Makassar') = $1 GROUP BY 1 ORDER BY 3 DESC`, [day])).rows;
    const q = (await pool.query("SELECT count(*)::int menunggu FROM bbm_review WHERE status='MENUNGGU'")).rows[0];
    res.json({ day, trx: m.trx, liter: m.liter, perFt, menunggu: q.menunggu });
  }));
  return r;
}
