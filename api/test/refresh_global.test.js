// Refresh global cache 20261230l: satu tombol header samping notifikasi,
// hanya web General; refresh halaman aktif tanpa reload / balik Dashboard.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../public/css/main.css", import.meta.url), "utf8");
const slahd = fs.readFileSync(new URL("../public/fc-slahd.js", import.meta.url), "utf8");
const fn = app.slice(app.indexOf("function fcRefreshPage(){"), app.indexOf("/* Pengingat update APK"));

test("cache refresh global 20261230l, akhiran cov/egress tetap", () => {
  assert.match(html, /main\.js\?v=20270101ddisc1/);
  assert.match(html, /theme\.css\?v=20270101sc1/);
  assert.match(html, /fc-chat\.js\?v=20261229siegress/);
  assert.doesNotMatch(html, /20261227n/);
});

test("satu tombol Refresh header di samping notifikasi, ikon line, hanya General non-Operator", () => {
  assert.match(app, /S\.mode==='GENERAL'&&String\(S\.user\.role\|\|''\)\.toUpperCase\(\)!=='OPERATOR'/);
  assert.match(app, /fcNotifStart\(\); fcRefreshStart\(\);/);
  assert.match(app, /top\.insertBefore\(b,notif\|\|user\|\|null\)/);
  assert.match(app, /id='fcRefreshBtn'|id="fcRefreshBtn"|b\.id='fcRefreshBtn'/);
  assert.match(app, /aria-label','Refresh halaman ini'/);
  assert.match(css, /\.fc-refresh-btn\.spin svg\{animation:fcRefreshSpin/);
  assert.doesNotMatch(app, /id="rvRefresh"/);
  assert.doesNotMatch(slahd, /slahdRefresh/);
});

test("klik refresh halaman aktif, bukan location.reload dan bukan goPage dashboard", () => {
  assert.match(fn, /var page=S\.page/);
  assert.match(fn, /page==='fu-recv'.*F\.recvRefresh\(\)/s);
  assert.match(fn, /page==='dash'.*apiDashboard/s);
  assert.match(fn, /page==='fu-stock'.*pgFStock\(\)/s);
  assert.match(fn, /apiFuelRefresh/);
  assert.doesNotMatch(fn, /location\.reload|goPage\('dash'\)/);
});

test("filter, isian, details, dan scroll dipertahankan; modal/file menunda refresh", () => {
  assert.match(app, /function fcRefreshSnapshot\(\)/);
  assert.match(app, /snap=\{y:window\.scrollY,x:window\.scrollX/);
  assert.match(app, /querySelectorAll\('input,select,textarea'\)/);
  assert.match(app, /window\.scrollTo\(snap\.x\|\|0,snap\.y\|\|0\)/);
  assert.match(fn, /#modalRoot \.modal/);
  assert.match(fn, /Tutup form dulu, baru Refresh\. Isianmu tidak diubah\./);
  assert.match(fn, /input\[type="file"\]/);
  assert.match(fn, /FC_REFRESH\.busy=true/);
  assert.match(fn, /btn\.disabled=true/);
});

test("Penerimaan lewat global tetap muat daftar, draft, unit, dan Validasi GR SAP", () => {
  assert.match(app, /F\.recvRefresh=function\(\)\{ rcClear\(\); FCdraftLoad\(\);/);
  assert.match(app, /FCnpDraftLoad/);
  assert.match(app, /apiFuelList',S\.token,'PENERIMAAN',r0\[0\],r0\[1\]/);
  assert.match(app, /loadUnits\(force\)/);
  assert.match(app, /apiGrSapList',S\.token,r0\[0\],r0\[1\]/);
});

test("menu tidak berubah: Belum Terkirim tetap di Pengeluaran", () => {
  assert.match(app, /\['Pengeluaran',\['fu-rekap-daily','fu-sarana','fu-belum-terkirim','tg:Laporan Fuel','fu-refuel-report','fu-ft','fu-cleanliness','fu-discrepancy','fu-stock-bib','fu-flowmeter-ft']\]/);
  assert.match(html, /data-p="fu-belum-terkirim" data-m="fuel" data-l="Belum Terkirim"/);
});
