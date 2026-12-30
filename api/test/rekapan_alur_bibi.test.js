import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
const main = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");

// Alur Bibi: Fuelman buat per FT+shift, flow/sounding awal carry sebelumnya,
// penerimaan otomatis, sounding akhir fuelman, Admin lihat lengkap DONE CHECK,
// GL lihat lengkap APPROVE, download/print terkunci sebelum GL approve,
// QR TTD full approve masuk APK pembuat/pendamping/operator/GL/Admin/SCM.
test("sounding akhir cm jadi liter tera server, wajib sebelum DONE CHECK", () => {
  assert.match(src, /import \{ teraQty \} from "\.\/tera\.js";/);
  assert.match(src, /const q = await teraQty\(pool, ft, sndCm, null\)/);
  assert.match(src, /di luar tabel tera FT/);
  assert.match(src, /sounding akhir FT belum diisi fuelman/);
  assert.match(main, /Sounding akhir \(cm, wajib\)/);
  assert.match(main, /Isi sounding akhir FT dulu/);
});
test("update form menunggu hanya pembuat/pendamping/operator/GL/Admin/SCM", () => {
  assert.match(src, /if \(!rekBolehLihat\(req\.user, f\)\)\s*\n\s*return bad\(res, "Form ini bukan laporan kamu, tidak bisa diperbarui\.", 403\);/);
  assert.match(src, /Akun VIEWER hanya bisa melihat/);
  assert.match(src, /Rekapan Transfer dibuat Admin\/SCM\/GL/);
});
test("DONE CHECK Admin + APPROVE GL mode General, lihat lengkap dulu", () => {
  assert.match(src, /auth\("ADMIN", "SCM"\)/);
  assert.match(src, /Mode General untuk DONE CHECK/);
  assert.match(src, /Mode General untuk APPROVE/);
  assert.match(main, /id="rkCheck" disabled title="Lihat isi form dulu"/);
  assert.match(main, /id="rkApprove" disabled title="Lihat isi form dulu"/);
  assert.match(main, /GL wajib buka dan lihat isi form dulu sebelum APPROVE/);
});
test("download/print terkunci sebelum GL approve, print hanya yang berhak", () => {
  assert.match(src, /Download aktif setelah GL ACC\.", 403/);
  assert.match(src, /Print terkunci sampai GL approve\.", 403/);
  assert.match(src, /if \(!rekBolehLihat\(req\.user, f\)\) return bad\(res, "Form ini bukan laporan kamu\.", 403\);\s*\n\s*if \(!rekSudahApprove\(f\)\) return bad\(res, "Print terkunci/);
  assert.match(main, /Download \/ Print tetap terkunci sampai GL approve/);
});
