// HM (Hour Meter) awal+akhir upload: one row per work segment (unit + date + shift + NRP + HM Start).
// Pure parser + dedup (presisi_core.js). Source file format: Tanggal dd-mm-yyyy, HM Start / HM Stop (2 decimals),
// HM Stop empty = segment still open, HM Diff / Parking ignored.
import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../src/presisi_core.js";

const M = P.buildMaster(
  [{ id: "u1", kode_standar: "DA48121", jenis: "DUMP TRUCK", owner: "PPA", tipe: "AROCS", kategori1: "", kategori2: "", aktif: true },
   { id: "u2", kode_standar: "HD 78425", jenis: "HD", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true }],
  [{ seq: 1, alias: "DA48121", kode_standar: "DA48121", catatan: "" },
   { seq: 2, alias: "HD78425", kode_standar: "HD 78425", catatan: "" }]);
const TODAY = "2026-12-06";
// One real-file-style row (BS-1208 row 1 of SS6_HM_DATA, unit swapped for a master unit).
// Keys are the wire keys the client build() sends (browser fuNormKey already turned 'HM Start' -> HM_START).
const FILE_ROW = { UNIT: "DA48121", TANGGAL: "05-12-2026", SHIFT: "D", NRP: "00000000", "NAMA_KARYAWAN": "KARYAWAN DUMMY A",
  DEPT: "HCG", "HM_START": "272569.00", "HM_STOP": "272658.00", "HM_DIFF": "89.00", ACTIVITY: "Overburden Transportation(LV&Bus)", PARKING: "-" };

test("parseHmRow: baris file asli (dd-mm-yyyy, HM Start/Stop 2 desimal, HM Diff/Parking diabaikan)", () => {
  const { row, error } = P.parseHmRow(FILE_ROW, M, TODAY);
  assert.equal(error, undefined);
  assert.deepEqual([row.unit_raw, row.unit_id, row.tanggal, row.shift, row.nrp, row.nama, row.dept, row.activity],
    ["DA48121", "u1", "2026-12-05", "D", "00000000", "KARYAWAN DUMMY A", "HCG", "Overburden Transportation(LV&Bus)"]);
  assert.deepEqual([row.hm_awal, row.hm_akhir], [272569, 272658]);
  assert.equal(row.sumber, null);   // SUMBER tidak ada di file -> NULL, jangan paksa MANUAL
  assert.equal("hm_diff" in row, false);
});

test("parseHmRow: tanggal dd-mm-yyyy, yyyy-mm-dd, dan serial Excel semua diterima", () => {
  assert.equal(P.parseHmRow({ ...FILE_ROW, TANGGAL: "05-12-2026" }, M, TODAY).row.tanggal, "2026-12-05");
  assert.equal(P.parseHmRow({ ...FILE_ROW, TANGGAL: "2026-12-05" }, M, TODAY).row.tanggal, "2026-12-05");
  assert.equal(P.parseHmRow({ ...FILE_ROW, TANGGAL: 45977 }, M, TODAY).row.tanggal, "2025-11-16");   // serial Excel
  assert.equal(P.parseHmRow({ ...FILE_ROW, TANGGAL: "2026-12-05", "HM_START": "18005,45", "HM_STOP": "18006,5" }, M, TODAY).row.hm_awal, 18005.45);
});

test("parseHmRow: tanggal rusak (kalender mustahil, format sampah) dilewati", () => {
  for (const t of ["2026-02-30", "2026-13-01", "2026-02-29", "32-12-2026", "garbage", ""]) {
    const { error } = P.parseHmRow({ ...FILE_ROW, TANGGAL: t }, M, TODAY);
    assert.equal(error, "TANGGAL tidak valid (dd-mm-yyyy atau yyyy-mm-dd)", t);
  }
  assert.equal(P.isRealDateKey("2024-02-29"), true);   // leap year is real
  assert.equal(P.isRealDateKey("2026-02-30"), false);
});

test("parseHmRow: tanggal masa depan dilewati", () => {
  const { error } = P.parseHmRow({ ...FILE_ROW, TANGGAL: "07-12-2026" }, M, TODAY);
  assert.equal(error, "TANGGAL tidak boleh di masa depan");
});

test("parseHmRow: HM Stop kosong -> NULL (segmen masih berjalan)", () => {
  for (const stop of ["", null, undefined]) {
    const { row, error } = P.parseHmRow({ ...FILE_ROW, "HM_STOP": stop }, M, TODAY);
    assert.equal(error, undefined);
    assert.equal(row.hm_akhir, null);
    assert.equal(row.hm_awal, 272569);
  }
  const noKey = { ...FILE_ROW }; delete noKey["HM_STOP"];
  assert.equal(P.parseHmRow(noKey, M, TODAY).row.hm_akhir, null);
});

test("parseHmRow: HM Stop < HM Start dilewati; sama dengan diterima; HM Stop bukan angka dilewati", () => {
  assert.equal(P.parseHmRow({ ...FILE_ROW, "HM_STOP": "272568.99" }, M, TODAY).error, "HM Stop < HM Start");
  assert.equal(P.parseHmRow({ ...FILE_ROW, "HM_STOP": "272569.00" }, M, TODAY).error, undefined);   // diff 0
  assert.equal(P.parseHmRow({ ...FILE_ROW, "HM_STOP": "abc" }, M, TODAY).error, "HM Stop wajib angka ≥ 0");
  assert.equal(P.parseHmRow({ ...FILE_ROW, "HM_STOP": "-5" }, M, TODAY).error, "HM Stop wajib angka ≥ 0");
});

test("parseHmRow: HM Start negatif / bukan angka / kosong dilewati (toNum sampah -> 0 tidak boleh lolos)", () => {
  for (const hm of [-5, "-5", "(100)"]) {
    assert.equal(P.parseHmRow({ ...FILE_ROW, "HM_START": hm }, M, TODAY).error, "HM Start wajib angka ≥ 0", String(hm));
  }
  for (const hm of ["abc", "12.5.3", "12a", ""]) {
    assert.equal(P.parseHmRow({ ...FILE_ROW, "HM_START": hm }, M, TODAY).error, "HM Start wajib angka ≥ 0", String(hm));
  }
  assert.equal(P.toNumStrict("abc"), null); assert.equal(P.toNumStrict("12.5.3"), null);
  assert.equal(P.toNumStrict("1.234,5"), 1234.5); assert.equal(P.toNumStrict("(100)"), -100);
});

test("parseHmRow: HM Start 0 diterima; 2 desimal utuh (digit kedua bukan nol)", () => {
  const { row } = P.parseHmRow({ ...FILE_ROW, "HM_START": "209267.05", "HM_STOP": "209354.10" }, M, TODAY);
  assert.deepEqual([row.hm_awal, row.hm_akhir], [209267.05, 209354.1]);
  assert.equal(P.parseHmRow({ ...FILE_ROW, "HM_START": 0, "HM_STOP": 0 }, M, TODAY).row.hm_awal, 0);
});

test("parseHmRow: UNIT kosong dilewati; unit tak dikenal disimpan dengan unit_id null; normalisasi spasi/huruf", () => {
  assert.equal(P.parseHmRow({ ...FILE_ROW, UNIT: "   " }, M, TODAY).error, "UNIT wajib diisi");
  assert.equal(P.parseHmRow({ ...FILE_ROW, UNIT: undefined }, M, TODAY).error, "UNIT wajib diisi");
  const { row, error } = P.parseHmRow({ ...FILE_ROW, UNIT: "ZZ9999" }, M, TODAY);
  assert.equal(error, undefined);
  assert.deepEqual([row.unit_raw, row.unit_id], ["ZZ9999", null]);
  const normed = P.parseHmRow({ ...FILE_ROW, UNIT: " hd 78425 " }, M, TODAY).row;
  assert.deepEqual([normed.unit_raw, normed.unit_id], ["HD 78425", "u2"]);
  assert.equal(P.parseHmRow({ ...FILE_ROW, UNIT: "HD78425" }, M, TODAY).row.unit_id, "u2");   // alias
});

test("parseHmRow: SUMBER opsional (kosong -> null, LAPANGAN disimpan); di luar whitelist dilewati", () => {
  assert.equal(P.parseHmRow({ ...FILE_ROW, SUMBER: "lapangan" }, M, TODAY).row.sumber, "LAPANGAN");
  assert.equal(P.parseHmRow({ ...FILE_ROW, SUMBER: "" }, M, TODAY).row.sumber, null);
  assert.equal(P.parseHmRow({ ...FILE_ROW, SUMBER: "SS6" }, M, TODAY).error, "SUMBER harus MANUAL atau LAPANGAN");
  const { row } = P.parseHmRow({ ...FILE_ROW, FUEL_TRUCK: "  ", LOKASI: "" }, M, TODAY);
  assert.deepEqual([row.fuel_truck, row.lokasi], [null, null]);
});

test("parseHmRow: kunci lama HM / HM AWAL / HM AKHIR tetap diterima", () => {
  const { row } = P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05", HM: "100.50" }, M, TODAY);
  assert.deepEqual([row.hm_awal, row.hm_akhir], [100.5, null]);
  const r2 = P.parseHmRow({ UNIT: "DA48121", TANGGAL: "2026-12-05", HM_AWAL: "100", HM_AKHIR: "150" }, M, TODAY).row;
  assert.deepEqual([r2.hm_awal, r2.hm_akhir], [100, 150]);
});

test("dedupHmRows: Stop kosong tidak pernah menghapus Stop yang sudah ada (tertutup -> terbuka)", () => {
  // 5 dari 12 pasang duplikat di file justru tertutup dulu, terbuka belakangan (mis. SRT079 baris 497 lalu 760).
  // Last-wins polos akan membuang nilai Stop 3405.30; gabungan menyimpan Stop tertutup itu.
  const closed = P.parseHmRow({ UNIT: "SRT079", TANGGAL: "05-12-2026", SHIFT: "D", NRP: "11111111", "HM_START": "3402.30", "HM_STOP": "3405.30" }, null, TODAY).row;
  const open = P.parseHmRow({ UNIT: "SRT079", TANGGAL: "05-12-2026", SHIFT: "D", NRP: "11111111", "HM_START": "3402.30", "HM_STOP": "" }, null, TODAY).row;
  const out = P.dedupHmRows([closed, open]);
  assert.equal(out.length, 1);
  assert.equal(out[0].hm_akhir, 3405.3);
});

test("dedupHmRows: pasangan terbuka -> tertutup (BS-1256) jadi satu baris, terakhir menang", () => {
  const open = P.parseHmRow({ UNIT: "BS-1256", TANGGAL: "05-12-2026", SHIFT: "D", NRP: "22222222", "NAMA_KARYAWAN": "KARYAWAN DUMMY B", DEPT: "HCG", "HM_START": "209267.00", "HM_STOP": "", ACTIVITY: "Overburden Transportation(LV&Bus)" }, null, TODAY).row;
  const closed = P.parseHmRow({ UNIT: "BS-1256", TANGGAL: "05-12-2026", SHIFT: "D", NRP: "22222222", "NAMA_KARYAWAN": "KARYAWAN DUMMY B", DEPT: "HCG", "HM_START": "209267.00", "HM_STOP": "209354.00", ACTIVITY: "Overburden Transportation(LV&Bus)" }, null, TODAY).row;
  assert.equal(open.hm_akhir, null);
  const out = P.dedupHmRows([open, closed]);
  assert.equal(out.length, 1);
  assert.equal(out[0].hm_akhir, 209354);
});

test("dedupHmRows: kunci baru — shift / NRP / HM Start berbeda = baris berbeda", () => {
  const base = { unit_raw: "A", tanggal: "2026-12-01", shift: "D", nrp: "1", hm_awal: 100, hm_akhir: 110 };
  const out = P.dedupHmRows([
    base,
    { ...base, hm_akhir: 120, activity: "X" },   // kunci sama -> terakhir menang
    { ...base, shift: "N" },                    // shift beda -> baris sendiri
    { ...base, nrp: "2" },                      // NRP beda -> baris sendiri
    { ...base, hm_awal: 200 },                  // HM Start beda (segmen berikut) -> baris sendiri
    { ...base, tanggal: "2026-12-02" },         // tanggal beda -> baris sendiri
  ]);
  assert.equal(out.length, 5);
  assert.equal(out.find((r) => r.shift === "D" && r.nrp === "1" && r.hm_awal === 100).hm_akhir, 120);
  assert.equal(out.find((r) => r.shift === "D" && r.nrp === "1" && r.hm_awal === 100).activity, "X");
});
