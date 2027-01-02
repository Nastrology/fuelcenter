// Peta & Status Unit: login + baca OFA lewat server, gabung data unit + fuel, dan wiring menu.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ofaClient, ofaHidden, ofaUnit, ofaBbm, ofaPeta, ofaLokasi, ofaRouter, OfaError } from "../src/ofa.js";

const FORM = `<form id="formLogin" action="" encType="multipart/form-data" method="POST"><input type="hidden" name="$ACTION_REF_1"/><input type="hidden" name="$ACTION_1:0" value="{&quot;id&quot;:&quot;abc&quot;}"/><input type="number" name="nrp"/><input type="password" name="password"/></form><input type="hidden" name="luar" value="x"/>`;
const POS = [{ cn: "HD1", type: "HD", dateTime: "2026-12-29 10:00:00", lat: -3.5, lng: 115.6, spd: 20.4, hdg: 90, status: "READY", subStatus: "HAULING", uptodate: 1 },
  { cn: "HD2", type: "HD", dateTime: "2025-12-24 10:00:00", lat: -3.5, lng: 115.7, spd: 0, hdg: 0, status: "READY", subStatus: "HAULING", uptodate: 0 },
  { cn: "DT1", type: "DT", dateTime: "2026-12-29 10:00:00", lat: 0, lng: 0, spd: 5, status: null, uptodate: 1 }, { cn: "OFA-TL-SIM-01", type: "TL", uptodate: 1 }, { cn: "SRT1", type: "HS", dateTime: "2026-12-29 10:00:00", lat: -3.5, lng: 115.6, status: "READY", uptodate: 1 }, { cn: "TL9", type: "TL", lat: -3.5, lng: 115.6, spd: 243, uptodate: 0 }];
const MESIN = [{ codeName: "SRT1", dateTime: "2026-12-29 10:00:05", fuelLevel: 53, batterySoC: 72.5, fuelRate: 57.8 }, { codeName: "SRT1", dateTime: "2026-12-29 10:00:01", fuelLevel: 54, batterySoC: 73 }];
const MON = [{ codeName: "HD1", type: "HD", model: "HD785-7", unitStatus: "READY - Hauling" }, { codeName: "HD3", type: "HD", model: "HD785-7", unitStatus: null }, { codeName: "HD4", type: "HD", unitStatus: "Breakdown" }];
const kotak = (a) => [[[115.6 - a, -3.5 - a], [115.6 + a, -3.5 - a], [115.6 + a, -3.5 + a], [115.6 - a, -3.5 + a], [115.6 - a, -3.5 - a]]];
const TITIK = [{ name: "E1_", category: "Front", type: "Point", enable: null, coordinates: [115.6, -3.5], geom: { type: "Polygon", coordinates: kotak(0.001) } },
  { name: "PIT", category: "PIT", type: "Polygon", enable: true, coordinates: kotak(0.01), geom: null }, { name: "T", category: "Trigger", type: "Polygon", enable: true, coordinates: kotak(0.0001), geom: null }];
const RUAS = [{ the_geom: { type: "LineString", coordinates: [[115.6, -3.5], [115.61, -3.51]] } }, { the_geom: null }];

function ofaPalsu({ terima = true } = {}) {
  const s = { login: 0, get: 0, sesi: "", form: null, mati: false, bbm: null };
  s.fetch = async (url, o = {}) => {
    if (s.mati) throw new TypeError("fetch failed");
    if (url === "https://ofa.ppa-bib.net/" && o.method !== "POST") return new Response(FORM);
    if (url === "https://ofa.ppa-bib.net/") { s.login++; s.form = o.body; s.sesi = "tok" + s.login; return new Response(null, { status: terima ? 303 : 200, headers: terima ? { "Set-Cookie": `access=${s.sesi}; Path=/; HttpOnly` } : {} }); }
    s.get++;
    if (!s.sesi || o.headers.Cookie !== "access=" + s.sesi) return new Response("{}", { status: 401 });
    const p = url.split("/hpr/v2")[1];
    if (p.includes("machine-health")) { s.url = p; if (s.bbm) return s.bbm(); }
    return Response.json({ data: p.startsWith("/map/point") ? TITIK : p.startsWith("/map/path-segment") ? RUAS : p.includes("machine-health") ? MESIN : p.includes("monitoring") ? MON : POS });
  };
  return s;
}
const env = { OFA_NRP: "1", OFA_PASS: "rahasia" };

test("form login: hanya input tersembunyi milik form, nilai di-unescape", () => {
  assert.deepEqual(ofaHidden(FORM), [["$ACTION_REF_1", ""], ["$ACTION_1:0", '{"id":"abc"}']]);
  assert.equal(ofaHidden("<html></html>"), null);
});
test("gabung unit: semua jenis ikut, simulator dibuang, data lama bukan Ready, tanpa status jadi Aktif", () => {
  const u = ofaUnit(POS, MON, Date.parse("2026-12-29T10:05:00+08:00")), m = Object.fromEntries(u.map((x) => [x.unit, x]));
  assert.deepEqual(u.map((x) => [x.unit, x.jenis, x.kelompok]), [["DT1", "DT", "AKTIF"], ["HD1", "HD", "READY"], ["HD2", "HD", "OFF"], ["HD3", "HD", "OFF"], ["HD4", "HD", "DOWN"], ["SRT1", "HS", "READY"], ["TL9", "TL", "OFF"]]);
  assert.equal(ofaUnit(POS, MON, Date.parse("2026-12-29T11:00:00+08:00")).find((x) => x.unit === "HD1").kelompok, "OFF", "posisi sejam lalu bukan Ready");
  assert.equal(m.HD3.lat, null); assert.equal(m.DT1.lat, null, "0,0 bukan posisi"); assert.equal(m.TL9.kecepatan, null); assert.equal(m.HD1.kecepatan, 20.4);
});
test("fuel: baris terbaru per unit, angka tidak masuk akal dibuang, angka terakhir disimpan", () => {
  const m = ofaBbm(MESIN); assert.deepEqual(m.get("SRT1"), { fuel: 53, baterai: 72.5, laju: 57.8, waktu: "2026-12-29 10:00:05" });
  ofaBbm([{ codeName: "SRT1", dateTime: "2026-12-29 10:01:00", fuelLevel: 255, batterySoC: null }, { codeName: "SRT2", dateTime: "2026-12-29 10:01:00", fuelLevel: 0, batterySoC: null }], m);
  assert.equal(m.get("SRT1").fuel, 53); assert.deepEqual(m.get("SRT2"), { fuel: 0, baterai: null, laju: null, waktu: "2026-12-29 10:01:00" });
});
test("peta dirampingkan, lokasi memakai area terkecil", () => {
  const p = ofaPeta(TITIK, RUAS);
  assert.deepEqual(p.area.map((a) => a.nama), ["PIT", "E1"]); assert.equal(p.jalan.length, 1);
  assert.equal(ofaLokasi({ lng: 115.6, lat: -3.5 }, p.area), "E1");
  assert.equal(ofaLokasi({ lng: 115.605, lat: -3.5 }, p.area), "PIT");
  assert.equal(ofaLokasi({ lng: 116, lat: -3.5 }, p.area), "");
});
test("login sekali untuk tarikan bersamaan, cache pendek, login ulang saat sesi habis", async () => {
  let t = 1e6; const s = ofaPalsu(), c = ofaClient({ env, fetchImpl: s.fetch, now: () => t });
  await Promise.all([c.unit(), c.unit(), c.peta()]);
  assert.equal(s.login, 1); assert.equal(s.get, 4); assert.equal(s.form.get("nrp"), "1"); assert.equal(s.form.get("$ACTION_1:0"), '{"id":"abc"}');
  await c.unit(); assert.equal(s.get, 4, "dari cache");
  s.sesi = "ganti"; t += 20e3;
  // stale-while-revalidate: data lama langsung kembali, login ulang jalan di latar
  assert.equal((await c.unit()).at, 1e6, "poll tidak menunggu tarikan OFA");
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  assert.equal((await c.unit()).isi.length, 7); assert.equal(s.login, 2, "dua 401 bersamaan cukup satu login ulang");
});
test("OFA mati sebentar: data terakhir dipakai, lewat 10 menit jadi galat", async () => {
  let t = 1e6; const s = ofaPalsu(), c = ofaClient({ env, fetchImpl: s.fetch, now: () => t });
  await c.unit(); s.mati = true; t += 60e3;
  assert.equal((await c.unit()).at, 1e6); t += 11 * 60e3;
  await assert.rejects(c.unit(), (e) => e instanceof OfaError && /tidak bisa dihubungi/.test(e.message));
});
test("akun ditolak: tidak dicoba terus, kata sandi tidak ikut di pesan", async () => {
  let t = 1e6; const s = ofaPalsu({ terima: false }), c = ofaClient({ env, fetchImpl: s.fetch, now: () => t });
  await assert.rejects(c.unit(), (e) => /ditolak/.test(e.message) && !/rahasia/.test(e.message));
  for (let i = 0; i < 20; i++) { t += 30e3; await assert.rejects(c.unit()); }
  assert.equal(s.login, 1); t += 6 * 60e3; await assert.rejects(c.unit()); assert.equal(s.login, 2);
  await assert.rejects(ofaClient({ env: {}, fetchImpl: s.fetch }).unit(), (e) => e.code === 503);
});
test("router: wajib login, mode Receiving ditolak, galat OFA jadi pesan", async () => {
  const s = ofaPalsu(), dipakai = [], wrap = (f) => f, auth = () => { dipakai.push(1); return (q, r, n) => n(); };
  const jalan = async (client, path, user = {}) => { const r = ofaRouter({ auth, wrap, client }), h = r.stack.find((l) => l.route.path === path).route.stack[1].handle, o = { code: 200 };
    await h({ user, query: {} }, { set() { return this; }, status(c) { o.code = c; return this; }, json(j) { o.body = j; return this; } }); return o; };
  const c = ofaClient({ env, fetchImpl: s.fetch }), a = await jalan(c, "/unit", { mode: "GENERAL", role: "ADMIN" });
  assert.equal(dipakai.length, 2); const m = Object.fromEntries(a.body.unit.map((x) => [x.unit, x])); assert.equal(m.HD1.lokasi, "E1"); assert.equal(m.HD1.bbm, null); assert.equal(m.SRT1.bbm.fuel, 53);
  assert.match(decodeURIComponent(s.url), /srt\/machine-health\?startDate=\d{4}-\d\d-\d\d \d\d:\d\d:\d\d&endDate=/);
  assert.equal((await jalan(ofaClient({ env: {}, fetchImpl: s.fetch }), "/unit", { mode: "GENERAL", role: "ADMIN" })).code, 503);
  // ?kode= hanya unit itu (detail tidak mengunduh semua unit), normalisasi tanda hubung
  const r2 = ofaRouter({ auth, wrap, client: c }), h2 = r2.stack.find((l) => l.route.path === "/unit").route.stack[1].handle, o2 = {};
  await h2({ user: { mode: "GENERAL", role: "ADMIN" }, query: { kode: "hd-1,SRT1" } }, { set() { return this; }, status() { return this; }, json(j) { o2.body = j; return this; } });
  assert.deepEqual(o2.body.unit.map((x) => x.unit), ["HD1", "SRT1"]);
});
test("fuel gagal atau lambat: status unit tetap keluar", async () => {
  for (const bbm of [() => new Response("x", { status: 500 }), () => new Promise(() => {})]) {
    const s = ofaPalsu(); s.bbm = bbm; const r = ofaRouter({ auth: () => (q, r2, n) => n(), wrap: (f) => f, client: ofaClient({ env, fetchImpl: s.fetch }), tungguBbm: 20 }); let o;
    await r.stack.find((l) => l.route.path === "/unit").route.stack[1].handle({ user: { mode: "GENERAL", role: "ADMIN" } }, { set() { return this; }, status() { return this; }, json(j) { o = j; } });
    assert.equal(o.unit.length, 7); assert.ok(o.unit.every((u) => u.bbm === null));
  }
});
test("menu, skrip, rute, dan route server terpasang", () => {
  const rd = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8"), html = rd("public/index.html"), app = rd("public/js/main.js"), sv = rd("src/server.js");
  assert.match(html, /class="sb-it gen-only" data-p="fu-peta-hd" data-m="fuel"/); assert.match(html, /src="\/fc-ofa\.js\?v=/);
  assert.match(app, /if\(p==='fu-peta-hd'\)\{ pgPetaHd\(\); return; \}/); assert.match(app, /page==='fu-peta-hd'/);
  assert.match(sv, /app\.use\("\/api\/ofa", ofaRouter\(\{ auth, wrap \}\)\)/); assert.match(sv, /app\.get\("\/fc-ofa\.js"/);
  const ofa = rd("public/fc-ofa.js");
  assert.match(ofa, /filter:\[\],jenis:\[\]/, "filter jenis dan status berupa daftar, bisa pilih lebih dari 1");
  assert.match(ofa, /type="checkbox"/); assert.match(ofa, /OFA\.jenis\.indexOf\(u\.jenis\)>=0/);
  assert.match(ofa, /OFA\.filter\.indexOf\(u\.kelompok\)>=0/);
  assert.doesNotMatch(ofa, /<select id="ofaJ"/, "jenis bukan dropdown 1 pilihan lagi");
});
