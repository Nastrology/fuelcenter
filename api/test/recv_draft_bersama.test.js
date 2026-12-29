// Draft penerimaan bersama antar akun receiving (2026-12-26): draft Yogi harus muncul dan bisa
// dilanjutkan/diselesaikan Alfan saat login berikutnya, tanpa mengubah tampilan akun penerimaan lain.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { bolehUbahDraft } from "../src/recv_draft.js";

const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const draftYogi = { created_by: "yogi" };
const alfan = { id: "alfan", role: "FUELMAN", mode: "RECEIVING", boleh_terima: true };

test("draft bersama: penerima lain boleh ubah/hapus/foto/final, akun tanpa hak tetap ditolak", () => {
  assert.equal(bolehUbahDraft(alfan, draftYogi), true);
  assert.equal(bolehUbahDraft({ ...alfan, boleh_terima: false }, draftYogi), false);
  assert.equal(bolehUbahDraft({ ...alfan, mode: "TRANSFER" }, draftYogi), false);
  assert.equal(bolehUbahDraft({ id: "v", role: "VIEWER", mode: "GENERAL" }, draftYogi), false);
  assert.equal(bolehUbahDraft({ id: "a", role: "ADMIN", mode: "GENERAL" }, draftYogi), true);
  assert.equal(bolehUbahDraft(alfan, null), false);
});

test("draft bersama: daftar server tidak difilter pemilik dan tombol Hapus tampil untuk draft bersama", () => {
  const api = src("src/recv_draft.js");
  assert.match(api, /ORDER BY d\.updated_at DESC LIMIT 200/);
  assert.doesNotMatch(api, /WHERE d\.created_by/);
  const recv = src("public/fc-recv.js");
  assert.match(recv, /draft bersama antar akun receiving/);
  assert.match(recv, /data-drd=/);
  assert.doesNotMatch(recv, /x\.milik_saya \|\| FCdraftStaff/);
});

test("cache draft bersama 20261229su", () => {
  assert.match(src("public/index.html"), /fc-recv\.js\?v=20261229su/);
  assert.match(src("public/index.html"), /main\.js\?v=20261229su/);
});
