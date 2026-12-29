// Laporan Dashboard penerima juga di Dashboard general admin/GL, 2026-12-26.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("tombol Laporan di Dashboard general hanya ADMIN/SCM/GL", () => {
  assert.match(app, /function lapBolehGeneral\(\)\{ return S\.mode==='GENERAL'/);
  assert.match(app, /\['ADMIN','SCM','GL'\]/);
  assert.match(app, /lapBolehGeneral\(\)\?'<button type="button" class="btn acc sm" id="dsLapRcv">Laporan<\/button>'/);
  assert.match(app, /\$\('#dsLapRcv'\)\.onclick=function\(\)\{ if\(typeof FCrcvLaporan==='function'\) FCrcvLaporan\(\); \}/);
});

test("Dashboard Tangki general admin/GL juga dapat Laporan, penerima tetap sama", () => {
  assert.match(app, /\(\(field\|\|lapBolehGeneral\(\)\)\?'<button type="button" class="btn acc" id="tgLaporan">Laporan<\/button> ':''\)/);
  assert.match(app, /var lp=\$\('#tgLaporan'\); if\(lp\) lp\.onclick=function\(\)\{ if\(typeof FCrcvLaporan==='function'\) FCrcvLaporan\(\); \}/);
});

test("cache laporan dashboard general 20261229sg", () => {
  assert.match(html, /main\.js\?v=20261229sg/);
});
