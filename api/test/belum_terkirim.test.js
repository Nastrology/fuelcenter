import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const review = read("../src/review.js");
const sync = read("../src/sync.js");
const main = read("../public/js/main.js");
const index = read("../public/index.html");

test("daftar Belum Terkirim: review MENUNGGU + mirror belum terkirim, rekap per FT", () => {
  assert.match(review, /r\.get\("\/bbm\/belum", \.\.\.admin/);
  assert.match(review, /FROM bbm_review WHERE status='MENUNGGU'/);
  assert.match(review, /BELUM_MIRROR = \["BELUM TERKIRIM", "TERTAHAN", "DITOLAK SERVER", "EDIT ADMIN"\]/);
  assert.match(review, /rekap_ft/);
});

test("edit/hapus admin aman: konfirmasi, tombstone, tidak dobel", () => {
  assert.match(review, /if \(b\.confirm !== true\) return bad\(res, "Hapus wajib konfirmasi dulu\."\)/);
  assert.match(review, /status='DIBATALKAN'/);
  assert.match(review, /'DIHAPUS ADMIN'/);
  assert.match(review, /status='EDIT ADMIN'/);
  assert.match(review, /Antrean sudah dihapus admin, tidak dimasukkan lagi/);
  assert.match(sync, /sudah dihapus admin, tidak dimasukkan lagi/);
  assert.match(sync, /sudah diedit admin, nilai admin dipertahankan/);
  assert.match(review, /_edit_admin/);
});

test("menu admin GENERAL saja, akun penerimaan tidak berubah", () => {
  assert.match(index, /class="sb-it admU gen-only" data-p="fu-belum-terkirim"/);
  assert.match(index, /<span>Belum Terkirim<\/span>/);
  assert.match(main, /'fu-belum-terkirim':pgBelumTerkirim/);
  assert.match(main, /function pgBelumTerkirim\(\)/);
  assert.match(main, /confirmBox\('Hapus Belum Terkirim'/);
});

const rpc = read("../src/rpc.js");
const script = read("../../tools/apps-script-ss6.gs");

test("checkbox, Pilih Semua, Hapus Terpilih, Sinkronisasi Terpilih + konfirmasi jumlah/liter", () => {
  assert.match(main, /id="btPilihSemua"/);
  assert.match(main, /data-bt-pilih/);
  assert.match(main, /Sinkronisasi Terpilih/);
  assert.match(main, /Hapus Terpilih/);
  assert.match(main, /Sinkronisasi Sekarang/);
  assert.match(main, /data dipilih/);
  assert.match(main, /Yang tidak dipilih tetap tertahan/);
  assert.match(review, /\/bbm\/belum\/hapus-banyak/);
  assert.match(review, /\/bbm\/belum\/sinkron/);
  assert.match(rpc, /apiBelumTerkirimHapusBanyak/);
  assert.match(rpc, /apiBelumTerkirimSinkron/);
});

test("sinkronisasi: kunci anti dobel, cek data, status per data, script v22 reviewSend", () => {
  assert.match(review, /sinkronKunci/);
  assert.match(review, /sedang dikirim, tunggu hasilnya/);
  assert.match(review, /belumCekKirim/);
  assert.match(review, /REVIEW_SEND_SCRIPT_VERSION = 22/);
  assert.match(review, /action: "reviewSend"/);
  assert.match(review, /Sudah Ada/);
  assert.match(review, /server tidak bisa memaksa HP/);
  assert.match(script, /var SCRIPT_VERSION = 22/);
  assert.match(script, /body\.action === 'reviewSend'/);
  assert.match(script, /function reviewSend_\(ss, ids\)/);
  assert.match(script, /portalSendCore_\(ss, 200, sh, \{review: true\}\)/);
});

test("edit/hapus admin ke HP: protokol adminUpdates, nilai admin menang", () => {
  assert.match(review, /export async function adminUpdatesFor/);
  assert.match(review, /aksi: "hapus"/);
  assert.match(review, /aksi: "edit"/);
  assert.match(review, /Diedit admin di web Belum Terkirim/);
  assert.match(sync, /b\.action === "adminUpdates"/);
  assert.match(sync, /admin_updates/);
  assert.match(main, /Diedit admin/);
  assert.match(main, /Alasan/);
});
