import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../src/presisi_core.js";

test("toNum (old toNum_): decimal comma, thousands, parentheses, blanks", () => {
  assert.equal(P.toNum("210,0"), 210); assert.equal(P.toNum("1.234,5"), 1234.5); assert.equal(P.toNum("1,234.5"), 1234.5);
  assert.equal(P.toNum("1,234"), 1234); assert.equal(P.toNum("1.234"), 1234); assert.equal(P.toNum("12.5"), 12.5);
  assert.equal(P.toNum("(100)"), -100); assert.equal(P.toNum(""), 0); assert.equal(P.toNum(null), 0); assert.equal(P.toNum("abc"), 0); assert.equal(P.toNum(7), 7);
});

test("toDateKey: dd.mm.yyyy, ISO, Excel serial, junk", () => {
  assert.equal(P.toDateKey("01.11.2026"), "2026-11-01"); assert.equal(P.toDateKey("2026-11-1"), "2026-11-01"); assert.equal(P.toDateKey("2026-11-01T00:00:00.000Z"), "2026-11-01");
  assert.equal(P.toDateKey("5/11/2026"), "2026-11-05"); assert.equal(P.toDateKey(46327), "2026-11-01");   // Excel serial: 2026-01-01 is 46023, Nov 1 is day 305 -> 46023+304
  assert.equal(P.toDateKey("xx"), ""); assert.equal(P.toDateKey(""), "");
  assert.equal(P.lastDayKey("2026-02"), "2026-02-28"); assert.equal(P.lastDayKey("2026-11"), "2026-11-30");
});

test("sapR1: unit from Order (before -1201) or from Text (before first dot)", () => {
  assert.equal(P.sapR1("GD7507-1201-X", "zzz"), "GD7507"); assert.equal(P.sapR1("PDA3PLT300", ""), "PDA3PLT300");
  assert.equal(P.sapR1("", "LV-1611.KM-133196"), "LV-1611"); assert.equal(P.sapR1(null, "NODOT"), "NODOT"); assert.equal(P.sapR1(null, null), "");
});

const M = P.buildMaster(
  [{ id: "u1", kode_standar: "DA48121", jenis: "DUMP TRUCK", owner: "PPA", tipe: "AROCS", kategori1: "Truck 40T", kategori2: "A2B", aktif: true }, { id: "u2", kode_standar: "LV-1611", jenis: "LV", owner: "PPA", tipe: "HILUX", kategori1: "Lowboy", kategori2: "A2S", aktif: false }],
  [{ seq: 1, alias: "DA48121", kode_standar: "DA48121", catatan: "" }, { seq: 2, alias: "da 48121 x", kode_standar: "DA48121", catatan: "alias" }, { seq: 3, alias: "LV1611", kode_standar: "LV-1611", catatan: "" }]);

test("master lookup: alias (case/space-insensitive), '-120B' stripping, unknown", () => {
  assert.equal(P.lookupStd("DA 48121   X", M), "DA48121"); assert.equal(P.lookupStd("lv1611", M), "LV-1611");
  assert.equal(P.lookupStd("ZZ-120B", M), "ZZ"); assert.equal(P.lookupStd("", M), "");
  assert.equal(P.resolveUnit("da48121", M), "u1"); assert.equal(P.resolveUnit("LV1611", M), "u2"); assert.equal(P.resolveUnit("UNKNOWN", M), null);
  assert.equal(P.inMaster("DA48121", M), true); assert.equal(P.inMaster("NOPE", M), false);
  assert.deepEqual([M.rows[0].kat1, M.rows[0].kat2, M.rows[2].kat1, M.rows[2].kat2], ["Truck 40T", "A2B", "Lowboy", "A2S"]);
  assert.deepEqual([M.rows[0].aktif, M.rows[2].aktif], [true, false]);
});

test("recommend: similar codes ranked, junk gives nothing", () => {
  const r = P.recommend("DA4812", M, 5);
  assert.equal(r[0].std, "DA48121"); assert.deepEqual(P.recommend("", M, 5), []); assert.deepEqual(P.recommend("QQQ", M, 5), []);
});

test("parseSs6Row: positional row -> DB shape; unusable rows -> null", () => {
  const row = ["TRX/1", " gd7507 ", 1300000000, "2026-11-01", 1, "05:09:47", "210,0", 18005.4, 2522, "B12", "FM1", "MOB", "2026-11-01", "05:09:47"];
  const o = P.parseSs6Row(row);
  assert.deepEqual([o.transaction_id, o.unit_raw, o.tanggal, o.shift, o.jam, o.volume, o.gas_station, o.dibuat_pada], ["TRX/1", "gd7507", "2026-11-01", 1, "05:09:47", 210, "2522", "2026-11-01 05:09:47"]);
  assert.equal(P.parseSs6Row(["", "A", "", "2026-11-01", 1, "", 5, "", "2522"]), null);          // no transaction id
  assert.equal(P.parseSs6Row(["T", "A", "", "garbage", 1, "", 5, "", "2522"]), null);            // no valid date
  assert.equal(P.parseSs6Row(["T", "A", "", "2026-11-01", 1, "", 5, "", ""]), null);             // no gas station
});

test("parseSapRow: ids as numbers, qty, dates, R_1 from Text", () => {
  const r = new Array(26).fill(""); r[0] = 1300000000; r[3] = "2522"; r[4] = 261; r[6] = 4915276065; r[7] = 28; r[8] = "2026-11-11"; r[9] = -10; r[19] = "2026-11-11"; r[22] = "LV-1611.KM-133196"; r[24] = "13:08:00";
  const o = P.parseSapRow(r);
  assert.deepEqual([o.material_document, o.doc_item, o.sloc, o.mvt_type, o.qty, o.doc_date, o.unit_raw, o.time_of_entry], ["4915276065", "28", "2522", "261", -10, "2026-11-11", "LV-1611", "13:08:00"]);
  assert.equal(P.idStr("4915276065.0"), "4915276065"); assert.equal(P.parseSapRow(new Array(26).fill("")), null);
});

test("txExportSheets: RINGKASAN, SS6 and SAP sheets with per-day totals and status", () => {
  const ss6 = [
    { d: "2026-12-01", id: "T1", raw: "LV-1611", shift: 1, jam: "07:10:00", v: 50, hm: 1200, gs: "FT01", lokasi: "PIT A", fm: "Budi" },
    { d: "2026-12-01", id: "T2", raw: "LV-1611", shift: 2, jam: "19:00:00", v: 30.25, hm: null, gs: "FT02", lokasi: null, fm: null },
    { d: "2026-12-02", id: "T3", raw: "LV 1611", shift: 1, jam: "08:00:00", v: 40, hm: 1210, gs: "FT01", lokasi: "PIT A", fm: "Budi" },
  ];
  const sap = [
    { d: "2026-12-01", doc: "4900001", item: "1", mvt: "261", sloc: "FT01", order: "LV-1611-1201", text: "LV-1611.KM", ref: "", t: "09:00:00", q: 80.25 },
    { d: "2026-12-03", doc: "4900002", item: "1", mvt: "261", sloc: "FT01", order: "", text: "", ref: "", t: "10:00:00", q: 10 },
  ];
  const X = P.txExportSheets({ unit: { c: "LV-1611", j: "LV", o: "PPA", t: "HILUX" }, from: "2026-12-01", to: "2026-12-31", ss6, sap, dibuat: "2026-12-15 08:00 WITA" });
  assert.deepEqual(Object.keys(X), ["RINGKASAN", "SS6", "SAP"]);
  const R = X.RINGKASAN, row = (label) => R.find((r) => r[0] === label);
  assert.deepEqual(row("Unit"), ["Unit", "LV-1611"]);
  assert.deepEqual(row("Periode"), ["Periode", "2026-12-01 s/d 2026-12-31"]);
  assert.deepEqual(row("SS6"), ["SS6", 3, 120.25]);
  assert.deepEqual(row("SAP"), ["SAP", 2, 90.25]);
  assert.deepEqual(row("DEV (SS6 - SAP)"), ["DEV (SS6 - SAP)", "", 30]);
  assert.deepEqual(row("Status"), ["Status", "TIDAK PRESISI"]);
  assert.deepEqual(row("Hari tidak presisi"), ["Hari tidak presisi", 2]);
  // one line per date that has SS6 or SAP, sorted, then TOTAL
  assert.deepEqual(row("2026-12-01"), ["2026-12-01", 2, 80.25, 1, 80.25, 0, "PRESISI"]);
  assert.deepEqual(row("2026-12-02"), ["2026-12-02", 1, 40, 0, 0, 40, "TIDAK PRESISI"]);
  assert.deepEqual(row("2026-12-03"), ["2026-12-03", 0, 0, 1, 10, -10, "TIDAK PRESISI"]);
  assert.deepEqual(R[R.length - 1], ["TOTAL", 3, 120.25, 2, 90.25, 30, "TIDAK PRESISI"]);
  // raw rows keep every transaction, with a TOTAL line
  assert.equal(X.SS6.length, 1 + 3 + 1);
  assert.deepEqual(X.SS6[2], ["2026-12-01", "T2", "LV-1611", 2, "19:00:00", 30.25, "", "FT02", "", ""]);
  assert.deepEqual(X.SS6[4], ["TOTAL", "3 transaksi", "", "", "", 120.25]);
  assert.equal(X.SAP.length, 1 + 2 + 1);
  assert.deepEqual(X.SAP[1], ["2026-12-01", "4900001", "1", "261", "FT01", "LV-1611-1201", "LV-1611.KM", "", "09:00:00", 80.25]);
  assert.deepEqual(X.SAP[3], ["TOTAL", "2 baris", "", "", "", "", "", "", "", 90.25]);
});

test("txExportSheets: one day, no data -> status '-' and empty sheets keep their headers", () => {
  const X = P.txExportSheets({ unit: { c: "D85-162" }, from: "2026-12-05", to: "2026-12-05", ss6: [], sap: [] });
  assert.deepEqual(X.RINGKASAN.find((r) => r[0] === "Periode"), ["Periode", "2026-12-05"]);
  assert.deepEqual(X.RINGKASAN.find((r) => r[0] === "Status"), ["Status", "-"]);
  assert.equal(X.SS6[0][1], "Transaction ID"); assert.equal(X.SAP[0][1], "Material Doc");
  assert.equal(P.presisiStatus(100.4, 100), "PRESISI"); assert.equal(P.presisiStatus(100.6, 100), "TIDAK PRESISI");
});

test("Export transaksi: route, RPC and the unit modal use one combined file", async () => {
  const fs = await import("node:fs");
  const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(src("src/presisi.js"), /r\.get\("\/transactions\/export"/);
  assert.match(src("src/presisi.js"), /rangeError\(from, to, 62\)/);
  assert.match(src("src/rpc.js"), /apiTransactionsExport\(\[t, std, from, to\]\)/);
  const main = src("public/js/main.js");
  assert.match(main, /run\('apiTransactionsExport',S\.token,code,from,to\)/);
  assert.match(main, /\['RINGKASAN','SS6','SAP'\]\.forEach/);
  assert.match(main, /txXls\(u\.c,dayKey\(1\),dayKey\(S\.N\)\)/);   // whole month from the unit modal
  assert.match(main, /txXls\(code,dayKey\(k\),dayKey\(k\)\)/);       // one day from the Transaksi box
  assert.match(main, /c\.hasAttribute\('data-noxp'\)/);              // the day's SS6/SAP cards lose their single-sheet Export
});
