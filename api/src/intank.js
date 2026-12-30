// Sensor tangki InTank (ppa.intank.id) -> tabel tank_sensor, lalu dibandingkan dengan stok FuelCenter.
// Hanya baca dari InTank dan hanya pembanding: tidak mengubah stok administrasi, sounding, closing, coverage, atau plan order.
import { computeTangkiFromData } from "./tangki_dashboard.js";
import { appCfg, APP_DEFAULT } from "./appcfg.js";
import { makassarToday } from "./util.js";

const SSO = "https://sso.atapteknologi.id/auth", API = "https://api-iot.atapteknologi.id";
const APP_ID = 2;                       // clientAppId InTank
export const OFFLINE_MENIT = 15;        // bacaan terakhir lebih tua dari ini = sensor offline
export const BATAS_BEDA = 0.05;         // sama dengan batas "selisih sounding-buku besar" di Dashboard Tangki

export const statusSensor = { terakhir: null, ok: null, pesan: null, tersimpan: 0, jalan: false };
let sesi = null;                        // { token, perangkat:[{kode,id}], habis }

const angka = (v) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

/** Identifier perangkat InTank "bib11" -> kode maintank "FS11"; selain itu null. */
export const kodeTangki = (nama) => { const m = /^bib\s*0*(\d+)$/i.exec(String(nama || "").trim()); return m ? "FS" + m[1] : null; };

/** Telemetri InTank -> bacaan terbaru { waktu, level, suhu, volume, persen, comOk }, atau null bila tidak ada yang sah. */
export function bacaanDari(data) {
  let b = null;
  for (const x of Array.isArray(data) ? data : []) {
    const t = Date.parse(x && x.time), volume = angka(x && x.volume);
    if (!Number.isFinite(t) || volume === null || volume < 0 || (b && t <= b.t)) continue;
    b = { t, waktu: new Date(t).toISOString(), level: angka(x.fuel_level_result), suhu: angka(x.avg_temp) ?? angka(x.temp),
      volume, persen: angka(x.percentage), comOk: x.com_status !== false };
  }
  return b;
}

async function ambil(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(20e3) });
  if (!r.ok) { await r.body?.cancel(); throw Object.assign(new Error(`InTank menjawab ${r.status}`), { status: r.status }); }
  return r.json();
}
const kirim = (body, token) => ({ method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) });

async function masuk() {
  const l = await ambil(SSO, kirim({ clientAppId: APP_ID, username: process.env.INTANK_USER, password: process.env.INTANK_PASS }));
  if (!l.token || !l.data) throw new Error("Login InTank ditolak.");
  const { clientId, companyId, branchId } = l.data;
  const m = await ambil(API + "/master", kirim({ table: "devices", query: { where: { statusId: 2, clientId, companyId, branchId },
    attributes: ["id", "name", "identifier", "identifier2", "description"], include: [] }, limit: 50, page: 1, order: [["id", "ASC"]] }, l.token));
  const perangkat = ((m.data && m.data.rows) || []).map((d) => ({ kode: kodeTangki(d.identifier), id: d.identifier2 })).filter((d) => d.kode && d.id);
  if (!perangkat.length) throw new Error("Daftar tangki InTank kosong.");
  return { token: l.token, perangkat, habis: Date.now() + 20 * 3600e3 };   // token berlaku 24 jam
}

// Tarikan tiap 15 detik tidak boleh jadi login tiap 15 detik saat gagal (akun InTank bisa dikunci).
const JEDA_LOGIN_MS = 5 * 60e3;
let loginTerakhir = 0, galatLogin = null;
async function masukBerjeda() {
  if (Date.now() - loginTerakhir < JEDA_LOGIN_MS) throw new Error(galatLogin || "Login InTank dicoba lagi sebentar.");
  loginTerakhir = Date.now();
  try { const s = await masuk(); galatLogin = null; return s; } catch (e) { galatLogin = String((e && e.message) || e); throw e; }
}

async function telemetri(s) {
  const e = new Date(), a = new Date(e - 864e5);
  return Promise.allSettled(s.perangkat.map(async (d) => {
    const q = new URLSearchParams({ id: d.id, startTime: a.toISOString(), endTime: e.toISOString(), limit: "1", source: "ppa" });
    const j = await ambil(`${API}/history/telemetry?${q}`, { headers: { authorization: "Bearer " + s.token } });
    return { kode: d.kode, b: bacaanDari(j.data) };
  }));
}

/** Satu putaran penarikan. Tidak pernah melempar; satu tangki gagal tidak menahan yang lain. */
export async function tarikSensor(pool) {
  if (statusSensor.jalan) return { ok: false, sibuk: true };
  statusSensor.jalan = true;
  try {
    if (!process.env.INTANK_USER || !process.env.INTANK_PASS) throw new Error("Akun InTank belum diatur di server (INTANK_USER / INTANK_PASS).");
    if (!sesi || Date.now() > sesi.habis) sesi = await masukBerjeda();
    let hasil = await telemetri(sesi);
    if (hasil.some((h) => h.status === "rejected" && [401, 403].includes(h.reason.status))) { sesi = null; sesi = await masukBerjeda(); hasil = await telemetri(sesi); }
    let tersimpan = 0; const gagal = [];
    for (const [i, h] of hasil.entries()) {
      const kode = sesi.perangkat[i].kode, b = h.value && h.value.b;
      if (!b) { gagal.push(kode); continue; }
      const baru = (await pool.query(`INSERT INTO tank_sensor (kode, waktu, level_mm, suhu, volume, persen, com_ok) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (kode, waktu) DO NOTHING`, [kode, b.waktu, b.level, b.suhu, b.volume, b.persen, b.comOk])).rowCount;
      // Riwayat cukup 1 baris per 5 menit: bacaan baru menggantikan yang lebih lama di rentang yang sama.
      if (baru) await pool.query("DELETE FROM tank_sensor WHERE kode=$1 AND waktu >= $2 AND waktu < $3", [kode, new Date(Math.floor(b.t / 300e3) * 300e3).toISOString(), b.waktu]);
      tersimpan += baru;
    }
    const pesan = gagal.length ? "Tidak ada bacaan: " + gagal.join(", ") : null;
    if (pesan && pesan !== statusSensor.pesan) console.error("sensor InTank:", pesan);
    Object.assign(statusSensor, { terakhir: new Date().toISOString(), ok: !gagal.length, pesan, tersimpan });
    return { ok: !gagal.length, tersimpan, gagal };
  } catch (e) {
    const pesan = String((e && e.message) || e).slice(0, 200);
    if (pesan !== statusSensor.pesan) console.error("sensor InTank gagal:", pesan);
    Object.assign(statusSensor, { terakhir: new Date().toISOString(), ok: false, pesan, tersimpan: 0 });
    return { ok: false, pesan };
  } finally { statusSensor.jalan = false; }
}

/** Bacaan terakhir per maintank: { FS11: {jam, umur, ...} }. Tabel belum ada / gagal = {} supaya dashboard tetap jalan. */
export async function bacaSensor(pool) {
  try {
    const { rows } = await pool.query(`SELECT t.kode, to_char(t.waktu AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI') AS jam,
        (extract(epoch FROM now() - t.waktu) / 60)::float AS umur, t.level_mm::float AS level, t.suhu::float AS suhu, t.volume::float AS volume, t.com_ok
      FROM storages s CROSS JOIN LATERAL (SELECT * FROM tank_sensor x WHERE x.kode = s.kode ORDER BY x.waktu DESC LIMIT 1) t
      WHERE s.jenis = 'MAINTANK'`);
    return Object.fromEntries(rows.filter((r) => r.jam && Number.isFinite(r.volume)).map((r) => [r.kode, r]));
  } catch (e) { console.error("baca tank_sensor gagal:", e.message); return {}; }
}

/** Bandingkan satu bacaan dengan stok saat ini. t = baris computeTangkiFromData. Selisih = sensor - stok.
 * Peringatan "beda" memakai stok acuan (administrasi + selisih sounding terakhir), karena stok administrasi sendiri
 * memang membawa selisih sounding; tanpa sounding dipakai stok administrasi. Sensor offline tidak dinilai. */
export function bandingSensor(b, t) {
  if (!b) return null;
  const offline = b.com_ok === false || b.umur > OFFLINE_MENIT;
  const adm = angka(t && t.stockBuku), acuan = angka(t && t.stockAcuan), dasar = acuan ?? adm;
  return { jam: b.jam, umur: Math.max(0, Math.round(b.umur)), offline, volume: b.volume, levelCm: b.level === null ? null : b.level / 10, suhu: b.suhu,
    administrasi: adm, selisihAdm: adm === null ? null : b.volume - adm, acuan, selisihAcuan: acuan === null ? null : b.volume - acuan,
    beda: !offline && dasar !== null && Math.abs(b.volume - dasar) > BATAS_BEDA * Math.abs(dasar) };
}

/** Tempel .sensor ke tiap tangki hasil Dashboard Tangki. */
export async function pasangSensorTangki(pool, hasil) {
  const B = await bacaSensor(pool);
  for (const t of hasil.tangki || []) t.sensor = bandingSensor(B[t.kode], t);
  return hasil;
}

/** Tempel .sensor ke snap dashboard utama; stok pembanding = stok SAAT INI (rumus Dashboard Tangki), bukan posisi shift sounding terakhir. */
export async function pasangSensorSnap(pool, snap, D) {
  try {
    const B = await bacaSensor(pool), kode = snap.filter((o) => o.jenis === "MAINTANK" && B[o.kode]).map((o) => o.kode);
    if (!kode.length) return;
    const today = makassarToday(), cfg = await appCfg(pool).catch(() => APP_DEFAULT);
    const T = new Map(computeTangkiFromData({ maintank: kode, ledgerInput: D }, { from: today, to: today }, { cfg }).tangki.map((t) => [t.kode, t]));
    for (const o of snap) if (T.has(o.kode)) o.sensor = bandingSensor(B[o.kode], T.get(o.kode));
  } catch (e) { console.error("sensor dashboard gagal:", e.message); }
}

/** Jadwal otomatis (INTANK_SYNC_DETIK, bawaan 15; 0 = mati). Mulai 20 detik setelah server hidup. */
export function mulaiJadwalIntank(pool) {
  const detik = Number(process.env.INTANK_SYNC_DETIK ?? 15);
  if (!(detik > 0)) return null;
  const jalan = () => { if (process.env.INTANK_USER && process.env.INTANK_PASS) tarikSensor(pool).catch(() => {}); };
  setTimeout(jalan, 20e3).unref();
  return setInterval(jalan, detik * 1e3).unref();
}
