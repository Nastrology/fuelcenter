import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const presisi = read("../src/presisi.js"), patch = read("../../tools/patch_fuelapk912.py"),
  patch913 = read("../../tools/patch_fuelapk913.py"), patch919 = read("../../tools/patch919.py");

test("menu Data APK: segment LAPORAN + status + download setelah DONE CHECK admin", () => {
  assert.match(patch, /\['laporan','LAPORAN','file-download-outline'\]/);
  assert.match(patch, /Menunggu admin/);
  assert.match(patch919, /Sudah dicek admin/);
  assert.match(patch919, /DONE CHECK/);
  assert.match(patch919, /fcLapStatus\(f\)\{return fcLapAcc\(f\)\?'Sudah dicek admin':'Menunggu admin'\}/);
  assert.match(patch, /disabled:!acc/);
  assert.match(patch, /download-token/);
  assert.match(patch, /rekapan-forms/);
});
test("crash LAPORAN 9.12: React l.default.createElement + AsyncStorage tanpa .default", () => {
  // Di modul 435 React = objek interop l, createElement ada di l.default.
  // Modul 363 AsyncStorage export langsung (m.exports=o), .default undefined.
  // Dua-duanya bikin APK keluar sendiri saat LAPORAN dipencet.
  assert.doesNotMatch(patch, /(?<!default\.)\bl\.createElement/);
  assert.match(patch, /l\.default\.createElement\(r\.FlatList/);
  assert.match(patch, /\(\_r\(d\[13\]\)\.default\|\|_r\(d\[13\]\)\)\.getItem/);
  assert.match(patch913, /l\.default\.createElement/);
  assert.match(patch913, /_r\(d\[13\]\)\.default\|\|_r\(d\[13\]\)/);
});
test("download server: hanya pemilik/admin, setelah DONE CHECK, token 5 menit", () => {
  assert.match(presisi, /rekBolehLihat/);
  assert.match(presisi, /Form ini bukan laporan kamu/);
  assert.match(presisi, /Download aktif setelah DONE CHECK Admin Fuel/);
  assert.match(presisi, /5 \* 60e3/);
  assert.match(presisi, /timingSafeEqual/);
  assert.match(presisi, /Content-Disposition/);
  assert.match(presisi, /Form-Refueling-/);
});
test("daftar laporan: pembuat+pendamping+operator, GL hanya Rekapan Transfer, APPROVED=APPROVE", () => {
  const seg = presisi.slice(presisi.indexOf("const isTrfRek"), presisi.indexOf("const rekOut"));
  const { namaCocok, rekStatus, rekBolehLihat } = new Function(seg + "; return { namaCocok, rekStatus, rekBolehLihat };")();
  const form = { ft: "FT2505", created_by: "EGA SIVA FEBRIANSYAH PUTRA", fuelman_pendamping: "Ega S",
    operator: "Agung S", gl: "Bagus Prayogo", status: "DONE CHECK" };
  assert.equal(namaCocok("Ega S", "EGA SIVA FEBRIANSYAH PUTRA"), true);
  assert.equal(namaCocok("Ega S", "Eko Arianto"), false);
  assert.equal(rekStatus({ status: "APPROVED" }), "APPROVE");
  assert.equal(rekBolehLihat({ role: "FUELMAN", nama: "Ega Siva Febriansyah Putra" }, form), true);
  assert.equal(rekBolehLihat({ role: "FUELMAN", nama: "Agung Saputra" }, form), true);
  assert.equal(rekBolehLihat({ role: "GL", nama: "Bagus Prayogo" }, form), false);
  assert.equal(rekBolehLihat({ role: "GL", nama: "Bagus Prayogo" }, { ...form, ft: "TRANSFER" }), true);
  // GL yang membuat form sendiri tetap melihatnya
  assert.equal(rekBolehLihat({ role: "GL", nama: "Ega Siva Febriansyah Putra" }, form), true);
  assert.equal(rekBolehLihat({ role: "FUELMAN", nama: "Orang Lain" }, form), false);
  assert.match(presisi, /rows\.filter\(\(f\) => rekBolehLihat\(req\.user, f\)\)/);
  assert.match(patch919, /fcLapAcc\(f\)\{return f\.status==='DONE CHECK'\|\|f\.status==='APPROVE'\|\|f\.status==='APPROVED'\}/);
});
test("isi form = inputan hari ini (APK+mirror dedupe SS6), download QR barcode TTD bukan stamp", () => {
  assert.match(presisi, /loadRefuelData\(pool, tanggal, tanggal\)/);
  assert.match(presisi, /dedupeRefuelTransactions\(ref\.apk, ref\.uploaded\)/);
  assert.match(presisi, /canonicalFtCode\(x\.ft\) === canonicalFtCode\(ft\)/);
  assert.doesNotMatch(presisi, /FROM ss6_transactions\n        WHERE coalesce\(volume,0\) <> 0 AND tanggal=\$1 AND shift=\$2/);
  assert.match(presisi, /qrTtd\(`REK\|\$\{f\.id\}\|fuelman\|/);
  assert.match(presisi, /qrTtd\(`REK\|\$\{f\.id\}\|admin`/);
  assert.doesNotMatch(presisi, /qrTtd\(`REK\|\$\{f\.id\}\|gl`/);
  assert.match(presisi, /\/verifikasi\/\$\{tok\}/);
  assert.doesNotMatch(presisi, /\$\{stamp\("APPROVE"\)\}/);
  assert.doesNotMatch(presisi, /\$\{stamp\("CREATED"\)\}/);
});
test("download print: kop header+footer tiap halaman, QR tidak terpotong", () => {
  const seg = presisi.slice(presisi.indexOf("const rekDownloadHtml"),
    presisi.indexOf('r.post("/rekapan-form/:id/download-token"'));
  assert.match(seg, /ba-header/); assert.match(seg, /ba-footer/);
  assert.match(seg, /data:image\/jpeg;base64/); // kop tanam, file offline/APK tetap tampil
  assert.match(seg, /class="pg"/); assert.match(seg, /class="hd"/); assert.match(seg, /class="ft"/);
  assert.match(seg, /@page\{size:A4 portrait;margin:0\}/);
  assert.match(seg, /g \+= 50/); // maks 50 unit per lembar, bukan 80 baris kosong
  assert.match(seg, /\{ h: 44, html:/); // blok tanda tangan utuh satu halaman
  assert.doesNotMatch(seg, /Math\.max\(40/);
});
