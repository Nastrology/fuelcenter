import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
test("deviasi rekapan = sounding akhir - (stok awal+penerimaan-pengeluaran)", () => {
  // satu hitungan bersama preview + download/print/APK
  assert.equal((src.match(/stockAkhir - \(stockAwal \+ penerimaan - pengeluaran\)/g) || []).length, 1);
  assert.match(src, /const rekFtData = rekFtHitung;/);
  assert.doesNotMatch(src, /stockAwal \+ penerimaan - pengeluaran - stockAkhir/);
  assert.equal(17844 - (13535 + 10930 - 9371), 2750);
});
