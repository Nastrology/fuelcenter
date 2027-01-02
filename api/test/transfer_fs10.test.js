// Transfer FS10 (Ocep, 30 Des 2026): sidebar baru di bawah Transfer Stock, khusus
// transfer masuk maintank FS11-FS15 ke FS10. Menu lain tetap, receiver tidak berubah.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const rd = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const html = rd("../public/index.html"), app = rd("../public/js/main.js"), recv = rd("../public/fc-recv.js");

test("sidebar: Transfer FS10 disembunyikan (31 Des 2026), route tetap", () => {
  const i = html.indexOf('data-p="fu-trf"'), j = html.indexOf('data-p="fu-trf-fs10"');
  assert.ok(i >= 0 && j > i);
  assert.ok(html.slice(i, j).indexOf("data-p=") === html.slice(i, j).lastIndexOf("data-p="), "tidak ada menu lain di antaranya");
  assert.match(html, /class="sb-it gen-only nav-hide hidden" data-p="fu-trf-fs10" data-m="fuel" data-l="Transfer FS10"/);
  assert.match(app, /\['Transfer & Stok',\['fu-trf','fu-stock','fu-jalur','fu-simulasi'\]\]/);
  // menu lama tetap ada
  for (const p of ["fu-trf", "fu-stock", "fu-jalur", "fu-simulasi", "fu-belum-terkirim"])
    assert.ok(html.includes(`data-p="${p}"`), p);
});

test("halaman: hanya transfer masuk FS11-FS15 ke FS10, bukan PO/pengeluaran", () => {
  assert.match(app, /'fu-trf-fs10':pgTrfFs10/);
  assert.match(app, /function pgTrfFs10\(\)/);
  assert.match(app, /String\(r\.KE\|\|''\)\.trim\(\)\.toUpperCase\(\)==='FS10'&&\/\^FS1\[1-5\]\$\//);
  assert.match(app, /apiFuelList',S\.token,'TRANSFER'/);
  assert.doesNotMatch(app.slice(app.indexOf("function pgTrfFs10()"), app.indexOf("function pgJalur()")), /PENERIMAAN|BONGKAR/);
});

test("receiver aman: Transfer FS10 tidak masuk tab/halaman penerima", () => {
  assert.doesNotMatch(recv, /fu-trf-fs10/);
  assert.match(recv, /\['fu-trf', 'TRANSFER STOCK'\]/); // tab transfer-receiving Claudia tetap
});

test("kolom persis nanas, tanpa flow", () => {
  const seg = app.slice(app.indexOf("function pgTrfFs10()"), app.indexOf("function pgJalur()"));
  assert.match(seg, /<th>Tanggal<\/th><th>Shift<\/th><th>Dari<\/th><th>Ke<\/th><th>Jalur<\/th><th class="r">qty penerimaan<\/th>/);
  assert.doesNotMatch(seg, /Flow awal|Flow akhir|Loncat|START_FLOW|END_FLOW|_jump/);
});

test("form transfer: Start/End angka asli, QTY negatif merah + peringatan kebalik, Simpan mati", () => {
  const seg = app.slice(app.indexOf("function trfForm(r)"), app.indexOf("/* ================== REPORT TRANSAKSI REFUELING"));
  assert.match(seg, /\$\('#tS'\)\.type='text'; \$\('#tE'\)\.type='text'/);
  assert.doesNotMatch(seg, /#tS'\)\.type='password'|#tE'\)\.type='password'/);
  assert.match(seg, /id="tQWarn"/);
  assert.match(seg, /mungkin kebalik\. Qty = End − Start = /);
  assert.match(seg, /Tidak bisa Simpan/);
  assert.match(seg, /bt\.disabled=bad/);
  assert.match(seg, /flowNum/);
  assert.match(html, /main\.js\?v=20270101ms1/);
});
