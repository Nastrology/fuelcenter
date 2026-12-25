import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const main = read("../public/js/main.js");
const html = read("../public/index.html");

test("halaman FT bernama Rekap Fuel Transaksi di judul dan menu", () => {
  assert.match(main, /pageH\('Rekap Fuel Transaksi'/);
  assert.match(html, /data-p="fu-ft"[^>]*data-l="Rekap Fuel Transaksi"[\s\S]*?<span>Rekap Fuel Transaksi<\/span>/);
  assert.doesNotMatch(main + html, /Input [Ff]uel [Tt]ruck/);
});

test("Export per FT tetap, Export All satu sheet per FT", () => {
  assert.match(main, /id="gXls"[^>]*>⬇ Export<\/button>/);
  assert.match(main, /id="gXlsAll"[^>]*>⬇ Export All<\/button>/);
  assert.match(main, /\$\('#gXls'\)\.onclick=function\(\)\{ exportCard\(this\.closest\('\.card'\)\); \};/);
  assert.match(main, /\$\('#gXlsAll'\)\.onclick=function\(\)\{ ftRekapExportAll\(list,rg\); \};/);
  // tiap FT diambil datanya lalu jadi sheet sendiri
  assert.match(main, /runC\('apiFuelFtRange',S\.token,code,rg\[0\],rg\[1\]\)/);
  assert.match(main, /XLSX\.utils\.book_append_sheet\(wb,ws,nm\)/);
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
