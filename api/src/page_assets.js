// Static page assets split out of index.html: /css/<file>, /js/<file>, /img/<file>.
// One level only, plain file names; anything else (.., encoded separators, nested
// paths, dotfiles, wrong extension for the folder) is a 404. Headers are the same
// CSP + Cache-Control the page itself is served with (passed in from server.js).
import path from "node:path";

const EXTS = {
  css: new Set([".css"]),
  js: new Set([".js"]),
  img: new Set([".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".ico"]),
};
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*\.[A-Za-z0-9]+$/;

export function pageAssetFile(publicDir, dir, file) {
  if (!EXTS[dir] || typeof file !== "string" || !PLAIN_NAME.test(file)) return null;
  if (!EXTS[dir].has(path.extname(file).toLowerCase())) return null;
  const full = path.join(publicDir, dir, file);
  if (path.dirname(full) !== path.join(publicDir, dir)) return null;
  return full;
}

export const pageAssetHandler = (publicDir, headers) => (dir) => (req, res) => {
  const full = pageAssetFile(publicDir, dir, req.params && req.params.file);
  if (!full) return res.status(404).end();
  res.set(headers);
  res.sendFile(full, (e) => { if (e && !res.headersSent) res.status(404).end(); });
};
