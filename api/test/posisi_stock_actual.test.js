// Posisi stock: bar/% Actual Stock sounding, angka sorot administrasi.
// Urutan: Stok administrasi, Actual Stock, Deviasi, Ruang kosong.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const head = app.slice(app.indexOf("function dashHead"), app.indexOf("function svgComboOutDev"));

test("gauge bar dan persen dari Actual Stock, bukan administrasi", () => {
  assert.match(head, /snd=o\.snd===''\|\|o\.snd==null\?null:Number\(o\.snd\), p=capOk&&snd!=null\?snd\/o\.cap\*100:null/);
  assert.doesNotMatch(head, /p=capOk\?o\.admin\/o\.cap\*100/);
  assert.match(head, /over=p!=null&&snd>o\.cap/);
});

test("urutan administrasi disorot, Actual Stock, Deviasi, Ruang kosong", () => {
  assert.match(head, /rows:\[\['Stok administrasi','<b class="g-admin">'\+n0\(o\.admin\)\+' L<\/b>'\],\['Actual Stock',snd==null\?'-':n0\(snd\)\+' L'\],\['Deviasi',dv==null\?'-':\(dv>0\?'\+':''\)\+n0\(Math\.round\(dv\)\)\+' L'\],\[over\?'Melebihi kapasitas':'Ruang kosong',!capOk\?'tidak valid':snd==null\?'-':n0\(o\.cap-snd\)\+' L'\]\]/);
  assert.match(head, /dv=snd==null\?null:snd-o\.admin/);
});

test("belum sounding tidak mengarang Actual, Deviasi, Ruang kosong", () => {
  assert.match(head, /chip\(snd==null\?'Belum sounding':'kapasitas belum resmi','mute'\)/);
});

test("cache posisi stock actual 20261230f", () => {
  assert.match(html, /main\.js\?v=20261230f/);
  assert.match(html, /theme\.css\?v=20261230fcov/);
});
