import test from "node:test";
import assert from "node:assert/strict";
import { ledger } from "../src/ledger.js";

const sto = [{ kode: "FS11", jenis: "MAINTANK" }, { kode: "2505", jenis: "FT" }];
const day = "2026-11-01";

test("maintank receives from vendor and sends to FT; FT consumes via flowmeter", () => {
  const D = {
    sto,
    awal: [{ STORAGE: "FS11", TANGGAL: day, QTY: 10000 }, { STORAGE: "2505", TANGGAL: day, QTY: 0 }],
    pen: [{ TANGGAL: day, SHIFT: 1, STORAGE: "FS11", START_FLOW: 100, END_FLOW: 5100 }],      // +5000
    trf: [{ TANGGAL: day, SHIFT: 1, PENGISIAN: 1, DARI: "FS11", KE: "2505", START_FLOW: 0, END_FLOW: 2000 }], // 2000 FS11 -> 2505
    ft: [{ TANGGAL: day, SHIFT: 1, PENGISIAN: 1, FT: "2505", FLOW_AWAL: 0, FLOW_AKHIR: 1500, SOUNDING_QTY: 520 }],
    snd: [], lok: [],
  };
  const L = ledger(D, day, day);
  const fs11 = L.FS11.slots.find((s) => s.d === day && s.s === 1);
  assert.equal(fs11.awal, 10000); assert.equal(fs11.terima, 5000); assert.equal(fs11.keluar, 2000); assert.equal(fs11.akhir, 13000);
  const ft = L["2505"].slots.find((s) => s.d === day && s.s === 1 && s.p === 1);
  assert.equal(ft.terimaFS, 2000); assert.equal(ft.qtyFlow, 1500); assert.equal(ft.akhir, 500);
  assert.equal(ft.dev, 20);                       // sounding 520 - book 500
  const next = L["2505"].slots.find((s) => s.d === day && s.s === 1 && s.p === 2);
  assert.equal(next.awal, 500);                   // next slot opens at previous book closing
});

test("groundtest reduces flow quantity; reset in Stock Awal overrides the book", () => {
  const D = {
    sto: [{ kode: "2505", jenis: "FT" }],
    awal: [{ STORAGE: "2505", TANGGAL: day, QTY: 1000 }, { STORAGE: "2505", TANGGAL: "2026-11-02", QTY: 300, KETERANGAN: "stock opname" }],
    pen: [], trf: [], snd: [], lok: [],
    ft: [{ TANGGAL: day, SHIFT: 1, PENGISIAN: 1, FT: "2505", FLOW_AWAL: 0, FLOW_AKHIR: 400, GROUNDTEST: 50 }],
  };
  const L = ledger(D, day, "2026-11-02");
  const s1 = L["2505"].slots.find((s) => s.d === day && s.s === 1 && s.p === 1);
  assert.equal(s1.qtyFlow, 350); assert.equal(s1.akhir, 650);
  const s2 = L["2505"].slots.find((s) => s.d === "2026-11-02" && s.s === 1 && s.p === 1);
  assert.equal(s2.awal, 300);                     // opname reset applied on 2 Nov
});

test("tandon are whatever the admin made MAINTANK: a tank without the FS prefix works as a maintank and as a transfer source", () => {
  const D = {
    sto: [{ kode: "TK16", jenis: "MAINTANK" }, { kode: "2505", jenis: "FT" }, { kode: "FS11", jenis: "FT" }],   // FS11 reclassified as a plain FT by the admin
    awal: [{ STORAGE: "TK16", TANGGAL: day, QTY: 5000 }, { STORAGE: "2505", TANGGAL: day, QTY: 0 }],
    pen: [{ TANGGAL: day, SHIFT: 1, STORAGE: "TK16", START_FLOW: 0, END_FLOW: 1000 }],
    trf: [{ TANGGAL: day, SHIFT: 1, PENGISIAN: 1, DARI: "TK16", KE: "2505", START_FLOW: 0, END_FLOW: 800 }],
    ft: [], snd: [], lok: [],
  };
  const L = ledger(D, day, day);
  const tk = L.TK16.slots.find((s) => s.s === 1);
  assert.equal(tk.p, 0);                                   // one slot per shift = maintank behaviour
  assert.deepEqual([tk.awal, tk.terima, tk.keluar, tk.akhir], [5000, 1000, 800, 5200]);
  const ft = L["2505"].slots.find((s) => s.s === 1 && s.p === 1);
  assert.equal(ft.terimaFS, 800);                          // counted as "received from a tank", not as FT-to-FT transfer-in
  assert.equal(ft.transferIn, 0);
  assert.ok(L.FS11.slots.find((s) => s.p === 1), "FS11 is now an FT: two pengisian slots per shift");
});

test("stock awal tengah bulan tanpa opname tidak memutus ledger: awal 24 Des = closing 23 Des (FS12)", () => {
  const D = {
    sto: [{ kode: "FS12", jenis: "MAINTANK" }],
    awal: [
      { STORAGE: "FS12", TANGGAL: "2026-12-01", QTY: 355052 },
      { STORAGE: "FS12", TANGGAL: "2026-12-24", QTY: 233961 },   // sisa upload closing, bukan opname
    ],
    pen: [{ TANGGAL: "2026-12-22", SHIFT: 2, STORAGE: "FS12", START_FLOW: 0, END_FLOW: 242129 }],
    trf: [{ TANGGAL: "2026-12-24", SHIFT: 1, PENGISIAN: 1, DARI: "FS12", KE: "2505", START_FLOW: 0, END_FLOW: 285810 }],
    ft: [], snd: [], lok: [],
  };
  const L = ledger(D, "2026-12-22", "2026-12-24");
  const s23 = L.FS12.slots.find((x) => x.d === "2026-12-23" && x.s === 2);
  const s24 = L.FS12.slots.find((x) => x.d === "2026-12-24" && x.s === 1);
  assert.equal(s23.akhir, 597181);
  assert.equal(s24.awal, 597181);        // bukan 233961
  assert.equal(s24.akhir, 311371);       // 597181 - 285810, tidak minus
  // rentang satu hari 24 Des juga tidak lompat
  const one = ledger(D, "2026-12-24", "2026-12-24").FS12.slots.find((x) => x.s === 1);
  assert.equal(one.awal, 597181);
});
