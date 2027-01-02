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
  assert.match(server, /if \(stored\) return res\.json\(apkManifestFor\(req, stored\)\);/);
  assert.match(server, /belum ada rilis/);
});

test("banner WAJIB UPDATE APK di web dihilangkan", () => {
  assert.doesNotMatch(main, /fcApkUpdateBanner/);
  assert.doesNotMatch(main, /WAJIB UPDATE APK FUEL/);
  assert.doesNotMatch(main, /fcApkUpd/);
});

test("force update: host unduh per kohort, 9.4.4 nastrology, sisanya fuelppabib", () => {
  assert.match(server, /apkManifestFor/);
  assert.match(server, /host\.includes\("nastrology\.my\.id"\) \? "dl\.nastrology\.my\.id" : "dl\.fuelppabib\.web\.id"/);
  assert.match(server, /version: minV, apkVersion: m\.version, force: true, minVersion: minV/);
  assert.match(server, /WAJIB UPDATE/);
});
