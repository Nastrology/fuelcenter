// NOTE: tera.xlsx (2026-11-16) keys maintank tables as FS10..FS15, so FS codes map to themselves (the old Apps Script sheet used T10..T15).
// Tank calibration (sounding cm -> liters). Port of fuTera* from Fuel.gs.txt.
// Source tables in the old system: sheet "Tera Tangki" (row per tank, one column per 0.1 cm) and "Hitung Tera" (coefficient).
// Here: tera_points(kode_tera, dip_cm, liter) and tera_coefficients(kode_tera, koefisien).
//   liters = ROUND( ROUND(table[dip + koef]) * (temp ? 1 + 0.0000348 * (temp - 34) : 1) )

/** storage code -> code used in the tera table */
export function teraCode(c) {
  c = String(c === null || c === undefined ? "" : c).trim().toUpperCase();
  let m;
  c = c.replace(/^FT(?=\d)/, "");   // kode APK FT52528AMM sama tabelnya dengan master A528
  if (c === "5601" || c === "52505AMM") return "52505";
  if (c === "5602") return "2538";
  m = c.match(/^525(\d\d)AMM$/); if (m) return "525" + m[1];
  m = c.match(/^A(5\d\d)$/); if (m) return "52" + m[1];
  return c;
}

/** table code of a storage: the admin-set kode_tera if any, else the built-in mapping */
export async function tableCode(q, storage) {
  const r = (await q.query("SELECT kode_tera FROM storages WHERE kode = $1", [String(storage || "").trim().toUpperCase()])).rows[0];
  return r && r.kode_tera ? String(r.kode_tera).trim().toUpperCase() : teraCode(storage);
}

/** Liters for a sounding, or null when the tank/dip is not in the table. `q` is anything with .query (pool or client). */
export async function teraQty(q, storage, sounding, temp) {
  if (sounding === null || sounding === undefined || sounding === "" || Number.isNaN(Number(sounding))) return null;
  const tc = await tableCode(q, storage);
  const koef = (await q.query("SELECT koefisien FROM tera_coefficients WHERE kode_tera=$1", [tc])).rows[0];
  const i = Math.floor((Number(sounding) + (koef ? Number(koef.koefisien) : 0)) * 10 + 1e-6);
  if (i < 0) return null;
  const row = (await q.query("SELECT liter FROM tera_points WHERE kode_tera=$1 AND dip_cm=$2::numeric", [tc, i / 10])).rows[0];
  if (!row) return null;
  const f = temp === null || temp === undefined || temp === "" || Number.isNaN(Number(temp)) ? 1 : 1 + 0.0000348 * (Number(temp) - 34);
  return Math.round(Math.round(Number(row.liter)) * f);
}

/** Whole table for a storage as an array indexed by 0.1 cm (for browser-side calculation, like apiFuelTera). */
export async function teraTable(q, storage) {
  const tc = await tableCode(q, storage);
  const koef = (await q.query("SELECT koefisien FROM tera_coefficients WHERE kode_tera=$1", [tc])).rows[0];
  const rows = (await q.query("SELECT dip_cm, liter FROM tera_points WHERE kode_tera=$1 ORDER BY dip_cm", [tc])).rows;
  if (!rows.length) return { code: String(storage).toUpperCase(), tera: tc, koef: koef ? Number(koef.koefisien) : 0, vals: null };
  const vals = [];
  for (const r of rows) vals[Math.round(Number(r.dip_cm) * 10)] = Math.round(Number(r.liter));
  for (let i = 0; i < vals.length; i++) if (vals[i] === undefined) vals[i] = null;
  return { code: String(storage).toUpperCase(), tera: tc, koef: koef ? Number(koef.koefisien) : 0, vals };
}

/** On save: if sounding is given but its liters were not sent, compute them from the table (port of fuTeraFill_). */
export async function teraFill(q, name, rec, o) {
  const sent = (k) => k in rec && rec[k] !== "" && rec[k] !== null && rec[k] !== undefined;
  try {
    if (name === "TRANSFER") {   // sounding before/after in the destination tank
      for (const [s, l] of [["snd_awal", "qty_awal"], ["snd_akhir", "qty_akhir"]]) {
        if (o[s] === null || o[s] === undefined || sent(l)) continue;
        const v = await teraQty(q, o.ke, o[s], null); if (v !== null) o[l] = v;
      }
      return;
    }
    const qk = name === "FT" ? "sounding_qty" : name === "SOUNDING" ? "qty" : null;
    if (!qk || o.sounding === null || o.sounding === undefined || sent(qk)) return;
    const v = await teraQty(q, name === "FT" ? o.ft : o.storage, o.sounding, name === "SOUNDING" ? o.temp : null);
    if (v !== null) o[qk] = v;
  } catch { /* calibration is a convenience; never block saving */ }
}
