// BA Stock Akhir Fuel BIB + BA Monthly Rencana/Realisasi Fuel.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rencanaSolar } from "../src/ba.js";

const baca = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("rencana solar November 2026 dari file contoh", () => {
  assert.deepEqual(rencanaSolar("2026-11"),
    { bulan: "2026-11", dari: "2026-11-01", sampai: "2026-11-30", rencana: 24042369 });
  assert.equal(rencanaSolar("2026-12").sampai, "2026-12-31");
  assert.equal(rencanaSolar("2026-13"), null);
  assert.equal(rencanaSolar("x"), null);
});

test("menu BA stock opname + rencana/realisasi fuel gabung 1, diterima GR FS, dipakai/biaya Amount in LC SAP", () => {
  const html = baca("../public/index.html"), main = baca("../public/js/main.js"),
    fe = baca("../public/fc-stockrencana.js"), be = baca("../src/ba.js"),
    rpc = baca("../src/rpc.js"), server = baca("../src/server.js");
  assert.match(html, /data-p="tp-8"[^>]*>MONTHLY STOCK OPNAME FUEL BIB</);
  assert.match(html, /data-p="tp-11"[^>]*>MONTHLY RENCANA DAN REALISASI FUEL</);
  assert.doesNotMatch(html, /data-p="tp-12"/);
  assert.doesNotMatch(html, /data-p="tp-23"/);
  assert.doesNotMatch(html, /data-p="tp-2[5-8]"/);
  assert.doesNotMatch(html, /REKONSIL &amp; SCAN WEEK/);
  assert.match(html, /fc-stockrencana\.js\?v=20270102sr3/);
  assert.match(fe, /Monthly Stock Opname Fuel BIB/);
  assert.match(fe, /Monthly Rencana dan Realisasi Fuel/);
  assert.match(main, /S\.page==='tp-8'\|\|S\.page==='tp-11'\|\|S\.page==='tp-12'\) return pgBaStockRencana\(\)/);
  assert.match(server, /app\.get\("\/fc-stockrencana\.js", sendPage\("fc-stockrencana\.js"\)\)/);
  assert.match(rpc, /apiBaStockRencana/);
  assert.match(be, /r\.get\("\/stock-rencana", auth\("ADMIN", "SCM", "GL"\)/);
  assert.match(be, /storage IN \('FS11','FS12','FS13','FS14','FS15'\)/);
  assert.match(be, /posting_date BETWEEN/);
  assert.match(be, /-sum\(amount\)/);
  for (const t of ["Administrasi/SAP", "Stock Fisik", "Deviasi", "Diterima", "Dipakai", "Amount in LC", "Export Report", "Buat BA", "Cetak BA"])
    assert.match(fe, new RegExp(t.replace("/", "\\/")));
});
