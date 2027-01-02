/* FuelCenter web adapter: replaces google.script.run with fetch('/rpc/<fn>') and adds the "change password" step
 * that the old Apps Script page never had (new accounts must replace their one-time password before using the app). */
(function () {
  /* RPC baca murni (GET di api/src/rpc.js + POST hitung-saja apiBaData/apiBaUnitsCheck/apiTransactionsExportUnits).
   * Selain daftar ini dianggap tulis: cache baca 120 detik (runC di main.js) dibersihkan sesudahnya, jadi RPC tulis
   * baru (apiGrSapSave, apiRekapan*, apiRkbSave, apiUserCreate, ...) tidak pernah meninggalkan data basi.
   * RPC baca baru yang lupa didaftarkan di sini hanya kehilangan cache, tidak salah data. */
  var FC_READ = {};
  ('apiCheck apiTransferPrep apiFuelInit apiFuelList apiFuelTera apiGrSapList apiTrfSapList apiMonitoringPo apiMonitoringPoDetail ' +
   'apiJalurLast apiGlList apiUnitList apiFuelDaily apiFuelClosing apiFuelStock apiFuelMonthly apiFuelFtRange apiFuelFlowRange ' +
   'apiBelumTerdaftar apiSlaMeta apiSlaRange apiSlaUnit apiSlaUnitTx apiDailyMirror apiRefuelingTransactions apiBelumTerkirimList apiCuaca apiSaranaInit apiSaranaUnit apiSaranaBelum apiSaranaTarikStatus apiStockBibInit apiRecvDash apiTangkiDash apiRecvRingkas ' +
   'apiRecvDraftList apiRecvSap apiRecvApprovalList apiClosingInfo apiMonthData apiRekapanFt apiRekapanForms apiRekapanTransfer apiTransactions apiTransactionsExport ' +
   'apiTransactionsExportUnits apiMaster apiRecommend apiUploadConfig apiDashboard apiLaporanFuel apiSimulasi apiRkb apiRkbEmail ' +
   'apiBast apiBastFeedback apiSettingGet apiSettingOverview apiUsersList apiSettingSyncGet apiBaUnits apiBaUnitsCheck apiBaData apiBaDocs')
    .split(' ').forEach(function (f) { FC_READ[f] = 1; });
  function postOnce(fn, args) {
    return fetch('/rpc/' + encodeURIComponent(fn), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ args: args }) })
      .then(function (r) { return r.json(); });
  }
  function post(fn, args) {
    // RPC baca dicoba ulang bila koneksi putus sesaat (mis. api restart saat deploy):
    // kolom Validasi SAP tidak langsung ditandai tidak terhubung. RPC tulis tidak
    // diulang agar simpan/upload tidak dobel.
    var tries = FC_READ[fn] ? 3 : 1;
    var attempt = function (n) {
      return postOnce(fn, args).catch(function () {
        if (n >= tries) return { ok: false, error: 'Tidak dapat terhubung ke server.' };
        return new Promise(function (res) { setTimeout(res, n * 500); }).then(function () { return attempt(n + 1); });
      });
    };
    return attempt(1);
  }
  function h(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var BOX = 'background:#fff;color:#0f172a;border-radius:14px;padding:22px;max-width:360px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.3)';
  var OUT_BTN = '<button type="button" data-fc-out style="flex:1;padding:11px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;cursor:pointer">Keluar</button>';
  function overlay() {
    var ov = document.createElement('div'); ov.className = 'fc-ov';
    ov.setAttribute('style', 'position:fixed;inset:0;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;z-index:99999;padding:16px;font-family:inherit');
    return ov;
  }
  /* "Keluar" on a blocking overlay: end the session and go back to the login screen */
  function bindOut(ov) {
    var b = ov.querySelector('[data-fc-out]'); if (!b) return;
    b.onclick = function () { ov.remove(); try { logout(false); } catch (e) {} };
  }
  var FC = window.FCRPC = {
    call: function (fn) {
      var args = [].slice.call(arguments, 1);
      return post(fn, args).then(function (j) {
        if (!j.ok) {
          var m = j.error || 'Gagal';
          if (m.indexOf('SESSION_EXPIRED') >= 0) { try { logout(true); } catch (e) {} throw new Error('Sesi habis, silakan login lagi.'); }
          throw new Error(m);
        }
        try { if (!FC_READ[fn] && typeof rcClear === 'function') rcClear(); } catch (e) {}
        return j.result;
      });
    },
    /* run `cont` once the session is usable; if the account still has its one-time password, force a change first */
    gate: function (user, cont) {
      var next = function () { FC.pickFt(user, cont, false); };      // after the password step: Transfer-mode logins choose their FT
      if (!user || !user.wajib_ganti_password) { next(); return; }
      var ov = overlay();
      ov.innerHTML = '<form style="' + BOX + '">' +
        '<h3 style="margin:0 0 6px;font-size:18px">Ganti password</h3>' +
        '<p style="margin:0 0 14px;font-size:13px;color:#475569">Ganti password awal dulu (min. 8 karakter, tidak sama dengan NRP).</p>' +
        '<input id="cpOld" type="password" placeholder="Password saat ini" autocomplete="current-password" style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:10px;border:1px solid #cbd5e1;border-radius:8px">' +
        '<input id="cpNew" type="password" placeholder="Password baru" autocomplete="new-password" style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:10px;border:1px solid #cbd5e1;border-radius:8px">' +
        '<input id="cpNew2" type="password" placeholder="Ulangi password baru" autocomplete="new-password" style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:10px;border:1px solid #cbd5e1;border-radius:8px">' +
        '<div id="cpErr" style="color:#b91c1c;font-size:13px;min-height:18px;margin-bottom:8px"></div>' +
        '<div style="display:flex;gap:8px">' + OUT_BTN + '<button type="submit" style="flex:2;padding:11px;border:0;border-radius:8px;background:#1d5bd8;color:#fff;font-weight:600;cursor:pointer">Simpan</button></div></form>';
      document.body.appendChild(ov); bindOut(ov);
      var f = ov.querySelector('form'), err = ov.querySelector('#cpErr');
      f.onsubmit = function (e) {
        e.preventDefault(); err.textContent = '';
        var o = ov.querySelector('#cpOld').value.trim(), n = ov.querySelector('#cpNew').value.trim(), n2 = ov.querySelector('#cpNew2').value.trim();
        if (n !== n2) { err.textContent = 'Password baru dan ulangannya tidak sama.'; return; }
        FC.call('apiChangePassword', window.S && S.token, o, n).then(function (r) {
          // the server revokes every older token of this account and hands back a new one for this session
          if (r && r.token && window.S) { S.token = r.token; if (S.user) S.user.token = r.token; try { store('tok', r.token); } catch (x) {} }
          // prove the new session really works before entering; a dead token here used to look like "password saved but cannot enter"
          return FC.call('apiCheck', window.S && S.token).then(function () {
            ov.remove(); user.wajib_ganti_password = false; next();
          });
        })
          .catch(function (x) { err.textContent = x.message; });
      };
    },
    /* Transfer mode: the FT is picked once after login (like the field app's login) and travels in the session token */
    pickFt: function (user, cont, force) {
      if (!user || user.mode !== 'TRANSFER' || (user.ft && !force)) { cont(); return; }
      FC.call('apiFuelInit', window.S && S.token).then(function (init) {
        var fts = (init.storages || []).filter(function (s) { return s.jenis !== 'MAINTANK' && s.aktif; }).map(function (s) { return s.kode; });
        var last = ''; try { last = localStorage.getItem('fc_ft_' + user.nrp) || ''; } catch (e) {}
        var pre = user.ft || (fts.indexOf(last) >= 0 ? last : '');
        var ov = overlay();
        ov.innerHTML = '<form style="' + BOX + '">' +
          '<h3 style="margin:0 0 6px;font-size:18px">Pilih Fuel Truck</h3><p style="margin:0 0 14px;font-size:13px;color:#475569">Transfer tercatat untuk FT ini. Ganti FT lewat pojok kanan atas.</p>' +
          '<select id="pfFt" style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:11px;border:1px solid #cbd5e1;border-radius:8px;font-size:16px"><option value="">— pilih FT —</option>' +
          fts.map(function (k) { return '<option value="' + h(k) + '"' + (k === pre ? ' selected' : '') + '>' + h(k) + '</option>'; }).join('') + '</select>' +
          '<div id="pfErr" style="color:#b91c1c;font-size:13px;min-height:18px;margin-bottom:8px"></div>' +
          '<div style="display:flex;gap:8px">' + (force ? '<button type="button" id="pfCancel" style="flex:1;padding:11px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;cursor:pointer">Batal</button>' : OUT_BTN) +
          '<button type="submit" style="flex:2;padding:11px;border:0;border-radius:8px;background:#1d5bd8;color:#fff;font-weight:600;cursor:pointer">Lanjut</button></div></form>';
        document.body.appendChild(ov); bindOut(ov);
        var err = ov.querySelector('#pfErr');
        if (force) ov.querySelector('#pfCancel').onclick = function () { ov.remove(); };
        ov.querySelector('form').onsubmit = function (e) {
          e.preventDefault(); err.textContent = '';
          var ft = ov.querySelector('#pfFt').value; if (!ft) { err.textContent = 'Pilih FT dulu.'; return; }
          FC.call('apiSetFt', window.S && S.token, ft).then(function (r) {
            S.token = r.token; try { store('tok', r.token); } catch (x) {} user.ft = r.ft; if (window.S && S.user) S.user.ft = r.ft;
            try { localStorage.setItem('fc_ft_' + user.nrp, r.ft); } catch (x) {}
            ov.remove(); cont();
          }).catch(function (x) { err.textContent = x.message; });
        };
      }).catch(function (e) {
        if (!(window.S && S.token)) return;                         // session ended (logout / SESSION_EXPIRED): nothing to show
        if (force) { try { toast('⚠ ' + e.message, 5000); } catch (x) {} return; }   // "ganti FT" from inside the app: the current FT stays
        // first FT choice after login: never enter Transfer mode without an FT; offer a retry (or logout)
        var ov = overlay();
        ov.innerHTML = '<div style="' + BOX + '"><h3 style="margin:0 0 6px;font-size:18px">Daftar Fuel Truck gagal dimuat</h3>' +
          '<p id="pfLoadErr" style="margin:0 0 14px;font-size:13px;color:#b91c1c"></p><div style="display:flex;gap:8px">' + OUT_BTN +
          '<button type="button" id="pfRetry" style="flex:2;padding:11px;border:0;border-radius:8px;background:#1d5bd8;color:#fff;font-weight:600;cursor:pointer">Coba lagi</button></div></div>';
        ov.querySelector('#pfLoadErr').textContent = e.message || 'Gagal';
        document.body.appendChild(ov); bindOut(ov);
        ov.querySelector('#pfRetry').onclick = function () { ov.remove(); FC.pickFt(user, cont, false); };
      });
    },
    /* remove every overlay of this file (logout / session expired) */
    closeOverlays: function () { document.querySelectorAll('.fc-ov').forEach(function (o) { o.remove(); }); }
  };
})();
