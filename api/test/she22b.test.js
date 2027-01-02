// SHE 22B Berita Acara: rekap qty klasifikasi/penerimaan/vendor, unit take
// out, unit dihitung. Acuan TEMPLATE_SHE22B_NOVEMBER.xlsx.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { klasifikasiShe22b, normShe22b, closingShe22b } from "../src/ba.js";
import { SHE22B } from "../src/she22b_data.js";

const baca = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("data acuan SHE 22B dari template November", () => {
  assert.equal(SHE22B.list.length, 1557);
  assert.equal(SHE22B.takeout.length, 141);
  const klas = {};
  for (const [, , , k] of SHE22B.list) klas[k] = (klas[k] || 0) + 1;
  assert.deepEqual(klas, { PENAMBANGAN: 805, PENUNJANG: 527, FASILITAS: 225 });
});

test("klasifikasi unit dihitung vs take out", () => {
  const a = klasifikasiShe22b("GD7507");
  assert.equal(a.status, "DIHITUNG");
  assert.ok(["PENAMBANGAN", "PENUNJANG", "FASILITAS"].includes(a.klasifikasi));
  const b = klasifikasiShe22b("LV-BIB-605");
  assert.equal(b.status, "TAKE OUT");
  assert.equal(klasifikasiShe22b("UNIT-TIDAK-ADA-XYZ"), null);
  assert.equal(normShe22b("LV-BIB 605"), "LVBIB605");
});

test("menu Berita Acara SHE 22B 1/2/3 + endpoint + export", () => {
  const html = baca("../public/index.html"), main = baca("../public/js/main.js"),
    fe = baca("../public/fc-she22b.js"), be = baca("../src/ba.js"),
    rpc = baca("../src/rpc.js"), server = baca("../src/server.js");
  assert.match(html, /data-p="tp-she22b-rekap"[^>]*>SHE 22B REKAP QTY</);
  assert.match(html, /data-p="tp-she22b-takeout"[^>]*>SHE 22B UNIT TAKE OUT</);
  assert.match(html, /data-p="tp-she22b-dihitung"[^>]*>SHE 22B UNIT DIHITUNG</);
  assert.match(html, /fc-she22b\.js\?v=20270102she4/);
  assert.match(main, /tp-she22b-rekap'\) return pgShe22b\('rekap'\)/);
  assert.match(server, /app\.get\("\/fc-she22b\.js", sendPage\("fc-she22b\.js"\)\)/);
  assert.match(rpc, /apiBaShe22b/);
  assert.match(be, /r\.get\("\/she22b", auth\("ADMIN", "SCM", "GL"\)/);
  for (const s of ["Penambangan", "Penerimaan PO", "Penerimaan Non PO",
    "Total Qty Refuelling per Vendor", "Unit Take Out", "Unit Dihitung",
    "Export Excel", "Belum terklasifikasi", "Rekonsiliasi Closing Stock",
    "Stock Awal ADM", "Stock Akhir ADM", "Stock Awal Aktual", "Stock Akhir Aktual",
    "Cetak BA", "shePrint", "bauPrint(doc)"]) assert.match(fe, new RegExp(s.replace("(", "\\(").replace(")", "\\)")));
});

test("rekonsiliasi SHE 22B sama closing stock awal sampai akhir (Des 2026)", () => {
  const c = closingShe22b({
    sampaiTanggal: "2026-12-31", sampaiShift: 2, lengkap: true, sumberAktualAwal: "template",
    awalAdm: 2754254, akhirAdm: 3209153, awalAktual: 2589695, akhirAktual: 2994503,
    masukVendor: 17149461, ba: 64480, keluarFlow: 16759042, deviasi: -50091,
    penerimaanPo: 16602538, penerimaanNonPo: 69689, totalSs6: 16758984,
  });
  assert.equal(c.selisihPenerimaan, 477234);
  assert.equal(c.selisihKeluarFlow, 58);
  assert.equal(c.hitungAkhirAdm, 3209153);
  assert.equal(c.cocokAdm, true);
  assert.equal(c.hitungAkhirAktual, 2994503);
  assert.equal(c.cocokAktual, true);
});
