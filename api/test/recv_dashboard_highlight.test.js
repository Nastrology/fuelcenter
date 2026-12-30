import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const apiDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (p) => fs.readFileSync(path.join(apiDir, p), "utf8");

test("Dashboard Penerimaan: 4 highlight tren selisih sesuai mockup", () => {
  const main = src("public/js/main.js");
  for (const label of ["TREN SELISIH", "SELISIH PER PO", "SELISIH PER JALUR", "SELISIH PER TRANSPORTIR",
    "Tren selisih per hari (%)", "Tren selisih per PO", "Tren selisih per jalur",
    "di bawah nol = flow lebih kecil dari tera"]) {
    assert.ok(main.includes(label), label);
  }
  // bagian utama (sebelum Analisa lanjutan) tanpa KPI ritase/approval/total
  const render = main.slice(main.indexOf("function rdRender(D){"));
  const mainPart = render.slice(0, render.indexOf("var main=html;"));
  assert.ok(mainPart.includes("rdHighlight(D)"));
  assert.ok(!mainPart.includes("Volume diterima"));
  assert.ok(!mainPart.includes("Ritase &gt; 0,30%"));
  assert.ok(!mainPart.includes("Perlu perhatian"));
});

test("backend: tren harian per jalur + pembanding per PO/jalur", () => {
  const be = src("src/recv_dashboard.js");
  assert.match(be, /harianJalur: harianJalurRows/);
  assert.match(be, /poSebelumnya: poSebelumnyaRows/);
  assert.match(be, /jalurSebelumnya: jalurSebelumnyaRows/);
  assert.match(be, /transportir_label/);
});

test("cache dashboard highlight 20261230l", () => {
  assert.match(src("public/index.html"), /main\.js\?v=20261231rd/);
  assert.match(src("public/index.html"), /theme\.css\?v=20261230ycov/);
});
