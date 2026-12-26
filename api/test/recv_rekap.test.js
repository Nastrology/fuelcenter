import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rekapPenerimaan, computeTangkiFromData } from "../src/tangki_dashboard.js";
import { bolehClosing, slotClosing, cleanClosing, pilihQty, akhirBukuSlot } from "../src/closing.js";
import { sapDate, materialMap, sapGrSheet, GR_HEAD, INFO_HEAD } from "../src/recv_sap.js";

// ---------- rekap penerimaan (total / per transportir / per jalur) ----------
const rv = (o) => ({ tanggal: "2026-12-13", shift: 1, storage: "FS11", transportir: "PPN", jalur: "Jalur 1", qty_flow: 1000, ...o });

test("rekap: total, per transportir (label rapi, urut volume), per jalur (urut nomor, kosong terakhir)", () => {
  const out = rekapPenerimaan([
    rv({ transportir: "ppn", qty_flow: 1000 }),
    rv({ transportir: " PPN ", jalur: "Jalur 10", qty_flow: 500 }),
    rv({ transportir: "SADP", jalur: "Jalur 2", qty_flow: 3000 }),
    rv({ transportir: "PPI", jalur: "", qty_flow: null }),      // qty NULL: tetap 1 ritase, volume 0
    rv({ transportir: "BIB", qty_flow: 9999, deleted_at: "2026-12-13" }),   // terhapus: tidak ikut
  ]);
  assert.deepEqual(out.total, { volume: 4500, ritase: 4 });
  assert.deepEqual(out.perTransportir.map((x) => [x.label, x.volume, x.ritase]), [["SADP", 3000, 1], ["PPN", 1500, 2], ["PPI", 0, 1]]);
  assert.deepEqual(out.perJalur.map((x) => x.label), ["JALUR 1", "JALUR 2", "JALUR 10", "(kosong)"]);
});

test("rekap: hanya baris dalam periode/shift yang dipilih", () => {
  const out = rekapPenerimaan([rv({ shift: 1 }), rv({ shift: 2, qty_flow: 7 })], (d, s) => Number(s) === 2);
  assert.deepEqual(out.total, { volume: 7, ritase: 1 });
});

test("dashboard tangki memuat blok penerimaan dari semua tandon (receivingsAll)", () => {
  const d = {
    maintank: ["FS11"], nonPo: [], cap: {}, capResmi: {},
    receivings: [rv({})],
    receivingsAll: [rv({}), rv({ storage: "FS99", transportir: "PPI", qty_flow: 200 })],
    ledgerInput: { sto: [{ kode: "FS11", jenis: "MAINTANK", aktif: true }], awal: [], pen: [], trf: [], ft: [], snd: [], lok: [] },
  };
  const out = computeTangkiFromData(d, { from: "2026-12-13", to: "2026-12-13", shift: "" }, { today: "2026-12-13" });
  assert.deepEqual(out.penerimaan.total, { volume: 1200, ritase: 2 });
  assert.equal(out.penerimaan.perTransportir.length, 2);
});

// ---------- closing maintank ----------
const fm = { role: "FUELMAN", mode: "RECEIVING", boleh_terima: true };
const slots = { now: { tanggal: "2026-12-13", shift: 1 }, prev: { tanggal: "2026-12-12", shift: 2 } };

test("closing: siapa boleh", () => {
  assert.equal(bolehClosing(fm), true);
  assert.equal(bolehClosing({ ...fm, boleh_terima: false }), false);
  assert.equal(bolehClosing({ role: "FUELMAN", mode: "GENERAL", boleh_terima: true }), false);
  assert.equal(bolehClosing({ role: "GL", mode: "GENERAL" }), true);
  assert.equal(bolehClosing({ role: "GL", mode: "TRANSFER" }), false);
  assert.equal(bolehClosing({ role: "VIEWER", mode: "GENERAL" }), false);
  assert.equal(bolehClosing(null), false);
});

test("closing: slot sekarang dan sebelumnya (jam WITA, shift 05:00/17:00)", () => {
  const at = (iso) => Date.parse(iso + "+08:00");
  assert.deepEqual(slotClosing(at("2026-12-13T10:00:00")), slots);
  assert.deepEqual(slotClosing(at("2026-12-13T18:00:00")), { now: { tanggal: "2026-12-13", shift: 2 }, prev: { tanggal: "2026-12-13", shift: 1 } });
  assert.deepEqual(slotClosing(at("2026-12-14T02:00:00")), { now: { tanggal: "2026-12-13", shift: 2 }, prev: { tanggal: "2026-12-13", shift: 1 } });
});

test("closing: input dibersihkan; bawaan slot sekarang", () => {
  const c = cleanClosing({ storage: " fs11 ", sounding: "150,5", temp: "30", keterangan: "  ok   cek  " }, fm, slots);
  assert.deepEqual(c, { tanggal: "2026-12-13", shift: 1, storage: "FS11", sounding: 150.5, temp: 30, qty: null, keterangan: "ok cek" });
  assert.equal(cleanClosing({ storage: "FS11", sounding: 0, tanggal: "2026-12-12", shift: 2 }, fm, slots).shift, 2);
});

test("closing: penolakan", () => {
  const bad = (b, u = fm) => assert.throws(() => cleanClosing(b, u, slots));
  bad({ sounding: 10 });                                                   // tanpa maintank
  bad({ storage: "FS11" });                                                // tanpa sounding
  bad({ storage: "FS11", sounding: -1 });
  bad({ storage: "FS11", sounding: 10, qty: -5 });
  bad({ storage: "FS11", sounding: 10, shift: 3 });
  bad({ storage: "FS11", sounding: 10, tanggal: "2026-12-13", shift: 2 }); // shift belum berjalan
  bad({ storage: "FS11", sounding: 10, tanggal: "2026-12-12", shift: 1 }); // penerima lapangan: terlalu lama
  // staf General boleh mengisi slot lama, tapi tetap tidak boleh slot yang belum berjalan
  assert.equal(cleanClosing({ storage: "FS11", sounding: 10, tanggal: "2026-12-01", shift: 1 }, { role: "GL", mode: "GENERAL" }, slots).tanggal, "2026-12-01");
  bad({ storage: "FS11", sounding: 10, tanggal: "2026-12-14", shift: 1 }, { role: "GL", mode: "GENERAL" });
});

test("closing: liter dari tabel tera, manual hanya bila tera kosong", () => {
  assert.deepEqual(pilihQty(12000, 5), { qty: 12000, sumber: "tera" });
  assert.deepEqual(pilihQty(null, 5), { qty: 5, sumber: "manual" });
  assert.throws(() => pilihQty(null, null), /Qty \(L\) manual/);
});

test("closing: stock buku akhir slot dari ledger", () => {
  const L = { FS11: { slots: [{ d: "2026-12-13", s: 1, akhir: 11500 }] } };
  assert.equal(akhirBukuSlot(L, "FS11", "2026-12-13", 1), 11500);
  assert.equal(akhirBukuSlot(L, "FS11", "2026-12-13", 2), null);
  assert.equal(akhirBukuSlot(L, "FS99", "2026-12-13", 1), null);
});

// ---------- rekap SAP (GR 101) ----------
test("SAP: tanggal DD.MM.YYYY", () => {
  assert.equal(sapDate("2026-12-03"), "03.12.2026");
  assert.equal(sapDate(""), "");
});

test("SAP: material/plant per SLoc, cadangan nilai paling sering", () => {
  const mm = materialMap([
    { sloc: "FS11", material: "M1", plant: "P1", n: 5 }, { sloc: "FS11", material: "M2", plant: "P1", n: 9 },
    { sloc: "FS12", material: "M1", plant: "P1", n: 3 },
  ]);
  assert.deepEqual(mm.bySloc.FS11, { material: "M2", plant: "P1" });
  assert.deepEqual(mm.bySloc.FS12, { material: "M1", plant: "P1" });
  assert.deepEqual(mm.umum, { material: "M2", plant: "P1" });
});

test("SAP: satu baris per DO, urut tanggal/shift/jam, qty = qty flow (cadangan flow akhir - awal)", () => {
  const mm = materialMap([{ sloc: "FS11", material: "M1", plant: "P1", n: 1 }]);
  const rows = sapGrSheet([
    { tanggal: "2026-12-13", shift: 2, jam_start: "18:00", storage: "FS11", no_dokumen: "DO-2", nopol: "DA 1", transportir: "ppn", no_po: "45", qty_flow: 8000.456, kapasitas: 8000, jalur: "Jalur 1", driver: "Budi", approval_gl: "" },
    { tanggal: "2026-12-12", shift: 1, jam_start: "08:00", jam_stop: "08:40", storage: "FS77", no_dokumen: "DO-1", nopol: "DA 2", transportir: "SADP", no_po: "46", qty_flow: null, flow_awal: 100, flow_akhir: 5100, kapasitas: 5000 },
    { tanggal: "2026-12-12", shift: 1, storage: "FS11", no_dokumen: "DO-X", deleted_at: "x", qty_flow: 1 },
  ], mm);
  assert.deepEqual(rows[0], [...GR_HEAD, "", ...INFO_HEAD]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1].slice(0, 12), ["12.12.2026", "12.12.2026", "DO-1", "DA 2", "SADP", "46", "M1", 5000, "L", "P1", "FS77", "101"]);
  assert.deepEqual(rows[2].slice(0, 12), ["13.12.2026", "13.12.2026", "DO-2", "DA 1", "PPN", "45", "M1", 8000.46, "L", "P1", "FS11", "101"]);
  assert.equal(rows[1][17], "08:00-08:40");
  // Flow Awal/Akhir/Qty Flow di ujung kolom info; kolom GR SAP di depan tidak bergeser
  assert.deepEqual(rows[0].slice(-3), ["Flow Awal", "Flow Akhir", "Qty Flow"]);
  assert.deepEqual(rows[1].slice(-3), [100, 5100, 5000]);
  assert.deepEqual(rows[2].slice(-3), ["", "", 8000.46]);   // tanpa flow: kosong, tidak dikarang
});

// ---------- halaman ----------
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
test("halaman: tombol rekap, closing, bukti BA, dan rekap SAP terpasang", () => {
  const main = src("../public/js/main.js"), recv = src("../public/fc-recv.js");
  assert.match(main, /function tgRecvBlock\(/);
  assert.match(main, /function tgClosingForm\(/);
  assert.match(main, /id="tgClose"/);
  assert.match(main, /function recvBukti\(/);
  assert.match(main, /BERITA ACARA PENERIMAAN BBM/);
  assert.match(main, /id="rvSap"/);
  assert.match(main, /id="rvRefresh"/);   // refresh bongkaran web general tanpa reload halaman
  assert.match(main, /\$\('#rvRefresh'\)\.onclick=function\(\)\{ var b=this; b\.disabled=true; rcClear\(\); FCdraftLoad\(\);/);
  assert.match(main, /run\('apiRecvSap'/);
  assert.doesNotMatch(recv, /id="rvClose"/); // tombol closing lama diganti halaman Sounding Akhir
  assert.match(recv, /id="snSave"/);
  assert.match(recv, /run\('apiClosingSave'/);
  assert.match(recv, /FCrecvRekap\(/);
  const rpc = src("../src/rpc.js");
  for (const f of ["apiRecvSap", "apiClosingInfo", "apiClosingSave"]) assert.match(rpc, new RegExp(f));
});

test("daftar penerimaan: Export Data original + Export GR", () => {
  const main = src("../public/js/main.js");
  assert.match(main, /id="rvXlsData"[^>]*>⬇ Export Data<\/button>/);
  assert.match(main, /id="rvSap"[^>]*>⬇ Export GR<\/button>/);
  assert.doesNotMatch(main, /Rekap SAP \(GR\)<\/button>/);
  assert.match(main, /\$\('#rvXlsData'\)\.onclick=recvDataXls;/);
  const seg = main.slice(main.indexOf("function recvDataAoa"), main.indexOf("function recvDataXls"));
  const recvDataAoa = new Function("fdate", "num", "recvCalc", "bTxt", "aprStatus", "F", seg + "; return recvDataAoa;")(
    (d) => d, (v) => (v === "" || v == null ? "" : Number(v)),
    () => ({ qty: 10040, vol: 10000, devAct: 40, devDo: 40, lost: 40 / 10040, devDoP: 40 / 10040, sel: 1.5 }),
    () => ({ t: "B35" }), () => "MENUNGGU", { grErr: "" });
  const aoa = recvDataAoa([{ TANGGAL: "2026-12-26", SHIFT: 1, TRANSPORTIR: "PPN", DRIVER: "A", NO_DOKUMEN: "56495/PPN/XII/2026",
    KAPASITAS: 10000, JALUR: "Jalur 7", STORAGE: "FS15", START_FLOW: 100, END_FLOW: 10140, QTY_FLOW: 10040, VOL_TERA: 10000,
    DEV_ACT: 40, DEV_DO: 40, APPROVAL_GL: "GL", CREATED_BY: "X", _gr: { aktif: [1] } }], ["2026-12-01", "2026-12-26"]);
  assert.equal(aoa[2].length, 37);
  assert.equal(aoa[2][0], "Tanggal"); assert.equal(aoa[2][36], "Validasi GR");
  assert.equal(aoa[3][6], "56495/PPN/XII/2026"); assert.equal(aoa[3][24], 10040); assert.equal(aoa[3][36], "✓");
  assert.equal(aoa[4][0], "TOTAL"); assert.equal(aoa[4][24], 10040); assert.equal(aoa[4][26], 40);
});
