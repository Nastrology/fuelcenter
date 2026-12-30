import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const main = read("../public/js/main.js");
const html = read("../public/index.html");
const rpc = read("../src/rpc.js");
const css = read("../public/css/main.css");

test("halaman FT bernama Rekap Fuel Transaksi di judul dan menu", () => {
  assert.match(main, /pageH\('Rekap Fuel Transaksi'/);
  assert.match(html, /data-p="fu-ft"[^>]*data-l="Rekap Fuel Transaksi"[\s\S]*?<span>Rekap Fuel Transaksi<\/span>/);
  assert.doesNotMatch(main + html, /Input [Ff]uel [Tt]ruck/);
});

test("Export per FT tetap, Export All satu sheet per FT", () => {
  assert.match(main, /id="gXls"[^>]*>⬇ Export<\/button>/);
  assert.match(main, /id="gXlsAll"[^>]*>⬇ Export All<\/button>/);
  assert.match(main, /ftRekapExportOne\(code,rg,x\.slots\)/);
  assert.match(main, /\$\('#gXlsAll'\)\.onclick=function\(\)\{ ftRekapExportAll\(list,rg\); \};/);
  // tiap FT diambil datanya lalu jadi sheet sendiri
  assert.match(main, /runC\('apiFuelFtRange',S\.token,code,rg\[0\],rg\[1\]\)/);
  assert.match(main, /fcXlsxDownload\(sheets,nm\)/);
});

test("isi sheet Export All sama kolom tabelnya, ada total", () => {
  const src = main.slice(main.indexOf("function ftRekapAoa"), main.indexOf("function ftRekapExportAll"));
  const ftRekapAoa = new Function("fdate", "fn", src + "; return ftRekapAoa;")(
    (d) => d, (v) => Number(v) || 0);
  const slot = (p, terimaFS, qtyFlow, akhir, qty, dev) => ({
    d: "2026-12-01", s: 1, p, awal: 13803, terimaFS, transferIn: 0,
    flowAwal: 100, flowAkhir: 100 + qtyFlow, ground: "", qtyFlow,
    transferOut: "", akhir, sounding: "", qty, dev, ket: "",
  });
  const aoa = ftRekapAoa("2505", ["2026-12-01", "2026-12-26"], [
    slot(1, 7550, 3580, 17773, "", ""),
    slot(2, 16170, 17020, 16923, 17046, 123),
  ]);
  assert.equal(aoa[0][0], "FT 2505 · 2026-12-01 – 2026-12-26");
  assert.deepEqual(aoa[2], ["Tanggal", "Shift", "Pengisian", "Stock awal", "Terima dari FS",
    "Transfer in", "Total IN", "Flow awal", "Flow akhir", "Groundtest", "Qty flow",
    "Total pengeluaran", "Transfer out", "Stock akhir", "Sounding", "Qty sounding",
    "Deviasi", "Keterangan"]);
  assert.equal(aoa[3][6], 23720);   // Total IN per shift
  assert.equal(aoa[3][11], 20600);  // Total pengeluaran per shift
  assert.equal(aoa[4][15], 17046);
  assert.equal(aoa[4][16], 123);
  assert.deepEqual(aoa[5].slice(3, 7), ["TOTAL", 23720, 0, 23720]);
  assert.equal(aoa[5][10], 20600);
});

test("export jadi laporan siap pakai: warna, angka, freeze, print setup", () => {
  const src = main.slice(main.indexOf("function ftRekapAoa"), main.indexOf("function pgFtGrid"));
  const api = new Function("fdate", "fn", "toast", "loading", "runC", "S", "document", "URL", "Blob",
    src + "; return {ftRekapSheet, fcStyledXlsx};")(
    (d) => d, (v) => Number(v) || 0, () => {}, () => {}, () => Promise.resolve({slots: []}), {}, {}, {}, Blob);
  const slot = (p, terimaFS, qtyFlow, akhir) => ({d: "2026-12-01", s: 1, p, awal: 13803, terimaFS,
    transferIn: 0, flowAwal: 4136470, flowAkhir: 4136470 + qtyFlow, ground: "", qtyFlow,
    transferOut: "", akhir, sounding: 120.5, qty: akhir, dev: 10, ket: ""});
  const sh = api.ftRekapSheet("2527", ["2026-12-01", "2026-12-26"],
    [slot(1, 6130, 4149, 17647), slot(2, 12470, 14181, 15936)]);
  assert.equal(sh.name, "2527");
  assert.ok(sh.cols.every((w) => w >= 7));
  const bytes = api.fcStyledXlsx([sh]);
  assert.equal(String.fromCharCode(bytes[0], bytes[1]), "PK");
  const text = new TextDecoder().decode(bytes); // zip store: XML terbaca apa adanya
  assert.match(text, /FFD9D9D9/);          // header abu-abu
  assert.match(text, /FFE2EFDA/);          // baris hijau muda
  assert.match(text, /#,##0/);             // format ribuan
  assert.match(text, /ySplit="3"/);        // freeze di bawah header
  assert.match(text, /mergeCell ref="A1:R1"/);
  assert.match(text, /fitToWidth="1" fitToHeight="0"/);
  assert.match(text, /orientation="landscape"/);
  assert.match(text, /Print_Titles/);
  assert.match(text, /TOTAL/);
});

test("klik total pengeluaran muncul rincian, sama hijau beda merah, groundtest di luar", () => {
  assert.match(main, /apiFtPengeluaran',S\.token,code,rg\[0\],rg\[1\]/);
  assert.match(main, /class="ft-val'\+\(vOk===null\?'':vOk\?' ok':' bad'\)/);
  assert.match(main, /data-val-out="/);
  assert.match(main, /ftPengeluaranModal\(code,d,s,outS,gr/);
  assert.match(main, /Total rincian/);
  assert.match(main, /Groundtest '.*di luar validasi ini/);
  assert.match(main, /sama\?'SESUAI':'TIDAK SAMA'/);
  assert.match(rpc, /apiFtPengeluaran/);
  assert.match(css, /\.ft-val\.ok\{color:/);
  assert.match(css, /\.ft-val\.bad\{color:/);
  assert.match(html, /main\.js\?v=20261231rf/);
});
