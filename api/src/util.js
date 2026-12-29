// Shared helpers for the fuel modules (ports of toNum_ / fuTime_ / fuCode_ from the Apps Script code)
export class Bad extends Error {}

export const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** "5.000,5" -> 5000.5 ; "12.5" -> 12.5 ; "" / null -> null ; garbage -> Bad */
export function toNum(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(/\./g, (m, i, s) => (s.includes(",") ? "" : m)).replace(",", "."));
  if (!Number.isFinite(n)) throw new Bad(`Angka tidak valid: ${v}`);
  return n;
}

/** Time -> 'HH:mm' (accepts '7.30', '0730', '07:30', '7:5', Excel day fraction). */
export function toTime(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && v >= 0 && v < 1) { const m = Math.round(v * 1440); return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
  const x = String(v).trim().replace(/[.,]/g, ":");
  const mm = x.match(/^(\d{1,2}):(\d{1,2})/) || x.match(/^(\d{2})(\d{2})$/);
  if (!mm) throw new Bad(`Jam tidak valid: ${v}`);
  const hh = +mm[1], mi = +mm[2];
  if (hh > 23 || mi > 59) throw new Bad(`Jam tidak valid: ${v}`);
  return String(hh).padStart(2, "0") + ":" + String(mi).padStart(2, "0");
}

export const code = (v) => String(v === null || v === undefined ? "" : v).trim().toUpperCase();
export const text = (v) => { const s = v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim(); return s || null; };
export const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---- shared security helpers ----
import crypto from "node:crypto";
/** Per-process secret the /rpc adapter sends on its self-calls, so the forwarded client address is only trusted from it. */
export const INTERNAL_KEY = crypto.randomBytes(24).toString("hex");
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/**
 * Real client address. Cloudflare sets CF-Connecting-IP (cannot be spoofed through the tunnel). X-Forwarded-For is only
 * believed on a loopback connection that carries INTERNAL_KEY (= the /rpc adapter's self-call); otherwise the socket address.
 */
export function clientIp(req) {
  if (process.env.VERCEL) {   // on Vercel: its own x-real-ip (Vercel sets it; a CF-Connecting-IP header there could come from anyone)
    const sock = String((req.socket && req.socket.remoteAddress) || "?");
    if (LOOPBACK.has(sock) && req.get("x-fc-internal") === INTERNAL_KEY && req.get("x-forwarded-for")) return String(req.get("x-forwarded-for")).split(",")[0].trim();
    const v = req.get("x-real-ip");
    return v ? String(v).split(",")[0].trim() : sock;
  }
  const cf = req.get("cf-connecting-ip");
  if (cf) return String(cf).split(",")[0].trim();
  const sock = String((req.socket && req.socket.remoteAddress) || "?");
  if (LOOPBACK.has(sock) && req.get("x-fc-internal") === INTERNAL_KEY) {
    const x = req.get("x-forwarded-for");
    if (x) return String(x).split(",")[0].trim();
  }
  return sock;
}

/** Today's date (YYYY-MM-DD) in Asia/Makassar (WITA, UTC+8, no DST). */
export const makassarToday = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10);

/** Mode RECEIVING di aplikasi utama khusus Dashboard Tangki (penerima lapangan);
 *  input penerimaan tetap lewat /terima (POST/GET PENERIMAAN, /init, /units, /gl, /jalur-last tidak diblokir di sini).
 *  Endpoint menu tersembunyi lain menolak mode ini; GENERAL/TRANSFER tidak berubah. */
export const receivingModeBlocked = (u) => !!u && u.mode === "RECEIVING";
/** Returns true (and sends 403) when the session is mode RECEIVING. */
export function blockReceivingMode(req, res) {
  if (!receivingModeBlocked(req.user)) return false;
  res.status(403).json({ error: "Mode Receiving hanya untuk Dashboard Tangki dan input penerimaan lewat /terima. Login Mode General untuk menu ini." });
  return true;
}

/** Penerima lapangan (FUELMAN + RECEIVING + boleh_terima): bentuk user sama dengan fieldReceiver di receiving.js,
 *  disalin di sini supaya util tidak mengimpor receiving (cycle). */
export const isFieldReceiverUser = (u) => !!u && u.role === "FUELMAN" && u.mode === "RECEIVING" && u.boleh_terima === true;

/** Batas tanggal Closing Stock penerima lapangan: maksimal 30 hari ke belakang, tidak melewati hari ini (WITA),
 *  sama dengan batas Dashboard Tangki. User lain tidak dibatasi di sini. Null = lolos. */
export function closingFieldDayError(u, day, today = makassarToday()) {
  if (!isFieldReceiverUser(u)) return null;
  const min = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  if (day < min) return `Closing Stock untuk penerima lapangan maksimal 30 hari ke belakang (dari ${min}).`;
  if (day > today) return "Tanggal closing tidak boleh melewati hari ini (WITA).";
  return null;
}

/** Storage (tandon / FT) codes: same rule as the JALUR & TANDON screen. */
export const STORAGE_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,11}$/;

/** Date-range guard for ledger-based reports (each day is computed in memory). Returns an Indonesian message or null. */
export function rangeError(from, to, maxDays) {
  for (const d of [from, to]) { const y = Number(String(d).slice(0, 4)); if (!(y >= 2020 && y <= 2100)) return "Tahun harus antara 2020 dan 2100."; }
  if (maxDays !== undefined && (Date.parse(to) - Date.parse(from)) / 86400000 + 1 > maxDays) return `Rentang tanggal maksimal ${maxDays} hari.`;
  return null;
}
