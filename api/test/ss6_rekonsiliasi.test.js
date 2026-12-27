import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { matchSs6Reconcile } from "../src/presisi.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const presisi = read("../src/presisi.js");
const sync = read("../src/sync.js");

const apk = (over = {}) => ({
  transaction_id: "APK-1", unit: "HD7807", unit_id: "u1", tanggal: "2026-12-26",
  shift: 1, jam: "08:32:47", volume: 500, hm: 14910, ft: "A533", ...over,
});
const ss6 = (over = {}) => ({
  transaction_id: "DA03/FLO/2612/FUEL/38384", unit: "HD7807", unit_id: "u1",
  tanggal: "2026-12-26", shift: 1, jam: "08:33:10", volume: 500, hm: 14910,
  ft: "FT52533AMM", ...over,
});

test("input web yang sesuai ketemu SS6: disesuaikan, tidak dobel", () => {
  assert.deepEqual(matchSs6Reconcile([apk()], [ss6()]),
    [{ apk_id: "APK-1", ss6_id: "DA03/FLO/2612/FUEL/38384" }]);
});

test("revisi SS6 volume beda tetap ketemu lewat HM sama, nilai SS6 yang dipakai", () => {
  const out = matchSs6Reconcile([apk()], [ss6({ volume: 450 })]);
  assert.equal(out.length, 1);
});

test("input web yang belum ada di SS6 dipertahankan (tidak ada pasangan)", () => {
  assert.deepEqual(matchSs6Reconcile([apk()], [ss6({ unit: "HD9999", unit_id: "u9" })]), []);
  assert.deepEqual(matchSs6Reconcile([apk()], []), []);
});

test("pasangan lemah tidak dipaksa: jam jauh dan HM beda", () => {
  assert.deepEqual(matchSs6Reconcile([apk()], [ss6({ jam: "10:00:00", hm: 15000 })]), []);
});

test("satu baris SS6 hanya menyesuaikan satu input web", () => {
  const out = matchSs6Reconcile(
    [apk(), apk({ transaction_id: "APK-2", jam: "08:33:00" })], [ss6()]);
  assert.equal(out.length, 1);
});

test("upload SS6 menjalankan rekonsiliasi dan kiriman ulang HP tidak menghidupkan dobel", () => {
  assert.match(presisi, /reconcileSs6Upload\(client, b\.id\)/);
  assert.match(presisi, /UPDATE ss6_transactions SET volume=0, batch_id=\$2/);
  assert.match(sync, /CASE WHEN ss6_transactions\.batch_id IS NOT NULL THEN 0 ELSE EXCLUDED\.volume END/);
});
