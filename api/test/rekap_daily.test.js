import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FT_TAMPIL, kanon, parseTambahan, cleanFlow, selHitung,
  closingHitung, slotSebelumnya } from "../src/rekap_daily_core.js";

test("daftar FT persis rekap teman dan kode kanonis", () => {
  assert.deepEqual(FT_TAMPIL, ["2633", "2635", "52505", "2505", "2506", "2514", "2519",
    "2522", "2527", "2538", "2544", "2545", "2549", "2550", "2552", "2553", "2558",
    "2562", "52502", "52520", "52528", "52531", "52533", "52534", "52541", "FS10"]);
  assert.equal(kanon("52505"), "5601");
  assert.equal(kanon("52502"), "A502");
  assert.equal(kanon("FT52520AMM"), "A520");
  assert.equal(kanon("2538"), "5602");
  assert.equal(kanon("FS10"), "FS10");
});

test("kalkulator tambahan liter", () => {
  assert.deepEqual(parseTambahan("1000+1200+1029"), { expr: "1000+1200+1029", total: 3229 });
  assert.equal(parseTambahan("1000-5"), null);
  assert.equal(parseTambahan(""), null);
  const c = cleanFlow({ tanggal: "2026-12-30", shift: 1, pengisian: 1, ft: "52505",
    flowAwal: 7328065, expr: "1000+1200+1029" });
  assert.equal(c.flowAkhir, 7331294);
  const stb = cleanFlow({ tanggal: "2026-12-30", shift: 1, pengisian: 1, ft: "2633",
    flowAwal: 3424013, stb: true });
  assert.equal(stb.flowAkhir, 3424013);
  assert.equal(stb.tambahan, 0);
});

test("deviasi input = Total SS6 - Qty Flow, terbaca walau flow belum input", () => {
  assert.deepEqual(selHitung({ ss6: 3229 }), { qtyFlow: 0, deviasi: 3229 });
  assert.deepEqual(selHitung({ flowAwal: 100, flowAkhir: 150, ss6: 50 }),
    { qtyFlow: 50, deviasi: 0 });
  assert.deepEqual(selHitung({ flowAwal: 100, flowAkhir: 100, ss6: 0, stb: true }),
    { qtyFlow: 0, deviasi: 0 });
});

test("closing: ADM akhir, deviasi per shift, persen dari aktual", () => {
  // FS10 29 Des shift 1: awal 12.280, IN 7.010, OUT 2.849, aktual 16.096,
  // total deviasi sebelumnya -315 -> deviasi per shift -30.
  const r = closingHitung({ admAwal: 12280, masuk: 7010, keluar: 2849,
    aktual: 16096, devPrev: -315 });
  assert.equal(r.admAkhir, 16441);
  assert.equal(r.totalDeviasi, -345);
  assert.equal(r.deviasiPerShift, -30);
  assert.ok(Math.abs(r.persenPerShift - -30 / 16096) < 1e-12);
  assert.deepEqual(slotSebelumnya("2026-12-30", 1), { tanggal: "2026-12-29", shift: 2 });
  assert.deepEqual(slotSebelumnya("2026-12-30", 2), { tanggal: "2026-12-30", shift: 1 });
});

test("menu Rekap Daily General/Admin/GL, Receiving tidak disentuh", () => {
  const idx = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const main = readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
  const fe = readFileSync(new URL("../public/fc-rekapdaily.js", import.meta.url), "utf8");
  assert.match(idx, /gen-only rdOnly" data-p="fu-rekap-daily"/);
  assert.match(idx, /fc-rekapdaily\.js\?v=20261231rf/);
  assert.match(main, /'fu-rekap-daily':function\(\)\{pgRekapDaily\(\);\}/);
  assert.match(fe, /Input Flowmeter/);
  assert.match(fe, /Closing Stock/);
  assert.match(fe, /Sudah yakin untuk closing/);
  // Closing 3 bagian warna pudar + nama FT sama tab Input Flowmeter.
  assert.match(fe, /#eef1f4/); assert.match(fe, /#e8f3fb/); assert.match(fe, /#f6f8ec/);
  assert.match(fe, /r\.unit\.replace\(\/\^FT \/, ''\)/);
  assert.doesNotMatch(fe, /background:#fff200' : ''/);
});

test("endpoint GET tidak internal error dan tab bisa pindah saat data kosong", async () => {
  const express = (await import("express")).default;
  const { rekapDailyRouter } = await import("../src/rekap_daily.js");
  const pool = { query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) };
  const auth = () => (req, res, next) => {
    req.user = { id: 1, role: "ADMIN", mode: "GENERAL", nama: "X" }; next(); };
  const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
  const app = express(); app.use(express.json());
  app.use("/api/rekap-daily", rekapDailyRouter({ pool, auth, wrap }));
  app.use((e, req, res, n) => res.status(500).json({ error: e.message }));
  const srv = app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/rekap-daily?tanggal=2026-12-30&shift=1`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.flow.length, 26);
    assert.ok(j.closing.length > 26);
  } finally { srv.close(); }
  const fe = readFileSync(new URL("../public/fc-rekapdaily.js", import.meta.url), "utf8");
  assert.match(fe, /Data belum termuat/);
  assert.ok(fe.indexOf("rdTabClosing').className") < fe.indexOf("if (!d)"));
});
