// Filter tabel seperti Excel cache 20261230l: tambahan header kolom saja.
// Tidak ada menu/tabel/kolom/baris/fungsi yang dihapus; filter atas tetap.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../public/css/theme.css", import.meta.url), "utf8");
const code = app.slice(app.indexOf("/* ================== FILTER TABEL"), app.indexOf("/* ================== DATA"));
const pure = code.slice(code.indexOf("function tfltNum"), code.indexOf("function tfltRows"));
const { tfltNum, tfltCmp } = new Function(pure + "; return {tfltNum:tfltNum,tfltCmp:tfltCmp};")();

test("cache filter tabel 20261230l, akhiran cov/egress tetap", () => {
  assert.match(html, /main\.js\?v=20270101ddisc1/);
  assert.match(html, /theme\.css\?v=20270101sc1/);
  assert.match(html, /fc-chat\.js\?v=20261229siegress/);
  assert.doesNotMatch(html, /20261227o/);
});

test("sort numerik Indonesia, persen, tanggal, dan teks", () => {
  assert.equal(tfltNum("1.234.567"), 1234567);
  assert.equal(tfltNum("12,5%"), 12.5);
  assert.equal(tfltNum("-2.838 L"), -2838);
  assert.ok(tfltCmp("9.000", "10.000") < 0);
  assert.ok(tfltCmp("26 Des 2026", "27 Des 2026") < 0);
  assert.ok(tfltCmp("A512", "A533") < 0);
  assert.ok(tfltCmp("", "A512") > 0);
});

test("dropdown Excel: sort, cari, pilih semua, checkbox, Batal/OK, hapus filter", () => {
  for (const s of ["Urutkan naik", "Urutkan turun", "Hapus filter", "Pilih semua", "(kosong)", "data-cancel", "data-ok", "tflt-search", "tflt-list"])
    assert.match(code, new RegExp(s.replace(/[()]/g, "\\$&")));
  assert.match(code, /selected\.length===values\.length/);
  assert.match(code, /st\.filters\[idx\]=selected\.slice\(\)/);
  assert.match(code, /Escape/);
  assert.match(css, /\.tflt-pop\{position:fixed/);
  assert.match(css, /\.tflt-list\{overflow:auto/);
});

test("multi-kolom, baris hanya disembunyikan sementara, clear mengembalikan semua", () => {
  assert.match(code, /active\.every\(function\(k\)/);
  assert.match(code, /r\.classList\.toggle\('tflt-hide',!show\)/);
  assert.match(code, /st\.filters=\{\}; st\.sort=null; tfltApply\(table\)/);
  assert.doesNotMatch(code, /\.remove\(\)[^;]*row|tbody\.innerHTML|deleteRow/);
});

test("total/footer aman dan diberi tanda hasil filter", () => {
  assert.match(code, /hasil filter/);
  assert.match(code, /rata\|average\|coverage\|ketahanan\|utilisasi\|presisi/);
  assert.match(code, /cell\.dataset\.tfltOrig/);
  assert.match(code, /Filter aktif:/);
});

test("hanya General non-Operator; form/print/kalender/receiver dilewati", () => {
  assert.match(code, /S\.mode==='GENERAL'/);
  assert.match(code, /OPERATOR/);
  assert.match(code, /#page table,#modalRoot table/);
  assert.match(code, /ba-doc,\.print/);
  assert.match(code, /input,select,textarea/);
  assert.match(css, /@media print\{\.tflt-btn,\.tflt-status,\.tflt-pop\{display:none!important\}\.tflt-hide\{display:table-row!important\}\}/);
});

test("filter bertahan saat tabel sama dirender ulang dan filter atas tidak disentuh", () => {
  assert.match(code, /TFLT_STATE\[key\]/);
  assert.match(code, /S\.page\|\|''.*tfltTitle\(table\).*sig/s);
  assert.match(code, /MutationObserver/);
  assert.doesNotMatch(code, /monthSel|dsRng|recvRefresh|goPage|location\.reload/);
});

test("tidak ada yang dihapus: menu dan nama kolom FT tetap", () => {
  assert.match(app, /\['Pengeluaran',\['fu-rekap-daily','fu-sarana','fu-belum-terkirim','tg:Laporan Fuel','fu-refuel-report','fu-ft','fu-cleanliness','fu-discrepancy','fu-stock-bib','fu-flowmeter-ft']\]/);
  assert.match(html, /data-p="fu-belum-terkirim" data-m="fuel" data-l="Belum Terkirim"/);
  assert.doesNotMatch(code, /No\. lambung truk/);
  assert.match(app, /NAV_GENERAL/);
});
