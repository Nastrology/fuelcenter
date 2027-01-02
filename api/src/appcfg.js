// Field-app / transfer settings and the shift rules (shared by the web transfer form and the sync endpoint; no heavy imports).
import { Bad } from "./util.js";

export const APP_DEFAULT = { toleransi: 0.5, jedaKembar: 5, blokirKembar: false, tahanPenerimaan: false, tahanBBM: false, shift: { s1: "05:00", s2: "17:00" } };

const appCfgCache = new WeakMap(); // pool -> {at, value}; hemat egress Supabase
export async function appCfg(q) {
  const cacheable = q && typeof q.connect === "function";
  const hit = cacheable && appCfgCache.get(q);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const r = (await q.query("SELECT value FROM settings WHERE key='APP_CFG'")).rows[0];
  const v = (r && r.value) || {};
  const value = { ...APP_DEFAULT, ...v, shift: { ...APP_DEFAULT.shift, ...(v.shift || {}) } };
  if (cacheable) appCfgCache.set(q, { at: Date.now(), value });
  return value;
}
/* ---------- time rules (shift 1 starts 05:00, shift 2 at 17:00; before 05:00 belongs to the previous day's shift 2) ---------- */
const hm = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "")); return m ? +m[1] * 60 + +m[2] : null; };
export const validHm = (s) => { const v = hm(s); return v !== null && +String(s).split(":")[0] < 24 && +String(s).split(":")[1] < 60; };
const WITA_MS = 8 * 3600e3;
const p2 = (n) => String(n).padStart(2, "0");
/**
 * 'yyyy-mm-dd HH:MM[:SS[.fff]]' (or with 'T') as WITA wall-clock time. Impossible dates (2026-02-30, 10:00:75) are refused
 * (round trip through Date.UTC), so they become a readable Bad instead of a Postgres error. An explicit offset ('Z', '+07:00', '-0100')
 * is honoured: the moment is converted to WITA. No offset = already WITA (what the phones send).
 * Returns { date, minutes, iso (WITA 'yyyy-mm-dd HH:MM:SS'), ms (epoch ms of that moment) }.
 */
export function parseWaktu(waktu) {
  const raw = String(waktu === null || waktu === undefined ? "" : waktu).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?(?!\d))?/i.exec(raw);
  const bad = () => new Bad(`Waktu tidak valid: "${waktu}"`);
  if (!m) throw bad();
  const [y, mo, d, h, mi, s] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
  const wall = Date.UTC(y, mo - 1, d, h, mi, s), t = new Date(wall);
  if (y < 1000 || h > 23 || mi > 59 || s > 59 || t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) throw bad();
  let ms = wall - WITA_MS;                                   // no offset: the text is WITA
  if (m[7]) {
    let off = 0;
    if (m[7].toUpperCase() !== "Z") {
      const o = /^([+-])(\d{2}):?(\d{2})?$/.exec(m[7]); const oh = +o[2], om = +(o[3] || 0);
      if (oh > 14 || om > 59) throw bad();
      off = (o[1] === "-" ? -1 : 1) * (oh * 60 + om);
    }
    ms = wall - off * 60e3;
  }
  const w = new Date(ms + WITA_MS);                        // WITA wall clock of that moment
  const date = `${w.getUTCFullYear()}-${p2(w.getUTCMonth() + 1)}-${p2(w.getUTCDate())}`;
  return { date, minutes: w.getUTCHours() * 60 + w.getUTCMinutes(), iso: `${date} ${p2(w.getUTCHours())}:${p2(w.getUTCMinutes())}:${p2(w.getUTCSeconds())}`, ms };
}
export function shiftOf(waktu, cfg = APP_DEFAULT) {
  const sh = { ...APP_DEFAULT.shift, ...((cfg && cfg.shift) || {}) };
  const t = parseWaktu(waktu), s1 = hm(sh.s1), s2 = hm(sh.s2);
  if (t.minutes >= s1 && t.minutes < s2) return { tanggal: t.date, shift: 1, ts: t.iso };
  if (t.minutes >= s2) return { tanggal: t.date, shift: 2, ts: t.iso };
  const d = new Date(Date.UTC(+t.date.slice(0, 4), +t.date.slice(5, 7) - 1, +t.date.slice(8, 10)) - 86400000);
  return { tanggal: d.toISOString().slice(0, 10), shift: 2, ts: t.iso };      // after midnight: dated to the day the shift started
}


export function prevDate(date) {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - 86400000);
  return d.toISOString().slice(0, 10);
}
/**
 * Shift for a record entered "now", with an optional manual choice. Auto (default) follows the clock.
 * A manual choice different from the clock's shift means a late entry: it takes the most recent occurrence of that shift that has already started.
 */
export function pickShift(waktu, choice, cfg = APP_DEFAULT) {
  const auto = shiftOf(waktu, cfg), c = String(choice === undefined || choice === null ? "" : choice).trim().toLowerCase();
  if (c === "" || c === "auto" || c === "otomatis") return { ...auto, manual: false };
  const want = Number(c);
  if (want !== 1 && want !== 2) throw new Bad("Shift harus Otomatis, 1, atau 2.");
  if (want === auto.shift) return { ...auto, manual: false };
  const t = parseWaktu(waktu), s1 = hm({ ...APP_DEFAULT.shift, ...((cfg && cfg.shift) || {}) }.s1);
  const tanggal = want === 1 ? (t.minutes >= s1 ? t.date : prevDate(t.date)) : prevDate(t.date);
  return { tanggal, shift: want, ts: auto.ts, manual: true };
}

/** Current local (WITA) wall-clock time as 'yyyy-mm-dd HH:MM:SS' — the same shape the phones send as `waktu`. */
export const nowWaktu = (t = Date.now()) => new Date(t + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
