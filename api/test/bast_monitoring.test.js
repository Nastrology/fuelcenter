// BAST di Monitoring PO: satu PO boleh banyak BA, tiap penerimaan masuk paling banyak satu BA, sisanya menunggu.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { bastClean, bastFile, bastMeta, bastRingkas, bastPeta, bastPilih, bastJumlah } from "../src/bast.js";

const R = (id, d, terima = 100, kirim = 100) => ({ id, no_po: "P", tanggal: "2026-12-0" + d, kirim, terima });
const rows = [R("a", 1), R("b", 2), R("c", 3), R("d", 4), R("e", 5)];
const B = (id, recv, o) => ({ id, noPo: "P", dari: "2026-12-01", sampai: "2026-12-05", recv, kirim: 100 * recv.length, terima: 100 * recv.length, feedback: { name: "x.pdf" }, ...o });
const MAIN = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");

test("penerimaan 1-5, tanggal 1-2 sudah BA: 3-5 menunggu sampai dibuatkan BA berikutnya", () => {
  const x = bastRingkas(rows, [B("1", ["a", "b"])]);
  assert.deepEqual([x.st, x.hari, x.sisa], ["siap", 5, ["2026-12-03", "2026-12-04", "2026-12-05"]]);
  assert.equal(bastRingkas(rows, [B("1", ["a", "b"]), B("2", ["c", "d", "e"], { feedback: null })]).st, "ttd");
  assert.equal(bastRingkas(rows, [B("1", ["a", "b"]), B("2", ["c", "d", "e"])]).st, "selesai");
  assert.equal(bastRingkas([...rows, R("f", 6)], [B("1", ["a", "b", "c", "d", "e"])]).st, "siap");
  assert.equal(bastRingkas([], []).st, "kosong");
});
test("dua BA di tanggal yang sama tidak dihitung dobel; tanggal yang baru sebagian belum dianggap selesai", () => {
  const r = [R("a", 1), R("b", 1)];
  assert.deepEqual(bastRingkas(r, [B("1", ["a"])]).sisa, ["2026-12-01"]);
  const x = bastRingkas(r, [B("1", ["a"]), B("2", ["b"])]);
  assert.deepEqual([x.st, x.beda, x.terima], ["selesai", false, 200]);
});
test("penerimaan yang diedit atau dihapus sesudah BA ditandai", () => {
  assert.equal(bastRingkas([R("a", 1, 90)], [B("1", ["a"])]).beda, true);
  assert.equal(bastRingkas([R("a", 1)], [B("1", ["a", "b"])]).beda, true);
  assert.equal(bastRingkas([R("a", 7)], [B("1", ["a"])]).beda, true);   // tanggal digeser keluar periode
});
test("catatan BAST lama tanpa daftar penerimaan tetap menutup periodenya", () => {
  const lama = { id: "1", noPo: "P", dari: "2026-12-01", sampai: "2026-12-02", feedback: null };
  assert.equal(bastPeta(rows, [lama]).size, 2);
  assert.deepEqual([bastRingkas(rows, [lama]).sisa.length, bastRingkas(rows, [lama]).beda], [3, false]);
});
test("penerimaan yang sudah masuk BA lain atau sudah dihapus ditolak", () => {
  const lain = [B("1", ["a", "b"])], x = { noPo: "P", dari: "2026-12-01", sampai: "2026-12-04" };
  assert.throws(() => bastPilih(x, ["b", "c"], rows, lain), /BAST lain/);
  assert.throws(() => bastPilih(x, ["c", "z"], rows, lain), /dihapus/);
  assert.deepEqual(bastPilih(x, null, rows, lain).map((r) => r.id), ["c", "d"]);
  assert.throws(() => bastPilih({ ...x, sampai: "2026-12-02" }, null, rows, lain), /sudah masuk/);
});
test("total dibulatkan per hari seperti cetakan, tanggal belum BA diringkas", () => {
  assert.equal(bastJumlah([R("a", 1, 10.4), R("b", 1, 10.4), R("c", 2, 5)]).terima, 26);
  const a = MAIN.indexOf("var MPO_BLN="), f = new Function(MAIN.slice(a, MAIN.indexOf("\nfunction mpoAdmin", a)) + "; return mpoTgl;")();
  assert.equal(f(["2026-12-04", "2026-12-03", "2026-12-08"]), "3–4, 8 Des");
  assert.equal(f(["2026-11-30", "2026-12-01"]), "30 Nov, 1 Des");
});
test("server menolak catatan dan file yang tidak valid", () => {
  const ok = { id: "bast-1", noPo: "PO1", dari: "2026-12-01", sampai: "2026-12-02" };
  assert.equal(bastClean(ok).noPo, "PO1");
  for (const x of [{ ...ok, id: "a b" }, { ...ok, noPo: "" }, { ...ok, sampai: "2026-11-01" }, { ...ok, dari: "x" }]) assert.throws(() => bastClean(x));
  assert.equal(bastFile({ name: "a", data: "data:application/pdf;base64,QUJD" }).type, "application/pdf");
  for (const d of ["", "data:text/html;base64,QUJD", "data:image/svg+xml;base64,QUJD", "data:application/pdf;base64," + "A".repeat(9e6)]) assert.throws(() => bastFile({ data: d }));
  assert.equal(bastMeta({ feedback: { name: "a", type: "t", data: "x" } }).feedback.data, undefined);
});
