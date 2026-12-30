// Tema tahun baru 2027: jadwal WITA, hitung mundur, dan mati sendiri.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const baca = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8"), src = baca("../public/fc-ny27.js");
const m = { exports: {} }; new Function("module", src)(m);
const W = (s) => Date.parse(s + "+08:00"), { fase, sisa } = m.exports;

test("jadwal tema mengikuti jam WITA", () => {
  for (const [t, f] of [["2026-12-30T23:59:59", ""], ["2026-12-31T00:00:59", ""], ["2026-12-31T00:01:00", "menuju"], ["2026-12-31T23:59:59", "menuju"],
    ["2027-01-01T00:00:00", "baru"], ["2027-01-01T23:59:59", "baru"], ["2027-01-02T00:00:00", ""], ["2027-12-31T12:00:00", ""]]) assert.equal(fase(W(t)), f, t);
});
test("hitung mundur ke pergantian tahun", () => {
  assert.equal(sisa(W("2026-12-31T16:22:48")), "07:37:12");
  assert.equal(sisa(W("2026-12-31T23:59:59")), "00:00:01");
  assert.equal(sisa(W("2027-01-01T00:00:05")), "00:00:00");
});
test("file dimuat halaman dan disajikan server", () => {
  assert.match(baca("../public/index.html"), /fc-ny27\.js\?v=/); assert.match(baca("../src/server.js"), /app\.get\("\/fc-ny27\.js"/);
});
test("hover sidebar biru terbaca, aktif tetap merah", () => {
  assert.match(src, /\.sb-it:hover[^{]*\{color:#13235b!important\}/);
  assert.match(src, /\.sb-it\.on:hover[^{]*\{background:#e3141b!important;color:#fff!important\}/);
});
