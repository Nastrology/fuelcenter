// Live report 2026-12-26: Dashboard + Stock Tangki auto-refresh 15 detik, web umum saja.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("auto-refresh 15 detik hanya Dashboard dan Stock Tangki", () => {
  assert.match(app, /var LIVE_MS=15000/);
  assert.match(app, /setInterval\(liveTick,LIVE_MS\)/);
  assert.match(app, /S\.page!=='dash'&&S\.page!=='fu-stock'/);
  assert.match(app, /id="dsLive"/);
  assert.match(app, /id="stLive"/);
});

test("akun penerimaan/transfer/operator tidak disentuh live report", () => {
  assert.match(app, /if\(S\.mode&&S\.mode!=='GENERAL'\) return false;/);
  assert.doesNotMatch(app, /liveTick[\s\S]{0,400}fu-recv/);
});

test("live berhenti saat tab sembunyi, modal terbuka, atau isi filter", () => {
  assert.match(app, /document\.hidden/);
  assert.match(app, /#modalRoot \.modal/);
  assert.match(app, /INPUT\|SELECT\|TEXTAREA/);
});

test("dashboard live ambil data baru tanpa reload halaman; selisih sounding-adm tampil", () => {
  assert.match(app, /liveBusy=true; rcClear\(\);/);
  assert.match(app, /run\('apiDashboard',S\.token,rg\[0\],rg\[1\]\)/);
  assert.match(app, /Selisih \(aktual − administrasi\)/);
});

test("cache live report 20261229su", () => {
  assert.match(html, /main\.js\?v=20261229su/);
});
