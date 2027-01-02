import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
const css = read("css/theme.css");
const js = read("js/theme.js");
const html = read("index.html");
const rekap = read("fc-rekapdaily.js");

test("scroll tabel semua menu seperti Sarana, cache sc1", () => {
  assert.match(html, /css\/theme\.css\?v=20270101ds1/);
  assert.match(html, /js\/theme\.js\?v=20270101ds1/);
  assert.match(css, /@media screen\{[\s\S]*#page \.tbl-wrap,#modalRoot \.tbl-wrap\{[^}]*max-height:min\(560px,70vh\)!important;[^}]*overflow:auto!important;/);
  assert.match(css, /#page \.tbl-wrap thead th,#modalRoot \.tbl-wrap thead th\{[^}]*top:0!important;z-index:5;/);
  assert.match(css, /#page \.tbl-wrap table,#modalRoot \.tbl-wrap table\{background:var\(--card\)\}/);
});

test("tabel tanpa wrapper dibungkus otomatis, preview/print dilewati", () => {
  assert.match(js, /wrap\.className='tbl-wrap fc-scroll-auto'/);
  assert.match(js, /table\.closest\('\.tbl-wrap,table,\.bx-pv,\.pg,\.print-area,#printArea/);
  assert.match(js, /new MutationObserver\(schedule\)\.observe\(root,\{childList:true,subtree:true\}\)/);
});

test("Closing Stock Rekap Daily ikut scroll walau inline full-height", () => {
  assert.equal((rekap.match(/rkd-tbl-full/g) || []).length, 2);
  assert.match(rekap, /CLOSING STOCK/);
  // CSS !important di atas mengalahkan inline max-height:none/overflow-y:visible.
  assert.match(css, /max-height:min\(560px,70vh\)!important/);
  assert.match(css, /overflow:auto!important/);
});

test("print tetap full, tidak terpotong scroll screen", () => {
  assert.match(css, /@media print\{[\s\S]*\.tbl-wrap\{max-height:none;overflow:visible\}/);
});
