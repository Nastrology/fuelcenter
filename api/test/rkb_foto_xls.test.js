import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const presisi = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");

test("RKB lampiran foto opsional di form, thumbnail detail + approval", () => {
  assert.match(app, /Lampiran Foto \* Optional/);
  assert.match(app, /Link Referensi \* Optional/);
  assert.match(app, /rkbFotoThumbHtml\(it,56\)/);
  assert.match(app, /rkbFotoThumbHtml\(it,48\)/);
  assert.match(app, /\/api\/presisi\/rkb-foto/);
  assert.match(app, /id="riFotoDel"/);
});

test("foto RKB di photo store server tanpa migrasi, path divalidasi", () => {
  assert.match(presisi, /r\.post\("\/rkb-foto", \.\.\.admin/);
  assert.match(presisi, /r\.get\("\/rkb-foto", auth\(\)/);
  assert.match(presisi, /rel\.startsWith\("rkb\/"\)/);
  assert.match(presisi, /foto: \/\^rkb\\\//);
});

test("form RKB ada Download Template + Upload Excel, parse baris rusak dilaporkan", () => {
  assert.match(app, /id="rkTpl">Download Template Excel/);
  assert.match(app, /id="rkUpl">Upload RKB Excel/);
  assert.match(app, /TEMPLATE_RKB\.xlsx/);
  assert.match(app, /function rkbParseXls\(aoa\)/);
  assert.match(app, /baris dilewati/);
  for (const c of ["NAMA BARANG","UKURAN","KUANTITAS","SATUAN","PART NUMBER","KETERANGAN","KISARAN HARGA","LINK REFERENSI"])
    assert.ok(app.includes("'"+c+"'"), c);
});

test("kisaran harga RKB format titik saat mengetik, simpan angka bersih", () => {
  assert.match(app, /function rkbHargaTitik\(v\)/);
  assert.match(app, /'Rp\. '\+t\+',-'/);
  assert.match(app, /\$\('#riHarga'\)\.oninput/);
  assert.match(app, /harga:rkbHargaBersih\(\$\('#riHarga'\)\.value\)/);
  assert.match(app, /harga:rkbHargaBersih\(get\('harga'\)\)/);
});
