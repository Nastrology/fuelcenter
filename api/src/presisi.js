// Presisi SS6-vs-SAP + dashboard (ports of code.gs.txt and apiDashboard_ of Fuel.gs.txt).
// The old sheets _REKAP_UNIT/_FT/_HARIAN/_BELUM are not stored: they are aggregated from ss6_transactions / sap_movements
// (validated against the workbook). Only unit_id is materialised, re-resolved on upload / master change / rebuild.
import { ttdNonPo } from "./nonpo_transaksi.js";
import { Router } from "express";
import crypto from "node:crypto";
import { SIMULASI_SEED } from "./simulasi_seed.js";
import { RKB_SEED } from "./rkb_seed.js";
import * as P from "./presisi_core.js";
import { Bad, isDate, uuidRe, rangeError, blockReceivingMode } from "./util.js";
import { toLedgerInput } from "./fuel.js";
import { ledger, keyAdd } from "./ledger.js";
import { flowReport, loadRefuelData, dedupeRefuelTransactions, canonicalFtCode } from "./report_routes.js";
import { listReceivings, STAFF } from "./receiving.js";
import { toSheet } from "./rpc.js";
import { canonFt, isFtAlias } from "./ftalias.js";
import { pasangSensorSnap } from "./intank.js";
import { photoStore, cleanRel } from "./filestore.js";
import { rkbScriptCfg, rkbScriptEnabled, rkbScriptBody } from "./rkb_script.js";
import { teraQty } from "./tera.js";
const rkbFotoStore = photoStore();

const makassarToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const makassarStamp = () => { const d = new Date(Date.now() + 8 * 3600e3).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };
const N = (v) => (typeof v === "number" && !Number.isNaN(v) ? v : 0);
const flowQty = (a, b) => (a === "" || b === "" || a === null || b === null || a === undefined || b === undefined ? 0 : b - a);
const missingRel = (e) => e && (e.code === "42P01" || e.code === "42703" || e.code === "42501");
// DDL tabel baru bisa ditolak izin (42501) seperti gr_sap: itu bukan 500 generik,
// endpoint degrade / balas 503 dengan migrasi yang harus dijalankan Nanas.
const tableNotReady = (e) => missingRel(e) || (e && e.code === "42501");
// Bagian opsional dashboard: tabel/kolom belum ada (DDL gagal) degrade kosong, bukan 500.
const safeRows = async (pool, sql, params = []) => {
  try { return (await pool.query(sql, params)).rows; }
  catch (e) { if (missingRel(e)) { console.error("dashboard degrade", e.message); return []; } throw e; }
};

/* ---------- tandon (maintank storages) are managed by the admin ---------- */
export async function maintankCodes(q) {
  try { return (await q.query("SELECT kode FROM storages WHERE jenis='MAINTANK' ORDER BY urut NULLS LAST, kode")).rows.map((r) => r.kode); }
  catch (e) { if (missingRel(e)) { console.error("maintankCodes degrade", e.message); return []; } throw e; }
}
const up = (codes) => codes.map((c) => String(c).toUpperCase());

/* ---------- settings ---------- */
export async function getSetting(q, k) {
  try { const r = (await q.query("SELECT value FROM settings WHERE key=$1", [k])).rows[0]; return r ? r.value : null; }
  catch (e) { if (missingRel(e)) { console.error("getSetting degrade", e.message); return null; } throw e; }
}
export async function putSetting(q, k, v) { await q.query("INSERT INTO settings (key, value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [k, JSON.stringify(v)]); }
const setUpdated = (q) => putSetting(q, "UPDATED", makassarStamp());

/* ---------- master + unit resolution ---------- */
export async function loadMaster(q) {
  const units = (await q.query("SELECT id, kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif FROM units ORDER BY seq")).rows;
  const aliases = (await q.query("SELECT a.seq::int AS seq, a.alias, u.kode_standar, a.catatan FROM unit_aliases a JOIN units u ON u.id = a.unit_id ORDER BY a.seq")).rows;
  return P.buildMaster(units, aliases);
}

/** (Re)compute unit_id of every SS6/SAP row from the current master (distinct raw codes only).
 *  Degrade per tabel: tabel/kolom belum ada atau izin ditolak (42P01/42703/42501)
 *  hanya melewati tabel itu — pemanggil (upload yang sudah commit) tidak ikut gagal. */
export async function resolveUnitIds(pool) {
  let M;
  try { M = await loadMaster(pool); }
  catch (e) {
    if (!tableNotReady(e)) throw e;
    console.error("resolveUnitIds degrade master", e.message);
    return { M: P.buildMaster([], []), changed: 0 };
  }
  let changed = 0;
  for (const tbl of ["ss6_transactions", "sap_movements", "hm_readings"]) {
    try {
      const raws = (await pool.query(`SELECT DISTINCT unit_raw FROM ${tbl} WHERE unit_raw IS NOT NULL`)).rows.map((r) => r.unit_raw);
      const ids = raws.map((r) => P.resolveUnit(r, M));
      const res = await pool.query(`UPDATE ${tbl} t SET unit_id = m.id FROM unnest($1::text[], $2::uuid[]) AS m(raw, id) WHERE t.unit_raw = m.raw AND t.unit_id IS DISTINCT FROM m.id`, [raws, ids]);
      changed += res.rowCount;
    } catch (e) {
      if (!tableNotReady(e)) throw e;
      console.error("resolveUnitIds degrade", tbl, e.message);
    }
  }
  return { M, changed };
}

export async function activePeriod(q) {
  const p = await getSetting(q, "PERIODE");
  if (typeof p === "string" && /^\d{4}-\d{2}$/.test(p)) return p;
  const r = (await q.query("SELECT to_char(tanggal,'YYYY-MM') m, count(*) c FROM ss6_transactions WHERE coalesce(volume,0) <> 0 GROUP BY 1 ORDER BY 2 DESC, 1 DESC LIMIT 1")).rows[0];
  return r ? r.m : makassarToday().slice(0, 7);
}

/** rows of the old _REKAP_BELUM: codes that are not in the master list */
async function belumRows(pool, M, from, to) {
  const out = {}, mt = up(await maintankCodes(pool));
  const add = (d, src, asli, hasil, c, lit) => { const k = [d, src, asli, hasil].join("|"); const o = out[k] || (out[k] = [d, src, asli, hasil, 0, 0]); o[4] += c; o[5] += lit; };
  (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, unit_raw, count(*)::int c, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 AND unit_id IS NULL GROUP BY 1,2", [from, to]))
    .rows.forEach((r) => add(r.d, "SS6", P.norm(r.unit_raw), P.lookupStd(r.unit_raw, M), r.c, r.v));
  (await pool.query("SELECT to_char(doc_date,'YYYY-MM-DD') d, unit_raw, count(*)::int c, (-sum(qty))::float v FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 AND unit_id IS NULL AND coalesce(unit_raw,'') <> '' AND upper(trim(coalesce(sloc,''))) <> ALL($3::text[]) GROUP BY 1,2", [from, to, mt]))
    .rows.forEach((r) => { if (P.norm(r.unit_raw)) add(r.d, "SAP", P.norm(r.unit_raw), P.lookupStd(r.unit_raw, M), r.c, r.v); });
  return Object.keys(out).sort().map((k) => out[k]);
}

async function rebuildSummary(pool, M) {
  const periode = await activePeriod(pool);
  const belum = await belumRows(pool, M, periode + "-01", P.lastDayKey(periode));
  const kode = {}; belum.forEach((b) => { kode[b[1] + "|" + b[2]] = 1; });
  const c = (await pool.query("SELECT (SELECT count(*) FROM ss6_transactions WHERE coalesce(volume,0) <> 0)::int s, (SELECT count(*) FROM sap_movements)::int p")).rows[0];
  return { periode, ss6Rows: c.s, sapRows: c.p, belumKode: Object.keys(kode).length };
}

/* ---------- month data (apiMonthData) ---------- */
export async function monthData(pool, monthIn) {
  const mrows = (await pool.query(`SELECT m FROM (SELECT to_char(tanggal,'YYYY-MM') m FROM ss6_transactions WHERE coalesce(volume,0) <> 0 UNION SELECT to_char(doc_date,'YYYY-MM') FROM sap_movements WHERE doc_date IS NOT NULL) x ORDER BY m DESC`)).rows;
  const months = mrows.map((r) => r.m);
  const periode = await activePeriod(pool);
  const month = monthIn && /^\d{4}-\d{2}$/.test(monthIn) ? monthIn : (months.includes(periode) ? periode : (months[0] || periode || ""));
  const M = await loadMaster(pool);
  const idx = {}, units = M.list.map((k, i) => { idx[M.info[k].id] = i; const x = M.info[k]; return [x.c, x.j, x.o, x.t]; });
  const base = { month, months, periode, daysInMonth: month ? Number(P.lastDayKey(month).slice(8, 10)) : 0, maintank: await maintankCodes(pool), units };
  const upd = await getSetting(pool, "UPDATED");
  base.updated = upd || ((await pool.query("SELECT to_char(max(waktu) AT TIME ZONE 'Asia/Makassar','DD/MM/YYYY HH24:MI') u FROM upload_batches")).rows[0].u || "");
  if (!month) return { ...base, ud: [], fd: [], har: [], belum: [] };
  const from = month + "-01", to = P.lastDayKey(month), day = (d) => Number(d.slice(8, 10));

  // per unit per day
  const u6 = (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, unit_id, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 AND unit_id IS NOT NULL GROUP BY 1,2", [from, to])).rows;
  const us = (await pool.query("SELECT to_char(doc_date,'YYYY-MM-DD') d, unit_id, (-sum(qty))::float v FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 AND unit_id IS NOT NULL GROUP BY 1,2", [from, to])).rows;
  const ud = {};
  const addU = (d, id, a, b) => { const k = d + "|" + idx[id]; const o = ud[k] || (ud[k] = [d, idx[id], 0, 0]); o[2] += a; o[3] += b; };
  u6.forEach((r) => addU(r.d, r.unit_id, r.v, 0)); us.forEach((r) => addU(r.d, r.unit_id, 0, r.v));
  const udOut = Object.values(ud).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : P.norm(units[a[1]][0]) < P.norm(units[b[1]][0]) ? -1 : 1)).map((o) => [o[1], day(o[0]), o[2], o[3]]);

  // per gas station per day
  const f6 = (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, trim(gas_station) g, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 GROUP BY 1,2", [from, to])).rows;
  const fs = (await pool.query("SELECT to_char(doc_date,'YYYY-MM-DD') d, trim(coalesce(sloc,'')) g, (-sum(qty))::float v FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 GROUP BY 1,2", [from, to])).rows;
  const fd = {};
  const addF = (d, g, a, b) => { const k = d + "|" + g; const o = fd[k] || (fd[k] = [d, g, 0, 0]); o[2] += a; o[3] += b; };
  f6.forEach((r) => addF(r.d, canonFt(r.g), r.v, 0)); fs.forEach((r) => addF(r.d, canonFt(r.g), 0, r.v));
  const fdOut = Object.keys(fd).sort().map((k) => [fd[k][1], day(fd[k][0]), fd[k][2], fd[k][3]]);

  // per day: trx, SS6 total, SAP non-maintank, SAP maintank
  const h6 = (await pool.query("SELECT to_char(tanggal,'YYYY-MM-DD') d, count(*)::int c, sum(volume)::float v FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 GROUP BY 1", [from, to])).rows;
  const hs = (await pool.query("SELECT to_char(doc_date,'YYYY-MM-DD') d, (-sum(qty) FILTER (WHERE upper(trim(coalesce(sloc,''))) <> ALL($3::text[])))::float nm, (-sum(qty) FILTER (WHERE upper(trim(coalesce(sloc,''))) = ANY($3::text[])))::float mt FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 GROUP BY 1", [from, to, up(await maintankCodes(pool))])).rows;
  const har = {};
  const addH = (d) => har[d] || (har[d] = [d, 0, 0, 0, 0]);
  h6.forEach((r) => { const o = addH(r.d); o[1] += r.c; o[2] += r.v; });
  hs.forEach((r) => { const o = addH(r.d); o[3] += r.nm || 0; o[4] += r.mt || 0; });
  const harOut = Object.keys(har).sort().map((k) => [day(k), har[k][1], har[k][2], har[k][3], har[k][4]]);

  const belum = (await belumRows(pool, M, from, to)).map((b) => [day(b[0]), b[1], b[2], b[3], b[4], b[5]]);
  return { ...base, ud: udOut, fd: fdOut, har: harOut, belum };
}

/* ---------- generic upsert used by the staged upload ---------- */
async function upsert(client, table, cols, conflict, rows, keepExisting = []) {
  let inserted = 0, updated = 0;
  // keepExisting: on conflict, a NULL incoming value keeps the stored one (used by HM: an empty HM Stop
  // must never erase a stored HM Stop — the same segment is sometimes recorded open after it was closed).
  const sets = cols.filter((c) => !conflict.includes(c)).map((c) => keepExisting.includes(c) ? `${c}=COALESCE(EXCLUDED.${c},${table}.${c})` : `${c}=EXCLUDED.${c}`).join(",");
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000), params = [];
    const tuples = part.map((r, ri) => "(" + cols.map((c, ci) => { params.push(r[c]); return `$${ri * cols.length + ci + 1}`; }).join(",") + ")");
    const { rows: out } = await client.query(`INSERT INTO ${table} (${cols.join(",")}) VALUES ${tuples.join(",")} ON CONFLICT (${conflict.join(",")}) DO UPDATE SET ${sets} RETURNING (xmax = 0) AS ins`, params);
    out.forEach((o) => (o.ins ? inserted++ : updated++));
  }
  return { inserted, updated };
}
const SS6_COLS = ["transaction_id", "unit_raw", "material", "tanggal", "shift", "jam", "volume", "hm", "gas_station", "lokasi", "fuelman", "input_by", "dibuat_pada", "batch_id"];

/* ---------- Rekonsiliasi upload SS6 vs input web/APK (aturan satu suara) ----------
 * Input teman-teman di web = data utama harian; SS6 diupload berkala buat validasi.
 * Baris upload SS6 yang ketemu pasangannya di input APK: baris SS6 resmi yang dipakai
 * (termasuk kalau volumenya direvisi), baris APK ditandai batch_id + volume 0 supaya
 * tidak dobel di presisi/flowmeter/SLA dan tidak hidup lagi saat HP kirim ulang.
 * Input APK yang belum ada di SS6 dipertahankan apa adanya; baris SS6 yang belum ada
 * di web ditambah lewat upsert biasa. Pasangan harus kuat: unit + FT sama, tanggal
 * sama (atau SS6 tanggal+1 untuk shift malam), shift sama, dan jam <=2 menit atau
 * HM sama. Volume boleh beda (itu revisi SS6). Satu-satu, skor terbaik menang. */
const ss6Norm = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const ss6Ft = (v) => { let x = ss6Norm(v).replace(/^FT/, "").replace(/AMM$/, "");
  if (x === "52505") return "5601"; if (x === "2538") return "5602";
  const m = /^525(\d\d)$/.exec(x); return m ? "A5" + m[1] : x; };
const ss6Sec = (jam) => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(jam || ""));
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0)) : null; };
const ss6DayAdd = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10); };
export function matchSs6Reconcile(apkRows, ss6Rows) {
  const byKey = new Map();
  for (const b of ss6Rows || []) {
    const k = `${ss6Norm(b.unit)}|${ss6Ft(b.ft)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(b);
    if (b.unit_id) { const k2 = `ID:${b.unit_id}|${ss6Ft(b.ft)}`;
      if (!byKey.has(k2)) byKey.set(k2, []); byKey.get(k2).push(b); }
  }
  const pairs = [];
  (apkRows || []).forEach((a, ai) => {
    const cands = new Set([...(byKey.get(`${ss6Norm(a.unit)}|${ss6Ft(a.ft)}`) || []),
      ...(a.unit_id ? byKey.get(`ID:${a.unit_id}|${ss6Ft(a.ft)}`) || [] : [])]);
    for (const b of cands) {
      if (a.shift && b.shift && Number(a.shift) !== Number(b.shift)) continue;
      if (b.tanggal !== a.tanggal && b.tanggal !== ss6DayAdd(a.tanggal, 1)) continue;
      const sa = ss6Sec(a.jam), sb = ss6Sec(b.jam);
      const jamDiff = sa === null || sb === null ? null : Math.abs(sa - sb);
      const hmOk = a.hm !== null && a.hm !== undefined && b.hm !== null && b.hm !== undefined &&
        Math.abs(Number(a.hm) - Number(b.hm)) <= 0.05;
      if (!(jamDiff !== null && jamDiff <= 120) && !hmOk) continue;
      const volDiff = Math.abs(Number(a.volume) - Number(b.volume));
      // Volume beda jauh tanpa HM sama = ragu, jangan paksa cocok (bisa transaksi lain).
      if (volDiff > 0.01 && !hmOk && volDiff > Math.max(50, Number(a.volume) * 0.25)) continue;
      pairs.push({ ai, b, score: (jamDiff === null ? 3600 : jamDiff) +
        (b.tanggal === a.tanggal ? 0 : 86400) + volDiff });
    }
  });
  pairs.sort((x, y) => x.score - y.score);
  const usedApk = new Set(), usedSs6 = new Set(), out = [];
  for (const p of pairs) {
    if (usedApk.has(p.ai) || usedSs6.has(p.b.transaction_id)) continue;
    usedApk.add(p.ai); usedSs6.add(p.b.transaction_id);
    out.push({ apk_id: apkRows[p.ai].transaction_id, ss6_id: p.b.transaction_id });
  }
  return out;
}
async function reconcileSs6Upload(client, batchId) {
  const cols = `transaction_id, unit_raw unit, unit_id::text unit_id,
    to_char(tanggal,'YYYY-MM-DD') tanggal, shift, to_char(jam,'HH24:MI:SS') jam,
    volume::float volume, hm::float hm, gas_station ft`;
  const apk = (await client.query(`SELECT ${cols} FROM ss6_transactions
    WHERE transaction_id LIKE 'APK-%' AND coalesce(volume,0) <> 0`)).rows;
  if (!apk.length) return 0;
  const ss6 = (await client.query(`SELECT ${cols} FROM ss6_transactions
    WHERE batch_id IS NOT NULL AND transaction_id NOT LIKE 'APK-%' AND coalesce(volume,0) <> 0`)).rows;
  const pairs = matchSs6Reconcile(apk, ss6);
  if (!pairs.length) return 0;
  const res = await client.query(
    `UPDATE ss6_transactions SET volume=0, batch_id=$2
     WHERE transaction_id = ANY($1::text[]) AND coalesce(volume,0) <> 0`,
    [pairs.map((p) => p.apk_id), batchId]);
  return res.rowCount;
}

const SAP_COLS = ["material_document", "doc_item", "material", "plant", "sloc", "mvt_type", "posting_date", "qty", "uom", "amount", "header_text", "user_name", "order_no", "doc_date", "cost_center", "text", "reference", "time_of_entry", "entry_date", "unit_raw", "batch_id"];

/* ---------- dashboard ---------- */
const DASH_DEFAULT_PAKAI = 680000, DASH_DEFAULT_CAP = 545000;
const DASH_DEFAULT = (codes) => ({ pakai: DASH_DEFAULT_PAKAI, cap: Object.fromEntries(codes.map((k) => [k, DASH_DEFAULT_CAP])) });
/**
 * Dashboard config plus provenance. The built-in 680k/day and 545k/tank are
 * placeholders, not official figures: a value only counts as official when
 * an admin saved it through the dashboard/tandon settings (meta flags), or
 * when a stored value differs from the placeholder. Coverage, empty space,
 * capacity % and plan order must stay marked invalid until then.
 */
export async function dashCfg(q) {
  const codes = await maintankCodes(q), def = DASH_DEFAULT(codes);
  const raw = await getSetting(q, "DASH_CFG"), v = raw && typeof raw === "object" ? raw : {};
  const meta = v.meta && typeof v.meta === "object" ? v.meta : {};
  const metaCap = meta.capResmi && typeof meta.capResmi === "object" ? meta.capResmi : {};
  if (v.pakai) def.pakai = Number(v.pakai);
  if (v.cap) Object.keys(v.cap).forEach((k) => { def.cap[k] = Number(v.cap[k]) || 0; });
  const pakaiResmi = meta.pakaiResmi === true ||
    (v.pakai !== undefined && Number(v.pakai) > 0 && Number(v.pakai) !== DASH_DEFAULT_PAKAI);
  const capResmi = Object.fromEntries(codes.map((k) => [k,
    metaCap[k] === true || !!(v.cap && v.cap[k] !== undefined && Number(v.cap[k]) > 0 && Number(v.cap[k]) !== DASH_DEFAULT_CAP)]));
  def.meta = { pakaiResmi, capResmi };
  def.validity = { pakaiResmi, capResmi,
    kapasitasResmi: codes.length > 0 && codes.every((k) => capResmi[k] && def.cap[k] > 0),
    sumber: raw ? "DASH_CFG tersimpan" : "default sistem (belum ada DASH_CFG)" };
  return def;
}
/** Strip computed validity before persisting DASH_CFG (meta provenance is kept). */
export function dashCfgForSave(c) { const { validity, ...out } = c || {}; return out; }

/** Stok laporan WA Opening/Closing = aktual sounding akhir shift (Josep, 29 Des 2026).
 *  Closing memakai sounding shift itu; Opening memakai Closing shift sebelumnya.
 *  Tangki tanpa sounding sementara memakai stok administrasi dan kodenya
 *  dikembalikan di tanpaSounding supaya layar bisa memberi tahu. */
export function laporanStock(sto, L, tanggal, shift, jenis) {
  const dari = jenis === "CLOSING" ? { tanggal, shift }
    : shift === 2 ? { tanggal, shift: 1 } : { tanggal: keyAdd(tanggal, -1), shift: 2 };
  const stock = { mt: 0, fs10: 0, ft: 0 }, tanpaSounding = [];
  sto.forEach((st) => {
    const sl = (L[st.kode] || { slots: [] }).slots.filter((o) => o.d === dari.tanggal && o.s === dari.shift);
    if (!sl.length) return;
    const last = sl[sl.length - 1]; let q = "";
    sl.forEach((o) => { if (o.qty !== "" && o.qty != null) q = o.qty; });   // sama dengan posisi stok dashboard
    const ada = q !== "";
    if (!ada && Math.round(last.akhir || 0) !== 0) tanpaSounding.push(st.kode);
    const val = ada ? N(q) : last.akhir || 0;
    if (st.jenis === "MAINTANK") stock.mt += val;
    else if (st.jenis === "FS10") stock.fs10 += val;
    else stock.ft += val;
  });
  return { stock, dari, tanpaSounding };
}

const DASH_MAX_DAYS = 400;
/** Batas status coverage utama (hari): Aman >= 5, Waspada >= 3, Kritis < 3. Satu batas untuk semua halaman. */
export const COVERAGE_BATAS = { aman: 5, waspada: 3 };
export function coverageStatus(hari) {
  if (hari === null || hari === undefined || !isFinite(hari)) return "TIDAK VALID";
  return hari >= COVERAGE_BATAS.aman ? "AMAN" : hari >= COVERAGE_BATAS.waspada ? "WASPADA" : "KRITIS";
}
/**
 * Satu sumber hitungan utama. Murni (tanpa DB) supaya bisa dites.
 * penRows: baris penerimaan (qty_flow/vol_tera/kapasitas=qty DO/dev_actual/dev_do/transportir).
 * Basis Joseph: total penerimaan = quantity flow; tera & DO pembanding deviasi
 * (deviasi tera = tera - flow, deviasi DO = flow - DO); vendor dari quantity flow.
 * Stok administrasi dari ledger (snap.admin), stok aktual sounding terpisah,
 * selisih = aktual - administrasi. Coverage = stok administrasi semua storage
 * dibagi pemakaian resmi per hari (cfg.pakai), batas COVERAGE_BATAS.
 */
export function utamaHitung(x) {
  const num = (v) => Number(v) || 0;
  const vendor = { PPN: 0, SADP: 0, PPI: 0, LAINNYA: 0 };
  let flow = 0, tera = 0, qtyDo = 0, devTera = 0, devDo = 0, nDevTera = 0, nDevDo = 0;
  (x.penRows || []).forEach((r) => {
    const q = num(r.qty_flow !== undefined && r.qty_flow !== null && r.qty_flow !== "" ? r.qty_flow : flowQty(r.flow_awal, r.flow_akhir));
    flow += q;
    const v = String(r.transportir || "").trim().toUpperCase();
    vendor[v === "PPN" || v === "SADP" || v === "PPI" ? v : "LAINNYA"] += q;
    if (r.vol_tera !== null && r.vol_tera !== undefined && r.vol_tera !== "") tera += num(r.vol_tera);
    if (r.kapasitas !== null && r.kapasitas !== undefined && r.kapasitas !== "") qtyDo += num(r.kapasitas);
    if (r.dev_actual !== null && r.dev_actual !== undefined && r.dev_actual !== "") { devTera += num(r.dev_actual); nDevTera++; }
    if (r.dev_do !== null && r.dev_do !== undefined && r.dev_do !== "") { devDo += num(r.dev_do); nDevDo++; }
  });
  const transferQty = (x.trf || []).reduce((a, r) => a + flowQty(r.START_FLOW, r.END_FLOW), 0);
  const pengeluaranFlowFt = (x.perFt || []).reduce((a, f) => a + num(f.flow), 0);
  const stok = { administrasi: 0, maintank: 0, fs10: 0, ft: 0, aktualSounding: 0, administrasiPadaSounding: 0, nSounding: 0, nStorage: 0, melebihiKapasitas: [] };
  (x.snap || []).forEach((o) => {
    stok.administrasi += num(o.admin); stok.nStorage++;
    if (o.jenis === "MAINTANK") stok.maintank += num(o.admin);
    else if (o.jenis === "FS10") stok.fs10 += num(o.admin);
    else stok.ft += num(o.admin);
    if (o.snd !== "" && o.snd !== null && o.snd !== undefined) {
      stok.aktualSounding += num(o.snd); stok.administrasiPadaSounding += num(o.admin); stok.nSounding++;
    }
    if (o.jenis === "MAINTANK" && o.capValid && num(o.cap) > 0 && num(o.admin) > num(o.cap))
      stok.melebihiKapasitas.push({ kode: o.kode, administrasi: num(o.admin), kapasitas: num(o.cap), lebih: num(o.admin) - num(o.cap) });
  });
  stok.selisih = stok.nSounding ? stok.aktualSounding - stok.administrasiPadaSounding : null;
  const pakai = num(x.cfg && x.cfg.pakai);
  const hari = pakai > 0 ? stok.administrasi / pakai : null;
  const k = (d, s) => (d ? d + "|" + s : "");
  const sk = k(x.pos && x.pos.d, x.pos && x.pos.s), s6 = x.ss6Max ? k(x.ss6Max.d, x.ss6Max.s) : "";
  const cutK = sk && s6 ? (s6 < sk ? s6 : sk) : sk, ca = cutK.split("|");
  const cut = { d: ca[0] || "", s: Number(ca[1]) || 0 };
  return {
    basis: "Penerimaan quantity flow (tera sounding & quantity DO pembanding deviasi); transfer flow awal/akhir; stok administrasi ledger vs stok aktual sounding terpisah",
    periode: { from: x.from, to: x.to },
    cut, sementara: !!cut.d && (x.to > cut.d || (x.to === cut.d && cut.s < 2)),
    sapMax: x.sapMax || "",
    penerimaan: { quantityFlow: flow, teraSounding: tera, quantityDo: qtyDo,
      deviasiTera: nDevTera ? devTera : null, deviasiDo: nDevDo ? devDo : null, vendor, ritase: (x.penRows || []).length },
    transfer: { quantity: transferQty, n: (x.trf || []).length },
    pengeluaran: { flowFt: pengeluaranFlowFt, ss6: num(x.pengeluaranSs6) },
    stok,
    coverage: { hari, status: x.valid === false ? "TIDAK VALID" : coverageStatus(hari),
      stokDasar: stok.administrasi, dasar: "stok administrasi semua storage",
      pemakaianPerHari: pakai, batas: COVERAGE_BATAS,
      rataPengeluaranFtShift1: x.avg1n ? num(x.avg1) : null },
  };
}
/** user (U1): pemanggil non-STAFF/non-VIEWER hanya melihat pen miliknya (filter server-side, sebelum toSheet). */
export async function dashboard(pool, fromIn, toIn, user = null) {
  const cfg = await dashCfg(pool), today = makassarToday();
  let fromKey = isDate(fromIn) ? fromIn : today, toKey = isDate(toIn) ? toIn : fromKey;
  if (toKey < fromKey) [fromKey, toKey] = [toKey, fromKey];
  const rerr = rangeError(fromKey, toKey, DASH_MAX_DAYS); if (rerr) throw new Bad(rerr);   // each day is computed in memory
  const D = await toLedgerInput(pool), MT = Object.fromEntries(D.sto.filter((s) => s.jenis === "MAINTANK").map((s) => [s.kode, 1]));
  /* headline: latest stock position (last shift that has a sounding) */
  const L = ledger(D, keyAdd(today, -45), today);
  let pos = "";
  Object.keys(L).forEach((c) => L[c].slots.forEach((o) => { if (o.qty !== "" && o.qty !== null) { const k = o.d + "|" + o.s; if (k > pos) pos = k; } }));
  if (!pos) pos = today + "|1";
  const pd = pos.split("|")[0], ps = Number(pos.split("|")[1]), yest = keyAdd(today, -1), w7 = keyAdd(today, -7);
  const snap = [], o1d = {}; let out1 = 0;
  D.sto.forEach((st) => {
    const sl = (L[st.kode] || { slots: [] }).slots;
    if (!MT[st.kode]) sl.forEach((o) => {
      if (o.d === yest && o.s === 1) out1 += N(o.qtyFlow);
      if (o.s === 1 && o.d >= w7 && o.d < today && N(o.qtyFlow)) o1d[o.d] = (o1d[o.d] || 0) + N(o.qtyFlow);
    });
    const at = sl.filter((o) => o.d === pd && o.s === ps); if (!at.length) return;
    const last = at[at.length - 1];
    /* Actual Stock = sounding terakhir pada/sebelum posisi (pd|ps), bukan hanya
       slot posisi persis: pos adalah sounding terakhir storage mana pun, jadi
       shift berjalan yang belum sounding maintank (mis. 30 Des shift 1) tetap
       menampilkan sounding terakhirnya (29 Des shift 2) beserta tanggal+shift,
       sama seperti tabel All Fuel Storage yang terbawa (qtyCarried). */
    let q = "", qd = "", qs = 0;
    sl.forEach((o) => { if ((o.d < pd || (o.d === pd && o.s <= ps)) && o.qty !== "" && o.qty !== null) { q = o.qty; qd = o.d; qs = o.s; } });
    if (!st.aktif && !last.akhir && q === "") return;
    snap.push({ kode: st.kode, jenis: st.jenis, admin: last.akhir, snd: q, sndD: qd, sndS: qs,
      sndCarried: q !== "" && (qd !== pd || qs !== ps), cap: MT[st.kode] ? cfg.cap[st.kode] || 0 : 0,
      capValid: MT[st.kode] ? !!(cfg.validity && cfg.validity.capResmi[st.kode]) : false });
  });
  await pasangSensorSnap(pool, snap, D);   // pembanding saja, tidak masuk hitungan di bawah
  /* period */
  const Lp = ledger(D, fromKey, toKey), days = [];
  for (let d = fromKey; d <= toKey && days.length < 400; d = keyAdd(d, 1)) days.push(d);
  const dayIdx = {}; days.forEach((k, i) => { dayIdx[k] = i; });
  const outDay = days.map(() => [0, 0]), inDay = days.map(() => 0), mov = [], perFt = [], devSeries = [];
  D.sto.forEach((st) => {
    const sl = (Lp[st.kode] || { slots: [] }).slots; if (!sl.length) return;
    const r = { kode: st.kode, jenis: st.jenis, awal: sl[0].awal, terima: 0, keluar: 0, akhir: sl[sl.length - 1].akhir, snd: "", dev: "" };
    let flow = 0, gt = 0;
    sl.forEach((o) => {
      r.terima += N(o.terima); r.keluar += N(o.keluar);
      if (o.qty !== "" && o.qty !== null) { r.snd = o.qty; r.dev = o.dev; }
      if (!MT[st.kode]) { flow += N(o.qtyFlow); gt += N(o.ground); const i = dayIdx[o.d]; if (i !== undefined) outDay[i][o.s - 1] += N(o.qtyFlow); }
    });
    if (!st.aktif && !r.terima && !r.keluar && !r.akhir) return;
    mov.push(r);
    { const out = days.map(() => 0), dev = days.map(() => null);
      sl.forEach((o) => { const i = dayIdx[o.d]; if (i === undefined) return;
        out[i] += MT[st.kode] ? N(o.keluar) : N(o.qtyFlow);
        if (o.qty !== "" && o.qty !== null && o.dev !== "" && o.dev !== null) dev[i] = Number(o.dev); });
      devSeries.push({ kode: st.kode, jenis: st.jenis, out, dev }); }
    if (!MT[st.kode] && (flow || gt)) perFt.push({ kode: st.kode, flow, ground: gt });
  });
  const mineId = user && !STAFF.includes(user.role) && user.role !== "VIEWER" ? user.id : null;  // VIEWER seperti STAFF (V4)
  let penRows = [];
  try { penRows = await listReceivings(pool, fromKey, toKey, mineId); }
  catch (e) { if (!missingRel(e)) throw e; console.error("dashboard degrade pen", e.message); }
  const pen = penRows.map((r) => {
    // One definition everywhere: transportir on the receiving transaction
    // (same as Monthly / Dashboard Penerimaan), not the PO supplier master.
    const x = toSheet("PENERIMAAN", r); x.SUP = String(r.transportir || "").trim().toUpperCase() || "LAINNYA";
    const i = dayIdx[r.tanggal]; if (i !== undefined) inDay[i] += flowQty(r.flow_awal, r.flow_akhir);
    return x;
  });
  const trf = (await safeRows(pool, "SELECT x.*, cu.nama AS created_by_name, uu.nama AS updated_by_name FROM transfers x LEFT JOIN users cu ON cu.id=x.created_by LEFT JOIN users uu ON uu.id=x.updated_by WHERE x.deleted_at IS NULL AND x.tanggal BETWEEN $1 AND $2 ORDER BY x.tanggal, x.shift, x.pengisian", [fromKey, toKey]))
    .map((r) => toSheet("TRANSFER", r));
  let flowm = null; try { flowm = await flowReport(pool, fromKey, toKey); } catch { flowm = null; }
  /* presisi SS6 vs SAP per day, per unit */
  const pre = { ss6: 0, sap: 0, days: 0, ok: 0 }, byDay = {}, bad = new Set();
  (await safeRows(pool, `SELECT to_char(d,'YYYY-MM-DD') d, unit_id, sum(s)::float s, sum(a)::float a FROM (
      SELECT tanggal d, unit_id, volume s, 0 a FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 AND unit_id IS NOT NULL
      UNION ALL SELECT doc_date, unit_id, 0, -qty FROM sap_movements WHERE doc_date BETWEEN $1 AND $2 AND unit_id IS NOT NULL) x GROUP BY 1,2`, [fromKey, toKey]))
    .forEach((r) => {
      pre.ss6 += r.s; pre.sap += r.a;
      const b = byDay[r.d] || (byDay[r.d] = { s: 0, a: 0 }); b.s += r.s; b.a += r.a;
      if (Math.round(r.s) !== Math.round(r.a)) bad.add(r.unit_id);
    });
  Object.keys(byDay).forEach((k) => { pre.days++; if (Math.round(byDay[k].s - byDay[k].a) === 0) pre.ok++; });
  pre.nUnits = bad.size;
  const expired = (await safeRows(pool, "SELECT nopol, no_lambung, masa_valid FROM transport_trucks WHERE masa_valid < $1::date ORDER BY masa_valid", [today]))
    .map((u) => ({ nopol: u.nopol, lambung: u.no_lambung, valid: u.masa_valid }));
  const nd1 = Object.keys(o1d).length, avg1 = nd1 ? Object.keys(o1d).reduce((a, k) => a + o1d[k], 0) / nd1 : 0;
  /* Headline validity: coverage / empty space / capacity % / plan order are
     only meaningful on a reconciled (non-negative) book stock with official
     daily usage + maintank capacities. Until then the page must mark them
     invalid instead of presenting e.g. -0,6 hari or a 6,4 jt L plan order. */
  const adminTotal = snap.reduce((a, o) => a + o.admin, 0);
  const maintankAdmin = snap.filter((o) => o.jenis === "MAINTANK").reduce((a, o) => a + o.admin, 0);
  const reasons = [];
  if (adminTotal < 0) reasons.push("stok administrasi total negatif (belum rekonsiliasi)");
  if (maintankAdmin < 0) reasons.push("stok administrasi maintank negatif (belum rekonsiliasi)");
  if (!cfg.validity.pakaiResmi) reasons.push("pemakaian harian masih default sistem, belum resmi");
  if (!cfg.validity.kapasitasResmi) reasons.push("kapasitas maintank masih default sistem, belum resmi");
  const headlineValid = reasons.length === 0;
  const maxDate = (rows, k) => rows.reduce((a, r) => (r[k] && r[k] > a ? r[k] : a), "");
  /* tanggal tutup data (read-only): last SS6 day+shift and last SAP day already uploaded, so the page can tell
     which shifts are complete. Nothing is written; a missing table just leaves the field empty. */
  const ss6Last = (await safeRows(pool, `SELECT to_char(tanggal,'YYYY-MM-DD') d, max(coalesce(shift,2))::int s FROM ss6_transactions
      WHERE tanggal = (SELECT max(tanggal) FROM ss6_transactions WHERE tanggal <= $1::date) GROUP BY 1`, [today]))[0] || null;
  const sapLast = (await safeRows(pool, "SELECT to_char(max(doc_date),'YYYY-MM-DD') d FROM sap_movements WHERE doc_date <= $1::date", [today]))[0] || null;
  /* SATU SUMBER HITUNGAN UTAMA (revisi satu sumber, cache r): angka utama periode
     dihitung sekali di server dari basis Joseph — penerimaan quantity flow
     (tera sounding & quantity DO hanya pembanding deviasi), vendor PPN/SADP/PPI
     dari quantity flow, transfer dari flow awal/akhir, stok administrasi =
     stok awal administrasi + penerimaan quantity flow - pengeluaran (ledger),
     dibandingkan dengan stok aktual sounding (selisih = aktual - administrasi).
     Halaman menampilkan objek ini, tidak menghitung ulang rumus sendiri. */
  const ss6Tot = (await safeRows(pool, `SELECT coalesce(sum(volume),0)::float v FROM ss6_transactions
      WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2`, [fromKey, toKey]))[0] || { v: 0 };
  const utama = utamaHitung({ penRows, trf, perFt, snap, cfg, pos: { d: pd, s: ps },
    ss6Max: ss6Last && ss6Last.d ? { d: ss6Last.d, s: Number(ss6Last.s) || 2 } : null,
    sapMax: sapLast && sapLast.d ? sapLast.d : "", from: fromKey, to: toKey,
    pengeluaranSs6: Number(ss6Tot.v) || 0, avg1, avg1n: nd1, valid: headlineValid });
  return { today, cfg, utama, pos: { d: pd, s: ps }, yest, out1, avg1, avg1n: nd1, snap, from: fromKey, to: toKey, days, inDay, outDay, mov, perFt, devSeries, pen, trf, flow: flowm, pre, expired,
    validity: { valid: headlineValid, coverageValid: headlineValid, planValid: headlineValid, emptyValid: headlineValid,
      reasons, adminTotal, maintankAdmin, pakaiResmi: cfg.validity.pakaiResmi, kapasitasResmi: cfg.validity.kapasitasResmi },
    context: { pos: { d: pd, s: ps }, from: fromKey, to: toKey,
      penMax: maxDate(pen, "TANGGAL"), trfMax: maxDate(trf, "TANGGAL"),
      ss6Max: ss6Last && ss6Last.d ? { d: ss6Last.d, s: Number(ss6Last.s) || 2 } : null, sapMax: sapLast && sapLast.d ? sapLast.d : "",
      source: "Posisi stok = ledger s/d sounding terakhir; analisa periode = penerimaan flowmeter per transportir, pengeluaran flowmeter FT, transfer stock" } };
}

/* ---------- router ---------- */
export function presisiRouter({ pool, auth, wrap }) {
  const r = Router();
  // admin actions: ADMIN/SCM/GL accounts, and only in General mode (as session_(token, true) did)
  const admin = [auth("ADMIN", "SCM", "GL"), (req, res, next) => (req.user.mode !== "GENERAL" ? res.status(403).json({ error: "Login dengan Mode General untuk melakukan ini." }) : next())];
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  // Upload SS6/SAP/HM saat tabelnya belum siap: 503 + migrasi, bukan 500 generik.
  const uploadNotReady = (res, apa, mig) => res.status(503).json({ error: `Tabel ${apa} belum ada dan server tidak bisa mengaksesnya. Minta Nanas jalankan migrasi ${mig} lalu coba lagi.` });

  r.get("/month", auth(), wrap(async (req, res) => { if (blockReceivingMode(req, res)) return; res.json(await monthData(pool, req.query.month)); }));

  // Form Rekapan Refueling Unit (PPA-LAC-F-FALOG-01A): satu FT, satu tanggal, satu shift.
  // Auto-carry closing sebelumnya (Ocep 30 Des): flow awal = flow akhir FT shift
  // sebelumnya, sounding/stock awal = sounding akhir actual sebelumnya; yang diisi
  // fuelman hanya sounding akhir. Penerimaan otomatis dari nyetok/transfer masuk
  // ke FT (transfers ke=FT) + Non-PO PASOK shift itu. Flow jalur transfer BUKAN
  // flow FT, tidak dipakai jadi flow awal/akhir form.
  const rekFtHitung = async (ft, tanggal, shift) => {
    // transfers.qty (manual, flow kosong) bisa belum ada di server: fallback aman
    // tanpa kolom itu, jangan 500. Penerimaan per baris: flow ada ? selisih flow : qty.
    let trf;
    try {
      trf = (await pool.query(
        `SELECT dari, pengisian, flow_awal::float fa, flow_akhir::float fb, qty::float q, snd_awal::float sa, qty_awal::float qa,
                snd_akhir::float sb, qty_akhir::float qb
           FROM transfers WHERE deleted_at IS NULL AND upper(ke)=$1 AND tanggal=$2 AND shift=$3
          ORDER BY pengisian, created_at`, [ft, tanggal, shift])).rows;
    } catch (e) {
      if (!tableNotReady(e)) throw e;
      try {
        trf = (await pool.query(
          `SELECT dari, pengisian, flow_awal::float fa, flow_akhir::float fb, NULL::float q, snd_awal::float sa, qty_awal::float qa,
                  snd_akhir::float sb, qty_akhir::float qb
             FROM transfers WHERE deleted_at IS NULL AND upper(ke)=$1 AND tanggal=$2 AND shift=$3
            ORDER BY pengisian, created_at`, [ft, tanggal, shift])).rows;
      } catch (e2) { if (!tableNotReady(e2)) throw e2; console.error("rekapan-ft degrade transfers", e2.message); trf = []; }
    }
    // Non-PO PASOK langsung ke FT ikut penerimaan form (tabel belum ada: degrade 0).
    let pasokNonPo = 0;
    try {
      pasokNonPo = Number((await pool.query(
        `SELECT coalesce(sum(qty),0)::float q FROM non_po_movements
          WHERE deleted_at IS NULL AND jenis='PASOK' AND upper(ke)=$1 AND tanggal=$2 AND shift=$3`,
        [ft, tanggal, shift])).rows[0].q) || 0;
    } catch (e) { if (!tableNotReady(e)) throw e; console.error("rekapan-ft degrade nonpo", e.message); }
    const rep = (await pool.query(
      `SELECT pengisian, transfer_in::float ti, flow_awal::float fa, flow_akhir::float fb,
              sounding::float snd, sounding_qty::float sq
         FROM ft_reports WHERE deleted_at IS NULL AND upper(ft)=$1 AND tanggal=$2 AND shift=$3
        ORDER BY pengisian`, [ft, tanggal, shift])).rows;
    // Isi form = pengeluaran INPUTAN hari ini (APK fuelman: ss6 APK- +
    // refuel_mirror) dicocokkan upload SS6 tanpa dobel — sama persis rincian
    // Report Transaksi. Query ss6 mentah lama melewatkan input mirror yang
    // belum jadi baris SS6 dan bisa dobel APK+upload.
    const ref = await loadRefuelData(pool, tanggal, tanggal).catch((e) => {
      console.error("rekapan-ft degrade refuel", e.message); return { apk: [], uploaded: [] }; });
    const ss6 = dedupeRefuelTransactions(ref.apk, ref.uploaded)
      .filter((x) => x.tanggal === tanggal && Number(x.shift) === shift
        && canonicalFtCode(x.ft) === canonicalFtCode(ft))
      .map((x) => ({ unit: x.unit, hm: x.hm, v: Number(x.volume) || 0,
        jam: String(x.jam || "").slice(0, 5), lokasi: x.lokasi || "", fuelman: x.fuelman || "" }));
    const first = (rows, k) => { const r = rows.find((x) => x[k] !== null && x[k] !== undefined); return r ? r[k] : null; };
    const last = (rows, k) => { const r = [...rows].reverse().find((x) => x[k] !== null && x[k] !== undefined); return r ? r[k] : null; };
    const penerimaan = trf.reduce((a, r) => a +
      (r.fa !== null && r.fa !== undefined && r.fb !== null && r.fb !== undefined ? r.fb - r.fa : Number(r.q) || 0), 0) + pasokNonPo;
    const pengeluaran = ss6.reduce((a, r) => a + (r.v || 0), 0);
    const lengkap = rep.some((r) => r.fb !== null && r.fb !== undefined && Number(r.fb) !== 0);
    // Closing sebelumnya: flow akhir FT + sounding akhir actual (form rekapan
    // yang diisi fuelman, atau ft_reports) pada slot sebelum tanggal+shift ini.
    const sebelum = "(tanggal < $2 OR (tanggal = $2 AND shift < $3))";
    const prevFlow = (await pool.query(
      `SELECT to_char(tanggal,'YYYY-MM-DD') d, shift s, flow_akhir::float fb FROM ft_reports
        WHERE deleted_at IS NULL AND upper(ft)=$1 AND ${sebelum} AND flow_akhir IS NOT NULL
        ORDER BY tanggal DESC, shift DESC, pengisian DESC LIMIT 1`, [ft, tanggal, shift])).rows[0] || null;
    let prevSnd = null;
    try {
      prevSnd = (await pool.query(
        `SELECT d, s, snd, sq FROM (
           SELECT to_char(tanggal,'YYYY-MM-DD') d, shift s, sounding_closing::float snd, sounding_qty::float sq
             FROM rekapan_forms WHERE upper(ft)=$1 AND ${sebelum} AND sounding_qty IS NOT NULL
           UNION ALL
           SELECT to_char(tanggal,'YYYY-MM-DD'), shift, sounding::float, sounding_qty::float
             FROM ft_reports WHERE deleted_at IS NULL AND upper(ft)=$1 AND ${sebelum} AND sounding_qty IS NOT NULL
         ) x ORDER BY d DESC, s DESC LIMIT 1`, [ft, tanggal, shift])).rows[0] || null;
    } catch (e) {
      if (!tableNotReady(e)) throw e;
      prevSnd = (await pool.query(
        `SELECT to_char(tanggal,'YYYY-MM-DD') d, shift s, sounding::float snd, sounding_qty::float sq
           FROM ft_reports WHERE deleted_at IS NULL AND upper(ft)=$1 AND ${sebelum} AND sounding_qty IS NOT NULL
          ORDER BY tanggal DESC, shift DESC, pengisian DESC LIMIT 1`, [ft, tanggal, shift])).rows[0] || null;
    }
    // Sounding akhir shift ini dari form yang diisi fuelman (prioritas actual),
    // lalu ft_reports, terakhir sounding sesudah nyetok/transfer.
    let curForm = null;
    try {
      curForm = (await pool.query(
        `SELECT sounding_closing::float snd, sounding_qty::float sq FROM rekapan_forms
          WHERE upper(ft)=$1 AND tanggal=$2 AND shift=$3 AND sounding_qty IS NOT NULL`,
        [ft, tanggal, shift])).rows[0] || null;
    } catch (e) { if (!tableNotReady(e)) throw e; }
    const stockAwal = (prevSnd && prevSnd.sq) ?? first(trf, "qa");
    const stockAkhir = (curForm && curForm.sq) ?? last(rep, "sq") ?? last(trf, "qb");
    return {
      penerimaan, pengeluaran, lengkap, pengeluaran_sementara: !lengkap,
      flowAwal: first(rep, "fa") ?? (prevFlow && prevFlow.fb) ?? null,
      flowAkhir: last(rep, "fb"),
      sndAwal: (prevSnd && prevSnd.snd) ?? first(trf, "sa"), stockAwal,
      sndAkhir: (curForm && curForm.snd) ?? last(rep, "snd") ?? last(trf, "sb"), stockAkhir,
      carry: { flowDari: prevFlow ? { tanggal: prevFlow.d, shift: prevFlow.s } : null,
               sndDari: prevSnd ? { tanggal: prevSnd.d, shift: prevSnd.s } : null },
      deviasi: lengkap && stockAwal !== null && stockAkhir !== null
        ? Math.round(stockAkhir - (stockAwal + penerimaan - pengeluaran)) : null,
      ss6,
      rows: ss6.map((r) => ({ unit: r.unit, hm: r.hm, liter: r.v, jam: r.jam || "" })),
    };
  };
  r.get("/rekapan-ft", auth(), wrap(async (req, res) => {
    const ft = canonFt(req.query.ft || "");
    const tanggal = String(req.query.tanggal || "");
    const shift = Number(req.query.shift) === 2 ? 2 : 1;
    if (!ft || !isDate(tanggal)) return bad(res, "FT dan tanggal wajib diisi.");
    const d = await rekFtHitung(ft, tanggal, shift);
    const lok = (await pool.query(
      "SELECT lokasi FROM ft_locations WHERE deleted_at IS NULL AND upper(ft)=$1 AND tanggal=$2 AND shift=$3",
      [ft, tanggal, shift])).rows[0];
    const { ss6, ...isi } = d;
    res.json({
      ft, tanggal, shift, ...isi,
      lokasi: (lok && lok.lokasi) || (ss6.find((r) => r.lokasi) || {}).lokasi || "",
      fuelman: (ss6.find((r) => r.fuelman) || {}).fuelman || "",
      fuelmen: [...new Set(ss6.map((r) => String(r.fuelman || "").trim()).filter(Boolean))],
    });
  }));


  /* ---------- Form Rekapan: nomor + alur approve ----------
     Fuelman buat & pilih GL -> MENUNGGU CHECK -> Admin Fuel DONE CHECK -> GL APPROVE -> print.
     Nomor 0001/FORM/FUEL/PPA/<romawi>/<tahun> jalan terus urutan tanggal+shift+FT sejak 1 Des 2026 shift 1, satu FT+tanggal+shift satu form. */

  // Tabel sudah dibuat migrasi (owner) di Supabase; role aplikasi tidak punya
  // izin DDL di schema public, jadi CREATE TABLE IF NOT EXISTS pun ditolak
  // permission denied walau tabelnya ada. Cek keberadaan dulu, DDL hanya
  // bila tabel/kolom benar-benar belum ada.
  const tblSiap = async (nama, cols) => {
    try {
      const ada = (await pool.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1",
        [nama])).rows.map((r) => r.column_name);
      return cols.every((c) => ada.includes(c));
    } catch { return false; }
  };
  const REK_ROM = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"];
  // Rekapan Transfer memakai tabel yang sama, ft='TRANSFER' (satu dokumen per tanggal+shift),
  // nomor urut sendiri format 0001/FUEL/TRANSFER/XII/2026. Tanpa migrasi baru.
  const isTrfRek = (f) => String((f && f.ft) || "").toUpperCase() === "TRANSFER";
  const rekNo = (f) => isTrfRek(f)
    ? `${String(f.no).padStart(4, "0")}/FUEL/TRANSFER/${REK_ROM[+String(f.tanggal).slice(5, 7) - 1]}/${String(f.tanggal).slice(0, 4)}`
    : `${String(f.no).padStart(4, "0")}/FORM/FUEL/PPA/${REK_ROM[+String(f.tanggal).slice(5, 7) - 1]}/${String(f.tanggal).slice(0, 4)}`;
  let rekReady = null;
  const rekEnsure = () => {
    if (!rekReady) rekReady = (async () => {
      if (await tblSiap("rekapan_forms", ["id","no","ft","tanggal","shift","gl","status","created_by","created_at","checked_by","checked_at","approved_by","approved_at","hist","operator","fuelman_pendamping","sounding_closing","sounding_qty"])) return true;
      await pool.query(`CREATE TABLE IF NOT EXISTS rekapan_forms (
        id text PRIMARY KEY, no int NOT NULL, ft text NOT NULL, tanggal date NOT NULL, shift int NOT NULL,
        gl text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'MENUNGGU CHECK',
        created_by text, created_at timestamptz DEFAULT now(),
        checked_by text, checked_at timestamptz, approved_by text, approved_at timestamptz,
        hist jsonb NOT NULL DEFAULT '[]'::jsonb, operator text DEFAULT '', fuelman_pendamping text DEFAULT '',
        sounding_closing numeric, sounding_qty numeric, UNIQUE (ft, tanggal, shift))`);
      // Tabel lama yang skemanya kurang dilengkapi satu-satu.
      for (const c of ["no int", "ft text", "tanggal date", "shift int", "gl text DEFAULT ''",
        "status text DEFAULT 'MENUNGGU CHECK'", "created_by text", "created_at timestamptz DEFAULT now()",
        "checked_by text", "checked_at timestamptz", "approved_by text", "approved_at timestamptz",
        "hist jsonb DEFAULT '[]'::jsonb", "operator text DEFAULT ''", "fuelman_pendamping text DEFAULT ''",
        "sounding_closing numeric", "sounding_qty numeric"])
        await pool.query(`ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS ${c}`);
      return tblSiap("rekapan_forms", ["id","no","ft","tanggal","shift","gl","status","created_by","created_at","checked_by","checked_at","approved_by","approved_at","hist","operator","fuelman_pendamping","sounding_closing","sounding_qty"]);
    })().catch(async (e) => { console.error("rekEnsure", e.message); const ok = await tblSiap("rekapan_forms", ["id","no","ft","tanggal","shift","gl","status","created_by","created_at","checked_by","checked_at","approved_by","approved_at","hist","operator","fuelman_pendamping","sounding_closing","sounding_qty"]); if (!ok) rekReady = null; return ok; });
    return rekReady;
  };
  const rekNotReady = (res) => res.status(503).json({ error: "Tabel rekapan_forms belum ada dan server tidak bisa membuatnya. Minta Nanas jalankan migrasi db/026_rekapan_forms.sql lalu coba lagi." });
  const rekWrap = (fn) => wrap(async (req, res) => {
    try { await fn(req, res); }
    catch (e) { if (tableNotReady(e) && !res.headersSent) return rekNotReady(res); throw e; }
  });
  // Lengkap = flow akhir FT shift itu sudah masuk di ft_reports (upload sore). Belum lengkap:
  // status tampil "Belum lengkap", DONE CHECK terkunci; begitu masuk otomatis MENUNGGU CHECK.
  const rekLengkap = async (f) => {
    if (isTrfRek(f)) return true;   // rekapan transfer tidak menunggu flow akhir FT
    try {
      return (await pool.query(
        `SELECT EXISTS (SELECT 1 FROM ft_reports WHERE deleted_at IS NULL AND upper(ft)=upper($1)
           AND tanggal=$2 AND shift=$3 AND flow_akhir IS NOT NULL AND flow_akhir <> 0) ok`,
        [f.ft, String(f.tanggal).slice(0, 10), f.shift])).rows[0].ok;
    } catch (e) { if (tableNotReady(e)) return false; throw e; }
  };
  // GL sama seperti Approval RKB: role GL atau jabatan GL/Group Leader (GL bisa role ADMIN, akun Toha).
  const namaNorm = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const isGlUser = (u) => !!u && (String(u.role || "").trim().toUpperCase() === "GL" || /(^|[^A-Z])GL([^A-Z]|$)|GL\s*FUEL|FUEL\s*GL|GROUP\s*LEADER|LEADER\s*GROUP/i.test(String(u.jabatan || "")));
  // Nama di form sering singkatan ("Ega S") sedangkan nama login lengkap
  // ("EGA SIVA FEBRIANSYAH PUTRA"): cocok bila kata pertama sama persis dan
  // kata berikutnya sama persis / inisialnya. Tanpa ini laporan fuelman
  // pendamping/operator tidak pernah masuk daftar APK (kosong walau refresh).
  const namaCocok = (a, b) => {
    const x = namaNorm(a).split(" ").filter(Boolean), y = namaNorm(b).split(" ").filter(Boolean);
    if (!x.length || !y.length) return false;
    if (x.join(" ") === y.join(" ")) return true;
    const [pendek, panjang] = x.length <= y.length ? [x, y] : [y, x];
    if (pendek[0].length < 3 || pendek[0] !== panjang[0]) return false;
    return pendek.every((t, i) => t === panjang[i]
      || (t.length === 1 && panjang[i].startsWith(t))
      || (panjang[i].length === 1 && t.startsWith(panjang[i])));
  };
  // Status lama APPROVED = full approve yang sama dengan APPROVE.
  const rekStatus = (f) => String((f && f.status) || "").trim().toUpperCase() === "APPROVED" ? "APPROVE" : (f && f.status);
  const rekSudahApprove = (f) => rekStatus(f) === "APPROVE";
  // Satu izin untuk daftar APK/web + download: admin/SCM, pembuat, fuelman
  // pendamping, operator, dan GL tujuan. GL yang membuat form sendiri tetap
  // melihat formnya (dulu filter GL membuang form buatan sendiri).
  const rekBolehLihat = (u, f) => !!u && !!f && (["ADMIN", "SCM"].includes(u.role)
    || namaCocok(f.created_by, u.nama)
    || namaCocok(f.fuelman_pendamping, u.nama)
    || namaCocok(f.operator, u.nama)
    || (isGlUser(u) && namaCocok(f.gl, u.nama)));
  const rekOut = (f, lengkap) => f && ({ ...f, tanggal: String(f.tanggal).slice(0, 10), nomor: rekNo(f),
    status: rekStatus(f),
    lengkap: isTrfRek(f) ? true : lengkap !== undefined ? !!lengkap : f.lengkap !== undefined ? !!f.lengkap : true,
    status_tampil: f.status === "MENUNGGU CHECK" && !isTrfRek(f) && !(lengkap !== undefined ? lengkap : f.lengkap !== undefined ? f.lengkap : true)
      ? "Belum lengkap" : rekStatus(f),
    print_count: (f.hist || []).filter((h) => String(h.aksi).startsWith("Print")).length });
  const rekHist = (f, aksi, oleh) => [...(f.hist || []), { t: new Date().toISOString(), aksi, oleh }];
  const rekGet = async (id) => (await pool.query("SELECT * FROM rekapan_forms WHERE id=$1", [id])).rows[0];

  r.post("/rekapan-form", auth(), rekWrap(async (req, res) => {
    const ft = canonFt(req.body.ft || ""), tanggal = String(req.body.tanggal || "");
    const shift = Number(req.body.shift) === 2 ? 2 : 1, gl = String(req.body.gl || "").trim();
    if (!ft || !isDate(tanggal)) return bad(res, "FT dan tanggal wajib diisi.");
    if (String(req.user.role || "").toUpperCase() === "VIEWER")
      return bad(res, "Akun VIEWER hanya bisa melihat, tidak membuat form refueling.", 403);
    // Sounding akhir fuelman (cm) -> liter dihitung server dari tabel tera FT.
    // Web hanya mengirim cm; tanpa ini sounding_qty kosong, stock akhir/deviasi
    // dan sounding awal shift berikutnya putus. APK yang mengirim qty tetap
    // diterima, nilai tera server yang dipakai bila cm ada.
    let sndCm = req.body.sounding_closing ?? null;
    let sndQty = req.body.sounding_qty ?? null;
    if (ft !== "TRANSFER" && sndCm !== null && sndCm !== "") {
      sndCm = Number(sndCm);
      if (!Number.isFinite(sndCm) || sndCm < 0) return bad(res, "Sounding akhir (cm) tidak valid.");
      const q = await teraQty(pool, ft, sndCm, null).catch(() => null);
      if (q !== null) sndQty = q;
      else if (sndQty === null || sndQty === "")
        return bad(res, `Sounding akhir ${sndCm} cm di luar tabel tera FT ${ft}. Periksa sounding-nya.`);
    }
    // GL boleh kosong saat buat form: admin memilih GL saat DONE CHECK.
    if (!(await rekEnsure())) return rekNotReady(res);
    const id = `${ft}|${tanggal}|${shift}`;
    let f = await rekGet(id);
    if (ft === "TRANSFER") {
      if (!["ADMIN", "SCM"].includes(String(req.user.role || "").toUpperCase()) && !isGlUser(req.user))
        return bad(res, "Rekapan Transfer dibuat Admin/SCM/GL.", 403);
      // GL wajib dipilih saat buat; nomor urut dokumen transfer saja, dikunci advisory
      // supaya dua admin bersamaan tidak dapat nomor sama. Dokumen yang sudah ada
      // dikembalikan apa adanya (GL hanya bisa diganti sebelum DONE CHECK).
      if (!gl && !f) return bad(res, "Pilih GL approval dulu.");
      if (!f) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock(hashtext('rekapan_transfer_no'))");
          f = (await client.query("SELECT * FROM rekapan_forms WHERE id=$1", [id])).rows[0];
          if (!f) {
            const no = Number((await client.query(
              "SELECT coalesce(max(no),0)+1 n FROM rekapan_forms WHERE upper(ft)='TRANSFER'")).rows[0].n) || 1;
            f = (await client.query(
              `INSERT INTO rekapan_forms (id,no,ft,tanggal,shift,gl,created_by,hist)
               VALUES ($1,$2,'TRANSFER',$3,$4,$5,$6,$7::jsonb) RETURNING *`,
              [id, no, tanggal, shift, gl, req.user.nama,
               JSON.stringify([{ t: new Date().toISOString(), aksi: "Rekapan Transfer dibuat, GL " + gl, oleh: req.user.nama }])])).rows[0];
          }
          await client.query("COMMIT");
        } catch (e) { await client.query("ROLLBACK"); throw e; }
        finally { client.release(); }
      } else if (f.status === "MENUNGGU CHECK" && gl && gl !== f.gl) {
        f = (await pool.query("UPDATE rekapan_forms SET gl=$2, hist=$3::jsonb WHERE id=$1 RETURNING *",
          [id, gl, JSON.stringify(rekHist(f, "GL diganti ke " + gl, req.user.nama))])).rows[0];
      }
      return res.json(rekOut(f, true));
    }
    // Master FT semua (termasuk nonaktif) + FT dari form tersimpan: urutan nomor
    // dibekukan dari daftar ini, jadi FT yang dinonaktifkan/diaktifkan tidak
    // menggeser nomor form berikutnya. Master tak terbaca/kosong: validasi
    // dilewati (degrade), nomor dari form tersimpan saja.
    let masterFt = [];
    try {
      masterFt = (await pool.query("SELECT kode, aktif FROM storages WHERE jenis='FT' ORDER BY urut NULLS LAST, kode")).rows
        .filter((r) => !isFtAlias(r.kode)).map((r) => ({ kode: canonFt(r.kode), aktif: !!r.aktif }));
    } catch (e) { if (!tableNotReady(e)) throw e; console.error("rekapan-form degrade master FT", e.message); }
    let storedFt = [];
    try {
      storedFt = (await pool.query("SELECT ft, min(no) mn FROM rekapan_forms GROUP BY ft ORDER BY mn, ft")).rows
        .map((r) => canonFt(r.ft));
    } catch (e) { if (!tableNotReady(e)) throw e; console.error("rekapan-form degrade form tersimpan", e.message); }
    const urutanFt = masterFt.map((x) => x.kode);
    for (const k of storedFt) if (!urutanFt.includes(k)) urutanFt.push(k);
    // GL terdaftar (pola /api/gl): aktif + role GL / jabatan GL-Group Leader.
    // Master GL tak terbaca/kosong: validasi dilewati.
    let glList = [];
    try {
      glList = (await pool.query("SELECT nama FROM users WHERE aktif AND (upper(trim(coalesce(role,'')))='GL' OR coalesce(jabatan,'') ~* '(^|[^A-Z])GL([^A-Z]|$)|GL\\s*FUEL|FUEL\\s*GL|GROUP\\s*LEADER|LEADER\\s*GROUP') ORDER BY nama")).rows
        .map((r) => namaNorm(r.nama));
    } catch (e) { if (!tableNotReady(e)) throw e; console.error("rekapan-form degrade master GL", e.message); }
    const glOk = !gl || !glList.length || glList.includes(namaNorm(gl));
    if (!f) {
      if (masterFt.length && !masterFt.some((x) => x.kode === ft && x.aktif))
        return bad(res, `FT ${ft} tidak terdaftar / tidak aktif.`);
      if (!glOk) return bad(res, `GL ${gl} tidak terdaftar.`);
      // Nomor jalan terus, urutan tetap tanggal+shift+FT mulai 1 Des 2026 shift 1:
      // tiap FT/shift nomor sendiri, form lama yang dibuat belakangan tetap nomor urutannya.
      const idx0 = urutanFt.indexOf(ft);
      const idx = idx0 >= 0 ? idx0 : urutanFt.length;
      const total = Math.max(urutanFt.length, idx + 1);
      const days = Math.round((Date.parse(tanggal) - Date.parse("2026-12-01")) / 864e5);
      const no = Math.max(1, ((days * 2) + (shift - 1)) * total + idx + 1);
      f = (await pool.query(
        `INSERT INTO rekapan_forms (id,no,ft,tanggal,shift,gl,created_by,operator,fuelman_pendamping,sounding_closing,sounding_qty,hist)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (id) DO NOTHING RETURNING *`,
        [id, no, ft, tanggal, shift, gl, req.user.nama, String(req.body.operator || "").trim(),
         String(req.body.fuelman_pendamping || req.body.fuelmanPendamping || "").trim(),
         sndCm, sndQty,
         JSON.stringify([{ t: new Date().toISOString(), aksi: gl ? "Form dibuat & dikirim ke GL " + gl : "Form dibuat, menunggu cek admin + pilih GL", oleh: req.user.nama }])])).rows[0] || await rekGet(id);
    } else if (f.status === "MENUNGGU CHECK") {
      // Yang boleh memperbarui form menunggu: pembuat, pendamping, operator,
      // GL tujuan, Admin/SCM. Orang lain tidak menimpa form fuelman.
      if (!rekBolehLihat(req.user, f))
        return bad(res, "Form ini bukan laporan kamu, tidak bisa diperbarui.", 403);
      if (!glOk) return bad(res, `GL ${gl} tidak terdaftar.`);
      f = (await pool.query(`UPDATE rekapan_forms SET gl=CASE WHEN $2<>'' THEN $2 ELSE gl END,
          operator=$3, fuelman_pendamping=$4,
          sounding_closing=CASE WHEN $5::numeric IS NULL THEN sounding_closing ELSE $5 END,
          sounding_qty=CASE WHEN $5::numeric IS NULL THEN sounding_qty ELSE $6 END,
          hist=$7::jsonb WHERE id=$1 RETURNING *`,
        [id, gl, String(req.body.operator || "").trim(),
         String(req.body.fuelman_pendamping || req.body.fuelmanPendamping || "").trim(),
         sndCm, sndQty,
         JSON.stringify(rekHist(f, gl && f.gl !== gl ? "GL diganti ke " + gl : "Form diperbarui", req.user.nama))])).rows[0];
    }
    res.json(rekOut(f, await rekLengkap(f)));
  }));

  // Baris transfer satu tanggal+shift untuk BA Rekapan Transfer (tabel per jalur +
  // ringkasan dihitung tampilan dari baris ini). qty manual dipakai bila flow kosong.
  r.get("/rekapan-transfer", auth(), wrap(async (req, res) => {
    const tanggal = String(req.query.tanggal || "");
    const shift = Number(req.query.shift) === 2 ? 2 : 1;
    if (!isDate(tanggal)) return bad(res, "Tanggal wajib diisi.");
    const q = (hasQty) => pool.query(
      `SELECT dari, ke, jalur, pengisian, flow_awal::float fa, flow_akhir::float fb,
              ${hasQty ? "qty::float" : "NULL::float"} q
         FROM transfers WHERE deleted_at IS NULL AND tanggal=$1 AND shift=$2
        ORDER BY jalur NULLS LAST, flow_awal NULLS LAST, pengisian, created_at`, [tanggal, shift]);
    let rows;
    try { rows = (await q(true)).rows; }
    catch (e) {
      if (!tableNotReady(e)) throw e;
      try { rows = (await q(false)).rows; }
      catch (e2) { if (!tableNotReady(e2)) throw e2; console.error("rekapan-transfer degrade", e2.message); rows = []; }
    }
    res.json({ tanggal, shift, rows: rows.map((r) => ({ dari: r.dari, ke: r.ke, jalur: r.jalur || "",
      pengisian: r.pengisian, flow_awal: r.fa, flow_akhir: r.fb,
      qty: r.fa !== null && r.fb !== null ? r.fb - r.fa : Number(r.q) || 0 })) });
  }));

  r.get("/rekapan-forms", auth(), wrap(async (req, res) => {
    let rows;
    try {
      if (!(await rekEnsure())) return res.json([]);
      rows = (await pool.query(`SELECT f.*, EXISTS (SELECT 1 FROM ft_reports r WHERE r.deleted_at IS NULL
          AND upper(r.ft)=upper(f.ft) AND r.tanggal=f.tanggal AND r.shift=f.shift
          AND r.flow_akhir IS NOT NULL AND r.flow_akhir <> 0) lengkap
        FROM rekapan_forms f ORDER BY f.tanggal DESC, f.shift, f.ft`)).rows;
    } catch (e) {
      if (tableNotReady(e)) return res.json([]);
      throw e;
    }
    const vis = rows.filter((f) => rekBolehLihat(req.user, f));
    res.json(vis.map((f) => rekOut(f)));
  }));

  r.post("/rekapan-form/:id/check", auth("ADMIN", "SCM"), rekWrap(async (req, res) => {
    if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk DONE CHECK.", 403);
    if (!(await rekEnsure())) return rekNotReady(res);
    const f = await rekGet(req.params.id);
    if (!f) return bad(res, "Form tidak ditemukan.", 404);
    if (f.status !== "MENUNGGU CHECK") return bad(res, "Form sudah " + f.status + ".");
    if (!(await rekLengkap(f))) return bad(res, "Belum lengkap: flow akhir FT shift ini belum masuk.");
    if (!isTrfRek(f) && (f.sounding_qty === null || f.sounding_qty === undefined))
      return bad(res, "Belum lengkap: sounding akhir FT belum diisi fuelman.");
    const glPilih = String((req.body || {}).gl || f.gl || "").trim();
    if (!glPilih) return bad(res, "Pilih GL dulu sebelum DONE CHECK.");
    const out = (await pool.query(
      "UPDATE rekapan_forms SET status='DONE CHECK', gl=$4, checked_by=$2, checked_at=now(), hist=$3::jsonb WHERE id=$1 RETURNING *",
      [f.id, req.user.nama, JSON.stringify(rekHist(f, "DONE CHECK Admin Fuel, GL " + glPilih, req.user.nama)), glPilih])).rows[0];
    res.json(rekOut(out, true));
  }));

  r.post("/rekapan-form/:id/approve", auth(), rekWrap(async (req, res) => {
    if (!isGlUser(req.user)) return bad(res, "Hanya GL Fuel yang bisa approve form ini.", 403);
    if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk APPROVE.", 403);
    if (!(await rekEnsure())) return rekNotReady(res);
    const f = await rekGet(req.params.id);
    if (!f) return bad(res, "Form tidak ditemukan.", 404);
    if (namaNorm(f.gl) !== namaNorm(req.user.nama))
      return bad(res, "Form ini ditujukan ke GL " + f.gl + ".", 403);
    if (f.status === "MENUNGGU CHECK") return bad(res, "Menunggu DONE CHECK Admin Fuel dulu.");
    if (f.status !== "DONE CHECK") return bad(res, "Form sudah " + f.status + ".");
    const out = (await pool.query(
      "UPDATE rekapan_forms SET status='APPROVE', approved_by=$2, approved_at=now(), hist=$3::jsonb WHERE id=$1 RETURNING *",
      [f.id, req.user.nama, JSON.stringify(rekHist(f, "APPROVE GL", req.user.nama))])).rows[0];
    res.json(rekOut(out, await rekLengkap(out)));
  }));


  /* ---------- Download laporan APK (menu Data) ----------
     Teman lihat form sendiri + status; setelah GL ACC tombol Download aktif.
     Download = file HTML laporan yang sama isinya dengan Download/Print web,
     dibuka browser HP lewat token unduh sekali pakai 5 menit (JWT user tidak
     masuk URL). Token terikat satu form, ditandatangani JWT_SECRET server. */
  const rekDlSign = (id) => {
    const exp = Date.now() + 5 * 60e3;
    const mac = crypto.createHmac("sha256", process.env.JWT_SECRET || "")
      .update(`rek-dl|${id}|${exp}`).digest("base64url");
    return `${exp}.${mac}`;
  };
  const rekDlOk = (id, tok) => {
    const [exp, mac] = String(tok || "").split(".");
    if (!exp || !mac || Number(exp) < Date.now()) return false;
    const want = crypto.createHmac("sha256", process.env.JWT_SECRET || "")
      .update(`rek-dl|${id}|${exp}`).digest("base64url");
    return mac.length === want.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want));
  };
  const escH = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n0H = (v) => v === null || v === undefined || v === "" ? "—"
    : Math.round(Number(v)).toLocaleString("id-ID");
  // Data download/print/APK = hitungan yang sama persis dengan preview.
  const rekFtData = rekFtHitung;
  // QR barcode TTD asli di file download APK (dulu cuma stamp tulisan
  // CREATED/DONE CHECK/APPROVE). Token sama persis QR web (/ttd-qr):
  // deriveTtd+ttdEnsure didefinisikan di bawah, dipanggil saat download saja.
  let qrLib = null;
  const qrSvg = async (url) => {
    const { readFileSync } = await import("node:fs");
    if (!qrLib) {
      const code = readFileSync(new URL("../public/js/qrcode.js", import.meta.url), "utf8");
      qrLib = new Function(code + ";return qrcode;")();
    }
    const q = qrLib(0, "H"); q.addData(url); q.make();
    const logo = readFileSync(new URL("../public/img/qr-logo.svg", import.meta.url)).toString("base64");
    return `<span style="position:relative;display:inline-block;width:84px;height:84px;background:#fff;line-height:0">`
      + q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }).replace("<svg ", '<svg width="100%" height="100%" ')
      + `<img src="data:image/svg+xml;base64,${logo}" alt="" style="position:absolute;left:50%;top:50%;width:24%;transform:translate(-50%,-50%);background:#fff;padding:2px;border-radius:3px"/></span>`;
  };
  const ttdToken = async (kunci) => {
    try {
      const d = await deriveTtd(kunci);
      if (d.error || !(await ttdEnsure())) return null;
      const row = (await pool.query(`INSERT INTO ttd_qr (token,kunci,no,perihal,nama,jabatan,waktu,operator,fuelman_pendamping)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (kunci) DO UPDATE SET no=EXCLUDED.no, perihal=EXCLUDED.perihal,
          nama=EXCLUDED.nama, jabatan=EXCLUDED.jabatan, waktu=EXCLUDED.waktu,
          operator=EXCLUDED.operator, fuelman_pendamping=EXCLUDED.fuelman_pendamping
        RETURNING token`,
        [crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 16),
         kunci, d.no, d.perihal, d.nama, d.jabatan, ttdWaktu(d.waktu), d.operator ?? null, d.fuelman_pendamping ?? null])).rows[0];
      return row.token;
    } catch (e) { console.error("rek download ttd qr", e.message); return null; }
  };
  const rekDownloadHtml = async (f, origin) => {
    const tanggal = String(f.tanggal).slice(0, 10);
    const d = await rekFtData(f.ft, tanggal, f.shift);
    const lok = (await pool.query(
      "SELECT lokasi FROM ft_locations WHERE deleted_at IS NULL AND upper(ft)=$1 AND tanggal=$2 AND shift=$3",
      [f.ft, tanggal, f.shift])).rows[0];
    const lokasi = (lok && lok.lokasi) || (d.ss6 && (d.ss6.find((r) => r.lokasi) || {}).lokasi) || "";
    // Sama persis lembar web (baDoc/baPaginate): kop header+footer tiap
    // halaman, isi dipecah blok utuh, tanda tangan QR tidak terbelah.
    // Gambar kop ditanam base64: file download dibuka offline/di APK,
    // path /img/... tidak terbaca di sana (kop hilang, laporan Ocep).
    const { readFileSync } = await import("node:fs");
    const lh = (name) => { try {
      return "data:image/jpeg;base64," + readFileSync(new URL(`../public/img/${name}.jpg`, import.meta.url)).toString("base64");
    } catch (e) { return ""; } };
    const hdImg = lh("ba-header"), ftImg = lh("ba-footer");
    // Tabel menyesuaikan unit yang ada saja, maks 50 unit per lembar.
    const cell = (i) => { const x = d.rows[i];
      return `<td class="c" style="width:34px">${x ? i + 1 : ""}</td><td>${x ? escH(x.unit) : ""}</td>` +
        `<td class="r" style="width:76px">${x && x.hm !== null ? n0H(x.hm) : ""}</td><td class="r" style="width:64px">${x ? n0H(x.liter) : ""}</td>`; };
    const groups = [];
    for (let g = 0; g < Math.max(d.rows.length, 1); g += 50) groups.push(g);
    const kv = (lab, val) => `<div class="kv"><span>${lab}</span><span>:</span><b>${val}</b></div>`;
    const L = (v) => v === null || v === undefined ? "—" : n0H(v) + " L";
    const snd = (s2, q) => q === null || q === undefined ? "—" : n0H(q) + " L" + (s2 === null || s2 === undefined ? "" : ` (${String(s2).replace(".", ",")} cm)`);
    const stamp = (t) => `<span class="stamp">${t}</span>`;
    const base = origin || "https://fuelppabib.web.id";
    const qrTtd = async (kunci, fallback) => {
      const tok = await ttdToken(kunci);
      return tok ? qrSvg(`${base}/verifikasi/${tok}`) : stamp(fallback);
    };
    const qrFuel = await qrTtd(`REK|${f.id}|fuelman|${f.created_by || ""}`, "CREATED");
    const qrAdmin = await qrTtd(`REK|${f.id}|admin`, "DONE CHECK");
    const qrGl = await qrTtd(`REK|${f.id}|gl`, "APPROVE");
    const blocks = [{ h: 38, html:
      `<div style="text-align:center;font-weight:800;font-size:17px;letter-spacing:.5px">REKAPITULASI PENGELUARAN SOLAR</div>` +
      `<div style="text-align:center;color:#555;font-size:11px">PPA-LAC-F-FALOG-01A</div>` +
      `<div style="text-align:center;font-size:12.5px;margin-bottom:12px">Nomor : <b>${escH(rekNo(f))}</b></div>` +
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px 28px;font-size:12.5px;margin-bottom:12px">` +
      kv("Fuel Truck", escH(f.ft)) + kv("Tanggal &amp; Shift", `${tanggal} · Shift ${f.shift}`) +
      kv("Penerimaan Solar", L(d.penerimaan)) + kv("Flow Meter Awal", n0H(d.flowAwal)) +
      kv("Sounding/Stock Awal", snd(d.sndAwal, d.stockAwal)) + kv("Flow Meter Akhir", n0H(d.flowAkhir)) +
      kv("Sounding/Stock Akhir", snd(d.sndAkhir, d.stockAkhir)) + kv("Total Pengeluaran", L(d.pengeluaran)) +
      kv("Deviasi", d.deviasi === null ? "—" : n0H(d.deviasi) + " L") +
      kv("Lokasi", escH(lokasi || "—")) + `</div>` }];
    const thead = `<table><thead><tr><th>No</th><th>Kode Unit</th><th>KM/HM</th><th>Liter</th>` +
      `<th>No</th><th>Kode Unit</th><th>KM/HM</th><th>Liter</th></tr></thead><tbody>`;
    groups.forEach((g0, gn) => {
      const cnt = Math.min(50, d.rows.length - g0), pr = Math.max(1, Math.ceil(cnt / 2));
      let trs = "";
      for (let i = 0; i < pr; i++) trs += `<tr>${cell(g0 + i)}${cell(g0 + i + pr)}</tr>`;
      blocks.push({ h: 6 + pr * 4.1,
        html: (gn ? `<div style="font-weight:800;margin:10px 0 4px">Rincian unit (lanjutan)</div>` : "") +
          thead + trs + `</tbody></table>` });
    });
    blocks.push({ h: 44, html:
      `<div class="sig"><div>Diserahkan Oleh,<div style="text-align:center;margin-top:8px">${qrFuel}` +
      `<div>(${escH(f.created_by || "-")})</div>` +
      (f.operator ? `<div style="font-size:11px">Operator: ${escH(f.operator)}</div>` : "") +
      (f.fuelman_pendamping ? `<div style="font-size:11px">Fuelman pendamping: ${escH(f.fuelman_pendamping)}</div>` : "") +
      `</div><br>Fuelman</div>` +
      `<div>Dicek Oleh,<div style="text-align:center;margin-top:8px">${qrAdmin}` +
      `<div>(${escH(f.checked_by || "-")})</div></div><br>Admin Fuel</div>` +
      `<div>Diketahui,<div style="text-align:center;margin-top:8px">${qrGl}` +
      `<div>(${escH(f.approved_by || f.gl || "-")})</div></div><br>Group Leader Fuel</div></div>` });
    const cap = 212, pages = []; let cur = "", used = 0;
    for (const b of blocks) {
      const h = Math.min(b.h || 0, cap);
      if (cur && used + h > cap) { pages.push(cur); cur = ""; used = 0; }
      cur += b.html; used += h;
    }
    if (cur || !pages.length) pages.push(cur);
    return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">` +
      `<title>Form Refueling ${escH(f.ft)} ${tanggal} Shift ${f.shift}</title><style>` +
      `@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}` +
      `body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
      `.pg{position:relative;width:210mm;height:297mm;overflow:hidden;background:#fff;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}` +
      `.hd{position:absolute;top:0;left:0;width:210mm;height:41mm;overflow:hidden}.hd img{width:210mm;height:41mm;object-fit:contain;object-position:top center;display:block}` +
      `.ft{position:absolute;bottom:0;left:0;width:210mm;height:34mm;overflow:hidden}.ft img{position:absolute;bottom:0;left:0;width:210mm;height:34mm;object-fit:contain;object-position:bottom center;display:block}` +
      `.bd{position:absolute;top:44mm;left:14mm;right:14mm;bottom:40mm;overflow:hidden}` +
      `.kv{display:grid;grid-template-columns:150px 10px 1fr}table{border-collapse:collapse;width:100%;font-size:11px}` +
      `th,td{border:1px solid #999;padding:1px 4px}th{padding:2px 4px;background:#eef2f7}.c{text-align:center}.r{text-align:right}` +
      `tr{break-inside:avoid}.sig{display:flex;justify-content:space-between;gap:24px;font-size:12.5px;margin-top:14px;break-inside:avoid}.sig>div{flex:1}` +
      `.stamp{display:inline-block;border:2px solid #15803d;color:#15803d;font-weight:800;padding:1px 8px;transform:rotate(-4deg);letter-spacing:1px}` +
      `@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}` +
      `</style></head><body>` +
      pages.map((c) => `<div class="pg"><div class="hd">${hdImg ? `<img src="${hdImg}">` : ""}</div>` +
        `<div class="bd">${c}</div><div class="ft">${ftImg ? `<img src="${ftImg}">` : ""}</div></div>`).join("") +
      `</body></html>`;
  };
  r.post("/rekapan-form/:id/download-token", auth(), rekWrap(async (req, res) => {
    if (!(await rekEnsure())) return rekNotReady(res);
    const f = await rekGet(req.params.id);
    if (!f) return bad(res, "Form tidak ditemukan.", 404);
    if (!rekBolehLihat(req.user, f)) return bad(res, "Form ini bukan laporan kamu.", 403);
    if (!rekSudahApprove(f)) return bad(res, "Download aktif setelah GL ACC.", 403);
    const nama = `Form-Refueling-${f.ft}-${String(f.tanggal).slice(0, 10)}-Shift${f.shift}.html`;
    res.json({ url: `/api/presisi/rekapan-form/${encodeURIComponent(f.id)}/download?dt=${rekDlSign(f.id)}`, nama });
  }));
  r.get("/rekapan-form/:id/download", rekWrap(async (req, res) => {
    if (!rekDlOk(req.params.id, req.query.dt)) return bad(res, "Tautan download kedaluwarsa. Klik Download lagi di aplikasi.", 403);
    if (!(await rekEnsure())) return rekNotReady(res);
    const f = await rekGet(req.params.id);
    if (!f) return bad(res, "Form tidak ditemukan.", 404);
    if (!rekSudahApprove(f)) return bad(res, "Download aktif setelah GL ACC.", 403);
    const nama = `Form-Refueling-${f.ft}-${String(f.tanggal).slice(0, 10)}-Shift${f.shift}.html`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${nama}"`);
    res.send(await rekDownloadHtml(f, `https://${req.get("host") || "fuelppabib.web.id"}`));
  }));

  r.post("/rekapan-form/:id/print", auth(), rekWrap(async (req, res) => {
    if (!(await rekEnsure())) return rekNotReady(res);
    const f = await rekGet(req.params.id);
    if (!f) return bad(res, "Form tidak ditemukan.", 404);
    if (!rekBolehLihat(req.user, f)) return bad(res, "Form ini bukan laporan kamu.", 403);
    if (!rekSudahApprove(f)) return bad(res, "Print terkunci sampai GL approve.", 403);
    const n = (f.hist || []).filter((h) => String(h.aksi).startsWith("Print")).length + 1;
    const out = (await pool.query("UPDATE rekapan_forms SET hist=$2::jsonb WHERE id=$1 RETURNING *",
      [f.id, JSON.stringify(rekHist(f, "Print ke-" + n, req.user.nama))])).rows[0];
    res.json({ ...rekOut(out, await rekLengkap(out)), print_no: n });
  }));

  /* ---------- QR tanda tangan semua approval ----------
     Token acak per tanda tangan disimpan; halaman verifikasi publik hanya 5 baris. */
  let ttdReady = null;
  const ttdEnsure = () => {
    if (!ttdReady) ttdReady = (async () => {
      if (await tblSiap("ttd_qr", ["token","kunci","no","perihal","nama","jabatan","waktu","operator","fuelman_pendamping","created_at"])) return true;
      await pool.query(`CREATE TABLE IF NOT EXISTS ttd_qr (
        token text PRIMARY KEY, kunci text UNIQUE NOT NULL, no text NOT NULL, perihal text NOT NULL,
        nama text NOT NULL, jabatan text NOT NULL DEFAULT '', waktu text NOT NULL,
        operator text, fuelman_pendamping text, created_at timestamptz DEFAULT now())`);
      for (const c of ["kunci text", "no text", "perihal text", "nama text", "jabatan text DEFAULT ''",
        "waktu text", "operator text", "fuelman_pendamping text", "created_at timestamptz DEFAULT now()"])
        await pool.query(`ALTER TABLE ttd_qr ADD COLUMN IF NOT EXISTS ${c}`);
      await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS ttd_qr_kunci_key ON ttd_qr (kunci)");
      return tblSiap("ttd_qr", ["token","kunci","no","perihal","nama","jabatan","waktu","operator","fuelman_pendamping","created_at"]);
    })().catch(async (e) => { console.error("ttdEnsure", e.message); const ok = await tblSiap("ttd_qr", ["token","kunci","no","perihal","nama","jabatan","waktu","operator","fuelman_pendamping","created_at"]); if (!ok) ttdReady = null; return ok; });
    return ttdReady;
  };
  const ttdNotReady = (res) => res.status(503).json({ error: "Tabel ttd_qr belum ada dan server tidak bisa membuatnya. Minta Nanas jalankan migrasi db/027_ttd_qr.sql lalu coba lagi." });
  const ttdWaktu = (v) => { const d = v ? new Date(v) : new Date();
    if (isNaN(d)) return makassarStamp();
    const m = new Date(d.getTime() + 8 * 3600e3).toISOString();
    return `${m.slice(8, 10)}/${m.slice(5, 7)}/${m.slice(0, 4)} ${m.slice(11, 16)}`; };
  // QR tidak percaya body bebas: hanya `kunci` yang dibaca. Nama/jabatan/no/
  // perihal/waktu diturunkan dari record RKB / Form Refueling + status
  // approval-nya. Kunci tak dikenal, record tidak ditemukan, atau belum
  // approve -> ditolak. Data turunan berubah -> baris lama di-update
  // (token tetap), bukan dibiarkan basi oleh DO NOTHING.
  const ttdDitolak = (status, error) => ({ status, error });
  const deriveTtd = async (kunci) => {
    let m;
    if ((m = kunci.match(/^RKB\|(.+)\|(dibuat|gl)$/))) {
      const v = await getSetting(pool, "RKB_FUEL");
      const list = Array.isArray(v) ? v : RKB_SEED;
      const x = list.find((r) => String(r.id) === m[1]);
      if (!x) return ttdDitolak(404, "RKB tidak ditemukan.");
      if (x.approval !== "APPROVED") return ttdDitolak(403, "RKB belum di-approve GL.");
      const bln = Math.min(12, Math.max(1, Number(String(x.tgl || "").slice(5, 7)) || 1));
      const no = `${String(x.no).padStart(5, "0")}/SCM-FUEL/${REK_ROM[bln - 1]}/RKB/${String(x.tgl || "").slice(0, 4)}`;
      const perihal = "Rencana Kebutuhan Barang (RKB) SCM-FUEL";
      if (m[2] === "dibuat") {
        if (!String(x.pengaju || "").trim()) return ttdDitolak(404, "Penanda tangan RKB tidak ditemukan.");
        return { no, perihal, nama: String(x.pengaju).trim(), jabatan: String(x.jabatan || "Admin Fuel"),
          waktu: (x.hist && x.hist[0] && x.hist[0].t) || x.tgl };
      }
      const nama = String(x.approvedBy || x.gl || "").trim();
      if (!nama) return ttdDitolak(404, "GL penanda tangan RKB tidak ditemukan.");
      const histApprove = [...(x.hist || [])].reverse().find((h) => /APPROVE/i.test(String(h.aksi || "")));
      return { no, perihal, nama, jabatan: "GL Fuel", waktu: x.approvedAt || (histApprove && histApprove.t) || x.tgl };
    }
    if ((m = kunci.match(/^REK\|TRANSFER\|(\d{4}-\d{2}-\d{2})\|([12])\|(dibuat|admin|gl)$/))) {
      const [, tanggal, shift, peran] = m;
      let f = null;
      try { f = await rekGet(`TRANSFER|${tanggal}|${shift}`); }
      catch (e) { if (!tableNotReady(e)) throw e; }
      if (!f) return ttdDitolak(404, "Rekapan Transfer tidak ditemukan.");
      if (!rekSudahApprove(f)) return ttdDitolak(403, "Rekapan Transfer belum di-approve GL.");
      const no = rekNo(f);
      const perihal = `Berita Acara Transfer Stock Shift ${f.shift}`;
      if (peran === "dibuat") {
        if (!String(f.created_by || "").trim()) return ttdDitolak(404, "Pembuat Rekapan Transfer tidak ditemukan.");
        return { no, perihal, nama: String(f.created_by).trim(), jabatan: "Admin Fuel", waktu: f.created_at };
      }
      if (peran === "admin") {
        if (!String(f.checked_by || "").trim()) return ttdDitolak(404, "Admin penanda tangan tidak ditemukan.");
        return { no, perihal, nama: String(f.checked_by).trim(), jabatan: "Admin Fuel", waktu: f.checked_at || f.created_at };
      }
      const nama = String(f.approved_by || f.gl || "").trim();
      if (!nama) return ttdDitolak(404, "GL penanda tangan tidak ditemukan.");
      return { no, perihal, nama, jabatan: "GL Fuel", waktu: f.approved_at || f.created_at };
    }
    if ((m = kunci.match(/^REK\|([^|]+)\|(\d{4}-\d{2}-\d{2})\|([12])\|(admin|gl)$/)) ||
        (m = kunci.match(/^REK\|([^|]+)\|(\d{4}-\d{2}-\d{2})\|([12])\|(fuelman)\|(.+)$/))) {
      const [, ft, tanggal, shift, peran, namaKunci] = m;
      let f = null;
      try { f = await rekGet(`${ft}|${tanggal}|${shift}`); }
      catch (e) { if (!tableNotReady(e)) throw e; }
      if (!f) return ttdDitolak(404, "Form Refueling tidak ditemukan.");
      if (!rekSudahApprove(f)) return ttdDitolak(403, "Form Refueling belum di-approve GL.");
      const no = rekNo(f);
      const perihal = `Form Refueling · Rekapitulasi Pengeluaran Solar ${f.ft} Shift ${f.shift}`;
      if (peran === "admin") {
        if (!String(f.checked_by || "").trim()) return ttdDitolak(404, "Admin penanda tangan tidak ditemukan.");
        return { no, perihal, nama: String(f.checked_by).trim(), jabatan: "Admin Fuel", waktu: f.checked_at || f.created_at, operator: f.operator || "-", fuelman_pendamping: f.fuelman_pendamping || "-" };
      }
      if (peran === "gl") {
        const nama = String(f.approved_by || f.gl || "").trim();
        if (!nama) return ttdDitolak(404, "GL penanda tangan tidak ditemukan.");
        return { no, perihal, nama, jabatan: "GL Fuel", waktu: f.approved_at || f.created_at, operator: f.operator || "-", fuelman_pendamping: f.fuelman_pendamping || "-" };
      }
      // fuelman: nama di kunci harus fuelman shift itu (SS6) / pembuat form
      let kandidat = [f.created_by];
      try {
        const rows = (await pool.query(
          `SELECT DISTINCT fuelman FROM ss6_transactions
            WHERE coalesce(volume,0) <> 0 AND tanggal=$1 AND shift=$2
              AND regexp_replace(upper(gas_station),'[^A-Z0-9]','','g') IN ($3, 'FT' || $3)`,
          [tanggal, Number(shift), String(ft).replace(/[^A-Z0-9]/gi, "").toUpperCase()])).rows;
        kandidat = [...rows.map((r) => r.fuelman), f.created_by];
      } catch (e) { if (!tableNotReady(e)) throw e; console.error("ttd-qr degrade fuelman SS6", e.message); }
      const nama = kandidat.map((n) => String(n || "").trim())
        .find((n) => n && n.toUpperCase() === String(namaKunci).trim().toUpperCase());
      if (!nama) return ttdDitolak(404, "Fuelman penanda tangan tidak ditemukan.");
      return { no, perihal, nama, jabatan: "Fuelman", waktu: f.created_at, operator: f.operator || "-", fuelman_pendamping: f.fuelman_pendamping || "-" };
    }
    if ((m = kunci.match(/^(?:NONPO|LIMBAH)\|([0-9a-f-]{36})\|(dibuat|gl)$/))) {   // BA Non-PO: hanya setelah approve GL
      let d = null;
      try { d = await ttdNonPo(pool, m[1], m[2]); }
      catch (e) { if (!tableNotReady(e) && e.code !== "42703" && e.code !== "22P02") throw e; }
      if (!d) return ttdDitolak(403, "Transaksi Non-PO belum di-approve GL.");
      if (!String(d.nama).trim()) return ttdDitolak(404, "Penanda tangan BA Non-PO tidak ditemukan.");
      return d;
    }
    return ttdDitolak(400, "Kunci tanda tangan tidak dikenali.");
  };
  r.post("/ttd-qr", auth(), wrap(async (req, res) => {
    const kunci = String((req.body || {}).kunci || "").slice(0, 300);
    if (!kunci) return bad(res, "Data tanda tangan tidak lengkap.");
    const d = await deriveTtd(kunci);
    if (d.error) return bad(res, d.error, d.status);
    if (!(await ttdEnsure())) return ttdNotReady(res);
    try {
      const row = (await pool.query(`INSERT INTO ttd_qr (token,kunci,no,perihal,nama,jabatan,waktu,operator,fuelman_pendamping)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (kunci) DO UPDATE SET no=EXCLUDED.no, perihal=EXCLUDED.perihal,
          nama=EXCLUDED.nama, jabatan=EXCLUDED.jabatan, waktu=EXCLUDED.waktu,
          operator=EXCLUDED.operator, fuelman_pendamping=EXCLUDED.fuelman_pendamping
        RETURNING token`,
        [crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 16),
         kunci, d.no, d.perihal, d.nama, d.jabatan, ttdWaktu(d.waktu), d.operator ?? null, d.fuelman_pendamping ?? null])).rows[0];
      res.json({ token: row.token });
    } catch (e) { if (tableNotReady(e)) return ttdNotReady(res); throw e; }
  }));

  // Spreadsheet aplikasi tetap jalan di belakang, tidak tampil di APK: admin download dari web.
  r.get("/spreadsheet-apk.csv", ...admin, wrap(async (req, res) => {
    const rows = (await pool.query(`SELECT client_id, to_char(waktu_isi AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI') waktu,
        nrp, ft, cn, lokasi, hm, volume, status, cara_kirim FROM refuel_mirror ORDER BY waktu_isi DESC NULLS LAST LIMIT 20000`)).rows;
    const escCsv = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const csv = ["id,waktu,nrp,ft,unit,lokasi,hm,volume,status,cara_kirim",
      ...rows.map((r) => [r.client_id, r.waktu, r.nrp, r.ft, r.cn, r.lokasi, r.hm, r.volume, r.status, r.cara_kirim].map(escCsv).join(","))].join("\n");
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="spreadsheet-apk-refueling.csv"' }).send(csv);
  }));

  r.get("/transactions", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { std, day } = req.query;
    if (!std || !isDate(day)) return bad(res, "std and day (YYYY-MM-DD) required");
    const info = (await loadMaster(pool)).info[P.norm(std)];
    if (!info) return res.json({ ss6: [], sap: [] });
    const a = (await pool.query("SELECT transaction_id, unit_raw, shift, to_char(jam,'HH24:MI:SS') jam, volume::float v, gas_station, fuelman FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND unit_id=$1 AND tanggal=$2 ORDER BY jam, transaction_id", [info.id, day])).rows;
    const b = (await pool.query("SELECT material_document, mvt_type, sloc, order_no, text, reference, to_char(time_of_entry,'HH24:MI:SS') t, (-qty)::float q FROM sap_movements WHERE unit_id=$1 AND doc_date=$2 ORDER BY material_document, doc_item", [info.id, day])).rows;
    res.json({ ss6: a.map((x) => [x.transaction_id, x.unit_raw, String(x.shift ?? ""), x.jam || "", x.v, x.gas_station, x.fuelman || ""]),
      sap: b.map((x) => [x.material_document, x.mvt_type || "", x.sloc || "", x.order_no || "", x.text || "", x.reference || "", x.t || "", x.q]) });
  }));

  // one unit's SS6 + SAP rows over a range, plus a summary: the sheets of "Export transaksi"
  r.get("/transactions/export", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { std, from } = req.query, to = req.query.to || from;
    if (!std || !isDate(from) || !isDate(to)) return bad(res, "std, from dan to (YYYY-MM-DD) wajib diisi");
    if (to < from) return bad(res, "Tanggal akhir tidak boleh sebelum tanggal awal.");
    const re = rangeError(from, to, 62); if (re) return bad(res, re);
    const info = (await loadMaster(pool)).info[P.norm(std)];
    if (!info) return bad(res, "Unit tidak ada di Master Unit.", 404);
    const a = (await pool.query(`SELECT to_char(tanggal,'YYYY-MM-DD') d, transaction_id id, unit_raw raw, shift, to_char(jam,'HH24:MI:SS') jam,
      volume::float v, hm::float hm, gas_station gs, lokasi, fuelman fm FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND unit_id=$1 AND tanggal BETWEEN $2 AND $3
      ORDER BY tanggal, jam, transaction_id`, [info.id, from, to])).rows;
    const b = (await pool.query(`SELECT to_char(doc_date,'YYYY-MM-DD') d, material_document doc, doc_item item, mvt_type mvt, sloc, order_no "order", text,
      reference ref, to_char(time_of_entry,'HH24:MI:SS') t, (-qty)::float q FROM sap_movements WHERE unit_id=$1 AND doc_date BETWEEN $2 AND $3
      ORDER BY doc_date, material_document, doc_item`, [info.id, from, to])).rows;
    const dibuat = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ") + " WITA";
    res.json({ nama: `TRANSAKSI_${info.c}_${from === to ? from : `${from}_sd_${to}`}`.replace(/[^A-Za-z0-9_-]+/g, "_"),
      sheets: P.txExportSheets({ unit: info, from, to, ss6: a, sap: b, dibuat }) });
  }));

  // the Presisi per unit list (units as filtered on screen) over a range: SUMMARY + DETAIL SS6 + DETAIL SAP for every unit
  r.post("/transactions/export-units", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const { from } = req.body || {}, to = (req.body || {}).to || from, codes = (req.body || {}).units;
    if (!isDate(from) || !isDate(to)) return bad(res, "from dan to (YYYY-MM-DD) wajib diisi");
    if (to < from) return bad(res, "Tanggal akhir tidak boleh sebelum tanggal awal.");
    const re = rangeError(from, to, 62); if (re) return bad(res, re);
    if (!Array.isArray(codes) || !codes.length) return bad(res, "Tidak ada unit untuk di-export.");
    if (codes.length > 5000) return bad(res, "Maksimal 5000 unit sekali export.");
    const M = await loadMaster(pool), seen = new Set(), units = [];
    codes.forEach((c) => { const info = M.info[P.norm(c)]; if (info && !seen.has(info.id)) { seen.add(info.id); units.push(info); } });
    if (!units.length) return bad(res, "Unit tidak ada di Master Unit.", 404);
    const ids = units.map((u) => u.id);
    const a = (await pool.query(`SELECT unit_id::text, to_char(tanggal,'YYYY-MM-DD') d, transaction_id id, unit_raw raw, shift, to_char(jam,'HH24:MI:SS') jam,
      volume::float v, hm::float hm, gas_station gs, lokasi, fuelman fm FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND unit_id = ANY($1::uuid[]) AND tanggal BETWEEN $2 AND $3
      ORDER BY tanggal, jam, transaction_id`, [ids, from, to])).rows;
    const b = (await pool.query(`SELECT unit_id::text, to_char(doc_date,'YYYY-MM-DD') d, material_document doc, doc_item item, mvt_type mvt, sloc, order_no "order", text,
      reference ref, to_char(time_of_entry,'HH24:MI:SS') t, (-qty)::float q FROM sap_movements WHERE unit_id = ANY($1::uuid[]) AND doc_date BETWEEN $2 AND $3
      ORDER BY doc_date, material_document, doc_item`, [ids, from, to])).rows;
    const dibuat = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ") + " WITA";
    res.json({ nama: `PRESISI_PER_UNIT_${from === to ? from : `${from}_sd_${to}`}`,
      sheets: P.txExportUnitsSheets({ units: units.map((u) => ({ ...u, id: String(u.id) })), from, to, ss6: a, sap: b, dibuat }) });
  }));

  r.get("/master", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    res.json({ rows: (await loadMaster(pool)).rows.map((x) => [x.row, x.jenis, x.owner, x.type, x.alias, x.std, x.note, x.kat1, x.kat2, x.aktif]) });
  }));
  r.get("/recommend", auth(), wrap(async (req, res) => { if (blockReceivingMode(req, res)) return; res.json({ rows: P.recommend(req.query.code, await loadMaster(pool), 6) }); }));

  r.post("/unit", ...admin, wrap(async (req, res) => {
    const d = req.body || {};
    const alias = String(d.alias || "").replace(/\s+/g, " ").trim(), std = String(d.std || "").replace(/\s+/g, " ").trim().toUpperCase();
    if (!alias || !std) return bad(res, "KODE UNIT SS6 & SAP dan KODE UNIT STANDAR wajib diisi.");
    const jenis = String(d.jenis || "").trim().toUpperCase(), owner = String(d.owner || "").trim().toUpperCase(), tipe = String(d.type || "").trim();
    const kat1 = String(d.kat1 || "").trim(), kat2 = String(d.kat2 || "").trim();
    const aktif = (d.aktif === undefined || d.aktif === null || d.aktif === "") ? null
      : (d.aktif === true || d.aktif === 1 || d.aktif === "1" || String(d.aktif).toLowerCase() === "true" || String(d.aktif).toLowerCase() === "aktif");
    const client = await pool.connect(); let out;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('master_unit'))");
      const all = (await client.query("SELECT seq::int AS seq, alias, unit_id FROM unit_aliases")).rows, ka = P.norm(alias);
      let target = d.row ? all.find((x) => x.seq === Number(d.row)) : all.find((x) => P.norm(x.alias) === ka);
      if (d.row && !target) throw new Bad("Baris master tidak ditemukan.");
      if (d.row) { const dup = all.find((x) => x.seq !== target.seq && P.norm(x.alias) === ka); if (dup) throw new Bad(`Kode "${alias}" sudah dipakai di baris ${dup.seq}.`); }
      const isNew = !target;
      let unit = (await client.query("SELECT id FROM units WHERE upper(regexp_replace(trim(kode_standar),'\\s+',' ','g')) = $1", [P.norm(std)])).rows[0];
      if (unit) await client.query("UPDATE units SET jenis=$2, owner=$3, tipe=$4, kategori1=$5, kategori2=$6, aktif=COALESCE($7, aktif) WHERE id=$1", [unit.id, jenis || null, owner || null, tipe || null, kat1 || null, kat2 || null, aktif]);
      else unit = (await client.query("INSERT INTO units (kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7, true)) RETURNING id", [std, jenis || null, owner || null, tipe || null, kat1 || null, kat2 || null, aktif])).rows[0];
      const note = String(d.note || (isNew ? (P.norm(alias) === P.norm(std) ? "Sesuai kode standar" : "Nama beda, disamakan") : "")).trim();
      const row = target
        ? (await client.query("UPDATE unit_aliases SET alias=$2, unit_id=$3, catatan=$4 WHERE seq=$1 RETURNING seq::int AS seq", [target.seq, alias, unit.id, note || null])).rows[0]
        : (await client.query("INSERT INTO unit_aliases (alias, unit_id, catatan) VALUES ($1,$2,$3) RETURNING seq::int AS seq", [alias, unit.id, note || null])).rows[0];
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'unit_aliases',$3,$4)", [req.user.id, isNew ? "TAMBAH" : "UBAH", String(row.seq), { alias, std, jenis, owner, tipe, kat1, kat2, aktif }]);
      await client.query("COMMIT"); out = { row: row.seq, isNew, leftUnit: target && target.unit_id !== unit.id ? target.unit_id : null };
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); if (e.code === "23505") return bad(res, `Kode "${alias}" sudah ada di master.`, 409); throw e; }
    finally { client.release(); }
    await resolveUnitIds(pool);                                  // before cleanup so no row still points at an orphan unit
    // only the unit this alias row just moved away from may disappear (and only if nothing else uses it);
    // units that never had an alias row (duplicate-alias rows of the old master) must stay
    if (out.leftUnit) await pool.query("DELETE FROM units u WHERE u.id=$1 AND NOT EXISTS (SELECT 1 FROM unit_aliases a WHERE a.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM ss6_transactions s WHERE s.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM sap_movements p WHERE p.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM ba_units b WHERE b.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM hm_readings h WHERE h.unit_id=u.id)", [out.leftUnit]).catch(() => {});
    res.json({ row: out.row, isNew: out.isNew });
  }));

  r.post("/rebuild", ...admin, wrap(async (_req, res) => { const { M } = await resolveUnitIds(pool); await setUpdated(pool); res.json(await rebuildSummary(pool, M)); }));
  r.post("/periode", ...admin, wrap(async (req, res) => {
    const m = String((req.body || {}).month || "");
    if (m && !/^\d{4}-\d{2}$/.test(m)) return bad(res, "Format periode yyyy-mm");
    await putSetting(pool, "PERIODE", m);
    const { M } = await resolveUnitIds(pool); await setUpdated(pool); res.json(await rebuildSummary(pool, M));
  }));

  r.get("/upload-config", ...admin, wrap(async (_req, res) => {
    const p = await getSetting(pool, "PERIODE");
    res.json({ SS6: P.SS6_HEADERS, SAP: P.SAP_HEADERS, periode: typeof p === "string" ? p : "", aktif: await activePeriod(pool) });
  }));

  // staged upload (the page sends 3000-row chunks): start -> chunk... -> finish. Rows are added/updated by key; old data stays.
  const openBatch = async (uid, type) => (await pool.query("SELECT id FROM upload_batches WHERE status='OPEN' AND user_id=$1 AND jenis=$2 ORDER BY waktu DESC LIMIT 1", [uid, type])).rows[0];
  const okType = (t) => (t === "SS6" || t === "SAP" ? t : null);
  r.post("/upload/start", ...admin, wrap(async (req, res) => {
    const type = okType((req.body || {}).type), n = Number((req.body || {}).nRows) || 0;
    if (!type) return bad(res, "type harus SS6 atau SAP");
    try {
      await pool.query("DELETE FROM upload_batches WHERE status='OPEN' AND user_id=$1 AND jenis=$2", [req.user.id, type]);
      await pool.query("INSERT INTO upload_batches (jenis, nama_file, jumlah_baris, user_id, status) VALUES ($1,'(web)',$2,$3,'OPEN')", [type, n, req.user.id]);
    } catch (e) { if (tableNotReady(e)) return uploadNotReady(res, "upload SS6/SAP", "db/003_presisi.sql"); throw e; }
    res.json(true);
  }));
  r.post("/upload/chunk", ...admin, wrap(async (req, res) => {
    const { type: t, startIndex, rows } = req.body || {}, type = okType(t);
    if (!type || !Array.isArray(rows)) return bad(res, "type dan rows wajib");
    try {
      const b = await openBatch(req.user.id, type); if (!b) return bad(res, "Upload belum dimulai.");
      const base = Number(startIndex) || 0;
      for (let i = 0; i < rows.length; i += 500) {
        const part = rows.slice(i, i + 500), params = [];
        const tup = part.map((row, k) => { params.push(b.id, base + i + k, JSON.stringify(row)); return `($${k * 3 + 1}::uuid,$${k * 3 + 2}::int,$${k * 3 + 3}::jsonb)`; });
        await pool.query(`INSERT INTO upload_staging (batch_id, seq, data) VALUES ${tup.join(",")} ON CONFLICT (batch_id, seq) DO UPDATE SET data=EXCLUDED.data`, params);
      }
    } catch (e) { if (tableNotReady(e)) return uploadNotReady(res, "upload SS6/SAP", "db/003_presisi.sql"); throw e; }
    res.json(rows.length);
  }));
  r.post("/upload/finish", ...admin, wrap(async (req, res) => {
    const type = okType((req.body || {}).type);
    if (!type) return bad(res, "type harus SS6 atau SAP");
    let b, raw;
    try {
      b = await openBatch(req.user.id, type); if (!b) return bad(res, "Upload belum dimulai.");
      raw = (await pool.query("SELECT data FROM upload_staging WHERE batch_id=$1 ORDER BY seq", [b.id])).rows.map((x) => x.data);
    } catch (e) { if (tableNotReady(e)) return uploadNotReady(res, "upload SS6/SAP", "db/003_presisi.sql"); throw e; }
    const parsed = new Map(); let skipped = 0;
    for (const row of raw) {
      const o = type === "SS6" ? P.parseSs6Row(row) : P.parseSapRow(row);
      if (!o) { skipped++; continue; }
      o.batch_id = b.id; parsed.set(type === "SS6" ? o.transaction_id : o.material_document + "|" + o.doc_item, o);   // same key twice in a file: last one wins
    }
    const client = await pool.connect(); let counts;
    try {
      await client.query("BEGIN");
      counts = type === "SS6" ? await upsert(client, "ss6_transactions", SS6_COLS, ["transaction_id"], [...parsed.values()])
                              : await upsert(client, "sap_movements", SAP_COLS, ["material_document", "doc_item"], [...parsed.values()]);
      // Satu suara: SS6 validasi berkala — pasangan input web disesuaikan (tidak dobel,
      // revisi SS6 dipakai), yang belum ada di SS6 tetap pakai input web.
      counts.disesuaikan = type === "SS6" ? await reconcileSs6Upload(client, b.id) : 0;
      await client.query("UPDATE upload_batches SET jumlah_baris=$2, baru=$3, diperbarui=$4, status='DONE' WHERE id=$1", [b.id, raw.length, counts.inserted, counts.updated]);
      await client.query("DELETE FROM upload_staging WHERE batch_id=$1", [b.id]);
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'upload',$2,$3,$4)", [req.user.id, type === "SS6" ? "ss6_transactions" : "sap_movements", b.id, { rows: raw.length, ...counts, dilewati: skipped }]);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      if (tableNotReady(e)) return uploadNotReady(res, "upload SS6/SAP", "db/003_presisi.sql");
      throw e;
    } finally { client.release(); }
    // Sudah commit: resolveUnitIds degrade per tabel, ringkasan/stamp yang gagal
    // karena tabel belum siap tidak boleh menggagalkan upload yang sudah masuk.
    const { M } = await resolveUnitIds(pool);
    let summary = {};
    try { await setUpdated(pool); summary = await rebuildSummary(pool, M); }
    catch (e) { if (!tableNotReady(e)) throw e; console.error("upload finish degrade ringkasan", e.message); }
    res.json({ ...summary, baru: counts.inserted, diperbarui: counts.updated, disesuaikan: counts.disesuaikan || 0, dilewati: skipped + (raw.length - skipped - parsed.size) });
  }));

  /* ---------- HM (Hour Meter) awal+akhir: one row per work segment (unit + date + shift + NRP + HM Start) ---------- */
  // Single POST (no staged start/chunk/finish, no upload_batches row — a batch here must not touch the presisi UPDATED stamp).
  // Rows are parsed by P.parseHmRow (bad rows are skipped with a per-row reason); same unit_raw + tanggal + shift +
  // nrp + hm_awal twice in a file: one row (dedupHmRows merges; an empty HM Stop never erases a known stop).
  // HM awal below the previous day's last HM akhir is accepted with a warning, not blocked.
  const HM_COLS = ["unit_raw", "unit_id", "tanggal", "shift", "nrp", "nama", "dept", "activity", "hm_awal", "hm_akhir", "sumber", "fuel_truck", "lokasi", "uploaded_by"];
  r.post("/hm/upload", ...admin, wrap(async (req, res) => {
   try {
    const rows = (req.body || {}).rows;
    if (!Array.isArray(rows) || !rows.length) return bad(res, "rows wajib diisi");
    const today = makassarToday(), M = await loadMaster(pool);
    const parsed = [], errors = [];
    rows.forEach((r, i) => {
      const o = P.parseHmRow(r || {}, M, today);
      if (o.error) errors.push({ baris: i + 2, unit: String((r || {}).UNIT ?? (r || {}).FT ?? "").trim(), alasan: o.error });
      else parsed.push({ ...o.row, baris: i + 2 });
    });
    const deduped = P.dedupHmRows(parsed);
    // HM awal turun dari hari sebelumnya: compare against the latest HM akhir (else HM awal) of an earlier date
    // (DB history + earlier rows of this same file, in date order); accepted + warned, never blocked.
    // Same-date segments never warn against each other (a later segment of the same day is not "previous day").
    const units = [...new Set(deduped.map((r) => r.unit_raw))];
    const hist = units.length ? (await pool.query("SELECT unit_raw, to_char(tanggal,'YYYY-MM-DD') tanggal, MAX(COALESCE(hm_akhir, hm_awal))::float hm FROM hm_readings WHERE unit_raw = ANY($1::text[]) GROUP BY unit_raw, tanggal ORDER BY unit_raw, tanggal", [units])).rows : [];
    const byUnit = {};
    hist.forEach((h) => (byUnit[h.unit_raw] || (byUnit[h.unit_raw] = [])).push([h.tanggal, h.hm]));
    const peringatan = [];
    [...deduped].sort((a, b) => (a.unit_raw < b.unit_raw ? -1 : a.unit_raw > b.unit_raw ? 1 : a.tanggal < b.tanggal ? -1 : a.tanggal > b.tanggal ? 1 : a.hm_awal - b.hm_awal)).forEach((r) => {
      const list = byUnit[r.unit_raw] || (byUnit[r.unit_raw] = []);
      let prev = null;
      for (const [d, h] of list) { if (d < r.tanggal) prev = [d, h]; else break; }
      if (prev && r.hm_awal < prev[1]) peringatan.push({ baris: r.baris, unit: r.unit_raw, alasan: `HM awal turun dari ${prev[1]} (${prev[0]}) menjadi ${r.hm_awal}` });
      const end = r.hm_akhir === null || r.hm_akhir === undefined ? r.hm_awal : r.hm_akhir;
      const at = list.findIndex(([d]) => d >= r.tanggal);   // same date (DB row / earlier segment being updated) -> keep the max end; else insert in order
      if (at >= 0 && list[at][0] === r.tanggal) list[at][1] = Math.max(list[at][1], end); else list.splice(at < 0 ? list.length : at, 0, [r.tanggal, end]);
    });
    const now = new Date(), toSave = deduped.map(({ baris, ...r }) => ({ ...r, uploaded_by: req.user.id, updated_at: now }));
    const client = await pool.connect(); let counts;
    try {
      await client.query("BEGIN");
      // generic upsert() only SETs the passed columns, so updated_at refreshes on update (and defaults to now() on insert)
      counts = await upsert(client, "hm_readings", [...HM_COLS, "updated_at"], ["unit_raw", "tanggal", "shift", "nrp", "hm_awal"], toSave, ["hm_akhir"]);
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'upload','hm_readings',$2)",
        [req.user.id, { rows: rows.length, baru: counts.inserted, diperbarui: counts.updated, dilewati: errors.length }]);
      await client.query("COMMIT");
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
    res.json({ baru: counts.inserted, diperbarui: counts.updated, dilewati: errors.length, errors, peringatan });
   } catch (e) { if (tableNotReady(e)) return uploadNotReady(res, "HM (hm_readings)", "db/016_hm_readings.sql dan db/017_hm_readings_awal_akhir.sql"); throw e; }
  }));

  /* ---------- Master unit mass upload (POST /api/presisi/master/upload) ---------- */
  // One POST {rows, dry, namaFile}: rows are the wire objects the client build()
  // sends (fuNormKey-normalised headers + baris = file row number). Dry-run parses
  // + matches against the master and returns counts + preview without writing
  // anything. The real run writes in one transaction under the same advisory lock
  // as POST /unit, then resolveUnitIds(); it never touches the presisi UPDATED
  // stamp (the page shows the dirty bar instead, like POST /unit).
  const MASTER_MAX_ROWS = 2000;
  const masterUploadMaps = async (client) => {
    const units = (await client.query("SELECT id, kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif FROM units ORDER BY seq")).rows;
    const aliases = (await client.query("SELECT a.seq::int AS seq, a.alias, a.unit_id, u.kode_standar, a.catatan FROM unit_aliases a JOIN units u ON u.id = a.unit_id ORDER BY a.seq")).rows;
    const dup = new Set((await client.query("SELECT upper(regexp_replace(trim(kode_standar),'\\s+',' ','g')) n FROM units GROUP BY 1 HAVING count(*)>1")).rows.map((x) => x.n));
    const storageCodes = new Set((await client.query("SELECT kode FROM storages")).rows.map((x) => P.norm(x.kode)));
    return { M: P.buildMaster(units, aliases), units, aliases, dup, storageCodes };
  };
  r.post("/master/upload", ...admin, wrap(async (req, res) => {
    const body = req.body || {};
    const rows = body.rows;
    if (!Array.isArray(rows) || !rows.length) return bad(res, "rows wajib diisi");
    if (rows.length > MASTER_MAX_ROWS) return bad(res, `Terlalu banyak baris (maks. ${MASTER_MAX_ROWS})`);
    const dry = body.dry === true;
    // parse + file dedup (pure; baris defaults to i+2 when the client sends none)
    const parsed = [], parseErrors = [];
    rows.forEach((r, i) => {
      const withBaris = { ...(r || {}), baris: Number((r || {}).baris) || i + 2 };
      const o = P.parseMasterRow(withBaris);
      if (o.error) parseErrors.push({ baris: withBaris.baris, unit: String((r || {}).KODE_UNIT_SS6_SAP ?? (r || {}).ALIAS ?? "").trim(), alasan: o.error });
      else parsed.push(o.row);
    });
    const ded = P.dedupMasterRows(parsed);
    if (dry) {
      const { M, dup, storageCodes } = await masterUploadMaps(pool);
      const plan = P.planMasterRows(ded.rows, M, dup, storageCodes);
      const allErrors = [...parseErrors, ...ded.errors, ...plan.errors];
      const sum = P.summarizeMasterUpload(plan.planned, [...ded.errors, ...plan.errors], parseErrors);
      return res.json({ ...sum, errors: allErrors, peringatan: plan.peringatan, unitIdDiperbarui: 0 });
    }
    const client = await pool.connect();
    let counts, allErrors, peringatan, changed, leftUnits = [];
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('master_unit'))");
      const { M, units, aliases, dup, storageCodes } = await masterUploadMaps(client);
      const plan = P.planMasterRows(ded.rows, M, dup, storageCodes);
      allErrors = [...parseErrors, ...ded.errors, ...plan.errors];
      peringatan = plan.peringatan;
      counts = P.summarizeMasterUpload(plan.planned, [...ded.errors, ...plan.errors], parseErrors);
      delete counts.preview;
      // live maps for the write (norm -> row); the plan was simulated on the same snapshot
      const unitByNorm = new Map(units.map((u) => [P.norm(u.kode_standar), u]));
      const aliasByNorm = new Map(aliases.map((a) => [P.norm(a.alias), a]));
      leftUnits = [];
      const UNIT_COLS = [["jenis", "jenis"], ["owner", "owner"], ["tipe", "tipe"], ["kat1", "kategori1"], ["kat2", "kategori2"], ["aktif", "aktif"]];
      for (const p of plan.planned) {
        let unit = unitByNorm.get(p.stdNorm);
        if (!unit) {
          unit = (await client.query("INSERT INTO units (kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif",
            [p.std, p.fields.jenis ?? null, p.fields.owner ?? null, p.fields.tipe ?? null, p.fields.kat1 ?? null, p.fields.kat2 ?? null, p.fields.aktif ?? true])).rows[0];
          unitByNorm.set(p.stdNorm, unit);
        } else if (Object.keys(p.fields).length) {
          // only SET provided fields; the rest keep their stored value (R1)
          const sets = [], params = [unit.id];
          for (const [f, c] of UNIT_COLS) if (p.fields[f] !== undefined) { params.push(p.fields[f]); sets.push(`${c}=$${params.length}`); }
          if (sets.length) await client.query(`UPDATE units SET ${sets.join(",")} WHERE id=$1`, params);
        }
        const ex = aliasByNorm.get(p.aliasNorm);
        const note = p.catatan !== null && p.catatan !== undefined ? p.catatan
          : (ex ? ex.catatan : (p.aliasNorm === p.stdNorm ? "Sesuai kode standar" : "Nama beda, disamakan"));
        if (!ex) {
          const row = (await client.query("INSERT INTO unit_aliases (alias, unit_id, catatan) VALUES ($1,$2,$3) RETURNING seq::int AS seq, alias, unit_id, catatan", [p.alias, unit.id, note || null])).rows[0];
          aliasByNorm.set(p.aliasNorm, { ...row, kode_standar: unit.kode_standar });
        } else if (ex.alias !== p.alias || ex.unit_id !== unit.id || (ex.catatan || null) !== (note || null)) {
          if (ex.unit_id !== unit.id) leftUnits.push(ex.unit_id);
          await client.query("UPDATE unit_aliases SET alias=$2, unit_id=$3, catatan=$4 WHERE seq=$1", [ex.seq, p.alias, unit.id, note || null]);
          aliasByNorm.set(p.aliasNorm, { ...ex, alias: p.alias, unit_id: unit.id, catatan: note || null });
        }
      }
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'upload','units',$2)",
        [req.user.id, { rows: rows.length, baru: counts.baru, baruAlias: counts.baruAlias, diperbarui: counts.diperbarui, dilewati: counts.dilewati, namaFile: String(body.namaFile || "") }]);
      await client.query("COMMIT");
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
    const r2 = await resolveUnitIds(pool); changed = r2.changed;
    // an alias that moved away may leave an orphan unit behind (same rule as POST /unit)
    for (const id of [...new Set(leftUnits)]) {
      await pool.query("DELETE FROM units u WHERE u.id=$1 AND NOT EXISTS (SELECT 1 FROM unit_aliases a WHERE a.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM ss6_transactions s WHERE s.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM sap_movements p WHERE p.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM ba_units b WHERE b.unit_id=u.id) AND NOT EXISTS (SELECT 1 FROM hm_readings h WHERE h.unit_id=u.id)", [id]).catch(() => {});
    }
    res.json({ ...counts, errors: allErrors, peringatan, unitIdDiperbarui: changed });
  }));

  r.get("/hm", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    let from = isDate(req.query.from) ? req.query.from : makassarToday().slice(0, 7) + "-01";
    let to = isDate(req.query.to) ? req.query.to : makassarToday();
    if (to < from) [from, to] = [to, from];
    const { rows } = await pool.query(
      "SELECT unit_raw, unit_id, to_char(tanggal,'YYYY-MM-DD') tanggal, shift, nrp, nama, dept, activity, hm_awal::float hm_awal, hm_akhir::float hm_akhir, sumber, fuel_truck, lokasi, to_char(updated_at AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI') diperbarui FROM hm_readings WHERE tanggal BETWEEN $1 AND $2 ORDER BY tanggal DESC, unit_raw, hm_awal",
      [from, to]);
    res.json({ from, to, rows });
  }));

  r.get("/simulasi", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const v = await getSetting(pool, "SIMULASI_MAINTANK");
    const data = JSON.parse(JSON.stringify(v && typeof v === "object" ? v : SIMULASI_SEED));
    // Tanggal yang sudah lewat / hari ini: Actual otomatis dari Penerimaan (qty flow per
    // supplier/transportir), Pengembalian BIB dari Non-PO PASOK ke maintank, dan
    // Pengeluaran dari total SS6 presisi. Besok ke depan tetap Plan manual.
    const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const [rec, ss6] = await Promise.all([
      pool.query(`SELECT to_char(r.tanggal,'YYYY-MM-DD') d, upper(coalesce(nullif(btrim(po.supplier),''), r.transportir)) v,
        sum(r.qty_flow)::float q FROM receivings r LEFT JOIN purchase_orders po ON po.no_po=r.no_po
        WHERE r.deleted_at IS NULL AND r.tanggal <= $1::date GROUP BY 1,2`, [today]),
      pool.query(`SELECT to_char(tanggal,'YYYY-MM-DD') d, sum(volume)::float q FROM ss6_transactions
        WHERE coalesce(volume,0) <> 0 AND tanggal <= $1::date GROUP BY 1`, [today]),
    ]);
    const act = {};
    const blank = () => ({ supplyPpn: 0, supplySadp: 0, supplyPwp: 0, supplyTem: 0, supplyPpi: 0, pengembalian: 0, pengeluaran: 0, _rec: false, _npo: false, _ss6: false });
    for (const r of rec.rows) { const a = act[r.d] = act[r.d] || blank(); a._rec = true;
      if (/PPN|PERTAMINA/.test(r.v || "")) a.supplyPpn += r.q;
      else if (/SADP/.test(r.v || "")) a.supplySadp += r.q;
      else if (/PWP/.test(r.v || "")) a.supplyPwp += r.q;
      else if (/TEM/.test(r.v || "")) a.supplyTem += r.q;
      else if (/PPI/.test(r.v || "")) a.supplyPpi += r.q; }
    for (const r of ss6.rows) { const a = act[r.d] = act[r.d] || blank(); a._ss6 = true; a.pengeluaran += r.q; }
    data.rows = data.rows || {};
    for (const [d, a] of Object.entries(act)) {
      // hanya timpa tanggal yang memang ada datanya, seed Excel lama tidak di-nol-kan
      const row = { ...(data.rows[d] || {}), jenis: "Aktual", auto: true };
      if (a._rec) Object.assign(row, { supplyPpn: a.supplyPpn, supplySadp: a.supplySadp, supplyPwp: 0, supplyTem: 0, supplyPpi: a.supplyPpi });
      row.pengembalian = 0; // Pengembalian BIB tidak masuk Simulasi Maintank (Joseph 2026-12-23); supply hanya PPN/SADP/PPI
      if (a._ss6) row.pengeluaran = a.pengeluaran;
      data.rows[d] = row;
    }
    res.json(data);
  }));
  r.post("/simulasi", ...admin, wrap(async (req, res) => {
    const v = req.body || {};
    if (!v.params || typeof v.params !== "object" || !v.rows || typeof v.rows !== "object") return bad(res, "Data simulasi tidak lengkap.");
    const rowsIn = JSON.parse(JSON.stringify(v.rows));
    for (const row of Object.values(rowsIn)) if (row && row.auto) {
      delete row.auto; delete row.supplyPpn; delete row.supplySadp; delete row.supplyPwp;
      delete row.supplyTem; delete row.supplyPpi; delete row.pengembalian; delete row.pengeluaran; }
    const clean = { params: v.params, rows: rowsIn, forecast: Array.isArray(v.forecast) ? v.forecast.slice(0, 400) : [] };
    await putSetting(pool, "SIMULASI_MAINTANK", clean);
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'UBAH','settings',$2)", [req.user.id, { SIMULASI_MAINTANK: "update" }]);
    res.json(clean);
  }));
  // Laporan WA dashboard: Opening/Closing Shift 1 dan Shift 2 bisa diupdate
  // per tanggal+shift+jenis (Joseph 2026-12-26). Opening = stock awal slot,
  // Closing = stock akhir slot; GL shift 2 memakai slot shift 2 yang sama.
  r.get("/laporan-fuel", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const tanggal = isDate(req.query.tanggal) ? req.query.tanggal : makassarToday();
    const shift = req.query.shift === "2" ? 2 : 1;
    const jenis = String(req.query.jenis || "OPENING").toUpperCase() === "CLOSING" ? "CLOSING" : "OPENING";
    const yest = keyAdd(tanggal, -1);
    const cfg = await dashCfg(pool);
    const D = await toLedgerInput(pool);
    const L = ledger(D, keyAdd(tanggal, -45), tanggal);
    const { stock, dari, tanpaSounding } = laporanStock(D.sto, L, tanggal, shift, jenis);
    // Penerimaan yang sudah terjadi sampai titik laporan.
    const penDate = jenis === "OPENING" && shift === 1 ? yest : tanggal;
    const penShifts = jenis === "OPENING" && shift === 1 ? [1, 2]
      : jenis === "CLOSING" && shift === 2 ? [1, 2] : [1];
    const pen = await safeRows(pool, `SELECT upper(coalesce(nullif(btrim(po.supplier),''), r.transportir)) v, r.shift,
      sum(r.qty_flow)::float q FROM receivings r LEFT JOIN purchase_orders po ON po.no_po=r.no_po
      WHERE r.deleted_at IS NULL AND r.tanggal=$1::date AND r.shift = ANY($2::int[]) GROUP BY 1,2`, [penDate, penShifts]);
    const manual = await getSetting(pool, "LAPORAN_FUEL");
    res.json({ today: tanggal, tanggal, yest, shift, jenis, penDate, penShifts,
      basis: cfg.pakai || 680000, stock, stockDari: dari, tanpaSounding, pen,
      manual: manual && typeof manual === "object" ? manual : null });
  }));
  r.post("/laporan-fuel", ...admin, wrap(async (req, res) => {
    const v = req.body || {};
    const cleanKapal = (list) => (Array.isArray(list) ? list : []).slice(0, 30).map((k) => ({
        supplier: String(k.supplier || "PPN"), nama: String(k.nama || ""), warna: String(k.warna || "🔴"),
        kap: String(k.kap || ""), normal: String(k.normal || ""), start: String(k.start || "-"),
        plan: String(k.plan || "-"), cargo: String(k.cargo || "-"), sisa: String(k.sisa || "-"),
        port: String(k.port || "-") }));
    const cleanStock = (x) => x && typeof x === "object"
      ? { mt: N(Number(x.mt)), fs10: N(Number(x.fs10)), ft: N(Number(x.ft)), manual: x.manual === true } : null;
    const snapshots = {};
    if (v.snapshots && typeof v.snapshots === "object") {
      Object.keys(v.snapshots).filter((k) => /^\d{4}-\d{2}-\d{2}\|[12]\|(OPENING|CLOSING)$/.test(k))
        .sort().slice(-120).forEach((k) => { const x = v.snapshots[k] || {};
          snapshots[k] = { kapal: cleanKapal(x.kapal),
            planOrder: x.planOrder && typeof x.planOrder === "object" ? x.planOrder : {},
            stock: cleanStock(x.stock) }; });
    }
    const clean = { kapal: cleanKapal(v.kapal),
      planOrder: v.planOrder && typeof v.planOrder === "object" ? v.planOrder : {}, snapshots };
    await putSetting(pool, "LAPORAN_FUEL", clean);
    res.json(clean);
  }));
  r.get("/bast", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const v = await getSetting(pool, "BAST_HISTORI");
    const list = Array.isArray(v) ? v : [];
    res.json(list.map((x) => ({ ...x, feedback: x.feedback ? { name: x.feedback.name, type: x.feedback.type } : null })));
  }));
  r.get("/bast/feedback/:id", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const v = await getSetting(pool, "BAST_HISTORI");
    const item = (Array.isArray(v) ? v : []).find((x) => x.id === req.params.id);
    if (!item || !item.feedback) return bad(res, "Feedback BA belum ada.");
    res.json(item.feedback);
  }));
  r.post("/bast", ...admin, wrap(async (req, res) => {
    const list = Array.isArray(req.body && req.body.list) ? req.body.list.slice(0, 500) : null;
    if (!list) return bad(res, "Data BAST tidak lengkap.");
    const old = await getSetting(pool, "BAST_HISTORI");
    const oldFb = {};
    (Array.isArray(old) ? old : []).forEach((x) => { if (x.feedback) oldFb[x.id] = x.feedback; });
    const clean = list.map((x) => {
      const fb = x.feedback && x.feedback.data ? x.feedback : (x.feedback ? oldFb[x.id] || null : null);
      if (fb && String(fb.data || "").length > 12 * 1024 * 1024) throw new Bad("File feedback terlalu besar (maks ±8 MB).");
      return { id: String(x.id || ""), dibuat: String(x.dibuat || ""), dari: String(x.dari || ""), sampai: String(x.sampai || ""),
        noPo: String(x.noPo || ""), kapal: String(x.kapal || ""), gl: String(x.gl || ""), buat: String(x.buat || ""),
        supplier: String(x.supplier || ""), dept: String(x.dept || ""), feedback: fb };
    }).filter((x) => x.id && x.noPo);
    await putSetting(pool, "BAST_HISTORI", clean);
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'UBAH','settings',$2)", [req.user.id, { BAST_HISTORI: clean.length }]);
    res.json(clean.map((x) => ({ ...x, feedback: x.feedback ? { name: x.feedback.name, type: x.feedback.type } : null })));
  }));
  r.get("/rkb-email", auth(), wrap(async (req, res) => {
    const v = await getSetting(pool, "RKB_EMAIL");
    res.json(v && typeof v === "object" ? v : { to: "", cc: "" });
  }));
  r.post("/rkb-email", ...admin, wrap(async (req, res) => {
    const v = { to: String((req.body || {}).to || ""), cc: String((req.body || {}).cc || "") };
    await putSetting(pool, "RKB_EMAIL", v);
    res.json(v);
  }));
  r.post("/rkb-email/send", ...admin, wrap(async (req, res) => {
    const b = req.body || {};
    if (b.rkbId) { const all = await getSetting(pool, "RKB_FUEL");
      const rk = (Array.isArray(all) ? all : []).find((x) => x.id === b.rkbId);
      if (rk && rk.approval && rk.approval !== "APPROVED") return bad(res, "RKB belum di-approve GL."); }
    const cfg = await getSetting(pool, "RKB_EMAIL");
    const to = String(b.to || (cfg && cfg.to) || ""), cc = String(b.cc || (cfg && cfg.cc) || "");
    if (!to) return bad(res, "Email To belum diisi di Pengaturan > EMAIL RKB.");
    const cfgRkb = rkbScriptCfg();
    const { readFileSync } = await import("node:fs");
    let html = String(b.html || "");
    for (const name of ["ba-header", "ba-footer"]) {
      try {
        const b64 = readFileSync(new URL(`../public/img/${name}.jpg`, import.meta.url)).toString("base64");
        html = html.split(`/img/${name}.jpg`).join(`data:image/jpeg;base64,${b64}`)
          .replace(new RegExp(`https?://[^"'\\s]+/img/${name}\\.jpg`, "g"), `data:image/jpeg;base64,${b64}`);
      } catch (e) { /* gambar tidak ketemu: kirim apa adanya */ }
    }
    /* logo tengah QR tanda tangan: path relatif tidak terbaca pembuat PDF */
    try {
      const b64 = readFileSync(new URL("../public/img/qr-logo.svg", import.meta.url)).toString("base64");
      html = html.split("/img/qr-logo.svg").join(`data:image/svg+xml;base64,${b64}`);
    } catch (e) { /* logo tidak ketemu: QR tetap tampil tanpa logo */ }
    if (!rkbScriptEnabled(cfgRkb)) return bad(res, "Email RKB belum diaktifkan di server (env RKB_SCRIPT_URL/RKB_SCRIPT_SECRET).", 503);
    const resp = await fetch(cfgRkb.url, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: rkbScriptBody(cfgRkb, { action: "email", to, cc, subject: String(b.subject || ""),
        body: String(b.body || ""), htmlBody: String(b.htmlBody || ""), html, filename: String(b.filename || "RKB.pdf") }) });
    if (!resp.ok) return bad(res, "Email gagal terkirim.");
    res.json({ ok: true, to, cc });
  }));
  r.get("/rkb", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const v = await getSetting(pool, "RKB_FUEL");
    res.json(Array.isArray(v) ? v : RKB_SEED);
  }));
  r.post("/rkb", ...admin, wrap(async (req, res) => {
    const list = Array.isArray(req.body && req.body.list) ? req.body.list.slice(0, 3000) : null;
    if (!list) return bad(res, "Data RKB tidak lengkap.");
    const clean = list.map((x) => ({
      id: String(x.id || ""), tgl: String(x.tgl || ""), no: x.no, pengaju: String(x.pengaju || ""),
      jabatan: String(x.jabatan || ""), dept: String(x.dept || "SCM-FUEL"), proyek: String(x.proyek || "Girimulya"),
      sheet: !!x.sheet, approval: String(x.approval || ""), approvedBy: String(x.approvedBy || ""), approvedAt: String(x.approvedAt || ""),
      hist: (Array.isArray(x.hist) ? x.hist : []).slice(-200).map((h) => ({ t: String(h.t || ""), aksi: String(h.aksi || ""), oleh: String(h.oleh || ""), ke: String(h.ke || "") })), ss6: !!x.ss6, eta: String(x.eta || ""), tglDatang: String(x.tglDatang || ""), gl: String(x.gl || ""),
      items: (Array.isArray(x.items) ? x.items : []).slice(0, 200).map((it) => ({
        dept: String(it.dept || ""), unit: String(it.unit || "-"), barang: String(it.barang || ""),
        qty: Number(it.qty) || 0, satuan: String(it.satuan || ""), ket: String(it.ket || ""), link: String(it.link || ""), foto: /^rkb\/[A-Za-z0-9_\/.-]+$/.test(String(it.foto || "")) ? String(it.foto) : "", ukuran: String(it.ukuran || ""), part: String(it.part || ""), harga: String(it.harga || ""), idss6: String(it.idss6 || ""), eta: String(it.eta || ""), tglDatang: String(it.tglDatang || ""),
        terima: Number(it.terima) || 0, qtyAwal: Number(it.qtyAwal) || 0, synced: !!it.synced }))
    })).filter((x) => x.id && x.items.length);
    // RKB baru dari web diteruskan ke spreadsheet RKB (Apps Script).
    const cfgRkb = rkbScriptCfg();
    const rows = [];
    clean.forEach((x) => { if (!x.sheet || x.approval !== "APPROVED") return;
      x.items.forEach((it) => { if (it.synced) return;
        rows.push({ idss6: it.idss6, tanggal: x.tgl, no: x.no, pengaju: x.pengaju,
          dibuat: x.pengaju, departemen: x.dept, nama: it.barang, ukuran: it.ukuran,
          kuantitas: it.qty, satuan: it.satuan, part_number: it.part,
          keterangan: it.ket, kisaran_harga: it.harga, link: it.link }); }); });
    if (rows.length && !rkbScriptEnabled(cfgRkb)) console.error("RKB sheet dilewati: env RKB_SCRIPT_URL/RKB_SCRIPT_SECRET belum lengkap; RKB tetap tersimpan di web.");
    if (rows.length && rkbScriptEnabled(cfgRkb)) {
      try {
        const resp = await fetch(cfgRkb.url, { method: "POST",
          headers: { "Content-Type": "application/json" }, body: rkbScriptBody(cfgRkb, { rows }) });
        if (resp.ok) clean.forEach((x) => { if (x.sheet && x.approval === "APPROVED") x.items.forEach((it) => { it.synced = true; }); });
      } catch (e) { /* sheet tidak terjangkau: RKB tetap tersimpan di web, dicoba lagi save berikutnya */ }
    }
    await putSetting(pool, "RKB_FUEL", clean);
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'UBAH','settings',$2)", [req.user.id, { RKB_FUEL: clean.length }]);
    res.json(clean);
  }));

  /* Lampiran foto barang RKB (opsional, pengganti/pelengkap link referensi):
     file di photo store server pola foto penerimaan, path-nya disimpan di item.foto
     dalam settings RKB_FUEL. Tanpa tabel/migrasi baru. */
  r.post("/rkb-foto", ...admin, wrap(async (req, res) => {
    const img = String((req.body || {}).image || "").replace(/^data:image\/[a-z]+;base64,/, "");
    if (!img || img.length > 12 * 1024 * 1024) return bad(res, "Foto tidak valid atau terlalu besar (maks ±8 MB).");
    const d = new Date(Date.now() + 8 * 3600e3);
    const rel = `rkb/${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await rkbFotoStore.put(rel, Buffer.from(img, "base64"), { contentType: "image/jpeg" });
    res.json({ foto: rel });
  }));
  r.get("/rkb-foto", auth(), wrap(async (req, res, next) => {
    const rel = cleanRel(String(req.query.f || ""));
    if (!rel || !rel.startsWith("rkb/")) return res.status(404).json({ error: "Foto tidak ada." });
    rkbFotoStore.send(res, rel, () => res.status(404).json({ error: "Foto tidak ada." }), next);
  }));
  r.get("/dashboard", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    try { res.json(await dashboard(pool, req.query.from, req.query.to, req.user)); } catch (e) { if (e instanceof Bad) return bad(res, e.message); throw e; }
  }));
  r.post("/dashboard/config", ...admin, wrap(async (req, res) => {
    const cfg = req.body || {}, c = await dashCfg(pool);
    c.meta = c.meta || { pakaiResmi: false, capResmi: {} }; c.meta.capResmi = c.meta.capResmi || {};
    if (cfg.pakai !== undefined) { const p = P.toNum(cfg.pakai); if (!(p > 0)) return bad(res, "Pemakaian per hari harus lebih dari 0."); c.pakai = p; c.meta.pakaiResmi = true; }
    if (cfg.cap) { const mtc = await maintankCodes(pool); Object.keys(cfg.cap).forEach((k) => { if (mtc.includes(k)) { c.cap[k] = P.toNum(cfg.cap[k]) || 0; c.meta.capResmi[k] = c.cap[k] > 0; } }); }
    const saved = dashCfgForSave(c);
    await putSetting(pool, "DASH_CFG", saved);
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'UBAH','settings',$2)", [req.user.id, { DASH_CFG: saved }]);
    res.json(await dashCfg(pool));
  }));
  return r;
}

/* Halaman verifikasi publik QR tanda tangan: hanya 5 baris, tanpa login, tanpa data lain. */
export async function ttdVerifikasi(pool, token) {
  let row = null;
  try {
    // Tanpa DDL di jalur publik: tabel belum ada -> degrade "tidak ditemukan".
    row = (await pool.query("SELECT no,perihal,nama,jabatan,waktu,operator,fuelman_pendamping FROM ttd_qr WHERE token=$1", [String(token || "")])).rows[0];
  } catch (e) { if (!tableNotReady(e)) throw e; console.error("ttdVerifikasi degrade", e.message); }
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const body = row
    ? `<div style="font-weight:800;color:#15803d;font-size:20px;margin-bottom:14px">Dokumen SAH</div>
       <div>No: ${esc(row.no)}</div><div>Perihal: ${esc(row.perihal)}</div>
       <div>Ditandatangani: ${esc(row.nama)}${row.jabatan ? ` (${esc(row.jabatan)})` : ""}</div>
       <div>Waktu: ${esc(row.waktu)}</div>
       ${row.operator !== null && row.operator !== undefined ? `<div>Operator bertugas: ${esc(row.operator || "-")}</div><div>Fuelman pendamping: ${esc(row.fuelman_pendamping || "-")}</div>` : ""}`
    : `<div style="font-weight:800;color:#b91c1c;font-size:20px">Dokumen tidak ditemukan</div>`;
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Verifikasi Dokumen</title></head><body style="margin:0;font-family:Arial,sans-serif;background:#f3f4f6;color:#111">
<div style="max-width:440px;margin:48px auto;background:#fff;border:1px solid #ddd;border-radius:12px;padding:24px;font-size:16px;line-height:1.7">
<img src="/img/qr-logo.svg" alt="" style="width:64px;display:block;margin:0 auto 16px">${body}</div></body></html>`;
}
