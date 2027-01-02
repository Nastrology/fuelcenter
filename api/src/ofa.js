// Peta & Status Unit: posisi live semua unit dari OFA (https://ofa.ppa-bib.net).
// Server login ke OFA memakai OFA_NRP / OFA_PASS di env (kata sandi tidak pernah
// dicatat atau dikirim ke browser), lalu hanya MEMBACA: posisi unit, status unit,
// fuel dan baterai SRT, area, dan jalan. Data ditarik hanya saat ada yang membuka halaman, dan satu
// tarikan dipakai bersama semua pembuka lewat cache pendek.
import { Router } from "express";
import { blockReceivingMode } from "./util.js";

const WEB = "https://ofa.ppa-bib.net", API = "https://api42-web.ppa-bib.net/hpr/v2";
const LIVE_MS = 12e3, BBM_MS = 60e3, SEGAR_MS = 30 * 60e3, PETA_MS = 6 * 3600e3, BASI_MAKS_MS = 10 * 60e3;
/** Area yang tidak berguna di peta status (zona pemicu alat dan simulator). */
const AREA_LEWAT = new Set(["TRIGGER", "MOSMO", "DUMPING LIMITER", "ALERT DUMPING LIMITER"]);

export class OfaError extends Error { constructor(msg, code = 502) { super(msg); this.code = code; } }

const unescapeHtml = (s) => String(s).replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** Input tersembunyi form login OFA; namanya berubah tiap OFA dirilis, jadi dibaca dari halaman. */
export function ofaHidden(html) {
  const i = html.indexOf('id="formLogin"'); if (i < 0) return null;
  const end = html.indexOf("</form>", i), form = html.slice(i, end < 0 ? undefined : end), out = [];
  for (const [tag] of form.matchAll(/<input\b[^>]*>/gi)) {
    const at = (n) => { const m = new RegExp(`\\s${n}="([^"]*)"`, "i").exec(tag); return m ? unescapeHtml(m[1]) : null; };
    if (at("type") === "hidden" && at("name")) out.push([at("name"), at("value") || ""]);
  }
  return out;
}

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const rapi = (s) => String(s || "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
/** "READY - Hauling" / "Breakdown" (monitoring) -> [status, rincian]. */
function statusMonitoring(s) {
  const t = String(s || "").trim(); if (!t) return ["", ""];
  if (/^breakdown/i.test(t)) return ["DOWN", "BREAKDOWN"];
  const i = t.indexOf(" - "); return i < 0 ? [t.toUpperCase(), ""] : [t.slice(0, i).toUpperCase(), t.slice(i + 3).toUpperCase()];
}
/** Kelompok tampilan. Unit yang datanya sudah lama tidak dihitung READY; DOWN tetap DOWN.
 *  AKTIF = GPS baru, tetapi OFA tidak punya status (umumnya DT, grader, tower lamp). */
export function ofaKelompok(status, segar) {
  if (status === "DOWN") return "DOWN";
  if (!segar) return "OFF";
  if (!status) return "AKTIF";
  return status === "READY" ? "READY" : "TUNDA";
}
/** Gabung posisi live + monitoring, semua jenis unit (alat simulator dibuang). */
export function ofaUnit(posisi, monitoring, kini = Date.now()) {
  const asli = (cn) => cn && !/-SIM-/.test(cn);
  const pos = new Map(posisi.filter((x) => asli(x.cn)).map((x) => [x.cn, x]));
  const mon = new Map(monitoring.filter((x) => asli(x.codeName)).map((x) => [x.codeName, x]));
  return [...new Set([...mon.keys(), ...pos.keys()])].sort().map((unit) => {
    const p = pos.get(unit), m = mon.get(unit), [ms, mr] = statusMonitoring(m && m.unitStatus);
    const status = String((p && p.status) || ms || "").toUpperCase(), segar = !!p && Number(p.uptodate) === 1 && kini - Date.parse(String(p.dateTime).replace(" ", "T") + "+08:00") < SEGAR_MS;   // uptodate OFA masih 1 untuk data beberapa jam lalu
    const jenis = (p && p.type) || (m && m.type) || "";
    const lat = p ? num(p.lat) : null, lng = p ? num(p.lng) : null, ada = lat != null && lng != null && Math.abs(lng) > 1;   // 0,0 = GPS belum dapat posisi
    return { unit, jenis, model: (m && m.model) || "", status, rincian: String((p && p.status ? p.subStatus : mr) || "").toUpperCase(),
      kelompok: ofaKelompok(status, segar), segar, waktu: (p && p.dateTime) || null,
      lat: ada ? lat : null, lng: ada ? lng : null, kecepatan: p && jenis !== "TL" && num(p.spd) <= 100 ? num(p.spd) : null,   // tower lamp diam; di atas 100 km/j berarti GPS melompat
      arah: p ? num(p.hdg) : null };
  });
}
const b6 = (c) => [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6];
const luas = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
/** Area + jalan, dirampingkan: hanya yang dipakai peta. Area kecil di belakang supaya tampil di atas. */
export function ofaPeta(titik, ruas) {
  const area = [];
  for (const x of titik) {
    const jenis = rapi(x.category).toUpperCase(); if (AREA_LEWAT.has(jenis) || x.enable === false) continue;
    const g = x.geom && x.geom.type === "Polygon" ? x.geom.coordinates : x.type === "Polygon" ? x.coordinates : null;
    const ring = Array.isArray(g) && Array.isArray(g[0]) ? g[0].filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])).map(b6) : [];
    if (ring.length >= 4) area.push({ nama: rapi(x.name), jenis: jenis || "LAIN", ring });
  }
  area.sort((a, b) => luas(b.ring) - luas(a.ring));
  const jalan = ruas.map((r) => ((r.the_geom && r.the_geom.coordinates) || []).map(b6)).filter((r) => r.length > 1);
  return { area, jalan };
}
export function diDalam(lng, lat, ring) {
  let di = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) di = !di;
  }
  return di;
}
const persen = (v) => { const n = num(v); return n == null || n < 0 || n > 100 ? null : n; };
/** Catat data mesin terbaru per unit. Unit yang mesinnya mati tetap memakai angka terakhirnya, lengkap dengan jamnya. */
export function ofaBbm(baris, isi = new Map()) {
  for (const x of baris) {
    const l = isi.get(x.codeName); if (!x.codeName || !x.dateTime || (l && l.waktu >= x.dateTime)) continue;
    const fuel = persen(x.fuelLevel), baterai = persen(x.batterySoC); if (fuel == null && baterai == null) continue;
    isi.set(x.codeName, { fuel, baterai, laju: num(x.fuelRate), waktu: x.dateTime });
  }
  return isi;
}
const kotakArea = new WeakMap();
/** Nama area terkecil yang memuat unit, atau "" bila sedang di jalan / luar area.
 *  Kotak pembatas tiap area dicek dulu: 734 unit x 278 area tidak lagi
 *  menjalankan uji titik-di-poligon untuk area yang jelas-jelas jauh. */
export function ofaLokasi(u, area) {
  if (u.lat == null) return "";
  for (let i = area.length - 1; i >= 0; i--) {
    let k = kotakArea.get(area[i]);
    if (!k) { k = [1e9, 1e9, -1e9, -1e9]; for (const c of area[i].ring) { if (c[0] < k[0]) k[0] = c[0]; if (c[1] < k[1]) k[1] = c[1]; if (c[0] > k[2]) k[2] = c[0]; if (c[1] > k[3]) k[3] = c[1]; } kotakArea.set(area[i], k); }
    if (u.lng < k[0] || u.lat < k[1] || u.lng > k[2] || u.lat > k[3]) continue;
    if (diDalam(u.lng, u.lat, area[i].ring)) return area[i].nama;
  }
  return "";
}

export function ofaClient({ env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  let jar = null, masuk = null, gagal = 0, tahan = 0;
  const sig = () => AbortSignal.timeout(20e3);
  const cookie = (j) => Object.entries(j).map(([k, v]) => `${k}=${v}`).join("; ");
  const jarAdd = (res, j) => { for (const c of res.headers.getSetCookie()) { const kv = c.split(";")[0], i = kv.indexOf("="); if (i > 0) j[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); } return j; };

  async function login() {
    const nrp = String(env.OFA_NRP || "").trim(), pass = String(env.OFA_PASS || "").trim();
    if (!nrp || !pass) throw new OfaError("Akun OFA belum diatur di server.", 503);
    if (now() < tahan) throw new OfaError("Login OFA ditolak. Dicoba lagi otomatis beberapa menit lagi.");
    // form login ada di halaman depan; POST ke /login hanya dialihkan ke /?status=logout tanpa memeriksa akun
    const hal = await fetchImpl(WEB + "/", { signal: sig() }), j = jarAdd(hal, {}), hidden = ofaHidden(await hal.text());
    if (!hidden || !hidden.length) throw new OfaError("Halaman login OFA berubah atau sedang tidak bisa dibuka.");
    const fd = new FormData();
    for (const [k, v] of hidden) fd.append(k, v);
    fd.append("nrp", nrp); fd.append("password", pass);
    const awal = cookie(j);
    const r = await fetchImpl(WEB + "/", { method: "POST", redirect: "manual", signal: sig(), body: fd,
      headers: { Origin: WEB, Referer: WEB + "/", ...(awal ? { Cookie: awal } : {}) } });
    jarAdd(r, j);
    if (r.status >= 500) throw new OfaError("OFA sedang bermasalah (" + r.status + ").");
    // akun ditolak: jangan mencoba terus-menerus, nanti akunnya terkunci (15, 30, 45, lalu 60 menit)
    if (cookie(j) === awal) { gagal++; tahan = now() + Math.min(4, gagal) * 15 * 60e3; throw new OfaError("Login OFA ditolak. Cek akun OFA di server."); }
    jar = j;
  }
  async function get(path, ulang) {
    if (!jar) await (masuk ||= login().finally(() => { masuk = null; }));
    const pakai = jar;
    const r = await fetchImpl(API + path, { signal: sig(), headers: { Cookie: cookie(pakai), Accept: "application/json" } });
    if (r.status === 401 || r.status === 403) {
      if (jar === pakai) jar = null;
      if (!ulang) return get(path, true);
      gagal++; tahan = now() + Math.min(4, gagal) * 15 * 60e3;
      throw new OfaError("OFA menolak akun ini. Cek akun OFA di server.");
    }
    if (!r.ok) throw new OfaError("OFA menjawab " + r.status + ".");
    const d = (await r.json()).data;
    if (!Array.isArray(d)) throw new OfaError("Jawaban OFA tidak dikenali.");
    gagal = 0; return d;
  }
  /** Cache + satu tarikan bersama. Data yang baru lewat masa segar langsung
   *  dikembalikan (stale-while-revalidate) dan disegarkan di latar, jadi poll
   *  halaman tidak lagi menunggu tarikan OFA 1-3 detik tiap 15 detik. Umur
   *  data tetap dilaporkan apa adanya lewat `at`. Lewat batas `basi`, tarikan
   *  ditunggu dan galat diteruskan seperti sebelumnya. */
  function simpan(ms, basi, ambil) {
    let isi = null, at = 0, jalan = null, coba = 0, err = null;
    const segarkan = () => (jalan ||= ambil().then((v) => { isi = v; at = now(); err = null; }, (e) => { err = e instanceof OfaError ? e : new OfaError("OFA tidak bisa dihubungi. Coba lagi sebentar."); coba = now(); }).finally(() => { jalan = null; }));
    return async () => {
      if (isi && now() - at < ms) return { isi, at };
      if (isi && now() - at < basi) {
        if (!jalan && (!err || now() - coba >= LIVE_MS)) segarkan();
        return { isi, at };
      }
      if (!jalan && err && now() - coba < LIVE_MS) throw err;
      await segarkan();
      if (err && !(isi && now() - at < basi)) throw err;
      return { isi, at };
    };
  }
  const peta = simpan(PETA_MS, 7 * 24 * 3600e3, async () => { const [t, r] = await Promise.all([get("/map/point"), get("/map/path-segment")]); return ofaPeta(t, r); });
  const unitSimpan = simpan(LIVE_MS, BASI_MAKS_MS, async () => {
    const [p, m] = await Promise.all([get("/production/device/location-check-units"), get("/production/device/monitoring?installed=1")]);
    return ofaUnit(p, m, now());
  });
  // data mesin SRT: 45 detik terakhir saja (sekitar 1 MB), karena OFA mengirim satu baris tiap beberapa detik per unit
  const mesin = new Map(), wita = (ms) => encodeURIComponent(new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " "));
  const bbm = simpan(BBM_MS, 24 * 3600e3, async () => ofaBbm(await get(`/production/device/srt/machine-health?startDate=${wita(now() - 45e3)}&endDate=${wita(now())}`), mesin));
  // Selama halaman baru saja dibuka (<3 menit), cache disegarkan di latar tiap
  // masa segar unit: poll berikutnya langsung dapat data segar dari cache,
  // bukan menunggu OFA. Berhenti sendiri saat tidak ada yang membuka.
  let terakhirPakai = 0, pemanas = null;
  const unit = async () => {
    terakhirPakai = Date.now();
    if (!pemanas) {
      pemanas = setInterval(() => {
        if (Date.now() - terakhirPakai > 180e3) { clearInterval(pemanas); pemanas = null; return; }
        unitSimpan().catch(() => {}); bbm().catch(() => {});
      }, LIVE_MS);
      if (pemanas.unref) pemanas.unref();
    }
    return unitSimpan();
  };
  return { peta, unit, bbm, mesin };
}

export function ofaRouter({ auth, wrap, client = ofaClient(), tungguBbm = 5e3 }) {
  const r = Router();
  const kirim = (fn) => wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    try { await fn(res, req); } catch (e) { if (!(e instanceof OfaError)) throw e; res.status(e.code).json({ error: e.message }); }
  });
  let cacheLokasi = null;   // lokasi per unit hanya dihitung ulang saat data unit/peta berubah
  r.get("/unit", auth(), kirim(async (res, req) => {
    // fuel tidak boleh menahan status: ditunggu sebentar hanya saat belum ada angka sama sekali
    const bbm = client.bbm().catch(() => {}), { isi, at } = await client.unit();
    if (!client.mesin.size) { let t; await Promise.race([bbm, new Promise((ok) => { t = setTimeout(ok, tungguBbm); })]); clearTimeout(t); }
    const peta = await client.peta().catch(() => null);   // peta gagal: status tetap tampil, tanpa nama lokasi
    const kunci = at + "|" + (peta ? peta.at : 0);
    if (!cacheLokasi || cacheLokasi.kunci !== kunci) {
      const area = peta ? peta.isi.area : [];
      cacheLokasi = { kunci, unit: isi.map((u) => ({ ...u, lokasi: ofaLokasi(u, area) })) };
    }
    // ?kode=HD1,HD2 : detail satu unit tidak perlu mengunduh 734 unit
    const kode = String((req && req.query && (req.query.kode || req.query.unit)) || "").split(",")
      .map((k) => k.toUpperCase().replace(/[\s\-_./]/g, "")).filter(Boolean);
    const daftar = kode.length
      ? cacheLokasi.unit.filter((u) => kode.includes(u.unit.toUpperCase().replace(/[\s\-_./]/g, "")))
      : cacheLokasi.unit;
    res.set("Cache-Control", "no-store").json({ diambil: at, umur: Date.now() - at, unit: daftar.map((u) => ({ ...u, bbm: client.mesin.get(u.unit) || null })) });
  }));
  r.get("/peta", auth(), kirim(async (res) => { res.set("Cache-Control", "private, max-age=3600").json((await client.peta()).isi); }));
  return r;
}
