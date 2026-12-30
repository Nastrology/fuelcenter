// Cuaca BMKG resmi untuk Dashboard General.
// Lokasi terkunci dari titik Ocep: Desa Mangkalapi, Kecamatan Teluk Kepayang,
// Kabupaten Tanah Bumbu (adm4 63.10.12.2003). Server mengambil data BMKG dan
// menyimpannya di cache bersama, jadi browser pengguna tidak memanggil BMKG
// satu-satu. BMKG gagal tidak boleh mengganggu Dashboard: endpoint ini tetap
// menjawab 200 dengan cuaca null, lalu strip cuaca disembunyikan di web.
import { Router } from "express";

export const BMKG_ADM4 = "63.10.12.2003";
export const BMKG_URL = `https://www.bmkg.go.id/publik/cuaca/${BMKG_ADM4}`;

const CACHE_MS = 30 * 60e3;       // data BMKG dipakai bersama 30 menit
const RETRY_MS = 5 * 60e3;        // BMKG gagal: coba lagi paling cepat 5 menit kemudian
const STALE_MAX_MS = 6 * 3600e3;  // data terakhir boleh tampil paling lama 6 jam
const FETCH_TIMEOUT_MS = 10e3;

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const teks = (v) => String(v || "").replace(/\s+/g, " ").trim();

// local_datetime BMKG berbentuk "2026-12-31 13:00:00" (WITA). Diubah ke ms
// "naive" supaya bisa dibandingkan dengan jam WITA sekarang tanpa zona server.
function slotMs(localDatetime) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(localDatetime || ""));
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}
const witaMs = (nowMs) => nowMs + 8 * 3600e3;
const witaTanggal = (nowMs) => new Date(witaMs(nowMs)).toISOString().slice(0, 10);

function slotOut(s) {
  const lokal = String(s.local_datetime || "");
  return {
    tanggal: lokal.slice(0, 10),
    jam: lokal.slice(11, 16).replace(":", "."),
    suhu: num(s.t),
    kondisi: teks(s.weather_desc),
    kelembapan: num(s.hu),
    angin: num(s.ws),
    arahAngin: teks(s.wd),
    analysisDate: teks(s.analysis_date) || null,
  };
}

/**
 * Ubah JSON BMKG menjadi bentuk kecil untuk Dashboard.
 * Slot BMKG WITA berpola 01/04/07/10/13/16/19/22. Label siang/malam memakai
 * jam asli BMKG 13.00 dan 19.00 hari berjalan, bukan 12.00/18.00.
 * Mengembalikan null bila JSON tidak sesuai lokasi/bentuk yang diharapkan.
 */
export function parseBmkg(json, nowMs = Date.now()) {
  const lokasi = json && json.lokasi;
  const data = json && Array.isArray(json.data) ? json.data[0] : null;
  if (!lokasi || lokasi.adm4 !== BMKG_ADM4 || !data || !Array.isArray(data.cuaca)) return null;

  const slots = [];
  const kumpul = (x) => {
    if (Array.isArray(x)) { x.forEach(kumpul); return; }
    if (!x || typeof x !== "object") return;
    const ms = slotMs(x.local_datetime);
    if (ms === null || num(x.t) === null || !teks(x.weather_desc)) return;
    slots.push({ ms, ...slotOut(x) });
  };
  kumpul(data.cuaca);
  if (!slots.length) return null;
  slots.sort((a, b) => a.ms - b.ms);

  const kini = witaMs(nowMs);
  const sekarang = slots.reduce((best, s) => (!best || Math.abs(s.ms - kini) < Math.abs(best.ms - kini) ? s : best), null);
  const hariIni = witaTanggal(nowMs);
  const jamHariIni = (jam) => slots.find((s) => s.tanggal === hariIni && s.jam === jam) || null;
  const bersih = (s) => (s ? (({ ms, ...rest }) => rest)(s) : null);

  return {
    sumber: "BMKG",
    lokasi: {
      adm4: lokasi.adm4,
      desa: teks(lokasi.desa),
      kecamatan: teks(lokasi.kecamatan),
      kotkab: teks(lokasi.kotkab),
      provinsi: teks(lokasi.provinsi),
      timezone: teks(lokasi.timezone) || "Asia/Makassar",
    },
    sekarang: bersih(sekarang),
    siang: bersih(jamHariIni("13.00")),
    malam: bersih(jamHariIni("19.00")),
  };
}

export function createCuacaService({ fetchImpl = fetch, now = Date.now } = {}) {
  let cache = null;       // { at, json } — JSON mentah, di-parse ulang tiap minta supaya "sekarang" ikut jam berjalan
  let cobaLagiPada = 0;
  let sedangAmbil = null;

  const dariCache = () => {
    if (!cache || now() - cache.at > STALE_MAX_MS) return null;
    const parsed = parseBmkg(cache.json, now());
    return parsed ? { ...parsed, diperbarui: new Date(cache.at).toISOString() } : null;
  };

  async function ambil() {
    const r = await fetchImpl(BMKG_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: "application/json", "user-agent": "FuelCenter/1.0 (+https://fuelppabib.web.id)" },
    });
    if (!r || !r.ok) throw new Error(`BMKG HTTP ${r ? r.status : "?"}`);
    const json = await r.json();
    if (!parseBmkg(json, now())) throw new Error("BMKG JSON tidak sesuai");
    cache = { at: now(), json };
    cobaLagiPada = 0;
    return dariCache();
  }

  return {
    async get() {
      const t = now();
      if (cache && t - cache.at < CACHE_MS) return dariCache();
      if (t < cobaLagiPada) return dariCache();
      if (!sedangAmbil) {
        sedangAmbil = ambil()
          .catch(() => { cobaLagiPada = now() + RETRY_MS; return dariCache(); })
          .finally(() => { sedangAmbil = null; });
      }
      return sedangAmbil;
    },
  };
}

const service = createCuacaService();

export function cuacaRouter({ auth, wrap, svc = service }) {
  const r = Router();
  r.get("/", auth(), wrap(async (req, res) => {
    if (!req.user || req.user.mode !== "GENERAL")
      return res.status(403).json({ error: "Cuaca BMKG hanya untuk Dashboard General." });
    const cuaca = await svc.get().catch(() => null);
    res.json({ ok: !!cuaca, cuaca });
  }));
  return r;
}
