import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
const main = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");

// Alur Form Refueling: Fuelman buat per FT+shift, flow/sounding awal carry
// sebelumnya, penerimaan otomatis, sounding akhir fuelman, Admin lihat lengkap
// DONE CHECK = tahap terakhir (tanpa approval GL), download/print aktif
// setelah DONE CHECK, QR TTD Fuelman + Admin Fuel.
// Rekapan Transfer tetap DONE CHECK Admin + APPROVE GL.
test("sounding akhir cm jadi liter tera server, wajib sebelum DONE CHECK", () => {
  assert.match(src, /import \{ teraQty \} from "\.\/tera\.js";/);
  assert.match(src, /const q = await teraQty\(pool, ft, sndCm, null\)/);
  assert.match(src, /di luar tabel tera FT/);
  assert.match(src, /sounding akhir FT belum diisi fuelman/);
  assert.match(main, /Sounding akhir \(cm, wajib\)/);
  assert.match(main, /Isi sounding akhir FT dulu/);
});
test("update form menunggu hanya pembuat/pendamping/operator/Admin/SCM", () => {
  assert.match(src, /if \(!rekBolehLihat\(req\.user, f\)\)\s*\n\s*return bad\(res, "Form ini bukan laporan kamu, tidak bisa diperbarui\.", 403\);/);
  assert.match(src, /Akun VIEWER hanya bisa melihat/);
  assert.match(src, /Rekapan Transfer dibuat Admin\/SCM\/GL/);
  assert.match(src, /isTrfRek\(f\) && isGlUser\(u\) && namaCocok\(f\.gl, u\.nama\)/);
});
test("DONE CHECK Admin tahap terakhir Form Refueling, APPROVE GL hanya Rekapan Transfer", () => {
  assert.match(src, /auth\("ADMIN", "SCM"\)/);
  assert.match(src, /Mode General untuk DONE CHECK/);
  assert.match(src, /Mode General untuk APPROVE/);
  assert.match(src, /if \(isTrfRek\(f\) && !glPilih\) return bad\(res, "Pilih GL dulu sebelum DONE CHECK\."\)/);
  assert.match(src, /if \(!isTrfRek\(f\)\) return bad\(res, "Form Refueling tidak pakai approval GL\. DONE CHECK Admin Fuel adalah tahap terakhir\.", 403\)/);
  assert.match(main, /id="rkCheck" disabled title="Lihat isi form dulu"/);
  assert.doesNotMatch(main.slice(main.indexOf("function rekapanDetail"), main.indexOf("function pgRekapan")), /rkApprove|rkGlPick/);
  assert.match(main, /id="trApprove"/);
});
test("download/print aktif setelah DONE CHECK, print hanya yang berhak, Transfer tetap GL", () => {
  assert.match(src, /const rekSiapPrint = \(f\) => isTrfRek\(f\) \? rekSudahApprove\(f\)/);
  assert.match(src, /Download aktif setelah DONE CHECK Admin Fuel\.", 403/);
  assert.match(src, /Print aktif setelah DONE CHECK Admin Fuel\.", 403/);
  assert.match(src, /Print terkunci sampai GL approve\." :/);
  assert.match(src, /if \(!rekBolehLihat\(req\.user, f\)\) return bad\(res, "Form ini bukan laporan kamu\.", 403\);\s*\n\s*if \(!rekSiapPrint\(f\)\) return bad\(res, isTrfRek\(f\)/);
  assert.match(main, /Download \/ Print aktif setelah DONE CHECK Admin Fuel/);
});
