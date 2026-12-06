import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as S from "../src/sla.js";
import { buildMaster } from "../src/presisi_core.js";

const rec = (tgl, jam, tid, vol, hm, fromHm = false) =>
  ({ key: `${tgl} ${jam} ${tid}`, tgl, vol, hm, fromHm });

test("normUnit / prefixOf (reference vectors)", () => {
  assert.equal(S.normUnit("MH 1508"), "MH1508");
  assert.equal(S.normUnit("MH-1508"), "MH1508");
  assert.equal(S.normUnit("mh1508 "), "MH1508");
  assert.equal(S.normUnit("LV EKA-1002"), "LVEKA1002");
  assert.equal(S.prefixOf("LV EKA-1002"), "LV");
  assert.equal(S.prefixOf("D85162"), "D");
  assert.equal(S.prefixOf("WT-BTN-1810"), "WT");
  assert.equal(S.prefixOf(""), "");
});

test("periodKey: D = date, W = Monday, M = YYYY-MM", () => {
  assert.equal(S.periodKey("2026-12-05", "D"), "2026-12-05");
  assert.equal(S.periodKey("2026-12-05", "M"), "2026-12");
  assert.equal(S.periodKey("2026-12-05", "W"), "2026-11-30"); // Saturday -> Monday 30 Nov
  assert.equal(S.periodKey("2026-12-07", "W"), "2026-12-07"); // Monday stays
  assert.equal(S.periodKey("2026-12-06", "W"), "2026-11-30"); // Sunday -> Monday 30 Nov
  assert.deepEqual(S.periodList("2026-12-05", "2026-12-07", "D"), ["2026-12-05", "2026-12-06", "2026-12-07"]);
  assert.deepEqual(S.periodList("2026-11-30", "2026-12-07", "W"), ["2026-11-30", "2026-12-07"]);
  assert.deepEqual(S.periodList("2026-11-15", "2026-12-05", "M"), ["2026-11", "2026-12"]);
});

test("lookupHm: shift 2 takes biggest stop, else smallest start; open segment = hm_awal", () => {
  const idx = S.buildHmIndex([
    { unit_raw: "HD7807", tanggal: "2026-12-05", shift: "D", hm_awal: 100, hm_akhir: 120 },
    { unit_raw: "HD7807", tanggal: "2026-12-05", shift: "D", hm_awal: 200, hm_akhir: 230 },
    { unit_raw: "HD7807", tanggal: "2026-12-05", shift: "D", hm_awal: 500, hm_akhir: null }, // open segment
  ]);
  assert.equal(S.lookupHm(idx, "HD7807", "2026-12-05", 1), 110);   // (100+120)/2, smallest start
  assert.equal(S.lookupHm(idx, "HD7807", "2026-12-05", 2), 500);   // open segment: stop=500 is biggest
  assert.equal(S.lookupHm(idx, "HD7807", "2026-12-06", 1), null);  // no segment that day
  assert.equal(S.lookupHm(idx, "NOPE", "2026-12-05", 1), null);
  const open = S.buildHmIndex([{ unit_raw: "U1", tanggal: "2026-12-05", shift: "D", hm_awal: 777.7, hm_akhir: null }]);
  assert.equal(S.lookupHm(open, "U1", "2026-12-05", 1), 777.7);    // open -> hm_awal, not a midpoint
});

test("computeUnit: longest non-decreasing chain, tie takes the LATER index", () => {
  const c = S.computeUnit([rec("2026-12-01", "08:00:00", "t1", 100, 100), rec("2026-12-01", "09:00:00", "t2", 100, 110), rec("2026-12-01", "10:00:00", "t3", 100, 105)]);
  assert.equal(c.totalHm, 5);          // chain 100 -> 105 (110 dropped, tie goes to later index)
  assert.equal(c.dibuang, 1);
  assert.equal(c.hmAwal, 100); assert.equal(c.hmAkhir, 105);
  assert.equal(c.liter, 300); assert.equal(c.lhm, 60); assert.equal(c.hml, 0.017);
  assert.equal(c.daily["2026-12-01"].buang, 1);
});

test("computeUnit: jump filter uses median-atas x 10, min 50", () => {
  // deltas 10, 10, 880 -> pos [10,10,880], med = pos[1] = 10, limit = max(50, 100) = 100
  const c = S.computeUnit([rec("2026-12-01", "08:00:00", "t1", 100, 100), rec("2026-12-01", "09:00:00", "t2", 100, 110),
    rec("2026-12-01", "10:00:00", "t3", 100, 120), rec("2026-12-01", "11:00:00", "t4", 100, 1000)]);
  assert.equal(c.totalHm, 20); assert.equal(c.dibuang, 1); assert.equal(c.hmAkhir, 120);
  // deltas 5, 20, 30 -> med = pos[floor(3/2)] = 20, limit 200: everything counts
  const d = S.computeUnit([rec("2026-12-01", "08:00:00", "t1", 10, 100), rec("2026-12-01", "09:00:00", "t2", 10, 105),
    rec("2026-12-01", "10:00:00", "t3", 10, 125), rec("2026-12-01", "11:00:00", "t4", 10, 155)]);
  assert.equal(d.totalHm, 55); assert.equal(d.dibuang, 0);
  // delta 40 with med 0 (all other deltas 0) -> limit = max(50, 0) = 50: 40 counts
  const e = S.computeUnit([rec("2026-12-01", "08:00:00", "t1", 10, 100), rec("2026-12-01", "09:00:00", "t2", 10, 100), rec("2026-12-01", "10:00:00", "t3", 10, 140)]);
  assert.equal(e.totalHm, 40); assert.equal(e.dibuang, 0);
});

test("computeUnit: single point, no HM, daily attribution to the delta end date", () => {
  const one = S.computeUnit([rec("2026-12-01", "08:00:00", "t1", 50, 1234.5)]);
  assert.equal(one.totalHm, 0); assert.equal(one.hmAwal, 1234.5); assert.equal(one.hmAkhir, 1234.5);
  assert.equal(one.lhm, null); assert.equal(one.hml, null);
  const none = S.computeUnit([rec("2026-12-01", "08:00:00", "t1", 50, null), rec("2026-12-01", "09:00:00", "t2", 60, 0)]);
  assert.equal(none.totalHm, 0); assert.equal(none.hmAwal, null); assert.equal(none.dibuang, 0);
  assert.equal(none.lhm, null);
  const two = S.computeUnit([rec("2026-12-01", "08:00:00", "t1", 100, 100), rec("2026-12-02", "08:00:00", "t2", 100, 115, true)]);
  assert.equal(two.daily["2026-12-01"].hm, 0); assert.equal(two.daily["2026-12-02"].hm, 15); // delta on the end date
  assert.equal(two.daily["2026-12-01"].awal, null); assert.equal(two.daily["2026-12-02"].awal, 100);
  assert.equal(two.daily["2026-12-02"].akhir, 115); assert.equal(two.dariHm, 1);
  assert.equal(two.daily["2026-12-02"].dariHm, 1);
});

test("statusOf: all six values, DISPENSER beats NO HM", () => {
  assert.equal(S.statusOf(null, null, 0, 0), "TIDAK ISI");
  assert.equal(S.statusOf(null, null, 0, 3, true), "DISPENSER");   // dispenser without HM is still DISPENSER
  assert.equal(S.statusOf(50, null, 20, 3, true), "DISPENSER");
  assert.equal(S.statusOf(null, null, 0, 3), "NO HM");
  assert.equal(S.statusOf(50, null, 20, 3), "-");
  assert.equal(S.statusOf(80, 70, 20, 3), "OVER");
  assert.equal(S.statusOf(60, 70, 20, 3), "OK");
  assert.equal(S.statusOf(70, 70, 20, 3), "OK"); // equal is not over
});

test("dispenser marker: (g2) fallback is active — isDispenser is false for every unit in Fase 1", () => {
  assert.equal(S.DISPENSER_ACTIVE, false);
  assert.equal(S.isDispenserInfo({ jenis: "FUEL TRUCK" }), true); // the marker itself works...
  assert.equal(S.isDispenserInfo({ jenis: "DUMP TRUCK" }), false);
  // ...but computeRange never flags a unit while DISPENSER_ACTIVE is false (FT40107 gap, §11)
  const M = buildMaster([{ id: "u1", kode_standar: "BIB-MNK-FT- 01", jenis: "FUEL TRUCK", owner: "BIB", tipe: "FT", kategori1: "", kategori2: "", aktif: true }], []);
  const out = S.computeRange([
    { transaction_id: "t1", unit_raw: "BIB MNK FT - 01", unit_id: "u1", tanggal: "2026-12-05", shift: 1, jam: "08:00:00", volume: 1000, hm: 100, gas_station: "2545", lokasi: "", fuelman: "A" },
    { transaction_id: "t2", unit_raw: "BIB MNK FT - 01", unit_id: "u1", tanggal: "2026-12-05", shift: 1, jam: "09:00:00", volume: 1000, hm: 110, gas_station: "2545", lokasi: "", fuelman: "A" },
  ], [], M, { from: "2026-12-05", to: "2026-12-05", gran: "D" });
  assert.equal(out.rows[0].status, "-"); // not DISPENSER while (g2) holds
  assert.equal(out.rows[0].totalHm, 10);
});

test("computeRange: chain per (unit, month) — a cross-month range uses two chains, not one", () => {
  const M = buildMaster([], []);
  const rows = [
    { transaction_id: "a", unit_raw: "U1", unit_id: null, tanggal: "2026-01-30", shift: 1, jam: "08:00:00", volume: 100, hm: 100, gas_station: "2545", lokasi: "", fuelman: "" },
    { transaction_id: "b", unit_raw: "U1", unit_id: null, tanggal: "2026-01-31", shift: 1, jam: "08:00:00", volume: 100, hm: 110, gas_station: "2545", lokasi: "", fuelman: "" },
    { transaction_id: "c", unit_raw: "U1", unit_id: null, tanggal: "2026-02-01", shift: 1, jam: "08:00:00", volume: 100, hm: 105, gas_station: "2545", lokasi: "", fuelman: "" },
    { transaction_id: "d", unit_raw: "U1", unit_id: null, tanggal: "2026-02-02", shift: 1, jam: "08:00:00", volume: 100, hm: 115, gas_station: "2545", lokasi: "", fuelman: "" },
  ];
  const out = S.computeRange(rows, [], M, { from: "2026-01-30", to: "2026-02-02", gran: "D" });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].totalHm, 20); // 10 (Jan) + 10 (Feb); one long chain would give 15 and drop 105
  assert.equal(out.rows[0].dibuang, 0);
  assert.equal(out.rows[0].hmAwal, 100); assert.equal(out.rows[0].hmAkhir, 115);
  assert.equal(out.rows[0].b["2026-01-30"][1], 0); assert.equal(out.rows[0].b["2026-01-31"][1], 10);
  assert.equal(out.rows[0].b["2026-02-02"][1], 10);
});

test("computeRange: fallback dariHm, unregistered, FT summary, shift split, multi-FT", () => {
  const M = buildMaster(
    [{ id: "u1", kode_standar: "HD7807", jenis: "DUMP TRUCK", owner: "PPA", tipe: "HD785-7", kategori1: "Truck 100T", kategori2: "A2B", aktif: true }],
    [{ seq: 1, alias: "HD7807", kode_standar: "HD7807", catatan: "" }]);
  const ss6 = [
    { transaction_id: "t1", unit_raw: "HD7807", unit_id: "u1", tanggal: "2026-12-05", shift: 1, jam: "08:00:00", volume: 400, hm: null, gas_station: "2545", lokasi: "PIT", fuelman: "BUDI  SANTOSO" },
    { transaction_id: "t2", unit_raw: "HD7807", unit_id: "u1", tanggal: "2026-12-05", shift: 2, jam: "14:00:00", volume: 800, hm: null, gas_station: "FS10", lokasi: "PIT", fuelman: "BUDI SANTOSO" },
    { transaction_id: "t3", unit_raw: "ZZ9999", unit_id: null, tanggal: "2026-12-05", shift: 1, jam: "09:00:00", volume: 50, hm: 10, gas_station: "2545", lokasi: "", fuelman: "X" },
  ];
  const hm = [{ unit_raw: "HD7807", tanggal: "2026-12-05", shift: "D", hm_awal: 1000, hm_akhir: 1020 }];
  const out = S.computeRange(ss6, hm, M, { from: "2026-12-05", to: "2026-12-05", gran: "D" });
  assert.equal(out.rows.length, 2);
  const hd = out.rows.find((r) => r.unit === "HD7807");
  assert.equal(hd.terdaftar, true); assert.equal(hd.kat, "DUMP TRUCK"); assert.equal(hd.model, "HD785-7");
  assert.equal(hd.kat1, "Truck 100T"); assert.equal(hd.kat2, "A2B"); assert.equal(hd.tipe, "HD");
  assert.equal(hd.n, 2); assert.equal(hd.liter, 1200); assert.equal(hd.dariHm, 2); // both HM from hm_readings
  assert.equal(hd.totalHm, 0); // both fallback HM are equal (1010, 1010) -> no delta
  assert.equal(hd.status, "NO HM");
  const zz = out.rows.find((r) => r.unit === "ZZ9999");
  assert.equal(zz.terdaftar, false); assert.equal(zz.kat, ""); assert.equal(zz.tipe, "ZZ");
  assert.equal(out.belumTerdaftar, 1);
  assert.deepEqual(out.periods, ["2026-12-05"]);
  assert.equal(out.ft.length, 2);
  const f2545 = out.ft.find((f) => f.gs === "2545");
  assert.equal(f2545.s1trx, 2); assert.equal(f2545.liter, 450); assert.equal(f2545.units, 2);
  assert.equal(f2545.fuelmen, 2); // "BUDI  SANTOSO" normalises to one fuelman + X
  assert.equal(out.info.ftCount, 2);
  assert.equal(out.info.shift1.trx, 2); assert.equal(out.info.shift1.liter, 450);
  assert.equal(out.info.shift2.trx, 1); assert.equal(out.info.shift2.liter, 800);
  assert.equal(out.info.avgPerTrx, 416.67);
  assert.equal(out.info.multiFt, 1); // HD7807 filled at 2545 and FS10
  // shift filter changes the computation itself
  const s1 = S.computeRange(ss6, hm, M, { from: "2026-12-05", to: "2026-12-05", gran: "D", shift: "1" });
  assert.equal(s1.rows.find((r) => r.unit === "HD7807").liter, 400);
  assert.equal(s1.rows.find((r) => r.unit === "HD7807").n, 1);
});

test("periodKey in the browser matches the server (same function, two places — §3.5)", () => {
  const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "index.html"), "utf8");
  const m = html.match(/function slaPeriodKey\(tgl, gran\) \{[\s\S]*?\n\}/);
  assert.ok(m, "index.html must define slaPeriodKey");
  const browserFn = new Function(`${m[0].replace("function slaPeriodKey", "function __pk")}; return __pk;`)(); // eslint-disable-line no-new-func
  for (const [tgl, gran, want] of [["2026-12-05", "D", "2026-12-05"], ["2026-12-05", "W", "2026-11-30"], ["2026-12-07", "W", "2026-12-07"], ["2026-12-05", "M", "2026-12"]]) {
    assert.equal(browserFn(tgl, gran), want);
    assert.equal(S.periodKey(tgl, gran), want);
  }
});
