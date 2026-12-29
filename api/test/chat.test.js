import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chatKind, canChat, contactLabel, ONLINE_MS, pruneChatMessages, pruneExpiredChatMessages, chatRetentionCutoff, CHAT_FALLBACK_KEY } from "../src/chat.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const admin = { id: "a", nama: "Admin", role: "ADMIN", aktif: true };
const scm = { id: "s", nama: "SCM", role: "SCM", aktif: true };
const gl = { id: "g", nama: "GL", role: "ADMIN", jabatan: "GL FUEL", aktif: true };
const ft = { id: "f", nama: "FT", role: "FUELMAN", aktif: true };
const recv = { id: "r", nama: "Panji", role: "FUELMAN", boleh_terima: true, aktif: true };

test("jenis chat: admin/GL semua, bongkaran admin/GL, teman APK admin", () => {
  assert.equal(chatKind(admin, "web"), "admin");
  assert.equal(chatKind(scm, "web"), "admin");
  assert.equal(chatKind(gl, "apk"), "gl");
  assert.equal(chatKind(recv, "web"), "penerimaan");
  assert.equal(chatKind(recv, "apk"), "penerimaan");
  assert.equal(chatKind(ft, "apk"), "apk");
  assert.equal(chatKind(ft, "web"), "ft");
});

test("izin chat sesuai konsep Joseph", () => {
  // admin/GL bisa semua FT login + penerimaan
  assert.ok(canChat(admin, "admin", ft));
  assert.ok(canChat(admin, "admin", recv));
  assert.ok(canChat(gl, "gl", ft));
  assert.ok(canChat(gl, "gl", recv));
  // bongkaran pilih admin atau GL, bukan FT
  assert.ok(canChat(recv, "penerimaan", admin));
  assert.ok(canChat(recv, "penerimaan", gl));
  assert.ok(!canChat(recv, "penerimaan", ft));
  // teman APK pilih admin saja
  assert.ok(canChat(ft, "apk", admin));
  assert.ok(canChat(ft, "apk", scm));
  assert.ok(!canChat(ft, "apk", gl));
  assert.ok(!canChat(ft, "apk", recv));
  // balasan ke partner lama selalu bisa; diri sendiri / nonaktif tidak
  assert.ok(canChat(ft, "apk", gl, true));
  assert.ok(!canChat(ft, "apk", ft, true));
  assert.ok(!canChat(admin, "admin", { ...ft, aktif: false }, true));
});

test("label kontak", () => {
  assert.equal(contactLabel(admin, null), "Admin");
  assert.equal(contactLabel(gl, null), "GL");
  assert.equal(contactLabel(ft, { ft: "FT2509" }), "FT2509");
  assert.equal(contactLabel(recv, null), "Penerimaan");
});

test("web/APK/fuel-web: icon logo TTD, badge, panel dikecilin/ditutup", () => {
  const web = read("../public/fc-chat.js");
  const idx = read("../public/index.html");
  const server = read("../src/server.js");
  const terima = read("../../tools/fuelweb_terima.js");
  const apk = read("../../tools/fuel_chat_apk.js");
  const patchWeb = read("../../tools/patch_fuelweb.py");
  const patchApk = read("../../tools/patch_fuelapk_chat.py");
  const mig = read("../../db/034_chat_fuelcenter.sql");
  assert.match(web, /qr-logo\.svg/);
  assert.match(web, /fcChatBadge/);
  assert.match(web, /fcChatMini/);
  assert.match(web, /fcChatClose/);
  assert.match(web, /function syncFab\(\)/); // icon web penerimaan tampil dari status login, tidak menunggu poll sukses
  assert.match(web, /body\.md-field #fcChatFab/);
  assert.match(idx, /fc-chat\.js\?v=20261229sgegress/);
  assert.match(server, /app\.use\("\/api\/chat", chatRouter/);
  assert.match(terima, /function fcChat\(/);
  assert.match(apk, /function FCChat\(/);
  assert.match(patchWeb, /patch #28/);
  assert.match(patchApk, /9\.10/);
  assert.match(mig, /CREATE TABLE IF NOT EXISTS chat_messages/);
});

test("anti-flicker: poll chat data sama tidak render ulang, NetInfo debounce", () => {
  const web = read("../public/fc-chat.js");
  const terima = read("../../tools/fuelweb_terima.js");
  const apk = read("../../tools/fuel_chat_apk.js");
  const patchWeb = read("../../tools/patch_fuelweb.py");
  const patchApk = read("../../tools/patch_fuelapk_chat.py");
  for (const src of [web, terima, apk]) assert.match(src, /lastSig|lastRef/);
  assert.match(patchWeb, /patch #29/);
  assert.match(patchWeb, /fcOff=setTimeout/);
  assert.match(patchApk, /fcOff=setTimeout/);
  assert.match(patchApk, /c\.syncing=!!/);
});

test("online kosong vs chat gagal harus beda; jendela online tahan throttle", () => {
  assert.equal(ONLINE_MS, 180_000); // tab background/HP sinyal goyang tidak langsung hilang
  for (const p of ["../public/fc-chat.js", "../../tools/fuelweb_terima.js", "../../tools/fuel_chat_apk.js"]) {
    const src = read(p);
    assert.match(src, /Chat belum jalan: /); // error poll ditampilkan, bukan "Belum ada yang online"
    assert.doesNotMatch(src, /catch\(function ?\(\) ?\{ ?\}\)\.then/); // poll tidak menelan error diam-diam
  }
});

test("chat tanpa migrasi: fallback settings, tidak error 503, riwayat dibatasi", () => {
  const src = read("../src/chat.js");
  assert.equal(CHAT_FALLBACK_KEY, "CHAT_MESSAGES");
  assert.match(src, /FROM settings WHERE key=\$1/); // tabel lama sejak 001
  assert.match(src, /to_regclass\('public\.chat_messages'\)/); // tabel db/034 dipakai bila ada
  assert.doesNotMatch(src, /503|belum dijalankan/); // tidak ada lagi error migrasi
  assert.match(src, /pg_advisory_xact_lock/); // kiriman bersamaan tidak saling timpa
  const list = [
    { id: "1", read_at: "2026-12-25T00:00:00Z" },
    { id: "2", read_at: null },
    { id: "3", read_at: null },
  ];
  assert.deepEqual(pruneChatMessages(list, 2).map((m) => m.id), ["2", "3"]); // yang sudah dibaca dibuang dulu
  assert.deepEqual(pruneChatMessages(list.slice(1), 1).map((m) => m.id), ["3"]);
});

test("chat satu kolom: daftar full -> klik nama -> percakapan full + kembali", () => {
  const web = read("../public/fc-chat.js");
  const terima = read("../../tools/fuelweb_terima.js");
  const apk = read("../../tools/fuel_chat_apk.js");
  const patchWeb = read("../../tools/patch_fuelweb.py");
  const patchApk = read("../../tools/patch_fuelapk_chat.py");
  for (const src of [web, terima, apk]) {
    assert.match(src, /view = "list"|useState\("list"\)|_u\("list"\)/); // awal daftar online full
    assert.match(src, /"chat"/); // klik nama masuk percakapan
    assert.match(src, /←/); // tombol kembali
    assert.doesNotMatch(src, /maxHeight: 150|max-height:38%/); // tidak kebagi dua lagi
    assert.match(src, /✓✓/); // tanda dibaca tetap
  }
  assert.match(web, /fcChatBack/);
  assert.match(patchWeb, /patch #30/); // fuel-web live dua-pane bisa di-update
  assert.match(patchApk, /chat satu kolom/); // bundle APK lama bisa di-update/OTA
});

test("daftar chat hanya yang online, offline tidak tampil, riwayat tidak dihapus", () => {
  const web = read("../public/fc-chat.js");
  const terima = read("../../tools/fuelweb_terima.js");
  const apk = read("../../tools/fuel_chat_apk.js");
  const patchWeb = read("../../tools/patch_fuelweb.py");
  for (const src of [web, terima, apk]) assert.match(src, /filter\(function ?\(c\) ?\{ return c\.online; \}\)/);
  assert.match(patchWeb, /patch #30\/#31/); // fuel-web satu kolom bisa di-refresh juga
});

test("retensi chat: pesan tanggal D tampil sampai 05.00 WITA D+3, lalu dihapus walau belum dibaca", () => {
  const src = read("../src/chat.js");
  assert.match(src, /DELETE FROM chat_messages WHERE created_at < \$1/); // tabel db/034 ikut dibersihkan
  assert.match(src, /chatRetentionCutoff/);
  // Pesan 22 Des 2026 (WITA), belum dibaca: 25 Des 05.00 WITA masih tampil, lewat itu hilang.
  const msg = { id: "x", created_at: "2026-12-22T01:00:00.000Z", read_at: null }; // 22 Des 09.00 WITA
  const fiveD3 = Date.parse("2026-12-24T21:00:00.000Z"); // 25 Des 05.00 WITA
  assert.equal(pruneExpiredChatMessages([msg], fiveD3).length, 1);
  assert.equal(pruneExpiredChatMessages([msg], fiveD3 + 1).length, 0);
  // Bukan 72 jam dari jam kirim: pesan 22 Des 23.00 WITA tetap hilang 25 Des lewat 05.00.
  const late = { id: "y", created_at: "2026-12-22T15:00:00.000Z", read_at: null };
  assert.equal(pruneExpiredChatMessages([late], fiveD3 + 60_000).length, 0);
  // Pesan 23 Des masih tampil 25 Des pagi; batasnya 26 Des 05.00 WITA.
  const newer = { id: "z", created_at: "2026-12-23T01:00:00.000Z", read_at: null };
  assert.equal(pruneExpiredChatMessages([newer], fiveD3 + 60_000).length, 1);
  assert.equal(new Date(chatRetentionCutoff(fiveD3)).toISOString(), "2026-12-21T16:00:00.000Z"); // awal 22 Des WITA
  assert.equal(new Date(chatRetentionCutoff(fiveD3 + 1)).toISOString(), "2026-12-22T16:00:00.000Z"); // awal 23 Des WITA
});
