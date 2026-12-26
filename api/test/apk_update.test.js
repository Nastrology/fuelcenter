import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const server = read("../src/server.js");
const main = read("../public/js/main.js");

test("manifest 9.11 hanya diumumkan kalau file APK bisa diunduh", () => {
  assert.match(server, /version: "9\.11"/);
  assert.match(server, /dl\.fuelppabib\.web\.id\/fuel-web\/fuel-v9\.11-fuelcenter\.apk/);
  assert.match(server, /method: "HEAD"/);
  assert.match(server, /apkNewer\(APK_911\.version, stored\.version/);
  // manifest tersimpan yang lebih baru tetap menang, dan 404 lama tetap ada
  assert.match(server, /if \(stored\) return res\.json\(stored\)/);
  assert.match(server, /belum ada rilis/);
});

test("banner update hanya mode GENERAL, penerima tidak disentuh", () => {
  assert.match(main, /function fcApkUpdateBanner\(\)/);
  assert.match(main, /if\(S\.mode!=='GENERAL'\|\|document\.getElementById\('fcApkUpd'\)\) return;/);
  assert.match(main, /j\.version!=='9\.11'/);
});
