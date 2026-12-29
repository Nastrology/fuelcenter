import test from "node:test";
import assert from "node:assert/strict";
import { validateRecvDashQuery, percentDelta, summarizeRawRows, MAX_RAW_ROWS, completeDayShift, comparisonSummary, dailyMetricSeries } from "../src/recv_dashboard.js";
import { chainFlowEvents, summarizeJumps, jalurN } from "../src/flowchain.js";
import { generalOnly, recvDashGuard } from "../src/report_routes.js";
import { readFileSync } from "node:fs";

test("validateRecvDashQuery: tanggal, urutan, batas 366 hari, shift", () => {
  assert.equal(validateRecvDashQuery({ from: "2026-12-01", to: "2026-12-05" }), null);
  assert.match(validateRecvDashQuery({ from: "", to: "2026-12-05" }), /wajib/);
  assert.match(validateRecvDashQuery({ from: "2026-12-05", to: "2026-12-01" }), />=/);
  assert.match(validateRecvDashQuery({ from: "2025-01-01", to: "2026-12-31" }), /366/);
  assert.match(validateRecvDashQuery({ from: "2026-12-01", to: "2026-12-05", shift: "3" }), /shift/);
  assert.equal(MAX_RAW_ROWS, 50000);
});

test("percentDelta: periode sebelumnya kosong -> null, bukan 0% / tak hingga (must-fix 5)", () => {
  assert.equal(percentDelta(100, 0), null);
  assert.equal(percentDelta(0, 0), null);
  assert.equal(percentDelta(150, 100), 50);
  assert.equal(percentDelta(50, 100), -50);
});

test("generalOnly: hanya mode GENERAL yang lolos", () => {
  const mk = (mode) => {
    let status = null, body = null;
    const res = { status(s) { status = s; return this; }, json(b) { body = b; } };
    return { ok: generalOnly({ user: { mode } }, res), status, body };
  };
  assert.equal(mk("GENERAL").ok, true);
  for (const mode of ["TRANSFER", "RECEIVING"]) {
    const r = mk(mode);
    assert.equal(r.ok, false);
    assert.equal(r.status, 403);
  }
});

test("recvDashGuard: fieldReceiver + GENERAL lolos, mode lain tetap 403 (pola penerimaan-sap)", () => {
  const mk = (user) => {
    let status = null, body = null;
    const res = { status(s) { status = s; return this; }, json(b) { body = b; } };
    return { ok: recvDashGuard({ user }, res), status, body };
  };
  assert.equal(mk({ role: "FUELMAN", mode: "RECEIVING", boleh_terima: true }).ok, true);   // penerima lapangan
  assert.equal(mk({ role: "SCM", mode: "GENERAL" }).ok, true);
  assert.equal(mk({ role: "VIEWER", mode: "GENERAL" }).ok, true);
  for (const u of [
    { role: "FUELMAN", mode: "RECEIVING", boleh_terima: false },  // belum dicentang
    { role: "FUELMAN", mode: "TRANSFER", boleh_terima: true },
    { role: "SCM", mode: "RECEIVING", boleh_terima: true },       // staff mode receiving bukan fieldReceiver
    { role: "VIEWER", mode: "RECEIVING" },
  ]) {
    const r = mk(u);
    assert.equal(r.ok, false, JSON.stringify(u));
    assert.equal(r.status, 403, JSON.stringify(u));
  }
  // route memakai guard ini, generalOnly tidak dihapus
  const routes = readFileSync(new URL("../src/report_routes.js", import.meta.url), "utf8");
  assert.match(routes, /r\.get\("\/penerimaan", auth\(\), wrap\(async \(req, res\) => \{\s*if \(!recvDashGuard\(req, res\)\) return;/);
  assert.match(routes, /export const generalOnly/);
});

test("frontend receiving: tab Dashboard Penerimaan hanya penerima lapangan dicentang", () => {
  const recv = readFileSync(new URL("../public/fc-recv.js", import.meta.url), "utf8");
  const main = readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
  assert.match(recv, /\['fu-recv-dash', 'DASHBOARD PENERIMAAN'\]/);
  assert.match(recv, /if \(FCbolehTerima\(\)\) p\.push\('fu-recv-dash'\)/);
  assert.match(recv, /x\[0\] !== 'fu-recv-dash' \|\| FCbolehTerima\(\)/);
  assert.match(main, /FCrcvTabs\('fu-recv-dash'\)/);
  // tab lama receiver tetap, urutan tidak berubah
  assert.match(recv, /\[\['fu-recv', 'PENERIMAAN SOLAR'\], \['fu-nonpo', 'NON-PO'\], \['fu-tangki', 'DASHBOARD'\], \['fu-recv-dash'/);
});

test("chainFlowEvents meniru jalRows: gabung R+T+N, urut shift/flow awal, FLOW_PREV event pertama", () => {
  const ev = [
    // sengaja acak urutan input; rantai harus mengurutkan sendiri
    { kind: "R", jalur: "Jalur 5", tanggal: "2026-12-01", shift: 2, start: 300, end: 400, flowPrev: null, revAlasan: null },
    { kind: "R", jalur: "Jalur 5", tanggal: "2026-12-01", shift: 1, start: 100, end: 200, flowPrev: 90, revAlasan: null },
    { kind: "N", jalur: "Jalur 5", tanggal: "2026-12-01", shift: 1, start: 200, end: 250, flowPrev: null, revAlasan: null },
    { kind: "T", jalur: "Jalur 5", tanggal: "2026-12-01", shift: 2, start: 250, end: 300, flowPrev: null, revAlasan: null },
    { kind: "R", jalur: "Jalur 6", tanggal: "2026-12-01", shift: 1, start: 1000, end: 1100, flowPrev: 1000, revAlasan: null },
    { kind: "R", jalur: "Jalur 6", tanggal: "2026-12-02", shift: 1, start: 1200, end: 1300, flowPrev: null, revAlasan: "meter diganti", revGl: "GL A" },
    { kind: "R", jalur: "Jalur 6", tanggal: "2026-12-03", shift: 1, start: 1350, end: 1400, flowPrev: null, revAlasan: null },
  ];
  const chained = chainFlowEvents(ev);
  const j5 = chained.filter((t) => t.j === "Jalur 5");
  assert.deepEqual(j5.map((t) => t.kind), ["R", "N", "T", "R"]);
  assert.deepEqual(j5.map((t) => t.jump), [10, 0, 0, 0]); // pertama: 100 - FLOW_PREV 90
  const sum = summarizeJumps(chained);
  assert.equal(sum.perJalur["Jalur 5"].loncat, 1);
  assert.equal(sum.perJalur["Jalur 5"].loncatTanpaRevisi, 1);
  assert.equal(sum.perJalur["Jalur 6"].loncat, 2);
  assert.equal(sum.perJalur["Jalur 6"].loncatTanpaRevisi, 1); // satu loncat ber-revisi resmi
  assert.equal(sum.total, 3);
  assert.equal(sum.tanpaRevisi, 2);
  assert.equal(jalurN("5"), "Jalur 5");
  assert.equal(jalurN(""), "");
});

const row = (o) => ({
  tanggal: "2026-12-01", shift: 1, transportir: "PPN", jalur: "Jalur 5", storage: "FS11",
  no_po: "PO1", truck_id: "t1", nopol: "KT1", no_lambung: "L1", masa_valid: "2027-01-01",
  kapasitas: 10000, qty_flow: 10000, vol_tera: 10000, dev_actual: 0, dev_do: 0,
  density: 845, temp: 30, visual: "BERSIH", approval_gl: null, source: "WEB",
  rev_alasan: null, jam_start: "08:00:00", jam_stop: "08:46:00",
  created_at: "2026-12-01T02:00:00.000Z", foto_count: 0, created_by_name: "Admin",
  ...o,
});

test("summarizeRawRows: blend/merah dari analyzeReceiving, foto, durasi, histogram", () => {
  const rows = [
    row({}), // bersih, deviasi 0
    row({ dev_actual: -100, dev_do: -100, approval_gl: null }), // -1% merah tanpa approval
    row({ dev_actual: 20, density: 880, temp: 15, source: "APK", foto_count: 2, visual: "KERUH" }), // blend MERAH
    row({ jam_start: "23:30:00", jam_stop: "00:15:00", rev_alasan: "revisi", masa_valid: "2026-11-01" }),
  ];
  const s = summarizeRawRows(rows);
  assert.equal(s.merah, 2);
  assert.equal(s.merahTanpaApproval, 2);
  assert.equal(s.blendMerah, 1);
  assert.equal(s.visualTidakBersih, 1);
  assert.equal(s.foto.lengkap, 1);
  assert.equal(s.foto.kosong, 3);
  assert.equal(s.foto.perSource.find((x) => x.source === "APK").lengkap, 1);
  assert.equal(s.durasi.tidakValid.lintasTengahMalam, 1);
  assert.equal(s.durasi.maksMenit, 46);
  assert.equal(s.revisiFlow.ritase, 1);
  assert.equal(s.kalibrasiKedaluwarsa.ritase, 1);
  const histTotal = s.histogram.reduce((a, b) => a + b.ritase, 0);
  assert.equal(histTotal, 4);
  // rata-rata rasio per ritase dilabeli terpisah dari persen tertimbang volume
  assert.ok(Math.abs(s.rataRasioPerRitasePct - ((-0.01 + 0.002) / 4) * 100) < 1e-9);
  assert.equal(s.trenShareMingguan.length, 1);
  assert.equal(s.trenShareMingguan[0].merahActual, 1);
  assert.equal(s.trenShareMingguan[0].merahActualPct, 25);
});

test("summarizeRawRows: truk terburuk urut liter deviasi absolut, min 3 ritase", () => {
  const rows = [
    ...Array.from({ length: 3 }, () => row({ truck_id: "kecil", nopol: "KT9", dev_actual: -40 })), // 100% merah, total -120
    ...Array.from({ length: 10 }, () => row({ truck_id: "besar", nopol: "KT8", dev_actual: -50 })), // total -500
    row({ truck_id: "jarang", nopol: "KT7", dev_actual: -900 }), // <3 ritase: tidak masuk peringkat
  ];
  const s = summarizeRawRows(rows);
  assert.deepEqual(s.trukTerburuk.map((t) => t.nopol), ["KT8", "KT9"]);
  assert.equal(s.trukTerburuk[0].devActual, -500);
  assert.equal(s.trukTerburuk[0].ritase, 10);
});


test("completeDayShift: hari dan shift kosong dilengkapi nol untuk grafik/heatmap", () => {
  const rows = [
    { tanggal: "2026-12-01", shift: "2", ritase: 2, volume: 100, devActual: -1, devActualPct: -1, merahActual: 1, merahActualPct: 50 },
    { tanggal: "2026-12-03", shift: "1", ritase: 1, volume: 50, devActual: 0, devActualPct: 0, merahActual: 0, merahActualPct: 0 },
  ];
  const out = completeDayShift(rows, "2026-12-01", "2026-12-03");
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((d) => d.shifts.map((x) => x.shift)), [["1", "2"], ["1", "2"], ["1", "2"]]);
  assert.equal(out[0].shifts[0].volume, 0);
  assert.equal(out[0].shifts[1].volume, 100);
  assert.equal(out[1].shifts[0].ritase, 0);
  assert.equal(out[2].shifts[0].volume, 50);
});

test("comparisonSummary: delta volume dan poin persen deviasi", () => {
  const now = { volume: 150, ritase: 15, devActual: -3, devActualPct: -2, merahActualPct: 40 };
  const prev = { volume: 100, ritase: 10, devActual: -1, devActualPct: -1, merahActualPct: 30 };
  const c = comparisonSummary(now, prev);
  assert.equal(c.volumeDelta, 50);
  assert.equal(c.volumeDeltaPct, 50);
  assert.equal(c.devActualDelta, -2);
  assert.equal(c.devActualPctPoint, -1);
  assert.equal(c.merahActualPctPoint, 10);
  assert.equal(c.adaPembanding, true);
  assert.equal(comparisonSummary(now, { ...prev, ritase: 0, volume: 0 }).volumeDeltaPct, null);
});


test("dailyMetricSeries: label metrik Penerimaan, total tertimbang dan rata-rata harian terpisah", () => {
  const out = dailyMetricSeries([
    { tanggal: "2026-12-01", ritase: 2, volume: 20000, devActual: -100, devActualPct: -0.5, devDo: 50, devDoPct: 0.25, merahActual: 1, merahDo: 0 },
    { tanggal: "2026-12-02", ritase: 0, volume: 0, devActual: null, devActualPct: null, devDo: null, devDoPct: null, merahActual: 0, merahDo: 0 },
    { tanggal: "2026-12-03", ritase: 1, volume: 10000, devActual: 100, devActualPct: 1, devDo: -100, devDoPct: -1, merahActual: 1, merahDo: 1 },
  ]);
  assert.deepEqual(out.rows.map((r) => [r.qtyFlow, r.devActual, r.lostPct, r.devDo, r.devDoPct]), [
    [20000, -100, -0.5, 50, 0.25],
    [0, null, null, null, null],
    [10000, 100, 1, -100, -1],
  ]);
  assert.equal(out.ringkasan.ritase, 3);
  assert.equal(out.ringkasan.qtyFlow, 30000);
  assert.equal(out.ringkasan.qtyFlowRataPerHariKalender, 10000);
  assert.equal(out.ringkasan.qtyFlowRataPerHariAktif, 15000);
  assert.equal(out.ringkasan.devActual, 0);
  assert.equal(out.ringkasan.lostPct, 0); // tertimbang volume
  assert.equal(out.ringkasan.lostPctRataHarianAktif, 0.25); // rata-rata persen hari aktif
  assert.equal(out.ringkasan.devDo, -50);
  assert.ok(Math.abs(out.ringkasan.devDoPct - (-50 / 30000 * 100)) < 1e-12);
  assert.equal(out.ringkasan.devDoPctRataHarianAktif, -0.375);
});

test("dailyMetricSeries: hari ritase tanpa Dev. actual tetap null, bukan nol palsu", () => {
  const out = dailyMetricSeries([
    { tanggal: "2026-12-07", ritase: 5, qtyFlow: 49925, devActual: null, devActualRitase: 0, devDo: -75, devDoRitase: 5 },
  ]);
  assert.equal(out.rows[0].devActual, null);
  assert.equal(out.rows[0].lostPct, null);
  assert.equal(out.ringkasan.devActual, null);
  assert.equal(out.ringkasan.lostPct, null);
  assert.equal(out.ringkasan.devActualRitase, 0);
  assert.equal(out.ringkasan.devDo, -75);
});
