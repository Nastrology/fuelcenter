// Setting Manpower, jalur baca langsung: server membaca Google Sheets API
// (tanpa Apps Script). HANYA BACA (scope spreadsheets.readonly).
// Belum dipasang ke jalur utama: manpower.js tetap memakai Apps Script.
// Kunci service account dibaca dari file (MANPOWER_SA_KEY_FILE), bukan dari chat.
import fs from "node:fs";
import jwt from "jsonwebtoken";

// Sama dengan manpowerScrub_ di Code.gs: nomor HP di sel diganti •••
function scrubPhones(v) {
  if (typeof v === "string") return v.replace(/(\+?62[\s.-]?|0)8\d[\d\s.-]{7,}\d/g, "•••");
  if (Array.isArray(v)) return v.map(scrubPhones);
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = scrubPhones(x);
    return o;
  }
  return v;
}

export const SHEETS_ALLOWED = [
  "SHOW AWAL SHIFT", "SHOW PIKET", "CLEANLINESS", "SETTINGAN HD SHIFT 1",
  "LIST PC2000 SHIFT 1&2", "REFUELING HD SHIFT 2 FX", "REFUELING E2000 SHIFT 2",
  "SETTINGAN ABNORMAL", "REFUELING E2000 SHIFT 1",
];

// Sama dengan VIEWS di Code.gs (dipakai kalau tab CONFIG DASHBOARD tidak ada).
export const DEFAULT_VIEWS = [
  { key: "awal", title: "Show Awal Shift", sheet: "SHOW AWAL SHIFT", blocks: [{ range: "C2:T30" }] },
  { key: "piket", title: "Show Piket", sheet: "SHOW PIKET", blocks: [{ range: "C3:N28" }], layout: "piket" },
  { key: "clean", title: "Cleanliness", sheet: "CLEANLINESS", blocks: [{ range: "A13:I26" }] },
  { key: "hd1", title: "Settingan HD Shift 1", sheet: "SETTINGAN HD SHIFT 1", blocks: [{ range: "C2:O29" }] },
  { key: "pc2000", title: "List PC2000 Shift 1&2", sheet: "LIST PC2000 SHIFT 1&2", blocks: [{ range: "B3:H24" }] },
  { key: "hd2", title: "Refueling HD Shift 2 FX", sheet: "REFUELING HD SHIFT 2 FX", blocks: [{ range: "C6:L36" }] },
  { key: "e2000s2", title: "Refueling E2000 Shift 2", sheet: "REFUELING E2000 SHIFT 2", blocks: [{ range: "B5:J21" }, { range: "B34:G40" }] },
  { key: "abnormal", title: "Settingan Abnormal", sheet: "SETTINGAN ABNORMAL", blocks: [{ range: "C6:L35" }] },
  { key: "e2000s1", title: "Refueling E2000 Shift 1", sheet: "REFUELING E2000 SHIFT 1", blocks: [{ range: "B2:T18" }, { range: "B23:I31" }] },
];

const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://sheets.googleapis.com/v4/spreadsheets/";
// Hanya field yang dipakai. Dengan fields, includeGridData tidak perlu dikirim.
const FIELDS = "sheets(merges,data(startRow,startColumn,columnMetadata(pixelSize)," +
  "rowData(values(formattedValue,effectiveFormat(backgroundColor,horizontalAlignment," +
  "textFormat(foregroundColor,bold,fontSize))))))";
const TTL = { titles: 60e3, views: 60e3, contacts: 60e3, view: 20e3 };
const ALIGN = { LEFT: "left", CENTER: "center", RIGHT: "right" };

export const sheetsCfg = (env = process.env) => ({
  sheetId: String(env.MANPOWER_SHEET_ID || "").trim(),
  keyFile: String(env.MANPOWER_SA_KEY_FILE || "").trim(),
});
export const sheetsEnabled = (c) => /^[A-Za-z0-9_-]{20,}$/.test(c.sheetId) && c.keyFile.length > 0;

const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const cellOf = (r, i) => (i >= 0 && r && r[i] != null ? String(r[i]).trim() : "");

/** "C2:T30" -> { r0, c0, R, C } (0-based awal, jumlah baris dan kolom) */
export function parseA1(s) {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(String(s).trim().toUpperCase());
  if (!m) throw new Error("Range tidak valid: " + s);
  const col = (t) => t.split("").reduce((a, ch) => a * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  const r0 = Number(m[2]) - 1, c0 = col(m[1]);
  return { r0, c0, R: Number(m[4]) - r0, C: col(m[3]) - c0 + 1 };
}

const hex = (c, dflt) => {
  if (!c) return dflt;
  const h = (x) => Math.round((Number(x) || 0) * 255).toString(16).padStart(2, "0");
  return "#" + h(c.red) + h(c.green) + h(c.blue);
};

/** Ubah satu range dari Sheets API ke bentuk yang dipakai fc-manpower.js */
export function buildBlock(gd, range, merges) {
  const { r0, c0, R, C } = parseA1(range);
  const rows = (gd && gd.rowData) || [];
  const out = { range, v: [], bg: [], fc: [], fw: [], fs: [], al: [], merges: [], rich: {}, widths: [] };
  for (let i = 0; i < R; i++) {
    const cells = (rows[i] && rows[i].values) || [];
    const vr = [], br = [], fr = [], wr = [], sr = [], ar = [];
    for (let j = 0; j < C; j++) {
      const cell = cells[j] || {};
      const f = cell.effectiveFormat || {};
      const tf = f.textFormat || {};
      vr.push(cell.formattedValue == null ? "" : String(cell.formattedValue));
      br.push(hex(f.backgroundColor, "#ffffff"));
      fr.push(hex(tf.foregroundColor, "#000000"));
      wr.push(tf.bold ? "bold" : "normal");
      sr.push(tf.fontSize || 10);
      ar.push(ALIGN[f.horizontalAlignment] || "general");
    }
    out.v.push(vr); out.bg.push(br); out.fc.push(fr); out.fw.push(wr); out.fs.push(sr); out.al.push(ar);
  }
  const cm = (gd && gd.columnMetadata) || [];
  out.widths = Array.from({ length: C }, (_, j) => (cm[j] && cm[j].pixelSize) || 100);
  // Merge dipotong ke dalam range, seperti readBlock_ di Code.gs
  for (const m of merges || []) {
    const r1 = Math.max(m.startRowIndex || 0, r0), c1 = Math.max(m.startColumnIndex || 0, c0);
    const r2 = Math.min(m.endRowIndex - 1, r0 + R - 1), c2 = Math.min(m.endColumnIndex - 1, c0 + C - 1);
    if (r2 < r1 || c2 < c1) continue;
    const h = r2 - r1 + 1, w = c2 - c1 + 1;
    if (h > 1 || w > 1) out.merges.push([r1 - r0, c1 - c0, h, w]);
  }
  return out;
}

export function createSheetsSource({
  env = process.env,
  fetchFn = fetch,
  now = Date.now,
  readFile = (p) => fs.readFileSync(p, "utf8"),
} = {}) {
  const cfg = sheetsCfg(env);
  const cache = new Map();
  const memo = async (k, ttl, fn) => {
    const h = cache.get(k);
    if (h && now() - h.at < ttl) return h.data;
    const data = await fn();
    cache.set(k, { at: now(), data });
    return data;
  };
  let creds = null, tok = null;

  async function token() {
    if (tok && tok.exp - now() > 60e3) return tok.value;
    if (!creds) {
      const j = JSON.parse(readFile(cfg.keyFile));
      creds = { email: j.client_email, pk: j.private_key };
    }
    const t = Math.floor(now() / 1000);
    const assertion = jwt.sign(
      { iss: creds.email, scope: SCOPE, aud: TOKEN_URL, iat: t, exp: t + 3600 },
      creds.pk, { algorithm: "RS256" });
    const r = await fetchFn(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.access_token) throw new Error("Auth Google gagal.");
    tok = { value: j.access_token, exp: now() + (Number(j.expires_in) || 3600) * 1000 };
    return tok.value;
  }

  async function api(path) {
    const r = await fetchFn(API + cfg.sheetId + path, {
      headers: { Authorization: "Bearer " + (await token()) },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error("Sheets API HTTP " + r.status);
    return r.json();
  }

  const titles = () => memo("titles", TTL.titles, async () => {
    const d = await api("?fields=sheets.properties.title");
    return new Set((d.sheets || []).map((s) => s.properties.title));
  });

  const values = async (sheetName) =>
    (await api("/values/" + encodeURIComponent(`'${sheetName.replace(/'/g, "''")}'`))).values || [];

  async function readViews() {
    const t = await titles();
    if (!t.has("CONFIG DASHBOARD")) return DEFAULT_VIEWS;
    const v = await values("CONFIG DASHBOARD");
    if (v.length < 2) return DEFAULT_VIEWS;
    const h = v[0].map((x) => String(x).trim().toUpperCase());
    const iM = h.indexOf("NAMA MENU"), iS = h.indexOf("NAMA SHEET"), iR = h.indexOf("RANGE"), iJ = h.indexOf("JENIS");
    if (iM < 0 || iS < 0 || iR < 0) return DEFAULT_VIEWS;
    const out = [];
    for (const r of v.slice(1)) {
      const title = cellOf(r, iM), sheet = cellOf(r, iS);
      const ranges = cellOf(r, iR).split(/[,;]/).map((x) => x.trim().toUpperCase()).filter(Boolean);
      if (!title || title.charAt(0) === "#" || !sheet || !ranges.length) continue;
      const key = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      let view = out.find((x) => x.key === key);
      if (!view) { view = { key, title, sheet, blocks: [] }; out.push(view); }
      for (const rg of ranges) view.blocks.push({ range: rg });
      const jenis = cellOf(r, iJ).toLowerCase();
      if (jenis) view.layout = jenis;
    }
    return out.length ? out : DEFAULT_VIEWS;
  }

  const allowedViews = () => memo("allowed", TTL.views, async () =>
    (await readViews())
      .filter((v) => SHEETS_ALLOWED.includes(String(v.sheet || "").trim().toUpperCase()))
      .slice(0, 12));

  /** Daftar menu: { key, title } (sama dengan aksi views) */
  async function views() {
    return (await allowedViews()).map((v) => ({ key: v.key, title: v.title }));
  }

  /** Isi satu menu (sama dengan aksi view), nomor HP disamarkan */
  async function view(key) {
    if (!/^[a-z0-9-]+$/.test(String(key))) throw new Error("Tab tidak valid.");
    return memo("view:" + key, TTL.view, async () => {
      const v = (await allowedViews()).find((x) => x.key === key);
      if (!v) throw new Error("Tab tidak ditemukan.");
      const t = await titles();
      const base = { key, title: v.title, sheet: v.sheet, layout: v.layout || "", updated: new Date(now()).toISOString() };
      if (!t.has(v.sheet)) {
        return scrubPhones({ ...base, blocks: [{ error: `Sheet "${v.sheet}" tidak ditemukan. Cek nama sheet (mungkin diganti).` }] });
      }
      const ranges = v.blocks.map((b) => b.range);
      const q = ranges
        .map((r) => "ranges=" + encodeURIComponent(`'${v.sheet.replace(/'/g, "''")}'!${r}`))
        .join("&");
      const d = await api(`?${q}&fields=${encodeURIComponent(FIELDS)}`);
      const sh = (d.sheets || [])[0] || {};
      const data = sh.data || [];
      const blocks = ranges.map((r, i) => {
        try { return buildBlock(data[i], r, sh.merges); }
        catch (e) { return { error: `Gagal membaca ${v.sheet}!${r}: ${e.message}` }; }
      });
      return scrubPhones({ ...base, blocks });
    });
  }

  const contactsAll = () => memo("contacts", TTL.contacts, async () => {
    const t = await titles();
    if (!t.has("NO HP KARYAWAN")) return [];
    const v = await values("NO HP KARYAWAN");
    if (!v.length) return [];
    const h = v[0].map((x) => String(x).trim().toUpperCase());
    const iN = h.indexOf("NAMA"), iP = h.indexOf("POSISI"), iH = h.indexOf("NO HP");
    if (iN < 0) return [];
    return v.slice(1)
      .filter((r) => cellOf(r, iN) !== "")
      .map((r) => ({ n: cellOf(r, iN).replace(/\s+/g, " "), p: cellOf(r, iP), hp: cellOf(r, iH) }));
  });

  /** Cari kontak (sama dengan manpowerContact_ di Code.gs). Nomor HP tidak disamarkan di sini. */
  async function contact(name) {
    const q = norm(name);
    if (q.length < 3) return [];
    const qt = q.split(" ");
    return (await contactsAll())
      .filter((c) => {
        const n = norm(c.n);
        if (!n || !c.hp) return false;
        if (n === q) return true;
        const nt = n.split(" ");
        return qt.every((t) => nt.includes(t)) || nt.every((t) => qt.includes(t));
      })
      .slice(0, 5)
      .map((c) => ({ n: c.n, p: c.p, hp: c.hp }));
  }

  return { enabled: sheetsEnabled(cfg), views, view, contact };
}
