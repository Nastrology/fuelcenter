import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("discrepancy di paling atas Dashboard, di atas KPI", () => {
  const disc = app.indexOf("'<div id=\"dsDisc\"></div>'");
  const kpi = app.indexOf("'<div id=\"dsKpi\"></div>'");
  assert.ok(disc > 0 && kpi > disc);
  assert.match(app, /dsCuacaStart\(\); dashDisc\(rg\);/);
});

test("strip discrepancy memakai endpoint dan hitungan menu Discrepancy", () => {
  assert.match(app, /fetch\('\/api\/reports\/discrepancy\?month='\+b/);
  assert.match(app, /diHitung\(rows,dari,sampai,0\)/);
  assert.match(app, /Daily discrepancy/);
  assert.match(app, /Weekly discrepancy/);
  assert.match(app, /Gain \/ loss/);
  assert.match(app, /goPage\('fu-discrepancy'\)/);
});

test("closing awal bulan belum masuk memakai bulan sebelumnya", () => {
  assert.match(app, /dsDiscPrev\(sampai\.slice\(0,7\)\)/);
  assert.match(app, /closing terakhir/);
});

test("cache dashboard discrepancy ddisc1", () => {
  assert.match(html, /main\.js\?v=20270101ddisc1/);
});
