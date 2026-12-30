import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const loader = read("../../tools/fuel_ota_loader.js").replace("__FC_EMBEDDED_VERSION__", "9.9");
const server = read("../src/server.js");
const fuelweb = read("../../tools/patch_fuelweb.py");

test("server menyajikan manifest + file bundle OTA", () => {
  assert.match(server, /app\.get\("\/app\/bundle\.json"/);
  assert.match(server, /app\.get\("\/app\/bundle\/:name"/);
  assert.match(server, /BUNDLE_NAME/);
});

// simulate the loader in a vm: mock react-native (__r(1)), AsyncStorage native module, fetch
function harness({ stored = {}, manifest = null, bundleCode = "" } = {}) {
  const data = { ...stored };
  const alerts = [], runs = [];
  const store = {
    multiGet(keys, cb) { cb(null, keys.map((k) => [k, k in data ? data[k] : null])); },
    multiSet(pairs, cb) { pairs.forEach(([k, v]) => { data[k] = v; }); cb(null); },
    multiRemove(keys, cb) { keys.forEach((k) => delete data[k]); cb(null); },
  };
  const RN = {
    NativeModules: { RNCAsyncStorage: store },
    Alert: { alert: (t, m, btns, opts) => alerts.push({ t, m, btns, opts }) },
    AppRegistry: { runApplication: (k, o) => runs.push([k, o]) },
    AppState: { addEventListener() {} },
  };
  const ctx = vm.createContext({
    console, setTimeout: () => 0, Promise, Date, JSON, Math,
    __r: () => RN,
    fetch: (url) => Promise.resolve(String(url).includes("bundle.json")
      ? { json: () => Promise.resolve(manifest) }
      : { text: () => Promise.resolve(bundleCode) }),
  });
  ctx.globalThis = ctx;
  vm.runInContext(loader, ctx);
  return { ctx, data, alerts, runs };
}
const fakeBundle = (ver) =>
  `var __BUNDLE_START_TIME__=Date.now();globalThis.__fcBundleVersion='${ver}';` +
  `/* registerComponent('fuel' */ APP_VERSION='${ver}'`;

test("bundle baru diunduh, divalidasi, RELOAD menerapkan tanpa install ulang", async () => {
  const code = fakeBundle("9.9.1");
  const probe = harness();
  const manifest = { bundleVersion: "9.9.1", minAppVersion: "9.9",
    url: "https://fuelppabib.web.id/app/bundle/fuel-bundle-v9.9.1-abcd1234.js",
    size: code.length, fnv: probe.ctx.__fcOta.fnv(code), notes: "tes" };
  const h = harness({ manifest, bundleCode: code });
  assert.equal(await h.ctx.__fcOta.checkRemote(), true);
  assert.equal(h.alerts.length, 1);
  assert.match(h.alerts[0].m, /Tidak perlu install ulang/);
  assert.equal(h.alerts[0].t, "WAJIB UPDATE");
  assert.equal(h.alerts[0].btns.map((b) => b.text).join(","), "RELOAD"); // kunci total: tanpa Nanti
  assert.equal(h.alerts[0].opts.cancelable, false);
  const reload = h.alerts[0].btns.find((b) => b.text === "RELOAD");
  await reload.onPress();
  // applyBundle is async through storage; give microtasks a turn
  await new Promise((r) => setImmediate(r));
  assert.equal(h.ctx.__fcBundleVersion, "9.9.1");
  assert.equal(JSON.stringify(h.runs), JSON.stringify([["fuel", { rootTag: 1, initialProps: {} }]]));
  assert.equal(h.data.fc_ota_ok, "9.9.1");
});

test("bundle rusak (fnv beda) tidak disimpan, tidak ditawarkan", async () => {
  const code = fakeBundle("9.9.1");
  const manifest = { bundleVersion: "9.9.1", minAppVersion: "9.9",
    url: "https://fuelppabib.web.id/app/bundle/fuel-bundle-v9.9.1-abcd1234.js",
    size: code.length, fnv: "deadbeef", notes: "" };
  const h = harness({ manifest, bundleCode: code });
  assert.equal(await h.ctx.__fcOta.checkRemote(), false);
  assert.equal(h.alerts.length, 0);
  assert.equal(h.data.fc_ota_meta, undefined);
});

test("cold start: bundle tersimpan lebih baru otomatis diterapkan (reload)", async () => {
  const code = fakeBundle("9.9.2");
  const probe = harness();
  const meta = { version: "9.9.2", size: code.length, fnv: probe.ctx.__fcOta.fnv(code), chunks: 1 };
  const h = harness({ stored: { fc_ota_meta: JSON.stringify(meta), fc_ota_c0: code } });
  await h.ctx.__fcOta.startup();
  assert.equal(h.ctx.__fcBundleVersion, "9.9.2");
  assert.equal(h.runs.length, 1);
});

test("apply sebelumnya crash: rollback ke bundle bawaan, versi itu tidak dicoba lagi", async () => {
  const code = fakeBundle("9.9.3");
  const probe = harness();
  const meta = { version: "9.9.3", size: code.length, fnv: probe.ctx.__fcOta.fnv(code), chunks: 1 };
  const h = harness({ stored: { fc_ota_meta: JSON.stringify(meta), fc_ota_c0: code, fc_ota_attempt: "9.9.3" } });
  await h.ctx.__fcOta.startup();
  assert.equal(h.ctx.__fcBundleVersion, "9.9");
  assert.equal(h.runs.length, 0);
  assert.equal(h.data.fc_ota_meta, undefined);
  assert.equal(h.data.fc_ota_bad, "9.9.3");
});

test("fuel-web ikut 9.9: patch #27 dari build live 6eadfcc997d4, reload otomatis", () => {
  assert.match(fuelweb, /V6EAD/);
  assert.match(fuelweb, /6eadfcc997d4/);
  assert.match(fuelweb, /BUAT FORM/);
  assert.match(fuelweb, /soundingClosing/);
  assert.match(fuelweb, /Kn="9\.9"/);
});
