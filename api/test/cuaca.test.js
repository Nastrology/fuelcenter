import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseBmkg, createCuacaService, BMKG_ADM4, BMKG_URL } from "../src/cuaca.js";

const baca = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const slot = (jam, t, desc) => ({
  datetime: "2026-12-31T00:00:00Z", local_datetime: `2026-12-31 ${jam}:00:00`,
  t, weather: 61, weather_desc: desc, hu: 90, ws: 3, wd: "W",
  image: "https://api-apps.bmkg.go.id/storage/icon/cuaca/hujan-ringan-am.svg",
  analysis_date: "2026-12-30T12:00:00",
});
const contoh = {
  lokasi: { adm1: "63", adm2: "63.10", adm3: "63.10.12", adm4: BMKG_ADM4, provinsi: "Kalimantan Selatan",
    kotkab: "Tanah Bumbu", kecamatan: "Teluk Kepayang", desa: "Mangkalapi", timezone: "Asia/Makassar" },
  data: [{ cuaca: [[
    slot("07:00", 24, "Berawan"), slot("10:00", 27, "Cerah Berawan"), slot("13:00", 30, "Hujan Ringan"),
    slot("16:00", 25, "Hujan Ringan"), slot("19:00", 24, "Hujan Ringan"), slot("22:00", 24, "Hujan Ringan"),
  ]] }],
};
// 31 Des 2026 06.50 WITA = 30 Des 22.50 UTC; slot terdekat 07.00.
const PAGI = Date.UTC(2026, 11, 30, 22, 50);

test("parser BMKG Mangkalapi: sekarang terdekat, siang 13.00, malam 19.00", () => {
  const c = parseBmkg(contoh, PAGI);
  assert.equal(c.sumber, "BMKG");
  assert.equal(c.lokasi.desa, "Mangkalapi");
  assert.equal(c.lokasi.kecamatan, "Teluk Kepayang");
  assert.deepEqual([c.sekarang.jam, c.sekarang.suhu, c.sekarang.kondisi], ["07.00", 24, "Berawan"]);
  assert.deepEqual([c.siang.jam, c.siang.suhu], ["13.00", 30]);
  assert.deepEqual([c.malam.jam, c.malam.suhu], ["19.00", 24]);
  assert.equal(BMKG_URL, "https://www.bmkg.go.id/publik/cuaca/63.10.12.2003");
});

test("parser menolak lokasi lain dan JSON rusak", () => {
  assert.equal(parseBmkg(null, PAGI), null);
  assert.equal(parseBmkg({ lokasi: { adm4: "63.10.04.2010" }, data: [{ cuaca: [[slot("07:00", 24, "Berawan")]] }] }, PAGI), null);
  assert.equal(parseBmkg({ lokasi: contoh.lokasi, data: [{ cuaca: [[]] }] }, PAGI), null);
});

test("service: cache 30 menit, gagal retry 5 menit, basi maks 6 jam", async () => {
  let t = PAGI, panggil = 0, gagal = false;
  const svc = createCuacaService({
    now: () => t,
    fetchImpl: async () => {
      panggil++;
      if (gagal) throw new Error("BMKG down");
      return { ok: true, status: 200, json: async () => contoh };
    },
  });
  assert.equal((await svc.get()).sekarang.suhu, 24);
  t += 29 * 60e3; await svc.get(); assert.equal(panggil, 1);          // masih cache
  gagal = true; t += 2 * 60e3;
  assert.equal((await svc.get()).sekarang.suhu, 24); assert.equal(panggil, 2); // gagal: data terakhir tampil
  t += 4 * 60e3; await svc.get(); assert.equal(panggil, 2);           // retry ditahan 5 menit
  t += 2 * 60e3; await svc.get(); assert.equal(panggil, 3);           // retry jalan lagi
  t = PAGI + 6 * 3600e3 + 60e3;
  assert.equal(await svc.get(), null);                                // basi lewat 6 jam: sembunyi
});

test("service: BMKG gagal sejak awal mengembalikan null, bukan error", async () => {
  const svc = createCuacaService({ now: () => PAGI, fetchImpl: async () => { throw new Error("down"); } });
  assert.equal(await svc.get(), null);
});

test("endpoint hanya General, RPC + adapter terdaftar, cache cu", () => {
  const server = baca("../src/server.js"), rpc = baca("../src/rpc.js"), adapter = baca("../public/fc-adapter.js");
  const cuaca = baca("../src/cuaca.js"), html = baca("../public/index.html");
  assert.match(server, /app\.use\("\/api\/cuaca", cuacaRouter\(\{ auth, wrap \}\)\)/);
  assert.match(cuaca, /req\.user\.mode !== "GENERAL"/);
  assert.match(rpc, /apiCuaca\(\[t\]\) \{ return api\("GET", "\/api\/cuaca", t\); \}/);
  assert.match(adapter, /apiCuaca/);
  for (const a of ["fc-adapter.js", "css/theme.css", "js/main.js"])
    assert.match(html, new RegExp(a.replace(/[./]/g, "\\$&") + "\\?v=20261231np"));
});

test("UI: strip kecil ujung kanan kotak tanggal, sedikit kata, refresh 10 menit", () => {
  const m = baca("../public/js/main.js"), css = baca("../public/css/theme.css");
  assert.match(m, /tools:'<div id="dsCuaca" class="ds-cuaca" hidden><\/div>'/);
  assert.match(m, /setInterval\(dsCuacaMuat,10\*60\*1000\)/);
  assert.match(m, /run\('apiCuaca',S\.token\)/);
  assert.match(m, /ds-cuaca-src">BMKG<\/span>/);
  for (const kata of ["petir", "hujan", "kabut", "cerah berawan", "cerah"]) assert.ok(m.includes(kata), kata);
  assert.match(css, /\.ds-cuaca\{display:flex;align-items:center;gap:10px/);
  assert.match(css, /\.ds-cuaca\[hidden\]\{display:none\}/);
  assert.match(css, /\.fbar-tools\{[^}]*margin-left:auto/); // ujung kanan sejajar tanggal
});
