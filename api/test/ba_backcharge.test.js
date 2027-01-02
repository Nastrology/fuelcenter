// Monthly Backcharge BIB: laporan dipisah ASI / BIB / ENVIRO, export dari menu Berita Acara.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kategoriBackcharge, subkategoriBackcharge } from "../src/ba.js";

const baca = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("kategori backcharge: GA=BIB, Enviro=ENVIRO, Project GTA=ASI, PO dikecualikan", () => {
  assert.equal(kategoriBackcharge("GA", "E-COUPON"), "BIB");
  assert.equal(kategoriBackcharge("Enviro", "E-COUPON NON UNIT"), "ENVIRO");
  assert.equal(kategoriBackcharge("Project GTA", "E-COUPON NON UNIT"), "ASI");
  assert.equal(kategoriBackcharge("GA", "PO"), "");
  assert.equal(kategoriBackcharge("", "E-COUPON"), "");
});

test("subkategori backcharge: ASI sarana/excha/dozer/tangki FS, BIB sarana/drilling/radar/FT, ENVIRO HBSM FT/sarana", () => {
  assert.equal(subkategoriBackcharge("ASI", "LV ASI-0001"), "SARANA");
  assert.equal(subkategoriBackcharge("ASI", "EX-5301 ASI"), "EXCHA");
  assert.equal(subkategoriBackcharge("ASI", "ASI DZ-0001"), "DOZER");
  assert.equal(subkategoriBackcharge("ASI", "FS-0002 ASI"), "TANGKI FS");
  assert.equal(subkategoriBackcharge("BIB", "BIB LV 0411"), "SARANA");
  assert.equal(subkategoriBackcharge("BIB", "RIG Drilling"), "DRILLING");
  assert.equal(subkategoriBackcharge("BIB", "Radar Geotech 480"), "RADAR");
  assert.equal(subkategoriBackcharge("BIB", "BIB 0120"), "FT");
  assert.equal(subkategoriBackcharge("ENVIRO", "HBSM FT-11 Volume 6000 L"), "HBSM FT");
  assert.equal(subkategoriBackcharge("ENVIRO", "HBS LV 0011"), "SARANA");
  assert.equal(subkategoriBackcharge("ASI", "UNIT BARU"), "LAINNYA");
});

test("menu Berita Acara punya Monthly Backcharge BIB + export report per kategori", () => {
  const html = baca("../public/index.html"), main = baca("../public/js/main.js"),
    fe = baca("../public/fc-backcharge.js"), be = baca("../src/ba.js"),
    rpc = baca("../src/rpc.js"), server = baca("../src/server.js");
  assert.match(html, /data-p="tp-backcharge"[^>]*>MONTHLY BACKCHARGE BIB</);
  assert.match(html, /fc-backcharge\.js\?v=20270102bc11/);
  assert.match(main, /S\.page==='tp-backcharge'\) return pgBaBackcharge\(\)/);
  assert.match(server, /app\.get\("\/fc-backcharge\.js", sendPage\("fc-backcharge\.js"\)\)/);
  assert.match(rpc, /apiBaBackcharge/);
  assert.match(be, /r\.get\("\/backcharge", auth\("ADMIN", "SCM", "GL"\)/);
  for (const k of ["ASI", "BIB", "ENVIRO"]) assert.match(fe, new RegExp("Laporan '+k|'" + k + "'"));
  assert.match(fe, /Export Report/);
  assert.match(fe, /Export Semua \(ASI\/BIB\/ENVIRO\)/);
  for (const s of ["SARANA", "EXCHA", "DOZER", "TANGKI FS", "DRILLING", "RADAR", "FT", "HBSM FT"]) assert.match(fe, new RegExp(s));
  assert.match(fe, /data-bcsub/);
  assert.match(fe, /bcKeyLama/);
  assert.match(fe, /bcSheet\(pair,true\)/);
  assert.match(fe, /Cetak BA/);
  assert.match(fe, /Buat BA/);
  assert.match(fe, /apiBaDocSave/);
  assert.match(fe, /bauDocList\(bcKey\(\),'#bcDocs'\)/);
  // Cetak/Buat BA: 1 BA per kategori ASI/BIB/ENVIRO, di dalamnya halaman
  // terpisah per kategori unit (ASI: Dozer/Excha/Sarana/Tangki FS).
  // Export report kategori aktif: sheet terpisah per kategori unit.
  assert.match(fe, /Cetak BA '\+BC\.kat\+' \(1 BA\)/);
  assert.match(fe, /Buat BA '\+BC\.kat\+' \(1 BA\)/);
  assert.match(fe, /Export Report '\+BC\.kat\+' \(sheet per kategori unit\)/);
  assert.match(fe, /function bcDocKat\(kat\)/);
  assert.match(fe, /function bcExportKat\(kat\)/);
  assert.match(fe, /bcKeyKat\(kat\)/);
  assert.match(fe, /RINGKASAN KATEGORI/);
  assert.match(fe, /KATEGORI UNIT/);
  assert.match(fe, /LAMPIRAN '/);
  // Cetak BA lama tanpa sections tetap pisah per kategori unit (UI tetap).
  assert.match(html, /ba-ui\.js\?v=20270102ba17/);
  assert.match(fe, /function bcSubDariUnit\(kat,unit\)/);
  assert.match(fe, /function bcIsBackchargeDoc\(doc\)/);
  assert.match(fe, /bcPrintRows\(doc\)/);
  const baui = baca("../public/js/ba-ui.js");
  assert.match(baui, /bcIsBackchargeDoc\(d\)\?bcHtmlAll\(d,n\)/);
  // BA lama semua kategori tetap bisa dibuka/dicetak.
  assert.match(fe, /MONTHLY BACKCHARGE BIB · SEMUA KATEGORI/);
  assert.match(fe, /bcDocList\(bcKeyAll\(\)/);
});
