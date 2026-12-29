// Laporan WA dashboard Opening/Closing Shift 1+2, Joseph 2026-12-26.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const app = src("public/js/main.js"), be = src("src/presisi.js"), rpc = src("src/rpc.js");

test("backend stock awal/akhir per tanggal shift jenis", () => {
  assert.match(be, /const shift = req\.query\.shift === "2" \? 2 : 1/);
  assert.match(be, /jenis === "OPENING" \? sl\[0\]\.awal : sl\[sl\.length - 1\]\.akhir/);
  assert.match(be, /penShifts = jenis === "OPENING" && shift === 1 \? \[1, 2\]/);
  assert.match(be, /snapshots/);
  assert.match(rpc, /apiLaporanFuel\(\[t, q\]\)/);
});
test("modal pilih tanggal shift opening closing dan stock update", () => {
  assert.match(app, /id="lapTanggal"/); assert.match(app, /id="lapShift"/);
  assert.match(app, /id="lapJenis"/); assert.match(app, /data-lap-stock/);
  assert.match(app, /man\.snapshots\[snapKey\]/);
  assert.match(app, /JENIS\+' STOCK FUEL PPA - BIB/);
  assert.match(app, /Shift '\+R\.shift/);
});
test("cache laporan WA shift 20261229sm", () => {
  assert.match(src("public/index.html"), /main\.js\?v=20261229sm/);
});
