// HM (Hour Meter) snapshot upload: pure parser + dedup (presisi_core.js).
import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../src/presisi_core.js";

const M = P.buildMaster(
  [{ id: "u1", kode_standar: "DA48121", jenis: "DUMP TRUCK", owner: "PPA", tipe: "AROCS", kategori1: "", kategori2: "", aktif: true },
   { id: "u2", kode_standar: "HD 78425", jenis: "HD", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true }],
  [{ seq: 1, alias: "DA48121", kode_standar: "DA48121", catatan: "" },
   { seq: 2, alias: "HD78425", kode_standar: "HD 78425", catatan: "" }]);
const TODAY = "2026-12-06";

test("parseHmRow: valid row, unit resolved, SUMBER default MANUAL", () => {
  const { row, error } = P.parseHmRow({ UNIT: "da48121", TANGGAL: "2026-12-05", HM: "18005,4", FUEL_TRUCK: "FS10", LOKASI: "BIB" }, M, TODAY);
  assert.equal(error, undefined);
  assert.deepEqual([row.unit_raw, row.unit_id, row.tanggal, row.hm, row.sumber, row.fuel_truck, row.lokasi],
    ["DA48121", "u1", "2026-12-05", 18005.4, "MANUAL", "FS10", "BIB"]);
});

test("parseHmRow: HM 0 diterima, Excel serial date, SUMBER LAPANGAN", () => {
  const { row, error } = P.parseHmRow({ UNIT: "DA48121", TANGGAL: 46361, HM: 0, SUMBER: "lapangan" }, M, TODAY);
  assert.equal(error, undefined);
  assert.deepEqual([row.tanggal, row.hm, row.sumber], ["2026-12-05", 0, "LAPANGAN"]);
});

test("parseHmRow: tanggal rusak (kalender mustahil, format sampah) dilewati", () => {
  for (const t of ["2026-02-30", "2026-13-01", "2026-02-29", "garbage", ""]) {
    const { error } = P.parseHmRow({ UNIT: "DA48121", TANGGAL: t, HM: 100 }, M, TODAY);
    assert.equal(error, "TANGGAL tidak valid (yyyy-mm-dd)", t);
  }
  assert.equal(P.isRealDateKey("2024-02-29"), true);   // leap year is real
  assert.equal(P.isRealDateKey("2026-02-30"), false);
});

test("parseHmRow: tanggal masa depan dilewati", () => {
  const { error } = P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-07", HM: 100 }, M, TODAY);
  assert.equal(error, "TANGGAL tidak boleh di masa depan");
});

test("parseHmRow: HM negatif dilewati", () => {
  for (const hm of [-5, "-5", "(100)"]) {
    const { error } = P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05", HM: hm }, M, TODAY);
    assert.equal(error, "HM wajib angka ≥ 0", String(hm));
  }
});

test("parseHmRow: HM bukan angka dilewati (toNum sampah -> 0 tidak boleh lolos)", () => {
  for (const hm of ["abc", "12.5.3", "12a"]) {
    const { error } = P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05", HM: hm }, M, TODAY);
    assert.equal(error, "HM wajib angka ≥ 0", String(hm));
  }
  assert.equal(P.toNumStrict("abc"), null); assert.equal(P.toNumStrict("12.5.3"), null);
  assert.equal(P.toNumStrict("1.234,5"), 1234.5); assert.equal(P.toNumStrict("(100)"), -100);
});

test("parseHmRow: HM kosong dan UNIT kosong dilewati", () => {
  assert.equal(P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05", HM: "" }, M, TODAY).error, "HM wajib angka ≥ 0");
  assert.equal(P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05" }, M, TODAY).error, "HM wajib angka ≥ 0");
  assert.equal(P.parseHmRow({ UNIT: "   ", TANGGAL: "2026-12-05", HM: 100 }, M, TODAY).error, "UNIT wajib diisi");
  assert.equal(P.parseHmRow({ TANGGAL: "2026-12-05", HM: 100 }, M, TODAY).error, "UNIT wajib diisi");
});

test("parseHmRow: unit tak dikenal disimpan dengan unit_id null; normalisasi spasi/huruf", () => {
  const { row, error } = P.parseHmRow({ UNIT: "ZZ9999", TANGGAL: "2026-12-05", HM: 100 }, M, TODAY);
  assert.equal(error, undefined);
  assert.deepEqual([row.unit_raw, row.unit_id], ["ZZ9999", null]);
  const normed = P.parseHmRow({ UNIT: " hd 78425 ", TANGGAL: "2026-12-05", HM: 100 }, M, TODAY).row;
  assert.deepEqual([normed.unit_raw, normed.unit_id], ["HD 78425", "u2"]);
  assert.equal(P.parseHmRow({ UNIT: "HD78425", TANGGAL: "2026-12-05", HM: 100 }, M, TODAY).row.unit_id, "u2");   // alias
});

test("parseHmRow: SUMBER di luar whitelist dilewati; FUEL_TRUCK/LOKASI kosong -> null", () => {
  assert.equal(P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05", HM: 100, SUMBER: "SS6" }, M, TODAY).error, "SUMBER harus MANUAL atau LAPANGAN");
  const { row } = P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05", HM: 100, SUMBER: "", FUEL_TRUCK: "  ", LOKASI: "" }, M, TODAY);
  assert.deepEqual([row.sumber, row.fuel_truck, row.lokasi], ["MANUAL", null, null]);
});

test("dedupHmRows: UNIT+TANGGAL sama, baris terakhir menang", () => {
  const out = P.dedupHmRows([
    { unit_raw: "A", tanggal: "2026-12-01", hm: 1 },
    { unit_raw: "A", tanggal: "2026-12-01", hm: 2 },
    { unit_raw: "B", tanggal: "2026-12-01", hm: 3 },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out.find((r) => r.unit_raw === "A").hm, 2);
  assert.equal(out.find((r) => r.unit_raw === "B").hm, 3);
});
