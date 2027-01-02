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
  assert.doesNotMatch(main, /Yang tidak dipilih tetap tertahan/);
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
  assert.match(sync, /Array\.isArray\(b\.ask\)/);   // tombstone pulang juga lewat ask antrean HP
  assert.match(main, /Diedit admin/);
  assert.match(main, /Alasan/);
});

test("alasan Belum Terkirim dari keterangan HP (bukan '-'), cadangan teks umum per status", async () => {
  const { alasanApk } = await import("../src/review.js");
  const ms = Date.UTC(2026, 11, 28, 8, 25);   // 16:25 WITA
  assert.equal(alasanApk("TERTAHAN", { message: "Unit sudah diisi, tunggu 5 jam", tahanSampai: ms }), "Tertahan: Unit sudah diisi, tunggu 5 jam · boleh dicoba lagi 28/12 16:25");
  assert.equal(alasanApk("TERTAHAN", { message: "Tertahan: Data duplikat · dicoba lagi otomatis" }), "Tertahan: Data duplikat");
  assert.equal(alasanApk("TERTAHAN", { pesan: "HM lebih kecil dari sebelumnya" }), "Tertahan: HM lebih kecil dari sebelumnya");
  assert.equal(alasanApk("TERTAHAN", null), "Tertahan di HP (lock 5 jam/duplikat), menunggu HP sinkron");
  assert.equal(alasanApk("DITOLAK SERVER", { message: "Unit tidak terdaftar" }), "Ditolak server SS6: Unit tidak terdaftar");
  assert.equal(alasanApk("BELUM TERKIRIM", {}), "Belum terkirim dari HP, menunggu HP sinkron");
  assert.equal(alasanApk("EDIT ADMIN", { message: "x" }), "Diedit admin, menunggu HP sinkron dengan nilai admin");
  // dibaca dari rekaman HP yang tersimpan di sync_events, tanpa kolom/migrasi baru
  assert.match(review, /SELECT payload->'record' AS rec FROM sync_events/);
  assert.match(review, /alasanApk\(r\.status, recApk\[String\(r\.client_id\)\]\)/);
});

const portal = read("../src/portal.js");
test("Input Portal langsung ke portal (tanpa Apps Script): konfirmasi, cek akun, jalur PORTAL, tombol web", () => {
  assert.match(review, /r\.post\("\/bbm\/belum\/portal", \.\.\.admin/);
  assert.match(review, /Input Portal wajib konfirmasi dulu/);
  assert.match(review, /portalKirim\(/);
  assert.match(review, /PORTAL_NRP \/ PORTAL_PASS/);
  assert.match(review, /status='TERKIRIM', decided_at=now\(\)/);
  assert.match(portal, /https:\/\/ppa-bib\.net/);
  assert.match(portal, /\/operation\/add_refueling/);
  assert.match(portal, /Sudah ada di portal/);
  assert.match(portal, /Tanggal tidak boleh di masa depan/);
  assert.doesNotMatch(portal, /console\.(log|error)/);   // sandi tidak boleh tercatat
  assert.match(rpc, /apiBelumTerkirimPortal/);
  assert.match(main, /function btPortal\(sel\)/);
  assert.match(main, /data-bt-portal/);
  assert.match(main, /Input Portal Terpilih/);
});

test("Waktu isi tampil WITA, kolom Alasan tidak kegencet", () => {
  const i = main.indexOf("function btWaktu(v)"), fn = new Function(main.slice(i, main.indexOf("function pgBelumTerkirim()", i)) + ";return btWaktu;")();
  assert.equal(fn("2026-12-29T00:59:00.000Z"), "2026-12-29 08:59");
  assert.equal(fn("2026-12-28T16:30:00.000Z"), "2026-12-29 00:30");
  assert.equal(fn("2026-12-29 08:59"), "2026-12-29 08:59");
  assert.equal(fn(null), "-");
  assert.match(read("../public/css/theme.css"), /#btTbl :is\(th,td\):nth-child\(10\)\{min-width:250px/);
});

test("input admin seperti APK: form, HM otomatis, fuelman admin, duplikat/lock, jalur Portal", () => {
  assert.match(review, /\/bbm\/belum\/input-admin\/options/);
  assert.match(review, /\/bbm\/belum\/input-admin\/hm/);
  assert.match(review, /r\.post\("\/bbm\/belum\/input-admin", \.\.\.admin/);
  assert.match(review, /Input Admin Belum Terkirim/);
  assert.match(review, /confirm_lock/);
  assert.match(review, /lock 5 jam seperti APK/);
  assert.match(review, /Sudah ada di SS6/);
  assert.match(main, /Input Admin — seperti APK/); assert.match(main, /bt-apk-auto/); assert.match(main, /data-bt-shift/);
  assert.match(main, /id=\"btInputAdmin\"/);
  assert.doesNotMatch(main, /bt-grid/);
  assert.match(main, /SIMPAN &amp; KIRIM KE SS6/);
  assert.match(main, /apiBelumInputAdminHm/);
  assert.match(main, /admin login/);
});

test("hapus admin permanen: tombstone mirror/audit tidak dihidupkan HP, resync fail-closed", () => {
  assert.match(review, /SELECT status FROM refuel_mirror WHERE client_id=\$1/);
  assert.match(review, /data tertahan 5 jam tidak selalu punya bbm_review/);
  assert.match(review, /audit_log WHERE tabel=\$2 AND aksi=\$3/);
  const patch918 = read("../../tools/patch918.py");
  assert.match(patch918, /adminCheckFailed/);
  assert.match(patch918, /Cek hapus admin gagal, antrean tidak dikirim ke SS6/);
  assert.match(patch918, /case 10:if\(y\.sent\)/);
  const web918 = read("../../tools/patch_fuelweb_admin918.py");
  assert.match(web918, /adminCheckFailed/);
  assert.match(web918, /if\(!await fcAdminCheck\(\)\)/);
});
