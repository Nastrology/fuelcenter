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

/* ---------- Master unit mass upload: one file row = one alias row ---------- */
/** AKTIF cell -> true / false / null (empty = keep the old value) / undefined (not recognised). */
export function parseAktif(v) {
  if (v === "" || v === null || v === undefined) return null;
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  const s = String(v).trim().toLowerCase();
  if (s === "aktif" || s === "ya" || s === "1" || s === "true") return true;
  if (s === "tidak aktif" || s === "tidak" || s === "0" || s === "false") return false;
  return undefined;
}
export const AKTIF_ERR = "AKTIF harus Aktif / Tidak Aktif / Ya / Tidak / 1 / 0";

/**
 * One master-upload file row (wire keys are the fuNormKey-normalised headers:
 * KODE_UNIT_SS6_SAP, KODE_UNIT_STANDAR, JENIS_UNIT, OWNER, TYPE_MODEL_UNIT,
 * KATEGORI_1, KATEGORI_2, AKTIF, CATATAN) -> DB-shaped object, or { error }.
 * Empty cell = keep the old value (null here; the writer only SETs non-null
 * fields) — unlike POST /unit, where an empty cell overwrites with NULL (R1).
 * `baris` (file row number, header counted) rides along when the client sends it.
 */
export function parseMasterRow(r) {
  const txt = (v) => (v === null || v === undefined ? "" : String(v).trim());
  const collapse = (v) => txt(v).replace(/\s+/g, " ");
  const val = (v) => { const s = txt(v); return s === "" ? null : s; };
  const up = (v) => { const s = val(v); return s === null ? null : s.toUpperCase(); };
  const alias = collapse(r.KODE_UNIT_SS6_SAP ?? r.ALIAS);
  if (!alias) return { error: "KODE UNIT SS6 & SAP wajib diisi" };
  const std = collapse(r.KODE_UNIT_STANDAR ?? r.STD).toUpperCase();
  if (!std) return { error: "KODE UNIT STANDAR wajib diisi" };
  const aktif = parseAktif(r.AKTIF);
  if (aktif === undefined) return { error: AKTIF_ERR };
  return { row: { alias, aliasNorm: norm(alias), std, stdNorm: norm(std),
    jenis: up(r.JENIS_UNIT), owner: up(r.OWNER), tipe: val(r.TYPE_MODEL_UNIT ?? r.TYPE),
    kat1: val(r.KATEGORI_1), kat2: val(r.KATEGORI_2), aktif, catatan: val(r.CATATAN),
    baris: Number(r.baris) || undefined } };
}

const MASTER_UNIT_FIELDS = ["jenis", "owner", "tipe", "kat1", "kat2", "aktif"];
/**
 * File-level dedup (runs on already-parsed rows, in file order):
 * - same alias (norm) twice -> 2nd+ rejected ("Alias duplikat di file ini")
 * - same std (norm) spelled two ways -> 2nd+ rejected ("Kode standar dieja dua cara di file ini")
 * - same std twice with different non-empty unit field values -> 2nd+ rejected
 *   ("Nilai bentrok di file ini"); otherwise the later row only adds its alias
 *   (first non-empty value wins per field, tracked in the merged record).
 * Returns { rows, errors } (errors: {baris, unit, alasan}).
 */
export function dedupMasterRows(parsed) {
  const seenAlias = new Set(), merged = new Map(); // stdNorm -> merged first-non-null unit field values
  const seenStdKey = new Map(); // key(stdNorm) -> first std spelling (two spellings of one code in one file = file error)
  const rows = [], errors = [];
  for (const r of parsed) {
    if (seenAlias.has(r.aliasNorm)) { errors.push({ baris: r.baris, unit: r.alias, alasan: "Alias duplikat di file ini" }); continue; }
    const m = merged.get(r.stdNorm);
    if (m && m.std !== r.std) { errors.push({ baris: r.baris, unit: r.alias, alasan: "Kode standar dieja dua cara di file ini" }); continue; }
    const k = key(r.stdNorm), firstSpelling = seenStdKey.get(k);
    if (firstSpelling !== undefined && firstSpelling !== r.std) { errors.push({ baris: r.baris, unit: r.alias, alasan: "Kode standar dieja dua cara di file ini" }); continue; }
    if (m) {
      const clash = MASTER_UNIT_FIELDS.find((f) => r[f] !== null && r[f] !== undefined && m[f] !== null && m[f] !== undefined && r[f] !== m[f]);
      if (clash) { errors.push({ baris: r.baris, unit: r.alias, alasan: "Nilai bentrok di file ini" }); continue; }
      MASTER_UNIT_FIELDS.forEach((f) => { if ((m[f] === null || m[f] === undefined) && r[f] !== null && r[f] !== undefined) m[f] = r[f]; });
    } else {
      const first = { std: r.std };
      MASTER_UNIT_FIELDS.forEach((f) => { first[f] = r[f]; });
      merged.set(r.stdNorm, first);
    }
    seenAlias.add(r.aliasNorm);
    if (!seenStdKey.has(k)) seenStdKey.set(k, r.std);
    rows.push(r);
  }
  return { rows, errors };
}

/**
 * Match deduped rows against the master (M from buildMaster) and the set of
 * norm-duplicate stds in the DB. Simulates the whole upload against in-memory
 * state, so `changed` stays right when two rows of one file touch the same unit:
 * the first row's values are the baseline for the second.
 * Matching is norm() first, key() second: a file spelling that differs only by
 * spaces/dashes (file `BIB-MNK-FT-01`, DB `BIB-MNK-FT- 01`) merges into the DB
 * unit instead of creating a near-duplicate (Q7). A key that matches two
 * different units (or an alias key pointing at two units) is ambiguous and the
 * row is rejected until the master is cleaned up.
 * Returns { planned, errors, peringatan }.
 * planned row: {...row, std (spelling to use: the DB spelling when the unit
 * exists), stdNorm + aliasNorm (canonical norms: the DB row's when matched by
 * key, else the file's — the writer looks rows up by these), aksi:
 * 'BARU'|'UPDATE', isNewUnit, isNewAlias, changed, aliasMoves,
 * fields (only the provided non-null unit values — a missing KATEGORI column
 * never clears kat1/kat2, R1), warn (per-row warning text or null)}.
 * - changed: an existing unit's field value differs, or an existing alias row
 *   moves to another unit / gets a different catatan.
 */
export function planMasterRows(rows, M, dupNorms, storageCodes) {
  // Matching is norm() first, key() second: a file spelling that differs only by
  // spaces/dashes (file `BIB-MNK-FT-01`, DB `BIB-MNK-FT- 01`) merges into the DB
  // unit instead of creating a near-duplicate (Q7). A key that matches two
  // different units (or an alias key pointing at two units) is ambiguous and the
  // row is rejected until the master is cleaned up.
  const unitByNorm = M.info;   // norm -> info
  const unitKey = {}, unitKeyDup = new Set();   // key -> norm (first wins); dup when one key maps to two norms
  Object.keys(M.info).forEach((n) => {
    const k = key(n);
    if (k in unitKey && unitKey[k] !== n) unitKeyDup.add(k);
    else if (!(k in unitKey)) unitKey[k] = n;
  });
  const aliasByNorm = {};   // aliasNorm -> {stdNorm, note}
  const aliasKey = {}, aliasKeyDup = new Set();   // key -> aliasNorm (first wins); dup when one key maps to aliases of two units
  (M.rows || []).forEach((a) => {
    const an = norm(a.alias), sn = norm(a.std);
    if (!(an in aliasByNorm)) aliasByNorm[an] = { stdNorm: sn, note: a.note || "" };
    const k = key(an);
    if (k in aliasKey) { const prev = aliasByNorm[aliasKey[k]]; if (prev && prev.stdNorm !== sn) aliasKeyDup.add(k); }
    else aliasKey[k] = an;
  });
  const resolveUnit = (stdNorm) => {
    if (stdNorm in unitByNorm) return { norm: stdNorm, info: unitByNorm[stdNorm] };
    const k = key(stdNorm);
    if (unitKeyDup.has(k)) return { dup: true };
    if (k in unitKey) return { norm: unitKey[k], info: unitByNorm[unitKey[k]], viaKey: true };
    return null;
  };
  const resolveAlias = (aliasNorm) => {
    if (aliasNorm in aliasByNorm) return { norm: aliasNorm, rec: aliasByNorm[aliasNorm] };
    const k = key(aliasNorm);
    if (aliasKeyDup.has(k)) return { dup: true };
    if (k in aliasKey) return { norm: aliasKey[k], rec: aliasByNorm[aliasKey[k]], viaKey: true };
    return null;
  };
  const curAlias = {};   // canonical aliasNorm -> {stdNorm, note}
  const curUnit = {};    // canonical stdNorm -> {exists, j, o, t, k1, k2, ak} (created lazily, then updated per row)
  const unitState = (stdNorm, info) => {
    if (!(stdNorm in curUnit)) {
      curUnit[stdNorm] = info ? { exists: true, j: info.j || "", o: info.o || "", t: info.t || "", k1: info.k1 || "", k2: info.k2 || "", ak: info.ak !== false }
                              : { exists: false, j: "", o: "", t: "", k1: "", k2: "", ak: true };
    }
    return curUnit[stdNorm];
  };
  const planned = [], errors = [], peringatan = [];
  for (const r of rows) {
    if (dupNorms && dupNorms.has(r.stdNorm)) { errors.push({ baris: r.baris, unit: r.alias, alasan: "Kode standar ganda di master, perbaiki dulu di halaman Master Unit" }); continue; }
    const u = resolveUnit(r.stdNorm);
    if (u && u.dup) { errors.push({ baris: r.baris, unit: r.alias, alasan: "Kode standar ganda di master, perbaiki dulu di halaman Master Unit" }); continue; }
    const a = resolveAlias(r.aliasNorm);
    if (a && a.dup) { errors.push({ baris: r.baris, unit: r.alias, alasan: "Alias ganda di master, perbaiki dulu di halaman Master Unit" }); continue; }
    const canonStdNorm = u ? u.norm : r.stdNorm;
    const canonAliasNorm = a ? a.norm : r.aliasNorm;
    const st = unitState(canonStdNorm, u ? u.info : null);
    const isNewUnit = !u;   // not in the DB before this upload (the simulated st.exists is only for change comparison)
    const storedStd = u ? u.info.c : r.std;
    let warn = null;
    if (u && (u.viaKey || u.info.c !== r.std)) { warn = `Kode standar dieja ${r.std} di file, digabung ke unit ${u.info.c}`; peringatan.push({ baris: r.baris, unit: r.alias, alasan: warn }); }
    if (storageCodes && storageCodes.has(canonAliasNorm)) {
      const w = `Alias ${r.alias} sama dengan kode storage ${canonAliasNorm} (hanya peringatan, tetap diproses)`;
      peringatan.push({ baris: r.baris, unit: r.alias, alasan: w }); warn = warn ? warn + "; " + w : w;
    }
    const ex = a ? (curAlias[canonAliasNorm] ?? a.rec) : undefined;
    const isNewAlias = !ex;
    let aliasMoves = false, aliasChanged = false;
    if (ex) {
      if (ex.stdNorm !== canonStdNorm) {
        aliasMoves = true; aliasChanged = true;
        const w = `Alias ${r.alias} pindah dari unit ${M.info[ex.stdNorm] ? M.info[ex.stdNorm].c : ex.stdNorm} ke ${storedStd}`;
        peringatan.push({ baris: r.baris, unit: r.alias, alasan: w }); warn = warn ? warn + "; " + w : w;
      } else if (r.catatan !== null && r.catatan !== ex.note) aliasChanged = true;
    }
    const fields = {};
    if (r.jenis !== null) fields.jenis = r.jenis;
    if (r.owner !== null) fields.owner = r.owner;
    if (r.tipe !== null) fields.tipe = r.tipe;
    if (r.kat1 !== null) fields.kat1 = r.kat1;
    if (r.kat2 !== null) fields.kat2 = r.kat2;
    if (r.aktif !== null) fields.aktif = r.aktif;
    let unitChanged = false;
    if (st.exists) {
      unitChanged = (fields.jenis !== undefined && norm(fields.jenis) !== norm(st.j))
        || (fields.owner !== undefined && norm(fields.owner) !== norm(st.o))
        || (fields.tipe !== undefined && fields.tipe !== st.t)
        || (fields.kat1 !== undefined && fields.kat1 !== st.k1)
        || (fields.kat2 !== undefined && fields.kat2 !== st.k2)
        || (fields.aktif !== undefined && fields.aktif !== st.ak);
    }
    // apply this row to the simulated state, so a later row of the same file compares against it
    if (!st.exists) st.exists = true;
    if (fields.jenis !== undefined) st.j = fields.jenis;
    if (fields.owner !== undefined) st.o = fields.owner;
    if (fields.tipe !== undefined) st.t = fields.tipe;
    if (fields.kat1 !== undefined) st.k1 = fields.kat1;
    if (fields.kat2 !== undefined) st.k2 = fields.kat2;
    if (fields.aktif !== undefined) st.ak = fields.aktif;
    curAlias[canonAliasNorm] = { stdNorm: canonStdNorm, note: r.catatan !== null ? r.catatan : (ex ? ex.note : "") };
    planned.push({ ...r, std: storedStd, stdNorm: canonStdNorm, aliasNorm: canonAliasNorm,
      aksi: isNewUnit ? "BARU" : "UPDATE", isNewUnit, isNewAlias,
      changed: unitChanged || aliasChanged, aliasMoves, fields, warn });
  }
  return { planned, errors, peringatan };
}

/**
 * Counts + 20-row preview from planned rows and ALL rejected rows.
 * `errors` = dedup + plan errors ("ditolak saat perencanaan");
 * `parseErrors` = parse errors ("ditolak sebelum dikirim", rows the client
 * could not even send as valid rows — the dry-run posts every file row, so
 * the server sees both kinds). `dilewati` is the TOTAL of both, so the
 * summary never disagrees with the preview's DITOLAK rows; the split is
 * exposed as ditolakParse / ditolakRencana for the summary label.
 */
export function summarizeMasterUpload(planned, errors, parseErrors) {
  const pe = parseErrors || [];
  const counts = { baru: new Set(planned.filter((p) => p.isNewUnit).map((p) => p.stdNorm)).size,
    baruAlias: planned.filter((p) => p.isNewAlias).length,
    diperbarui: new Set(planned.filter((p) => p.changed).map((p) => p.stdNorm)).size,
    dilewati: errors.length + pe.length,
    ditolakParse: pe.length,
    ditolakRencana: errors.length };
  const preview = [...planned.map((p) => ({ baris: p.baris, alias: p.alias, std: p.std, aksi: p.aksi, alasan: p.warn || "" })),
    ...pe.map((e) => ({ baris: e.baris, alias: e.unit, std: "", aksi: "DITOLAK", alasan: e.alasan })),
    ...errors.map((e) => ({ baris: e.baris, alias: e.unit, std: "", aksi: "DITOLAK", alasan: e.alasan }))]
    .sort((a, b) => a.baris - b.baris).slice(0, 20);
  return { ...counts, preview };
}

/* ---------- export transaksi: SUMMARY + DETAIL SS6 + DETAIL SAP ---------- */
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
/** Same rule as the screen (stChip): presisi when SS6 and SAP round to the same liter. */
export function presisiStatus(s, a) { if (!s && !a) return "-"; return Math.round(s - a) === 0 ? "PRESISI" : "TIDAK PRESISI"; }
export const TX_SHEETS = ["SUMMARY", "DETAIL SS6", "DETAIL SAP"];
const periode = (from, to) => (from === to ? from : `${from} s/d ${to}`);
const ss6Head = ["Tanggal", "Transaction ID", "Unit (SS6)", "Shift", "Jam", "Vol (L)", "HM", "Gas Station", "Lokasi", "FM"];
const ss6Cells = (x) => [x.d, x.id, x.raw || "", x.shift ?? "", x.jam || "", r2(x.v), x.hm ?? "", x.gs || "", x.lokasi || "", x.fm || ""];
const sapHead = ["Tanggal", "Material Doc", "Item", "Mvt", "SLoc", "Order", "Text", "Reference", "Jam entry", "Qty (L)"];
const sapCells = (x) => [x.d, x.doc, x.item || "", x.mvt || "", x.sloc || "", x.order || "", x.text || "", x.ref || "", x.t || "", r2(x.q)];
function sums(ss6, sap, keyOf) {
  const g = {}; const G = (k) => g[k] || (g[k] = { trx: 0, s: 0, doc: 0, a: 0 });
  ss6.forEach((x) => { const v = G(keyOf(x)); v.trx++; v.s += Number(x.v) || 0; });
  sap.forEach((x) => { const v = G(keyOf(x)); v.doc++; v.a += Number(x.q) || 0; });
  return g;
}

/**
 * Workbook content for one unit over a date range: sheets SUMMARY, DETAIL SS6 and DETAIL SAP (array of rows each).
 * unit = {c, j, o, t}; ss6 rows {d, id, raw, shift, jam, v, hm, gs, lokasi, fm}; sap rows {d, doc, item, mvt, sloc, order, text, ref, t, q}
 * (q = liters out, already sign-flipped like the screen). The per-day table lists only dates that have SS6 or SAP.
 */
export function txExportSheets({ unit, from, to, ss6, sap, dibuat }) {
  const day = sums(ss6, sap, (x) => x.d);
  const T = { trx: 0, s: 0, doc: 0, a: 0, bad: 0 };
  const perDay = Object.keys(day).sort().map((d) => {
    const g = day[d]; T.trx += g.trx; T.s += g.s; T.doc += g.doc; T.a += g.a;
    const st = presisiStatus(g.s, g.a); if (st === "TIDAK PRESISI") T.bad++;
    return [d, g.trx, r2(g.s), g.doc, r2(g.a), r2(g.s - g.a), st];
  });
  const SUMMARY = [
    ["SUMMARY TRANSAKSI SS6 vs SAP"],
    ["Unit", unit.c || ""], ["Jenis", unit.j || ""], ["Owner", unit.o || ""], ["Type/Model", unit.t || ""],
    ["Periode", periode(from, to)], ["Dibuat", dibuat || ""],
    [],
    ["", "Jumlah baris", "Liter"],
    ["SS6", T.trx, r2(T.s)],
    ["SAP", T.doc, r2(T.a)],
    ["DEV (SS6 - SAP)", "", r2(T.s - T.a)],
    ["Status", presisiStatus(T.s, T.a)],
    ["Hari tidak presisi", T.bad],
    [],
    ["Tanggal", "Trx SS6", "SS6 (L)", "Baris SAP", "SAP (L)", "DEV (L)", "Status"],
    ...perDay,
    ["TOTAL", T.trx, r2(T.s), T.doc, r2(T.a), r2(T.s - T.a), presisiStatus(T.s, T.a)],
  ];
  return {
    SUMMARY,
    "DETAIL SS6": [ss6Head, ...ss6.map(ss6Cells), ["TOTAL", `${T.trx} transaksi`, "", "", "", r2(T.s)]],
    "DETAIL SAP": [sapHead, ...sap.map(sapCells), ["TOTAL", `${T.doc} baris`, "", "", "", "", "", "", "", r2(T.a)]],
  };
}

/**
 * Same three sheets for a list of units (the Presisi per unit list as filtered on screen).
 * units = [{id, c, j, o, t}] in screen order; ss6/sap rows as above plus unit_id. SUMMARY has one line per unit;
 * the detail sheets start with the unit columns and follow the units' order, then date and time.
 */
export function txExportUnitsSheets({ units, from, to, ss6, sap, dibuat }) {
  const pos = {}; units.forEach((u, i) => { pos[u.id] = i; });
  const mine = (x) => x.unit_id in pos;
  ss6 = ss6.filter(mine); sap = sap.filter(mine);
  const byUnit = sums(ss6, sap, (x) => x.unit_id), byUnitDay = sums(ss6, sap, (x) => `${x.unit_id}|${x.d}`), byDay = sums(ss6, sap, (x) => x.d);
  const badDays = {}; Object.keys(byUnitDay).forEach((k) => { const g = byUnitDay[k];
    if (presisiStatus(g.s, g.a) === "TIDAK PRESISI") { const id = k.slice(0, k.indexOf("|")); badDays[id] = (badDays[id] || 0) + 1; } });
  const T = { trx: 0, s: 0, doc: 0, a: 0, bad: 0 };
  const lines = units.map((u, i) => {
    const g = byUnit[u.id] || { trx: 0, s: 0, doc: 0, a: 0 }; T.trx += g.trx; T.s += g.s; T.doc += g.doc; T.a += g.a;
    const st = presisiStatus(g.s, g.a); if (st === "TIDAK PRESISI") T.bad++;
    return [i + 1, u.c || "", u.j || "", u.o || "", u.t || "", g.trx, r2(g.s), g.doc, r2(g.a), r2(g.s - g.a), badDays[u.id] || 0, st];
  });
  const SUMMARY = [
    ["SUMMARY PRESISI PER UNIT · SS6 vs SAP"],
    ["Periode", periode(from, to)], ["Jumlah unit", units.length], ["Dibuat", dibuat || ""],
    [],
    ["", "Jumlah baris", "Liter"],
    ["SS6", T.trx, r2(T.s)],
    ["SAP", T.doc, r2(T.a)],
    ["DEV (SS6 - SAP)", "", r2(T.s - T.a)],
    ["Unit tidak presisi", T.bad],
    ["Catatan", "Hanya transaksi tanpa pasangan di SS6 atau SAP (unit + tanggal + liter)"],
    [],
    ["PER TANGGAL"],
    ["Tanggal", "Trx SS6", "SS6 (L)", "Baris SAP", "SAP (L)", "DEV (L)", "Status"],
    ...Object.keys(byDay).sort().map((d) => { const g = byDay[d]; return [d, g.trx, r2(g.s), g.doc, r2(g.a), r2(g.s - g.a), presisiStatus(g.s, g.a)]; }),
    [],
    ["PER UNIT"],
    ["NO", "CODE UNIT", "JENIS UNIT", "OWNER", "TYPE/MODEL", "Trx SS6", "SS6 (L)", "Baris SAP", "SAP (L)", "DEV (L)", "Hari selisih", "Status"],
    ...lines,
    ["TOTAL", "", "", "", "", T.trx, r2(T.s), T.doc, r2(T.a), r2(T.s - T.a), "", presisiStatus(T.s, T.a)],
  ];
  const order = (a, b) => pos[a.unit_id] - pos[b.unit_id] || (a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  const unitCells = (x) => { const u = units[pos[x.unit_id]]; return [u.c || "", u.j || "", u.o || ""]; };
  const uHead = ["CODE UNIT", "JENIS UNIT", "OWNER"];
  return {
    SUMMARY,
    "DETAIL SS6": [uHead.concat(ss6Head), ...ss6.slice().sort(order).map((x) => unitCells(x).concat(ss6Cells(x))),
      ["TOTAL", "", "", "", `${T.trx} transaksi`, "", "", "", r2(T.s)]],
    "DETAIL SAP": [uHead.concat(sapHead), ...sap.slice().sort(order).map((x) => unitCells(x).concat(sapCells(x))),
      ["TOTAL", "", "", "", `${T.doc} baris`, "", "", "", "", "", "", "", r2(T.a)]],
  };
}

/**
 * Transaksi tanpa pasangan: SS6 dan SAP dicocokkan satu-satu per unit + tanggal + liter (dibulatkan 2 desimal).
 * Mengembalikan sisa baris SS6 dan SAP yang tidak punya pasangan; urutan baris dipertahankan.
 */
export function txUnmatched(ss6, sap) {
  const k6 = (x) => `${x.unit_id}|${x.d}|${r2(x.v)}`;
  const k8 = (x) => `${x.unit_id}|${x.d}|${r2(x.q)}`;
  const cnt = (rows, k) => { const m = new Map(); rows.forEach((x) => m.set(k(x), (m.get(k(x)) || 0) + 1)); return m; };
  const take = (m, key) => { const n = m.get(key) || 0; if (n > 0) { m.set(key, n - 1); return true; } return false; };
  const sapCnt = cnt(sap, k8), ss6Cnt = cnt(ss6, k6);
  return { ss6: ss6.filter((x) => !take(sapCnt, k6(x))), sap: sap.filter((x) => !take(ss6Cnt, k8(x))) };
}
