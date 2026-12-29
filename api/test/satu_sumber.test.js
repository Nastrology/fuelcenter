// Satu sumber hitungan kritikal (cache 20261229sv): basis Joseph —
// penerimaan quantity flow, tera/DO pembanding, vendor dari quantity flow,
// transfer flow awal/akhir, stok administrasi vs aktual sounding terpisah,
// coverage satu stok + satu pemakaian + batas tertulis, over-capacity perlu dicek.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { utamaHitung, coverageStatus, COVERAGE_BATAS } from "../src/presisi.js";
import { monthly } from "../src/reports.js";

const main = readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");

test("utama: quantity flow fokus, tera/DO pembanding, vendor PPN/SADP/PPI dari flow", () => {
  const u = utamaHitung({
    penRows: [
      { transportir: "ppn", qty_flow: 20040, vol_tera: 20000, kapasitas: 20000, dev_actual: -40, dev_do: 40 },
      { transportir: "SADP", qty_flow: 10000, vol_tera: 10100, kapasitas: 10000, dev_actual: 100, dev_do: 0 },
      { transportir: "PPI", flow_awal: 500, flow_akhir: 5500, vol_tera: 4900, kapasitas: 5000, dev_actual: -100, dev_do: 0 },
    ],
    trf: [{ START_FLOW: 1000, END_FLOW: 16000 }, { START_FLOW: 2000, END_FLOW: 7000 }],
    perFt: [{ flow: 12000 }, { flow: 3000 }],
    snap: [
      { kode: "FS12", jenis: "MAINTANK", admin: 593588, snd: 540998, cap: 545000, capValid: true },
      { kode: "FS11", jenis: "MAINTANK", admin: 400000, snd: 390000, cap: 545000, capValid: true },
      { kode: "A533", jenis: "FT", admin: 50874, snd: 15557, cap: 0, capValid: false },
    ],
    cfg: { pakai: 680000 }, pos: { d: "2026-12-27", s: 1 },
    ss6Max: { d: "2026-12-26", s: 2 }, sapMax: "2026-12-25",
    from: "2026-12-01", to: "2026-12-27", pengeluaranSs6: 14500, avg1: 600000, avg1n: 7, valid: true,
  });
  assert.equal(u.penerimaan.quantityFlow, 35040);
  assert.equal(u.penerimaan.teraSounding, 35000);
  assert.equal(u.penerimaan.quantityDo, 35000);
  assert.equal(u.penerimaan.deviasiTera, -40);
  assert.equal(u.penerimaan.deviasiDo, 40);
  assert.deepEqual(u.penerimaan.vendor, { PPN: 20040, SADP: 10000, PPI: 5000, LAINNYA: 0 });
  assert.equal(u.transfer.quantity, 20000);
  assert.equal(u.pengeluaran.flowFt, 15000);
  assert.equal(u.pengeluaran.ss6, 14500);
  assert.equal(u.stok.administrasi, 1044462);
  assert.equal(u.stok.aktualSounding, 946555);
  assert.equal(u.stok.selisih, 946555 - 1044462);
  assert.deepEqual(u.stok.melebihiKapasitas, [{ kode: "FS12", administrasi: 593588, kapasitas: 545000, lebih: 48588 }]);
  assert.deepEqual(u.cut, { d: "2026-12-26", s: 2 });
  assert.equal(u.sementara, true);
  assert.equal(u.coverage.stokDasar, u.stok.administrasi);
  assert.equal(u.coverage.pemakaianPerHari, 680000);
  assert.equal(u.coverage.hari, 1044462 / 680000);
  assert.equal(u.coverage.status, "KRITIS");
});

test("coverage batas tertulis sama: Aman >=5, Waspada >=3, Kritis <3", () => {
  assert.deepEqual(COVERAGE_BATAS, { aman: 5, waspada: 3 });
  assert.equal(coverageStatus(5), "AMAN");
  assert.equal(coverageStatus(4.7), "WASPADA");
  assert.equal(coverageStatus(3), "WASPADA");
  assert.equal(coverageStatus(2.67), "KRITIS");
  assert.equal(coverageStatus(null), "TIDAK VALID");
});

test("monthly: total terima vendor tanpa Non-PO, Non-PO terpisah, stok akhir tetap fisik", () => {
  const D = {
    sto: [{ kode: "FS11", jenis: "MAINTANK" }],
    pen: [
      { TANGGAL: "2026-12-01", SHIFT: 1, TRANSPORTIR: "PPN", START_FLOW: 0, END_FLOW: 100000 },
      { TANGGAL: "2026-12-01", SHIFT: 1, TRANSPORTIR: "NON-PO", START_FLOW: 0, END_FLOW: 71693 },
    ],
  };
  const L = { FS11: { slots: [{ d: "2026-12-01", s: 1, awal: 1000000, terima: 171693, keluar: 0, qtyFlow: 0, akhir: 1171693, qty: 1100000, dev: -71693 }], prev: null } };
  const r = monthly(D, L, "2026-12-01".slice(0, 7), {}, {});
  const row = r.rows[0];
  assert.equal(row.terima, 100000);
  assert.equal(row.terimaNonPo, 71693);
  assert.equal(row.akhir, 1000000 + 100000 + 71693);
  assert.match(r.context.source, /Non-PO terpisah/);
});

test("frontend: gauge over-capacity perlu dicek, label administrasi/aktual/selisih, simulasi aktual vs rencana", () => {
  assert.match(main, /Perlu dicek — stok administrasi melebihi kapasitas/);
  assert.match(main, /stok administrasi melebihi kapasitas — perlu dicek/);
  assert.doesNotMatch(main, /Stok administrasi semua storage ÷ pemakaian/);
  assert.doesNotMatch(main, /Aman ≥5 · Waspada ≥3 · Kritis <3 hari/);
  assert.match(main, /Rata-rata Refueling shift 1/);
  assert.match(main, /Penerimaan \(quantity flow\)/);
  assert.match(main, /R\.utama\.penerimaan\.quantityFlow/);
  assert.match(main, /Penerimaan aktual s\/d/);
  assert.match(main, /total sebulan \(aktual\+rencana\)/);
  assert.match(main, /Coverage proyeksi maintank/);
  assert.match(main, /Total penerimaan \(quantity flow vendor\)/);
  assert.match(main, /over\?chip\('Perlu dicek/);
});
