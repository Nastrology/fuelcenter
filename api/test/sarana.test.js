import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { bacaRef, angkaSheet, tglSheet, bacaCsv, refSarana, hitungJatah } from "../src/sarana_core.js";
import { idSheet } from "../src/sarana.js";
const baca = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const kotak = { module: { exports: {} } }; vm.runInNewContext(baca("../public/fc-sarana.js"), kotak); const web = kotak.module.exports;

test("membaca isi sheet: reference, angka, tanggal, CSV", () => {
  assert.deepEqual(bacaRef("S.1.KM-33114"), { shift: 1, km: 33114 });
  assert.equal(bacaRef("S.1.KM- "), null); assert.equal(bacaRef("S.3.KM-10"), null);
  assert.equal(refSarana(2, 55128), "S.2.KM-55128");
  assert.equal(angkaSheet("1.234,5"), 1234.5); assert.equal(angkaSheet("-23"), -23); assert.equal(angkaSheet(""), null); assert.equal(angkaSheet("#N/A"), null);
  assert.equal(tglSheet("30/12/2026"), "2026-12-30"); assert.equal(tglSheet("31/02/2026"), null);
  assert.deepEqual(bacaCsv('"a","b ""x"", c"\n"1","2\n3"'), [["a", 'b "x", c'], ["1", "2\n3"]]);
});
test("link: hanya Google Sheet", () => {
  const id = "A".repeat(44);
  assert.equal(idSheet(`https://docs.google.com/spreadsheets/d/${id}/edit`), id);
  for (const l of ["", "http://evil.com/", `https://docs.google.com.evil.com/spreadsheets/d/${id}`]) assert.throws(() => idSheet(l), /Google Sheet/, l);
});
test("jatah sama dengan sheet INPUT: BUS 180 km, SAP 43, database 52, dipakai 43", () => {
  const h = hitungJatah({ kat: "BUS", sap: [{ tanggal: "2026-05-31", km: 33114, liter: 23 }, { tanggal: "2026-12-30", km: 54948, liter: 5517 }], db: { tanggal: "2026-12-30", km: 54948, liter: 3 }, kmSekarang: 55128 });
  assert.deepEqual([h.dariSap, h.dariDb, h.rekomendasi, h.jarak], [43, 52, 43, 180]);
});
test("KM lebih kecil dan KM sama ditandai", () => {
  const d = { kat: "LV", db: { tanggal: "2026-12-30", km: 1000, liter: 20 } };
  assert.equal(hitungJatah({ ...d, kmSekarang: 900 }).masalah, "kecil");
  assert.equal(hitungJatah({ ...d, kmSekarang: 1000 }).masalah, "sama");
});
test("cari unit: kode lengkap atau nomor yang hanya cocok satu", () => {
  const u = [{ kode: "BUS-1116" }, { kode: "LV-4007" }, { kode: "MH-4007" }];
  assert.equal(web.srCariUnit("1116", u), "BUS-1116"); assert.equal(web.srCariUnit("bus 1116", u), "BUS-1116");
  assert.equal(web.srCariUnit("4007", u), ""); assert.equal(web.srCariUnit("", u), "");
});
test("selisih actual terhadap rekomendasi", () => {
  assert.equal(web.srBedaTxt(43, 43)[1], "ok"); assert.equal(web.srBedaTxt(40, 43)[0], "Kurang 3 L dari rekomendasi"); assert.equal(web.srBedaTxt(50, 43)[1], "bad");
});
test("menu, skrip, dan tidak ada link sheet di repo", () => {
  const h = baca("../public/index.html"), m = baca("../public/js/main.js");
  assert.match(h, /data-p="fu-sarana"/); assert.match(h, /src="\/fc-sarana\.js\?v=/); assert.match(m, /'fu-rekap-daily','fu-sarana','fu-belum-terkirim','tg:Laporan Fuel'/);
  for (const f of ["../src/sarana.js", "../public/fc-sarana.js"]) assert.doesNotMatch(baca(f), /spreadsheets\/d\/[A-Za-z0-9_-]{30,}/);
});
test("edit Sarana validasi ulang, tarik dikunci sebelum await, cache naik", () => {
  const r = baca("../src/review.js"), s = baca("../src/sarana.js"), h = baca("../public/index.html"), f = baca("../public/fc-sarana.js");
  assert.match(r, /v\.volume > 1000/); assert.match(r, /log\.rek !== null && v\.volume > log\.rek && !alasanSarana/);
  assert.match(r, /UPDATE sarana_log SET alasan/); assert.match(f, /srEa/);
  assert.ok(s.indexOf('jalan = { mulai: Date.now()') < s.indexOf('await cfgBaca()', s.indexOf('r.post("/tarik"')));
  assert.match(h, /fc-adapter\.js\?v=20261231vs1/); assert.match(h, /css\/theme\.css\?v=/); assert.match(h, /js\/main\.js\?v=/); assert.match(h, /css\/sarana\.css\?v=20261231is4/);
  assert.match(f, /sr-judul.*<h2>Input Sarana<\/h2>/); assert.doesNotMatch(f, /storage asal|KM terbaru|Ketik nomor lambung/);
  assert.match(h, /fc-sarana\.js\?v=20270102is5/);
});
test("global Input Sarana tidak tabrakan dengan Monthly Stock/Rencana", () => {
  const f = baca("../public/fc-sarana.js");
  assert.match(f, /var ISR=\{init:null,unit:'',km:''/);
  assert.match(f, /function isrAmbil\(/); assert.match(f, /function isrGambar\(/);
  assert.doesNotMatch(f, /\bvar SR=|\bfunction srAmbil\(|\bfunction srGambar\(|\bSR\.(unit|km|init|h)\b/);
  assert.match(f, /value=ISR\.unit\|\|''/); assert.match(f, /value=ISR\.km\|\|''/);
});
