// FuelCenter OTA bundle loader — embedded into the FUEL APK bundle (9.9+) by
// tools/patch_fuelapk_ota.py. After this loader is in the installed APK, a JS-only
// update no longer needs a reinstall: publish a new bundle (tools/publish_fuelbundle.py),
// phones download it from /app/bundle.json, tap RELOAD, and the new bundle runs.
// On the next cold start the stored bundle is applied automatically (brief reload).
// A bundle that fails to apply is cleared and the embedded bundle keeps running.
// Native changes (new native module/permission) still need a new APK via /app/version.json.
;(function () {
  try {
    var g = typeof globalThis !== 'undefined' ? globalThis : this;
    if (g.__fcOtaInstalled) return; // the embedded loader stays the single owner for this process
    g.__fcOtaInstalled = true;
    var RN = __r(1); // react-native module in the field-app bundle (same id the update checker uses)
    var EMBEDDED = '__FC_EMBEDDED_VERSION__';
    var BASE = 'https://fuelppabib.web.id';
    g.__fcBundleVersion = g.__fcBundleVersion || EMBEDDED;

    var NM = RN.NativeModules || {};
    var store = NM.PlatformLocalStorage || NM.RNC_AsyncSQLiteDBStorage || NM.RNCAsyncStorage || null;
    if (!store && RN.TurboModuleRegistry && RN.TurboModuleRegistry.get) {
      try { store = RN.TurboModuleRegistry.get('AsyncSQLiteDBStorage') || RN.TurboModuleRegistry.get('AsyncLocalStorage'); } catch (e) {}
    }
    if (!store) store = NM.AsyncSQLiteDBStorage || NM.AsyncLocalStorage || null;
    if (!store || !store.multiGet || !store.multiSet) return;

    var META = 'fc_ota_meta', ATTEMPT = 'fc_ota_attempt', OK = 'fc_ota_ok', BAD = 'fc_ota_bad', CHUNK = 200000;
    function newer(a, b) {
      a = String(a).split('.').map(Number); b = String(b).split('.').map(Number);
      for (var i = 0; i < Math.max(a.length, b.length); i++) {
        var x = a[i] || 0, y = b[i] || 0;
        if (x !== y) return x > y;
      }
      return false;
    }
    function fnv(s) {
      var h = 0x811c9dc5;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
      return ('0000000' + h.toString(16)).slice(-8);
    }
    function validBundle(code, meta) {
      return typeof code === 'string' && code.length === meta.size && fnv(code) === meta.fnv &&
        code.indexOf('__BUNDLE_START_TIME__') >= 0 && code.indexOf("registerComponent('fuel'") >= 0;
    }
    function mget(keys) {
      return new Promise(function (res) {
        try { store.multiGet(keys, function (err, rows) { var o = {}; (rows || []).forEach(function (r) { o[r[0]] = r[1]; }); res(o); }); }
        catch (e) { res({}); }
      });
    }
    function mset(pairs) {
      return new Promise(function (res) { try { store.multiSet(pairs, function () { res(); }); } catch (e) { res(); } });
    }
    function mdel(keys) {
      return new Promise(function (res) { try { store.multiRemove(keys, function () { res(); }); } catch (e) { res(); } });
    }
    function chunkKeys(n) { var k = []; for (var i = 0; i < n; i++) k.push('fc_ota_c' + i); return k; }
    function clearStored(meta) {
      var keys = [META, ATTEMPT];
      if (meta && meta.chunks) keys = keys.concat(chunkKeys(meta.chunks));
      return mdel(keys);
    }
    function readStored() {
      return mget([META, ATTEMPT, OK, BAD]).then(function (o) {
        var meta = null;
        try { meta = o[META] ? JSON.parse(o[META]) : null; } catch (e) {}
        if (!meta || !/^\d+(\.\d+){1,3}$/.test(String(meta.version || '')) || !meta.chunks) {
          return { meta: null, code: null, attempt: o[ATTEMPT] || '', ok: o[OK] || '', bad: o[BAD] || '' };
        }
        return mget(chunkKeys(meta.chunks)).then(function (parts) {
          var code = '';
          for (var i = 0; i < meta.chunks; i++) code += parts['fc_ota_c' + i] || '';
          if (!validBundle(code, meta)) return clearStored(meta).then(function () {
            return { meta: null, code: null, attempt: o[ATTEMPT] || '', ok: o[OK] || '', bad: o[BAD] || '' };
          });
          return { meta: meta, code: code, attempt: o[ATTEMPT] || '', ok: o[OK] || '', bad: o[BAD] || '' };
        });
      });
    }
    function applyBundle(meta, code) {
      return mset([[ATTEMPT, meta.version]]).then(function () {
        try {
          (0, eval)(code); // new bundle registers the 'fuel' component again (its own loader skips: already installed)
          g.__fcBundleVersion = meta.version;
          RN.AppRegistry.runApplication('fuel', { rootTag: 1, initialProps: {} });
        } catch (e) {
          return clearStored(meta).then(function () { return mset([[BAD, meta.version]]); }).then(function () {
            try { RN.Alert.alert('Update gagal dimuat', 'Aplikasi tetap memakai versi ' + EMBEDDED + '. Data di HP tidak hilang.'); } catch (e2) {}
            return false;
          });
        }
        return mset([[OK, meta.version]]).then(function () { return mdel([ATTEMPT]); }).then(function () { return true; });
      });
    }
    var lastCheck = 0, checking = false;
    function checkRemote() {
      var now = Date.now();
      if (checking || now - lastCheck < 9e5) return Promise.resolve(false);
      checking = true; lastCheck = now;
      return fetch(BASE + '/app/bundle.json?t=' + now, { headers: { 'cache-control': 'no-cache' } })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || !/^\d+(\.\d+){1,3}$/.test(String(j.bundleVersion || '')) ||
              !/^https:\/\/fuelppabib\.web\.id\/app\/bundle\/fuel-bundle-v[\d.]+-[a-z0-9]{4,32}\.js$/.test(String(j.url || '')) ||
              !newer(j.bundleVersion, g.__fcBundleVersion) ||
              (j.minAppVersion && newer(j.minAppVersion, EMBEDDED))) return false;
          return readStored().then(function (st) {
            if (st.bad === j.bundleVersion) return false;
            if (st.meta && !newer(j.bundleVersion, st.meta.version)) return false;
            return fetch(j.url, { headers: { 'cache-control': 'no-cache' } })
              .then(function (r) { return r.text(); })
              .then(function (code) {
                var meta = { version: j.bundleVersion, size: j.size, fnv: j.fnv, chunks: Math.ceil(code.length / CHUNK) };
                if (!validBundle(code, meta)) return false;
                var pairs = [[META, JSON.stringify(meta)]];
                for (var i = 0; i < meta.chunks; i++) pairs.push(['fc_ota_c' + i, code.slice(i * CHUNK, (i + 1) * CHUNK)]);
                return mset(pairs).then(function () {
                  RN.Alert.alert('WAJIB UPDATE',
                    'Versi ' + j.bundleVersion + ' (sekarang ' + g.__fcBundleVersion + '). Versi lama tidak dipakai lagi.' +
                    (j.notes ? '\n' + String(j.notes).slice(0, 500) : '') +
                    '\n\nKetuk RELOAD untuk memakai versi baru. Tidak perlu install ulang, data di HP tidak hilang.',
                    [{ text: 'RELOAD', onPress: function () { applyBundle(meta, code); } }],
                    { cancelable: false });
                  return true;
                });
              });
          });
        })
        .catch(function () { lastCheck = 0; return false; })
        .then(function (v) { checking = false; return v; });
    }
    function startup() {
      return readStored().then(function (st) {
        if (st.meta && st.code && newer(st.meta.version, EMBEDDED)) {
          if (st.attempt === st.meta.version && st.ok !== st.meta.version) {
            // previous apply never finished (crash): roll back to the embedded bundle, do not retry this version
            return clearStored(st.meta).then(function () { return mset([[BAD, st.meta.version]]); })
              .then(function () { return checkRemote(); });
          }
          return applyBundle(st.meta, st.code).then(function () { return checkRemote(); });
        }
        return checkRemote();
      }).catch(function () {});
    }
    g.__fcOta = { checkRemote: checkRemote, startup: startup, applyBundle: applyBundle, readStored: readStored, fnv: fnv, newer: newer };
    setTimeout(startup, 1500);
    if (RN.AppState && RN.AppState.addEventListener) {
      RN.AppState.addEventListener('change', function (st) { if (st === 'active') checkRemote(); });
    }
  } catch (e) {}
})();
