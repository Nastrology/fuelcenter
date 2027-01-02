import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { barisDari, kodeFt } from "../src/portal_sync.js";
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("barisDari: volume ribuan, HM, tanggal shift 2 lewat tengah malam", () => {
  const b = barisDari(["DA03/FLO/2612/FUEL/1", "E2017 ", "12-27", "2", "01:21:40", "1.075,0", "41064.0", "FT2552", "B11-B18", "MAHLAN", "MOB", "2026-12-28 01:21:40", "PPA", ""], "2026");
  assert.deepEqual(b, { id: "DA03/FLO/2612/FUEL/1", unit: "E2017", tanggal: "2026-12-27", shift: 2, jam: "01:21:40", vol: 1075, hm: 41064, ft: "FT2552", lokasi: "B11-B18", fm: "MAHLAN", by: "MOB" });
});
test("barisDari: pergantian tahun, jam kosong, HM kosong, baris rusak", () => {
  const b = barisDari(["X1", "D1", "12-31", "2", null, "50,0", null, "FS10", "", "", null, "2027-01-01 00:10:00"], "2027");
  assert.equal(b.tanggal, "2026-12-31"); assert.equal(b.jam, "00:10:00"); assert.equal(b.hm, null); assert.equal(b.lokasi, null);
  assert.equal(barisDari(["", "D1", "12-31", "1", "05:00:00", "1,0"], "2026"), null);
  assert.equal(barisDari(["X", "D1", "12-31", "3", "05:00:00", "1,0"], "2026"), null);
  assert.equal(barisDari(["X", "D1", "12-31", "1", "05:00:00", ""], "2026"), null);
});
test("barisDari: koreksi Desember dibuat kosong ditarik Januari tetap tahun ID", () => {
  const b = barisDari(["DA03/FLO/2612/FUEL/42714", "D1571", "12-30", "1", null, "435,0", null, "FT52531AMM", "B11-B18", "MURY A", null, null, "PPA", ""], "2027");
  assert.equal(b.tanggal, "2026-12-30");
});
test("kodeFt: peta data lama, alias bawaan, awalan FT dibuang", () => {
  const peta = new Map([["52541AMM", "A541"]]);
  assert.equal(kodeFt("FT52541AMM", peta), "A541");
  assert.equal(kodeFt("FT52505AMM", peta), "5601");
  assert.equal(kodeFt("FT2538", peta), "5602");
  assert.equal(kodeFt("FT2514", peta), "2514");
  assert.equal(kodeFt("FS10", peta), "FS10");
});
test("tarik portal: rute admin, jadwal, tombol web, dan tanpa console di portal.js", () => {
  const review = read("../src/review.js"), main = read("../public/js/main.js");
  assert.match(review, /r\.post\("\/portal\/tarik", \.\.\.admin/);
  assert.match(review, /r\.get\("\/portal\/status", \.\.\.admin/);
  assert.match(review, /tanggal: tanggal \|\| null, shift: tanggal \? shift : null/);
  assert.match(read("../src/portal_sync.js"), /b\.tanggal === sampai && b\.shift === Number\(shift\)/);
  assert.match(read("../src/index.js"), /mulaiJadwalPortal\(pool\)/);
  assert.match(read("../src/portal_sync.js"), /pg_try_advisory_xact_lock/);
  assert.doesNotMatch(read("../src/portal.js"), /console\.(log|error)/);
  assert.match(read("../src/rpc.js"), /apiPortalTarik/);
  assert.match(main, /id="rrTarik"/);
  assert.match(main, /run\('apiPortalTarik'/);
});

test("update khusus tanggal+shift rekonsiliasi basis SS6 saja, otomatis tidak menonaktifkan", () => {
  const src = read("../src/portal_sync.js");
  assert.match(src, /if \(khusus\) \{/);
  assert.match(src, /UPDATE ss6_transactions SET volume=0 WHERE tanggal=\$1 AND shift=\$2/);
  assert.match(src, /batch_id IS NOT NULL/);
  assert.match(src, /NOT \(transaction_id = ANY\(\$3\)\)/);
  assert.match(src, /dinonaktifkan/);
});
