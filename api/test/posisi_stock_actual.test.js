// Posisi stock: bar/% Actual Stock sounding, angka sorot administrasi.
// Urutan: Stok administrasi, Actual Stock, Deviasi, Ruang kosong.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const head = app.slice(app.indexOf("function dashHead"), app.indexOf("function svgComboOutDev"));
const presisi = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");

test("gauge bar dan persen dari Actual Stock, bukan administrasi", () => {
  assert.match(head, /snd=o\.snd===''\|\|o\.snd==null\?null:Number\(o\.snd\), p=capOk&&snd!=null\?snd\/o\.cap\*100:null/);
  assert.doesNotMatch(head, /p=capOk\?o\.admin\/o\.cap\*100/);
  assert.match(head, /over=p!=null&&snd>o\.cap/);
});

test("urutan administrasi disorot, Actual Stock, Deviasi, Ruang kosong", () => {
  assert.match(head, /rows:\[\['Stok administrasi','<b class="g-admin">'\+n0\(o\.admin\)\+' L<\/b>'\],\['Actual Stock',snd==null\?'-':n0\(snd\)\+' L'\+sndLbl\],\['Deviasi',dv==null\?'-':\(dv>0\?'\+':''\)\+n0\(Math\.round\(dv\)\)\+' L'\],\[over\?'Melebihi kapasitas':'Ruang kosong',!capOk\?'tidak valid':snd==null\?'-':n0\(o\.cap-snd\)\+' L'\]\]/);
  assert.match(head, /dv=snd==null\?null:snd-o\.admin/);
});

test("belum sounding tidak mengarang Actual, Deviasi, Ruang kosong", () => {
  assert.match(head, /chip\(snd==null\?'Belum sounding':'kapasitas belum resmi','mute'\)/);
});

test("Actual Stock fallback sounding terakhir pada/sebelum posisi, bukan slot persis saja", () => {
  // pos = sounding terakhir storage mana pun (30 Des shift 1); maintank terakhir
  // sounding 29 Des shift 2 harus tetap tampil, bukan Belum sounding.
  assert.match(presisi, /sl\.forEach\(\(o\) => \{ if \(\(o\.d < pd \|\| \(o\.d === pd && o\.s <= ps\)\) && o\.qty !== "" && o\.qty !== null\) \{ q = o\.qty; qd = o\.d; qs = o\.s; \} \}\);/);
  assert.match(presisi, /snd: q, sndD: qd, sndS: qs,/);
  assert.match(presisi, /sndCarried: q !== "" && \(qd !== pd \|\| qs !== ps\)/);
  assert.doesNotMatch(presisi, /let q = ""; at\.forEach/);
});

test("tanggal+shift sounding tampil di Actual Stock gauge dan TV", () => {
  assert.match(head, /sndLbl=snd!=null&&o\.sndD\?'<br><small class="mu">snd '\+fdate\(o\.sndD\)\+' shift '\+o\.sndS\+'<\/small>':''/);
  assert.match(head, /o\.sndD\?'<br><small class="mu">snd '\+fdate\(o\.sndD\)\+' shift '\+o\.sndS/);
});

test("cache posisi stock actual 20261230l", () => {
  assert.match(html, /main\.js\?v=20261231rd/);
  assert.match(html, /theme\.css\?v=20261230ycov/);
});
