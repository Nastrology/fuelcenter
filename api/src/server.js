import express from "express";
import pg from "pg";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { fuelRouter, toLedgerInput, ledger } from "./fuel.js";
import { unitsRouter, glRoute, canEnterReceiving } from "./receiving.js";
import { appCfg } from "./appcfg.js";
import { reportRouter } from "./report_routes.js";
import { closingRouter } from "./closing.js";
import { recvDraftRouter } from "./recv_draft.js";
import { rpcRouter } from "./rpc.js";
import { presisiRouter, ttdVerifikasi } from "./presisi.js";
import { baRouter } from "./ba.js";
import { settingRouter } from "./setting.js";
import { reviewRouter } from "./review.js";
import { syncRouter } from "./sync.js";
import { chatRouter } from "./chat.js";
import { saranaRouter } from "./sarana.js";
import { flowmeterFtRouter } from "./flowmeter_ft.js";
import { stockBibRouter } from "./stock_bib.js";
import { voucherBibRouter } from "./voucher_bib.js";
import { cuacaRouter } from "./cuaca.js";
import { kelengkapanRouter } from "./kelengkapan.js";
import { slaHdRouter } from "./sla_hd.js";
import { ofaRouter } from "./ofa.js";
import { manpowerRouter } from "./manpower.js";
import { cleanlinessRouter } from "./cleanliness.js";
import { rekapDailyRouter } from "./rekap_daily.js";
import { ftPhotoRouter } from "./ftphoto.js";
import { trfPhotoRouter } from "./trfphoto.js";
import { ss6Login, ss6Allowed, ss6ValidateToken, ss6SiteUrl } from "./ss6auth.js";
import { dbviewRouter } from "./dbview.js";
import { clientIp, rangeError, blockReceivingMode } from "./util.js";
import { canonFt } from "./ftalias.js";
import { pageAssetHandler } from "./page_assets.js";
import { releaseStore } from "./filestore.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

pg.types.setTypeParser(1082, (v) => v);          // date -> "YYYY-MM-DD" string (no timezone shifts)
pg.types.setTypeParser(1700, (v) => parseFloat(v)); // numeric -> number

const {
  DATABASE_URL, JWT_SECRET, PORT = 3100,
} = process.env;
if (!DATABASE_URL || !JWT_SECRET) { console.error("DATABASE_URL and JWT_SECRET are required"); process.exit(1); }

// PG_POOL_MAX: 5 on the VPS; on Vercel every function instance has its own pool, so keep it small (Supabase transaction pooler, port 6543)
const pool = new pg.Pool({ connectionString: DATABASE_URL, max: Number(process.env.PG_POOL_MAX) || 5, ...(process.env.VERCEL ? { idleTimeoutMillis: 5000 } : {}) });
export const app = express();
export { pool };
app.disable("x-powered-by");
// ---- exposure hardening (the app is reachable from the internet through the Cloudflare tunnel) ----
// Real client address: see util.js clientIp (CF-Connecting-IP; X-Forwarded-For only from the /rpc adapter's own self-calls).
export { clientIp };
const FAIL_LIMIT = 30, FAIL_WINDOW = 10 * 60e3;       // failed logins per address per 10 min (office/NAT shared addresses stay far below this)
const failHits = new Map();
const recentFails = (ip, now = Date.now()) => { const a = (failHits.get(ip) || []).filter((t) => now - t < FAIL_WINDOW); if (a.length) failHits.set(ip, a); else failHits.delete(ip); return a; };
// an attempt is counted BEFORE the password check (parallel requests cannot all slip under the limit) and taken back on success
const noteLoginAttempt = (ip) => { const a = recentFails(ip), t = Date.now(); a.push(t); failHits.set(ip, a); if (failHits.size > 5000) for (const k of failHits.keys()) { recentFails(k); if (failHits.size <= 4000) break; } return t; };
const forgetLoginAttempt = (ip, t) => { const a = failHits.get(ip); if (!a) return; const i = a.lastIndexOf(t); if (i >= 0) a.splice(i, 1); if (!a.length) failHits.delete(ip); };

// ---- exchange rate limit (fase 1, M6): bucket TERPISAH dari login. Kegagalan exchange tidak pernah
// menyentuh recentFails/failHits login dan tidak pernah menyentuh lockout akun RESERVE_LOGIN.
// Per IP maks 30 kegagalan / 10 menit, per NRP maks 10 kegagalan / 10 menit; sukses menghapus hitungan per-NRP.
const EXCHANGE_FAIL_IP = 30, EXCHANGE_FAIL_NRP = 10, EXCHANGE_FAIL_WINDOW = 10 * 60e3;
const exchangeFails = new Map();
const exchHits = (key, now = Date.now()) => { const a = (exchangeFails.get(key) || []).filter((t) => now - t < EXCHANGE_FAIL_WINDOW); if (a.length) exchangeFails.set(key, a); else exchangeFails.delete(key); return a; };
const noteExchFail = (key) => { const a = exchHits(key), t = Date.now(); a.push(t); exchangeFails.set(key, a); if (exchangeFails.size > 5000) for (const k of exchangeFails.keys()) { exchHits(k); if (exchangeFails.size <= 4000) break; } return t; };
const forgetExchFail = (key, t) => { const a = exchangeFails.get(key); if (!a) return; const i = a.lastIndexOf(t); if (i >= 0) a.splice(i, 1); if (!a.length) exchangeFails.delete(key); };
const clearExchFails = (key) => exchangeFails.delete(key);

app.use((req, res, next) => {
  if (req.get("x-forwarded-proto") === "https") res.set("Strict-Transport-Security", "max-age=15552000");   // this host only, no includeSubDomains
  res.set({ "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" });
  next();
});
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

// ---------- auth ----------
const MAX_FAILS = 5, LOCK_MIN = 15;
const DUMMY_HASH = bcrypt.hashSync("dummy-timing-equalizer", 10);   // equalizes timing for unknown NRPs
const MODES = ["GENERAL", "TRANSFER", "RECEIVING"];
// FUELMAN accounts are in TRANSFER mode (transfer + flowmeter only), whatever the login asks for - except a fuelman the admin ticked
// (users.boleh_terima) who asks for RECEIVING: that session may only add new receivings (receiving.js). The flag is re-read on every
// request (auth), so un-ticking turns such a session back into TRANSFER at once.
export const effectiveMode = (u, requested) => (u.role === "FUELMAN" ? (u.boleh_terima === true && requested !== "TRANSFER" ? "RECEIVING" : "TRANSFER")
  : u.mode && u.mode !== "GENERAL" ? u.mode : MODES.includes(requested) ? requested : "GENERAL");
// tv = users.token_version: bumped on password change / admin reset / deactivation, which revokes every older token
const sign = (u, mode, ft, tv = u.token_version) => jwt.sign({ sub: u.id, nrp: u.nrp, role: u.role, mode, ft: ft || undefined, tv: tv || 0 }, JWT_SECRET, { expiresIn: "12h" });
const PW_CHANGE_PATHS = new Set(["/api/auth/change-password", "/api/me"]);   // reachable while a password change is pending

function auth(...roles) {
  return wrap(async (req, res, next) => {
    const h = req.get("authorization") || "";
    if (!h.startsWith("Bearer ")) return bad(res, "unauthorized", 401);
    let u;
    if (req._auth && req._auth.h === h) u = req._auth.u;   // already checked on this request (big-body routes authenticate before parsing)
    else {
      let p;
      try { p = jwt.verify(h.slice(7), JWT_SECRET); } catch { return bad(res, "unauthorized", 401); }
      const { rows } = await pool.query("SELECT id, nrp, nama, jabatan, role, mode, aktif, wajib_ganti_password, boleh_terima, token_version FROM users WHERE id=$1", [p.sub]);
      u = rows[0];
      if (!u || !u.aktif) return bad(res, "unauthorized", 401);   // role always re-read from DB
      if ((p.tv || 0) !== u.token_version) return bad(res, "unauthorized", 401);   // revoked (password changed/reset, account deactivated)
      const tv = u.token_version; delete u.token_version;
      Object.defineProperty(u, "token_version", { value: tv, enumerable: false });   // not part of /api/me
      u.mode = effectiveMode(u, p.mode);   // session mode from the signed token, never looser than the account mode
      u.ft = u.mode === "TRANSFER" && p.ft ? canonFt(p.ft) : null;   // the FT picked after login (Transfer mode only)
      req._auth = { h, u };
    }
    if (u.wajib_ganti_password && !PW_CHANGE_PATHS.has(String(req.originalUrl || "").split("?")[0])) return bad(res, "password change required", 403);
    // OPERATOR (Kelengkapan FT): server membatasi hanya form kelengkapan + sesi sendiri,
    // bukan cuma menu disembunyikan. RPC internal ikut jalur /api/... jadi ikut tertutup.
    if (String(u.role || "").toUpperCase() === "OPERATOR") {
      const pathOnly = String(req.originalUrl || "").split("?")[0];
      if (!(pathOnly.startsWith("/api/kelengkapan/") || PW_CHANGE_PATHS.has(pathOnly)))
        return bad(res, "Akun OPERATOR hanya untuk Kelengkapan FT.", 403);
    }
    if (roles.length && !roles.includes(u.role)) return bad(res, "forbidden", 403);
    req.user = u; next();
  });
}

// ---------- request bodies: small by default; large only where needed, and (except /rpc) only after authentication ----------
const BIG_ROUTES = [
  ["/api/presisi/upload", "20mb"], ["/api/presisi/upload/chunk", "20mb"],   // SS6/SAP rows (3000-row chunks)
  ["/api/presisi/hm/upload", "2mb"],                                         // HM snapshot rows (single POST)
  ["/api/presisi/master/upload", "2mb"],                                   // master unit rows (single POST, dry-run + save)
  ["/api/ft-photo/:id/:slot", "9mb"],                                         // 6 MB JPEG as base64
  ["/api/transfer-photo/:id", "9mb"],                                         // foto flowmeter akhir transfer (JPEG base64)
  ["/api/ba/docs", "6mb"], ["/api/ba/units", "2mb"], ["/api/ba/units/check", "2mb"], ["/api/ba/data", "2mb"],
  ["/api/fuel/:table", "2mb"],                                                // bulk save, up to 500 records
  ["/api/fuel/NONPO/:id/foto/:slot", "9mb"],
  ["/api/fuel/PENERIMAAN/:id/foto/:slot", "9mb"],
  ["/api/recv-draft/:id/foto/:slot", "9mb"],   // foto draft penerimaan (JPEG base64)
  ["/api/presisi/rkb", "2mb"],
  ["/api/presisi/bast/file", "9mb"],                                       // BAST bertanda tangan (PDF / foto 6 MB, base64)
  ["/api/kelengkapan/foto", "9mb"],
  ["/api/cleanliness/foto", "9mb"],
  ["/api/flowmeter-ft/simpan", "18mb"],
  ["/api/flowmeter-ft/edit/:id", "18mb"],
  ["/api/flowmeter-ft/input-web", "18mb"],
  ["/api/sla-hd/lokasi", "2mb"],                                     // upload lokasi HD per cluster (card Upload)                                   // Non-PO photos (JPEG base64, pola ft-photo)
];
for (const [p, limit] of BIG_ROUTES) app.post(p, auth(), express.json({ limit }));
// the /rpc adapter carries the token inside the body, so it cannot authenticate first: only the page calls that upload get a large limit
const RPC_BIG = Object.fromEntries(Object.entries({ apiUploadChunk: "20mb", apiBaDocSave: "6mb", apiFuelSave: "2mb", apiBaUnitsSave: "2mb", apiBaUnitsCheck: "2mb", apiBaData: "2mb", apiHmUpload: "2mb", apiMasterUpload: "2mb", apiRkbSave: "2mb" })
  .map(([fn, limit]) => [fn, express.json({ limit })]));
app.post("/rpc/:fn", (req, res, next) => (Object.prototype.hasOwnProperty.call(RPC_BIG, req.params.fn) ? RPC_BIG[req.params.fn](req, res, next) : next()));
const smallJson = express.json({ limit: "200kb" });
// /sync parses its own body (text, 8 MB with photos, key checked inside); everything else: 200 kB (already-parsed bodies are skipped)
app.use((req, res, next) => (req.path === "/sync" || req.path.startsWith("/sync/") ? next() : smallJson(req, res, next)));

app.get("/health", wrap(async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ ok: true });
}));

// Reserves one attempt atomically BEFORE the password check: the MAX_FAILS-th reservation already sets the lock, so parallel
// requests cannot get more than MAX_FAILS guesses per LOCK_MIN. An expired lock starts a fresh count. Locked / inactive / unknown -> no row.
const RESERVE_LOGIN = `
  UPDATE users SET
    failed_logins = (CASE WHEN locked_until IS NULL THEN failed_logins ELSE 0 END) + 1,
    locked_until = CASE WHEN (CASE WHEN locked_until IS NULL THEN failed_logins ELSE 0 END) + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE NULL END
  WHERE id = (SELECT id FROM users WHERE lower(nrp) = lower($1) ORDER BY (nrp = $1) DESC LIMIT 1) AND aktif AND (locked_until IS NULL OR locked_until <= now())
  RETURNING id, nrp, nama, jabatan, role, mode, password_hash, wajib_ganti_password, ss6_blocked, boleh_terima, token_version`;

app.post("/api/auth/login", wrap(async (req, res) => {
  const ip = clientIp(req);
  if (recentFails(ip).length >= FAIL_LIMIT) return bad(res, "too many failed attempts", 429);
  const { nrp: nrpRaw, password: passwordRaw } = req.body || {};
  if (typeof nrpRaw !== "string" || typeof passwordRaw !== "string") return bad(res, "nrp and password required");
  const nrp = nrpRaw.trim(), password = passwordRaw.trim();   // copy-paste / keyboard autocomplete often adds a trailing space
  // GL login sama seperti akun lain (2026-12-30): tidak ada lagi password khusus GL.
  // Jalur normal di bawah yang menentukan: hash lokal / SS6, akun nonaktif dan terkunci
  // ditolak (RESERVE_LOGIN). OPERATOR FT yang password-nya direset admin adalah keputusan
  // terpisah dan tetap lewat hash lokal itu; jangan tolak blanket di sini.
  const hit = noteLoginAttempt(ip);                        // same tick as the check above: no await in between
  const fail = () => bad(res, "invalid credentials", 401);  // locked accounts get the same answer (no enumeration); the attempt stays counted
  const u = (await pool.query(RESERVE_LOGIN, [nrp, MAX_FAILS, LOCK_MIN])).rows[0];
  if (!u) {
    // Locked / inactive accounts reserve no attempt. Only someone who already knows the correct password
    // learns which one it is; a wrong password keeps the generic answer (no enumeration).
    const c = (await pool.query("SELECT password_hash, aktif, locked_until FROM users WHERE lower(nrp) = lower($1) ORDER BY (nrp = $1) DESC LIMIT 1", [nrp])).rows[0];
    const known = await bcrypt.compare(password, c ? c.password_hash : DUMMY_HASH);
    if (c && known && !c.aktif) return bad(res, "account inactive", 403);
    if (c && known && c.locked_until && new Date(c.locked_until) > new Date()) return bad(res, "account temporarily locked", 423);
    return fail();
  }
  let via = "local", ok = await bcrypt.compare(password, u.password_hash);
  // same NRP + password as the field app: ask the SS6 server; on success keep a local copy (works when SS6 is down).
  // A refused (false) or unreachable (null) SS6 answer is still just this one counted attempt.
  if (!ok && ss6Allowed(u, password) && (await ss6Login(u.nrp, password)) === true) {
    await pool.query("UPDATE users SET password_hash=$2, wajib_ganti_password=false WHERE id=$1", [u.id, await bcrypt.hash(password, 10)]);
    u.wajib_ganti_password = false; via = "SS6"; ok = true;
  }
  if (!ok) return fail();
  await pool.query("UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1", [u.id]);
  failHits.delete(ip);   // shared office/NAT address: one good login clears the bucket for everyone behind it
  await pool.query("INSERT INTO audit_log (user_id, aksi, data) VALUES ($1,'login',$2)", [u.id, via === "SS6" ? { via: "SS6" } : null]);
  const mode = effectiveMode(u, String(req.body.mode || "GENERAL").toUpperCase());
  // terima = this session may enter receivings (the /terima page uses it to explain a refusal)
  res.json({ token: sign(u, mode), user: { nrp: u.nrp, nama: u.nama, jabatan: u.jabatan, role: u.role, mode, boleh_terima: u.boleh_terima, terima: canEnterReceiving({ ...u, mode }) },
             wajib_ganti_password: u.wajib_ganti_password });
}));

// Field-app login fallback (FUEL app): the app first asks the SS6 server (/home/login), which knows
// nothing about passwords an admin sets in PENGGUNA. When SS6 refuses, the patched app calls this with
// the same NRP + password; it checks ONLY the FuelCenter password (users.password_hash, the field the
// PENGGUNA Edit/Reset writes) for an active FUELMAN/GL account. Same lockout reservation as web login.
// Returns a FuelCenter JWT + profile for the app session; there is no SS6 token, so SS6 refuel submit
// still needs the SS6 password, while transfer/FM sync and penerimaan run on this session.
app.post("/api/auth/field-login", wrap(async (req, res) => {
  const ip = clientIp(req);
  if (recentFails(ip).length >= FAIL_LIMIT) return bad(res, "too many failed attempts", 429);
  const { nrp: nrpRaw, password: passwordRaw, ft: ftRaw } = req.body || {};
  if (typeof nrpRaw !== "string" || typeof passwordRaw !== "string" || typeof ftRaw !== "string" || !ftRaw.trim())
    return bad(res, "nrp, password and ft required");
  const nrp = nrpRaw.trim(), password = passwordRaw.trim(), ft = ftRaw.trim().toUpperCase();
  const hit = noteLoginAttempt(ip);
  const fail = () => bad(res, "NRP dan password tidak cocok", 401);
  const u = (await pool.query(RESERVE_LOGIN, [nrp, MAX_FAILS, LOCK_MIN])).rows[0];
  if (!u) { await bcrypt.compare(password, DUMMY_HASH); return fail(); }
  const ok = await bcrypt.compare(password, u.password_hash);
  if (!ok || !["FUELMAN", "GL"].includes(u.role)) return fail();
  await pool.query("UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1", [u.id]);
  failHits.delete(ip);
  await pool.query("INSERT INTO audit_log (user_id, aksi, data) VALUES ($1,'login',$2)", [u.id, { via: "FIELD-APP" }]);
  const mode = effectiveMode(u, "RECEIVING");
  res.json({ token: sign(u, mode, ft), user: { nrp: u.nrp, nama: u.nama, jabatan: u.jabatan, role: u.role, mode, boleh_terima: u.boleh_terima, terima: canEnterReceiving({ ...u, mode }) },
    profile: { nrp: u.nrp, nama: u.nama, ft }, wajib_ganti_password: !!u.wajib_ganti_password });
}));

// Exchange an SS6 token for a FuelCenter JWT, without asking for NRP + password again (fase 1, §3.1).
// The SS6 token is validated server-to-server and is NEVER logged or stored. Generic 401 for every
// failure (bad token, SS6 unreachable, NRP unknown in FuelCenter) so nothing is enumerable.
// Mode: RECEIVING only for a ticked FUELMAN (effectiveMode); SCM/GL are explicitly set to GENERAL
// (exchange never calls effectiveMode(u, "RECEIVING") for them). The mode alone does not gate saving:
// applyReceiving (fase 2) requires fieldReceiver — see T6. No "ADMIN" branch: no user has role ADMIN.
app.post("/api/auth/exchange", wrap(async (req, res) => {
  const ip = clientIp(req);
  const { ss6Token, siteId } = req.body || {};
  if (typeof ss6Token !== "string" || !ss6Token || typeof siteId !== "string" || !siteId.trim()) return bad(res, "ss6Token and siteId required");
  const site = siteId.trim().toUpperCase();
  if (site !== "BIB") return bad(res, "site belum didukung");   // fase 1: BIB only (Q7); other mapped sites need explicit enabling
  if (exchHits("ip:" + ip).length >= EXCHANGE_FAIL_IP) return bad(res, "too many failed attempts", 429);
  const hit = noteExchFail("ip:" + ip);                        // counted before the SS6 call; taken back on success
  const fail = () => bad(res, "token SS6 tidak valid", 401);   // same answer for every failure (no enumeration)
  const v = await ss6ValidateToken(ss6Token, { url: ss6SiteUrl(site) });
  if (v === null || v === false) { console.error("exchange validate failed:", v === null ? "ss6-unavailable" : "ss6-refused"); return fail(); }
  if (exchHits("nrp:" + v.nrp).length >= EXCHANGE_FAIL_NRP) return bad(res, "too many failed attempts", 429);
  const { rows } = await pool.query("SELECT id, nrp, nama, jabatan, role, mode, aktif, wajib_ganti_password, boleh_terima, token_version FROM users WHERE nrp=$1 AND aktif AND (locked_until IS NULL OR locked_until <= now())", [v.nrp]);
  const u = rows[0];
  if (!u) { noteExchFail("nrp:" + v.nrp); return fail(); }
  const mode = u.role === "FUELMAN" ? effectiveMode(u, "RECEIVING") : "GENERAL";
  forgetExchFail("ip:" + ip, hit);
  clearExchFails("nrp:" + v.nrp);
  await pool.query("INSERT INTO audit_log (user_id, aksi, data) VALUES ($1,'login',$2)", [u.id, { via: "SS6-TOKEN" }]);
  res.json({ token: sign(u, mode), user: { nrp: u.nrp, nama: u.nama, jabatan: u.jabatan, role: u.role, mode, boleh_terima: u.boleh_terima, terima: canEnterReceiving({ ...u, mode }), tahanPenerimaan: (await appCfg(pool)).tahanPenerimaan } });
}));

app.post("/api/auth/change-password", auth(), wrap(async (req, res) => {
  const { password_lama: lamaRaw, password_baru: baruRaw } = req.body || {};
  if (typeof lamaRaw !== "string" || typeof baruRaw !== "string") return bad(res, "password_lama and password_baru required");
  const password_lama = lamaRaw.trim(), password_baru = baruRaw.trim();
  if (password_baru.length < 8) return bad(res, "new password must be at least 8 characters");
  const { rows } = await pool.query("SELECT password_hash, nrp FROM users WHERE id=$1", [req.user.id]);
  if (!(await bcrypt.compare(password_lama, rows[0].password_hash))) return bad(res, "invalid credentials", 401);
  if (password_baru === rows[0].nrp || password_baru === password_lama) return bad(res, "choose a different password");
  // every other session of this account ends; this one continues with the new token (the page must store it)
  const tv = (await pool.query("UPDATE users SET password_hash=$2, wajib_ganti_password=false, ss6_blocked=false, failed_logins=0, locked_until=NULL, token_version=token_version+1 WHERE id=$1 RETURNING token_version",
    [req.user.id, await bcrypt.hash(password_baru, 10)])).rows[0].token_version;
  failHits.delete(clientIp(req));   // identity proven with the old password: the shared-address bucket starts fresh too
  await pool.query("INSERT INTO audit_log (user_id, aksi) VALUES ($1,'change_password')", [req.user.id]);
  res.json({ ok: true, token: sign(req.user, req.user.mode, req.user.ft, tv) });
}));

app.get("/api/me", auth(), (req, res) => res.json({ ...req.user, terima: canEnterReceiving(req.user) }));

// Transfer-mode logins pick the FT they are working with (like the field app's login); it travels in the token
app.post("/api/auth/ft", auth(), wrap(async (req, res) => {
  if (req.user.mode !== "TRANSFER") return bad(res, "Pilihan FT hanya untuk Mode Transfer.");
  const ft = canonFt((req.body || {}).ft || "");
  const s = (await pool.query("SELECT kode FROM storages WHERE kode=$1 AND jenis <> 'MAINTANK' AND aktif", [ft])).rows[0];
  if (!s) return bad(res, `FT "${ft}" tidak ada atau tidak aktif.`);
  await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'pilih_ft','storages',$2,$3)", [req.user.id, s.kode, { ft: s.kode, sebelumnya: req.user.ft }]);
  res.json({ token: sign(req.user, "TRANSFER", s.kode), ft: s.kode });
}));

// ---------- presisi upload (rows are parsed in the browser, sent as JSON) ----------
const num = (v) => (v === null || v === undefined || v === "" ? null : Number(String(v).replace(",", ".")));
const dateOnly = (v) => {
  if (!v) return null; const t = String(v).trim();
  let m = t.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
const txt = (v) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim());
const CHUNK = 1000;

async function insertChunks(client, sql, cols, rows) {
  let inserted = 0, updated = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK);
    const params = [], tuples = part.map((r, ri) =>
      "(" + cols.map((_, ci) => { params.push(r[ci]); return `$${ri * cols.length + ci + 1}`; }).join(",") + ")");
    const { rows: out } = await client.query(sql.replace("%VALUES%", tuples.join(",")) + " RETURNING (xmax = 0) AS ins", params);
    for (const o of out) o.ins ? inserted++ : updated++;
  }
  return { inserted, updated };
}

app.post("/api/presisi/upload", auth("ADMIN", "GL", "SCM"), wrap(async (req, res) => {
  if (req.user.mode !== "GENERAL") return bad(res, "Login dengan Mode General untuk melakukan ini.", 403);   // same rule as presisi.js admin routes
  const { jenis, nama_file, rows } = req.body || {};
  if (!["SS6", "SAP"].includes(jenis) || !Array.isArray(rows) || !rows.length) return bad(res, "jenis (SS6|SAP) and non-empty rows required");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [b] } = await client.query(
      "INSERT INTO upload_batches (jenis, nama_file, user_id) VALUES ($1,$2,$3) RETURNING id", [jenis, txt(nama_file), req.user.id]);
    let valid = [], invalid = 0, cols, sql;
    if (jenis === "SS6") {
      cols = ["transaction_id","unit_raw","material","tanggal","shift","jam","volume","hm","gas_station","lokasi","fuelman","input_by","batch_id"];
      const seen = new Map();
      for (const r of rows) {
        const row = [txt(r.transaction_id), txt(r.unit), txt(r.material), dateOnly(r.date), num(r.shift), txt(r.time),
                     num(r.vol), num(r.hm), txt(r.gas_station), txt(r.location), txt(r.fuelman), txt(r.input_by), b.id];
        if (!row[0] || !row[1] || !row[3] || row[6] === null || Number.isNaN(row[6]) || !row[8]) { invalid++; continue; }
        seen.set(row[0], row);
      }
      valid = [...seen.values()];
      sql = `INSERT INTO ss6_transactions (${cols.join(",")}) VALUES %VALUES%
             ON CONFLICT (transaction_id) DO UPDATE SET unit_raw=EXCLUDED.unit_raw, volume=EXCLUDED.volume, hm=EXCLUDED.hm,
               gas_station=EXCLUDED.gas_station, batch_id=EXCLUDED.batch_id`;
    } else {
      cols = ["material_document","doc_item","material","plant","sloc","mvt_type","posting_date","qty","uom","amount","text","unit_raw","batch_id"];
      const seen = new Map();
      for (const r of rows) {
        const t = txt(r.text);
        const row = [txt(r.material_document), txt(r.doc_item), txt(r.material), txt(r.plant), txt(r.sloc), txt(r.mvt_type),
                     dateOnly(r.posting_date), num(r.qty), txt(r.uom), num(r.amount), t, txt(r.unit) || (t ? t.split(".")[0] : null), b.id];
        if (!row[0] || !row[1] || !row[6] || row[7] === null || Number.isNaN(row[7])) { invalid++; continue; }
        seen.set(row[0] + "|" + row[1], row);
      }
      valid = [...seen.values()];
      sql = `INSERT INTO sap_movements (${cols.join(",")}) VALUES %VALUES%
             ON CONFLICT (material_document, doc_item) DO UPDATE SET qty=EXCLUDED.qty, amount=EXCLUDED.amount,
               unit_raw=EXCLUDED.unit_raw, batch_id=EXCLUDED.batch_id`;
    }
    const { inserted, updated } = await insertChunks(client, sql, cols, valid);
    // resolve unit_id from aliases for this batch
    const tbl = jenis === "SS6" ? "ss6_transactions" : "sap_movements";
    await client.query(
      `UPDATE ${tbl} t SET unit_id = a.unit_id FROM unit_aliases a WHERE t.batch_id=$1 AND a.alias = t.unit_raw`, [b.id]);
    await client.query("UPDATE upload_batches SET jumlah_baris=$2, baru=$3, diperbarui=$4 WHERE id=$1", [b.id, rows.length, inserted, updated]);
    await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'upload',$2,$3,$4)",
      [req.user.id, tbl, b.id, { rows: rows.length, inserted, updated, invalid }]);
    await client.query("COMMIT");
    res.json({ batch_id: b.id, rows: rows.length, baru: inserted, diperbarui: updated, dilewati: invalid + (rows.length - invalid - valid.length) });
  } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
}));

// ---------- reports ----------
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
app.get("/api/reports/harian", auth(), wrap(async (req, res) => {
  if (blockReceivingMode(req, res)) return;
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) return bad(res, "from and to (YYYY-MM-DD) required");
  const { rows } = await pool.query(
    `WITH s AS (SELECT tanggal d, count(*) trx, sum(volume) liter FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND tanggal BETWEEN $1 AND $2 GROUP BY 1),
          p AS (SELECT posting_date d,
                  -sum(qty) FILTER (WHERE unit_id IS NOT NULL) non_maintank,
                  -sum(qty) FILTER (WHERE unit_id IS NULL) maintank
                FROM sap_movements WHERE posting_date BETWEEN $1 AND $2 GROUP BY 1)
     SELECT to_char(COALESCE(s.d, p.d),'YYYY-MM-DD') tanggal, s.trx::int trx_ss6, s.liter::float ss6_semua,
            p.non_maintank::float sap_non_maintank, p.maintank::float sap_maintank,
            (s.liter - p.non_maintank)::float gap
     FROM s FULL JOIN p ON s.d = p.d ORDER BY 1`, [from, to]);
  res.json({ rows });
}));

// GENERAL mode only (same helper as report_routes.js generalOnly): the only caller of
// /api/reports/belum-terdaftar is the SLA page, which is GENERAL-only.
const generalOnly = (req, res) => { if (req.user.mode !== "GENERAL") { res.status(403).json({ error: "Menu ini hanya untuk Mode General." }); return false; } return true; };
app.get("/api/reports/belum-terdaftar", auth(), wrap(async (req, res) => {
  if (!generalOnly(req, res)) return;
  const { from, to } = req.query;
  const hasRange = isDate(from) && isDate(to) && to >= from;
  const params = hasRange ? [from, to] : [];
  const ss6Where = hasRange ? "WHERE unit_id IS NULL AND tanggal BETWEEN $1 AND $2" : "WHERE unit_id IS NULL";
  const sapWhere = hasRange ? "WHERE unit_id IS NULL AND doc_date BETWEEN $1 AND $2" : "WHERE unit_id IS NULL";
  const { rows } = await pool.query(
    `SELECT 'SS6' sumber, unit_raw kode, count(*)::int trx, sum(volume)::float liter FROM ss6_transactions ${ss6Where} AND coalesce(volume,0) <> 0 GROUP BY unit_raw
     UNION ALL
     SELECT 'SAP', unit_raw, count(*)::int, (-sum(qty))::float FROM sap_movements ${sapWhere} GROUP BY unit_raw
     ORDER BY liter DESC NULLS LAST LIMIT 500`, params);
  res.json({ rows });
}));

// ---------- field app (Fuel SS6) sync: POST /sync, same protocol as its old Apps Script ----------
app.use("/sync", syncRouter({ pool }));

// ---------- fuel input tables + stock ledger ----------
app.use("/api/fuel", fuelRouter({ pool, auth, wrap }));
app.use("/api/reports", reportRouter({ pool, auth, wrap }));
app.use("/api/closing", closingRouter({ pool, auth, wrap }));
app.use("/api/recv-draft", recvDraftRouter({ pool, auth, wrap }));
app.use("/api/presisi", presisiRouter({ pool, auth, wrap }));
app.use("/api/ba", baRouter({ pool, auth, wrap }));
app.use("/api/setting", settingRouter({ pool, auth, wrap }));
app.use("/api/review", reviewRouter({ pool, auth, wrap }));
app.use("/api/ft-photo", ftPhotoRouter({ pool, auth, wrap }));
app.use("/api/transfer-photo", trfPhotoRouter({ pool, auth, wrap }));
app.use("/api/dbview", dbviewRouter({ pool, auth, wrap }));
app.use("/api/chat", chatRouter({ pool, auth, wrap }));
app.use("/api/kelengkapan", kelengkapanRouter({ pool, auth, wrap }));
app.use("/api/sla-hd", slaHdRouter({ pool, auth, wrap }));
app.use("/api/ofa", ofaRouter({ auth, wrap }));
app.use("/api/manpower", manpowerRouter({ pool, auth, wrap }));
app.use("/api/cleanliness", cleanlinessRouter({ pool, auth, wrap }));
app.use("/api/rekap-daily", rekapDailyRouter({ pool, auth, wrap }));
app.use("/api/sarana", saranaRouter({ pool, auth, wrap }));
app.use("/api/stock-bib", stockBibRouter({ pool, auth, wrap }));
app.use("/api/voucher-bib", voucherBibRouter({ pool, auth, wrap }));
app.use("/api/flowmeter-ft", flowmeterFtRouter({ pool, auth, wrap }));
app.use("/api/cuaca", cuacaRouter({ auth, wrap }));
app.use("/api/units", unitsRouter({ pool, auth, wrap }));
app.get("/api/gl", ...glRoute({ pool, auth, wrap }));

app.get("/api/reports/ledger", auth(), wrap(async (req, res) => {
  if (blockReceivingMode(req, res)) return;
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) return bad(res, "from and to (YYYY-MM-DD) required");
  if (rangeError(from, to)) return bad(res, rangeError(from, to));
  if (from > to || (new Date(to) - new Date(from)) / 86400000 > 62) return bad(res, "range must be 0-62 days");
  const D = await toLedgerInput(pool).catch((e) => {
    if (e && (e.code === "42P01" || e.code === "42703" || e.code === "42501")) return { trf: [], pen: [], ft: [], snd: [], lok: [], awal: [], sto: [] };
    throw e;
  });
  res.json({ ledger: ledger(D, from, to) });
}));

// ---------- web front-end (shell index.html + css/ js/ img/ assets) ----------
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
// The page is one file with inline scripts/handlers, so it needs 'unsafe-inline'; everything else stays locked to this origin.
const PAGE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-src blob:; object-src blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const sendPage = (file) => (_req, res) => { res.set({ "Content-Security-Policy": PAGE_CSP, "Cache-Control": "no-cache" }); res.sendFile(path.join(PUBLIC, file), (e) => { if (e && !res.headersSent) res.status(404).end(); }); };
app.get("/verifikasi/:token", wrap(async (req, res) => {
  res.set({ "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; img-src 'self'", "Cache-Control": "no-store" })
    .type("html").send(await ttdVerifikasi(pool, req.params.token));
}));
app.get(["/", "/index.html"], sendPage("index.html"));
// split assets: one level, plain names only, same CSP/cache headers as the page (page_assets.js)
const pageAsset = pageAssetHandler(PUBLIC, { "Content-Security-Policy": PAGE_CSP, "Cache-Control": "no-cache" });
app.get("/css/:file", pageAsset("css"));
app.get("/js/:file", pageAsset("js"));
app.get("/img/:file", pageAsset("img"));
app.get("/fc-adapter.js", sendPage("fc-adapter.js"));
app.get("/fc-admin.js", sendPage("fc-admin.js"));
app.get("/fc-adminmenu.js", sendPage("fc-adminmenu.js"));
app.get("/fc-ftphoto.js", sendPage("fc-ftphoto.js"));
app.get("/fc-recv.js", sendPage("fc-recv.js"));
app.get("/fc-chat.js", sendPage("fc-chat.js"));
app.get("/fc-kelengkapan.js", sendPage("fc-kelengkapan.js"));
app.get("/fc-slahd.js", sendPage("fc-slahd.js"));
app.get("/fc-discrepancy.js", sendPage("fc-discrepancy.js"));
app.get("/fc-rekapdaily.js", sendPage("fc-rekapdaily.js"));
app.get("/fc-ny27.js", sendPage("fc-ny27.js"));   // tema tahun baru, boleh dihapus setelah 2 Jan 2027
app.get("/fc-ofa.js", sendPage("fc-ofa.js"));
app.get("/fc-sarana.js", sendPage("fc-sarana.js"));
app.get("/fc-stockbib.js", sendPage("fc-stockbib.js"));
app.get("/fc-backcharge.js", sendPage("fc-backcharge.js"));
app.get("/fc-she22b.js", sendPage("fc-she22b.js"));
app.get("/fc-stockrencana.js", sendPage("fc-stockrencana.js"));
app.get("/fc-stockopname.js", sendPage("fc-stockopname.js"));
app.get("/fc-flowmeter.js", sendPage("fc-flowmeter.js"));
app.get(["/flowmeter-ft","/flowmeter-ft/"], sendPage("flowmeter.html"));
app.get("/fc-manpower.js", sendPage("fc-manpower.js"));
app.get("/fc-intank.js", sendPage("fc-intank.js"));
// the field app's PENERIMAAN button (APK/web 9.4.3) opens https://<host>/terima: there is ONE receiving input (the main page), /terima only
// forwards to it ("/?terima=1": login offers Receiving mode, then lands on the receiving page)
app.get(["/terima", "/terima/"], sendPage("terima.html"));
app.get("/vendor/xlsx.full.min.js", sendPage("vendor/xlsx.full.min.js"));
// field-app update check (APK 9.4.2+): { version, url, notes } written by tools/build_fuelapk.sh (VPS: /data/app-version.json)
// or tools/publish_apk_supabase.sh (Vercel: app-version.json in the Supabase Storage bucket)
const releases = releaseStore();
// APK 9.11 (chat tampilan baru): semua HP di bawah 9.11 dikasih pesan + link update oleh
// update checker bawaan APK, asal file-nya sudah ada di folder unduh. Manifest di bawah hanya
// diumumkan kalau file itu benar-benar bisa diunduh (dicek HEAD, cache 5 menit), jadi tidak
// ada prompt yang link-nya 404. Sekali file fuel-v9.11-fuelcenter.apk ditaruh di folder unduh
// (dl.../fuel-web/), prompt aktif sendiri tanpa deploy lagi. Manifest tersimpan yang lebih
// baru dari 9.11 tetap menang.
const APK_911 = { version: "9.11", url: "https://dl.fuelppabib.web.id/fuel-web/fuel-v9.11-fuelcenter.apk",
  notes: "Chat tampilan baru. Update biar semua sama 9.11." };
const apkNewer = (a, b) => { a = String(a).split(".").map(Number); b = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const x = a[i] || 0, y = b[i] || 0; if (x !== y) return x > y; } return false; };
let apk911Probe = { at: 0, ok: false };
async function apk911Ready() {
  if (Date.now() - apk911Probe.at < 300000) return apk911Probe.ok;
  let ok = false;
  try { const r = await fetch(APK_911.url, { method: "HEAD", signal: AbortSignal.timeout(5000) });
    // SPA fallback menjawab 200 text/html untuk .apk yang tidak ada: wajib cek tipe + ukuran
    ok = r.ok && !String(r.headers.get("content-type") || "").includes("text/html")
      && Number(r.headers.get("content-length") || 0) > 1000000; } catch { ok = false; }
  apk911Probe = { at: Date.now(), ok };
  return ok;
}
// Force update (2026-12-30, nanas): manifest yang sama untuk semua HP lama, tapi host unduh
// disesuaikan kohortnya. APK 9.4.4 hanya menerima URL dl.nastrology.my.id, 9.4.5-9.4.7 hanya
// dl.fuelppabib.web.id, 9.4.8+ dua-duanya; satu URL tetap membuat kohort lain diam-diam menolak
// popup. 9.4.4 juga satu-satunya yang membaca manifest dari fuel.nastrology.my.id, jadi host
// permintaan menentukan host unduh. force/minVersion untuk klien baru; klien lama mengabaikannya
// dan hanya membaca version/url/notes (popup UPDATE, tombol Nanti tetap ada di APK lama).
const apkManifestFor = (req, m) => {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || req.hostname || "").toLowerCase();
  const dl = host.includes("nastrology.my.id") ? "dl.nastrology.my.id" : "dl.fuelppabib.web.id";
  const url = String(m.url || "").replace(
    /^https:\/\/(dl\.fuelppabib\.web\.id|dl\.nastrology\.my\.id)(\/fuel-web\/[A-Za-z0-9._-]+\.apk)$/,
    `https://${dl}$2`);
  // OTA-capable phones (>= minVersion, 9.15+) must NOT get the full-APK popup:
  // the APK updater triggers on version alone, so announce minVersion as version.
  // Only older phones see it and download the full APK; 9.15+ get bundle RELOAD.
  const minV = m.minVersion || m.version;
  return { ...m, url, version: minV, apkVersion: m.version, force: true, minVersion: minV,
    notes: `WAJIB UPDATE. HP di bawah ${minV} pasang APK ${m.version}. HP ${minV} ke atas cukup RELOAD update OTA, tanpa download APK. ` + String(m.notes || "") };
};
app.get("/app/version.json", wrap(async (req, res) => {
  res.set({ "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'" }).type("application/json");
  let stored = null;
  try { const buf = await releases.get("app-version.json"); if (buf) stored = JSON.parse(buf.toString("utf8")); } catch { stored = null; }
  if ((!stored || apkNewer(APK_911.version, stored.version || "0")) && await apk911Ready()) return res.json(apkManifestFor(req, APK_911));
  if (stored) return res.json(apkManifestFor(req, stored));
  return res.status(404).json({ error: "belum ada rilis" });
}));
// APK download when releases live in Supabase Storage (private bucket): a short-lived link, so the file never passes through
// the function (Vercel caps a response at 4.5 MB). Only names the publish script makes; on the VPS the web server serves the APK.
// OTA JS bundle for the field app (APK 9.9+ with tools/fuel_ota_loader.js): manifest + bundle file written by
// tools/publish_fuelbundle.py (data/app-bundle.json + data/bundle/<name>). Phones RELOAD the new bundle, no reinstall;
// /app/version.json above stays the install-a-new-APK prompt for native changes.
app.get("/app/bundle.json", (_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'" }).type("application/json");
  releases.send(res, "app-bundle.json", () => res.status(404).json({ error: "belum ada bundle" }), next);
});
const BUNDLE_NAME = /^fuel-bundle-v\d+(?:\.\d+){1,3}-[a-z0-9]{4,32}\.js$/;
app.get("/app/bundle/:name", (req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'" }).type("application/javascript");
  if (!BUNDLE_NAME.test(req.params.name)) return bad(res, "tidak ada", 404);
  releases.send(res, `bundle/${req.params.name}`, () => res.status(404).json({ error: "tidak ada" }), next);
});
const APK_NAME = /^fuel-v\d+(?:\.\d+){1,3}-[a-z0-9]{4,32}\.apk$/;
app.get("/app/download/:name", wrap(async (req, res) => {
  res.set({ "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'" });
  if (!APK_NAME.test(req.params.name)) return bad(res, "tidak ada", 404);
  const url = await releases.signedUrl(`apk/${req.params.name}`, 600);
  if (!url) return bad(res, "tidak ada", 404);
  res.redirect(302, url);
}));
// spreadsheet-style read-only database viewer (separate link): https://<host>/data
app.get(["/data", "/data/"], sendPage("db.html"));
app.get("/vendor/tabulator.min.js", sendPage("vendor/tabulator.min.js"));
app.get("/vendor/tabulator_simple.min.css", sendPage("vendor/tabulator_simple.min.css"));
app.use("/rpc", rpcRouter());

app.use((err, _req, res, _next) => {
  if (err.type === "entity.too.large") return bad(res, "payload too large", 413);
  if (err.type === "entity.parse.failed") return bad(res, "invalid JSON");
  console.error(err);
  res.status(500).json({ error: "internal error" });
});
