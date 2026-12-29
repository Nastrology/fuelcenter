// Setting Manpower tahap 1 (read-only): browser -> server FuelCenter -> Apps Script.
// Secret hanya di env server, dikirim di isi POST, tidak pernah ke browser/repo.
// Nomor HP tidak ikut payload daftar; reveal per klik lewat endpoint terpisah + audit.
import express from "express";

export const MANPOWER_ROLES = ["ADMIN", "SCM", "GL"];
export const manpowerAllowed = (u) =>
  !!u && MANPOWER_ROLES.includes(String(u.role || "").toUpperCase()) && u.mode === "GENERAL";

const CACHE_MS = 5 * 60e3;
const FORCE_GAP_MS = 30e3;
const cache = new Map(); // key -> {at, data}  (tanpa nomor HP)
const lastForce = new Map();

export const manpowerCfg = (env = process.env) => ({
  url: String(env.MANPOWER_SCRIPT_URL || "").trim(),
  secret: String(env.MANPOWER_SCRIPT_SECRET || "").trim(),
});
export const manpowerEnabled = (cfg) =>
  /^https:\/\/script\.google\.com\//.test(cfg.url) && cfg.secret.length >= 16;

// Jaring pengaman: nomor HP yang tidak sengaja ada di sel sheet tidak diteruskan ke browser.
export function scrubPhones(v) {
  if (typeof v === "string")
    return v.replace(/(\+?62[\s.-]?|0)8\d[\d\s.-]{7,}\d/g, "•••");
  if (Array.isArray(v)) return v.map(scrubPhones);
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = scrubPhones(x);
    return o;
  }
  return v;
}

/** Panggil Apps Script. Cek isi balasan ok:true (Apps Script bisa balas HTTP 200 walau gagal). */
export async function callManpowerScript(cfg, action, payload = {}, fetchFn = fetch) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) { // retry 1 kali, aksi baca saja
    try {
      const r = await fetchFn(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: cfg.secret, action, ...payload }),
        signal: AbortSignal.timeout(15000),
        redirect: "follow",
      });
      const j = await r.json().catch(() => null);
      if (!j || j.ok !== true) throw new Error((j && j.error) || "Apps Script menolak permintaan.");
      return j.data;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("Apps Script tidak menjawab.");
}

export function manpowerRouter({ pool, auth, wrap, env = process.env, fetchFn = fetch, now = Date.now }) {
  const r = express.Router();
  const guard = [auth(...MANPOWER_ROLES), (req, res, next) =>
    req.user.mode === "GENERAL" ? next()
      : res.status(403).json({ error: "Setting Manpower hanya untuk ADMIN/SCM/GL Mode General." })];
  const cfgOr503 = (res) => {
    const cfg = manpowerCfg(env);
    if (!manpowerEnabled(cfg)) {
      res.status(503).json({ error: "Setting Manpower belum diaktifkan di server (env kosong)." });
      return null;
    }
    return cfg;
  };
  const noStore = (res) => res.set("Cache-Control", "no-store");

  r.get("/views", ...guard, wrap(async (req, res) => {
    noStore(res);
    const cfg = cfgOr503(res); if (!cfg) return;
    const hit = cache.get("__views");
    if (hit && now() - hit.at < CACHE_MS) return res.json({ ...hit.data, cached: true });
    try {
      const data = scrubPhones(await callManpowerScript(cfg, "views", {}, fetchFn));
      const out = { views: Array.isArray(data) ? data : data.views || [], fetchedAt: new Date(now()).toISOString() };
      cache.set("__views", { at: now(), data: out });
      res.json(out);
    } catch (e) {
      if (hit) return res.json({ ...hit.data, stale: true });
      res.status(502).json({ error: "Gagal mengambil daftar Setting Manpower dari spreadsheet." });
    }
  }));

  r.get("/view/:key", ...guard, wrap(async (req, res) => {
    noStore(res);
    const cfg = cfgOr503(res); if (!cfg) return;
    const key = String(req.params.key || "").slice(0, 80);
    if (!/^[a-z0-9-]+$/.test(key)) return res.status(400).json({ error: "Tab tidak valid." });
    const force = req.query.refresh === "1" && now() - (lastForce.get(key) || 0) >= FORCE_GAP_MS;
    if (req.query.refresh === "1" && force) lastForce.set(key, now());
    const hit = cache.get(key);
    if (!force && hit && now() - hit.at < CACHE_MS) return res.json({ ...hit.data, cached: true });
    try {
      const data = scrubPhones(await callManpowerScript(cfg, "view", { key }, fetchFn));
      const out = { view: data, fetchedAt: new Date(now()).toISOString() };
      cache.set(key, { at: now(), data: out });
      res.json(out);
    } catch (e) {
      if (hit) return res.json({ ...hit.data, stale: true });
      res.status(502).json({ error: "Gagal mengambil data Setting Manpower dari spreadsheet." });
    }
  }));

  // Reveal nomor HP satu orang per klik. Audit dulu sebelum nomor keluar;
  // audit gagal = nomor tidak tampil. Nomor tidak masuk cache/log.
  r.post("/contact", ...guard, wrap(async (req, res) => {
    noStore(res);
    const cfg = cfgOr503(res); if (!cfg) return;
    const name = String((req.body || {}).name || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (name.length < 3) return res.status(400).json({ error: "Nama tidak valid." });
    let contacts;
    try {
      contacts = await callManpowerScript(cfg, "contact", { name }, fetchFn);
    } catch (e) {
      return res.status(502).json({ error: "Gagal mengambil kontak dari spreadsheet." });
    }
    contacts = (Array.isArray(contacts) ? contacts : []).slice(0, 5)
      .map((c) => ({ n: String(c.n || ""), p: String(c.p || ""), hp: String(c.hp || "") }))
      .filter((c) => c.n && c.hp);
    if (!contacts.length) return res.json({ contacts: [] });
    try {
      await pool.query(
        "INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'manpower_reveal_hp','setting_manpower',$2,$3)",
        [req.user.id, name.toUpperCase(), { nama: contacts.map((c) => c.n) }]);
    } catch (e) {
      return res.status(500).json({ error: "Audit gagal, nomor tidak ditampilkan." });
    }
    res.json({ contacts });
  }));

  return r;
}
