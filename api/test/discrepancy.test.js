// Discrepancy & ITO: rumus ikut Excel closing stock.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ledger } from "../src/ledger.js";
import { discrepancy, ftSumber, AKTUAL_AWAL } from "../src/discrepancy.js";

const sto = [{ kode: "FS11", jenis: "MAINTANK", aktif: true }, { kode: "5602", jenis: "FT", aktif: true }, { kode: "A533", jenis: "FT", aktif: true }];
const ftr = (o) => ({ ID: "x", GROUNDTEST: "", TRANSFER_IN: "", TRANSFER_OUT: "", KETERANGAN: "", PENGISIAN: 1, SOUNDING: 1, ...o });
const snd = (d, s, q) => ({ ID: "s", TANGGAL: d, SHIFT: s, STORAGE: "FS11", SOUNDING: 1, QTY: q, KETERANGAN: "" });
function data() {
  return { sto, lok: [],
    awal: [["FS11", 100000], ["5602", 10000], ["A533", 5000]].map(([STORAGE, QTY]) => ({ STORAGE, TANGGAL: "2026-12-01", QTY, KETERANGAN: "" })),
    pen: [{ TANGGAL: "2026-12-01", SHIFT: 1, STORAGE: "FS11", START_FLOW: 0, END_FLOW: 30000, TRANSPORTIR: "PPN" },
      { TANGGAL: "2026-12-01", SHIFT: 2, STORAGE: "FS11", START_FLOW: 0, END_FLOW: 1000, TRANSPORTIR: "NON-PO" }],
    trf: [{ TANGGAL: "2026-12-01", SHIFT: 1, PENGISIAN: 1, DARI: "FS11", KE: "5602", START_FLOW: 0, END_FLOW: 8000 },
      { TANGGAL: "2026-12-02", SHIFT: 1, PENGISIAN: 1, DARI: "NONPO", KE: "A533", START_FLOW: 0, END_FLOW: 2000 }],
    ft: [ftr({ TANGGAL: "2026-12-01", SHIFT: 1, FT: "5602", FLOW_AWAL: 0, FLOW_AKHIR: 9000, SOUNDING_QTY: 8900 }),
      ftr({ TANGGAL: "2026-12-01", SHIFT: 1, FT: "A533", FLOW_AWAL: 0, FLOW_AKHIR: 0, SOUNDING_QTY: 5000 }),
      ftr({ TANGGAL: "2026-12-01", SHIFT: 2, FT: "5602", FLOW_AWAL: 9000, FLOW_AKHIR: 9500, SOUNDING_QTY: 8400 }),
      ftr({ TANGGAL: "2026-12-01", SHIFT: 2, FT: "A533", FLOW_AWAL: 0, FLOW_AKHIR: 0, SOUNDING_QTY: 5000 }),
      ftr({ TANGGAL: "2026-12-02", SHIFT: 1, FT: "5602", FLOW_AWAL: 9500, FLOW_AKHIR: 12500, SOUNDING_QTY: 5400 }),
      ftr({ TANGGAL: "2026-12-02", SHIFT: 1, FT: "A533", FLOW_AWAL: 0, FLOW_AKHIR: 0, SOUNDING_QTY: 7000 })],
    snd: [snd("2026-12-01", 1, 122000), snd("2026-12-01", 2, 123000), snd("2026-12-02", 1, 123000)] };
}
const hitung = (D, ...x) => discrepancy(D, ledger(D, "2026-11-24", "2026-12-03"), "2026-12", "2026-12-03", ...x);

test("awal + masuk + BA - keluar = akhir, akhir jadi awal shift berikutnya", () => {
  const { rows, awal } = hitung(data());
  assert.deepEqual(awal, { adm: 115000, aktual: AKTUAL_AWAL["2026-12"], sumber: "template" });
  assert.equal(rows[0].masuk, 30000); assert.equal(rows[0].keluar, 9000); assert.equal(rows[0].ba, 0); assert.equal(rows[0].akhir, 136000);
  assert.equal(rows[1].awal, 136000); assert.equal(rows[1].ba, 1000); assert.equal(rows[1].akhir, 136500);
  rows.forEach((r) => assert.equal(Math.round(r.awal + r.masuk + r.ba - r.keluar), r.akhir));
});
test("selisih shift dari aktual shift sebelumnya", () => {
  const { rows } = hitung(data());
  assert.equal(rows[0].aktual, 135900);
  assert.equal(rows[1].dev, rows[1].aktual - (rows[0].aktual + 0 + 1000 - 500));
  assert.equal(rows[1].dev, 0);
});
test("pindah FT ke FT yang lewat flowmeter bukan keluar dan bukan BA", () => {
  const npo = [{ tanggal: "2026-12-02", shift: 1, unit_sumber: "FT 2538 (5602)", qty: 2000 }];
  const a = hitung(data(), npo, { "2026-12-02|1|5602": 1000 }).rows[2];
  assert.equal(a.keluar, 1000); assert.equal(a.ba, 0);
  const b = hitung(data(), npo, { "2026-12-02|1|5602": 3000 }).rows[2];   // flow = SS6: transfer tidak lewat flowmeter
  assert.equal(b.keluar, 3000); assert.equal(b.ba, 2000);
  assert.equal(a.akhir, b.akhir); assert.equal(a.dev, b.dev);
});
test("sumber Non-PO luar / IBC tidak dianggap FT", () => {
  const p = new Set(["5602", "2553"]);
  assert.equal(ftSumber("FT 2538 (5602)", p), "5602"); assert.equal(ftSumber("FT 2553", p), "2553");
  assert.equal(ftSumber("IBC", p), null); assert.equal(ftSumber(null, p), null);
});
test("FT habis tanpa sounding dihitung kosong, FT diam pakai sounding terakhir", () => {
  const D = data(); D.ft = D.ft.filter((x) => !(x.TANGGAL === "2026-12-01" && x.SHIFT === 2));
  D.ft.push(ftr({ TANGGAL: "2026-12-01", SHIFT: 2, FT: "5602", FLOW_AWAL: 9000, FLOW_AKHIR: 17950, SOUNDING: "", SOUNDING_QTY: "" }));
  const r = hitung(D).rows[1];
  assert.equal(r.aktual, 123000 + 0 + 5000); assert.deepEqual(r.tanpa, ["5602"]);
});
test("shift yang belum closing tidak ditampilkan", () => {
  assert.equal(hitung(data()).rows.length, 3);
  const D = data(); D.snd.pop(); assert.equal(hitung(D).rows.length, 2);
});
test("sounding FT yang melompat besar ditandai", () => {
  const D = data(); D.ft[2].SOUNDING_QTY = 16000;
  assert.deepEqual(hitung(D).rows[1].cek.map((x) => x.kode), ["5602"]);
});
test("bulan berikutnya: aktual awal dari web, bukan template", () => {
  const D = data(); D.awal.forEach((x) => { x.TANGGAL = "2026-12-01"; });
  D.snd.push(snd("2026-12-31", 2, 123000), snd("2027-01-01", 1, 120000));
  D.ft.push(ftr({ TANGGAL: "2026-12-31", SHIFT: 2, FT: "5602", FLOW_AWAL: 1, FLOW_AKHIR: 1, SOUNDING_QTY: 5400 }), ftr({ TANGGAL: "2026-12-31", SHIFT: 2, FT: "A533", FLOW_AWAL: 0, FLOW_AKHIR: 0, SOUNDING_QTY: 7000 }));
  D.ft.push(ftr({ TANGGAL: "2027-01-01", SHIFT: 1, FT: "5602", FLOW_AWAL: 1, FLOW_AKHIR: 1, SOUNDING_QTY: 5400 }), ftr({ TANGGAL: "2027-01-01", SHIFT: 1, FT: "A533", FLOW_AWAL: 0, FLOW_AKHIR: 0, SOUNDING_QTY: 7000 }));
  const R = discrepancy(D, ledger(D, "2026-12-25", "2027-01-02"), "2027-01", "2027-01-02");
  assert.equal(R.awal.sumber, "web"); assert.equal(R.awal.aktual, 135400); assert.equal(R.rows.length, 1);
});

const baca = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
test("halaman: satu menu Discrepancy Fuel, laporan di atas dan tabel stok lama di bawah", () => {
  const html = baca("../public/index.html"), app = baca("../public/js/main.js"), srv = baca("../src/server.js"), rt = baca("../src/report_routes.js"), js = baca("../public/fc-discrepancy.js");
  assert.equal(html.split('data-p="fu-discrepancy"').length, 2); assert.doesNotMatch(html + app + js, /fu-disc-ito/);
  assert.match(html, /fc-discrepancy\.js\?v=/); assert.match(srv, /app\.get\("\/fc-discrepancy\.js"/);
  assert.match(rt, /r\.get\("\/discrepancy"[\s\S]{0,80}generalOnly/);
  assert.match(app, /function discTabelStok\(el,d,shift\)[\s\S]{0,200}apiFuelClosing/); assert.match(js, /id="diBody"[\s\S]*id="diStok"/);
  const lap = js.slice(js.indexOf("function diLaporan"), js.indexOf("function diIto"));
  assert.doesNotMatch(lap, /Diketahui|ba-header|BA_LH/);   // tanda tangan dan kop hanya di gambar
  assert.match(js.slice(js.indexOf("function diCanvas")), /Diketahui oleh/);
});
const web = Function(`${baca("../public/fc-discrepancy.js")};return {diHitung,diTabel,diBaris,diMinggu,diDaftar,diRentang};`)();
const DES1 = [{ d: "2026-12-01", s: 1, awal: 2754254, masuk: 376787, ba: 0, keluar: 311599, akhir: 2819442, aktual: 2653773, awalAktual: 2589695, dev: -1110 },
  { d: "2026-12-01", s: 2, awal: 2819442, masuk: 303495, ba: 0, keluar: 357644, akhir: 2765293, aktual: 2599797, awalAktual: 2653773, dev: 173 },
  { d: "2026-12-02", s: 1, awal: 2765293, masuk: 274918, ba: 0, keluar: 325031, akhir: 2715180, aktual: 2549273, awalAktual: 2599797, dev: -411 }];
test("Shift 1 / 2 / All sama dengan Excel closing 1 Des", () => {
  const h = (s) => web.diHitung(DES1, "2026-12-01", "2026-12-01", s), a = h(1), b = h(2), c = h(0);
  assert.equal(a.daily.q, -1110); assert.equal(b.daily.q, 173); assert.equal(c.daily.q, -937);
  assert.equal(a.aktual, 2653773); assert.equal(b.aktual, 2599797); assert.equal(c.aktual, 2599797);
  assert.equal(b.gr.d, 303495); assert.equal(c.gr.d, 680282); assert.equal(c.gi.d, 669243);
  assert.equal(c.gain, -165496); assert.equal(c.ito.toFixed(2), "4.13"); assert.equal(c.cover.toFixed(2), "3.82"); assert.equal(c.mtd, true);
  [a, b, c].forEach((x) => assert.equal(x.awal.adm + x.gr.m + x.ba.m - x.gi.m, x.adm));
  const t = web.diTabel(web.diBaris(DES1.slice(0, 2)), 0); assert.equal(t.hitung, 2600734); assert.equal(t.sel, -937);
});
test("rentang tanggal: stok awal dari tanggal Dari, belum closing pakai closing terakhir", () => {
  const x = web.diHitung(DES1, "2026-12-02", "2026-12-05", 0);
  assert.equal(x.sampai, "2026-12-02"); assert.equal(x.awal.adm, 2765293); assert.equal(x.awal.aktual, 2599797); assert.equal(x.total.q, -411);
  assert.equal(x.jdlTotal, "Periode discrepancy"); assert.equal(x.adm, 2715180); assert.equal(x.pakai, (311599 + 357644 + 325031) / 1.5);
  assert.equal(web.diHitung(DES1, "2026-12-01", "2026-11-30", 0), null);
  assert.deepEqual(web.diDaftar("2026-11-20", "2027-01-05"), ["2026-11", "2026-12", "2027-01"]); assert.equal(web.diRentang("2026-12-01", "2026-12-29"), "1\u201329 Desember 2026");
  assert.deepEqual([1, 7, 8, 28, 29, 31].map(web.diMinggu), [0, 0, 1, 3, 4, 4]);
});
