// Laporan Fuel Opening/Closing + BA Penerimaan (Josep, 29-30 Des 2026).
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { laporanStock } from "../src/presisi.js";

const MAIN = readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const potong = (dari, sampai) => { const i = MAIN.indexOf(dari), j = MAIN.indexOf(sampai, i); assert.ok(i > 0 && j > i, dari); return MAIN.slice(i, j); };
const ctx = vm.createContext({});
vm.runInContext(potong("function simNum(v)", "function simCompute") + potong("function lapSeed()", "function lapFuel(sel)") + potong("function lapStok(s)", "function lapCalc("), ctx);
vm.runInContext("function n0(v){ return new Intl.NumberFormat('id-ID').format(Math.round(v||0)); }", ctx);

const sto = [{ kode: "FS11", jenis: "MAINTANK" }, { kode: "FS10", jenis: "FS10" }, { kode: "2505", jenis: "FT" }];
const L = {
  FS11: { slots: [{ d: "2026-12-28", s: 2, akhir: 2600000, qty: 2486919 }, { d: "2026-12-29", s: 1, akhir: 2500000, qty: 2369227 }, { d: "2026-12-29", s: 2, akhir: 2400000, qty: "" }] },
  FS10: { slots: [{ d: "2026-12-28", s: 2, p: 1, akhir: 1, qty: "" }, { d: "2026-12-28", s: 2, p: 2, akhir: 12000, qty: 11965 }, { d: "2026-12-29", s: 1, p: 2, akhir: 16000, qty: 16096 }] },
  2505: { slots: [{ d: "2026-12-28", s: 2, p: 2, akhir: 350000, qty: 350657 }, { d: "2026-12-29", s: 1, p: 1, akhir: 9, qty: 373534 }, { d: "2026-12-29", s: 1, p: 2, akhir: 9, qty: "" }] },
};

test("Opening Shift 1 = sounding Closing Shift 2 kemarin, Closing = sounding shift itu", () => {
  const o = laporanStock(sto, L, "2026-12-29", 1, "OPENING");
  assert.deepEqual(o.stock, { mt: 2486919, fs10: 11965, ft: 350657 });
  assert.equal(o.stock.mt + o.stock.fs10 + o.stock.ft, 2849541);
  assert.deepEqual(o.dari, { tanggal: "2026-12-28", shift: 2 });
  const c = laporanStock(sto, L, "2026-12-29", 1, "CLOSING");
  assert.equal(c.stock.mt + c.stock.fs10 + c.stock.ft, 2758857);
  assert.deepEqual(laporanStock(sto, L, "2026-12-29", 2, "OPENING").stock, c.stock);
  assert.deepEqual(c.tanpaSounding, []);
});

test("tangki tanpa sounding dilaporkan, tidak diam-diam", () => {
  const c = laporanStock(sto, L, "2026-12-29", 2, "CLOSING");
  assert.equal(c.stock.mt, 2400000);
  assert.deepEqual(c.tanpaSounding, ["FS11"]);
});

test("angka kapal: KL jadi liter, catatan tetap tampil, kosong = Stock Empty", () => {
  const f = (v) => vm.runInContext(`lapFmt(${JSON.stringify(v)},LAP_KOSONG)`, ctx), n = (v) => vm.runInContext(`lapL(${JSON.stringify(v)})`, ctx);
  assert.equal(f("1576 (EST STOCK AKHIR 1274 KL)"), "1.576.000 L (EST STOCK AKHIR 1274 KL)");
  assert.equal(f("1.500 (B0)"), "1.500.000 L (B0)");
  assert.equal(f("1.576.000 L"), "1.576.000 L");
  assert.equal(f("8.000 L"), "8.000 L");
  assert.equal(f("1800 KL"), "1.800.000 L");
  for (const v of ["", "-", "- L", "0", "Stock Empty"]) assert.equal(f(v), "Stock Empty", v);
  assert.equal(n("EST 1274 KL"), 0);
  assert.equal(vm.runInContext("lapFmt('-')", ctx), "- L");
  const k = vm.runInContext("lapNorm({kapal:[{nama:'X',kap:'3.000',cargo:'1.800.000',sisa:'1.575.658 (catatan)',port:'-'}]}).kapal[0]", ctx);
  assert.equal(n(k.cargo), 1800000); assert.equal(n(k.sisa), 1575658); assert.match(k.sisa, /\(catatan\)$/);
});

test("slot baru melanjutkan laporan sebelumnya, plan order Closing Shift 2 untuk besok", () => {
  const s = "{'2026-12-28|2|CLOSING':{kapal:[{nama:'A'}]},'2026-12-29|1|CLOSING':{kapal:[{nama:'B'}]},'2026-12-30|1|OPENING':{kapal:[{nama:'C'}]}}";
  const nm = (k) => vm.runInContext(`(lapSebelum(${s},'${k}')||{kapal:[{nama:null}]}).kapal[0].nama`, ctx);
  assert.equal(nm("2026-12-29|1|OPENING"), "A"); assert.equal(nm("2026-12-29|2|OPENING"), "B"); assert.equal(nm("2026-12-28|1|OPENING"), null);
  const t = (j, sh) => vm.runInContext(`lapPlanTgl({tanggal:'2026-12-31',jenis:'${j}',shift:${sh}})`, ctx);
  assert.equal(t("CLOSING", 2), "2027-01-01"); assert.equal(t("CLOSING", 1), "2026-12-31"); assert.equal(t("OPENING", 2), "2026-12-31");
});

test("ganti slot membaca pilihan sebelum modal ditutup", () => {
  const g = potong("var gantiSlot=function(){", "['lapTanggal','lapShift','lapJenis']");
  assert.ok(g.indexOf("$('#lapShift').value") < g.indexOf("closeModal()"));
});

test("BA Penerimaan menulis liter apa adanya, tanda minus tetap", () => {
  const b = potong("function recvBuktiHtml", "var rows=");
  assert.doesNotMatch(b, /lapFmt\(/);
  const fn = vm.runInContext(b.match(/var L=(function\(v\)\{.*?\});/)[1].replace(/^/, "(") + ")", ctx);
  assert.equal(fn(-30), "-30 L"); assert.equal(fn(30), "30 L"); assert.equal(fn(8000), "8.000 L"); assert.equal(fn(0), "0 L"); assert.equal(fn(""), "-");
});
