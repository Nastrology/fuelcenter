import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

function load() {
  const ctx = { window: {}, document: { getElementById: () => ({}), createElement: () => ({}), head: { appendChild() {} } } };
  vm.createContext(ctx);
  vm.runInContext(src("public/fc-intank.js"), ctx);
  return ctx.window;
}

test("intank: sensor dari snap, persen dari kapasitas, tanpa administrasi", () => {
  const w = load();
  const html = w.FCintankHTML(
    [{ kode: "FS11", cap: 545000, admin: 600546, sensor: 292587, sensorWaktu: "14.29" },
     { kode: "FS15", cap: 545000, admin: 542933, sensor: { liter: 490163, waktu: "14.04", status: "offline" } }],
    {});
  assert.match(html, /Monitoring Intank/);
  assert.match(html, /khusus sensor live/);
  assert.match(html, /292\.587 L/);
  assert.match(html, /53,7%/);
  assert.match(html, /Sensor live 14\.29/);
  assert.match(html, /Sensor offline · terakhir 14\.04/);
  assert.doesNotMatch(html, /600\.546|542\.933|administrasi|Perlu dicek/);
  assert.match(html, /itk-wave/); // solar bergelombang bergerak
});

test("intank: sensor dari daftar respons + belum terhubung jujur", () => {
  const w = load();
  const html = w.FCintankHTML(
    [{ kode: "FS12", cap: 545000 }, { kode: "FS13", cap: 545000 }],
    { intank: [{ kode: "FS12", liter: 510707, waktu: "2026-12-29T14:29:00" }] });
  assert.match(html, /510\.707 L/);
  assert.match(html, /Sensor live 14\.29/);
  assert.match(html, /Sensor belum terhubung/);
});

test("dashboard: Posisi stock khusus administrasi, Intank di bawahnya, cache sf", () => {
  const main = src("public/js/main.js");
  assert.match(main, /Posisi stock<small>khusus administrasi/);
  assert.match(main, /FCintankHTML\(MT,R\)/);
  const head = main.slice(main.indexOf("function dashHead"), main.indexOf("function svgComboOutDev"));
  assert.doesNotMatch(head, /Perlu dicek|perlu dicek/);
  assert.match(src("public/index.html"), /fc-intank\.js\?v=20261229sf/);
  assert.match(src("public/index.html"), /main\.js\?v=20261229sf/);
});
