// Where photos and release files are kept.
// - local (VPS, default): files on disk under a root folder (PHOTO_DIR for photos, its parent for app-version.json).
// - supabase (Vercel, no disk that lasts): objects in one private Supabase Storage bucket, used when SUPABASE_URL and
//   SUPABASE_SERVICE_ROLE_KEY are set. Photos go under "photos/<rel>", release files at the bucket root.
// The path kept in the database is the same in both: relative to the photo root ("ft/2026/12/<id>-awal.jpg").
import path from "node:path";
import fsp from "node:fs/promises";

const PHOTO_DIR = () => process.env.PHOTO_DIR || "/data/photos";
const exists = () => Object.assign(new Error("file already exists"), { code: "EEXIST" });

/** A relative path that stays inside its root: no "..", not absolute, no backslash. Returns the clean "a/b/c" form or null. */
export function cleanRel(rel) {
  const s = String(rel || "");
  if (!s || s.includes("\\") || s.includes("\0") || path.isAbsolute(s)) return null;
  const n = path.posix.normalize(s);
  if (n === "." || n.startsWith("../") || n === ".." || n.split("/").includes("..")) return null;
  return n;
}

export function localStore(root) {
  const full = (rel) => { const r = cleanRel(rel); if (!r) return null; const f = path.join(root, r); return f.startsWith(root + path.sep) ? f : null; };
  return {
    kind: "local",
    async put(rel, buf, { exclusive = false } = {}) {
      const f = full(rel); if (!f) throw new Error("bad file path");
      await fsp.mkdir(path.dirname(f), { recursive: true });
      await fsp.writeFile(f, buf, exclusive ? { flag: "wx" } : undefined);   // 'wx' throws EEXIST
    },
    async get(rel) {
      const f = full(rel); if (!f) return null;
      try { return await fsp.readFile(f); } catch (e) { if (e.code === "ENOENT" || e.code === "EISDIR") return null; throw e; }
    },
    async signedUrl() { return null; },   // the VPS serves release files with its own web server
    /** Send a stored file (local: straight from disk, as before). */
    send(res, rel, onMissing) {
      const f = full(rel); if (!f) return onMissing();
      res.sendFile(f, (e) => { if (e && !res.headersSent) onMissing(); });
    },
  };
}

/** Supabase Storage through its REST API (no extra package). fetchImpl is replaceable for tests. */
export function supabaseStore({ url, key, bucket, prefix = "" }, fetchImpl = (...a) => fetch(...a)) {
  const base = String(url).replace(/\/+$/, "") + "/storage/v1";
  const headers = { apikey: key, authorization: `Bearer ${key}` };
  const objKey = (rel) => { const r = cleanRel(rel); return r ? prefix + r : null; };
  const enc = (k) => k.split("/").map(encodeURIComponent).join("/");
  const get = async (rel) => {
    const k = objKey(rel); if (!k) return null;
    const r = await fetchImpl(`${base}/object/${encodeURIComponent(bucket)}/${enc(k)}`, { headers });
    if (r.ok) return Buffer.from(await r.arrayBuffer());
    const t = await r.text().catch(() => "");
    if (r.status === 404 || (r.status === 400 && /not.?found/i.test(t))) return null;   // Storage answers a missing object with 400 or 404
    throw new Error(`storage read ${r.status}`);
  };
  return {
    kind: "supabase",
    async put(rel, buf, { exclusive = false, contentType = "application/octet-stream" } = {}) {
      const k = objKey(rel); if (!k) throw new Error("bad file path");
      const r = await fetchImpl(`${base}/object/${encodeURIComponent(bucket)}/${enc(k)}`, {
        method: "POST", headers: { ...headers, "content-type": contentType, "x-upsert": exclusive ? "false" : "true" }, body: buf,
      });
      if (r.ok) return;
      const t = await r.text().catch(() => "");
      if (exclusive && (r.status === 409 || /duplicate|already exists/i.test(t))) throw exists();
      throw new Error(`storage write ${r.status}`);
    },
    get,
    /** Short-lived download link for a private object (release APK), or null when it is not there. */
    async signedUrl(rel, seconds = 600) {
      const k = objKey(rel); if (!k) return null;
      const r = await fetchImpl(`${base}/object/sign/${encodeURIComponent(bucket)}/${enc(k)}`, {
        method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: seconds }),
      });
      if (!r.ok) { const t = await r.text().catch(() => ""); if (r.status === 404 || (r.status === 400 && /not.?found/i.test(t))) return null; throw new Error(`storage sign ${r.status}`); }
      const j = await r.json();
      return j && j.signedURL ? base + (j.signedURL.startsWith("/") ? "" : "/") + j.signedURL : null;
    },
    send(res, rel, onMissing, next) {
      get(rel).then((buf) => (buf ? res.send(buf) : onMissing())).catch((e) => (next ? next(e) : onMissing()));
    },
  };
}

const remoteCfg = (env) => (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
  ? { url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, bucket: env.FILE_BUCKET || "fuelcenter" } : null);

/** Store for photos (paths as kept in the database). */
export function photoStore(env = process.env) {
  const c = remoteCfg(env);
  return c ? supabaseStore({ ...c, prefix: "photos/" }) : localStore(env.PHOTO_DIR || PHOTO_DIR());
}
/** Store for release files (app-version.json, apk/<name>): local = the parent folder of PHOTO_DIR (/data). */
export function releaseStore(env = process.env) {
  const c = remoteCfg(env);
  return c ? supabaseStore(c) : localStore(path.dirname(env.PHOTO_DIR || PHOTO_DIR()));
}
