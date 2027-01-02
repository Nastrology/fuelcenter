import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ringkasKategori, bulananKategori, totalTanpaHbsm, bulanDariNama, STOK_AWAL } from "../src/stock_bib_core.js";
const baca = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("closing historis BIBWOOO: GA defisit apa adanya, ENVIRO termasuk 9.985 tahun kosong", () => {
  const ga = ringkasKategori([{ jenis: "terima", tahun: 2025, bulan: 3, qty: 659058 }, { jenis: "pakai", tahun: 2025, bulan: 1, qty: 734767 }], STOK_AWAL.GA, 0, 0);
  assert.equal(ga.closing, -42510); assert.equal(ga.status, "DEFISIT");   // detail -42.510, ringkasan file -42.511 selisih 1 L
  const env = ringkasKategori([{ jenis: "terima", tahun: 2025, bulan: 5, qty: 1164703 }, { jenis: "pakai", tahun: 2025, bulan: 5, qty: 712368 }], 0, 0, 0);
  assert.equal(env.closing, 452335);
  const asi = ringkasKategori([{ jenis: "terima", tahun: 2026, bulan: 8, qty: 159696 }, { jenis: "pakai", tahun: 2025, bulan: 11, qty: 342822 }], 0, 0, 0);
  assert.equal(asi.closing, -183126);
});

test("filter periode: stok awal periode = gerak sebelumnya", () => {
  const rows = [{ jenis: "terima", tahun: 2025, bulan: 2, qty: 45000 }, { jenis: "pakai", tahun: 2025, bulan: 5, qty: 30100, pengembalian_ke: "7" }];
  const mei = ringkasKategori(rows, 0, 2025, 5);
  assert.deepEqual([mei.pengembalian, mei.stokAwal, mei.penerimaan, mei.pengeluaran, mei.closing], [30100, 45000, 0, 30100, 14900]);
});

test("bulanan berurutan opening=closing sebelumnya, total tanpa HBSM anti dobel", () => {
  const b = bulananKategori([{ jenis: "pakai", tahun: 2025, bulan: 1, qty: 10 }, { jenis: "terima", tahun: 2025, bulan: 2, qty: 25 }], 100);
  assert.deepEqual(b.map((m) => [m.opening, m.closing]), [[100, 90], [90, 115]]);
  const t = totalTanpaHbsm({ GA: { stokAwal: 1, penerimaan: 2, pengeluaran: 3, closing: 0 },
    ENVIRO: { stokAwal: 0, penerimaan: 10, pengeluaran: 4, closing: 6 }, ASI: { stokAwal: 0, penerimaan: 0, pengeluaran: 5, closing: -5 },
    HBSM: { stokAwal: 0, penerimaan: 999, pengeluaran: 0, closing: 999 } });
  assert.equal(t.closing, 1);
  assert.equal(bulanDariNama("DESEMBER"), 12); assert.equal(bulanDariNama(""), 0);
});

test("wiring: menu sesudah Discrepancy, endpoint staf General, RPC+adapter, cache nf", () => {
  const main = baca("../public/js/main.js"), html = baca("../public/index.html"), server = baca("../src/server.js");
  const rpc = baca("../src/rpc.js"), adapter = baca("../public/fc-adapter.js"), be = baca("../src/stock_bib.js"), fe = baca("../public/fc-stockbib.js");
  assert.match(main, /'fu-cleanliness','fu-discrepancy','fu-stock-bib'/);
  assert.match(main, /'fu-rekap-daily','fu-sarana','fu-belum-terkirim','tg:Laporan Fuel','fu-refuel-report','fu-ft','fu-cleanliness','fu-discrepancy','fu-stock-bib'/);
  assert.match(html, /data-p="fu-stock-bib"[^>]*><svg[\s\S]*?<span>Stock BIB<\/span>/);
  assert.match(html, /fc-stockbib\.js\?v=20270102vb6/);
  assert.match(html, /js\/main\.js\?v=20270101she1/);
  assert.match(server, /app\.use\("\/api\/stock-bib", stockBibRouter\(\{ pool, auth, wrap \}\)\)/);
  assert.match(server, /app\.get\("\/fc-stockbib\.js", sendPage\("fc-stockbib\.js"\)\)/);
  assert.match(be, /auth\("ADMIN", "SCM", "GL"\)/);
  assert.match(be, /req\.user\.mode !== "GENERAL"/);
  assert.match(rpc, /apiStockBibInit/); assert.match(adapter, /apiStockBibInit/);
  assert.doesNotMatch(fe, /turunan|Turunan|Stok solar|defisit tampil/); assert.match(fe, /Monitoring Stock BIB/); assert.match(fe, /Total BIB Closing/); assert.match(fe, /sbKartu\('GA','BIB'/); assert.match(fe, /sbKartu\('ENVIRO','ENVIRO'/); assert.doesNotMatch(fe, /sbKartu\('HBSM'/); assert.doesNotMatch(fe, /BIB-GA/);
});

test("kata Ocep: Start End, tanpa upload/input, overview pengembalian summary transaction", () => {
  const fe = baca("../public/fc-stockbib.js"), be = baca("../src/stock_bib.js");
  assert.match(fe, /<label>Start<\/label>/); assert.match(fe, /<label>End<\/label>/); assert.doesNotMatch(fe, /Tanggal Sampai/); assert.match(fe, /Cari FT \/ Mat\.Doc \/ Keterangan/); assert.match(fe, /Export CSV/);
  assert.doesNotMatch(fe, /Upload Excel|sbUpload|\+ Input|sbTambah|Awal .*Terima .*Pakai/);
  assert.match(fe, /Overview/); assert.match(fe, /<th>Pengembalian<\/th><th>Stok Awal<\/th><th>Penerimaan<\/th><th>Pengeluaran<\/th><th>Closing Stock<\/th><th>Status<\/th>/); assert.match(fe, /Summary Transaction/); assert.match(fe, /Transaction —/);
  assert.match(be, /ringkasRentang/);
});

test("kategori monitor: GA=BIB, ENVIRO=HBSM tanpa kartu HBSM, ASI termasuk AUGER", () => {
  const be = baca("../src/stock_bib.js"), fe = baca("../public/fc-stockbib.js");
  assert.match(be, /KATEGORI_MONITOR = \["GA", "ENVIRO", "ASI"\]/);
  assert.match(be, /kategoriMentah === "HBSM" \? "ENVIRO"/);
  assert.match(be, /kategoriMentah === "AUGER" \? "ASI"/);
  assert.match(be, /x\.kategori !== "HBSM"/);
  assert.doesNotMatch(fe, /\[\x27GA\x27,\x27ENVIRO\x27,\x27ASI\x27,\x27HBSM\x27\]/);
});
