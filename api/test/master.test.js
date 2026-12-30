// Master unit mass upload: pure parser + file dedup + match against the master (presisi_core.js).
// Wire keys are the fuNormKey-normalised headers the client build() sends.
import test from "node:test";
import { pageSource } from "./page_source.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as P from "../src/presisi_core.js";

const M = P.buildMaster(
  [{ id: "u1", kode_standar: "DA48121", jenis: "DUMP TRUCK", owner: "PPA", tipe: "AROCS 48X45K", kategori1: "Truck 40T", kategori2: "A2B", aktif: true },
   { id: "u2", kode_standar: "A25001", jenis: "DUMP TRUCK", owner: "PPA", tipe: "AXOR 2528 CH", kategori1: "Truck 26T", kategori2: "A2B", aktif: true },
   { id: "u3", kode_standar: "BIB-MNK-FT- 01", jenis: "LV", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true }],
  [{ seq: 1, alias: "DA48121", kode_standar: "DA48121", catatan: "" },
   { seq: 2, alias: "DA 48121 X", kode_standar: "DA48121", catatan: "alias lama" },
   { seq: 3, alias: "A25001", kode_standar: "A25001", catatan: "" },
   { seq: 4, alias: "BIB-MNK-FT-01", kode_standar: "BIB-MNK-FT- 01", catatan: "" }]);

// One full new-format row (template header row 1); one old-workbook row (no AKTIF column).
const FULL = { KODE_UNIT_SS6_SAP: "ZZUJI001", KODE_UNIT_STANDAR: "ZZUJI001", JENIS_UNIT: "Dump Truck", OWNER: "ppa",
  TYPE_MODEL_UNIT: "HD785-7", KATEGORI_1: "Truck 100T", KATEGORI_2: "A2B", AKTIF: "Aktif", CATATAN: "", baris: 2 };
const OLD = { KODE_UNIT_SS6_SAP: "DA48121", KODE_UNIT_STANDAR: "DA48121", JENIS_UNIT: "DUMP TRUCK", OWNER: "PPA",
  TYPE_MODEL_UNIT: "AROCS 48X45K", KATEGORI_1: "Truck 40T", KATEGORI_2: "A2B", CATATAN: "", baris: 4 };

test("parseAktif: Aktif/Tidak Aktif, Ya/Tidak, 1/0, boolean; kosong -> null (pertahankan); sampah -> undefined", () => {
  for (const v of ["Aktif", "AKTIF", "aktif", "Ya", "ya", "1", 1, true, "true"]) assert.equal(P.parseAktif(v), true, String(v));
  for (const v of ["Tidak Aktif", "TIDAK AKTIF", "tidak aktif", "Tidak", "tidak", "0", 0, false, "false"]) assert.equal(P.parseAktif(v), false, String(v));
  for (const v of ["", null, undefined]) assert.equal(P.parseAktif(v), null, String(v));
  for (const v of ["Mungkin", "Yes", "No", "2", "Aktif ", " Aktif"]) assert.equal(P.parseAktif(v), v === "Aktif " || v === " Aktif" ? true : undefined, JSON.stringify(v));
});

test("parseMasterRow: baris baru lengkap (jenis/owner dihurufbesarkan, AKTIF Ya)", () => {
  const { row, error } = P.parseMasterRow(FULL);
  assert.equal(error, undefined);
  assert.deepEqual([row.alias, row.std, row.jenis, row.owner, row.tipe, row.kat1, row.kat2, row.aktif],
    ["ZZUJI001", "ZZUJI001", "DUMP TRUCK", "PPA", "HD785-7", "Truck 100T", "A2B", true]);
  assert.equal(row.catatan, null);   // kosong -> null (pertahankan), bukan ""
  assert.equal(row.baris, 2);
});

test("parseMasterRow: workbook lama tanpa kolom AKTIF -> aktif null; spasi standar dirapatkan + huruf besar", () => {
  const { row, error } = P.parseMasterRow({ ...OLD, KODE_UNIT_STANDAR: " da48121 " });
  assert.equal(error, undefined);
  assert.equal(row.aktif, null);
  assert.equal(row.std, "DA48121");
  assert.equal(row.stdNorm, "DA48121");
});

test("parseMasterRow: alias/std kosong ditolak; AKTIF sampah ditolak", () => {
  assert.equal(P.parseMasterRow({ ...FULL, KODE_UNIT_SS6_SAP: "  " }).error, "KODE UNIT SS6 & SAP wajib diisi");
  assert.equal(P.parseMasterRow({ ...FULL, KODE_UNIT_SS6_SAP: undefined }).error, "KODE UNIT SS6 & SAP wajib diisi");
  assert.equal(P.parseMasterRow({ ...FULL, KODE_UNIT_STANDAR: "" }).error, "KODE UNIT STANDAR wajib diisi");
  assert.equal(P.parseMasterRow({ ...FULL, AKTIF: "Mungkin" }).error, "AKTIF harus Aktif / Tidak Aktif / Ya / Tidak / 1 / 0");
  assert.equal(P.parseMasterRow({ ...FULL, AKTIF: "Yes" }).error, "AKTIF harus Aktif / Tidak Aktif / Ya / Tidak / 1 / 0");
});

test("dedupMasterRows: alias duplikat di file ditolak (baris ke-2)", () => {
  const rows = [FULL, { ...FULL, KODE_UNIT_SS6_SAP: "ZZUJI001A", baris: 3 }, { ...FULL, baris: 4 }].map((r) => P.parseMasterRow(r).row);
  const { rows: kept, errors } = P.dedupMasterRows(rows);
  assert.equal(kept.length, 2);
  assert.deepEqual(errors, [{ baris: 4, unit: "ZZUJI001", alasan: "Alias duplikat di file ini" }]);
});

test("dedupMasterRows: standar dieja dua cara di file ditolak; nilai bentrok ditolak; nilai sama/parsial lolos", () => {
  const a = P.parseMasterRow({ ...FULL, baris: 2 }).row;
  const b = P.parseMasterRow({ ...FULL, KODE_UNIT_STANDAR: "ZZUJI-001", KODE_UNIT_SS6_SAP: "ZZUJI001B", baris: 3 }).row;
  assert.deepEqual(P.dedupMasterRows([a, b]).errors,
    [{ baris: 3, unit: "ZZUJI001B", alasan: "Kode standar dieja dua cara di file ini" }]);
  const c = P.parseMasterRow({ ...FULL, KODE_UNIT_SS6_SAP: "ZZUJI001C", KATEGORI_1: "Truck 50T", baris: 4 }).row;
  assert.deepEqual(P.dedupMasterRows([a, c]).errors,
    [{ baris: 4, unit: "ZZUJI001C", alasan: "Nilai bentrok di file ini" }]);
  const d = P.parseMasterRow({ ...FULL, KODE_UNIT_SS6_SAP: "ZZUJI001D", JENIS_UNIT: "", KATEGORI_1: "", baris: 5 }).row;
  const ok = P.dedupMasterRows([a, d]);
  assert.equal(ok.rows.length, 2);   // sel kosong di baris ke-2 bukan bentrok, hanya menambah alias
  assert.deepEqual(ok.errors, []);
});

test("planMasterRows: unit baru -> BARU; unit lama tanpa perubahan -> UPDATE tidak berubah; kat1 berubah -> changed", () => {
  const rows = [P.parseMasterRow(FULL).row, P.parseMasterRow(OLD).row,
    P.parseMasterRow({ ...OLD, KODE_UNIT_SS6_SAP: "A25001", KODE_UNIT_STANDAR: "A25001", KATEGORI_1: "Truck 26T UJI", baris: 5 }).row].map((r) => r);
  const { planned, errors, peringatan } = P.planMasterRows(P.dedupMasterRows(rows).rows, M, new Set());
  assert.deepEqual(errors, []);
  assert.deepEqual(peringatan, []);
  assert.deepEqual(planned.map((p) => [p.aksi, p.isNewUnit, p.isNewAlias, p.changed]),
    [["BARU", true, true, false], ["UPDATE", false, false, false], ["UPDATE", false, false, true]]);
  assert.deepEqual(planned[2].fields, { jenis: "DUMP TRUCK", owner: "PPA", tipe: "AROCS 48X45K", kat1: "Truck 26T UJI", kat2: "A2B" });   // semua field yang diisi (yang sama nilainya tidak dihitung berubah)
});

test("planMasterRows (R1): file tanpa kolom KATEGORI tidak mengubah kat1/kat2", () => {
  // Baris tanpa kunci KATEGORI_1/KATEGORI_2 sama sekali (kolom tidak ada di file) —
  // parse memberi null, plan tidak memasukkan kat1/kat2 ke fields, jadi writer mempertahankannya.
  const r = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "A25001", KODE_UNIT_STANDAR: "A25001", JENIS_UNIT: "DUMP TRUCK", baris: 2 }).row;
  assert.equal(r.kat1, null); assert.equal(r.kat2, null);
  const { planned } = P.planMasterRows([r], M, new Set());
  assert.equal(planned[0].changed, false);   // JENIS sama dengan yang tersimpan -> tidak ada perubahan
  assert.deepEqual(planned[0].fields, { jenis: "DUMP TRUCK" });
  assert.equal("kat1" in planned[0].fields, false);
  assert.equal("kat2" in planned[0].fields, false);
});

test("planMasterRows: alias pindah unit -> peringatan + changed; standar ejaan beda -> gabung + peringatan, ejaan DB dipakai", () => {
  const move = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "DA 48121 X", KODE_UNIT_STANDAR: "A25001", baris: 2 }).row;
  const spell = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "BIB-MNK-FT-01", KODE_UNIT_STANDAR: "BIB-MNK-FT-01", baris: 3 }).row;
  const { planned, errors, peringatan } = P.planMasterRows([move, spell], M, new Set());
  assert.deepEqual(errors, []);
  assert.equal(planned[0].aliasMoves, true);
  assert.equal(planned[0].changed, true);
  assert.equal(planned[1].std, "BIB-MNK-FT- 01");   // ejaan DB dipertahankan
  assert.equal(planned[1].changed, false);
  assert.equal(peringatan.length, 2);
  assert.match(peringatan[0].alasan, /pindah dari unit DA48121 ke A25001/);
  assert.match(peringatan[1].alasan, /digabung ke unit BIB-MNK-FT- 01/);
});

test("planMasterRows: standar ganda di DB ditolak", () => {
  const r = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "X1", KODE_UNIT_STANDAR: "DA48121", baris: 2 }).row;
  const { planned, errors } = P.planMasterRows([r], M, new Set(["DA48121"]));
  assert.deepEqual(planned, []);
  assert.deepEqual(errors, [{ baris: 2, unit: "X1", alasan: "Kode standar ganda di master, perbaiki dulu di halaman Master Unit" }]);
});

test("planMasterRows: ejaan tanpa strip/spasi (key) digabung ke unit DB, alias key ikut cocok", () => {
  const M2 = P.buildMaster(
    [{ id: "u9", kode_standar: "BUS-1106", jenis: "BUS", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true }],
    [{ seq: 9, alias: "BUS-1106", kode_standar: "BUS-1106", catatan: "" }]);
  const r = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "BUS1106", KODE_UNIT_STANDAR: "BUS1106", baris: 2 }).row;
  const { planned, errors, peringatan } = P.planMasterRows([r], M2, new Set());
  assert.deepEqual(errors, []);
  assert.equal(planned[0].isNewUnit, false);
  assert.equal(planned[0].isNewAlias, false);   // alias BUS1106 cocok dengan alias DB BUS-1106 lewat key
  assert.equal(planned[0].std, "BUS-1106");
  assert.equal(planned[0].stdNorm, "BUS-1106");   // norm kanonis = norm DB, dipakai writer
  assert.equal(planned[0].aliasNorm, "BUS-1106");
  assert.match(peringatan[0].alasan, /digabung ke unit BUS-1106/);
});

test("planMasterRows: key yang menunjuk dua unit berbeda ditolak; alias key ke dua unit ditolak", () => {
  const M3 = P.buildMaster(
    [{ id: "u9", kode_standar: "BUS-1106", jenis: "BUS", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true },
     { id: "u10", kode_standar: "BUS1106", jenis: "BUS", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true }],
    [{ seq: 9, alias: "BUS-1106", kode_standar: "BUS-1106", catatan: "" },
     { seq: 10, alias: "BUS1106", kode_standar: "BUS1106", catatan: "" }]);
  const r = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "BUS 1106", KODE_UNIT_STANDAR: "BUS 1106", baris: 2 }).row;
  const out = P.planMasterRows([r], M3, new Set());
  assert.deepEqual(out.planned, []);
  assert.equal(out.errors[0].alasan, "Kode standar ganda di master, perbaiki dulu di halaman Master Unit");
  const M4 = P.buildMaster(
    [{ id: "u9", kode_standar: "BUS-1106", jenis: "BUS", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true },
     { id: "u10", kode_standar: "BUS-1107", jenis: "BUS", owner: "PPA", tipe: "", kategori1: "", kategori2: "", aktif: true }],
    [{ seq: 9, alias: "BUS-1106", kode_standar: "BUS-1106", catatan: "" },
     { seq: 10, alias: "BUS1106", kode_standar: "BUS-1107", catatan: "" }]);
  const r2 = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "BUS 1106", KODE_UNIT_STANDAR: "BUS-1106", baris: 2 }).row;
  const out2 = P.planMasterRows([r2], M4, new Set());
  assert.deepEqual(out2.planned, []);
  assert.equal(out2.errors[0].alasan, "Alias ganda di master, perbaiki dulu di halaman Master Unit");
});

test("file uji 5 baris (plan §10): {baru: 1, baruAlias: 2, diperbarui: 1, dilewati: 2}", () => {
  const file = [
    { KODE_UNIT_SS6_SAP: "ZZUJI001", KODE_UNIT_STANDAR: "ZZUJI001", JENIS_UNIT: "DUMP TRUCK", OWNER: "PPA", TYPE_MODEL_UNIT: "HD785-7", KATEGORI_1: "Truck 100T", KATEGORI_2: "A2B", AKTIF: "Aktif", baris: 2 },
    { KODE_UNIT_SS6_SAP: "ZZUJI001A", KODE_UNIT_STANDAR: "ZZUJI001", baris: 3 },
    { KODE_UNIT_SS6_SAP: "A25001", KODE_UNIT_STANDAR: "A25001", KATEGORI_1: "Truck 26T UJI", baris: 4 },
    { KODE_UNIT_SS6_SAP: "", KODE_UNIT_STANDAR: "ZZUJI002", baris: 5 },
    { KODE_UNIT_SS6_SAP: "ZZUJI001", KODE_UNIT_STANDAR: "ZZUJI001", baris: 6 },
  ];
  const parsed = [], parseErrors = [];
  file.forEach((r) => { const o = P.parseMasterRow(r); if (o.error) parseErrors.push({ baris: r.baris, unit: r.KODE_UNIT_SS6_SAP, alasan: o.error }); else parsed.push(o.row); });
  const ded = P.dedupMasterRows(parsed);
  const plan = P.planMasterRows(ded.rows, M, new Set());
  // Hitungan total ditolak = error parse (baris 5, sebelum dikirim) + error perencanaan (baris 6, duplikat saat dedup).
  const sum = P.summarizeMasterUpload(plan.planned, [...ded.errors, ...plan.errors], parseErrors);
  assert.deepEqual([sum.baru, sum.baruAlias, sum.diperbarui, sum.dilewati], [1, 2, 1, 2]);
  assert.deepEqual([sum.ditolakParse, sum.ditolakRencana], [1, 1]);
  assert.deepEqual(sum.preview.map((p) => p.aksi), ["BARU", "BARU", "UPDATE", "DITOLAK", "DITOLAK"]);
  assert.deepEqual(sum.preview.filter((p) => p.aksi === "DITOLAK").map((p) => p.alasan),
    ["KODE UNIT SS6 & SAP wajib diisi", "Alias duplikat di file ini"]);
  assert.deepEqual([...parseErrors, ...ded.errors, ...plan.errors].map((e) => e.alasan),
    ["KODE UNIT SS6 & SAP wajib diisi", "Alias duplikat di file ini"]);
});

test("summarizeMasterUpload: hanya ditolak saat perencanaan -> ditolakParse 0; tanpa error -> semua 0", () => {
  const rows = [P.parseMasterRow({ ...FULL, baris: 2 }).row, P.parseMasterRow({ ...FULL, baris: 3 }).row];
  const ded = P.dedupMasterRows(rows);
  const plan = P.planMasterRows(ded.rows, M, new Set());
  const sum = P.summarizeMasterUpload(plan.planned, [...ded.errors, ...plan.errors], []);
  assert.deepEqual([sum.dilewati, sum.ditolakParse, sum.ditolakRencana], [1, 0, 1]);
  assert.deepEqual(sum.preview.filter((p) => p.aksi === "DITOLAK").map((p) => p.alasan), ["Alias duplikat di file ini"]);
  const ok = P.summarizeMasterUpload(plan.planned, [], []);   // tanpa penolakan apa pun
  assert.deepEqual([ok.dilewati, ok.ditolakParse, ok.ditolakRencana], [0, 0, 0]);
  const legacy = P.summarizeMasterUpload(plan.planned, ded.errors);   // panggil lama 2-arg tetap jalan (parse = 0)
  assert.equal(legacy.dilewati, 1);
});

test("summarizeMasterUpload (F2): 2 baris ubah 2 field unit yang sama dihitung diperbarui: 1", () => {
  const rows = [
    P.parseMasterRow({ KODE_UNIT_SS6_SAP: "A25001", KODE_UNIT_STANDAR: "A25001", KATEGORI_1: "Truck 26T UJI", baris: 2 }).row,
    P.parseMasterRow({ KODE_UNIT_SS6_SAP: "A25001B", KODE_UNIT_STANDAR: "A25001", KATEGORI_2: "C2 UJI", baris: 3 }).row,
  ];
  const plan = P.planMasterRows(P.dedupMasterRows(rows).rows, M, new Set());
  assert.equal(plan.planned.length, 2);
  assert.deepEqual(plan.planned.map((p) => p.changed), [true, true]);
  assert.equal(P.summarizeMasterUpload(plan.planned, []).diperbarui, 1);
});

test("planMasterRows (F6): alias sama dengan kode storage -> peringatan, tetap diproses", () => {
  const r = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "FS11", KODE_UNIT_STANDAR: "ZZUJI001", baris: 2 }).row;
  const { planned, errors, peringatan } = P.planMasterRows([r], M, new Set(), new Set(["FS11", "FS12"]));
  assert.deepEqual(errors, []);
  assert.equal(planned.length, 1);
  assert.match(peringatan[0].alasan, /sama dengan kode storage/);
});

test("planMasterRows (F6): alias MAINTANK / bukan kode storage -> tanpa peringatan storage", () => {
  const r = P.parseMasterRow({ KODE_UNIT_SS6_SAP: "MAINTANK", KODE_UNIT_STANDAR: "A25001", baris: 2 }).row;
  const { peringatan } = P.planMasterRows([r], M, new Set(), new Set(["FS11", "FS12"]));
  assert.deepEqual(peringatan, []);
});

test("pratinjau MST (layout): kartu membentang penuh + kode/badge tidak patah + ponsel bertumpuk", () => {
  const html = pageSource();
  // Kartu MST membentang selebar penuh grid saat tabel pratinjau tampil.
  assert.ok(html.includes(".up-grid3:has(table.mst-prev) .up-card:has(#finfoMST){grid-column:1/-1}"),
    "kartu MST harus grid-column:1/-1 saat pratinjau tampil");
  // Penyebab kata patah (overflow-wrap:anywhere) tidak boleh ada di pratinjau MST; pemakaian
  // yang sah hanya kolom keterangan tabel transfer (.tf-t td 16/17), label foto (.foto-lb small), dan nilai highlight Dashboard Penerimaan (.rd-hl .v).
  assert.equal((html.match(/overflow-wrap:anywhere/g) || []).length, 5,
    "overflow-wrap:anywhere hanya boleh lima, di kolom keterangan .tf-t, .foto-lb small, .rd-hl .v, dan popup filter tabel .tflt-pop-h/.tflt-list label");
  assert.ok(html.includes(".foto-lb small{color:var(--muted);line-height:1.3;overflow-wrap:anywhere}"),
    "overflow-wrap:anywhere kedua harus di .foto-lb small, bukan di MST");
  assert.ok(html.includes(".tf-t td:nth-child(16),.tf-t td:nth-child(17){white-space:normal;overflow-wrap:anywhere}"),
    "overflow-wrap:anywhere harus di aturan .tf-t td:nth-child(16/17), bukan di MST");
  // Kode unit + badge Aksi tidak boleh membungkus di tengah kata.
  assert.ok(html.includes("#finfoMST table.mst-prev td:nth-child(2),#finfoMST table.mst-prev td:nth-child(3){white-space:nowrap}"),
    "kolom kode harus nowrap");
  assert.ok(html.includes("#finfoMST table.mst-prev th:nth-child(4),#finfoMST table.mst-prev td:nth-child(4){width:96px;white-space:nowrap}"),
    "kolom Aksi harus nowrap");
  // Ponsel (<=640px): tabel jadi daftar bertumpuk berlabel, header disembunyikan.
  assert.ok(html.includes('#finfoMST table.mst-prev td:nth-child(5)::before{content:"Keterangan "}'),
    "mode ponsel harus punya label Keterangan per baris");
  assert.ok(html.includes("#finfoMST table.mst-prev thead{display:none}"), "mode ponsel harus sembunyikan thead");
});
