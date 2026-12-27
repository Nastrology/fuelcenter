import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { matchRefuelTransactions, canonicalFtCode, dedupeRefuelTransactions, ftPengeluaranGroups } from "../src/report_routes.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const main = read("../public/js/main.js");
const html = read("../public/index.html");
const rpc = read("../src/rpc.js");

const apk = (over = {}) => ({
  unit: "DA25090", unit_id: "u1", tanggal: "2026-12-26", tanggal_kalender: "2026-12-26",
  shift: 1, jam: "08:32:47", volume: 139, hm: 14910, ft: "2562", lokasi: "B11-B18",
  fuelman: "MUHAMA", input_by: "123", created: "2026-12-26 08:32:47", owner: "", ...over,
});
const ss6 = (over = {}) => ({
  transaction_id: "DA03/FLO/2612/FUEL/38384", unit: "DA25090", unit_id: "u1",
  tanggal: "2026-12-26", shift: 1, jam: "08:32:47", volume: 139, hm: 14910,
  ft: "FT2562", lokasi: "B11-B18", fuelman: "MUHAMA", input_by: "MOB", owner: "PPA", ...over,
});

test("transaksi APK ketemu upload SS6 memakai Transaction ID SS6", () => {
  const out = matchRefuelTransactions([apk()], [ss6()]);
  assert.equal(out.ss6, 1);
  assert.equal(out.sendiri, 0);
  assert.equal(out.rows[0].transaction_id, "DA03/FLO/2612/FUEL/38384");
  assert.equal(out.rows[0].id_sumber, "SS6");
  assert.equal(out.rows[0].owner, "PPA");
});

test("yang tidak ketemu memakai ID FuelCenter berurutan per tanggal", () => {
  const out = matchRefuelTransactions([
    apk({ unit: "E541", unit_id: "u2", jam: "08:31:32", volume: 187, hm: 13968 }),
    apk({ unit: "E542", unit_id: "u3", jam: "08:31:46", volume: 152, hm: 15878.3 }),
    apk({ unit: "E541", unit_id: "u2", tanggal: "2026-12-25", tanggal_kalender: "2026-12-25", jam: "09:00:00", volume: 100, hm: 13000 }),
  ], [ss6({ unit: "LAIN", unit_id: "u9" })]);
  assert.equal(out.ss6, 0);
  assert.equal(out.sendiri, 3);
  assert.deepEqual(out.rows.map((x) => x.transaction_id), [
    "FC/FUEL/20261226/0001", "FC/FUEL/20261226/0002", "FC/FUEL/20261225/0001",
  ]);
});

test("satu baris upload SS6 tidak dipakai dua transaksi APK", () => {
  const out = matchRefuelTransactions([apk(), apk({ jam: "08:32:50" })], [ss6()]);
  assert.equal(out.ss6, 1);
  assert.equal(out.sendiri, 1);
  assert.equal(out.rows.filter((x) => x.id_sumber === "SS6").length, 1);
  assert.match(out.rows.find((x) => x.id_sumber === "FC").transaction_id, /^FC\/FUEL\/20261226\/0001$/);
});

test("jam jauh dan HM beda tidak dipasangkan walau unit/volume/FT sama", () => {
  const out = matchRefuelTransactions([apk()], [ss6({ jam: "10:00:00", hm: 15000 })]);
  assert.equal(out.ss6, 0);
  assert.equal(out.sendiri, 1);
});

test("halaman Report Transaksi Refueling ada di menu, filter, tabel, dan Export Data", () => {
  assert.match(html, /<div class="ng" data-l="Pengeluaran"><button type="button" class="lb ng-h"[^>]*>Pengeluaran[\s\S]*?<button class="sb-it" data-p="fu-refuel-report"[^>]*data-l="Report Transaksi"[\s\S]*?<span>Report Transaksi<\/span><\/button>\s*<div class="tg m-tg" data-l="Presisi Laporan vs SAP">/);
  assert.match(main, /'fu-refuel-report':pgRefuelReport/);
  assert.match(main, /pageH\('Report Transaksi Refueling'/);
  assert.match(main, /apiRefuelingTransactions',S\.token,rg\[0\],rg\[1\],sh/);
  assert.match(main, /id="rrXls"[^>]*>⬇ Export Data<\/button>/);
  assert.match(main, /refuelReportAoa\(rows\)/);
  assert.match(rpc, /apiRefuelingTransactions/);
  for (const col of ["Transaction ID", "Unit", "Tanggal", "Shift", "Jam", "Volume (L)", "HM", "FT", "Lokasi", "Fuelman", "Input By", "Created", "Owner"])
    assert.ok(main.includes(col), col);
});

test("validasi FT A533: rincian SS6/input teman tanpa dobel total 17.466", () => {
  assert.equal(canonicalFtCode("FT52533AMM"), "A533");
  assert.equal(canonicalFtCode("52533"), "A533");
  assert.equal(canonicalFtCode("FT A533"), "A533");
  assert.equal(canonicalFtCode("FT52505AMM"), "5601");
  assert.equal(canonicalFtCode("FT2538"), "5602");
  const base = { tanggal: "2026-12-24", shift: 1, ft: "FT52533AMM", lokasi: "Camar", fuelman: "TEMAN" };
  const apkRows = [
    { ...base, unit: "HD7807", unit_id: "u1", jam: "08:00:00", volume: 10000, hm: 100, input_by: "1", created: "2026-12-24 08:00:00" },
    { ...base, unit: "HD7811", unit_id: "u2", jam: "09:00:00", volume: 7000, hm: 200, input_by: "1", created: "2026-12-24 09:00:00" },
  ];
  const uploaded = [
    { ...base, transaction_id: "SS6-1", unit: "HD7807", unit_id: "u1", jam: "08:00:30", volume: 10000, hm: 100 },
    { ...base, transaction_id: "SS6-2", unit: "H54005", unit_id: "u3", jam: "10:00:00", volume: 466, hm: 300 },
    { ...base, transaction_id: "SS6-LAIN", unit: "HD9999", unit_id: "u9", jam: "10:00:00", volume: 999, hm: 1, ft: "2527" },
  ];
  const groups = ftPengeluaranGroups(dedupeRefuelTransactions(apkRows, uploaded), "A533", "2026-12-24", "2026-12-24");
  assert.equal(groups["2026-12-24|1"].total, 17466);
  assert.equal(groups["2026-12-24|1"].rows.length, 3);
  assert.deepEqual(groups["2026-12-24|1"].rows.map((x) => x.volume), [10000, 7000, 466]);
});
