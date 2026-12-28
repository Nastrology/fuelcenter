// Daily report & Closing stock dicetak dengan kop resmi (BA_LH header/footer di tiap lembar), bukan window.print() layar.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const fnSrc = (name) => {
  const i = app.indexOf(`function ${name}(`); assert.ok(i >= 0, name);
  let d = 0; for (let k = app.indexOf("{", i); k < app.length; k++) { if (app[k] === "{") d++; else if (app[k] === "}") { d--; if (!d) return app.slice(i, k + 1); } }
  throw new Error(name);
};

test("Daily report: tombol Cetak memakai kop resmi", () => {
  const f = fnSrc("pgFDaily");
  assert.match(f, /\$\('#dPrint'\)\.onclick=function\(\)\{ var m=\$\('#dMeta'\); rpKopPrint\('DAILY REPORT'/);
  assert.doesNotMatch(f, /window\.print\(\)/);
});

test("Closing stock: tombol Cetak memakai kop resmi", () => {
  const f = fnSrc("pgFClosing");
  assert.match(f, /rpPrintBtn\('cPrint'\)/);
  assert.match(f, /\$\('#cPrint'\)\.onclick=function\(\)\{ rpKopPrint\('CLOSING STOCK'/);
  assert.doesNotMatch(f, /window\.print\(\)/);
});

test("rpKopPrint: lembar kop BA (baDoc), header tabel diulang saat lanjut, nomor halaman", () => {
  const f = fnSrc("rpKopPrint");
  assert.match(f, /baDoc\(/);
  assert.match(f, /\(lanjutan\)/);
  assert.match(f, /<table><thead>'\+heads\+'<\/thead><tbody>'/);
  assert.match(f, /hal '\+\(i\+1\)\+'\/'\+n/);
  assert.match(f, /window\.open\('','_blank'\)/);
  // baDoc tetap memasang header & footer resmi di setiap lembar
  assert.match(fnSrc("baDoc"), /<div class="hd"><img src="'\+BA_LH\.h\+'"><\/div>.*<div class="ft"><img src="'\+BA_LH\.f\+'"><\/div>/s);
});
