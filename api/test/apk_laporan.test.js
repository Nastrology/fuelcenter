import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const presisi = read("../src/presisi.js"), patch = read("../../tools/patch_fuelapk912.py");

test("menu Data APK: segment LAPORAN + status + download setelah GL ACC", () => {
  assert.match(patch, /\['laporan','LAPORAN','file-download-outline'\]/);
  assert.match(patch, /Menunggu admin/);
  assert.match(patch, /Menunggu GL/);
  assert.match(patch, /Sudah GL ACC/);
  assert.match(patch, /disabled:!acc/);
  assert.match(patch, /download-token/);
  assert.match(patch, /rekapan-forms/);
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
