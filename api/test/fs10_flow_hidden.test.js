import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
test("nomor flow FS10 disembunyikan, qty tetap, tangki lain tidak berubah", () => {
  const main = read("../public/js/main.js"), html = read("../public/index.html");
  assert.match(main, /function fs10Row\(r\)/);
  assert.match(main, /function flowTampil\(r,v\)\{ return fs10Row\(r\)\?'-':fn0\(v\); \}/);
  assert.match(main, /function flowExport\(r,v\)\{ return fs10Row\(r\)\?'':v; \}/);
  assert.match(main, /flowTampil\(r,r\.START_FLOW\)/);
  assert.match(main, /flowExport\(r,awal\)/);
  assert.match(main, /fs10Row\(r\)\?'- \/ -'/);
  assert.match(html, /main\.js\?v=20261231tl/);
  assert.match(html, /fc-kelengkapan\.js\?v=20261231nt/);
});
