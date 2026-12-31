// Non-PO Form Transaksi (31 Des 2026): enam kategori -> pengaruh stok yang benar, approve GL, BA, dan halaman.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { susunTransaksi, approveTransaksi, canApproveNonPo } from "../src/nonpo_transaksi.js";
import { toLedgerInput } from "../src/fuel.js";

const src = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const ADMIN = { id: "a", role: "ADMIN", mode: "GENERAL" }, PENERIMA = { id: "r", role: "FUELMAN", mode: "RECEIVING", boleh_terima: true };
const ST = { FS11: "MAINTANK", FS12: "MAINTANK", FS10: "FS10", 2544: "FT", 2553: "FT", 2550: "FT" };
const dep = (sudah = false) => ({ storage: async (k) => (ST[k] ? { kode: k, jenis: ST[k], aktif: true } : null), sudahDiFlowmeter: async () => sudah });
const dasar = { tanggal: "2026-12-31", shift: 1, alasan: "tes" };
const susun = (o, u = ADMIN, sudah = false) => susunTransaksi({ ...dasar, ...o }, u, dep(sudah));
const inti = (o) => [o.jenis, o.dari, o.ke, o.qty];

test("Penerimaan BIB: tujuan bertambah, kategori BIB tercatat, flow masuk rantai jalur", async () => {
  const o = await susun({ kategori: "PENERIMAAN", kategori_bib: "ga", no_dokumen: "33587", ke: "FS12", jalur: "Jalur 5", flow_awal: 500000, flow_akhir: 514850, detail: { sumber: "BIB", lain: "x" } });
  assert.deepEqual(inti(o), ["PASOK", null, "FS12", 14850]);
  assert.deepEqual([o.kategori_bib, o.sumber, o.jalur, o.flow_awal, o.flow_akhir], ["GA", "BIB", "Jalur 5", 500000, 514850]);
  assert.equal("lain" in o.detail, false);
  const lain = await susun({ kategori: "PENERIMAAN", no_dokumen: "1", ke: "FS12", jalur: "Jalur 5", flow_awal: 1, flow_akhir: 2, detail: { sumber: "LAIN", trs: "Bagian X" } });
  assert.equal(lain.kategori_bib, null);
});

test("Transfer FT-FS: flow FT tidak pernah masuk kolom flow jalur (rantai jalur tidak rusak)", async () => {
  const o = await susun({ kategori: "TRANSFER", dari: "2544", ke: "FS12", jalur: "Jalur 5", flow_awal: 100000, flow_akhir: 113900 });
  assert.deepEqual(inti(o), ["TRANSFER", "2544", "FS12", 13900]);
  assert.deepEqual([o.jalur, o.flow_awal, o.flow_akhir], [null, null, null]);
  assert.deepEqual([o.flow_ft, o.flow_ft_awal, o.flow_ft_akhir, o.detail.jl], ["2544", 100000, 113900, "Jalur 5"]);
  await assert.rejects(susun({ kategori: "TRANSFER", dari: "2544", ke: "2550", jalur: "Jalur 5", flow_awal: 1, flow_akhir: 2 }), /maintank/);
});

test("Pengurasan, IBC, Penyesuaian, Limbah: pengaruh stok sesuai alur", async () => {
  assert.deepEqual(inti(await susun({ kategori: "KURAS", dari: "2553", flow_awal: 0, flow_akhir: 13900, detail: { tuj: "IBC" } })), ["KELUAR", "2553", null, 13900]);
  assert.deepEqual(inti(await susun({ kategori: "KURAS", ke: "FS11", jalur: "Jalur 6", qty: 250, detail: { src: "UNIT", tuj: "FS", unit: "DT 1" } })), ["PASOK", null, "FS11", 250]);
  assert.deepEqual(inti(await susun({ kategori: "KURAS", qty: 250, detail: { src: "UNIT", tuj: "IBC", unit: "DT 1" } })), ["CATATAN", null, null, 250]);
  await assert.rejects(susun({ kategori: "KURAS", qty: 250, detail: { src: "UNIT", tuj: "IBC", unit: "FT 2553" } }), /FT\/tangki kita/);
  assert.deepEqual(inti(await susun({ kategori: "IBC", ke: "2550", qty: 300 })), ["PASOK", null, "2550", 300]);
  assert.deepEqual(inti(await susun({ kategori: "SESUAI", dari: "2550", ke: "2544", qty: 30 })), ["TRANSFER", "2550", "2544", 30]);
  assert.deepEqual(inti(await susun({ kategori: "SESUAI", dari: "FS12", qty: 10, detail: { bentuk: "KOREKSI", arah: "KURANG" } })), ["KELUAR", "FS12", null, 10]);
  await assert.rejects(susun({ kategori: "SESUAI", dari: "FS12", ke: "2550", qty: 10 }), /Transfer Stock/);
  assert.deepEqual(inti(await susun({ kategori: "LIMBAH", dari: "2544", flow_awal: 113900, flow_akhir: 115000 })), ["LIMBAH", "2544", null, 1100]);
  assert.deepEqual(inti(await susun({ kategori: "LIMBAH", dari: "IBC", qty: 5, detail: { adaflow: "TIDAK" } })), ["CATATAN", null, null, 5]);
  await assert.rejects(susun({ kategori: "LIMBAH", alasan: "", dari: "2544", flow_awal: 1, flow_akhir: 2 }), /Alasan/);
});

test("Keluar FT yang sudah ada di flowmeter tidak dipotong lagi: centang staf atau otomatis dari Laporan FT", async () => {
  const rec = { kategori: "TRANSFER", dari: "2544", ke: "FS12", jalur: "Jalur 5", flow_awal: 1, flow_akhir: 11 };
  const a = await susun({ ...rec, sudah_flowmeter: 1 }), b = await susun(rec, PENERIMA, true);
  for (const o of [a, b]) { assert.deepEqual(inti(o), ["PASOK", null, "FS12", 10]); assert.equal(o.unit_sumber, "2544"); assert.match(o.keterangan, /Sudah tercatat di flowmeter 2544/); }
  await assert.rejects(susun({ ...rec, sudah_flowmeter: 1 }, PENERIMA), /ADMIN\/SCM\/GL/);
  assert.equal((await susun({ kategori: "LIMBAH", dari: "2544", flow_awal: 1, flow_akhir: 2, sudah_flowmeter: 1 })).jenis, "CATATAN");
});

test("Ledger: KELUAR mengurangi asal, CATATAN tidak berpengaruh", async () => {
  const npo = [{ tanggal: "2026-12-31", shift: 1, jenis: "KELUAR", dari: "2553", ke: null, qty: 100 }, { tanggal: "2026-12-31", shift: 1, jenis: "CATATAN", dari: "2553", ke: null, qty: 70 }];
  const D = await toLedgerInput({ query: async (s) => ({ rows: /FROM non_po_movements/.test(s) ? npo : [] }) });
  assert.equal(D.pen.length, 0); assert.equal(D.trf.length, 1);
  assert.deepEqual([D.trf[0].DARI, D.trf[0].END_FLOW - D.trf[0].START_FLOW], ["2553", 100]);
});

test("Approve: hanya GL Mode General, nomor BA lanjut dari nomor terbesar, tidak bisa dua kali", async () => {
  assert.equal(canApproveNonPo({ role: "GL", mode: "GENERAL" }), true);
  assert.equal(canApproveNonPo({ role: "ADMIN", jabatan: "GL FUEL", mode: "GENERAL" }), true);
  assert.equal(canApproveNonPo(ADMIN), false); assert.equal(canApproveNonPo({ role: "GL", mode: "RECEIVING" }), false);
  const q = [], c = (r) => ({ query: async (s, p) => { q.push([s, p]); return { rows: /SELECT id, tanggal/.test(s) ? [r] : /split_part/.test(s) ? [{ n: 6 }] : [] }; } });
  assert.equal(await approveTransaksi(c({ tanggal: "2026-12-31", kategori: "LIMBAH" }), "x", { id: "g", nama: "GL Tes" }), "07/BA/PPA-FA-LOG/XII/2026");
  assert.ok(q.some(([s, p]) => /rev_gl=\$4/.test(s) && p[3] === "GL Tes"));   // Arsip BA limbah membaca no_dokumen + rev_gl
  await assert.rejects(approveTransaksi(c({ tanggal: "2026-12-31", kategori: "IBC", approved_at: "x" }), "x", { id: "g" }), /sudah di-approve/);
  await assert.rejects(approveTransaksi(c({ tanggal: "2026-12-31", kategori: null }), "x", { id: "g" }), /Data lama/);
});

test("Halaman: satu tombol Form Transaksi, dibungkus, dimuat setelah main.js", () => {
  const js = src("public/js/nonpo.js"), h = src("public/index.html");
  assert.ok(h.indexOf("/js/nonpo.js") > h.indexOf("/js/main.js")); assert.match(h, /css\/nonpo\.css/);
  assert.match(js, /<\/i>Form Transaksi<\/button>/); assert.doesNotMatch(js, /Total Non-PO/);
  const w = { nonpoForm() {} }; vm.runInNewContext(js, { window: w, mtCodes: () => ["FS11", "FS12"] });
  assert.deepEqual(Object.keys(w).sort(), ["FCnonpo", "nonpoForm", "pgNonPo"]);   // tidak menimpa fungsi global lain
  const { ang, katDari } = w.FCnonpo;
  assert.deepEqual(["1.500", "1.500,5", "36,5", "100000", ""].map(ang), [1500, 1500.5, 36.5, 100000, ""]);
  assert.equal(ang(36.125), 36.125);
  assert.deepEqual([{ JENIS: "PASOK", SUMBER: "BIB" }, { JENIS: "PASOK", SUMBER: "UNIT", UNIT_SUMBER: "IBC 2" }, { JENIS: "PASOK", SUMBER: "UNIT", UNIT_SUMBER: "ember" }, { JENIS: "TRANSFER", DARI: "2544", KE: "FS12" }, { JENIS: "TRANSFER", DARI: "FS12", KE: "2544" }, { JENIS: "LIMBAH" }].map(katDari),
    ["PENERIMAAN", "IBC", "KURAS", "TRANSFER", "SESUAI", "LIMBAH"]);
});
