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
  "fu-jalur", "fu-sla", "bulanan", "daily", "ft", "unit", "belum", "tp-1", "tp-4", "tp-8", "tp-9", "tp-10", "tp-11", "tp-12", "tp-22", "tp-23",
  "tp-24", "tp-25", "tp-26", "tp-27", "tp-28", "tp-29", "tp-32", "upload", "master", "fu-unit",
  "fu-master", "fu-setting", "fu-users", "fu-db"];

test("every old page still has a button in the sidebar", () => {
  for (const p of OLD_PAGES) assert.match(nav, new RegExp(`data-p="${p}"`), p);
});

test("the sidebar shows 27 entries (17 from the plan plus the two VPS dashboards plus Monitoring Jalur plus Simulasi Maintank plus Monitoring PO plus Report Transaksi Refueling plus Kelengkapan FT; Form Refueling lives in Berita Acara): direct page buttons plus one header per tab group", () => {
  const groups = (nav.match(/<div class="tg[ "]/g) || []).length;
  const inGroups = (nav.match(/<div class="tg-pages">[\s\S]*?<\/div>/g) || []).join("");
  const rcvOnly = (nav.match(/class="sb-it rcv-only" data-p="/g) || []).length; // menu khusus Mode Receiving, tersembunyi di Mode General
  assert.equal(rcvOnly, 2);
  const direct = (nav.match(/data-p="/g) || []).length - (inGroups.match(/data-p="/g) || []).length - rcvOnly;
  assert.equal(direct + groups, 27);
});

test("tab groups hold Harian, Presisi, Berita Acara and Pengaturan, and all 18 BA pages are tabs (16 kept 14 Dec + BAST PO Kapal 20 Dec + Form Refueling 23 Dec)", () => {
  for (const l of ["Laporan Harian", "Presisi", "Berita Acara", "Pengaturan"]) assert.match(nav, new RegExp(`class="tg[^"]*" data-l="${l}"`), l);
  assert.equal((nav.match(/data-p="tp-/g) || []).length, 18);
  assert.match(nav, /data-p="tp-rekapan"[^>]*data-t="Form Refueling">FORM REFUELING</);
  assert.doesNotMatch(nav, /Approval Rekapan/);
  assert.equal((nav.match(/data-p="tp-\d+"[^>]*data-t="/g) || []).length, 16);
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
