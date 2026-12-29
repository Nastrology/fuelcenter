// Dashboard General kata sederhana (cache 20261229sr): angka dan rumus lama,
// hanya keterangan kartu yang dipendekkan. Receiver tidak disentuh.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("stok administrasi: persen selisih di ujung seukuran L, bawah Act dan selisih merah", () => {
  assert.match(app, /kpiU\('Stok administrasi akhir',n0\(Sm\.a\|\|0\)\+' <small class="u">L'\+.*pctNeg\(Sm\.sd\/Sm\.a\)/);
  assert.match(app, /'Act '\+n0\(Sm\.sv\)\+' L · '\+dev\(Math\.round\(Sm\.sd\)\)\+' L'/);
  assert.doesNotMatch(app, /stok aktual sounding '\+n0\(Sm\.sv\)/);
});

test("penerimaan: hanya deviasi tera dan Deviasi DO, minus merah", () => {
  assert.match(app, /P\.dd\+=dd; P\.qd\+=q;/);
  assert.match(app, /'deviasi tera '\+\(P\.qa\?pctNeg\(P\.da\/P\.qa\):'-'\)\+' · Deviasi DO '\+\(P\.qd\?pctNeg\(P\.dd\/P\.qd\):'-'\)/);
  assert.ok(app.includes("var pctNeg=function(v){ return '<span class=\"'+(v<0?'neg':'')+'\">'+fpct(v)+'</span>'; };"));
});

test("ritase dan total pengeluaran SS6 sederhana, angka besar tetap", () => {
  assert.match(app, /P\.n\?'Dev\. actual '\+pct1\(P\.rit,P\.n\)/);
  assert.match(app, /kpiU\('Total Pengeluaran SS6',n0\(R\.utama\?R\.utama\.pengeluaran\.flowFt:out\),'L','<small>by Flowmeter<\/small>'\)/);
  assert.doesNotMatch(app, /kpiU\('Pengeluaran FT \(flowmeter\)',n0\(R\.utama/);
});

test("presisi hanya Gap liter dan persen Gap dari SS6", () => {
  assert.match(app, /'Gap '\+n0\(Math\.round\(preP\.ss6-preP\.sap\)\)\+' L '\+\(preP\.ss6\?fpct\(\(preP\.ss6-preP\.sap\)\/preP\.ss6\):'-'\)/);
});

test("coverage dan rata-rata Refueling shift 1", () => {
  assert.match(app, /var covBasis='Stok administrasi semua storage ÷ pemakaian '\+\(cfg\.pakai\?n0\(cfg\.pakai\):'-'\)\+' L\/hari · Aman ≥5 · Waspada ≥3 · Kritis <3 hari';/);
  assert.equal((app.match(/Rata-rata Refueling shift 1/g) || []).length, 2);
  assert.doesNotMatch(app, /Rata-rata pengeluaran FT shift 1/);
});

test("periode grafik tanpa sementara dan closing FT tanggal shift saja", () => {
  assert.match(app, /uiCC\('Penerimaan vs pengeluaran per hari',fdate\(R\.from\)\+\(R\.to!==R\.from\?' – '\+fdate\(R\.to\):''\),/);
  assert.doesNotMatch(app, /setelah '\+sdate\(C\.d\)\+' shift '\+C\.s\+' sementara/);
  assert.match(app, /sub\.textContent=fdate\(d\)\+' shift '\+sh;/);
  assert.doesNotMatch(app, /Total Closing '\+n0\(totC\)/);
});

test("cache dashboard sederhana 20261229sr", () => {
  assert.match(html, /main\.js\?v=20261229sr/);
  assert.match(html, /theme\.css\?v=20261229srcov/);
});
