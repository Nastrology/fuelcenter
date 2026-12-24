import test from "node:test";
import assert from "node:assert/strict";
import {
  bolehLihatTangki, tangkiFieldRangeError, computeTangkiFromData,
  computeTangkiDashboard, filterLedgerInputMaintank, umurSlot, clampBar,
} from "../src/tangki_dashboard.js";
import { validateRecvDashQuery } from "../src/recv_dashboard.js";
import { ledger } from "../src/ledger.js";

// Fixture murni: ledgerInput bentuk toLedgerInput (huruf besar), receivings /
// nonPo bentuk baris DB periode. today bawaan 13 Des 2026 tengah hari WITA
// (slot sekarang 13 Des shift 1).
const sto = (kode, jenis = "MAINTANK", aktif = true) => ({ kode, jenis, aktif });
function data(o = {}) {
  return {
    maintank: o.maintank ?? ["FS11", "FS12"],
    receivings: o.receivings ?? [],
    nonPo: o.nonPo ?? [],
    ledgerInput: {
      sto: o.sto ?? [sto("FS11"), sto("FS12"), sto("2505", "FT")],
      awal: o.awal ?? [], pen: o.pen ?? [], trf: o.trf ?? [],
      ft: o.ft ?? [], snd: o.snd ?? [], lok: [],
    },
    cap: o.cap ?? {}, capResmi: o.capResmi ?? {},
    ...(o.soundings ? { soundings: o.soundings } : {}),
    ...(o.openings ? { openings: o.openings } : {}),
  };
}
const run = (d, q = {}, opts = {}) =>
  computeTangkiFromData(d, { from: "2026-12-13", to: "2026-12-13", shift: "", ...q }, { today: "2026-12-13", ...opts });
const tank = (out, kode = "FS11") => out.tangki.find((t) => t.kode === kode);
const pen = (tanggal, shift, storage, qty) =>
  ({ TANGGAL: tanggal, SHIFT: shift, STORAGE: storage, START_FLOW: 0, END_FLOW: qty });
const trf = (tanggal, shift, dari, ke, qty) =>
  ({ TANGGAL: tanggal, SHIFT: shift, PENGISIAN: 1, DARI: dari, KE: ke, START_FLOW: 0, END_FLOW: qty });
const snd = (tanggal, shift, storage, qty, extra = {}) =>
  ({ TANGGAL: tanggal, SHIFT: shift, STORAGE: storage, QTY: qty, ...extra });
const awal = (storage, tanggal, qty, extra = {}) => ({ STORAGE: storage, TANGGAL: tanggal, QTY: qty, ...extra });

// Skenario dasar: awal 10.000 (1 Des), 11 Des masuk 2.000 keluar 500 ->
// akhir slot sounding 11.500, sounding 12.000 (dev +500); 13 Des masuk
// 1.000 keluar 300 -> stock buku 12.200, acuan 12.700.
const base = (o = {}) => data({
  receivings: [
    { storage: "FS11", tanggal: "2026-12-11", shift: 1, qty_flow: 2000 },
    { storage: "FS11", tanggal: "2026-12-13", shift: 1, qty_flow: 1000 },
  ],
  awal: [awal("FS11", "2026-12-01", 10000), ...(o.awalExtra ?? [])],
  pen: [pen("2026-12-11", 1, "FS11", 2000), pen("2026-12-13", 1, "FS11", 1000)],
  trf: [trf("2026-12-11", 1, "FS11", "2505", 500), trf("2026-12-13", 1, "FS11", "2505", 300)],
  snd: o.snd ?? [snd("2026-12-11", 1, "FS11", 12000)],
  cap: o.cap ?? { FS11: 20000 }, capResmi: o.capResmi ?? { FS11: true },
  ...(o.openings ? { openings: o.openings } : {}),
});

test("agregasi masuk per storage/shift/periode; ritase qty_flow NULL; non-maintank dan terhapus tidak ikut", () => {
  const d = data({
    receivings: [
      { storage: "FS11", tanggal: "2026-12-13", shift: 1, qty_flow: 100 },
      { storage: "FS11", tanggal: "2026-12-13", shift: 2, qty_flow: 50 },
      { storage: "FS11", tanggal: "2026-12-13", shift: 1, qty_flow: null },
      { storage: "FS12", tanggal: "2026-12-13", shift: 1, qty_flow: 70 },
      { storage: "2505", tanggal: "2026-12-13", shift: 1, qty_flow: 999 },
      { storage: "FS11", tanggal: "2026-12-12", shift: 1, qty_flow: 500 },
      { storage: "FS11", tanggal: "2026-12-13", shift: 1, qty_flow: 777, deleted_at: "2026-12-13T00:00:00Z" },
    ],
  });
  const out = run(d);
  assert.equal(tank(out).masuk, 150);
  assert.equal(tank(out).ritase, 3); // qty_flow NULL tetap ritase, volume 0
  assert.equal(tank(out, "FS12").masuk, 70);
  // konsistensi: total = SUM(qty_flow) receivings maintank periode yang sama
  assert.equal(out.tangki.reduce((a, t) => a + t.masuk, 0), 220);
  const s1 = run(d, { shift: "1" });
  assert.equal(tank(s1).masuk, 100);
  assert.equal(tank(s1).ritase, 2);
  const duaHari = run(d, { from: "2026-12-12" });
  assert.equal(tank(duaHari).masuk, 650);
});

test("stock acuan = akhir ledger hari ini + dev sounding sebelum periode", () => {
  const out = run(base()); // periode hari ini saja, sounding 11 Des
  const t = tank(out);
  assert.equal(out.generatedAt, "2026-12-13T12:00:00+08:00");
  assert.deepEqual(out.periode, { from: "2026-12-13", to: "2026-12-13", shift: "" });
  assert.deepEqual(t.sounding, { qty: 12000, tanggal: "2026-12-11", shift: 1, umurSlot: 4 });
  assert.equal(t.stockBuku, 12200);
  assert.equal(t.selisih, 500);
  assert.equal(t.stockAcuan, 12700);
  assert.equal(t.acuanSumber, "sounding");
  assert.equal(t.sisaKosong, 7300);
  assert.equal(t.persenTerisi, 63.5);
  assert.ok(t.peringatan.includes("sounding_kuning")); // umur 4 slot
  assert.ok(!t.peringatan.includes("selisih_besar")); // 500/12.700 < 5%
});

test("reset stock opening sesudah sounding membatalkan dev; hari sama/masa depan/terhapus tidak", () => {
  const reset = tank(run(base({ awalExtra: [awal("FS11", "2026-12-12", 9000, { KETERANGAN: "stock opname" })] })));
  assert.equal(reset.stockBuku, 9700); // 9.000 + 1.000 - 300
  assert.equal(reset.stockAcuan, 9700); // dev +500 tidak dipakai lagi
  assert.equal(reset.acuanSumber, "stock_awal");
  assert.equal(reset.stockAwalTanggal, "2026-12-12");
  assert.equal(reset.acuanTanggal, "2026-12-12");
  assert.ok(reset.peringatan.includes("acuan_dari_stock_awal"));
  assert.equal(reset.selisih, 500); // selisih saat sounding tetap fakta

  // opening bertanggal sama dengan sounding: reset di awal hari itu, dev tetap sah
  const samaHari = tank(run(base({ awalExtra: [awal("FS11", "2026-12-11", 11000, { KETERANGAN: "stock opname" })] })));
  assert.equal(samaHari.stockBuku, 13200);
  assert.equal(samaHari.selisih, -500); // 12.000 - (11.000+2.000-500)
  assert.equal(samaHari.stockAcuan, 12700);
  assert.equal(samaHari.acuanSumber, "sounding");

  const masaDepan = tank(run(base({ awalExtra: [awal("FS11", "2026-12-14", 1)] })));
  assert.equal(masaDepan.stockAcuan, 12700);
  assert.equal(masaDepan.acuanSumber, "sounding");

  const terhapus = tank(run(base({
    awalExtra: [awal("FS11", "2026-12-12", 9000, { DELETED_AT: "2026-12-12T00:00:00Z" })],
  })));
  assert.equal(terhapus.stockBuku, 12200);
  assert.equal(terhapus.stockAcuan, 12700);
  assert.equal(terhapus.acuanSumber, "sounding");
});

test("tanpa sounding: acuan/sisa/persen null walau kapasitas resmi, stock buku tampil", () => {
  const t = tank(run(base({ snd: [] })));
  assert.equal(t.sounding, null);
  assert.equal(t.stockBuku, 12200);
  assert.equal(t.selisih, null);
  assert.equal(t.stockAcuan, null);
  assert.equal(t.kapasitas, 20000);
  assert.equal(t.sisaKosong, null);
  assert.equal(t.persenTerisi, null);
  assert.equal(t.persenBar, null);
  assert.ok(t.peringatan.includes("sounding_belum_ada"));
});

test("sounding qty NULL dilewati, slot masa depan tidak terpilih, terhapus diabaikan", () => {
  const mk = (sndRows) => tank(run(data({
    awal: [awal("FS11", "2026-12-01", 10000)], snd: sndRows,
  })));
  const nullQty = mk([snd("2026-12-10", 1, "FS11", 11000), snd("2026-12-12", 1, "FS11", null)]);
  assert.equal(nullQty.sounding.tanggal, "2026-12-10");
  assert.equal(nullQty.stockAcuan, 11000);

  // sekarang 13 Des shift 1: sounding 13 Des shift 2 belum boleh terpilih
  const masaDepan = mk([snd("2026-12-12", 2, "FS11", 10500), snd("2026-12-13", 2, "FS11", 99999)]);
  assert.deepEqual([masaDepan.sounding.tanggal, masaDepan.sounding.shift], ["2026-12-12", 2]);
  assert.equal(masaDepan.stockAcuan, 10500);
  assert.equal(masaDepan.sounding.umurSlot, 1);

  const terhapus = mk([
    snd("2026-12-11", 1, "FS11", 10400),
    snd("2026-12-12", 1, "FS11", 99999, { DELETED_AT: "2026-12-12T00:00:00Z" }),
  ]);
  assert.equal(terhapus.sounding.tanggal, "2026-12-11");
  assert.equal(terhapus.stockAcuan, 10400);

  // sounding pada shift yang sedang berjalan: terpilih + tanda perkiraan
  const berjalan = mk([snd("2026-12-13", 1, "FS11", 10100)]);
  assert.equal(berjalan.sounding.umurSlot, 0);
  assert.ok(berjalan.peringatan.includes("sounding_shift_berjalan"));
});

test("batas umur sounding 2/3/6/7 slot", () => {
  const slotSekarang = { tanggal: "2026-12-13", shift: 1 };
  assert.equal(umurSlot({ tanggal: "2026-12-12", shift: 1 }, slotSekarang), 2);
  assert.equal(umurSlot({ tanggal: "2026-12-11", shift: 2 }, slotSekarang), 3);
  assert.equal(umurSlot({ tanggal: "2026-12-10", shift: 1 }, slotSekarang), 6);
  assert.equal(umurSlot({ tanggal: "2026-12-09", shift: 2 }, slotSekarang), 7);
  const mk = (tanggal, shift) => tank(run(data({
    maintank: ["FS11"], awal: [awal("FS11", "2026-12-01", 10000)],
    snd: [snd(tanggal, shift, "FS11", 10000)],
  })));
  const u2 = mk("2026-12-12", 1);
  assert.ok(!u2.peringatan.includes("sounding_kuning") && !u2.peringatan.includes("sounding_merah"));
  assert.ok(mk("2026-12-11", 2).peringatan.includes("sounding_kuning"));
  assert.ok(mk("2026-12-10", 1).peringatan.includes("sounding_kuning"));
  assert.ok(mk("2026-12-09", 2).peringatan.includes("sounding_merah"));
});

test("Non-PO PASOK terpisah; Non-PO TRANSFER dan maintank-maintank eksplisit, tidak dobel; rekonsiliasi periode", () => {
  const d = data({
    receivings: [{ storage: "FS11", tanggal: "2026-12-13", shift: 1, qty_flow: 1000 }],
    nonPo: [
      { jenis: "PASOK", ke: "FS11", tanggal: "2026-12-13", shift: 1, qty: 400 },
      { jenis: "TRANSFER", ke: "FS11", tanggal: "2026-12-13", shift: 1, qty: 250 },
      { jenis: "PASOK", ke: "FS11", tanggal: "2026-12-13", shift: 2, qty: 999, deleted_at: "2026-12-13T00:00:00Z" },
    ],
    awal: [awal("FS11", "2026-12-01", 10000), awal("FS12", "2026-12-01", 10000)],
    // pen seperti toLedgerInput: vendor 1.000 + PASOK Non-PO 400
    pen: [pen("2026-12-13", 1, "FS11", 1000), pen("2026-12-13", 1, "FS11", 400)],
    trf: [
      trf("2026-12-13", 1, "2505", "FS11", 250),  // Non-PO TRANSFER masuk
      trf("2026-12-13", 1, "FS11", "2505", 150),  // Non-PO TRANSFER keluar
      trf("2026-12-13", 1, "FS12", "FS11", 300),  // maintank -> maintank masuk
      trf("2026-12-13", 1, "FS11", "FS12", 100),  // maintank -> maintank keluar
    ],
    snd: [snd("2026-12-13", 1, "FS11", null, { TERIMA_LAIN: 80, KELUAR_LAIN: 30 })],
  });
  const out = run(d);
  const t = tank(out);
  assert.equal(t.masuk, 1000);
  assert.equal(t.masukNonPo, 400);
  assert.equal(t.ritaseNonPo, 1);
  assert.equal(t.transferMasuk, 550); // 250 + 300, PASOK tidak ikut di sini
  assert.equal(t.terimaLain, 80);
  assert.equal(t.keluar, 280); // 150 + 100 + keluar_lain 30
  // rekonsiliasi: komponen = mutasi bersih ledger periode
  assert.equal(t.masuk + t.masukNonPo + t.transferMasuk + t.terimaLain - t.keluar, 1750);
  assert.equal(t.stockBuku, 11750); // 10.000 + 1.750
  const t12 = tank(out, "FS12");
  assert.equal(t12.transferMasuk, 100);
  assert.equal(t12.keluar, 300);
  assert.equal(t12.stockBuku, 9800);
  // shift 2: semua komponen periode nol
  const s2 = tank(run(d, { shift: "2" }));
  assert.deepEqual([s2.masuk, s2.masukNonPo, s2.transferMasuk, s2.terimaLain, s2.keluar], [0, 0, 0, 0, 0]);
});

test("terima/keluar_lain pada slot sounding tidak dobel di acuan", () => {
  const d = data({
    awal: [awal("FS11", "2026-12-01", 10000)],
    snd: [snd("2026-12-11", 1, "FS11", 10300, { TERIMA_LAIN: 200, KELUAR_LAIN: 50 })],
  });
  const periode = tank(run(d, { from: "2026-12-11" }));
  assert.equal(periode.terimaLain, 200);
  assert.equal(periode.keluar, 50);
  assert.equal(periode.stockBuku, 10150); // 10.000 + 200 - 50
  assert.equal(periode.selisih, 150);
  assert.equal(periode.stockAcuan, 10300); // persis qty sounding, tanpa dobel
  const hariIni = tank(run(d));
  assert.equal(hariIni.terimaLain, 0);
  assert.equal(hariIni.stockAcuan, 10300);
});

test("kapasitas: default null, resmi tepat 545.000, cap 0, resmi sebagian, persen >100/negatif + clamp bar", () => {
  const mk = (acuan, cap, capResmi) => tank(run(data({
    maintank: ["FS11", "FS12"],
    awal: [awal("FS11", "2026-12-01", acuan), awal("FS12", "2026-12-01", 8000)],
    snd: [snd("2026-12-12", 1, "FS11", acuan), snd("2026-12-12", 1, "FS12", 8000)],
    cap, capResmi,
  })));
  // belum resmi: angka default 545.000 tidak boleh bocor
  const belum = mk(12000, { FS11: 545000 }, { FS11: false });
  assert.deepEqual([belum.kapasitas, belum.kapasitasResmi, belum.sisaKosong, belum.persenTerisi, belum.persenBar],
    [null, false, null, null, null]);
  assert.ok(belum.peringatan.includes("kapasitas_belum_resmi"));
  // resmi tepat 545.000 (flag resmi membedakan dari default)
  const tepat = mk(545000, { FS11: 545000 }, { FS11: true });
  assert.deepEqual([tepat.kapasitas, tepat.sisaKosong, tepat.persenTerisi, tepat.persenBar], [545000, 0, 100, 100]);
  assert.ok(!tepat.peringatan.includes("melebihi_kapasitas"));
  // cap 0 walau flag resmi: belum resmi
  const nol = mk(12000, { FS11: 0 }, { FS11: true });
  assert.deepEqual([nol.kapasitas, nol.sisaKosong], [null, null]);
  // resmi sebagian per tangki
  const sebagian = run(data({
    awal: [awal("FS11", "2026-12-01", 10000), awal("FS12", "2026-12-01", 8000)],
    snd: [snd("2026-12-12", 1, "FS11", 10000), snd("2026-12-12", 1, "FS12", 8000)],
    cap: { FS11: 20000, FS12: 545000 }, capResmi: { FS11: true, FS12: false },
  }));
  assert.deepEqual([tank(sebagian).sisaKosong, tank(sebagian).persenTerisi], [10000, 50]);
  assert.deepEqual([tank(sebagian, "FS12").kapasitas, tank(sebagian, "FS12").sisaKosong], [null, null]);
  // persen >100: sisa negatif merah, bar clamp 100
  const lebih = mk(12000, { FS11: 10000 }, { FS11: true });
  assert.deepEqual([lebih.sisaKosong, lebih.persenTerisi, lebih.persenBar], [-2000, 120, 100]);
  assert.ok(lebih.peringatan.includes("melebihi_kapasitas"));
  // acuan negatif: persen negatif, bar clamp 0, peringatan negatif
  const negatif = mk(-2000, { FS11: 10000 }, { FS11: true });
  assert.deepEqual([negatif.sisaKosong, negatif.persenTerisi, negatif.persenBar], [12000, -20, 0]);
  assert.ok(negatif.peringatan.includes("stock_acuan_negatif"));
  assert.ok(negatif.peringatan.includes("stock_buku_negatif"));
  assert.equal(clampBar(null), null);
  assert.equal(clampBar(150), 100);
  assert.equal(clampBar(-5), 0);
});

test("filter shift/periode tidak mengubah stock, sisa kosong, persen", () => {
  const acuan = (q) => {
    const t = tank(run(base(), q));
    return [t.stockBuku, t.selisih, t.stockAcuan, t.sisaKosong, t.persenTerisi];
  };
  const tetap = [12200, 500, 12700, 7300, 63.5];
  assert.deepEqual(acuan({}), tetap);
  assert.deepEqual(acuan({ shift: "1" }), tetap);
  assert.deepEqual(acuan({ shift: "2" }), tetap);
  assert.deepEqual(acuan({ from: "2026-12-01" }), tetap);
  assert.deepEqual(acuan({ from: "2026-12-11", to: "2026-12-11" }), tetap);
  // angka periode memang berubah mengikuti filter
  assert.equal(tank(run(base(), { shift: "2" })).masuk, 0);
  assert.equal(tank(run(base(), { from: "2026-12-11", to: "2026-12-11" })).masuk, 2000);
});

test("selisih besar: tepat 5% tidak, di atas 5% ya, acuan nol/negatif aman", () => {
  const mk = (buku, qty) => tank(run(data({
    maintank: ["FS11"], awal: [awal("FS11", "2026-12-01", buku)],
    snd: [snd("2026-12-12", 1, "FS11", qty)],
  })));
  assert.ok(!mk(9500, 10000).peringatan.includes("selisih_besar")); // dev 500 = 5% acuan
  assert.ok(mk(9499, 10000).peringatan.includes("selisih_besar")); // dev 501
  const nol = mk(-500, 0); // qty sounding 0 sah, acuan 0, dev 500
  assert.equal(nol.stockAcuan, 0);
  assert.ok(nol.peringatan.includes("selisih_besar"));
  assert.ok(!mk(-10500, -10000).peringatan.includes("selisih_besar")); // penyebut |acuan|
});

test("matriks guard §3 lengkap", () => {
  const u = (role, mode, boleh_terima) => ({ role, mode, boleh_terima });
  const kasus = [
    [u("FUELMAN", "RECEIVING", true), true],
    [u("FUELMAN", "RECEIVING", false), false],
    [u("FUELMAN", "RECEIVING", undefined), false],
    [u("FUELMAN", "TRANSFER", true), false],
    [u("FUELMAN", "GENERAL", true), false],
    ...["ADMIN", "SCM", "GL", "VIEWER"].flatMap((role) => [
      [u(role, "GENERAL", false), true],
      [u(role, "RECEIVING", true), false],
      [u(role, "TRANSFER", true), false],
    ]),
    [u("APK-SYNC", "GENERAL", true), false],
    [null, false], [undefined, false], [{}, false],
  ];
  for (const [user, harap] of kasus) {
    assert.equal(bolehLihatTangki(user), harap, JSON.stringify(user));
  }
});

test("batas fieldReceiver tepat di tepi today-30; rentang lama pendek ditolak; GENERAL maks 366 hari", () => {
  const field = { role: "FUELMAN", mode: "RECEIVING", boleh_terima: true };
  const today = "2026-12-13";
  assert.equal(tangkiFieldRangeError(field, { from: "2026-11-13", to: "2026-12-13" }, today), null);
  assert.match(tangkiFieldRangeError(field, { from: "2026-11-12", to: "2026-12-13" }, today), /30 hari/);
  assert.match(tangkiFieldRangeError(field, { from: "2026-12-13", to: "2026-12-14" }, today), /hari ini/);
  assert.match(tangkiFieldRangeError(field, { from: "2026-11-01", to: "2026-11-02" }, today), /30 hari/);
  const general = { role: "VIEWER", mode: "GENERAL" };
  assert.equal(tangkiFieldRangeError(general, { from: "2026-11-01", to: "2026-11-02" }, today), null);
  assert.equal(validateRecvDashQuery({ from: "2025-12-13", to: "2026-12-13" }), null); // tepat 366 hari
  assert.match(validateRecvDashQuery({ from: "2025-12-12", to: "2026-12-13" }), /366/);
  assert.match(validateRecvDashQuery({ from: "2026-12-13", to: "2026-12-12" }), />=/);
  assert.match(validateRecvDashQuery({ from: "2026-12-13", to: "2026-12-13", shift: "3" }), /shift/);
});

test("batas hari WITA: today/slot/generatedAt dari now injeksi dan konfigurasi shift", () => {
  const d = data({
    maintank: ["FS11"], awal: [awal("FS11", "2026-12-01", 10000)],
    snd: [snd("2026-12-12", 2, "FS11", 10400), snd("2026-12-13", 1, "FS11", 99999)],
  });
  const q = { from: "2026-12-13", to: "2026-12-13", shift: "" };
  // 12 Des 16:30 UTC = 13 Des 00:30 WITA: hari sudah 13, slot masih 12 shift 2
  const tengahMalam = computeTangkiFromData(d, q, { now: Date.parse("2026-12-12T16:30:00Z") });
  assert.equal(tengahMalam.today, "2026-12-13");
  assert.equal(tengahMalam.generatedAt, "2026-12-13T00:30:00+08:00");
  assert.deepEqual(tengahMalam.slotSekarang, { tanggal: "2026-12-12", shift: 2 });
  assert.deepEqual([tank(tengahMalam).sounding.tanggal, tank(tengahMalam).sounding.shift], ["2026-12-12", 2]);
  assert.equal(tank(tengahMalam).sounding.umurSlot, 0);
  assert.ok(tank(tengahMalam).peringatan.includes("sounding_shift_berjalan"));
  // batas shift 1 mulai 05:00 WITA
  const sebelum = computeTangkiFromData(d, q, { now: Date.parse("2026-12-12T20:59:00Z") }); // 04:59 WITA
  assert.deepEqual(sebelum.slotSekarang, { tanggal: "2026-12-12", shift: 2 });
  const sesudah = computeTangkiFromData(d, q, { now: Date.parse("2026-12-12T21:00:00Z") }); // 05:00 WITA
  assert.deepEqual(sesudah.slotSekarang, { tanggal: "2026-12-13", shift: 1 });
  assert.equal(tank(sesudah).sounding.qty, 99999); // sounding 13 shift 1 kini sah
  // konfigurasi shift admin dihormati (shift 1 mulai 06:00)
  const cfgLain = computeTangkiFromData(d, q, {
    now: Date.parse("2026-12-12T21:30:00Z"), // 05:30 WITA
    cfg: { shift: { s1: "06:00", s2: "18:00" } },
  });
  assert.deepEqual(cfgLain.slotSekarang, { tanggal: "2026-12-12", shift: 2 });
});

test("ekuivalensi ledger terfilter maintank aktif = tanpa filter", () => {
  const D = {
    sto: [sto("FS11"), sto("FS12"), sto("FS13", "MAINTANK", false), sto("2505", "FT"), sto("FS10", "FS10")],
    awal: [awal("FS11", "2026-12-01", 10000), awal("FS12", "2026-12-01", 9000), awal("FS13", "2026-12-01", 7000)],
    pen: [pen("2026-12-11", 1, "FS11", 2000), pen("2026-12-12", 2, "FS12", 1500)],
    trf: [
      trf("2026-12-11", 1, "FS11", "2505", 500),
      trf("2026-12-11", 2, "2505", "FS11", 250),
      trf("2026-12-12", 1, "FS12", "FS11", 300),
      trf("2026-12-12", 1, "FS11", "FS13", 100), // ke maintank nonaktif
      trf("2026-12-12", 2, "FS13", "FS12", 200), // dari maintank nonaktif
      trf("2026-12-13", 1, "FS11", "FS12", 100),
    ],
    ft: [], lok: [],
    snd: [snd("2026-12-11", 1, "FS11", 12000), snd("2026-12-12", 2, "FS12", 11000)],
  };
  const filtered = filterLedgerInputMaintank(D, ["FS11", "FS12"]);
  assert.deepEqual(filtered.sto.map((s) => s.kode), ["FS11", "FS12"]);
  assert.equal(D.sto.length, 5); // input tidak dimutasi
  const a = ledger(filtered, "2026-12-10", "2026-12-13");
  const b = ledger(D, "2026-12-10", "2026-12-13");
  for (const kode of ["FS11", "FS12"]) assert.deepEqual(a[kode], b[kode], kode);
});

test("jalur DB: maintank aktif lokal, dashCfg validity, appCfg, baris periode", async () => {
  const queries = [];
  const pool = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("FROM settings")) {
        return { rows: params[0] === "DASH_CFG"
          ? [{ value: { cap: { FS11: 20000 }, meta: { capResmi: { FS11: true } } } }]
          : [{ value: { shift: { s1: "05:00", s2: "17:00" } } }] };
      }
      if (sql.includes("jenis='MAINTANK' AND aktif")) return { rows: [{ kode: "FS11" }, { kode: "FS12" }] };
      if (sql.includes("SELECT kode FROM storages WHERE jenis='MAINTANK' ORDER")) {
        return { rows: [{ kode: "FS11" }, { kode: "FS12" }, { kode: "FS13" }] }; // dashCfg: semua maintank
      }
      if (sql.includes("FROM receivings") && !sql.includes("purchase_orders")) {   // semua tandon periode; masuk per tangki disaring di kode, rekap memakai semua
        return { rows: [
          { storage: "FS11", tanggal: "2026-12-13", shift: 1, qty_flow: 1000, transportir: "PPN", jalur: "Jalur 1" },
          { storage: "FS99", tanggal: "2026-12-13", shift: 1, qty_flow: 300, transportir: "PPI", jalur: "Jalur 2" },
        ] };
      }
      if (sql.includes("jenis='PASOK'")) {
        return { rows: [{ ke: "FS11", tanggal: "2026-12-13", shift: 1, qty: 200 }] };
      }
      if (sql.includes("FROM transfers")) return { rows: [] };
      if (sql.includes("LEFT JOIN purchase_orders")) {
        return { rows: [{ tanggal: "2026-12-13", shift: 1, storage: "FS11", transportir: "PPN", flow_awal: 0, flow_akhir: 1000, no_po: null, supplier: null }] };
      }
      if (sql.includes("FROM ft_reports")) return { rows: [] };
      if (sql.includes("FROM fs_soundings")) {
        return { rows: [
          { id: "1", tanggal: "2026-12-11", shift: 1, storage: "FS11", sounding: null, qty: 10500, temp: null, terima_lain: null, keluar_lain: null, keterangan: null },
          { id: "2", tanggal: "2026-12-11", shift: 1, storage: "FS12", sounding: null, qty: 8000, temp: null, terima_lain: null, keluar_lain: null, keterangan: null },
        ] };
      }
      if (sql.includes("FROM ft_locations")) return { rows: [] };
      if (sql.includes("FROM stock_openings")) {
        return { rows: [
          { storage: "FS11", tanggal: "2026-12-01", qty: 10000 },
          { storage: "FS12", tanggal: "2026-12-01", qty: 8000 },
        ] };
      }
      if (sql.includes("FROM storages ORDER BY")) {
        return { rows: [sto("FS11"), sto("FS12"), sto("FS13", "MAINTANK", false), sto("2505", "FT")] };
      }
      if (sql.includes("FROM non_po_movements n")) {
        return { rows: [{ tanggal: "2026-12-13", shift: 1, jenis: "PASOK", dari: null, ke: "FS11", flow_awal: null, flow_akhir: null, qty: 200, ke_jenis: "MAINTANK" }] };
      }
      throw new Error(`query tidak dikenal: ${sql}`);
    },
  };
  const out = await computeTangkiDashboard(pool,
    { from: "2026-12-13", to: "2026-12-13", shift: "" },
    { now: Date.parse("2026-12-13T00:00:00Z") }); // 08:00 WITA
  assert.deepEqual(out.tangki.map((t) => t.kode), ["FS11", "FS12"]); // FS13 nonaktif tidak tampil
  assert.equal(out.generatedAt, "2026-12-13T08:00:00+08:00");
  const t = tank(out);
  assert.deepEqual([t.masuk, t.ritase, t.masukNonPo], [1000, 1, 200]);
  assert.equal(t.stockBuku, 11200);
  assert.equal(t.selisih, 500);
  assert.equal(t.stockAcuan, 11700);
  assert.deepEqual([t.kapasitas, t.kapasitasResmi, t.sisaKosong], [20000, true, 8300]);
  const t12 = tank(out, "FS12");
  assert.deepEqual([t12.stockAcuan, t12.kapasitas, t12.kapasitasResmi, t12.sisaKosong], [8000, null, false, null]);
  assert.ok(queries.some((q) => q.sql.includes("jenis='MAINTANK' AND aktif")));
  assert.deepEqual(out.penerimaan.total, { volume: 1300, ritase: 2 });
  assert.deepEqual(out.penerimaan.perJalur.map((x) => x.label), ["JALUR 1", "JALUR 2"]);
});
