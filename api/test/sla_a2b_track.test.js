import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { computeSlaA2bTrack, computeSlaKategori, computeSlaUnitTransactions, hmLiterStats, comparePortalMaster, slaA2bType, slaCategoryType, SLA_A2B_TYPES } from "../src/sla_a2b_track.js";

const units = [
  { id: "1", kode_standar: "E2001", owner: "PPA", tipe: "PC 2000-8", aktif: true },
  { id: "2", kode_standar: "E8501", owner: "PPA", tipe: "PC850-8R1", aktif: true },
  { id: "3", kode_standar: "E3401", owner: "PPA", tipe: "PC3400-11M0", aktif: true },
  { id: "4", kode_standar: "E1251", owner: "PPA", tipe: "PC 1250-8R", aktif: true },
  { id: "5", kode_standar: "E3951", owner: "PPA", tipe: "CAT395", aktif: true },
  { id: "6", kode_standar: "E1252", owner: "AMM", tipe: "PC 1250SP-11R", aktif: true },
  { id: "7", kode_standar: "HD1", owner: "PPA", tipe: "HD785-7", aktif: true },
];
const txs = [
  { unit_id: "1", tanggal: "2026-12-01", shift: 1, jam: "08:00:00", volume: 1000 },
  { unit_id: "1", tanggal: "2026-12-02", shift: 2, jam: null, volume: 900 },
  { unit_id: "1", tanggal: "2026-12-03", shift: 2, jam: "20:00:00", volume: 0 },
  { unit_id: "6", tanggal: "2026-11-15", shift: 1, jam: "07:00:00", volume: 700 },
  { unit_id: "7", tanggal: "2026-12-01", shift: 1, jam: "08:00:00", volume: 500 },
];

test("type Data Studio dipetakan dari penulisan master unit", () => {
  assert.deepEqual(SLA_A2B_TYPES, ["PC2000-8", "PC850-8R1", "PC3400-11M0", "PC1250-8R", "CAT395", "PC1250-11"]);
  assert.equal(slaA2bType("PC 2000-8"), "PC2000-8");
  assert.equal(slaA2bType("PC 1250SP-11R"), "PC1250-11");
  assert.equal(slaA2bType("HD785-7"), "");
});

test("ACH OTIF target 99, volume 0 koreksi tidak dihitung", () => {
  const d = computeSlaA2bTrack(units, txs, { month: "2026-12" });
  assert.equal(d.target, 99);
  assert.equal(d.summary.populasi, 6);
  assert.equal(d.summary.total, 2);
  assert.equal(d.summary.otif, 1);
  assert.equal(d.summary.ach, 50);
  assert.equal(d.byType.length, 6);
  assert.equal(d.byType[0].type, "PC2000-8");
  assert.equal(d.detail.length, 6);
  assert.equal(d.trends.daily.length, 31);
  assert.equal(d.trends.weekly.length, 12);
  assert.equal(d.trends.monthly.length, 12);
  assert.deepEqual(d.trends.yearly.map((x) => x.key), ["2026"]);
});

test("filter type/vendor/shift/unit bekerja", () => {
  const d = computeSlaA2bTrack(units, txs, { month: "2026-11", type: "PC1250-11", owner: "AMM", shift: "1", q: "E1252" });
  assert.equal(d.summary.populasi, 1);
  assert.equal(d.summary.ach, 100);
  assert.equal(d.detail[0].unit, "E1252");
});

test("frontend card, trend, detail, cache sa8 terpasang", () => {
  const js = fs.readFileSync(new URL("../public/js/sla-a2b-track.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const routes = fs.readFileSync(new URL("../src/report_routes.js", import.meta.url), "utf8");
  assert.match(js, /ACH OTIF Refuelling by Type/);
  assert.match(js, /slaA2bTypeLastText/);
  assert.doesNotMatch(js, /lastUnit\.unit/);
  assert.match(js, /Daily \(%\)/);
  assert.match(js, /Weekly \(%\)/);
  assert.match(js, /Monthly \(%\)/);
  assert.match(js, /Yearly \(%\)/);
  assert.match(js, /Detail Unit/);
  assert.match(js, /sa2bDQ/);
  assert.match(js, /sa2bDStatus/);
  assert.match(js, /sa2bDSort/);
  assert.match(html, /sla-a2b-track\.js\?v=20270101sa8/);
  assert.doesNotMatch(js, /Portal vs Master Unit/);
  assert.match(routes, /portalUnitList/);
  assert.match(routes, /unit_raw/);
  assert.match(routes, /\/sla\/a2b-track/);
  assert.match(routes, /\/sla\/kategori/);
  assert.match(js, /SLA A2B Wheel/);
  assert.match(js, /SLA A2S/);
  assert.match(js, /SLA Non A2B/);
  assert.match(js, /data-sa2b-type/);
  assert.match(js, /data-sa2b-unit/);
  assert.match(js, /Transaksi di bawah target/);
  assert.match(js, /Unit & Refuelling Terakhir/);
  assert.match(js, /transaksiBawahTarget/);
  assert.match(js, /PERBANDINGAN HM \/ LITER/);
  assert.match(js, /Transaksi terakhir/);
  assert.match(js, /sa2bShowTx/);
  assert.match(js, /sa2bTxNext/);
  assert.match(js, /\[10,25,50,100,150\]/);
  assert.match(js, /sa2bPeriodBtn/);
  assert.match(js, /sa2bTrendFilter/);
  assert.match(js, /data-sa2b-trend/);
  assert.match(js, /Pakai periode ini/);
  assert.match(js, /sla\/kategori\/unit/);
  assert.doesNotMatch(js, /Klik untuk transaksi di bawah target/);
  assert.doesNotMatch(js, /Card per type · garis kuning target 99%/);
  assert.doesNotMatch(js, /Klik untuk unit & refuelling terakhir/);
  assert.match(routes, /computeSlaUnitTransactions/);
  assert.match(routes, /\/sla\/kategori\/unit/);
});

test("klik card: transaksi di bawah target + unit per type refuelling terakhir", () => {
  const d = computeSlaA2bTrack(units, [
    { transaction_id: "DA03/FLO/2612/FUEL/1", unit_id: "1", tanggal: "2026-12-01", shift: 1, jam: "08:00:00", volume: 1000, hm: 100, gas_station: "FT2552", lokasi: "B11" },
    { transaction_id: "DA03/FLO/2612/FUEL/2", unit_id: "1", tanggal: "2026-12-02", shift: 2, jam: null, volume: 900, hm: 110, gas_station: "FT2552", lokasi: "B11" },
    { transaction_id: "DA03/FLO/2612/FUEL/3", unit_id: "1", tanggal: "2026-12-03", shift: 2, jam: "20:00:00", volume: 0 },
  ], { month: "2026-12" });
  const e2001 = d.detail.find((x) => x.unit === "E2001");
  assert.equal(e2001.transaksiBawahTarget.length, 1);
  assert.equal(e2001.transaksiBawahTarget[0].id, "DA03/FLO/2612/FUEL/2");
  assert.deepEqual(e2001.transaksiBawahTarget[0].alasan, ["Jam kosong"]);
  assert.equal(e2001.terakhir.tanggal, "2026-12-02");
  assert.equal(e2001.terakhir.volume, 900);
  const pc2000 = d.byType.find((x) => x.type === "PC2000-8");
  assert.equal(pc2000.units.length, 1);
  assert.equal(pc2000.units[0].unit, "E2001");
  assert.equal(pc2000.units[0].terakhir.tanggal, "2026-12-02");
  assert.equal(pc2000.units[0].transaksiBawahTarget.length, 1);
});

test("kategori Wheel/A2S/Non A2B pola sama dengan Track", () => {
  const u = [
    { id: "w1", kode_standar: "H7801", owner: "PPA", tipe: "HD785-7", jenis: "DUMP TRUCK", kategori1: "Truck 100T", kategori2: "A2B", aktif: true },
    { id: "w2", kode_standar: "SRT01", owner: "PPA", tipe: "SRT100S", jenis: "DUMP TRUCK", aktif: true },
    { id: "a1", kode_standar: "D8501", owner: "PPA", tipe: "D85ESS-2", jenis: "DOZER", aktif: true },
    { id: "a2", kode_standar: "GD01", owner: "PPA", tipe: "GD825A-2", jenis: "GRADER", aktif: true },
    { id: "n1", kode_standar: "TL01", owner: "PPA", tipe: "LT9 7.0 KVA", jenis: "TOWER LAMP", aktif: true },
    { id: "n2", kode_standar: "GS01", owner: "PPA", tipe: "", jenis: "GENSET", aktif: true },
    { id: "x1", kode_standar: "LV-5001", owner: "PPA", tipe: "", jenis: "LV", aktif: true },
  ];
  const t = u.map((x) => ({ unit_id: x.id, tanggal: "2026-12-01", shift: 1, jam: "08:00:00", volume: 100 }));
  assert.equal(slaCategoryType(u[0], "a2b-wheel"), "HD785-7");
  assert.equal(slaCategoryType(u[6], "a2b-wheel"), "");
  const wheel = computeSlaKategori(u, t, { month: "2026-12" }, "a2b-wheel");
  assert.equal(wheel.title, "SLA A2B Wheel");
  assert.equal(wheel.summary.populasi, 2);
  assert.equal(wheel.summary.ach, 100);
  assert.deepEqual(wheel.types, ["HD785-7", "SRT100S"]);
  const a2s = computeSlaKategori(u, t, { month: "2026-12" }, "a2s");
  assert.equal(a2s.summary.populasi, 2);
  assert.equal(a2s.byType.length, 2);
  const non = computeSlaKategori(u, t, { month: "2026-12" }, "non-a2b");
  assert.equal(non.summary.populasi, 2);
  assert.ok(non.types.includes("GENSET"));
  assert.equal(non.detail.length, 2);
  assert.equal(non.trends.daily.length, 31);
});

test("data portal dibandingkan Master Unit kode + alias", () => {
  const aliases = [{ alias: "E2001X", unit_id: "1" }];
  const cmp = comparePortalMaster(["E2001X", "E8501", "PORTALONLY1"], units, aliases);
  assert.equal(cmp.portalTotal, 3);
  assert.equal(cmp.cocok, 2);
  assert.equal(cmp.cocokAlias, 1);
  assert.deepEqual(cmp.portalOnly, ["PORTALONLY1"]);
  const txPortal = [
    { unit_id: null, unit_raw: "E2001X", tanggal: "2026-12-01", shift: 1, jam: "08:00:00", volume: 100 },
    { unit_id: null, unit_raw: "PORTALONLY1", tanggal: "2026-12-01", shift: 1, jam: "09:00:00", volume: 50 },
  ];
  const d = computeSlaA2bTrack(units, txPortal, { month: "2026-12" },
    { aliases, portalUnits: ["E2001X", "E8501", "PORTALONLY1"] });
  assert.equal(d.summary.total, 1);
  assert.equal(d.summary.ach, 100);
  assert.equal(d.banding.transaksiBelumCocok.total, 1);
  assert.equal(d.banding.transaksiBelumCocok.daftar[0].unit, "PORTALONLY1");
  assert.equal(d.banding.kategori.adaDiPortal, 2);
  assert.equal(d.detail.find((x) => x.unit === "E2001").adaDiPortal, true);
  assert.equal(d.detail.find((x) => x.unit === "E2001").namaPortal, "E2001X");
});


test("HM/liter dari kenaikan HM valid, interval turun dilewati", () => {
  const mine = [
    { tanggal: "2026-12-01", jam: "08:00:00", volume: 1000, hm: 100 },
    { tanggal: "2026-12-02", jam: "08:00:00", volume: 400, hm: 100 },
    { tanggal: "2026-12-03", jam: "08:00:00", volume: 600, hm: 120 },
    { tanggal: "2026-12-04", jam: "08:00:00", volume: 500, hm: 90 },
    { tanggal: "2026-12-05", jam: "08:00:00", volume: 500, hm: 100 },
  ];
  const h = hmLiterStats(mine);
  // Interval 1: ΔHM 20, liter 400+600=1000. Interval 2 sesudah reset: ΔHM 10, liter 500.
  assert.equal(h.deltaHm, 30);
  assert.equal(h.literTerhitung, 1500);
  assert.equal(h.interval, 2);
  assert.equal(h.literPerHm, 50);
  assert.equal(h.hmPerLiter, 0.02);
  assert.equal(h.ditolak, 1);
  const d = computeSlaA2bTrack(units, mine.map((x) => ({ unit_id: "1", shift: 1, ...x })), { month: "2026-12" });
  assert.equal(d.detail.find((x) => x.unit === "E2001").hmLiter.literPerHm, 50);
  assert.equal(d.byType.find((x) => x.type === "PC2000-8").hmLiter.hmPerLiter, 0.02);
  assert.equal(d.summary.hmLiter.literPerHm, 50);
});

test("periode kalender rentang tanggal + transaksi terakhir unit", () => {
  const rows = [
    { transaction_id: "DA03/FLO/2612/FUEL/1", unit_id: "1", tanggal: "2026-12-01", shift: 1, jam: "08:00:00", volume: 1000, hm: 100 },
    { transaction_id: "DA03/FLO/2612/FUEL/2", unit_id: "1", tanggal: "2026-12-10", shift: 1, jam: "08:00:00", volume: 500, hm: 110 },
    { transaction_id: "DA03/FLO/2612/FUEL/3", unit_id: "1", tanggal: "2026-12-20", shift: 1, jam: "08:00:00", volume: 500, hm: 120 },
  ];
  const d = computeSlaA2bTrack(units, rows, { from: "2026-12-05", to: "2026-12-15" });
  assert.equal(d.period.from, "2026-12-05");
  assert.equal(d.period.to, "2026-12-15");
  assert.equal(d.period.rentang, true);
  assert.equal(d.summary.total, 1);
  assert.equal(d.trends.daily.length, 11);
  const u = computeSlaUnitTransactions(units, rows, { unit: "E2001", from: "2026-12-01", to: "2026-12-31" }, "a2b-track");
  assert.equal(u.total, 3);
  assert.equal(u.transaksi[0].tanggal, "2026-12-20");
  assert.equal(u.hmLiter.literPerHm, 50);
  assert.equal(computeSlaUnitTransactions(units, rows, { unit: "TIDAKADA", month: "2026-12" }, "a2b-track"), null);
});
