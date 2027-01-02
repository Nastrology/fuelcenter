// SLA A2B Track — ACH OTIF dari data portal ppa-bib.net (transaksi DA03 hasil tarik portal)
// dibandingkan dengan Master Unit kita (kode standar + alias) untuk populasi/type/vendor.
// Type dan target mengikuti Data Studio SLA REFULING A2B TRACK (target 99%).
// On Time = transaksi punya shift 1/2 dan jam. In Full = volume > 0.
// Baris volume 0 adalah koreksi/penolan portal, jadi tidak masuk penyebut.
export const SLA_A2B_TARGET = 99;
export const SLA_A2B_TYPES = [
  "PC2000-8",
  "PC850-8R1",
  "PC3400-11M0",
  "PC1250-8R",
  "CAT395",
  "PC1250-11",
];

const normType = (v) => String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "");
const TYPE_BY_NORM = {
  PC20008: "PC2000-8",
  PC8508R1: "PC850-8R1",
  PC340011M0: "PC3400-11M0",
  PC12508R: "PC1250-8R",
  CAT395: "CAT395",
  PC125011: "PC1250-11",
  // Penulisan master unit live untuk PC1250-11.
  PC1250SP11R: "PC1250-11",
};

export function slaA2bType(tipe) {
  return TYPE_BY_NORM[normType(tipe)] || "";
}

// Kategori SLA lain memakai pola yang sama dengan A2B Track.
// Populasi dari Master Unit (jenis/kategori/tipe), type = tipe master.
export const SLA_CATEGORIES = {
  "a2b-track": { title: "SLA A2B Track" },
  "a2b-wheel": { title: "SLA A2B Wheel" },
  "a2s": { title: "SLA A2S" },
  "non-a2b": { title: "SLA Non A2B" },
};
const up = (v) => String(v == null ? "" : v).toUpperCase().trim();
export const normUnitCode = (v) => String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Peta kode/alias ternormalisasi -> unit master aktif. Kode standar menang atas alias. */
export function masterCodeMap(units, aliases = []) {
  const map = new Map();
  for (const u of units || []) {
    if (!u || u.aktif === false) continue;
    const k = normUnitCode(u.kode_standar);
    if (k && !map.has(k)) map.set(k, { unit: u, via: "kode" });
  }
  const byId = new Map((units || []).filter((u) => u && u.aktif !== false).map((u) => [String(u.id), u]));
  for (const a of aliases || []) {
    const u = byId.get(String(a.unit_id)) || (units || []).find((x) => x.kode_standar === a.kode_standar);
    const k = normUnitCode(a.alias);
    if (u && k && !map.has(k)) map.set(k, { unit: u, via: "alias" });
  }
  return map;
}

/** Bandingkan daftar unit portal dengan Master Unit aktif (kode + alias). */
export function comparePortalMaster(portalUnits, units, aliases = []) {
  const master = (units || []).filter((u) => u && u.aktif !== false);
  const codeMap = masterCodeMap(master, aliases);
  const portalByNorm = new Map();
  for (const raw of portalUnits || []) {
    const name = String(raw == null ? "" : raw).trim();
    const k = normUnitCode(name);
    if (k && !portalByNorm.has(k)) portalByNorm.set(k, name);
  }
  const matchedMasterIds = new Set();
  const portalOnly = [];
  let cocokKode = 0, cocokAlias = 0;
  for (const [k, name] of portalByNorm) {
    const hit = codeMap.get(k);
    if (!hit) { portalOnly.push(name); continue; }
    matchedMasterIds.add(String(hit.unit.id));
    if (hit.via === "alias") cocokAlias++; else cocokKode++;
  }
  const masterOnly = master.filter((u) => !matchedMasterIds.has(String(u.id))).map((u) => u.kode_standar);
  return {
    portalTotal: portalByNorm.size,
    masterTotal: master.length,
    cocok: matchedMasterIds.size,
    cocokKode, cocokAlias,
    hanyaPortal: portalOnly.length,
    hanyaMaster: masterOnly.length,
    portalOnly: portalOnly.sort((a, b) => a.localeCompare(b)),
    masterOnly: masterOnly.sort((a, b) => String(a).localeCompare(String(b))),
    _portalByNorm: portalByNorm,
    _codeMap: codeMap,
  };
}
export function slaCategoryType(unit, cat) {
  if (!unit || unit.aktif === false) return "";
  if (cat === "a2b-track") return slaA2bType(unit.tipe);
  const jenis = up(unit.jenis), k1 = up(unit.kategori1), k2 = up(unit.kategori2);
  const tipe = String(unit.tipe == null ? "" : unit.tipe).trim().replace(/\s+/g, " ");
  const text = [jenis, k1, k2, tipe].join(" ");
  let ok = false;
  if (cat === "a2b-wheel") {
    ok = jenis === "DUMP TRUCK" && (k2 === "A2B" || k1 === "A2B" || /^(HD|DT|H5|SRT|SKT)/.test(up(tipe)) || /^(HD|DT|H5|SRT)[\s-]?\d/.test(up(unit.kode_standar)));
  } else if (cat === "a2s") {
    ok = jenis === "DOZER" || jenis === "GRADER" || k1 === "A2S" || k2 === "A2S" || /\bA2S\b|DOZER|GRADER/.test(text);
  } else if (cat === "non-a2b") {
    ok = jenis === "TOWER LAMP" || jenis === "MEGA TOWER" || jenis === "GENSET" || /NON ?A2B|TOWER|GENSET|MULTI ?FLOW|LIGHTING/.test(text);
  }
  if (!ok) return "";
  return tipe || jenis || "Tanpa type";
}

const r2 = (v) => Math.round(v * 100) / 100;
const pct = (a, b) => (b > 0 ? r2((a / b) * 100) : null);
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");

function addMonths(month, n) {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
function monthEnd(month) {
  return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
}
function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function monday(date) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function blankAgg() {
  return { total: 0, onTime: 0, inFull: 0, otif: 0, liter: 0 };
}
function addTx(a, tx) {
  const volume = Number(tx.volume) || 0;
  if (!(volume > 0)) return;
  const onTime = [1, 2].includes(Number(tx.shift)) && !!tx.jam;
  const inFull = volume > 0;
  a.total++;
  if (onTime) a.onTime++;
  if (inFull) a.inFull++;
  if (onTime && inFull) a.otif++;
  a.liter += volume;
}
function finishAgg(a) {
  return {
    total: a.total,
    onTime: a.onTime,
    inFull: a.inFull,
    otif: a.otif,
    tidakOtif: a.total - a.otif,
    liter: Math.round(a.liter),
    ach: pct(a.otif, a.total),
    onTimePct: pct(a.onTime, a.total),
    inFullPct: pct(a.inFull, a.total),
  };
}

/** Satu transaksi portal: OTIF atau alasan di bawah target. */
export function slaTxStatus(tx) {
  const volume = Number(tx && tx.volume) || 0;
  const shiftOk = [1, 2].includes(Number(tx && tx.shift));
  const jamOk = !!(tx && tx.jam);
  const onTime = shiftOk && jamOk;
  const inFull = volume > 0;
  const alasan = [];
  if (!shiftOk) alasan.push("Shift kosong/tidak valid");
  if (!jamOk) alasan.push("Jam kosong");
  if (!inFull) alasan.push("Volume 0/tidak terisi");
  return { onTime, inFull, otif: onTime && inFull, alasan };
}
function txView(tx) {
  const st = slaTxStatus(tx);
  return {
    id: tx.transaction_id || tx.id || "",
    tanggal: tx.tanggal,
    shift: tx.shift == null ? "" : tx.shift,
    jam: tx.jam || "",
    volume: Number(tx.volume) || 0,
    hm: tx.hm == null ? null : Number(tx.hm),
    ft: tx.gas_station || tx.ft || "",
    lokasi: tx.lokasi || "",
    fuelman: tx.fuelman || "",
    inputBy: tx.input_by || tx.inputBy || "",
    unitRaw: tx.unit_raw || "",
    ...st,
  };
}
const txSortDesc = (a, b) => `${b.tanggal} ${b.jam || ""} ${b.transaction_id || b.id || ""}`.localeCompare(`${a.tanggal} ${a.jam || ""} ${a.transaction_id || a.id || ""}`);
const txSortAsc = (a, b) => `${a.tanggal} ${a.jam || "99:99:99"} ${a.transaction_id || a.id || ""}`.localeCompare(`${b.tanggal} ${b.jam || "99:99:99"} ${b.transaction_id || b.id || ""}`);
function txTime(tx) {
  const jam = /^\d{2}:\d{2}/.test(String(tx.jam || "")) ? String(tx.jam).slice(0, 8) : "12:00:00";
  const t = Date.parse(`${tx.tanggal}T${jam}Z`);
  return Number.isFinite(t) ? t : null;
}
/**
 * Perbandingan HM/liter dari data HM pengisian yang ada.
 * HM adalah hour-meter kumulatif, jadi yang dibandingkan adalah KENAIKAN HM
 * antar pengisian valid, bukan angka HM mentah dibagi liter.
 * Liter terhitung = liter pengisian sesudah bacaan HM awal sampai bacaan HM
 * naik berikutnya (pengisian pertama jadi patokan, liternya tidak dihitung).
 * Interval HM turun, kenaikan melebihi jam kalender antar pengisian, atau
 * konsumsi > 500 liter/HM dianggap bacaan tidak valid dan dilewati.
 */
export function hmLiterStats(mine) {
  const rows = (mine || [])
    .filter((x) => Number(x.volume) > 0 && x.hm != null && Number(x.hm) > 0)
    .slice().sort(txSortAsc);
  let baseline = null, pendingLiter = 0, deltaHm = 0, literTerhitung = 0, interval = 0, ditolak = 0;
  let hmAwal = null, hmAkhir = null;
  for (const tx of rows) {
    const hm = Number(tx.hm), volume = Number(tx.volume) || 0;
    if (!baseline) { baseline = { hm, tx }; continue; }
    if (hm === baseline.hm) { pendingLiter += volume; continue; }
    if (hm < baseline.hm) { ditolak++; baseline = { hm, tx }; pendingLiter = 0; continue; }
    const delta = hm - baseline.hm;
    const liter = pendingLiter + volume;
    const t0 = txTime(baseline.tx), t1 = txTime(tx);
    const elapsedJam = t0 != null && t1 != null ? Math.max(0, (t1 - t0) / 3600000) : null;
    const wajar = delta >= 0.1 && liter / delta <= 500 && (elapsedJam == null || delta <= Math.max(24, elapsedJam + 12));
    if (wajar) {
      deltaHm += delta; literTerhitung += liter; interval++;
      if (hmAwal == null) hmAwal = baseline.hm;
      hmAkhir = hm;
    } else ditolak++;
    baseline = { hm, tx }; pendingLiter = 0;
  }
  const cukup = interval > 0 && deltaHm > 0 && literTerhitung > 0;
  return {
    hmPerLiter: cukup ? Math.round((deltaHm / literTerhitung) * 10000) / 10000 : null,
    literPerHm: cukup ? r2(literTerhitung / deltaHm) : null,
    deltaHm: Math.round(deltaHm * 10) / 10,
    literTerhitung: Math.round(literTerhitung),
    interval,
    bacaanHm: rows.length,
    hmAwal, hmAkhir, ditolak,
  };
}
export function hmLiterAggregate(statsList) {
  const list = (statsList || []).filter((x) => x && x.interval > 0);
  const deltaHm = list.reduce((a, x) => a + (Number(x.deltaHm) || 0), 0);
  const literTerhitung = list.reduce((a, x) => a + (Number(x.literTerhitung) || 0), 0);
  const cukup = deltaHm > 0 && literTerhitung > 0;
  return {
    hmPerLiter: cukup ? Math.round((deltaHm / literTerhitung) * 10000) / 10000 : null,
    literPerHm: cukup ? r2(literTerhitung / deltaHm) : null,
    deltaHm: Math.round(deltaHm * 10) / 10,
    literTerhitung: Math.round(literTerhitung),
    interval: list.reduce((a, x) => a + (Number(x.interval) || 0), 0),
    unitTerhitung: list.length,
  };
}
function unitSummary(u, mine) {
  const a = blankAgg();
  mine.forEach((x) => addTx(a, x));
  const f = finishAgg(a);
  const sorted = mine.slice().sort(txSortDesc);
  const last = sorted[0] || null;
  return {
    unit: u.kode_standar,
    type: u.type,
    owner: u.owner || "",
    ...f,
    status: f.ach == null ? "Belum ada refuelling" : f.ach >= SLA_A2B_TARGET ? "Tercapai" : "Di bawah target",
    hmLiter: hmLiterStats(mine),
    // Refuelling terakhir unit ini pada periode/filter terpilih.
    terakhir: last ? txView(last) : null,
    // Transaksi yang membuat unit di bawah target: terhitung, tapi tidak OTIF.
    transaksiBawahTarget: sorted.filter((x) => !slaTxStatus(x).otif).map(txView),
  };
}

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
/** Periode kalender: rentang tanggal dari-sampai, atau bulan penuh bila rentang tidak dikirim. */
export function slaPeriod(filters = {}, fallbackMonth = "") {
  let from = isDate(filters.from) ? filters.from : "";
  let to = isDate(filters.to) ? filters.to : "";
  if (from && to && from > to) [from, to] = [to, from];
  if (!from || !to) { from = ""; to = ""; }
  const month = to ? to.slice(0, 7)
    : isMonth(filters.month) ? filters.month
    : isMonth(fallbackMonth) ? fallbackMonth
    : new Date().toISOString().slice(0, 7);
  if (!from) { from = `${month}-01`; to = monthEnd(month); }
  return { month, from, to, rentang: !(from === `${month}-01` && to === monthEnd(month)) };
}
const inPeriod = (period, tanggal) => String(tanggal) >= period.from && String(tanggal) <= period.to;

/**
 * units: [{id,kode_standar,owner,tipe,aktif}]
 * txs: [{unit_id,tanggal,shift,jam,volume,gas_station,lokasi}]
 * filters: {month,from,to,type,owner,shift,q}
 */
export function computeSlaKategori(units, txs, filters = {}, cat = "a2b-track", extra = {}) {
  const aliases = extra.aliases || [];
  const portalUnits = extra.portalUnits || [];
  const banding = comparePortalMaster(portalUnits, units, aliases);
  const codeMap = banding._codeMap;
  const portalByNorm = banding._portalByNorm;
  const resolveTx = (tx) => {
    if (tx.unit_id != null && String(tx.unit_id) !== "") return String(tx.unit_id);
    const hit = codeMap.get(normUnitCode(tx.unit_raw));
    return hit ? String(hit.unit.id) : "";
  };
  const txResolved = (txs || []).map((tx) => ({ ...tx, _uid: resolveTx(tx) }));
  const category = SLA_CATEGORIES[cat] ? cat : "a2b-track";
  const populationAll = (units || [])
    .filter((u) => u.aktif !== false && slaCategoryType(u, category))
    .map((u) => ({ ...u, type: slaCategoryType(u, category) }));
  const allTypes = category === "a2b-track"
    ? SLA_A2B_TYPES
    : [...new Set(populationAll.map((u) => u.type))]
        .sort((a, b) => populationAll.filter((u) => u.type === b).length - populationAll.filter((u) => u.type === a).length || a.localeCompare(b));
  const byIdAll = new Map(populationAll.map((u) => [String(u.id), u]));
  const txAll = txResolved.filter((tx) => byIdAll.has(tx._uid) && Number(tx.volume) > 0);
  const months = [...new Set(txAll.map((tx) => String(tx.tanggal).slice(0, 7)))].sort();
  const period = slaPeriod(filters, months[months.length - 1] || "");
  const month = period.month;
  const type = allTypes.includes(filters.type) ? filters.type : "";
  const owner = String(filters.owner || "");
  const shift = ["1", "2"].includes(String(filters.shift || "")) ? String(filters.shift) : "";
  const q = String(filters.q || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

  const population = populationAll.filter((u) =>
    (!type || u.type === type) &&
    (!owner || String(u.owner || "") === owner) &&
    (!q || String(u.kode_standar || "").toUpperCase().replace(/[^A-Z0-9]/g, "").includes(q)));
  const byId = new Map(population.map((u) => [String(u.id), u]));
  const tx = txAll.filter((x) => byId.has(x._uid) && (!shift || String(x.shift) === shift));
  const selected = tx.filter((x) => inPeriod(period, x.tanggal));

  const summaryAgg = blankAgg();
  selected.forEach((x) => addTx(summaryAgg, x));
  const summary = { ...finishAgg(summaryAgg), populasi: population.length, typeUnit: new Set(population.map((u) => u.type)).size };

  const txMonth = txAll.filter((x) => inPeriod(period, x.tanggal) && (!shift || String(x.shift) === shift));
  const txByUnit = new Map();
  for (const x of txMonth) {
    if (!txByUnit.has(x._uid)) txByUnit.set(x._uid, []);
    txByUnit.get(x._uid).push(x);
  }
  const byType = allTypes.map((t) => {
    const unitsOfType = populationAll.filter((u) =>
      u.type === t &&
      (!owner || String(u.owner || "") === owner) &&
      (!q || String(u.kode_standar || "").toUpperCase().replace(/[^A-Z0-9]/g, "").includes(q)));
    const a = blankAgg();
    const units = unitsOfType.map((u) => {
      const mine = txByUnit.get(String(u.id)) || [];
      mine.forEach((x) => addTx(a, x));
      return unitSummary(u, mine);
    }).sort((x, y) => (x.ach == null) - (y.ach == null) || (x.ach || 0) - (y.ach || 0) || String(x.unit).localeCompare(String(y.unit)));
    return { type: t, populasi: unitsOfType.length, target: SLA_A2B_TARGET, ...finishAgg(a), hmLiter: hmLiterAggregate(units.map((x) => x.hmLiter)), units };
  });

  const trend = (keys, keyOf) => keys.map((key) => {
    const a = blankAgg();
    tx.filter((x) => keyOf(x) === key).forEach((x) => addTx(a, x));
    return { key, ...finishAgg(a) };
  });

  const dailyKeys = [];
  for (let d = period.from; d <= period.to && dailyKeys.length < 92; d = addDays(d, 1)) dailyKeys.push(d);
  const lastMonday = monday(monthEnd(month));
  const weeklyKeys = Array.from({ length: 12 }, (_, i) => addDays(lastMonday, (i - 11) * 7));
  const monthlyKeys = Array.from({ length: 12 }, (_, i) => addMonths(month, i - 11));
  const years = [...new Set(tx.map((x) => String(x.tanggal).slice(0, 4)))].filter((y) => y <= month.slice(0, 4)).sort();
  if (!years.length) years.push(month.slice(0, 4));

  const detail = population.map((u) => {
    const mine = selected.filter((x) => x._uid === String(u.id));
    const sum = unitSummary(u, mine);
    return {
      ...sum,
      tipeMaster: u.tipe,
      adaDiPortal: portalUnits.length ? [u.kode_standar, ...aliases.filter((a) => String(a.unit_id) === String(u.id)).map((a) => a.alias)]
        .some((c) => portalByNorm.has(normUnitCode(c))) : null,
      namaPortal: (() => {
        for (const c of [u.kode_standar, ...aliases.filter((a) => String(a.unit_id) === String(u.id)).map((a) => a.alias)]) {
          const n = portalByNorm.get(normUnitCode(c));
          if (n) return n;
        }
        return "";
      })(),
    };
  }).sort((a, b) => (a.ach == null) - (b.ach == null) || (a.ach || 0) - (b.ach || 0) || String(a.unit).localeCompare(String(b.unit)));

  const populasiPortal = populationAll.filter((u) =>
    [u.kode_standar, ...aliases.filter((a) => String(a.unit_id) === String(u.id)).map((a) => a.alias)]
      .some((c) => portalByNorm.has(normUnitCode(c)))).length;
  const txBulanPortal = txResolved.filter((x) =>
    inPeriod(period, x.tanggal) && Number(x.volume) > 0 && (!shift || String(x.shift) === shift));
  const belumCocokMap = new Map();
  for (const x of txBulanPortal) {
    if (x._uid) continue;
    const name = String(x.unit_raw || "").trim() || "(tanpa unit)";
    const cur = belumCocokMap.get(name) || { unit: name, total: 0, liter: 0 };
    cur.total++; cur.liter += Number(x.volume) || 0;
    belumCocokMap.set(name, cur);
  }
  const belumCocok = [...belumCocokMap.values()]
    .map((x) => ({ ...x, liter: Math.round(x.liter) }))
    .sort((a, b) => b.total - a.total || a.unit.localeCompare(b.unit));
  const { _portalByNorm, _codeMap, ...bandingPublik } = banding;

  return {
    target: SLA_A2B_TARGET,
    sumber: {
      transaksi: "Portal ppa-bib.net (DA03 hasil tarik portal)",
      unitPortal: portalUnits.length ? "Daftar unit portal ppa-bib.net" : "Daftar unit portal belum terbaca",
      master: "Master Unit FuelCenter (kode standar + alias)",
      portalError: extra.portalError || "",
    },
    banding: {
      ...bandingPublik,
      portalOnly: bandingPublik.portalOnly.slice(0, 200),
      masterOnly: bandingPublik.masterOnly.slice(0, 200),
      kategori: {
        populasiMaster: populationAll.length,
        adaDiPortal: portalUnits.length ? populasiPortal : null,
        tidakAdaDiPortal: portalUnits.length ? populationAll.length - populasiPortal : null,
      },
      transaksiBelumCocok: {
        total: belumCocok.reduce((a, x) => a + x.total, 0),
        unit: belumCocok.length,
        liter: belumCocok.reduce((a, x) => a + x.liter, 0),
        daftar: belumCocok.slice(0, 50),
      },
    },
    month,
    months,
    period,
    filters: { type, owner, shift, q: filters.q || "", from: period.from, to: period.to },
    owners: [...new Set(populationAll.map((u) => u.owner).filter(Boolean))].sort(),
    category,
    title: SLA_CATEGORIES[category].title,
    types: allTypes,
    summary: { ...summary, hmLiter: hmLiterAggregate(detail.map((x) => x.hmLiter)) },
    byType,
    trends: {
      daily: trend(dailyKeys, (x) => x.tanggal),
      weekly: trend(weeklyKeys, (x) => monday(x.tanggal)),
      monthly: trend(monthlyKeys, (x) => String(x.tanggal).slice(0, 7)),
      yearly: trend(years, (x) => String(x.tanggal).slice(0, 4)),
    },
    detail,
    definition: "Data transaksi diambil dari portal ppa-bib.net (DA03 hasil tarik portal), lalu unitnya dibandingkan dengan Master Unit FuelCenter (kode standar + alias) untuk populasi, type, dan vendor. ACH OTIF = refuelling portal yang unitnya cocok Master Unit kategori ini, On Time dan In Full / total refuelling cocok tersebut. On Time = shift 1/2 dan jam terisi. In Full = volume > 0. Baris volume 0 koreksi portal tidak dihitung. Transaksi portal yang unitnya belum cocok master ditampilkan terpisah, tidak masuk ACH. Perbandingan HM/liter dihitung dari kenaikan HM antar pengisian valid pada periode terpilih: HM/liter = total kenaikan HM / liter terhitung, liter/HM = kebalikannya; interval HM turun atau tidak wajar dilewati.",
  };
}

export function computeSlaA2bTrack(units, txs, filters = {}, extra = {}) {
  return computeSlaKategori(units, txs, filters, "a2b-track", extra);
}

/** Transaksi terakhir satu unit pada periode kalender terpilih (untuk modal detail card). */
export function computeSlaUnitTransactions(units, txs, filters = {}, cat = "a2b-track", extra = {}) {
  const aliases = extra.aliases || [];
  const banding = comparePortalMaster([], units, aliases);
  const codeMap = banding._codeMap;
  const category = SLA_CATEGORIES[cat] ? cat : "a2b-track";
  const populationAll = (units || [])
    .filter((u) => u.aktif !== false && slaCategoryType(u, category))
    .map((u) => ({ ...u, type: slaCategoryType(u, category) }));
  const wanted = normUnitCode(filters.unit);
  const unit = populationAll.find((u) => normUnitCode(u.kode_standar) === wanted)
    || (() => { const hit = codeMap.get(wanted); return hit ? populationAll.find((u) => String(u.id) === String(hit.unit.id)) : null; })();
  if (!unit) return null;
  const period = slaPeriod(filters, "");
  const shift = ["1", "2"].includes(String(filters.shift || "")) ? String(filters.shift) : "";
  const resolveTx = (tx) => {
    if (tx.unit_id != null && String(tx.unit_id) !== "") return String(tx.unit_id);
    const hit = codeMap.get(normUnitCode(tx.unit_raw));
    return hit ? String(hit.unit.id) : "";
  };
  const mine = (txs || [])
    .filter((tx) => resolveTx(tx) === String(unit.id) && Number(tx.volume) > 0 && inPeriod(period, tx.tanggal) && (!shift || String(tx.shift) === shift))
    .slice().sort(txSortDesc);
  const sum = unitSummary(unit, mine);
  return {
    unit: unit.kode_standar, type: unit.type, owner: unit.owner || "",
    category, month: period.month, period,
    total: sum.total, ach: sum.ach, tidakOtif: sum.tidakOtif, liter: sum.liter,
    hmLiter: sum.hmLiter, terakhir: sum.terakhir,
    transaksi: mine.map(txView),
    transaksiBawahTarget: sum.transaksiBawahTarget,
  };
}
