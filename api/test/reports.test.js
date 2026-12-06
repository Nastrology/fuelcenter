import test from "node:test";
import assert from "node:assert/strict";
import { ledger } from "../src/ledger.js";
import * as R from "../src/reports.js";

const d = "2030-01-01";
const D = {
  sto: [{ kode: "FS11", jenis: "MAINTANK", aktif: true }, { kode: "2505", jenis: "FT", aktif: true }],
  awal: [{ STORAGE: "FS11", TANGGAL: d, QTY: 10000 }, { STORAGE: "2505", TANGGAL: d, QTY: 0 }],
  // TRANSPORTIR differs from SUPPLIER on purpose: monthly splits penerimaan by transportir, closing by supplier.
  pen: [{ TANGGAL: d, SHIFT: 1, STORAGE: "FS11", START_FLOW: 0, END_FLOW: 5000, SUPPLIER: "PPN", TRANSPORTIR: "SADP" },
        { TANGGAL: d, SHIFT: 2, STORAGE: "FS11", START_FLOW: 0, END_FLOW: 1000, SUPPLIER: "BIB", TRANSPORTIR: "PPI" }],
  trf: [{ TANGGAL: d, SHIFT: 1, PENGISIAN: 1, DARI: "FS11", KE: "2505", START_FLOW: 0, END_FLOW: 2000 },
        { TANGGAL: d, SHIFT: 2, PENGISIAN: 1, DARI: "FS11", KE: "2505", START_FLOW: 0, END_FLOW: 500 }],
  ft: [{ TANGGAL: d, SHIFT: 1, PENGISIAN: 1, FT: "2505", FLOW_AWAL: 0, FLOW_AKHIR: 1500, SOUNDING_QTY: 520, GROUNDTEST: 0 },
       { TANGGAL: d, SHIFT: 2, PENGISIAN: 1, FT: "2505", FLOW_AWAL: 1500, FLOW_AKHIR: 1900, SOUNDING_QTY: 580, GROUNDTEST: 0 }],
  snd: [{ TANGGAL: d, SHIFT: 1, STORAGE: "FS11", QTY: 13100 }], lok: [],
};
// hand-computed: FS11 s1 13000 (sounding 13100 -> dev 100), s2 13500. 2505 s1p1 500 (dev 20), s2p1 600 (dev -20)
const L = ledger(D, d, d);

test("daily: totals per storage and day", () => {
  const g = R.daily(D, L, d).groups;
  const fs = g.MAINTANK[0], ft = g.FT[0];
  assert.deepEqual([fs.kode, fs.awal, fs.terima, fs.keluar, fs.akhir, fs.transfer], ["FS11", 10000, 6000, 2500, 13500, 0]);
  assert.deepEqual([ft.kode, ft.awal, ft.terima, ft.keluar, ft.akhir], ["2505", 0, 2500, 1900, 600]);
});

test("closing: per shift incl. shift deviation and supplier split", () => {
  const c = R.closing(D, L, d);
  const f1 = c.shifts[0].rows.find((r) => r.kode === "FS11"), f2 = c.shifts[1].rows.find((r) => r.kode === "FS11");
  assert.deepEqual([f1.awal, f1.inn, f1.out, f1.akhir, f1.qty, f1.akum, f1.shiftDev], [10000, 5000, 2000, 13000, 13100, 100, 100]);
  assert.deepEqual([f2.awal, f2.inn, f2.out, f2.akhir], [13000, 1000, 500, 13500]);
  assert.equal(c.shifts[0].supplier.PPN, 5000); assert.equal(c.shifts[0].supplier.BIB, 0);
  assert.equal(c.shifts[1].supplier.BIB, 1000);
});

test("monthly: book from SS6 usage, validation flowmeter vs SS6 per shift", () => {
  const m0 = "2030-01", Lm = ledger(D, "2030-01-01", "2030-01-31");
  const m = R.monthly(D, Lm, m0, { [d + "|2505"]: 1800 }, { [d + "|1"]: 1100, [d + "|2"]: 700 });
  const r1 = m.rows[0];
  assert.deepEqual([r1.awal, r1.terima, r1.totKeluar, r1.akhir, r1.dev], [10000, 6000, 1800, 14200, ""]);
  assert.deepEqual([r1.sup.SADP, r1.sup.PPI, r1.sup.PPN, r1.sup.BIB], [5000, 1000, 0, 0]);   // monthly splits by TRANSPORTIR, not SUPPLIER
  assert.equal(m.rows[1].awal, 14200);                         // next day opens at previous closing
  assert.deepEqual([m.validasi[0].f1, m.validasi[0].s1, m.validasi[0].f2, m.validasi[0].s2], [1500, 1100, 400, 700]);
  assert.deepEqual(m.perFt[0], { kode: "2505", flow: 1900, ss6: 1800 });
  assert.equal(m.rows.length, 31);
});

test("stock month view and flow range", () => {
  const Ls = ledger({ ...D, sto: [D.sto[1]] }, "2030-01-01", "2030-01-31");
  const s = R.stock({ ...D, sto: [D.sto[1]] }, Ls, "2505", "2030-01");
  assert.equal(s.jenis, "FT"); assert.equal(s.days[0].akhir, 600);
  const f = R.flowRange(D, D.ft, d, d, { 2505: 1800 }, { 2505: 1850 });
  assert.equal(f.rows.length, 1);                              // maintank not listed
  assert.deepEqual([f.rows[0].flowAwal, f.rows[0].flowAkhir, f.rows[0].qtyFlow, f.rows[0].ss6, f.rows[0].sap], [0, 1900, 1900, 1800, 1850]);
});

test("lastDayKey", () => {
  assert.equal(R.lastDayKey("2026-02"), "2026-02-28"); assert.equal(R.lastDayKey("2028-02"), "2028-02-29"); assert.equal(R.lastDayKey("2026-11"), "2026-11-30");
});
