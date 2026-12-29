import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { KEL_ITEMS, KEL_FT, kelWeekStart, kelCleanItems, kelSelisih } from "../src/kelengkapan.js";

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");

test("11 item standar keputusan Joseph, 25 FT, FS tidak ikut", () => {
  assert.equal(KEL_ITEMS.length, 11);
  const std = Object.fromEntries(KEL_ITEMS.map((x) => [x.kode, x.std]));
  assert.equal(std.APAR, 1); assert.equal(std.SHACKLE, 1);
  assert.equal(std.WHEEL_CHOKE, 4); assert.equal(std.SAFETY_CONE, 2); assert.equal(std.SAFETY_VEST, 2);
  assert.equal(KEL_FT.length, 25);
  assert.ok(!KEL_FT.some((k) => /^FS1[0-5]$/.test(k)));
});

test("inspeksi seminggu sekali: minggu mulai Senin", () => {
  assert.equal(kelWeekStart("2026-12-26"), "2026-12-21"); // Sabtu -> Senin
  assert.equal(kelWeekStart("2026-12-21"), "2026-12-21");
  assert.equal(kelWeekStart("2026-12-27"), "2026-12-21"); // Minggu masih minggu sama
});

test("item inspeksi hilang/rusak dan qty workshop dibersihkan", () => {
  const insp = kelCleanItems([{ kode: "APAR", status: "HILANG", qty: 0 }], "INSPEKSI");
  assert.equal(insp.find((x) => x.kode === "APAR").qty, 1);
  assert.equal(insp.find((x) => x.kode === "WHEEL_CHOKE").status, "ADA");
  const ws = kelCleanItems([{ kode: "WHEEL_CHOKE", qty: 3 }], "MASUK_WORKSHOP");
  assert.equal(ws.find((x) => x.kode === "WHEEL_CHOKE").status, "KURANG");
});

test("keluar workshop dibandingin masuk, beda qty kedeteksi", () => {
  const masuk = kelCleanItems([], "MASUK_WORKSHOP");
  const keluar = kelCleanItems([{ kode: "SAFETY_CONE", qty: 1 }, { kode: "APAR", qty: 0 }], "KELUAR_WORKSHOP");
  const beda = kelSelisih(masuk, keluar);
  assert.deepEqual(beda.map((x) => [x.kode, x.beda]), [["APAR", -1], ["SAFETY_CONE", -1]]);
});

test("tabel otomatis + fallback settings, Nanas deploy biasa saja", () => {
  const src = read("../src/kelengkapan.js");
  assert.match(src, /CREATE TABLE IF NOT EXISTS kelengkapan_ft_forms/);
  assert.match(src, /KELENGKAPAN_FT_FORMS/);
  assert.match(src, /ensureOperatorRole/);
  assert.match(src, /ALTER TABLE users ADD CONSTRAINT users_role_check/);
});

test("OPERATOR dibatasi server, login langsung form, menu Kelengkapan FT", () => {
  const server = read("../src/server.js"), main = read("../public/js/main.js"), html = read("../public/index.html");
  assert.match(server, /Akun OPERATOR hanya untuk Kelengkapan FT/);
  assert.match(server, /\/api\/kelengkapan/);
  assert.match(main, /OPERATOR'\)\{ goPage\('fu-kelengkapan'\)/);
  assert.match(html, /data-p="fu-kelengkapan"/);
  assert.match(html, /fc-kelengkapan\.js\?v=20261229sp/);
});

test("inspeksi tanpa approval, workshop DONE CHECK pilih GL lalu APPROVE, print terkunci", () => {
  const src = read("../src/kelengkapan.js"), page = read("../public/fc-kelengkapan.js"), main = read("../public/js/main.js");
  assert.match(src, /Inspeksi mingguan cuma rekap, tidak perlu DONE CHECK/);
  assert.match(src, /Pilih GL dulu sebelum DONE CHECK/);
  assert.match(src, /Print terkunci sampai GL approve/);
  assert.match(page, /Monitor Mingguan/); assert.match(page, /Kebutuhan RKB/);
  assert.match(page, /Buat RKB/); assert.match(page, /Export Rekap/);
  assert.match(main, /jenis:'Kelengkapan FT'/);
});
