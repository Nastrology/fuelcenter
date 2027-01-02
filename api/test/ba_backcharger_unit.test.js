// MONTHLY UNIT BACKCHARGER: filter vendor multi, summary lembar pertama,
// detail unit di bawah, export Excel SUMMARY + DETAIL SS6 + DETAIL SAP.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const MAIN = fs.readFileSync(path.join(here, "..", "public", "js", "main.js"), "utf8");
const HTML = fs.readFileSync(path.join(here, "..", "public", "index.html"), "utf8");
const fnBody = (name) => {
  const a = MAIN.indexOf("function " + name + "(");
  assert.ok(a >= 0, name + " not found");
  const b = MAIN.indexOf("\nfunction ", a + 1);
  return MAIN.slice(a, b < 0 ? MAIN.length : b);
};

test("summary unit: SS6 vs SAP, selisih, hari beda, status", () => {
  const bauSummaryUnit = eval("(" + fnBody("bauSummaryUnit").replace(/^function bauSummaryUnit/, "function") + ")");
  const sum = bauSummaryUnit({ rows: [
    { owner: "ppa", code: "LV-1", vals: [{ v: 10, sap: 10 }, { v: 20, sap: 15 }, { v: "" }] },
    { owner: "BIB", code: "LV-2", vals: [{ v: 30, sap: 30 }] },
  ] });
  assert.equal(sum[0].vendor, "PPA");
  assert.equal(sum[0].ss6, 30);
  assert.equal(sum[0].sap, 25);
  assert.equal(sum[0].selisih, 5);
  assert.equal(sum[0].hariBeda, 1);
  assert.equal(sum[0].status, "BELUM PRESISI");
  assert.equal(sum[1].status, "PRESISI");
});

test("filter vendor multi + summary dulu + export 3 sheet", () => {
  assert.match(HTML, /js\/main\.js\?v=20270102ap4/);
  assert.match(MAIN, /id="bauExport">Export Excel/);
  assert.match(MAIN, /Summary per unit · SS6 vs SAP/);
  assert.match(MAIN, /Detail unit · SS6 per tanggal/);
  const exp = fnBody("bauExportUnit");
  assert.ok(exp.indexOf("'SUMMARY'") < exp.indexOf("'DETAIL SS6'"));
  assert.ok(exp.indexOf("'DETAIL SS6'") < exp.indexOf("'DETAIL SAP'"));
  const html = fnBody("bauHtml");
  assert.ok(html.indexOf("SUMMARY PER UNIT") < html.indexOf("DETAIL UNIT"));
  assert.doesNotMatch(html, /np\(\); cur\+='<h3 class="sec">DETAIL UNIT/);
  assert.match(html, /secHead\('DETAIL UNIT/);
  assert.doesNotMatch(MAIN, /id="bauOf"/);
});

test("header mockup: pola sama dengan Monitoring Sarana", () => {
  assert.match(MAIN, /Monthly Unit Backcharger/);
  assert.match(MAIN, /Unit Backcharger A2B dan A2S/);
  assert.match(MAIN, /bau-toolbar/);
  assert.match(MAIN, /Selisih SS6 - SAP/);
  assert.match(MAIN, /hasil filter/);
});

test("vendor lain dari master + departemen PPA hanya saat PPA dipilih", () => {
  assert.match(MAIN, /st\.masterUnits/);
  assert.match(MAIN, /effUnits/);
  assert.match(MAIN, /storedVendors/);
  assert.match(MAIN, /id="bauDeptField"/);
  assert.match(MAIN, /bau-hide/);
  assert.match(MAIN, /ppaOn/);
});

test('data Backcharger hanya A2B/A2S, Sarana LV MH BUS ELF HC',()=>{assert.match(MAIN,/bauUnitKind/);assert.match(MAIN,/k1==='A2B'/);assert.match(MAIN,/MANHAUL \(MH\)/);assert.match(MAIN,/UNIT KODE HC/);});

test("pilih unit + filter + tampilan seperti Monitoring Sarana", () => {
  const BAUI = fs.readFileSync(path.join(here, "..", "public", "js", "ba-ui.js"), "utf8");
  // satu baris Vendor | Departemen PPA | Unit untuk kedua menu
  assert.match(BAUI, /bx-pick bx-pick-auto/);
  assert.doesNotMatch(BAUI, /Cari unit A2B \/ A2S/);
  assert.doesNotMatch(BAUI, /bx-ln-chips/);
  assert.match(BAUI, /mv\(u,'#bauUnits'\)/);
  // dropdown unit checkbox + cari + Semua/Kosongkan, bukan chips
  assert.match(MAIN, /id="bauUnits"/);
  assert.doesNotMatch(MAIN, /id="bauChips"/);
  assert.match(MAIN, /data-unit-all/);
  assert.match(MAIN, /Cari unit, contoh '/);
  // pilihan unit tertentu membatasi data (UF) untuk Backcharger juga
  assert.match(MAIN, /if\(st\.unitsSel&&st\.unitsSel\.indexOf\(u\.std\)<0\) return false;/);
  assert.doesNotMatch(MAIN, /if\(auto&&st\.unitsSel/);
  // KPI seperti Sarana: Unit tampil ... Periode (card kalender)
  assert.match(MAIN, /\['Unit tampil',U\.length\],\['Total SS6'/);
  assert.match(MAIN, /\['Periode',fdate\(st\.rng\[0\]\)/);
  // departemen tidak dikenal (A2B/A2S) tidak mengosongkan daftar
  assert.match(MAIN, /return d==='-'\|\|depts\.indexOf\(d\)>=0;/);
});

test("vendor lengkap unit A2B/A2S + departemen dihapus di Backcharger", () => {
  const BAUI = fs.readFileSync(path.join(here, "..", "public", "js", "ba-ui.js"), "utf8");
  // unit A2B/A2S dari jenis alat berat, bukan hanya kategori (BOSTON/ASI/BIB ikut)
  for (const j of ["EXCAVATOR", "DOZER", "GRADER", "DUMP TRUCK", "COMPACTOR", "DRILLING MACHINE", "WHEEL LOADER"])
    assert.match(MAIN, new RegExp("'" + j + "'"));
  // departemen hanya Monitoring Sarana (auto), Backcharger Vendor -> Unit
  assert.match(MAIN, /\(auto\?'<div class="bau-field bau-field-dept'/);
  assert.match(MAIN, /if\(auto&&!bauDeptOk/);
  assert.match(BAUI, /auto\?'<div class="bx-ln" data-ln="d">/);
  assert.match(BAUI, /bx-nodept/);
  // search di dalam dropdown unit
  assert.match(MAIN, /id="bauUnitQ" class="bau-unit-q"/);
});

test("cetak: unit tanpa pengisian periode di-hide, SAP saja tetap tampil", () => {
  const bauUnitAdaIsi = eval("(" + fnBody("bauUnitAdaIsi").replace(/^function bauUnitAdaIsi/, "function") + ")");
  assert.equal(bauUnitAdaIsi({ vals: [{ v: "" }, { v: 0, sap: 0 }] }), false);
  assert.equal(bauUnitAdaIsi({ vals: [{ v: 100, sap: 100 }] }), true);
  assert.equal(bauUnitAdaIsi({ vals: [{ v: "", sap: 50 }] }), true);
  const html = fnBody("bauHtml");
  assert.match(html, /list=T\.rows\.filter\(bauUnitAdaIsi\)/);
  assert.match(html, /var usum=bauSummaryUnit\(\{rows:list\}\)/);
});
