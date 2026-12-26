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
