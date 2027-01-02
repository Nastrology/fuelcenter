import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FT_TAMPIL, kanon, parseTambahan, cleanFlow, selHitung,
  closingHitung, slotSebelumnya, aktualClosingStb } from "../src/rekap_daily_core.js";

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
  assert.deepEqual(parseTambahan("1.000+1.200+1.029"), { expr: "1000+1200+1029", total: 3229 });
  assert.deepEqual(parseTambahan(" 1000 + 1200 + "), { expr: "1000+1200", total: 2200 });
  assert.deepEqual(parseTambahan("1000++1200"), { expr: "1000+1200", total: 2200 });
  assert.deepEqual(parseTambahan("1.000,5+200"), { expr: "1000.5+200", total: 1200.5 });
  assert.equal(parseTambahan("1.00+200"), null);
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
  assert.match(idx, /fc-rekapdaily\.js\?v=20261231ss17/);
  assert.match(fe, /rkd-hist-kecil/);
  assert.match(main, /'fu-rekap-daily':function\(\)\{pgRekapDaily\(\);\}/);
  assert.match(fe, /Input Flowmeter/);
  assert.match(fe, /Closing Stock/);
  assert.match(fe, /Sudah yakin untuk closing/);
  assert.match(fe, /Update Data dari Portal SS6/);
  assert.match(fe, /\/api\/review\/portal\/tarik/);
  assert.match(fe, /\/api\/review\/portal\/status/);
  assert.match(fe, /body: \{ tanggal: RKD\.tanggal, shift: RKD\.shift \}/);
  assert.doesNotMatch(fe, /hari terakhir/);
  assert.equal((fe.match(/rkd-tbl-full/g)||[]).length, 2);
  assert.match(fe, /max-height:none;overflow-y:visible/);
  assert.equal((fe.match(/data-rkd-quick-stb=/g)||[]).length, 2);
  assert.match(fe, /Quick Fill STB/);
  assert.doesNotMatch(fe, /data-rkd-stb=/);
  assert.match(fe, /data-rkd-quick-stb=/);
  assert.match(fe, /flowAwal: s\.flowAwal, expr: '', stb: true/);
  // STB: flowmeter akhir tampil angka sama flowmeter awal, tanpa badge/tulisan STB di sampingnya
  assert.match(fe, /s\.stb \? n0\(s\.flowAkhir/);
  assert.doesNotMatch(fe, /s\.stb \? 'STB'/);
  assert.match(fe, /s\.flowAkhir = s\.flowAwal/);
});

test("mismatch Total SS6 peringatan saja, tetap bisa Save", () => {
  const fe = readFileSync(new URL("../public/fc-rekapdaily.js", import.meta.url), "utf8");
  const be = readFileSync(new URL("../src/rekap_daily.js", import.meta.url), "utf8");
  assert.match(fe, /belum masuk SS6\. Tetap bisa Save/);
  assert.match(be, /selisihSs6/);
  assert.doesNotMatch(be, /tidak sama Total SS6/);
});

test("closing STB: aktual otomatis shift sebelumnya, manual tidak ditimpa", () => {
  assert.deepEqual(aktualClosingStb({ stb: true, aktualSebelumnya: 12345 }),
    { aktual: 12345, aktualOtomatisStb: true });
  assert.deepEqual(aktualClosingStb({ aktualManual: 12000, stb: true, aktualSebelumnya: 12345 }),
    { aktual: 12000, aktualOtomatisStb: false });
  assert.deepEqual(aktualClosingStb({ stb: false, aktualSebelumnya: 12345 }),
    { aktual: null, aktualOtomatisStb: false });
  assert.deepEqual(aktualClosingStb({ stb: true, aktualSebelumnya: null }),
    { aktual: null, aktualOtomatisStb: false });
  const fe = readFileSync(new URL("../public/fc-rekapdaily.js", import.meta.url), "utf8");
  const be = readFileSync(new URL("../src/rekap_daily.js", import.meta.url), "utf8");
  assert.match(fe, /aktualOtomatisStb/);
  assert.match(fe, /Otomatis STB: sama Total Aktual shift sebelumnya/);
  assert.doesNotMatch(fe, />STB<\/span>/);
  assert.match(be, /aktualClosingStb/);
  assert.match(be, /!flowFt\.totalFlow && !flowFt\.totalSs6 && !masuk && !keluar/);
  // Quick Fill STB Closing: tombol header Aktual, hanya FT layak dari server,
  // Aktual diisi sama Total Aktual shift sebelumnya, manual tidak ditimpa.
  assert.match(fe, /data-rkd-quick-stb-closing=/);
  assert.match(fe, /rkdQuickStbClosing/);
  assert.match(fe, /qty: r\.aktualSebelumnya/);
  assert.match(be, /quickStbClosing: !isFs && aktual === null/);
  assert.match(be, /!cur\.some\(\(o\) => o\.transferOut\)/);
});

test("klik Total SS6 tampil riwayat transaksi SS6 lengkap", () => {
  const fe = readFileSync(new URL("../public/fc-rekapdaily.js", import.meta.url), "utf8");
  const be = readFileSync(new URL("../src/rekap_daily.js", import.meta.url), "utf8");
  assert.equal((fe.match(/data-rkd-ss6=/g) || []).length, 2);
  assert.match(fe, /rkdSs6Riwayat/);
  assert.match(fe, /Riwayat Transaksi SS6 FT/);
  assert.match(fe, /ID Transaksi/);
  assert.match(be, /r\.get\("\/ss6", \.\.\.gate/);
  assert.match(be, /FROM ss6_transactions/);
  assert.match(be, /kanon\(x\.gas_station\) === kode/);
});

test("Rekap Daily basis SS6 saja: mirror APK tidak ikut Total SS6 dan riwayat", () => {
  const be = readFileSync(new URL("../src/rekap_daily.js", import.meta.url), "utf8");
  const fe = readFileSync(new URL("../public/fc-rekapdaily.js", import.meta.url), "utf8");
  assert.equal((be.match(/batch_id IS NOT NULL AND transaction_id NOT LIKE 'APK-%'/g) || []).length, 2);
  assert.match(be, /Basis SS6 saja/);
  assert.match(fe, /basis SS6 saja/);
  assert.match(fe, /dinonaktifkan/);
});
