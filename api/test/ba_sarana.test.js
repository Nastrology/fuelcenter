// BA Monitoring Sarana: filter vendor multi, export summary+detail,
// summary KM/Liter di atas, detail pengisian mengalir sesudahnya (tanpa page-break paksa).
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

test("summary KM/Liter: liter pengisian pertama tidak ikut", () => {
  globalThis.BAU_DEPT = { "1": "OPR", "2": "HCGA", "3": "Engineering", "4": "Plant", "5": "Produksi", "6": "ACD", "7": "SHE", "8": "SCM", "9": "SPT" };
  globalThis.bauDept = eval("(" + fnBody("bauDept").replace(/^function bauDept/, "function") + ")");
  const bauSummary = eval("(" + fnBody("bauSummary").replace(/^function bauSummary/, "function") + ")");
  const sum = bauSummary([
    { vendor: "PPA", unit: "LV-1", d: "2026-12-01", shift: 1, vol: 10, km: 1000 },
    { vendor: "PPA", unit: "LV-1", d: "2026-12-02", shift: 1, vol: 20, km: 1120 },
    { vendor: "BIB", unit: "LV-2", d: "2026-12-01", shift: 1, vol: 30, km: 500 },
  ]);
  assert.equal(sum.length, 2);
  const lv1 = sum.find((r) => r.unit === "LV-1");
  assert.equal(lv1.totalKm, 120);
  assert.equal(lv1.totalLiter, 30);
  assert.equal(lv1.literHitung, 20);
  assert.equal(lv1.kml, 6);
  assert.equal(sum.find((r) => r.unit === "LV-2").kml, null);
});

test("filter vendor multi + export summary/detail + BA summary dulu", () => {
  assert.match(HTML, /js\/main\.js\?v=20270102ap4/);
  assert.match(MAIN, /id="bauUnits"/);
  assert.match(MAIN, /data-vendor/);
  assert.match(MAIN, /bauVendors_/);
  assert.match(MAIN, /id="bauExport">Export Excel/);
  assert.match(MAIN, /SUMMARY KM-LITER/);
  assert.match(MAIN, /DETAIL PENGISIAN/);
  const html = fnBody("bauHtml");
  assert.ok(html.indexOf("SUMMARY PERHITUNGAN KM/LITER") < html.indexOf("DETAIL PENGISIAN"));
  assert.doesNotMatch(html, /np\(\); cur\+='<h3 class="sec">DETAIL PENGISIAN/);
  assert.match(html, /secHead\('DETAIL PENGISIAN',list\.length\)/);
});

test("departemen PPA dari kepala unit + pilih unit tertentu", () => {
  const dept = eval("(" + fnBody("bauDept").replace(/^function bauDept/, "function") + ")");
  // BAU_DEPT global untuk eval
  globalThis.BAU_DEPT = { "1": "OPR", "2": "HCGA", "3": "Engineering", "4": "Plant", "5": "Produksi", "6": "ACD", "7": "SHE", "8": "SCM", "9": "SPT" };
  assert.equal(dept("PPA", "LV-5029"), "Produksi");
  assert.equal(dept("PPA", "LV-4001"), "Plant");
  assert.equal(dept("PPA", "LV-3101"), "Engineering");
  assert.equal(dept("PPA", "LV-2002"), "HCGA");
  assert.equal(dept("PPA", "LV-1601"), "OPR");
  assert.equal(dept("PPA", "LV-6001"), "ACD");
  assert.equal(dept("PPA", "LV-7003"), "SHE");
  assert.equal(dept("PPA", "LV-8001"), "SCM");
  assert.equal(dept("PPA", "LV-9002"), "SPT");
  assert.equal(dept("BIB", "LV-5029"), "-");
  assert.equal(dept("PPA", "BUS-1106"), "OPR");
  assert.equal(dept("PPA", "MH-1505"), "OPR");
  assert.equal(dept("PPA", "ELF-1405"), "OPR");
  assert.equal(dept("PPA", "HC-1120"), "OPR");
  globalThis.bauDept = dept;
  const deptOk = eval("(" + fnBody("bauDeptOk").replace(/^function bauDeptOk/, "function") + ")");
  assert.equal(deptOk("PPA", "LV-6001", ["ACD"]), true);
  assert.equal(deptOk("PPA", "LV-5029", ["ACD"]), false);
  assert.equal(deptOk("PPA", "BUS-1106", ["ACD"]), false);
  assert.equal(deptOk("PPA", "MH-1505", ["OPR"]), true);
  assert.equal(deptOk("BIB", "LV-5029", ["ACD"]), true);
  assert.match(MAIN, /data-dept/);
  assert.match(MAIN, /data-unit/);
  assert.match(MAIN, /bauUnitsSel_/);
  assert.match(MAIN, /bauDepts_/);
  assert.match(MAIN, /Departemen PPA/);
  assert.match(MAIN, /bauDeptDd/);
  assert.match(MAIN, /'DEPARTEMEN'/);
});

test("header mockup: breadcrumb, toolbar label, chip aktif, KPI", () => {
  assert.match(MAIN, /bau-head/);
  assert.match(MAIN, /bau-crumb/);
  assert.match(MAIN, /Monitoring Sarana/);
  assert.match(MAIN, /Monitoring Sarana LV, MH, BUS, ELF, HC/);
  assert.match(MAIN, /id="bauSave"><i>'\+BAU_IC\.add\+'<\/i>Buat BA/);
  assert.match(MAIN, /bauActive/);
  assert.match(MAIN, /Reset semua/);
  assert.match(MAIN, /bauKpis/);
  assert.match(MAIN, /Rata-rata KM\/Liter/);
});

test("Monitoring Sarana: departemen kanan vendor + unit dropdown checkbox", () => {
  const pg = fnBody("pgBaUnit");
  assert.ok(pg.indexOf('id="bauVendors"') < pg.indexOf('id="bauDeptField"'));
  assert.ok(pg.indexOf('id="bauDeptField"') < pg.indexOf('id="bauUnits"'));
  assert.match(pg, /bauUnitDd/);
  assert.match(pg, /data-unit-all/);
  assert.match(pg, /data-unit-none/);
  assert.match(pg, /type="checkbox" data-unit=/);
});

test("ba-ui desktop: dropdown unit tampil, filter satu baris, render tidak putus", () => {
  const BAUI = fs.readFileSync(path.join(here, "..", "public", "js", "ba-ui.js"), "utf8");
  const BAUCSS = fs.readFileSync(path.join(here, "..", "public", "css", "ba-ui.css"), "utf8");
  assert.match(BAUI, /auto=st\.mode==='SARANA'/);
  assert.match(BAUI, /mv\(u,'#bauUnits'\)/);
  assert.doesNotMatch(BAUI, /bauUnitInfo|bauUnitAll|bauUnitNone/);
  assert.match(BAUCSS, /bx-pick-auto\{grid-template-columns:/);
  assert.match(HTML, /ba-ui\.js\?v=20270102ba17/);
  assert.match(HTML, /ba-ui\.css\?v=20270101ba12/);
});

test("filter vendor: respons lama tidak menimpa + cetak departemen hanya PPA", () => {
  assert.match(HTML, /js\/main\.js\?v=20270102ap4/);
  assert.match(HTML, /ba-ui\.js\?v=20270102ba17/);
  const pg = fnBody("pgBaUnit");
  assert.match(pg, /seq!==st\._seq/);
  assert.match(pg, /st\.T=null; drawKpis\(\)/);
  assert.match(pg, /pruneSel\(\); drawUnits\(\); loadData\(\)/);
  assert.match(MAIN, /Data belum sesuai vendor terpilih/);
  const html = fnBody("bauHtml");
  assert.match(html, /adaPPA/);
  assert.match(html, /adaPPAS/);
  // bauBuild SARANA: transaksi unit di luar pilihan (mis. TKN saat filter SES) tidak ikut
  globalThis.BAU_DEPT = { "1": "OPR", "2": "HCGA", "3": "Engineering", "4": "Plant", "5": "Produksi", "6": "ACD", "7": "SHE", "8": "SCM", "9": "SPT" };
  globalThis.bauDept = eval("(" + fnBody("bauDept").replace(/^function bauDept/, "function") + ")");
  globalThis.bauSummary = eval("(" + fnBody("bauSummary").replace(/^function bauSummary/, "function") + ")");
  globalThis.fuKeyAdd = (k, n) => { const d = new Date(k + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  globalThis.bauDays = eval("(" + fnBody("bauDays").replace(/^function bauDays/, "function") + ")");
  const bauBuild = eval("(" + fnBody("bauBuild").replace(/^function bauBuild/, "function") + ")");
  const T = bauBuild("SARANA", [{ std: "LV-SES-1001", owner: "SES" }], { grid: {}, trx: [
    { unit: "LV-SES-1001", d: "2026-12-01", vol: 50, hm: 100, shift: 1, time: "08:00:00" },
    { unit: "LV-TKN-1101", d: "2026-12-01", vol: 47, hm: 200, shift: 2, time: "09:00:00" },
  ] }, "2026-12-01", "2026-12-31");
  assert.equal(T.rows.length, 1);
  assert.equal(T.rows[0].vendor, "SES");
  assert.equal(T.total, 50);
});

test("ringkasan scroll di dalam tabel + header tidak tertutup baris + card Periode kalender", () => {
  const BAUI = fs.readFileSync(path.join(here, "..", "public", "js", "ba-ui.js"), "utf8");
  const BAUCSS = fs.readFileSync(path.join(here, "..", "public", "css", "ba-ui.css"), "utf8");
  // lawan .u-hnone max-height:none!important dari theme.css
  assert.match(BAUCSS, /\[data-pane=isi\]>\.tbl-wrap[^}]*max-height:min\(560px,70vh\)!important/);
  assert.match(BAUCSS, /\[data-pane=rin\]>\.tbl-wrap[^}]*overflow:auto!important/);
  // header sticky di top:0, bukan 62px (baris AMM tampil di atas header)
  assert.match(BAUCSS, /\[data-pane=isi\]>\.tbl-wrap thead th[^}]*top:0!important/);
  // card Periode KPI: label nama bulan saja, font besar, klik membuka kalender
  assert.match(BAUI, /bx-percard/);
  assert.match(BAUI, /textContent\.trim\(\)!=='Periode'/);
  assert.match(BAUI, /lbl=mLbl\(U\.per\.a\.slice\(0,7\)\)/);
  assert.match(BAUI, /bx-percard-main" data-bx="perpop"/);
  assert.match(BAUCSS, /\.bx-percard-main\{[^}]*font-size:20px/);
});

test("cetak BA tidak terkunci BA tersimpan vendor lain (TKN)", () => {
  const BAUI = fs.readFileSync(path.join(here, "..", "public", "js", "ba-ui.js"), "utf8");
  assert.doesNotMatch(BAUI, /L\.find\(x=>x\.mode===st\.mode&&same/);
  assert.match(BAUI, /sameSet\(ov,vs\)/);
  assert.match(BAUI, /DEPARTEMEN PPA/);
  assert.match(BAUI, /UNIT TERTENTU/);
  assert.match(BAUI, /st\.onFilterChange=dr/);
  assert.match(BAUI, /bukan BA tersimpan vendor lain/);
  assert.match(MAIN, /if\(st\.onFilterChange\) st\.onFilterChange\(\)/);
  assert.match(HTML, /js\/main\.js\?v=20270102ap4/);
  assert.match(HTML, /ba-ui\.js\?v=20270102ba17/);
});

test("filter centang tidak kereset ke atas + klik luar menutup list", () => {
  // posisi scroll panel Vendor/Departemen/Unit disimpan sebelum gambar ulang, dikembalikan sesudahnya
  assert.match(MAIN, /ddKeep\[id\]=pn\.scrollTop/);
  assert.match(MAIN, /pn\.scrollTop=ddKeep\[id\]/);
  // fokus checkbox dikembalikan tanpa menggeser halaman
  assert.match(MAIN, /f\.focus\(\{preventScroll:true\}\)/);
  // klik di luar list filter menutup dropdown, Escape juga
  assert.match(MAIN, /__bauDdOutside/);
  assert.match(MAIN, /details\.bau-dd\[open\][\s\S]{0,120}!d\.contains\(e\.target\)\) d\.open=false/);
  assert.match(HTML, /js\/main\.js\?v=20270102ap4/);
});

test("print BA Sarana mengalir: contoh 2 unit + 22 detail jadi 2 halaman", () => {
  globalThis.nf = new Intl.NumberFormat("id-ID");
  globalThis.BA_BLN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
  globalThis.BAU_DEPT = { "1": "OPR", "2": "HCGA", "3": "Engineering", "4": "Plant", "5": "Produksi", "6": "ACD", "7": "SHE", "8": "SCM", "9": "SPT" };
  globalThis.BA_LH = { h: "/img/ba-header.jpg", f: "/img/ba-footer.jpg" };
  globalThis.S = { user: { name: "Contoh" } };
  for (const n of ["esc","n0","p2","baTgl","baKey","bauDept","bauSummary","bauKml","bauSummaryUnit","bauUnitAdaIsi"])
    globalThis[n] = eval("(" + fnBody(n).replace(new RegExp("^function " + n), "function") + ")");
  const bauHtml = eval("(" + fnBody("bauHtml").replace(/^function bauHtml/, "function") + ")");
  const rows = [];
  for (let i = 0; i < 22; i++) rows.push({ vendor: "PPA", unit: i % 2 ? "LV-5102" : "LV-5101",
    d: "2026-12-" + String(1 + Math.floor(i / 2)).padStart(2, "0"), vol: 42 + i, kmu: 120000 + i * 137, km: 137, shift: (i % 2) + 1 });
  const html = bauHtml({ key: "MONITORING SARANA", judul: "BERITA ACARA MONITORING SARANA", nomor: "001/BA/I/2027",
    perihal: "Monitoring Sarana", tempat: "Fuel Station BIB", kota: "Tanah Bumbu", tgl: "2027-01-02",
    from: "2026-12-01", to: "2026-12-31", owner: "PPA", intro: "Pembuka.", penutup: "Demikian Berita Acara ini dibuat.",
    sg: [["A","Fuelman"],["B","Group Leader"],["C","Section Head"]],
    table: { mode: "SARANA", summary: true, rows, total: rows.reduce((a, r) => a + r.vol, 0) } }, 1);
  const pages = html.split('class="pg"').slice(1);
  assert.equal(pages.length, 2);
  assert.match(pages[0], /SUMMARY PERHITUNGAN KM\/LITER/);
  assert.match(pages[0], /DETAIL PENGISIAN/);
  assert.match(pages[0], /Hal 1\/2/);
  assert.match(pages[1], /<th>TANGGAL<\/th>/); // header tabel detail berulang
  assert.match(pages[1], /Demikian Berita Acara/);
  assert.match(pages[1], /Dibuat Oleh/);
  assert.match(pages[1], /Hal 2\/2/);
  // isi dinaikkan tapi tidak menimpa header/footer
  assert.match(html, /top:40mm;left:18mm;right:18mm;bottom:37mm/);
  assert.match(html, /class="hd"/);
  assert.match(html, /class="ft"/);
});
