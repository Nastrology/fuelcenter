// 7 menu report cache 20261230l: Cleanliness Filter Fuel, Discrepancy Fuel,
// SLA A2B Track/Wheel/A2S/Non A2B/Sarana. SLA kategori dipisah dari SLA Unit
// existing (apiSlaRange), A2B Wheel ditambah SLA Pengisian HD. Tanpa OGDC/LS/Oli.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const nav = html.slice(html.indexOf('<nav id="tabs"'), html.indexOf("</nav>", html.indexOf('<nav id="tabs"')));
const MENUS = [["fu-cleanliness","Cleanliness Filter Fuel"],["fu-discrepancy","Discrepancy Fuel"],
 ["fu-sla-a2b-track","SLA A2B Track"],["fu-sla-a2b-wheel","SLA A2B Wheel"],["fu-sla-a2s","SLA A2S"],
 ["fu-sla-non-a2b","SLA Non A2B"],["fu-sla-sarana","SLA Sarana"]];
test("7 menu baru ada di sidebar gen-only, nama tepat, cache w", () => {
  for (const [p, label] of MENUS) {
    assert.match(nav, new RegExp(`class="sb-it gen-only" data-p="${p}" data-m="fuel" data-l="${label}"`));
    assert.ok(app.includes(`'${p}':`), p + " terdaftar di routing");
  }
  assert.match(html, /main\.js\?v=\d{8}[a-z0-9]+/);
  assert.doesNotMatch(nav, /OGDC|Closing Stock Oli|Discrepancy Lube|Discrepancy Fuel Truck/);
});
test("menu lama tidak hilang: Belum Terkirim, Simulasi, Rekap, SLA HD", () => {
  for (const p of ["fu-belum-terkirim","fu-simulasi","fu-dash-simulasi","fu-ft","fu-sla","fu-sla-hd","fu-closing"])
    assert.ok(nav.includes(`data-p="${p}"`), p);
  assert.match(app, /\['Pengeluaran',\[[^\]]*'fu-belum-terkirim'/);
  assert.match(app, /\['Monitoring SLA All',\['fu-sla','fu-sla-hd'[^\]]*'fu-sla-sarana'\]\]/);
});
test("SLA kategori memakai SLA Unit existing, bukan hitungan baru", () => {
  assert.match(app, /pgSlaKategori[\s\S]*apiSlaRange/);
  assert.match(app, /Dipisah dari SLA Unit/);
  assert.match(app, /Achievement populasi belum ditampilkan/);
  assert.match(app, /fu-sla-a2b-wheel[\s\S]*slahdApi\('\/api\/sla-hd/);
});
test("Discrepancy dari Closing existing, Cleanliness input web tersimpan", () => {
  assert.match(app, /pgDiscrepancyFuel[\s\S]*apiFuelClosing/);
  assert.match(app, /pgCleanliness[\s\S]*\/api\/cleanliness/);
});
