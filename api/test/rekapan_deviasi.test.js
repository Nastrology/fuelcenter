import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
test("deviasi rekapan = sounding akhir - (stok awal+penerimaan-pengeluaran)", () => {
  assert.equal((src.match(/stockAkhir - \(stockAwal \+ penerimaan - pengeluaran\)/g) || []).length, 2);
  assert.doesNotMatch(src, /stockAwal \+ penerimaan - pengeluaran - stockAkhir/);
  assert.equal(17844 - (13535 + 10930 - 9371), 2750);
});
