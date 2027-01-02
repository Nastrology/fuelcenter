import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
const css = read("css/theme.css");
const js = read("js/theme.js");
const html = read("index.html");

test("detail transaksi Show 10-150/All seperti Sarana, cache ds1", () => {
  assert.match(html, /css\/theme\.css\?v=20270101ds1/);
  assert.match(html, /js\/theme\.js\?v=20270101ds1/);
  assert.match(js, /Detail transaksi: Show 10-150\/All seperti Monitoring Sarana/);
  assert.match(js, /\[10,25,50,100,150\]/);
  assert.match(js, /<option value="0">All<\/option>/);
  assert.match(js, /Showing '\+\(hit\.length\?a\+1:0\)\+' to '\+b\+' of '\+hit\.length\+' entries'/);
  assert.match(js, /data-dshowpage="prev"/);
  assert.match(js, /data-dshowpage="next"/);
});

test("hanya tabel >10 baris, yang sudah punya Show dan print dilewati", () => {
  assert.match(js, /if\(rows\.length<=10\) return;/);
  assert.match(js, /table\.closest\('\.bx-dt'\)/);
  assert.match(js, /vals\.indexOf\('150'\)>=0/);
  assert.match(js, /\.bx-pv,\.pg,\.print-area,#printArea/);
  assert.match(css, /@media print\{\.fc-dshow-bar,\.fc-dshow-foot\{display:none!important\}\.fc-detail-show-table tbody tr\[hidden\]\{display:table-row!important\}\}/);
});
