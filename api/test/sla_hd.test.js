// SLA Pengisian HD (Joseph 2026-12-26): per shift, per cluster, persen
// tidak isi, grafik harian, kritis estimasi mati kapasitas 1.130, upload
// lokasi di card Upload, menu di bawah SLA Unit, penerima tidak berubah.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { slahdArr, slahdCleanRows, slahdCompute, slahdDecodeRow, slahdEncodeRow, slahdEstimasi, slahdIsUnit, slahdPickSnapshot, SLAHD_LOKASI6 } from "../src/sla_hd.js";

const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const page = fs.readFileSync(new URL("../public/fc-slahd.js", import.meta.url), "utf8");
const server = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");

test("unit mulai HD/H5/SRT saja", () => {
  assert.equal(slahdIsUnit("HD78228"), true);
  assert.equal(slahdIsUnit("H57024AMM"), true);
  assert.equal(slahdIsUnit("SRT123"), true);
  assert.equal(slahdIsUnit("PC2000"), false);
  assert.equal(slahdIsUnit("DZ123"), false);
});

test("upload lokasi: cluster resmi, unit valid, satu unit satu cluster", () => {
  const { rows, skipped } = slahdCleanRows([
    { cluster: "camar", unit: "HD78228" },
    { cluster: "Falcon", unit: "HD78228" },       // pindah cluster, terakhir menang
    { cluster: "Elang", unit: "H57024AMM" },
    { cluster: "Lokasi Baru", unit: "SRT123" },   // lokasi dinamis dari nama sheet
    { cluster: "", unit: "HD11111" },
    { cluster: "Nuri", unit: "PC2000" },
  ]);
  assert.deepEqual(rows.map((r) => [r.cluster, r.unit, r.status]), [
    ["Falcon", "HD78228", "RFU"],
    ["Elang", "H57024AMM", "RFU"],
    ["Lokasi Baru", "SRT123", "RFU"],
  ]);
  assert.equal(skipped.length, 2);
});

test("contoh Joseph: isi 800 full HM 0, isi lagi 560 HM 100 = 5,6 liter/HM", () => {
  const e = slahdEstimasi([
    { tanggal: "2026-12-25", shift: 2, jam: "00:00:00", volume: 800, hm: 0 },
    { tanggal: "2026-12-26", shift: 1, jam: "12:00:00", volume: 560, hm: 100 },
  ], "2026-12-26");
  assert.equal(e.literPerHm, 5.6);
  assert.equal(e.sisa, 1130);                    // baru isi full hari ini
  assert.equal(e.estimasiMatiHm, 202);           // 1.130 / 5,6
});

test("dashboard per shift: total, persen tidak isi, cluster, grafik, belum per cluster", () => {
  const assignments = [
    { cluster: "Camar", unit: "HD78228" }, { cluster: "Camar", unit: "H57024AMM" },
    { cluster: "Falcon", unit: "SRT123" }, { cluster: "Nuri", unit: "SRT003" },
  ];
  const txns = [
    { unit_raw: "HD78228", tanggal: "2026-12-26", shift: 1, jam: "08:00:00", volume: 500, hm: 1000 },
    { unit_raw: "SRT123", tanggal: "2026-12-26", shift: 2, jam: "20:00:00", volume: 300, hm: 500 }, // shift lain, belum shift 1
    { unit_raw: "SRT003", tanggal: "2026-12-25", shift: 1, jam: "08:00:00", volume: 300, hm: 500 },
    { unit_raw: "HD78228", tanggal: "2026-12-25", shift: 1, jam: "09:00:00", volume: 560, hm: 900 },
  ];
  const d = slahdCompute({ assignments, txns, tanggal: "2026-12-26", shift: 1 });
  assert.equal(d.total, 4);
  assert.equal(d.sudah, 1);
  assert.equal(d.belum, 3);
  assert.equal(d.persenTidakIsi, 75);
  assert.equal(d.persenTerisi, 25);
  const camar = d.clusters.find((c) => c.nama === "Camar");
  assert.deepEqual([camar.total, camar.sudah, camar.belum, camar.persen], [2, 1, 1, 50]);
  assert.deepEqual(camar.belumUnits, ["H57024AMM"]);
  assert.deepEqual(d.clusters.map((c) => c.nama), ["Camar", "Falcon", "Nuri"]);
  assert.equal(d.grafik.length, 7);
  assert.deepEqual(d.grafik[6], { tanggal: "2026-12-26", terisi: 2, persen: 50 }); // HD78228 + SRT123 hari itu
  assert.equal(d.kritis.length, 3);
  assert.ok(d.kritis.every((k) => ["KRITIS", "WASPADA", "AMAN", "CEK DATA"].includes(k.status)));
});

test("menu SLA Pengisian HD di bawah SLA Unit, gen-only, penerima tidak berubah", () => {
  const nav = html.slice(html.indexOf('<nav id="tabs"'), html.indexOf("</nav>", html.indexOf('<nav id="tabs"')));
  const iSla = nav.indexOf('data-p="fu-sla"'), iHd = nav.indexOf('data-p="fu-sla-hd"');
  assert.ok(iSla > 0 && iHd > iSla, "SLA Pengisian HD di bawah SLA Unit");
  assert.match(nav, /class="sb-it gen-only" data-p="fu-sla-hd" data-m="fuel" data-l="SLA Pengisian HD"/);
  assert.match(app, /if\(p==='fu-sla-hd'\)\{ pgSlaHd\(\); return; \}/);
  assert.match(html, /fc-slahd\.js\?v=20261229st/);
  assert.match(server, /app\.use\("\/api\/sla-hd", slaHdRouter/);
  assert.match(server, /app\.get\("\/fc-slahd\.js"/);
});

test("upload lokasi di card Upload kayak yang lain, bukan di dashboard", () => {
  assert.match(app, /\{id:'SLH',ic:'LH',t:'UPLOAD SLA HD'/);
  assert.match(app, /Template 2 sheet RFU \/ BD/);
  assert.match(app, /WORKSHOP HD','WORKSHOP FMC','PITSTOP SELATAN','PITSTOP TENGAH','PITSTOP UTARA','RANGKONG/);
  assert.match(app, /TEMPLATE_UPLOAD_SLA_HD_RFU_BD\.xlsx/);
  assert.match(app, /Preview RFU\/BD \(belum tersimpan\)/);
  assert.match(app, /id="slhTgl"/);
  assert.match(app, /CLUSTER_SHEET:sn2/);   // nama sheet = nama lokasi, dinamis
  assert.match(app, /shift\\s\*/);   // SHIFT ditulis "Shift 1" tetap terbaca
  assert.match(page, /Lihat upload terakhir/);
  assert.match(page, /SLAHD\.manual/);
  assert.match(app, /slahdApi\('\/api\/sla-hd\/lokasi'/);
  assert.doesNotMatch(page, /type="file"/);
  assert.match(page, /Laporan HD \/ H5 \/ SRT Belum Terisi per Lokasi/);
  assert.match(page, /BD — Tidak Dihitung SLA/);
  assert.match(page, /Estimasi Sisa/);
  assert.match(page, /minmax\(340px,1fr\)/);
  assert.match(page, /Salin Laporan Grup/);
  assert.match(page, /Grafik Total Pengisian Tiap Hari/);
  assert.match(page, /Achievement per Cluster/);
  assert.match(page, /Unit Tidak Isi/);
});

test("card lokasi kode unit saja + breakdown nama unit lokasi, card lama tetap (mockup 2026-12-29)", () => {
  assert.match(page, /cardLokasi\+breakdownCard/);
  assert.match(page, /Breakdown — nama unit \+ lokasi/);
  assert.match(page, /titikWarna=\{KRITIS:'#dc2626',WASPADA:'#ea580c','CEK DATA':'#ca8a04',AMAN:'#16a34a'\}/);
  assert.match(page, /namaLokasi\(c\.nama\)/);
  assert.match(page, /esc\(k\.unit\)/);
  // Card lama tidak dihapus: KPI, grafik, achievement, laporan detail, BD tabel.
  assert.match(page, /Unit Kritis/);
  assert.match(page, /Grafik Total Pengisian Tiap Hari/);
  assert.match(page, /Laporan HD \/ H5 \/ SRT Belum Terisi per Lokasi/);
  assert.match(page, /BD — Tidak Dihitung SLA/);
  // Card lokasi tampil sesudah KPI, sebelum grafik.
  assert.ok(page.indexOf("cardLokasi+breakdownCard") > page.indexOf("Unit Kritis"));
  assert.ok(page.indexOf("cardLokasi+breakdownCard") < page.indexOf("Grafik Total Pengisian Tiap Hari"));
});

test("upload pagi ini tanggal 27 tidak hilang saat dashboard membuka 26, fallback tetap tampil", () => {
  const rows = [{ cluster: "Camar", unit: "HD78228" }];
  // Kasus Joseph 2026-12-27: Mas Lauren upload 27 Shift 1, dashboard 26 Shift 1.
  const a = slahdPickSnapshot([{ tanggal: "2026-12-27", shift: 1, rows, source: "table" }], "2026-12-26", 1);
  assert.equal(a.snap, null);
  assert.deepEqual([a.latest.tanggal, a.latest.shift, a.latest.rows.length], ["2026-12-27", 1, 1]);
  // Upload tersimpan di fallback settings tetap dipakai walau tabel kosong/baru.
  const b = slahdPickSnapshot([{ tanggal: "2026-12-26", shift: 1, rows, source: "settings" }], "2026-12-26", 1);
  assert.equal(b.snap.rows.length, 1);
  // Tanggal+shift sama: tabel menang atas fallback lama.
  const c = slahdPickSnapshot([
    { tanggal: "2026-12-26", shift: 1, rows: [], source: "settings" },
    { tanggal: "2026-12-26", shift: 1, rows, source: "table" },
  ], "2026-12-26", 1);
  assert.equal(c.snap.rows.length, 1);
});

test("template baru RFU/BD: 6 lokasi, BD terpisah tidak dihitung SLA, konflik RFU+BD", () => {
  const { rows, konflik } = slahdCleanRows([
    { status: "RFU", cluster: "workshop hd", unit: "HD78272" },
    { status: "RFU", cluster: "PITSTOP SELATAN", unit: "HD78191" },
    { status: "BD", lokasi: "Workshop HD", unit: "HD78272" },   // konflik -> BD
    { status: "BD", lokasi: "Pitstop Utara", unit: "SRT016" },
    { status: "RFU", cluster: "RANGKONG", unit: "HD78123" },
  ]);
  assert.equal(konflik.length, 1);
  assert.equal(rows.find((r) => r.unit === "HD78272").status, "BD");
  // simpan tanpa migrasi: status menempel di cluster lama, decode balik sama
  assert.deepEqual(slahdDecodeRow(slahdEncodeRow(rows[0])).status, rows[0].status);
  const txns = [
    { unit_raw: "HD78191", tanggal: "2026-12-25", shift: 1, jam: "08:00:00", volume: 800, hm: 0 },
    { unit_raw: "HD78191", tanggal: "2026-12-26", shift: 1, jam: "08:00:00", volume: 560, hm: 100 },
  ];
  const d = slahdCompute({ assignments: rows.map(slahdEncodeRow), txns, tanggal: "2026-12-28", shift: 2 });
  assert.equal(d.formatBaru, true);
  assert.deepEqual(d.lokasiDetail.map((c) => c.nama), SLAHD_LOKASI6);
  assert.equal(d.total, 2);          // HD78191 + HD78123 saja
  assert.equal(d.bdTotal, 2);        // HD78272 + SRT016, tidak masuk total SLA
  const selatan = d.lokasiDetail.find((c) => c.nama === "PITSTOP SELATAN");
  assert.equal(selatan.belumDetail.length, 1);
  const det = selatan.belumDetail[0];
  assert.deepEqual([det.terakhirIsi.tanggal, det.terakhirIsi.shift, det.terakhirIsi.liter], ["2026-12-26", 1, 560]);
  assert.ok(det.sisaPersen != null && det.ketahananJam != null && det.habis.tanggal >= "2026-12-28");
  assert.ok(["KRITIS", "WASPADA", "AMAN"].includes(det.status));
  const rangkong = d.lokasiDetail.find((c) => c.nama === "RANGKONG");
  assert.equal(rangkong.belumDetail[0].status, "CEK DATA");   // belum ada data isi, tidak dikarang
  assert.equal(rangkong.belumDetail[0].sisaPersen, null);
});

test("regresi .map bukan fungsi: lokasi meta objek vs lokasiDetail array, data lama/kosong", () => {
  // Respons route: {...compute, lokasi:{tanggal,shift,unit}} — dulu frontend
  // (d.lokasi||d.clusters).map meledak karena d.lokasi objek meta.
  const d = slahdCompute({ assignments: [{ cluster: "Camar", unit: "HD78228" }], txns: [], tanggal: "2026-12-29", shift: 1 });
  const resp = { ...d, lokasi: { tanggal: "2026-12-29", shift: 1, unit: 1 } };
  assert.equal(Array.isArray(resp.lokasi), false);
  assert.ok(Array.isArray(resp.lokasiDetail) && Array.isArray(resp.clusters) && Array.isArray(resp.kritis)
    && Array.isArray(resp.bd) && Array.isArray(resp.grafik));
  assert.match(page, /Array\.isArray\(d\.lokasiDetail\)/);
  assert.doesNotMatch(page, /\(d\.lokasi\|\|d\.clusters\)\.map/);
  // Data lama bentuk objek + kosong/rusak tetap terbaca, tidak meledak.
  assert.deepEqual(slahdArr(null), []); assert.deepEqual(slahdArr("x"), []); assert.deepEqual(slahdArr(0), []);
  const lama = slahdCompute({ assignments: { Camar: ["HD78228"], HD78191: "Falcon" }, txns: null, tanggal: "2026-12-29", shift: 1 });
  assert.equal(lama.total, 2);
  const kosong = slahdCompute({ assignments: null, txns: undefined, tanggal: "2026-12-29", shift: 2 });
  assert.deepEqual([kosong.total, kosong.bdTotal, kosong.lokasiDetail.length], [0, 0, 0]);
  const snap = slahdPickSnapshot([{ tanggal: "2026-12-29", shift: 1, rows: { Camar: ["HD78228"] }, source: "settings" }], "2026-12-29", 1);
  assert.equal(snap.snap.rows.length, 1);
});
