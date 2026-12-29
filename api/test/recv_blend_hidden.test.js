// Daftar penerimaan (2026-12-27): kolom Blend tidak ditampilkan atas permintaan Joseph.
// Data & hitungan Blend tetap (recvCalc/bTxt, Export Data, analisa form tidak berubah).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("Blend tidak tampil di tabel Daftar penerimaan, data tetap", () => {
  const main = src("public/js/main.js");
  const tbl = main.slice(main.indexOf("$('#rvTbl').innerHTML="), main.indexOf("tcOpt($('#rvTbl table')"));
  assert.doesNotMatch(tbl, /<th>Blend<\/th>/);
  assert.match(tbl, /<th>Temp<\/th><th>Jalur<\/th>/);
  assert.match(tbl, /colspan="31"/);
  assert.match(main, /tcOpt\(\$\('#rvTbl table'\),\[4,5,6,8,9,10,11,12,13,14,15,18,19,20,25,26,28,29\]\)/);
  // hitungan & export data asli tetap membawa Blend
  assert.match(main, /function bTxt\(o\)/);
  assert.match(main, /'Density','Temp','Blend','Jalur'/);
});

test("cache Blend disembunyikan 20261229so", () => {
  assert.match(src("public/index.html"), /main\.js\?v=20261229so/);
});
