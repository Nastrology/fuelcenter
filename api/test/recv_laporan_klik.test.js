// Klik Laporan penerima tidak boleh mati diam-diam (29 Des 2026).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const recv = fs.readFileSync(new URL("../public/fc-recv.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("tombol Laporan dashboard tangki + general pakai lapRcvOpen ber-toast", () => {
  assert.match(app, /\$\('#tgLaporan'\); if\(lp\) lp\.onclick=lapRcvOpen;/);
  assert.match(app, /\$\('#dsLapRcv'\)\.onclick=lapRcvOpen;/);
  assert.match(app, /function lapRcvOpen\(\)\{[\s\S]*?typeof FCrcvLaporan!=='function'[\s\S]*?toast\(/);
  assert.match(app, /try\{ FCrcvLaporan\(\); \}catch\(e\)\{ fail\(e\); \}/);
});

test("error buat laporan tidak mengunci Download/Bagikan selamanya", () => {
  assert.match(recv, /Laporan tidak bisa dibuat:[\s\S]*?sibuk\(false\);/);
  assert.match(recv, /Gambar laporan gagal dibuat\.<\/div>'; sibuk\(false\);/);
  assert.match(recv, /if \(!blob\) \{ toast\('Laporan belum jadi\./);
});

test("cache fix laporan klik 20261229so", () => {
  assert.match(html, /main\.js\?v=20261229so/);
  assert.match(html, /fc-recv\.js\?v=20261229so/);
});
