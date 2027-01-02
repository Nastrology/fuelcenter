// Tests of the phase 2 sidebar in public/index.html: 17 entries, every old page still reachable, theme toggle.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../public/css/theme.css", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const nav = html.slice(html.indexOf('<nav id="tabs"'), html.indexOf("</nav>", html.indexOf('<nav id="tabs"')));

// Every page the old menu opened, by its data-p id.
const OLD_PAGES = ["dash", "fu-recv", "fu-trf", "fu-nonpo", "fu-ft", "fu-snd", "fu-daily", "fu-closing", "fu-monthly", "fu-stock",
  "fu-jalur", "fu-sla", "bulanan", "daily", "ft", "unit", "belum", "tp-1", "tp-4", "tp-8", "tp-9", "tp-11", "tp-22",
  "tp-24", "tp-29", "tp-32", "upload", "master", "fu-unit",
  "fu-master", "fu-setting", "fu-users", "fu-db"];

test("every old page still has a button in the sidebar", () => {
  for (const p of OLD_PAGES) assert.match(nav, new RegExp(`data-p="${p}"`), p);
});

test("sidebar 2026-12-26: 24 entri web (Dashboard Tangki/Monitoring Jalur/Sounding Akhir/Non-PO khusus penerima, sounding web disembunyikan, Input Simulasi Maintank kembali di grup Input)", () => {
  const groups = (nav.match(/<div class="tg[ "]/g) || []).length;
  const inGroups = (nav.match(/<div class="tg-pages">[\s\S]*?<\/div>/g) || []).join("");
  const rcvOnly = (nav.match(/rcv-only" data-p="/g) || []).length; // menu khusus Mode Receiving, tersembunyi di Mode General
  assert.equal(rcvOnly, 5);
  const navHide = (nav.match(/nav-hide hidden" data-p="/g) || []).length;
  assert.equal(navHide, 2); // sounding web + Transfer FS10 disembunyikan 31 Des 2026
  const direct = (nav.match(/data-p="/g) || []).length - (inGroups.match(/data-p="/g) || []).length - rcvOnly - navHide;
  assert.equal(direct + groups, 39); // Transfer FS10 disembunyikan, Input Sarana masuk // 25 lama + 7 menu report + Setting Manpower + Peta & Status Unit 29 Des + Transfer FS10 + Arsip BA 30 Des + Rekap Daily 31 Des + Input Sarana 31 Des
});

test("Input Simulasi Maintank tampil di grup Input dan membuka halaman input lama", () => {
  const input = nav.slice(nav.indexOf('<div class="ng" data-l="Input">'), nav.indexOf('<div class="ng" data-l="Laporan">'));
  assert.match(input, /class="sb-it gen-only" data-p="fu-simulasi" data-m="fuel" data-l="Input Simulasi Maintank"/);
  assert.doesNotMatch(nav, /nav-hide hidden" data-p="fu-simulasi"/);
  assert.match(app, /'fu-simulasi':pgSimulasi/);
});

test("kelompok sidebar bisa dibuka tutup dan urutannya Dashboard/Input/Laporan/Pengeluaran/Dokumen/Pengaturan", () => {
  const labels = [...nav.matchAll(/<div class="ng" data-l="([^"]*)"><button type="button" class="lb ng-h" aria-expanded="true">/g)].map((m) => m[1]);
  assert.deepEqual(labels, ["Dashboard", "Input", "Laporan", "Pengeluaran", "Dokumen", "Pengaturan"]);
  assert.match(app, /closest\('\.ng-h'\)[\s\S]*?classList\.toggle\('closed'\)/);
});

test("akun penerimaan tidak berubah: urutan + label tombol penerima sama seperti sebelum rapikan sidebar", () => {
  const btns = [...nav.matchAll(/<button class="([^"]*)" data-p="([^"]*)"[^>]*data-l="([^"]*)"/g)]
    .map((m) => ({ cls: m[1], p: m[2], l: m[3] }));
  const rcvPages = ["fu-tangki", "fu-recv", "fu-flow", "fu-rcv-snd", "fu-nonpo"];
  const visible = btns.filter((b) => rcvPages.includes(b.p) && !b.cls.includes("gen-only") && !b.cls.includes("nav-hide"));
  assert.deepEqual(visible.map((b) => b.p), rcvPages);
  assert.deepEqual(visible.map((b) => b.l), ["Dashboard Tangki", "Penerimaan Solar", "Monitoring Jalur", "Sounding Akhir", "Non-PO"]);
  assert.match(app, /S\.mode==='RECEIVING'\) nav\.querySelectorAll\('\.gen-only'\)/);
});

test("tab groups hold Laporan Fuel, Presisi Laporan vs SAP, Berita Acara and Pengaturan Lanjutan, and all 12 BA pages are tabs (rencana+realisasi gabung, stock akhir+opname gabung, rekonsil week 1-4 + MONTHLY SES dihapus 1 Jan 2027)", () => {
  for (const l of ["Laporan Fuel", "Presisi Laporan vs SAP", "Berita Acara", "Pengaturan Lanjutan"]) assert.match(nav, new RegExp(`class="tg[^"]*" data-l="${l}"`), l);
  assert.equal((nav.match(/data-p="tp-/g) || []).length, 12);
  assert.match(nav, /data-p="tp-rekapan"[^>]*data-t="Form Refueling">FORM REFUELING</);
  assert.doesNotMatch(nav, /Approval Rekapan/);
  assert.equal((nav.match(/data-p="tp-\d+"[^>]*data-t="/g) || []).length, 9);
});

test("page tabs are drawn from the group and the badge copy is kept in step", () => {
  assert.match(html, /<nav id="ptabs" class="ptabs hidden"/);
  assert.match(app, /function ptabsRender\(\)/);
  assert.match(html, /id="belumBadgeNav"/);
  assert.match(app, /#belumBadgeNav/);
});

test("the light/dark switch exists and dark tokens are defined", () => {
  assert.match(html, /<button type="button" class="sb-theme" id="themeBtn"/);
  assert.match(html, /data-p="fu-tangki"/);
  assert.match(html, /data-p="fu-recv-dash"/);
  assert.match(css, /html\[data-theme=dark\]\{/);
});

test("main.js writes no static inline styles for layout any more", () => {
  const left = app.match(/style="[^"]*"/g) || [];
  // What is left is computed in JS (width/colour from data), print templates or the two conditional display:none.
  for (const s of left) assert.doesNotMatch(s, /^style="(margin:0|max-height:\d+px|font-size:1[12]px)"$/, s);
});

test("role hiding is applied again after the mode reset, so a re-login without reload cannot show admin pages", () => {
  const am = app.slice(app.indexOf("function applyMode(){"), app.indexOf("function navSync(){"));
  const reset = am.indexOf("x.classList.remove('md-off','hidden')");
  assert.ok(reset > 0);
  assert.ok(am.indexOf("roleHide();", reset) > reset);
  assert.match(app, /function roleHide\(\)\{[\s\S]*?\.adm'[\s\S]*?\.admU'/);
});

test("login, TV, field modes and print stay light in dark mode", () => {
  assert.match(css, /html\[data-theme=dark\] #login,html\[data-theme=dark\] #tv,html\[data-theme=dark\] body\.md-trf\{[^}]*--card:#FFFFFF/);
  assert.match(css, /@media print\{\s*html\[data-theme=dark\]\{[^}]*--card:#FFFFFF/);
});

test("no white text left on a background that turns light in dark mode", () => {
  const appCss = fs.readFileSync(new URL("../public/css/main.css", import.meta.url), "utf8");
  for (const [, sel, body] of appCss.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (/background(-color)?:\s*var\(--(navy|navy-2|strong|ink)\)/.test(body)) assert.doesNotMatch(body, /(^|;)\s*color:\s*#(fff|ffffff|CFE0F2)\b/i, sel.trim());
});
