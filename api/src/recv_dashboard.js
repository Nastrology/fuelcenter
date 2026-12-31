// Dashboard Penerimaan: satu endpoint agregat read-only di atas receivings.
// Plan: docs/dashboard-penerimaan-plan.md; review: docs/dashboard-penerimaan-review.md.
//
// Keputusan definisi yang dikunci di sini (must-fix review):
// 1. Scope alert eksplisit per alert: "rentang" mengikuti filter terpilih,
//    "saat ini" selalu kondisi terkini (A4 PO diam, A5 jalur sepi hari ini,
//    A6 tandon lama, A7 hold). Label scope dikirim ke frontend.
// 2. Persen deviasi utama selalu tertimbang volume:
//    SUM(dev) / SUM(qty_flow) * 100. Rata-rata rasio per ritase hanya tampil
//    dengan label "rata-rata per ritase", tidak pernah sebagai persen utama.
// 3. Loncat flow memakai rantai flowchain.js yang meniru jalRows frontend
//    (penerimaan + transfer + Non-PO per jalur), bukan definisi sempit baru.
// 4. Blok kualitas/alert butuh status blend/merah per baris dari
//    analyzeReceiving existing, jadi endpoint menarik baris mentah terfilter
//    yang sama (kolom minimal) ke Node. Batas keras MAX_RAW_ROWS baris;
//    rentang maksimum 366 hari (~35 ritase/hari = ~12.800 baris) jauh di
//    bawah batas itu. Bila batas terlampaui, endpoint menolak dengan pesan
//    jelas agar user mempersempit filter, bukan diam-diam memotong data.
// 5. Delta vs periode sebelumnya null bila periode sebelumnya 0/kosong;
//    frontend menampilkan "belum ada data pembanding", bukan 0% atau tak hingga.
//
// Semua filter user masuk sebagai parameter query ($1..$n), tidak pernah
// interpolasi string. Persen di respons adalah angka persen (43,2 berarti
// 43,2%), volume liter angka biasa.
import { analyzeReceiving, FAME } from "./receiving.js";
import { chainFlowEvents, summarizeJumps, jalurN } from "./flowchain.js";
import { appCfg } from "./appcfg.js";
import { Bad, isDate, makassarToday, rangeError } from "./util.js";

export const MAX_RANGE_DAYS = 366;
export const MAX_RAW_ROWS = 50000;
const EMPTY = "(kosong)";

const num = (v) => (v === null || v === undefined ? 0 : Number(v) || 0);
const pctOf = (part, whole) => (whole ? (part / whole) * 100 : null);
export const percentDelta = (now, prev) => (prev ? ((now - prev) / prev) * 100 : null);

const dayMs = 86400000;
const parseDay = (s) => Date.parse(`${s}T00:00:00Z`);
const fmtDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (s, n) => fmtDay(parseDay(s) + n * dayMs);
const diffDays = (a, b) => Math.round((parseDay(a) - parseDay(b)) / dayMs);
function isoWeekKey(s) {
  const d = new Date(parseDay(s));
  const day = (d.getUTCDay() + 6) % 7; // Senin=0
  d.setUTCDate(d.getUTCDate() - day + 3); // Kamis minggu yang sama
  const year = d.getUTCFullYear();
  const firstThu = new Date(Date.UTC(year, 0, 4));
  const firstDay = (firstThu.getUTCDay() + 6) % 7;
  firstThu.setUTCDate(firstThu.getUTCDate() - firstDay + 3);
  const week = 1 + Math.round((d - firstThu) / (7 * dayMs));
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export function validateRecvDashQuery(q) {
  const { from, to, shift = "" } = q || {};
  if (!isDate(from) || !isDate(to)) return "from dan to (YYYY-MM-DD) wajib diisi";
  if (to < from) return "to harus >= from";
  const re = rangeError(from, to, MAX_RANGE_DAYS);
  if (re) return re;
  if (shift !== "" && !["1", "2"].includes(String(shift))) return "shift harus 1, 2, atau kosong";
  return null;
}

function cleanFilters(q) {
  const t = (v) => String(v == null ? "" : v).trim().slice(0, 120);
  return {
    from: q.from, to: q.to,
    transportir: t(q.transportir), jalur: t(q.jalur), storage: t(q.storage),
    po: t(q.po), shift: t(q.shift),
  };
}

/** WHERE terparameter untuk receivings alias r. exclude: nama filter yang dilewati. */
function whereRecv(f, { from = f.from, to = f.to, exclude = [] } = {}) {
  const clauses = ["r.deleted_at IS NULL", "r.tanggal BETWEEN $1 AND $2"];
  const params = [from, to];
  const add = (clause, value) => { params.push(value); clauses.push(clause.replace("?", `$${params.length}`)); };
  if (f.transportir && !exclude.includes("transportir")) {
    if (f.transportir === EMPTY) clauses.push("(r.transportir IS NULL OR btrim(r.transportir) = '')");
    else add("r.transportir = ?", f.transportir);
  }
  if (f.jalur && !exclude.includes("jalur")) add("r.jalur = ?", f.jalur);
  if (f.storage && !exclude.includes("storage")) add("r.storage = ?", f.storage);
  if (f.po && !exclude.includes("po")) {
    if (f.po === EMPTY) clauses.push("(r.no_po IS NULL OR btrim(r.no_po) = '')");
    else add("r.no_po = ?", f.po);
  }
  if (f.shift && !exclude.includes("shift")) add("r.shift = ?", Number(f.shift));
  return { sql: clauses.join(" AND "), params };
}

const AGG = `
  count(*)::int AS ritase,
  coalesce(sum(r.qty_flow),0)::float AS volume,
  coalesce(sum(r.kapasitas),0)::float AS kapasitas,
  coalesce(sum(r.vol_tera),0)::float AS vol_tera,
  coalesce(sum(r.vol_tera-r.qty_flow),0)::float AS dev_actual,
  coalesce(sum(r.dev_do),0)::float AS dev_do,
  count(*) FILTER (WHERE r.qty_flow <> 0 AND abs(r.dev_actual / r.qty_flow) > ${FAME.dev})::int AS merah_actual,
  count(*) FILTER (WHERE r.qty_flow <> 0 AND abs(r.dev_do / r.qty_flow) > ${FAME.dev})::int AS merah_do`;

async function aggOne(pool, f, range, exclude) {
  const w = whereRecv(f, { ...range, exclude });
  const r = (await pool.query(`SELECT ${AGG} FROM receivings r WHERE ${w.sql}`, w.params)).rows[0];
  return shapeAgg(r);
}
function shapeAgg(r) {
  const volume = num(r.volume);
  return {
    ritase: num(r.ritase), volume,
    kapasitas: num(r.kapasitas), volTera: num(r.vol_tera),
    devActual: num(r.dev_actual), devActualPct: pctOf(num(r.dev_actual), volume),
    devDo: num(r.dev_do), devDoPct: pctOf(num(r.dev_do), volume),
    merahActual: num(r.merah_actual), merahActualPct: pctOf(num(r.merah_actual), num(r.ritase)),
    merahDo: num(r.merah_do), merahDoPct: pctOf(num(r.merah_do), num(r.ritase)),
    rataPerRitase: r.ritase ? volume / r.ritase : null,
  };
}

/**
 * Seri metrik grafik harian dengan label persis halaman Penerimaan:
 * Qty flow = flow_akhir - flow_awal; Dev. actual = vol_tera - Qty flow;
 * Lost % = Dev. actual / Qty flow; Dev. DO = Qty flow - kapasitas DO;
 * Dev. DO % = Dev. DO / Qty flow. Persen ringkasan tertimbang volume;
 * rata-rata persen harian hanya dari hari aktif dan dilabeli terpisah.
 */
export function dailyMetricSeries(tren) {
  const rows = (tren || []).map((d) => ({
    tanggal: d.tanggal,
    ritase: num(d.ritase),
    qtyFlow: num(d.qtyFlow === undefined ? d.volume : d.qtyFlow),
    devActual: d.devActual === null || d.devActual === undefined ? null : num(d.devActual),
    lostPct: d.devActual === null || d.devActual === undefined ? null
      : d.devActualPct === undefined ? pctOf(num(d.devActual), num(d.qtyFlow === undefined ? d.volume : d.qtyFlow)) : d.devActualPct,
    devDo: d.devDo === null || d.devDo === undefined ? null : num(d.devDo),
    devDoPct: d.devDo === null || d.devDo === undefined ? null
      : d.devDoPct === undefined ? pctOf(num(d.devDo), num(d.qtyFlow === undefined ? d.volume : d.qtyFlow)) : d.devDoPct,
    devActualRitase: num(d.devActualRitase),
    devDoRitase: num(d.devDoRitase),
    merahActual: num(d.merahActual),
    merahDo: num(d.merahDo),
  }));
  const active = rows.filter((d) => d.ritase > 0);
  const sum = (key) => rows.reduce((a, d) => a + num(d[key]), 0);
  const meanDailyPct = (key) => {
    const xs = active.map((d) => d[key]).filter((v) => v !== null && Number.isFinite(v));
    return xs.length ? xs.reduce((a, v) => a + v, 0) / xs.length : null;
  };
  const qtyFlow = sum("qtyFlow");
  const devActual = rows.some((d) => d.devActual !== null) ? sum("devActual") : null;
  const devDo = rows.some((d) => d.devDo !== null) ? sum("devDo") : null;
  return {
    rows,
    ringkasan: {
      ritase: sum("ritase"),
      hariKalender: rows.length,
      hariAktif: active.length,
      qtyFlow,
      qtyFlowRataPerHariKalender: rows.length ? qtyFlow / rows.length : null,
      qtyFlowRataPerHariAktif: active.length ? qtyFlow / active.length : null,
      devActual,
      devActualRitase: sum("devActualRitase"),
      devActualRataPerHariKalender: rows.length && devActual !== null ? devActual / rows.length : null,
      lostPct: devActual === null ? null : pctOf(devActual, qtyFlow),
      lostPctRataHarianAktif: meanDailyPct("lostPct"),
      devDo,
      devDoRitase: sum("devDoRitase"),
      devDoRataPerHariKalender: rows.length && devDo !== null ? devDo / rows.length : null,
      devDoPct: devDo === null ? null : pctOf(devDo, qtyFlow),
      devDoPctRataHarianAktif: meanDailyPct("devDoPct"),
    },
  };
}

export function comparisonSummary(current, previous) {
  const point = (a, b) => (a === null || a === undefined || b === null || b === undefined ? null : a - b);
  return {
    volumeDelta: current.volume - previous.volume,
    volumeDeltaPct: percentDelta(current.volume, previous.volume),
    ritaseDelta: current.ritase - previous.ritase,
    ritaseDeltaPct: percentDelta(current.ritase, previous.ritase),
    devActualDelta: current.devActual - previous.devActual,
    devActualPctPoint: point(current.devActualPct, previous.devActualPct),
    merahActualPctPoint: point(current.merahActualPct, previous.merahActualPct),
    adaPembanding: previous.ritase > 0,
  };
}

/** Lengkapi matriks tanggal x shift agar grafik/heatmap tidak melompati hari kosong. */
export function completeDayShift(rows, from, to) {
  const labels = [...new Set(rows.map((r) => String(r.shift)))].sort((a, b) => a.localeCompare(b, "id", { numeric: true }));
  const shifts = labels.length ? labels : ["1", "2"];
  const byKey = new Map(rows.map((r) => [`${r.tanggal}|${r.shift}`, r]));
  const days = diffDays(to, from) + 1;
  return Array.from({ length: days }, (_, i) => {
    const tanggal = addDays(from, i);
    return {
      tanggal,
      shifts: shifts.map((shift) => byKey.get(`${tanggal}|${shift}`) || {
        tanggal, shift, ...shapeAgg({ ritase: 0, volume: 0 }),
      }),
    };
  });
}

async function groupAgg(pool, f, dimSql, extraSql = "") {
  const w = whereRecv(f);
  const rows = (await pool.query(
    `SELECT ${dimSql} AS label, ${AGG} ${extraSql} FROM receivings r WHERE ${w.sql}
     GROUP BY 1 ORDER BY volume DESC, label`, w.params)).rows;
  return rows.map((r) => ({ label: r.label == null || r.label === "" ? EMPTY : String(r.label), ...shapeAgg(r),
    ...(r.awal !== undefined ? { awal: r.awal, akhir: r.akhir } : {}),
    ...(r.density_avg !== undefined ? { densityAvg: r.density_avg === null ? null : num(r.density_avg) } : {}),
    ...(r.transportir_label !== undefined ? { transportir: r.transportir_label || EMPTY } : {}) }));
}

async function groupAggDims(pool, f, dims, range = {}) {
  const w = whereRecv(f, range);
  const selectDims = dims.map((d) => `${d.sql} AS ${d.key}`).join(", ");
  const groupBy = dims.map((_, i) => i + 1).join(", ");
  const rows = (await pool.query(
    `SELECT ${selectDims}, ${AGG} FROM receivings r WHERE ${w.sql}
     GROUP BY ${groupBy} ORDER BY ${groupBy}`, w.params)).rows;
  return rows.map((r) => {
    const out = { ...shapeAgg(r) };
    for (const d of dims) out[d.key] = r[d.key] == null || r[d.key] === "" ? EMPTY : String(r[d.key]);
    return out;
  });
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const minutesOf = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ""));
  return m ? +m[1] * 60 + +m[2] : null;
};

/** Blok kualitas/operasional dari baris mentah terfilter (must-fix 4). Murni, bisa ditest. */
export function summarizeRawRows(rows) {
  const blend = { RENDAH: 0, OK: 0, WARNING: 0, MERAH: 0, tanpaData: 0 };
  const visual = {};
  let merah = 0, merahTanpaApproval = 0, blendMerah = 0, visualTidakBersih = 0;
  let foto2 = 0, foto1 = 0, foto0 = 0;
  const fotoBySource = {};
  const durations = [], durInvalid = { nolAtauNegatif: 0, lintasTengahMalam: 0 };
  const durByJalur = {};
  const delays = [];
  let revisi = 0, kalibrasiKedaluwarsa = 0;
  const hours = Array.from({ length: 24 }, (_, h) => ({ jam: h, ritase: 0, volume: 0 }));
  const ratios = [];
  const buckets = [
    { label: "< -0,50%", min: -Infinity, max: -0.005, ritase: 0 },
    { label: "-0,50 s/d -0,30%", min: -0.005, max: -0.003, ritase: 0 },
    { label: "-0,30 s/d -0,10%", min: -0.003, max: -0.001, ritase: 0 },
    { label: "-0,10 s/d 0,10%", min: -0.001, max: 0.001, ritase: 0 },
    { label: "0,10 s/d 0,30%", min: 0.001, max: 0.003, ritase: 0 },
    { label: "0,30 s/d 0,50%", min: 0.003, max: 0.005, ritase: 0 },
    { label: "> 0,50%", min: 0.005, max: Infinity, ritase: 0 },
  ];
  const trucks = new Map(), fuelmen = new Map(), shifts = new Map(), weekly = new Map();

  for (const r of rows) {
    const qty = num(r.qty_flow), devA = r.dev_actual === null ? null : num(r.dev_actual);
    const lost = qty && devA !== null ? devA / qty : null;
    const devDoPct = qty && r.dev_do !== null ? num(r.dev_do) / qty : null;
    const an = analyzeReceiving(r, { lost_pct: lost || 0, dev_do_pct: devDoPct || 0 });
    if (an.blend_status) blend[an.blend_status]++; else blend.tanpaData++;
    if (an.blend_status === "MERAH") blendMerah++;
    if (an.merah) { merah++; if (!r.approval_gl) merahTanpaApproval++; }
    const vis = String(r.visual || "").trim().toUpperCase() || "(kosong)";
    visual[vis] = (visual[vis] || 0) + 1;
    if (vis !== "BERSIH") visualTidakBersih++;
    if (lost !== null) {
      ratios.push(lost);
      const b = buckets.find((x) => lost >= x.min && lost < x.max) || buckets[buckets.length - 1];
      b.ritase++;
    }
    const foto = num(r.foto_count);
    if (foto >= 2) foto2++; else if (foto === 1) foto1++; else foto0++;
    const src = r.source || "WEB";
    if (!fotoBySource[src]) fotoBySource[src] = { source: src, ritase: 0, lengkap: 0, sebagian: 0, kosong: 0 };
    const fs = fotoBySource[src]; fs.ritase++;
    if (foto >= 2) fs.lengkap++; else if (foto === 1) fs.sebagian++; else fs.kosong++;

    const a = minutesOf(r.jam_start), b = minutesOf(r.jam_stop);
    if (a !== null && b !== null) {
      let d = b - a;
      if (d < 0) { durInvalid.lintasTengahMalam++; d += 24 * 60; }
      if (d <= 0) durInvalid.nolAtauNegatif++;
      else {
        durations.push(d);
        const j = jalurN(r.jalur) || EMPTY;
        if (!durByJalur[j]) durByJalur[j] = [];
        durByJalur[j].push(d);
      }
    }
    if (r.created_at && r.tanggal && r.jam_stop) {
      const eventMs = Date.parse(`${r.tanggal}T${String(r.jam_stop).slice(0, 8)}+08:00`);
      const createdMs = Date.parse(r.created_at);
      if (Number.isFinite(eventMs) && Number.isFinite(createdMs)) delays.push((createdMs - eventMs) / 3600000);
    }
    if (r.rev_alasan) revisi++;
    if (r.masa_valid && r.tanggal && String(r.masa_valid).slice(0, 10) < r.tanggal) kalibrasiKedaluwarsa++;
    if (a !== null) { const h = Math.floor(a / 60); hours[h].ritase++; hours[h].volume += qty; }

    const truckKey = r.truck_id || `${r.nopol || ""}|${r.no_lambung || ""}`;
    if (truckKey !== "|") {
      if (!trucks.has(truckKey)) trucks.set(truckKey, { truckId: r.truck_id || null, nopol: r.nopol || "", noLambung: r.no_lambung || "",
        transportir: r.transportir || EMPTY, ritase: 0, volume: 0, devActual: 0, merahActual: 0, ratios: [], kalibrasiKedaluwarsa: 0, masaValid: r.masa_valid || null });
      const t = trucks.get(truckKey);
      t.ritase++; t.volume += qty; t.devActual += devA || 0;
      if (lost !== null) { t.ratios.push(lost); if (Math.abs(lost) > FAME.dev) t.merahActual++; }
      if (r.masa_valid && r.tanggal && String(r.masa_valid).slice(0, 10) < r.tanggal) t.kalibrasiKedaluwarsa++;
    }
    const fm = r.created_by_name || "(tidak diketahui)";
    if (!fuelmen.has(fm)) fuelmen.set(fm, { nama: fm, ritase: 0, volume: 0 });
    fuelmen.get(fm).ritase++; fuelmen.get(fm).volume += qty;
    const sh = r.shift == null ? "(kosong)" : String(r.shift);
    if (!shifts.has(sh)) shifts.set(sh, { shift: sh, ritase: 0, volume: 0 });
    shifts.get(sh).ritase++; shifts.get(sh).volume += qty;

    const wk = isoWeekKey(r.tanggal), tr = r.transportir || EMPTY;
    if (!weekly.has(wk)) weekly.set(wk, { minggu: wk, total: 0, ritase: 0, devActual: 0, merahActual: 0, perTransportir: {} });
    const w = weekly.get(wk); w.total += qty; w.perTransportir[tr] = (w.perTransportir[tr] || 0) + qty;
    w.ritase++; w.devActual += devA || 0; if (lost !== null && Math.abs(lost) > FAME.dev) w.merahActual++;
  }

  const total = rows.length;
  const trukTerburuk = [...trucks.values()].filter((t) => t.ritase >= 3)
    .map((t) => ({ ...t, devActualPct: pctOf(t.devActual, t.volume),
      merahActualPct: pctOf(t.merahActual, t.ritase),
      rataRasioPerRitasePct: t.ratios.length ? avg(t.ratios) * 100 : null, ratios: undefined }))
    .sort((a, b) => Math.abs(b.devActual) - Math.abs(a.devActual) || b.ritase - a.ritase)
    .slice(0, 10);

  return {
    blend, visual, merah, merahTanpaApproval, blendMerah, visualTidakBersih,
    histogram: buckets.map(({ label, ritase }) => ({ label, ritase, pct: pctOf(ritase, total) })),
    rataRasioPerRitasePct: ratios.length ? avg(ratios) * 100 : null,
    trukTerburuk,
    foto: { lengkap: foto2, sebagian: foto1, kosong: foto0,
      lengkapPct: pctOf(foto2, total), perSource: Object.values(fotoBySource) },
    durasi: { rataMenit: avg(durations), medianMenit: median(durations),
      maksMenit: durations.length ? Math.max(...durations) : null, n: durations.length, tidakValid: durInvalid,
      perJalur: Object.entries(durByJalur).map(([jalur, xs]) => ({ jalur, ritase: xs.length, rataMenit: avg(xs), medianMenit: median(xs) }))
        .sort((a, b) => a.jalur.localeCompare(b.jalur)) },
    keterlambatanInput: { rataJam: avg(delays), medianJam: median(delays), n: delays.length },
    revisiFlow: { ritase: revisi, pct: pctOf(revisi, total) },
    kalibrasiKedaluwarsa: { ritase: kalibrasiKedaluwarsa, pct: pctOf(kalibrasiKedaluwarsa, total) },
    perJamMulai: hours,
    perFuelman: [...fuelmen.values()].sort((a, b) => b.volume - a.volume),
    perShift: [...shifts.values()].sort((a, b) => a.shift.localeCompare(b.shift)),
    trenShareMingguan: [...weekly.values()].sort((a, b) => a.minggu.localeCompare(b.minggu))
      .map((w) => ({ minggu: w.minggu, total: w.total, ritase: w.ritase, devActual: w.devActual,
        devActualPct: pctOf(w.devActual, w.total), merahActual: w.merahActual,
        merahActualPct: pctOf(w.merahActual, w.ritase),
        perTransportir: Object.entries(w.perTransportir).map(([transportir, volume]) => ({ transportir, volume, sharePct: pctOf(volume, w.total) }))
          .sort((a, b) => b.volume - a.volume) })),
  };
}

export async function computeRecvDashboard(pool, query, today = makassarToday()) {
  const err = validateRecvDashQuery(query);
  if (err) throw new Bad(err);
  const f = cleanFilters(query);
  const days = diffDays(f.to, f.from) + 1;
  const prevTo = addDays(f.from, -1), prevFrom = addDays(prevTo, -(days - 1));
  const monthFrom = `${today.slice(0, 7)}-01`;

  const prevMonth = (() => {
    const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)), d = Number(today.slice(8, 10));
    const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
    const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const mm = String(pm).padStart(2, "0");
    return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(Math.min(d, lastDay)).padStart(2, "0")}` };
  })();
  const [range, previous, hariIni, bulanIni, bulanSebelumnya] = await Promise.all([
    aggOne(pool, f, {}),
    aggOne(pool, f, { from: prevFrom, to: prevTo }),
    aggOne(pool, f, { from: today, to: today }),
    aggOne(pool, f, { from: monthFrom, to: today }),
    aggOne(pool, f, prevMonth),
  ]);

  const w = whereRecv(f);
  const trenRows = (await pool.query(
    `SELECT to_char(r.tanggal,'YYYY-MM-DD') AS tanggal, ${AGG} FROM receivings r WHERE ${w.sql}
     GROUP BY 1 ORDER BY 1`, w.params)).rows;
  const trenMap = new Map(trenRows.map((r) => [r.tanggal, shapeAgg(r)]));
  const tren = [];
  for (let i = 0; i < days; i++) {
    const tanggal = addDays(f.from, i);
    tren.push({ tanggal, ...(trenMap.get(tanggal) || shapeAgg({ ritase: 0, volume: 0 })) });
  }
  const aktif = tren.filter((d) => d.ritase > 0);
  const tersibuk = aktif.length ? aktif.reduce((a, b) => (b.volume > a.volume ? b : a)) : null;
  const tersepi = aktif.length ? aktif.reduce((a, b) => (b.volume < a.volume ? b : a)) : null;

  const [transportir, po, jalur, storage] = await Promise.all([
    groupAgg(pool, f, "coalesce(nullif(btrim(r.transportir),''),'(kosong)')",
      ", avg(r.density)::float AS density_avg"),
    groupAgg(pool, f, "coalesce(nullif(btrim(r.no_po),''),'(kosong)')",
      ", to_char(min(r.tanggal),'YYYY-MM-DD') AS awal, to_char(max(r.tanggal),'YYYY-MM-DD') AS akhir" +
      ", (array_agg(coalesce(nullif(btrim(r.transportir),''),'(kosong)') ORDER BY r.qty_flow DESC NULLS LAST))[1] AS transportir_label"),
    groupAgg(pool, f, "coalesce(nullif(btrim(r.jalur),''),'(kosong)')"),
    groupAgg(pool, f, "coalesce(nullif(btrim(r.storage),''),'(kosong)')",
      ", to_char(min(r.tanggal),'YYYY-MM-DD') AS awal, to_char(max(r.tanggal),'YYYY-MM-DD') AS akhir"),
  ]);
  const share = (rows) => rows.map((r) => ({ ...r, sharePct: pctOf(r.volume, range.volume) }));

  // Empat fokus analisis nanas: vendor, deviasi vendor/shift/hari,
  // flowmeter harian (tren di atas), dan deviasi shift x hari.
  const vendorDim = { key: "transportir", sql: "coalesce(nullif(btrim(r.transportir),''),'(kosong)')" };
  const shiftDim = { key: "shift", sql: "coalesce(r.shift::text,'(kosong)')" };
  const poDim = { key: "po", sql: "coalesce(nullif(btrim(r.no_po),''),'(kosong)')" };
  const jalurDim = { key: "jalur", sql: "coalesce(nullif(btrim(r.jalur),''),'(kosong)')" };
  const [vendorShift, perShift, dayShiftRows, vendorSebelumnyaRows,
    harianJalurRows, poSebelumnyaRows, jalurSebelumnyaRows] = await Promise.all([
    groupAggDims(pool, f, [vendorDim, shiftDim]),
    groupAggDims(pool, f, [shiftDim]),
    groupAggDims(pool, f, [
      { key: "tanggal", sql: "to_char(r.tanggal,'YYYY-MM-DD')" }, shiftDim,
    ]),
    groupAggDims(pool, f, [vendorDim], { from: prevFrom, to: prevTo }),
    // Tren selisih per hari per jalur (grafik highlight) + pembanding
    // periode sebelumnya per PO / per jalur (label membaik/memburuk).
    groupAggDims(pool, f, [
      { key: "tanggal", sql: "to_char(r.tanggal,'YYYY-MM-DD')" }, jalurDim,
    ]),
    groupAggDims(pool, f, [poDim], { from: prevFrom, to: prevTo }),
    groupAggDims(pool, f, [jalurDim], { from: prevFrom, to: prevTo }),
  ]);
  const metricRows = (await pool.query(
    `SELECT to_char(r.tanggal,'YYYY-MM-DD') AS tanggal, count(*)::int AS ritase,
       coalesce(sum(r.qty_flow),0)::float AS qty_flow,
       sum(r.vol_tera-r.qty_flow)::float AS dev_actual, count(r.dev_actual)::int AS dev_actual_ritase,
       sum(r.dev_do)::float AS dev_do, count(r.dev_do)::int AS dev_do_ritase,
       count(*) FILTER (WHERE r.qty_flow <> 0 AND abs(r.dev_actual / r.qty_flow) > ${FAME.dev})::int AS merah_actual,
       count(*) FILTER (WHERE r.qty_flow <> 0 AND abs(r.dev_do / r.qty_flow) > ${FAME.dev})::int AS merah_do
     FROM receivings r WHERE ${w.sql} GROUP BY 1 ORDER BY 1`, w.params)).rows;
  const metricMap = new Map(metricRows.map((r) => [r.tanggal, {
    tanggal: r.tanggal, ritase: num(r.ritase), qtyFlow: num(r.qty_flow),
    devActual: r.dev_actual === null ? null : num(r.dev_actual),
    devActualRitase: num(r.dev_actual_ritase),
    devDo: r.dev_do === null ? null : num(r.dev_do),
    devDoRitase: num(r.dev_do_ritase),
    merahActual: num(r.merah_actual), merahDo: num(r.merah_do),
  }]));
  const metricTren = tren.map((d) => metricMap.get(d.tanggal) || {
    tanggal: d.tanggal, ritase: 0, qtyFlow: 0, devActual: null, devActualRitase: 0,
    devDo: null, devDoRitase: 0, merahActual: 0, merahDo: 0,
  });

  const analisis = {
    perbandingan: {
      dari: prevFrom, sampai: prevTo,
      sekarang: range, sebelumnya: previous,
      ...comparisonSummary(range, previous),
    },
    vendorSebelumnya: vendorSebelumnyaRows.map((r) => ({
      ...r, sharePct: pctOf(r.volume, previous.volume),
    })),
    vendorShift,
    harianJalur: harianJalurRows,
    poSebelumnya: poSebelumnyaRows,
    jalurSebelumnya: jalurSebelumnyaRows,
    perShift,
    harianShift: completeDayShift(dayShiftRows, f.from, f.to),
    metrikHarian: dailyMetricSeries(metricTren),
  };

  // Baris mentah terfilter sama untuk blend/merah/foto/durasi (must-fix 4).
  const raw = (await pool.query(
    `SELECT r.id, to_char(r.tanggal,'YYYY-MM-DD') AS tanggal, r.shift, r.transportir, r.jalur, r.storage,
       r.no_po, r.truck_id, r.kapasitas::float AS kapasitas, r.qty_flow::float AS qty_flow,
       r.vol_tera::float AS vol_tera, (r.vol_tera-r.qty_flow)::float AS dev_actual, r.dev_do::float AS dev_do,
       r.density::float AS density, r.temp::float AS temp, r.visual, r.approval_gl, r.source,
       r.rev_alasan, to_char(r.jam_start,'HH24:MI:SS') AS jam_start, to_char(r.jam_stop,'HH24:MI:SS') AS jam_stop,
       r.created_at, coalesce(fc.foto_count,0)::int AS foto_count,
       t.nopol, t.no_lambung, to_char(t.masa_valid,'YYYY-MM-DD') AS masa_valid, u.nama AS created_by_name
     FROM receivings r
     LEFT JOIN (SELECT receiving_id, count(*) AS foto_count FROM receiving_photos GROUP BY receiving_id) fc
       ON fc.receiving_id = r.id
     LEFT JOIN transport_trucks t ON t.id = r.truck_id
     LEFT JOIN users u ON u.id = r.created_by
     WHERE ${w.sql}
     ORDER BY r.tanggal, r.shift, r.jam_start
     LIMIT ${MAX_RAW_ROWS + 1}`, w.params)).rows;
  if (raw.length > MAX_RAW_ROWS) {
    throw new Bad(`Data pada filter ini lebih dari ${MAX_RAW_ROWS} ritase. Persempit rentang tanggal atau filter.`);
  }
  const kualitasRaw = summarizeRawRows(raw);

  // Rantai flow semua event pada rentang (must-fix 3). Filter dimensi
  // penerimaan tidak diterapkan ke transfer/Non-PO karena rantai fisik
  // flowmeter tidak mengenal transportir/PO; filter jalur diterapkan.
  const jalurClause = f.jalur ? " AND jalur = $3" : "";
  const jalurParams = f.jalur ? [f.from, f.to, f.jalur] : [f.from, f.to];
  const [evR, evT, evN] = await Promise.all([
    pool.query(`SELECT 'R' AS kind, jalur, to_char(tanggal,'YYYY-MM-DD') AS tanggal, shift,
        flow_awal::float AS start, flow_akhir::float AS "end", flow_prev::float AS "flowPrev",
        rev_alasan AS "revAlasan", rev_gl AS "revGl"
      FROM receivings WHERE deleted_at IS NULL AND tanggal BETWEEN $1 AND $2 AND jalur IS NOT NULL${jalurClause}`, jalurParams),
    pool.query(`SELECT 'T' AS kind, jalur, to_char(tanggal,'YYYY-MM-DD') AS tanggal, shift,
        flow_awal::float AS start, flow_akhir::float AS "end", NULL::float AS "flowPrev",
        rev_alasan AS "revAlasan", rev_gl AS "revGl"
      FROM transfers WHERE deleted_at IS NULL AND tanggal BETWEEN $1 AND $2 AND jalur IS NOT NULL${jalurClause}`, jalurParams),
    pool.query(`SELECT 'N' AS kind, jalur, to_char(tanggal,'YYYY-MM-DD') AS tanggal, shift,
        flow_awal::float AS start, flow_akhir::float AS "end", flow_prev::float AS "flowPrev",
        rev_alasan AS "revAlasan", rev_gl AS "revGl"
      FROM non_po_movements WHERE deleted_at IS NULL AND tanggal BETWEEN $1 AND $2 AND jalur IS NOT NULL${jalurClause}`, jalurParams),
  ]);
  const jumps = summarizeJumps(chainFlowEvents([...evR.rows, ...evT.rows, ...evN.rows]));
  const jalurRows = share(jalur).map((r) => ({
    ...r,
    loncatFlow: jumps.perJalur[jalurN(r.label)]?.loncat || 0,
    loncatTanpaRevisi: jumps.perJalur[jalurN(r.label)]?.loncatTanpaRevisi || 0,
  }));

  // Kondisi terkini (scope "saat ini"): PO diam, tandon lama, jalur sepi hari ini.
  const dimCurrent = (exclude) => whereRecv(f, { from: "2020-01-01", to: today, exclude });
  const wPo = dimCurrent(["po"]);
  const poCurrent = (await pool.query(
    `SELECT coalesce(nullif(btrim(r.no_po),''),'(kosong)') AS label,
       to_char(max(r.tanggal),'YYYY-MM-DD') AS terakhir,
       bool_or(r.tanggal >= $${wPo.params.length + 1}::date) AS aktif_30
     FROM receivings r WHERE ${wPo.sql} GROUP BY 1`, [...wPo.params, addDays(today, -29)])).rows;
  const poLast = new Map(poCurrent.map((r) => [r.label, r]));
  const poRows = share(po).map((r) => {
    const cur = poLast.get(r.label);
    const terakhir = cur?.terakhir || r.akhir;
    const hariSejak = terakhir ? diffDays(today, terakhir) : null;
    return { ...r, terakhir, hariSejakTerakhir: hariSejak,
      status: hariSejak !== null && hariSejak <= 7 ? "aktif" : "diam",
      kuotaLayak: false };
  });
  const poDiam = poCurrent.filter((r) => r.aktif_30 && diffDays(today, r.terakhir) > 7);

  const wSto = dimCurrent(["storage"]);
  const stoCurrent = (await pool.query(
    `SELECT coalesce(nullif(btrim(r.storage),''),'(kosong)') AS label,
       to_char(max(r.tanggal + coalesce(r.jam_stop, time '00:00')),'YYYY-MM-DD HH24:MI') AS terakhir,
       to_char(max(r.tanggal),'YYYY-MM-DD') AS terakhir_tanggal
     FROM receivings r WHERE ${wSto.sql} GROUP BY 1`, wSto.params)).rows;
  const stoLast = new Map(stoCurrent.map((r) => [r.label, r]));
  const storageRows = share(storage).map((r) => {
    const cur = stoLast.get(r.label);
    const hariSejak = cur?.terakhir_tanggal ? diffDays(today, cur.terakhir_tanggal) : null;
    return { ...r, terakhirDiisi: cur?.terakhir || null, hariSejakTerakhir: hariSejak,
      lamaTidakDiisi: hariSejak !== null && hariSejak > 3 };
  });
  const tandonLama = stoCurrent.filter((r) => diffDays(today, r.terakhir_tanggal) > 3);

  const jalurMaster = (await pool.query(
    "SELECT kode FROM jalur WHERE aktif AND bongkar ORDER BY urut NULLS LAST, kode")).rows.map((r) => r.kode);
  const todayByJalur = (await pool.query(
    `SELECT jalur, count(*)::int AS ritase FROM receivings
     WHERE deleted_at IS NULL AND tanggal = $1 AND jalur IS NOT NULL GROUP BY jalur`, [today])).rows;
  const todayTotal = todayByJalur.reduce((a, r) => a + num(r.ritase), 0);
  const todayJalurSet = new Set(todayByJalur.map((r) => jalurN(r.jalur)));
  const jalurSepi = todayTotal >= 10
    ? jalurMaster.filter((j) => !todayJalurSet.has(jalurN(j))) : [];

  // Pasok Non-PO terpisah (keputusan nanas): tidak dicampur total penerimaan.
  let nonPo = { ritase: 0, volume: 0, catatan: "Pasok Non-PO tidak masuk total penerimaan." };
  if (f.transportir || f.po) {
    nonPo.catatan = "Pasok Non-PO tidak tampil saat filter transportir/PO aktif.";
  } else {
    // Form Transaksi (db/040): pengembalian IBC, pengurasan dan penyesuaian bukan penerimaan baru. to_jsonb: aman sebelum migrasi.
    const clauses = ["deleted_at IS NULL", "jenis = 'PASOK'", "coalesce(to_jsonb(non_po_movements)->>'kategori','PENERIMAAN') = 'PENERIMAAN'", "tanggal BETWEEN $1 AND $2"];
    const params = [f.from, f.to];
    if (f.jalur) { params.push(f.jalur); clauses.push(`jalur = $${params.length}`); }
    if (f.storage) { params.push(f.storage); clauses.push(`ke = $${params.length}`); }
    if (f.shift) { params.push(Number(f.shift)); clauses.push(`shift = $${params.length}`); }
    const r = (await pool.query(
      `SELECT count(*)::int AS ritase, coalesce(sum(qty),0)::float AS volume
       FROM non_po_movements WHERE ${clauses.join(" AND ")}`, params)).rows[0];
    nonPo = { ritase: num(r.ritase), volume: num(r.volume), catatan: nonPo.catatan };
  }

  const [metaRow, optionsRows, cfg] = await Promise.all([
    pool.query(`SELECT to_char(min(tanggal),'YYYY-MM-DD') AS data_min,
        to_char(max(tanggal),'YYYY-MM-DD') AS data_max,
        to_char(max(created_at) AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI') AS input_terakhir
      FROM receivings WHERE deleted_at IS NULL`),
    Promise.all([
      pool.query("SELECT DISTINCT coalesce(nullif(btrim(transportir),''),'(kosong)') AS v FROM receivings WHERE deleted_at IS NULL ORDER BY 1"),
      pool.query("SELECT DISTINCT jalur AS v FROM receivings WHERE deleted_at IS NULL AND jalur IS NOT NULL ORDER BY 1"),
      pool.query("SELECT DISTINCT storage AS v FROM receivings WHERE deleted_at IS NULL AND storage IS NOT NULL ORDER BY 1"),
      pool.query("SELECT DISTINCT coalesce(nullif(btrim(no_po),''),'(kosong)') AS v FROM receivings WHERE deleted_at IS NULL ORDER BY 1"),
    ]),
    appCfg(pool),
  ]);
  const meta = metaRow.rows[0] || {};
  const lastSource = (await pool.query(
    "SELECT source FROM receivings WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 1")).rows[0];

  const fotoApkTidakLengkap = raw.filter((r) => r.source === "APK" && num(r.foto_count) < 2).length;
  const alert = [
    { id: "A1", label: "Ritase di atas toleransi selisih pengukuran 0,30%", scope: "rentang", count: range.merahActual,
      pct: range.merahActualPct, ambangPct: 20, targetPct: 20,
      severity: range.merahActualPct !== null && range.merahActualPct > 20 ? "warn" : "ok",
      detail: (() => {
        const wk = kualitasRaw.trenShareMingguan;
        const tren = wk.length < 2 ? "tren mingguan baru 1 minggu data"
          : `tren mingguan ${wk[wk.length - 1].merahActualPct >= wk[wk.length - 2].merahActualPct ? "naik" : "turun"} (${wk[wk.length - 2].merahActualPct.toFixed(1).replace(".", ",")}% → ${wk[wk.length - 1].merahActualPct.toFixed(1).replace(".", ",")}%)`;
        return `Posisi ${range.merahActualPct === null ? "-" : range.merahActualPct.toFixed(1).replace(".", ",")}% vs target 20% · ${range.merahActual} dari ${range.ritase} ritase · selisih volume ${range.devActualPct === null ? "-" : range.devActualPct.toFixed(2).replace(".", ",")}% · ${tren}. Cek kalibrasi tera vs flowmeter.`;
      })() },
    { id: "A2", label: "Baris merah tanpa approval GL", scope: "rentang", count: kualitasRaw.merahTanpaApproval,
      severity: kualitasRaw.merahTanpaApproval ? "bad" : "ok",
      detail: "Merah = deviasi actual/DO > 0,30% atau blend MERAH." },
    { id: "A3", label: "Foto APK tidak lengkap", scope: "rentang", count: fotoApkTidakLengkap,
      severity: fotoApkTidakLengkap ? "warn" : "ok",
      detail: "Ritase APK dengan foto kurang dari 2." },
    { id: "A4", label: "PO diam > 7 hari", scope: "saat ini", count: poDiam.length,
      severity: poDiam.length ? "warn" : "ok",
      detail: poDiam.length ? poDiam.map((r) => `${r.label} terakhir ${r.terakhir}`).join("; ") : "Tidak ada PO diam > 7 hari." },
    { id: "A5", label: "Jalur penerimaan sepi hari ini", scope: "saat ini", count: jalurSepi.length,
      severity: jalurSepi.length ? "warn" : "ok",
      detail: todayTotal >= 10 ? (jalurSepi.length ? `Belum ada bongkar hari ini di ${jalurSepi.join(", ")}.` : "Semua jalur bongkar aktif sudah dipakai hari ini.")
        : `Bongkar hari ini baru ${todayTotal} ritase (< 10), belum dinilai.` },
    { id: "A6", label: "Tandon > 3 hari tidak diisi", scope: "saat ini", count: tandonLama.length,
      severity: tandonLama.length ? "warn" : "ok",
      detail: tandonLama.length ? tandonLama.map((r) => `${r.label} terakhir ${r.terakhir_tanggal}`).join("; ") : "Semua tandon diisi dalam 3 hari terakhir." },
    { id: "A7", label: "Hold penerimaan aktif", scope: "saat ini", count: cfg.tahanPenerimaan ? 1 : 0,
      severity: cfg.tahanPenerimaan ? "bad" : "ok",
      detail: cfg.tahanPenerimaan ? "Input penerimaan baru sedang ditahan admin." : "Input penerimaan tidak ditahan." },
    { id: "A8", label: "Loncat flow tanpa revisi", scope: "rentang", count: jumps.tanpaRevisi,
      severity: jumps.tanpaRevisi ? "bad" : "ok",
      detail: "Sama dengan Jalur Report." },
    { id: "A9", label: "Blend MERAH / visual tidak bersih", scope: "rentang",
      count: kualitasRaw.blendMerah + kualitasRaw.visualTidakBersih,
      severity: kualitasRaw.blendMerah + kualitasRaw.visualTidakBersih ? "bad" : "ok",
      detail: `Blend MERAH ${kualitasRaw.blendMerah} ritase; visual tidak BERSIH ${kualitasRaw.visualTidakBersih} ritase.` },
  ];

  return {
    meta: {
      from: f.from, to: f.to, today, filters: f, days,
      previousFrom: prevFrom, previousTo: prevTo,
      dataMin: meta.data_min || null, dataMax: meta.data_max || null,
      inputTerakhir: meta.input_terakhir || null, inputTerakhirSource: lastSource?.source || null,
      holdPenerimaan: !!cfg.tahanPenerimaan,
      rawRows: raw.length, rawRowsLimit: MAX_RAW_ROWS,
      options: {
        transportir: optionsRows[0].rows.map((r) => r.v),
        jalur: optionsRows[1].rows.map((r) => r.v),
        storage: optionsRows[2].rows.map((r) => r.v),
        po: optionsRows[3].rows.map((r) => r.v),
      },
    },
    kpi: {
      hariIni, bulanIni, rentang: range, sebelumnya: previous,
      deltaVolumePct: percentDelta(range.volume, previous.volume),
      deltaRitasePct: percentDelta(range.ritase, previous.ritase),
      bulanSebelumnya, deltaBulanPct: percentDelta(bulanIni.volume, bulanSebelumnya.volume),
      rataPerHariKalender: days ? range.volume / days : null,
      rataPerHariAktif: aktif.length ? range.volume / aktif.length : null,
      hariAktif: aktif.length, tersibuk, tersepi,
    },
    tren,
    analisis,
    transportir: share(transportir),
    trenShareMingguan: kualitasRaw.trenShareMingguan,
    po: poRows,
    jalur: jalurRows,
    storage: storageRows,
    kualitas: {
      devActual: range.devActual, devActualPct: range.devActualPct,
      devDo: range.devDo, devDoPct: range.devDoPct,
      merahActual: range.merahActual, merahActualPct: range.merahActualPct,
      merahDo: range.merahDo, merahDoPct: range.merahDoPct,
      rataDevActualPerRitase: range.ritase ? range.devActual / range.ritase : null,
      rataRasioPerRitasePct: kualitasRaw.rataRasioPerRitasePct,
      histogram: kualitasRaw.histogram,
      trukTerburuk: kualitasRaw.trukTerburuk,
      blend: kualitasRaw.blend, visual: kualitasRaw.visual,
      merah: kualitasRaw.merah, merahTanpaApproval: kualitasRaw.merahTanpaApproval,
      kalibrasiKedaluwarsa: kualitasRaw.kalibrasiKedaluwarsa,
      revisiFlow: kualitasRaw.revisiFlow,
      loncatFlow: jumps,
      trenMingguan: kualitasRaw.trenShareMingguan.map(({ minggu, ritase, volume, total, devActual, devActualPct, merahActual, merahActualPct }) => ({ minggu, ritase, volume: total, devActual, devActualPct, merahActual, merahActualPct })),
    },
    operasional: {
      perShift: kualitasRaw.perShift,
      perFuelman: kualitasRaw.perFuelman,
      foto: kualitasRaw.foto,
      durasi: kualitasRaw.durasi,
      perJamMulai: kualitasRaw.perJamMulai,
      keterlambatanInput: kualitasRaw.keterlambatanInput,
      holdPenerimaan: !!cfg.tahanPenerimaan,
      inputTerakhir: meta.input_terakhir || null,
    },
    rekonsiliasi: {
      diterimaVsDo: { diterima: range.volume, do: range.kapasitas, selisih: range.devDo, selisihPct: range.devDoPct },
      diterimaVsTera: { diterima: range.volume, volTera: range.volTera, selisih: range.devActual, selisihPct: range.devActualPct },
      nonPo,
      tidakLayak: [
        { metrik: "Kuota PO / % terpenuhi", alasan: "Kuota PO belum ada di sistem." },
        { metrik: "Diterima vs SAP 101/102", alasan: "Data SAP belum memuat goods receipt 101/102." },
        { metrik: "Diterima vs BAST dikirim", alasan: "Qty kirim BAST belum tersimpan di sistem." },
      ],
    },
    alert,
  };
}
