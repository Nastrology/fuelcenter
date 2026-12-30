// Mode RECEIVING penerima lapangan di aplikasi utama berisi Dashboard, Penerimaan Solar, Sounding Akhir (Ringkasan gabung di Dashboard); /terima tetap pintu langsung lama.
// Frontend: matriks menu per mode/role + landing. Backend: guard endpoint menu tersembunyi.
import test from "node:test";
import { pageSource } from "./page_source.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import { receivingModeBlocked, blockReceivingMode } from "../src/util.js";
import { bolehLihatTangki } from "../src/tangki_dashboard.js";

const page = pageSource();
const recvSrc = fs.readFileSync(new URL("../public/fc-recv.js", import.meta.url), "utf8");
const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

// Muat fc-recv.js + potongan MODE_PG/tgModePages dari index.html dengan stub seperlunya.
function frontend(search) {
  const seg = page.match(/var MODE_PG=[\s\S]*?function modeOk\(p\)\{[^}]*\}/)[0];
  const S = { user: null, mode: "GENERAL" };
  const window = { S };
  const calls = { go: [], month: 0 };
  const m = new Function("window", "location", "S", "fuInit", "goPage", "loadMonth", "fail",
    `${recvSrc}\n${seg}\nreturn { MODE_PG, tgModePages, modeOk, FCrecvEnter, FCfieldRecv, FCterimaUrl, auto: () => FCAUTO };`)(
    window, { search }, S,
    () => Promise.resolve({}),
    (p) => calls.go.push(p),
    () => { calls.month++; return Promise.resolve({}); },
    (e) => { throw e; });
  const setUser = (role, mode, boleh_terima) => { S.user = { role, mode, boleh_terima, terima: boleh_terima === true }; S.mode = mode; };
  return { ...m, S, calls, setUser };
}
const tick = () => new Promise((r) => setImmediate(r));

const RCV = ["fu-recv", "fu-trf", "fu-nonpo", "fu-tangki", "fu-flow", "fu-rcv-snd", "fu-closing"]; // menu penerima lapangan + Closing Stock (klik dibuka 29 Des 2026)
const RCV_NON_FIELD = ["fu-tangki", "fu-recv", "fu-flow", "fu-rcv-snd"];
test("menu RECEIVING: menu penerima lapangan + Closing Stock; /terima penerima lapangan tetap bisa Dashboard; mode lain tidak berubah", () => {
  const f = frontend("");
  f.setUser("FUELMAN", "RECEIVING", true);
  assert.deepEqual(f.tgModePages(), RCV);
  assert.equal(f.modeOk("dash"), false);
  assert.equal(f.modeOk("fu-recv"), true);
  assert.equal(f.modeOk("fu-unit"), false);
  f.setUser("SCM", "RECEIVING", false);
  assert.deepEqual(f.tgModePages(), RCV_NON_FIELD);
  f.setUser("VIEWER", "RECEIVING", false);
  assert.deepEqual(f.tgModePages(), RCV_NON_FIELD);
  f.setUser("FUELMAN", "TRANSFER", true);
  assert.deepEqual(f.tgModePages(), ["fu-trf", "fu-ft"]);
  assert.equal(f.modeOk("fu-rcv-sum"), false); // menu penerima tidak dibuka di Mode Transfer
  f.setUser("ADMIN", "GENERAL", false);
  assert.equal(f.tgModePages(), null); // GENERAL: semua menu, kecuali menu khusus penerima
  assert.equal(f.modeOk("fu-tangki"), true);
  assert.equal(f.modeOk("fu-rcv-sum"), false);
  assert.equal(f.modeOk("fu-rcv-snd"), false);
  f.setUser("VIEWER", "GENERAL", false);
  assert.equal(f.tgModePages(), null);

  const t = frontend("?terima=1");
  t.setUser("FUELMAN", "RECEIVING", true);
  assert.deepEqual(t.tgModePages(), RCV); // pintu lama /terima mendarat input, tab DASHBOARD/NON-PO tetap bisa diklik penerima lapangan
  assert.equal(t.modeOk("fu-tangki"), true);
  assert.equal(t.modeOk("fu-nonpo"), true);
  t.setUser("SCM", "RECEIVING", false);
  assert.deepEqual(t.tgModePages(), ["fu-recv"]);
  t.setUser("SCM", "GENERAL", false);
  assert.equal(t.tgModePages(), null); // GENERAL lewat /terima tidak berubah
});

test("landing: penerima ke Dashboard Tangki, /terima langsung input", async () => {
  const f = frontend("");
  f.setUser("FUELMAN", "RECEIVING", true);
  assert.equal(f.FCrecvEnter(), true);
  await tick();
  assert.deepEqual(f.calls.go, ["fu-tangki"]);
  assert.equal(f.auto(), false);

  const t = frontend("?terima=1");
  t.setUser("FUELMAN", "RECEIVING", true);
  assert.equal(t.FCrecvEnter(), true);
  await tick();
  assert.deepEqual(t.calls.go, ["fu-recv"]);
  assert.equal(t.auto(), true);

  const g = frontend("?terima=1");
  g.setUser("SCM", "GENERAL", false);
  assert.equal(g.FCrecvEnter(), true); // /terima: GENERAL pun langsung ke input penerimaan

  const s = frontend("");
  s.setUser("SCM", "RECEIVING", false);
  assert.equal(s.FCrecvEnter(), false); // enterApp yang mengantar ke fu-tangki (pemberitahuan)
  assert.match(page, /if\(S\.mode==='RECEIVING'\)\{ goPage\('fu-tangki'\); return; \}/);
});

test("menu penerima di web utama membuka Input Penerimaan tanpa lewat /terima", () => {
  assert.ok(!page.includes("tgFieldNav"));
  assert.ok(!page.includes("tgBack"));
  assert.match(page, /RECEIVING:\['fu-tangki','fu-recv','fu-flow','fu-rcv-snd'\]/);
  assert.match(recvSrc, /var FCRCV_PAGES = \[\['fu-recv', 'PENERIMAAN SOLAR'\], \['fu-trf', 'TRANSFER STOCK'\], \['fu-nonpo', 'NON-PO'\], \['fu-tangki', 'DASHBOARD'\]\];/);
  assert.doesNotMatch(recvSrc, /Deviasi per PO/);
  assert.doesNotMatch(recvSrc, /Data unit hanya bisa ditambah\/diubah admin/);
  assert.match(page, /data-p="fu-recv" data-m="fuel" data-l="Penerimaan Solar"/);
  assert.match(recvSrc, /FCrcvTabs\('fu-recv'\)/);
  // STAFF/VIEWER RECEIVING: pemberitahuan, bukan panggilan endpoint tangki (guard backend tetap 403 untuk mereka)
  assert.match(page, /Akun ini bukan penerima lapangan/);
  assert.equal(bolehLihatTangki({ role: "SCM", mode: "RECEIVING", boleh_terima: false }), false);
  assert.equal(bolehLihatTangki({ role: "FUELMAN", mode: "RECEIVING", boleh_terima: true }), true);
});

test("backend: blockReceivingMode hanya menolak mode RECEIVING", () => {
  assert.equal(receivingModeBlocked({ mode: "RECEIVING" }), true);
  assert.equal(receivingModeBlocked({ mode: "GENERAL" }), false);
  assert.equal(receivingModeBlocked({ mode: "TRANSFER" }), false);
  assert.equal(receivingModeBlocked(null), false);
  const res = { code: null, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  assert.equal(blockReceivingMode({ user: { mode: "RECEIVING" } }, res), true);
  assert.equal(res.code, 403);
  assert.match(res.body.error, /Dashboard Tangki/);
  assert.equal(blockReceivingMode({ user: { mode: "GENERAL" } }, res), false);
  assert.equal(blockReceivingMode({ user: { mode: "TRANSFER" } }, res), false);
});

test("backend: endpoint menu tersembunyi tertutup untuk RECEIVING, jalur tangki + /terima tetap terbuka", () => {
  const count = (f) => (src(f).match(/blockReceivingMode\(req, res\)/g) || []).length;
  assert.equal(count("report_routes.js"), 9); // grid, ft, daily, closing (pengecualian penerima lapangan), stock, monthly, flow, refuel-report, ft-pengeluaran
  assert.equal(count("presisi.js"), 11); // endpoint presisi/menu tersembunyi (hitung ulang 2026-12-24)
  assert.equal(count("bast.js"), 2); // GET /bast dan file-nya, pindah dari presisi.js
  assert.equal(count("fuel.js"), 4); // tera + tabel generik + monitoring PO (hitung ulang 2026-12-24)
  assert.equal(count("nonpo.js"), 0); // Non-PO kini terbuka untuk penerima lapangan (guard blockNonPoRead sendiri)
  assert.equal(count("ba.js"), 4); // units, units/check, data, docs (tulis BA sudah staff+GENERAL)
  assert.equal(count("setting.js"), 1); // GET setting (sisanya sudah admin+GENERAL)
  // Dashboard Tangki tidak diblokir guard ini; guard-nya sendiri tetap bolehLihatTangki.
  const tangkiRoute = src("report_routes.js").match(/r\.get\("\/tangki"[\s\S]*?\n  \}\)\);/)[0];
  assert.ok(!tangkiRoute.includes("blockReceivingMode"));
  assert.ok(tangkiRoute.includes("bolehLihatTangki"));
  // Jalur input /terima + fuel-web tidak disentuh: receiving router, sync, init/units/gl/jalur-last.
  assert.equal(count("receiving.js"), 0); // POST /units kini guard sendiri: staff GENERAL + penerima lapangan, selain itu 403
  assert.equal(count("sync.js"), 0);
  // Revisi reviewer: 4 endpoint spesifik terverifikasi guard-nya.
  assert.equal(count("server.js"), 2); // GET /api/reports/harian + GET /api/reports/ledger
  for (const [file, route] of [["server.js", '"/api/reports/harian"'], ["server.js", '"/api/reports/ledger"'],
      ]) {
    const seg = src(file).slice(src(file).indexOf(`get(${route}`), src(file).indexOf(`get(${route}`) + 220);
    assert.ok(seg.includes("blockReceivingMode(req, res)"), `${file} ${route}`);
  }
  const unitsPost = src("receiving.js").slice(src("receiving.js").indexOf('r.post("/", auth()'));
  const unitsGuard = unitsPost.slice(0, 700);
  assert.ok(unitsGuard.includes("staffGeneral") && unitsGuard.includes("fieldReceiver(req.user)"), "POST /api/units: staff GENERAL + penerima lapangan");
  assert.ok(unitsGuard.includes('req.user.mode === "RECEIVING"') && unitsGuard.includes("status(403)"), "POST /api/units: RECEIVING tanpa izin tetap 403");
  assert.ok(unitsGuard.includes('req.user.mode === "TRANSFER"'), "POST /api/units: TRANSFER tetap ditolak");
  const unitsGet = src("receiving.js").slice(src("receiving.js").indexOf('r.get("/", auth()'));
  assert.ok(!unitsGet.slice(0, 260).includes("blockReceivingMode"), "GET /api/units tetap terbuka");
  const fuel = src("fuel.js");
  for (const route of ['"/init"', '"/jalur-last"']) {
    const seg = fuel.slice(fuel.indexOf(`r.get(${route}`), fuel.indexOf(`r.get(${route}`) + 400);
    assert.ok(!seg.includes("blockReceivingMode"), route);
  }
});

test("klik tab DASHBOARD penerima tidak mati diam-diam, cache 20261230n", () => {
  assert.match(recvSrc, /modeOk\(b\.dataset\.rcvGo\)/);
  assert.match(recvSrc, /bukan penerima lapangan, dashboard tidak bisa dibuka/);
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /main\.js\?v=20261230n/);
  assert.match(html, /fc-recv\.js\?v=20261230n/);
});
