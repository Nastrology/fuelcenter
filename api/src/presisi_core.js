// Pure helpers of the Presisi SS6-vs-SAP module (ports of norm_/toNum_/toDateKey_/lookupStd_/sapR1_/recommend_ from code.gs.txt).
export const MAINTANK = ["FS11", "FS12", "FS13", "FS14", "FS15"];
export const SS6_HEADERS = ["Transaction ID", "Unit", "Material", "Date", "Shift", "Time", "Vol", "HM", "Gas Station", "Location", "FM", "Input By", "Created", "Time"];
export const SAP_HEADERS = ["Material", "Material Description", "Plant", "Storage Location", "Movement Type", "Special Stock", "Material Document", "Material Doc.Item",
  "Posting Date", "Qty in Un. of Entry", "Unit of Entry", "Amount in LC", "Document Header Text", "User name", "Purchase Order", "Sales Order Item", "Sales Order", "Order",
  "Movement Type Text", "Document Date", "Reservation", "Cost Center", "Text", "Reference", "Time of Entry", "Entry Date"];

export const norm = (v) => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim().toUpperCase());
export const key = (v) => norm(v).replace(/[^A-Z0-9]/g, "");
const pad2 = (n) => String(n).padStart(2, "0");

/** toNum_ of the old code (blank -> 0; handles 1.234,5 / 1,234.5 / 210,0 / (123)). */
export function toNum(v) {
  if (typeof v === "number") return v;
  if (v === null || v === undefined) return 0;
  let s = String(v).replace(/\s/g, "");
  if (s === "") return 0;
  const neg = /^\(.*\)$/.test(s);
  s = s.replace(/[()]/g, "");
  const hasDot = s.indexOf(".") >= 0, hasCom = s.indexOf(",") >= 0;
  if (hasDot && hasCom) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasCom) {
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (hasDot && /^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  if (Number.isNaN(n)) return 0;
  return neg ? -n : n;
}

/** Any date-like value -> 'yyyy-MM-dd' ('' when not a date). Browser already sends Excel dates as yyyy-mm-dd strings. */
export function toDateKey(v) {
  if (v === null || v === undefined || v === "") return "";
  const s = String(v).trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + "-" + pad2(m[2]) + "-" + pad2(m[3]);
  if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/))) return m[3] + "-" + pad2(m[2]) + "-" + pad2(m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) {   // Excel serial
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }
  return "";
}

export function lastDayKey(month) {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return month + "-" + pad2(d);
}

/** 'HH:MM:SS' from text / Excel fraction; null when it is not a time. */
export function toTimeStr(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && v >= 0 && v < 1) { const t = Math.round(v * 86400); return pad2(Math.floor(t / 3600)) + ":" + pad2(Math.floor((t % 3600) / 60)) + ":" + pad2(t % 60); }
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return pad2(m[1]) + ":" + m[2] + ":" + (m[3] || "00");
}

/** Identifier cell (document no., item no.): number 4915276065 / '4915276065.0' -> '4915276065'. */
export const idStr = (v) => {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" && Number.isFinite(v) && Number.isInteger(v) ? String(v) : String(v).trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, "");
  return s;
};

/** R_1: unit code from the SAP Order, or from Text up to the first '.' (same as the sheet formula). */
export function sapR1(order, text) {
  const o = order === null || order === undefined ? "" : String(order);
  if (o === "") {
    const t = text === null || text === undefined ? "" : String(text);
    const i = t.indexOf(".");
    return i < 0 ? t : t.slice(0, i);
  }
  const j = o.indexOf("-1201");
  return j >= 0 ? o.slice(0, j) : o;
}

/**
 * Master unit lookup built from DB rows, same semantics as buildMaster_:
 *  units   = [{ id, kode_standar, jenis, owner, tipe, kategori1, kategori2, aktif }] in master order
 *  aliases = [{ seq, alias, kode_standar, catatan }]   in master order (first alias wins per normalised code)
 */
export function buildMaster(units, aliases) {
  const M = { alias: {}, info: {}, list: [], rows: [] };
  for (const u of units) {
    const ks = norm(u.kode_standar);
    if (ks && !(ks in M.info)) { M.info[ks] = { id: u.id, c: u.kode_standar, j: u.jenis || "", o: u.owner || "", t: u.tipe || "", k1: u.kategori1 || "", k2: u.kategori2 || "", ak: u.aktif !== false }; M.list.push(ks); }
  }
  for (const a of aliases) {
    const ka = norm(a.alias);
    if (ka && !(ka in M.alias)) M.alias[ka] = a.kode_standar;
    const info = M.info[norm(a.kode_standar)] || {};
    M.rows.push({ row: a.seq, jenis: info.j || "", owner: info.o || "", type: info.t || "", alias: a.alias, std: a.kode_standar, note: a.catatan || "", kat1: info.k1 || "", kat2: info.k2 || "", aktif: info.ak !== false });
  }
  return M;
}
export function lookupStd(code, M) {
  const k = norm(code);
  if (!k) return "";
  if (k in M.alias) return M.alias[k];
  return k.replace(/-120B/g, "");
}
export const inMaster = (std, M) => !!std && norm(std) in M.info;
/** unit id (or null) for a raw SS6/SAP unit code */
export function resolveUnit(raw, M) { const info = M.info[norm(lookupStd(raw, M))]; return info ? info.id : null; }

/** Suggestions for a code that is not in the master list. */
export function recommend(code, M, limit) {
  const q = key(code);
  if (!q) return [];
  const runs = q.match(/\d{3,}/g) || [];
  const lcp = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
  const best = {};
  M.rows.forEach((r) => {
    [r.alias, r.std].forEach((c) => {
      const k = key(c);
      if (!k || !r.std) return;
      const l = lcp(q, k);
      const dig = runs.filter((x) => k.indexOf(x) >= 0).reduce((a, x) => Math.max(a, x.length), 0);
      if (l < 3 && dig < 4) return;
      const score = l * 3 + dig * 2 + (k === q ? 100 : 0) - Math.abs(k.length - q.length) * 0.5;
      const ks = norm(r.std);
      if (!best[ks] || best[ks].score < score) {
        const info = M.info[ks] || {};
        best[ks] = { score, alias: r.alias, std: r.std, jenis: info.j || r.jenis, owner: info.o || r.owner, type: info.t || r.type };
      }
    });
  });
  return Object.keys(best).map((k) => best[k]).sort((a, b) => b.score - a.score).slice(0, limit || 5);
}

/** Positional upload rows (as read from Excel in the browser) -> DB-shaped objects, or null when the row is unusable. */
export function parseSs6Row(r) {
  const unit = String(r[1] === null || r[1] === undefined ? "" : r[1]).trim();
  const tid = String(r[0] === null || r[0] === undefined ? "" : r[0]).trim();
  const date = toDateKey(r[3]), gs = String(r[8] === null || r[8] === undefined ? "" : r[8]).trim();
  if (!tid || !date || !gs || (!unit && (r[6] === "" || r[6] === null || r[6] === undefined))) return null;
  const created = toDateKey(r[12]), ct = toTimeStr(r[13]);
  return { transaction_id: tid, unit_raw: unit, material: String(r[2] === null || r[2] === undefined ? "" : r[2]).trim() || null, tanggal: date,
    shift: Math.round(toNum(r[4])) || null, jam: toTimeStr(r[5]), volume: toNum(r[6]), hm: r[7] === "" || r[7] === null || r[7] === undefined ? null : toNum(r[7]),
    gas_station: gs, lokasi: String(r[9] || "").trim() || null, fuelman: String(r[10] || "").trim() || null, input_by: String(r[11] || "").trim() || null,
    dibuat_pada: created ? created + " " + (ct || "00:00:00") : null };
}
export function parseSapRow(r) {
  const doc = idStr(r[6]), item = idStr(r[7]);
  if (!doc || !item) return null;
  const s = (i) => (r[i] === null || r[i] === undefined || String(r[i]).trim() === "" ? null : String(r[i]).trim());
  return { material_document: doc, doc_item: item, material: s(0), plant: s(2), sloc: s(3), mvt_type: s(4) ? idStr(r[4]) : null,
    posting_date: toDateKey(r[8]) || null, qty: toNum(r[9]), uom: s(10), amount: r[11] === "" || r[11] === null || r[11] === undefined ? null : toNum(r[11]),
    header_text: s(12), user_name: s(13), order_no: s(17), doc_date: toDateKey(r[19]) || null, cost_center: s(21), text: s(22), reference: s(23),
    time_of_entry: toTimeStr(r[24]), entry_date: toDateKey(r[25]) || null, unit_raw: sapR1(r[17], r[22]).trim() };
}

/* ---------- HM (Hour Meter) awal+akhir: one row per work segment (unit + date + shift + NRP + HM Start) ---------- */
/** HM upload: allowed SUMBER values (empty -> NULL; the source file has no SUMBER column, never force MANUAL). */
export const HM_SUMBER = ["MANUAL", "LAPANGAN"];

/** 'yyyy-MM-dd' that is a real calendar date (2026-02-30 and 2026-13-01 fail; toDateKey alone would pass them). */
export function isRealDateKey(k) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(k || "")) return false;
  const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7)), d = Number(k.slice(8, 10));
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Raw cell -> number, or null when it is not a number at all.
 * Unlike toNum (garbage -> 0), this rejects letters and malformed numbers, so "abc" never becomes HM 0.
 * Accepts the same Indonesian formats as toNum: 1.234,5 / 1,234.5 / 210,0 / 12.5 / (100) (= -100).
 */
export function toNumStrict(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined) return null;
  let s = String(v).replace(/\s/g, "");
  if (s === "") return null;
  const neg = /^\(.*\)$/.test(s);
  s = s.replace(/[()]/g, "");
  if (!/^-?(\d{1,3}([.,]\d{3})+|\d+)([.,]\d+)?$/.test(s) && !/^-?[.,]\d+$/.test(s)) return null;
  const n = toNum(v);
  if (!Number.isFinite(n)) return null;
  return neg ? -Math.abs(n) : n;
}

/**
 * One HM upload row (browser keys UNIT/TANGGAL/SHIFT/NRP/NAMA KARYAWAN/DEPT/HM START/HM STOP/ACTIVITY,
 * as sent by the client build(); legacy HM / HM AWAL / HM AKHIR keys also accepted) -> DB-shaped object.
 * Returns { row } or { error } (the row is skipped, with the reason). `M` is the master from buildMaster
 * (null -> unit_id stays null); `today` is 'yyyy-MM-dd' (Makassar) for the future-date check.
 * Dates: toDateKey already converts dd-mm-yyyy ('05-12-2026' -> '2026-12-05'), yyyy-mm-dd and Excel serials.
 * HM Stop empty = segment still open -> NULL. HM Diff / Parking columns are ignored (computed / always '-').
 * The raw HM values are checked BEFORE toNum (which turns garbage into 0); HM 0 is accepted.
 * shift/nrp are dedup-key columns, so a missing value is normalised to "" (never NULL: NULLs never
 * conflict in the Postgres UNIQUE key, which would let duplicates through).
 */
export function parseHmRow(r, M, today) {
  const unitRaw = norm(r.UNIT ?? r.FT);
  if (!unitRaw) return { error: "UNIT wajib diisi" };
  const tanggal = toDateKey(r.TANGGAL);
  if (!tanggal || !isRealDateKey(tanggal)) return { error: "TANGGAL tidak valid (dd-mm-yyyy atau yyyy-mm-dd)" };
  if (today && tanggal > today) return { error: "TANGGAL tidak boleh di masa depan" };
  const hmAwal = toNumStrict(r.HM_START ?? r.HM_AWAL ?? r.HM);
  if (hmAwal === null || hmAwal < 0) return { error: "HM Start wajib angka ≥ 0" };
  const akhirRaw = r.HM_STOP ?? r.HM_AKHIR;
  const akhirEmpty = akhirRaw === "" || akhirRaw === null || akhirRaw === undefined;
  const hmAkhir = akhirEmpty ? null : toNumStrict(akhirRaw);
  if (!akhirEmpty && (hmAkhir === null || hmAkhir < 0)) return { error: "HM Stop wajib angka ≥ 0" };
  if (hmAkhir !== null && hmAkhir < hmAwal) return { error: "HM Stop < HM Start" };
  const sumberRaw = norm(r.SUMBER);
  if (sumberRaw && !HM_SUMBER.includes(sumberRaw)) return { error: "SUMBER harus MANUAL atau LAPANGAN" };
  const txt = (v) => (v === null || v === undefined ? "" : String(v).trim());
  const ft = txt(r.FUEL_TRUCK), lok = txt(r.LOKASI);
  return { row: { unit_raw: unitRaw, unit_id: M ? resolveUnit(unitRaw, M) : null, tanggal,
    shift: norm(r.SHIFT), nrp: txt(r.NRP), nama: txt(r.NAMA_KARYAWAN ?? r.NAMA) || null,
    dept: txt(r.DEPT) || null, activity: txt(r.ACTIVITY) || null,
    hm_awal: Math.round(hmAwal * 100) / 100, hm_akhir: hmAkhir === null ? null : Math.round(hmAkhir * 100) / 100,
    sumber: sumberRaw || null, fuel_truck: ft || null, lokasi: lok || null } };
}

/** Same unit_raw + tanggal + shift + nrp + hm_awal twice in a file: one row, last wins —
 * EXCEPT an empty HM Stop never erases a known HM Stop. The file records the same segment twice
 * in no reliable order: 3 pairs open-then-closed, 5 pairs closed-then-open, 4 pairs closed twice
 * with different stops (checked 2026-12-07 on SS6_HM_DATA__65.xlsx). A plain last-wins would
 * silently drop 5 known stops, so the merged row keeps the last non-null stop seen for the key. */
export function dedupHmRows(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = r.unit_raw + "|" + r.tanggal + "|" + (r.shift || "") + "|" + (r.nrp || "") + "|" + r.hm_awal;
    const prev = m.get(k);
    if (!prev) { m.set(k, r); continue; }
    m.set(k, { ...r, hm_akhir: (r.hm_akhir === null || r.hm_akhir === undefined) ? (prev.hm_akhir ?? null) : r.hm_akhir });
  }
  return [...m.values()];
}
