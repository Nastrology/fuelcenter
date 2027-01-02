// Sidebar General cache 20261230l: susunan grup baru hanya memindah node menu yang sama.
// Tidak ada menu yang di-hide/dihilangkan; Receiving/Transfer/Operator memakai susunan asli.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const nav = html.slice(html.indexOf('<nav id="tabs"'), html.indexOf("</nav>", html.indexOf('<nav id="tabs"')));

function navGeneral() {
  const start = app.indexOf("var NAV_GENERAL=[");
  const end = app.indexOf("];", start);
  assert.ok(start >= 0 && end > start, "NAV_GENERAL ada");
  return Function(`return ${app.slice(start + "var NAV_GENERAL=".length, end + 1)}`)();
}

function menuGeneralDiLuarPengaturan() {
  const sebelumPengaturan = nav.slice(0, nav.indexOf('<div class="ng" data-l="Pengaturan">'));
  const keys = [];
  for (const m of sebelumPengaturan.matchAll(/<button class="([^"]*)" data-p="([^"]*)"/g)) {
    if (!m[1].includes("sb-it") || m[1].includes("rcv-only") || m[1].includes("nav-hide")) continue;
    keys.push(m[2]);
  }
  for (const m of sebelumPengaturan.matchAll(/<div class="tg[^"]*" data-l="([^"]*)"/g)) {
    keys.push(`tg:${m[1]}`);
  }
  return keys;
}

test("setiap menu General di luar Pengaturan terdaftar tepat sekali di NAV_GENERAL", () => {
  const terdaftar = navGeneral().flatMap(([, keys]) => keys);
  const menu = menuGeneralDiLuarPengaturan();
  assert.equal(terdaftar.length, menu.length, "jumlah menu sebelum/sesudah sama");
  assert.equal(new Set(terdaftar).size, terdaftar.length, "tidak ada menu terdaftar dobel");
  assert.deepEqual([...terdaftar].sort(), [...menu].sort(), "tidak ada menu hilang atau bertambah");
});

test("Belum Terkirim tetap ada di grup Pengeluaran dan halamannya bisa dibuka", () => {
  const pengeluaran = navGeneral().find(([grup]) => grup === "Pengeluaran");
  assert.ok(pengeluaran, "grup Pengeluaran ada");
  assert.equal(pengeluaran[1].filter((k) => k === "fu-belum-terkirim").length, 1);
  assert.deepEqual(pengeluaran[1], ["fu-rekap-daily","fu-sarana","fu-belum-terkirim","tg:Laporan Fuel","fu-refuel-report","fu-ft","fu-cleanliness","fu-discrepancy","fu-stock-bib", "fu-flowmeter-ft"], "urutan Pengeluaran: Rekap Daily, Input Sarana, Belum Terkirim, Laporan Fuel, Report Transaksi, Rekap Fuel Transaksi, Cleanliness, Discrepancy");
  assert.match(nav, /data-p="fu-belum-terkirim" data-m="fuel" data-l="Belum Terkirim"/);
  assert.match(nav, /<span>Belum Terkirim<\/span>/);
  assert.match(app, /'fu-belum-terkirim':pgBelumTerkirim/);
  assert.match(app, /function pgBelumTerkirim\(\)/);
});

test("nama Dashboard Simulasi Maintank dan Input Simulasi Maintank tetap", () => {
  assert.match(nav, /data-p="fu-dash-simulasi" data-m="fuel" data-l="Dashboard Simulasi Maintank"/);
  assert.match(nav, /data-p="fu-simulasi" data-m="fuel" data-l="Input Simulasi Maintank"/);
  const terdaftar = navGeneral().flatMap(([, keys]) => keys);
  assert.ok(terdaftar.includes("fu-dash-simulasi"));
  assert.ok(terdaftar.includes("fu-simulasi"));
});

test("susunan baru hanya untuk General non-Operator; susunan asli dipulihkan dulu", () => {
  assert.match(app, /navSusun\(S\.mode==='GENERAL'&&String\(\(S\.user&&S\.user\.role\)\|\|''\)\.toUpperCase\(\)!=='OPERATOR'\);/);
  const fn = app.slice(app.indexOf("function navSusun(general){"), app.indexOf("function applyMode(){"));
  assert.match(fn, /NAV_ASAL\.forEach\(function\(x\)\{ nav\.appendChild\(x\[0\]\);/);
  assert.match(fn, /if\(!general\) return;/);
  assert.doesNotMatch(fn, /classList\.add\('hidden'\)|style\.display\s*=\s*'none'/);
});

test("cache sidebar 20261230l, akhiran cov/egress tetap", () => {
  assert.match(html, /main\.js\?v=20270102ap4/);
  assert.match(html, /theme\.css\?v=20270101ds1/);
  assert.match(html, /fc-chat\.js\?v=20261229siegress/);
  assert.doesNotMatch(html, /20261227n/);
});

test("nama pendek sidebar General: hanya menu yang ada, data-l asli tetap untuk memulihkan", () => {
  const i = app.indexOf("var NAV_NAMA={"), nama = Function(`return ${app.slice(i + "var NAV_NAMA=".length, app.indexOf("};", i) + 1)}`)();
  assert.deepEqual(nama, { dash: "General", "fu-dash-simulasi": "Simulasi Maintank", "fu-recv-dash": "Penerimaan",
    "fu-jalur": "Monitoring Jalur", "fu-cleanliness": "Cleanliness Filter" });
  for (const [k, asli] of [["dash", "Dashboard"], ["fu-recv-dash", "Dashboard Penerimaan"], ["fu-jalur", "Jalur"], ["fu-cleanliness", "Cleanliness Filter Fuel"]])
    assert.match(nav, new RegExp(`data-p="${k}"[^>]*data-l="${asli}"`));
  assert.match(app, /t\.textContent=general\?NAV_NAMA\[k\]:b\.dataset\.l/);
  assert.deepEqual(navGeneral().map(([g]) => g), ["Dashboard", "Penerimaan", "Transfer & Stok", "Pengeluaran", "Presisi", "Unit & Manpower", "Monitoring SLA All", "Perencanaan & Dokumen"]);
});

test("ikon sidebar General tidak ada yang kembar", () => {
  const i = app.indexOf("var NAV_IKON={"), ikon = Function(`return ${app.slice(i + "var NAV_IKON=".length, app.indexOf("\n};", i) + 2)}`)();
  const semua = [];
  for (const m of nav.matchAll(/<button[^>]*class="(sb-[^"]*)"([^>]*)>\s*<svg[^>]*>(.*?)<\/svg>/gs)) {
    if (/rcv-only|nav-hide/.test(m[1])) continue;
    const p = /data-p="([^"]*)"/.exec(m[2]);
    const key = p ? p[1] : "tg:" + [...nav.slice(0, m.index).matchAll(/<div class="tg[^"]*" data-l="([^"]*)"/g)].at(-1)[1];
    semua.push(ikon[key] || m[3]);
  }
  assert.ok(semua.length >= 33);
  assert.equal(new Set(semua).size, semua.length);
});

test("urutan sidebar Pengeluaran final cache sb tidak mundur", () => {
  const pengeluaran = navGeneral().find(([grup]) => grup === "Pengeluaran");
  assert.deepEqual(pengeluaran[1], ["fu-rekap-daily", "fu-sarana", "fu-belum-terkirim", "tg:Laporan Fuel",
    "fu-refuel-report", "fu-ft", "fu-cleanliness", "fu-discrepancy", "fu-stock-bib", "fu-flowmeter-ft"]);
  assert.match(html, /main\.js\?v=20270102ap4/);
});
