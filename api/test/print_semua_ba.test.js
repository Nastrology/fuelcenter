// Print semua BA gaya bp1 + kolom ngepres isi, huruf terbaca (bukan diperkecil): margin isi top 40 / bottom 37 /
// samping 18mm (portrait BA), baris 6,4mm, padding kolom 0 2px.
// Berlaku bauHtml (Sarana/Backcharger/Stock/Rencana/Flowmeter/SHE),
// baHtml (Presisi Unit), bcHtmlAll (Backcharge, lampiran tetap pisah per
// kategori unit), baDoc bersama (BAST/Form/Rekapan/Transfer/Non-PO),
// BA Penerimaan, BA Limbah, RKB, Kelengkapan.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const baca = (p) => fs.readFileSync(path.join(here, "..", "public", p), "utf8");
const MAIN = baca("js/main.js"), BCSRC = baca("fc-backcharge.js"),
  SHESRC = baca("fc-she22b.js"), KEL = baca("fc-kelengkapan.js"),
  HTML = baca("index.html");
const fnBody = (src, name) => {
  const a = src.indexOf("function " + name + "(");
  assert.ok(a >= 0, name + " not found");
  const b = src.indexOf("\nfunction ", a + 1);
  let body = src.slice(a, b < 0 ? src.length : b);
  const end = body.indexOf("\n}\n");
  if (end >= 0) body = body.slice(0, end + 2);
  return body;
};
const ev = (src, name) => eval("(" + fnBody(src, name).replace(new RegExp("^function " + name), "function") + ")");

function globals() {
  const a = MAIN.indexOf("var BA_WORDING_DEF="), b = MAIN.indexOf("\nfunction baWordingLoad", a);
  globalThis.BA_WORDING_DEF = eval("(" + MAIN.slice(a + "var BA_WORDING_DEF=".length, b).replace(/;\s*$/, "") + ")");
  globalThis.nf = new Intl.NumberFormat("id-ID");
  globalThis.BA_BLN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
  globalThis.BA_HARI = ["Minggu","Senin","Selasa","Rabu","Kamis","Jumat","Sabtu"];
  globalThis.BA_ROMAN = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"];
  globalThis.BAU_DEPT = { "1":"OPR","2":"HCGA","3":"Engineering","4":"Plant","5":"Produksi","6":"ACD","7":"SHE","8":"SCM","9":"SPT" };
  globalThis.BA_LH = { h: "/img/ba-header.jpg", f: "/img/ba-footer.jpg" };
  globalThis.S = { user: { name: "Contoh" } };
  globalThis.F = {};
  for (const n of ["esc","n0","p2","baTgl","baKey","bauDept","bauSummary","bauKml","bauSummaryUnit","bauUnitAdaIsi","baWordingGet","baWordingCtx","baWordingText","baWordingSg","baWordingApplyDoc"])
    globalThis[n] = ev(MAIN, n);
}

test("cache print semua BA", () => {
  assert.match(HTML, /js\/main\.js\?v=20270102ap4/);
  assert.match(HTML, /fc-backcharge\.js\?v=20270102bc11/);
  assert.match(HTML, /fc-she22b\.js\?v=20270102she4/);
  assert.match(HTML, /fc-kelengkapan\.js\?v=20270102kl3/);
});

test("tidak ada margin lama top44/samping22-20 di template BA", () => {
  for (const [nama, src] of [["main", MAIN], ["backcharge", BCSRC]]) {
    assert.doesNotMatch(src, /top:44mm/, nama);
    assert.doesNotMatch(src, /left:22mm|right:22mm|left:20mm|right:20mm/, nama);
  }
  // baDoc bersama bp1 vertikal, samping 14mm tetap (sudah rapat)
  const doc = fnBody(MAIN, "baDoc");
  assert.match(doc, /top:40mm;left:14mm;right:14mm;bottom:37mm/);
  assert.match(doc, /height:37mm/); assert.match(doc, /height:31mm/);
  // kolom rapat baDoc users + kelengkapan
  assert.match(fnBody(MAIN, "trfRekapHtml"), /padding:1px 3px/);
  assert.match(fnBody(MAIN, "rekapanHtml"), /padding:1px 2px/);
  assert.match(fnBody(MAIN, "bastPoHtml"), /padding:1\.1mm 1\.8mm/);
  assert.match(fnBody(MAIN, "arsipNonpoPrint"), /padding:3px 4px/);
  assert.match(fnBody(MAIN, "nonpoLimbahRender"), /top:40mm;left:18mm;right:18mm;bottom:37mm/);
  assert.match(fnBody(MAIN, "recvBuktiHtml"), /top:40mm;left:18mm;right:18mm;bottom:37mm/);
  assert.match(fnBody(MAIN, "rkbPrintHtml"), /top:40mm;left:14mm;right:14mm;bottom:37mm/);
  assert.match(KEL, /padding:3px 4px/);
  assert.doesNotMatch(KEL, /padding:6px/);
});

test("bauHtml kolom rapat: baris 6,4mm portrait, padding 0 2px", () => {
  globals();
  const bauHtml = ev(MAIN, "bauHtml");
  const rows = [];
  for (let i = 0; i < 22; i++) rows.push({ vendor: "PPA", unit: i % 2 ? "LV-5102" : "LV-5101",
    d: "2026-12-" + String(1 + Math.floor(i / 2)).padStart(2, "0"), vol: 42 + i, kmu: 120000 + i * 137, km: 137, shift: (i % 2) + 1 });
  const html = bauHtml({ key: "MONITORING SARANA", judul: "BERITA ACARA MONITORING SARANA", nomor: "001/BA/I/2027",
    perihal: "Monitoring Sarana", tempat: "PPA SITE BIB", kota: "Tanah Bumbu", tgl: "2027-01-02",
    from: "2026-12-01", to: "2026-12-31", owner: "PPA", intro: "Pembuka.", penutup: "Demikian.",
    sg: [["A","Fuelman"],["B","Group Leader"],["C","Section Head"]],
    table: { mode: "SARANA", summary: true, rows, total: rows.reduce((a, r) => a + r.vol, 0) } }, 1);
  assert.match(html, /top:40mm;left:18mm;right:18mm;bottom:37mm/);
  assert.match(html, /height:6\.4mm/);
  assert.match(html, /padding:0 2px/);
  assert.equal(html.split('class="pg"').length - 1, 2); // contoh Ocep tetap 2 halaman
});

test("baHtml Presisi Unit bp1 + kolom rapat", () => {
  globals();
  const baHtml = ev(MAIN, "baHtml");
  const rows = [];
  for (let i = 1; i <= 31; i++) rows.push({ has: true, key: "2026-12-" + String(i).padStart(2, "0"),
    s: 500000 + i, a: 500000 + i, dev: 0, trx: 1400 + i, pres: true, inc: 0 });
  const html = baHtml({ from: "2026-12-01", to: "2026-12-31", rows,
    T: { s: 15500000, a: 15500000, trx: 44000, ok: 31, act: 31 } }, 1,
    [["A","Admin Fuel"],["B","Group Leader"],["C","Section Head"]]);
  assert.match(html, /top:40mm;left:18mm;right:18mm;bottom:37mm/);
  assert.match(html, /height:6\.4mm/);
  assert.match(html, /padding:0 2px/);
  assert.match(html, /TOTAL/);
});

test("bcHtmlAll Backcharge bp1, lampiran tetap pisah per kategori unit", () => {
  globals();
  globalThis.BC_KAT = ["ASI","BIB","ENVIRO"];
  globalThis.BC_SUB = { ASI:["SARANA","EXCHA","DOZER","TANGKI FS"], BIB:["SARANA","DRILLING","RADAR","FT"], ENVIRO:["HBSM FT","SARANA"] };
  globalThis.BC_LBL = { ASI:"ASI", BIB:"BIB", ENVIRO:"ENVIRO" };
  globalThis.BC = { kat: "BIB", data: null };
  for (const n of ["bcSubDariUnit","bcKatDoc","bcPrintRows","bcTxtMm","bcColMm","bcHead"]) globalThis[n] = ev(BCSRC, n);
  const bcHtmlAll = ev(BCSRC, "bcHtmlAll");
  const rows = [];
  for (let i = 0; i < 40; i++) rows.push({ c: [String(i+1), "0" + (1 + i % 9) + "/12/2026", "BIB", "SARANA",
    "LV-BIB-" + (100 + i), "50", "120000", "VCH-" + i] });
  const html = bcHtmlAll({ key: "MONTHLY BACKCHARGE BIB · BIB", judul: "BERITA ACARA BACKCHARGE BIB",
    nomor: "002/BA/I/2027", perihal: "Backcharge BIB", tempat: "PPA SITE BIB", kota: "Tanah Bumbu",
    tgl: "2027-01-02", from: "2026-12-01", to: "2026-12-31", intro: "Pembuka.", penutup: "Demikian.",
    sg: [["A","Admin"],["B","GL"],["C","SH"]],
    table: { mode: "TABLE", sections: [{ kat: "BIB", sub: "SARANA" }, { kat: "BIB", sub: "DRILLING" }],
      rows } }, 1);
  assert.match(html, /top:40mm;left:18mm;right:18mm;bottom:37mm/);
  assert.match(html, /height:6\.4mm/);
  assert.match(html, /padding:0 3px/);
  assert.match(html, /RINGKASAN KATEGORI BIB/);
  assert.match(html, /LAMPIRAN BIB · KATEGORI UNIT SARANA/);
  assert.match(html, /LAMPIRAN BIB · KATEGORI UNIT DRILLING/);
  // ringkasan halaman 1, lampiran mulai halaman sesudahnya (pisah per kategori unit)
  const pages = html.split('class="pg"').slice(1);
  assert.match(pages[0], /RINGKASAN KATEGORI BIB/);
  assert.doesNotMatch(pages[0], /LAMPIRAN BIB/);
  assert.ok(pages.length >= 3);
});


test("kolom ngepres isi, huruf terbaca: Backcharge 9pt, lebar dari isi terpanjang", () => {
  globals();
  globalThis.BC_KAT = ["ASI","BIB","ENVIRO"];
  globalThis.BC_SUB = { ASI:["SARANA","EXCHA","DOZER","TANGKI FS"], BIB:["SARANA","DRILLING","RADAR","FT"], ENVIRO:["HBSM FT","SARANA"] };
  globalThis.BC_LBL = { ASI:"ASI", BIB:"BIB", ENVIRO:"ENVIRO" };
  globalThis.BC = { kat: "ENVIRO", data: null };
  for (const n of ["bcSubDariUnit","bcKatDoc","bcPrintRows","bcTxtMm","bcColMm","bcHead"]) globalThis[n] = ev(BCSRC, n);
  const rows = [
    { c:["1","01/12/2026","ENVIRO","SARANA","HBS LV 0011","50","120.000","FV-1-001-261201-01"] },
    { c:["2","04/12/2026","ENVIRO","SARANA","RKN 0001","58","98.500","FV-1-001-261204-02"] },
  ];
  const w = bcColMm(rows);
  assert.ok(w[0] <= 13 && w[1] <= 27 && w[3] <= 30 && w[4] <= 34, "no/tanggal/fuel/KM sempit: " + w);
  assert.ok(w[2] >= 24 && w[5] >= 36, "unit/voucher secukupnya: " + w);
  assert.ok(w.reduce((a,b)=>a+b,0) <= 174, "total tidak melebihi isi halaman");
  const bcHtmlAll = ev(BCSRC, "bcHtmlAll");
  const html = bcHtmlAll({ key:"MONTHLY BACKCHARGE BIB · ENVIRO", judul:"BERITA ACARA BACKCHARGE ENVIRO",
    nomor:"003/BA/I/2027", perihal:"Backcharge ENVIRO", tempat:"PPA SITE BIB", kota:"Tanah Bumbu",
    tgl:"2027-01-02", from:"2026-12-01", to:"2026-12-31", intro:"Pembuka.", penutup:"Demikian.",
    sg:[["A","Admin"],["B","GL"],["C","SH"]],
    table:{ mode:"TABLE", sections:[{kat:"ENVIRO",sub:"SARANA"}], rows } }, 1);
  assert.match(html, /font-size:9pt/);
  assert.doesNotMatch(html, /font-size:7\.8pt/);
  assert.match(html, /HBS LV 0011/); assert.match(html, /FV-1-001-261201-01/);
  const bauHtml = ev(MAIN, "bauHtml");
  const h2 = bauHtml({ key:"CONTOH", judul:"BERITA ACARA CONTOH", nomor:"004/BA/I/2027",
    perihal:"Contoh", tempat:"PPA SITE BIB", kota:"Tanah Bumbu", tgl:"2027-01-02",
    from:"2026-12-01", to:"2026-12-31", intro:"Pembuka.", penutup:"Demikian.",
    sg:[["A","Admin"],["B","GL"],["C","SH"]],
    table:{ mode:"TABLE", cols:[{h:"No",a:"c"},{h:"Tanggal",a:"c"},{h:"Unit"},{h:"Fuel (Liter)",a:"r"},{h:"KM Unit",a:"r"},{h:"No Seri / Voucher"}],
      rows: rows.map(r=>({c:[r.c[0],r.c[1],r.c[4],r.c[5],r.c[6],r.c[7]]})),
      foot:["","","TOTAL","108","",""] } }, 1);
  assert.match(h2, /font-size:8\.8pt/);
});

test("SHE 22B Cetak BA: doc TABLE bauHtml, ikut pencarian, semua baris terfilter", () => {
  globals();
  let captured = null;
  globalThis.toast = () => {};
  globalThis.lsGet = () => [["A","Admin Fuel"],["B","Group Leader"],["C","Section Head"]];
  globalThis.bauPrint = (doc) => { captured = doc; };
  globalThis.SHE = { bulan: "2026-12", q: "lv-bib", show: 10, mode: "takeout", data: {
    bulan: "2026-12",
    takeout: [
      { unit: "LV-BIB-605", owner: "BIB", alasan: "TAKE OUT", qty: 100, trx: 2, totalHmKm: 300 },
      { unit: "LV-XYZ-1", owner: "PPA", alasan: "TAKE OUT", qty: 50, trx: 1, totalHmKm: 100 },
    ],
    dihitung: [], perKlasifikasi: [], belum: [], perVendor: [],
    totalDihitung: 0, totalTakeout: 150, totalBelum: 0, totalSs6: 150,
    penerimaanPo: { trx: 0, qty: 0 }, penerimaanNonPo: { trx: 0, qty: 0 }, closing: null } };
  globalThis.SHE_JUDUL = { rekap: "SHE 22B Rekap Qty", takeout: "SHE 22B Unit Take Out", dihitung: "SHE 22B Unit Dihitung" };
  globalThis.sheSaring = ev(SHESRC, "sheSaring");
  const shePrint = ev(SHESRC, "shePrint");
  shePrint();
  assert.ok(captured, "bauPrint dipanggil");
  assert.equal(captured.table.mode, "TABLE");
  assert.equal(captured.table.rows.length, 1); // pencarian lv-bib, bukan Show
  assert.equal(captured.table.rows[0].c[1], "LV-BIB-605");
  assert.match(captured.judul, /SHE 22B UNIT TAKE OUT/);
  assert.match(SHESRC, /id="shePrint">Cetak BA/);
});

test("ba-penutup: penutup+tanda tangan ikut halaman TOTAL bila muat, bukan halaman kosong", () => {
  globals();
  const bauHtml = ev(MAIN, "bauHtml");
  const mk = (n) => {
    const rows = [];
    for (let i = 0; i < n; i++) rows.push({ vendor: "PPA", unit: i % 2 ? "LV-5102" : "LV-5101",
      d: "2026-12-" + String(1 + Math.floor(i / 2)).padStart(2, "0"), vol: 42 + i,
      kmu: "S.1.KM-" + (120000 + i * 137), km: 137, shift: (i % 2) + 1 });
    return bauHtml({ key: "MONITORING SARANA", judul: "BERITA ACARA MONITORING SARANA", nomor: "001/BA/I/2027",
      perihal: "Monitoring Sarana", tempat: "PPA SITE BIB", kota: "Tanah Bumbu", tgl: "2027-01-02",
      from: "2026-12-01", to: "2026-12-31", owner: "PPA",
      intro: "Pada hari Jumat, 02 Januari 2027 telah dilakukan pemeriksaan monitoring sarana dengan rincian sebagai berikut:",
      penutup: "Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.",
      sg: [["A","Fuelman"],["B","Group Leader"],["C","Section Head"]],
      table: { mode: "SARANA", summary: true, rows, total: rows.reduce((a, r) => a + r.vol, 0) } }, 1);
  };
  // pola screenshot Ocep: summary 2 unit + detail 7 baris, TOTAL di atas.
  // Sebelum ba-penutup estimator intro 57 + penutup 64 mendorong penutup ke hal 2.
  const pendek = mk(7), halPendek = pendek.split('class="pg"').slice(1);
  assert.equal(halPendek.length, 1);
  assert.match(halPendek[0], /DETAIL PENGISIAN/);
  assert.match(halPendek[0], /Demikian Berita Acara/);
  assert.match(halPendek[0], /Dibuat Oleh/);
  // dokumen panjang: penutup utuh di halaman terakhir bersama sisa detail, tidak kepotong
  const panjang = mk(60), halPanjang = panjang.split('class="pg"').slice(1);
  assert.equal(halPanjang.length, 3);
  assert.match(halPanjang[2], /Demikian Berita Acara/);
  assert.match(halPanjang[2], /LV-510/);
  assert.doesNotMatch(halPanjang[0], /Demikian Berita Acara/);
  // blok rapat + kolom proporsional + lembar tidak overflow rounding
  assert.match(pendek, /\.sg \.sp\{height:16mm\}/);
  assert.match(pendek, /table-layout:fixed/);
  assert.match(pendek, /<colgroup>/);
  assert.match(pendek, /height:296\.5mm/);
  assert.doesNotMatch(MAIN, /height:297mm/);
  assert.doesNotMatch(BCSRC, /height:297mm/);
  assert.match(MAIN, /H_INTRO=land\?38:48/);
  assert.match(MAIN, /H_CLOSE=land\?44:54/);
  assert.match(BCSRC, /H_CLOSE=54/);
});
