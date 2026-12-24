import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const sync = read("../src/sync.js"), presisi = read("../src/presisi.js"),
  main = read("../public/js/main.js"), patch = read("../../tools/patch_fuelapk99.py");

test("refueling APK masuk Pengeluaran SS6 FuelCenter otomatis", () => {
  assert.match(sync, /upsertSs6FromApk/);
  assert.match(sync, /INSERT INTO ss6_transactions/);
  assert.match(sync, /"APK-" \+ id/);
});
test("flow transfer bisa diedit di baris yang sama", () => {
  assert.match(sync, /flow transfer diperbarui/);
  assert.match(patch, /FM awal \(terkunci, bisa diedit bila selisih\)/);
});
test("FM Akhir Buat Form + sounding closing + operator/pendamping", () => {
  assert.match(patch, /BUAT FORM/);
  assert.match(patch, /soundingClosing/);
  assert.match(sync, /rec\.buatForm/);
  assert.match(sync, /fuelman_pendamping/);
  assert.match(presisi, /Operator bertugas/);
  assert.match(presisi, /Fuelman pendamping/);
});
test("spreadsheet sembunyi di APK, download dari web", () => {
  assert.match(patch, /display:'none'/);
  assert.match(presisi, /spreadsheet-apk\.csv/);
  assert.match(main, /Download Spreadsheet APK/);
});
test("admin pilih GL saat cek, teman download form approve", () => {
  assert.match(presisi, /Pilih GL dulu sebelum DONE CHECK/);
  assert.match(main, /Download \/ Print/);
  assert.match(main, /Nama operator \(opsional\)/);
});
