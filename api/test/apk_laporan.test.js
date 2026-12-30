import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const presisi = read("../src/presisi.js"), patch = read("../../tools/patch_fuelapk912.py"),
  patch913 = read("../../tools/patch_fuelapk913.py");

test("menu Data APK: segment LAPORAN + status + download setelah GL ACC", () => {
  assert.match(patch, /\['laporan','LAPORAN','file-download-outline'\]/);
  assert.match(patch, /Menunggu admin/);
  assert.match(patch, /Menunggu GL/);
  assert.match(patch, /Sudah GL ACC/);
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
test("download server: hanya pemilik/GL/admin, hanya APPROVE, token 5 menit", () => {
  assert.match(presisi, /rekBolehLihat/);
  assert.match(presisi, /Form ini bukan laporan kamu/);
  assert.match(presisi, /Download aktif setelah GL ACC/);
  assert.match(presisi, /5 \* 60e3/);
  assert.match(presisi, /timingSafeEqual/);
  assert.match(presisi, /Content-Disposition/);
  assert.match(presisi, /Form-Refueling-/);
});
test("daftar laporan: pembuat+pendamping+operator+GL tujuan, nama singkatan cocok, APPROVED=APPROVE", () => {
  const seg = presisi.slice(presisi.indexOf("const namaNorm"), presisi.indexOf("const rekOut"));
  const { namaCocok, rekStatus, rekBolehLihat } = new Function(seg + "; return { namaCocok, rekStatus, rekBolehLihat };")();
  const form = { created_by: "EGA SIVA FEBRIANSYAH PUTRA", fuelman_pendamping: "Ega S",
    operator: "Agung S", gl: "Bagus Prayogo", status: "APPROVED" };
  assert.equal(namaCocok("Ega S", "EGA SIVA FEBRIANSYAH PUTRA"), true);
  assert.equal(namaCocok("Ega S", "Eko Arianto"), false);
  assert.equal(rekStatus(form), "APPROVE");
  assert.equal(rekBolehLihat({ role: "FUELMAN", nama: "Ega Siva Febriansyah Putra" }, form), true);
  assert.equal(rekBolehLihat({ role: "FUELMAN", nama: "Agung Saputra" }, form), true);
  assert.equal(rekBolehLihat({ role: "GL", nama: "Bagus Prayogo" }, form), true);
  // GL yang membuat form sendiri tetap melihatnya
  assert.equal(rekBolehLihat({ role: "GL", nama: "Ega Siva Febriansyah Putra" }, form), true);
  assert.equal(rekBolehLihat({ role: "FUELMAN", nama: "Orang Lain" }, form), false);
  assert.match(presisi, /rows\.filter\(\(f\) => rekBolehLihat\(req\.user, f\)\)/);
  assert.match(patch, /fcLapAcc\(f\)\{return f\.status==='APPROVE'\|\|f\.status==='APPROVED'\}/);
});
