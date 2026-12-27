// Sidebar General cache 20261227r: susunan grup baru hanya memindah node menu yang sama.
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

test("cache sidebar 20261227r, akhiran cov/egress tetap", () => {
  assert.match(html, /main\.js\?v=20261227r/);
  assert.match(html, /theme\.css\?v=20261227rcov/);
  assert.match(html, /fc-chat\.js\?v=20261227regress/);
  assert.doesNotMatch(html, /20261227n/);
});
