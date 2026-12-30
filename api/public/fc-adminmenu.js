/* FuelCenter admin menu: the "MENU ADMIN" card on the dashboard and the PENGGUNA (users) screen.
 * Uses the page's globals (run, modal, toast, confirmBox, kpi, goPage, esc, $, S, F …) at call time. */

/* ---- dashboard card (pure builders first: easy to test) ---- */
function dashAdminTiles(ov) {
  var u = ov.users || {}, a = ov.app || {}, names = function (l) { l = l || []; return l.slice(0, 4).join(', ') + (l.length > 4 ? ' +' + (l.length - 4) : ''); };
  var T = [
    ['Jalur tanpa tandon default', (ov.jalurNoTandon || []).length, names(ov.jalurNoTandon) || 'semua jalur siap', (ov.jalurNoTandon || []).length ? 'bad' : 'ok', 'fu-setting'],
    ['Tandon tanpa tabel tera', (ov.tandonNoTera || []).length, names(ov.tandonNoTera) || 'semua tandon punya tera', (ov.tandonNoTera || []).length ? 'bad' : 'ok', 'fu-setting'],
    ['Tabel tera mencurigakan', (ov.teraAnomali || []).length, names(ov.teraAnomali) || 'tidak ada lonjakan/penurunan janggal', (ov.teraAnomali || []).length ? 'bad' : 'ok', 'fu-setting'],
    ['Kiriman aplikasi bermasalah (7 hari)', a.errors7 || 0, (a.last ? 'terakhir ' + a.last : 'belum ada kiriman') + ' · ' + (a.devices || 0) + ' HP', a.errors7 ? 'bad' : 'ok', 'fu-setting'],
    ['Akun terkunci', u.locked || 0, 'terlalu banyak salah password', u.locked ? 'bad' : 'ok', 'fu-users'],
    ['Password awal belum diganti', u.initial_pw || 0, 'dari ' + (u.total || 0) + ' akun', '', 'fu-users'],
    ['Akun nonaktif', u.inactive || 0, '', '', 'fu-users']
  ];
  if (a.unknownNrp) T.splice(3, 0, ['Transfer dari NRP belum terdaftar', a.unknownNrp, 'atas nama APK-SYNC, periksa di Transfer Stock', 'bad', 'fu-setting']);
  // the page's kpi() does not escape: storage/jalur codes and server text are escaped here
  return T.map(function (t) { return '<div data-go="' + t[4] + '" style="cursor:pointer">' + kpi(esc(t[0]), esc(t[1]), esc(t[2]), t[3]) + '</div>'; }).join('');
}
var ADMIN_SHORTCUTS = [['fu-setting', 'JALUR & TANDON', 'Jalur, tandon, aplikasi lapangan'], ['fu-users', 'PENGGUNA', 'Reset password, buka kunci'], ['fu-db', 'DATABASE', 'Lihat semua tabel, unduh CSV'], ['upload', 'UPLOAD DATA', 'SS6 dan SAP'],
  ['master', 'MASTER UNIT', 'Kode unit standar'], ['fu-master', 'STOCK AWAL', 'Stock awal & master storage'], ['fu-unit', 'UNIT TRANSPORTIR', 'Truk transportir dan kalibrasi']];
function dashAdminShortcuts(modeOkFn) {
  return ADMIN_SHORTCUTS.filter(function (x) { return !modeOkFn || modeOkFn(x[0]); }).map(function (x) { return '<button data-go="' + x[0] + '">' + x[1] + '<small>' + x[2] + '</small></button>'; }).join('');
}
function FCdashAdmin() {
  var box = document.querySelector('#dsAdmin'); if (!box) return;
  box.innerHTML = '<div class="dash-sec" style="margin:0 0 8px">MENU ADMIN</div><div class="qk">' + dashAdminShortcuts(typeof modeOk === 'function' ? modeOk : null) + '</div><div id="dsAdminTiles" class="kpis"><div class="empty">Memuat…</div></div>';
  var bind = function () { box.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { goPage(b.dataset.go); }; }); };
  bind();
  run('apiSettingOverview', S.token).then(function (ov) { var t = box.querySelector('#dsAdminTiles'); if (t) { t.innerHTML = dashAdminTiles(ov); bind(); } })
    .catch(function (e) { var t = box.querySelector('#dsAdminTiles'); if (t) t.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}

/* ---- users screen ---- */
var STAFF_ROLES = ['ADMIN', 'SCM', 'GL'];
/* "Boleh input penerimaan" cell: a tick box for FUELMAN accounts (users.boleh_terima), "selalu" for ADMIN/SCM/GL, "-" for read-only accounts */
function terimaCell(u, i) {
  if (STAFF_ROLES.indexOf(u.role) >= 0) return '<span class="mu" title="ADMIN/SCM/GL selalu boleh input penerimaan">selalu</span>';
  if (u.role !== 'FUELMAN') return '<span class="mu">-</span>';
  return '<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="Boleh input penerimaan dari HP (Mode Receiving, hanya data baru)"><input type="checkbox" data-tr="' + i + '"' + (u.boleh_terima ? ' checked' : '') + '>' + (u.boleh_terima ? 'Ya' : 'Tidak') + '</label>';
}
function settingUserRows(list, meNrp) {
  return (list || []).map(function (u, i) {
    var badges = [u.aktif ? '<span class="chip ok">Aktif</span>' : '<span class="chip bad">Nonaktif</span>', u.locked ? '<span class="chip bad">Terkunci</span>' : '', u.initial_pw ? '<span class="chip warn">Password awal</span>' : ''].filter(Boolean).join('<span class="sep"> · </span>');
    var md = ['GENERAL', 'TRANSFER', 'RECEIVING'].indexOf(u.mode) >= 0 ? u.mode : 'GENERAL';
    var mdSel = '<select data-md="' + i + '"' + (u.nrp === meNrp ? ' disabled' : '') + ' title="Mode login. Ganti mode = semua sesi akun ini logout">' +
      ['GENERAL', 'TRANSFER', 'RECEIVING'].map(function (m) { return '<option' + (md === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select>';
    return '<tr' + (u.aktif ? '' : ' class="off"') + '><td><b>' + esc(u.nrp) + '</b></td><td>' + esc(u.nama) + '</td><td>' + esc(u.jabatan || '') + '</td><td>' + esc(u.role) + ' ' + mdSel + '</td>' +
      '<td>' + badges + '</td><td class="c">' + terimaCell(u, i) + '</td><td class="c">' + esc(u.last_login || '-') + '</td><td class="c" style="white-space:nowrap">' +
      '<button class="btn ghost sm" data-ed="' + i + '">Edit</button> <button class="btn ghost sm" data-rs="' + i + '">Reset password</button> ' + (u.locked ? '<button class="btn ghost sm" data-ul="' + i + '">Buka kunci</button> ' : '') +
      (u.nrp === meNrp ? '' : '<button class="btn ghost sm" data-ac="' + i + '">' + (u.aktif ? 'Nonaktifkan' : 'Aktifkan') + '</button> <button class="btn ghost sm" data-del="' + i + '">Hapus</button>') + '</td></tr>';
  }).join('');
}
function userFilter(list, q, mode) {
  q = String(q || '').trim().toUpperCase();
  return (list || []).filter(function (u) {
    if (mode === 'locked' && !u.locked) return false; if (mode === 'initial' && !(u.initial_pw && u.aktif)) return false; if (mode === 'inactive' && u.aktif) return false; if (mode === 'terima' && !u.boleh_terima) return false;
    return !q || [u.nrp, u.nama, u.jabatan].join(' ').toUpperCase().indexOf(q) >= 0;
  });
}
/* Tambah Massal: satu orang per baris, urutan bebas ("1. 10000001 - NAMA", "10000001<tab>NAMA", "NAMA 10000001"). */
function userBulkParse(teks) {
  var list = [], rusak = [], dobel = [], ada = {};
  String(teks || '').split(/\r?\n/).forEach(function (l, i) {
    var t = l.trim(); if (!t) return;
    var m = t.match(/(^|[^\dA-Za-z])(\d{5,12})(?![\dA-Za-z])/);
    var nama = m ? (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/^\s*\d{1,3}\s*[.)\t ]\s*/, '').replace(/[\t|;,]+/g, ' ').replace(/^[\s\-:.]+|[\s\-:]+$/g, '').replace(/\s+/g, ' ') : '';
    if (!m || !/[A-Za-z]/.test(nama)) { if (!/^(no\b|nrp\b|nama\b)/i.test(t)) rusak.push(i + 1); return; }   // baris judul kolom dilewati diam-diam
    if (ada[m[2]]) { dobel.push(m[2]); return; }
    ada[m[2]] = 1; list.push({ nrp: m[2], nama: nama.toUpperCase() });
  });
  return { list: list, rusak: rusak, dobel: dobel };
}
function pgUsers() {
  if (!S.user || S.user.role !== 'ADMIN') { $('#page').innerHTML = pageH('Pengguna', '', '') + '<div class="empty">Khusus admin.</div>'; return; }
  var mode = F.usMode || 'all', all = [], view = [];
  $('#page').innerHTML = pageH('Pengguna', 'Akun login: role, mode, izin penerimaan, reset password.', '') +
    '<details class="mini rp-how" data-keep="how-users"' + (F.keep && F.keep['how-users'] ? ' open' : '') + '><summary>Aturan akun</summary><div class="rp-how-b"><p>Reset password = password awal acak, tampil ke admin, wajib diganti saat login. Edit pengguna juga bisa menetapkan password baru (ketik sendiri atau Buat acak); password baru tampil ke admin setelah simpan, langsung berlaku kecuali Wajib diganti dicentang. Akun terkunci terbuka sendiri setelah 15 menit. Hapus = akun hilang dari daftar dan tidak bisa login, data transaksi lama tetap ada.</p>' +
    '<p>Penerimaan: centang fuelman yang boleh input penerimaan dari HP (Mode Receiving, data baru saja).</p><p>Mode: ganti mode = semua sesi akun itu logout, login ulang dengan mode baru.</p></div></details>' +
    '<div class="card"><div class="tb-bar"><input id="usQ" class="q" placeholder="Cari NRP / nama / jabatan…" value="' + esc(F.usQ || '') + '"><div class="seg" id="usSeg">' +
    [['all', 'Semua'], ['locked', 'Terkunci'], ['initial', 'Password awal'], ['inactive', 'Nonaktif'], ['terima', 'Boleh penerimaan']].map(function (m) { return '<button data-v="' + m[0] + '"' + (m[0] === mode ? ' class="on"' : '') + '>' + m[1] + '</button>'; }).join('') +
    '</div><span class="sp"></span><button class="btn ghost sm" id="usBulk">+ Tambah Massal</button> <button class="btn sm" id="usAdd">+ Tambah Pengguna</button></div><div class="tbl-wrap" id="usTbl"><div class="empty">Memuat…</div></div></div>';
  var draw = function () {
    view = userFilter(all, $('#usQ').value, mode); F.usQ = $('#usQ').value;
    $('#usTbl').innerHTML = '<table class="dense"><thead><tr><th>NRP</th><th>Nama</th><th>Jabatan</th><th>Role</th><th>Status</th><th class="c">Penerimaan</th><th class="c">Login terakhir</th><th></th></tr></thead><tbody>' +
      (settingUserRows(view, S.user.nrp) || '<tr><td colspan="8" class="empty">Tidak ada akun</td></tr>') + '</tbody></table><p class="mu" style="margin:8px 4px">' + view.length + ' dari ' + all.length + ' akun</p>';
    var one = function (attr, fn) { $('#usTbl').querySelectorAll('[' + attr + ']').forEach(function (b) { b.onclick = function () { fn(view[+b.getAttribute(attr)]); }; }); };
    one('data-ed', function (u) { userForm(u); });
    one('data-rs', function (u) {
      confirmBox('Reset password ' + u.nama + '?', 'Dibuat password awal acak untuk NRP ' + u.nrp + '. Password lama langsung tidak berlaku.', function () {
        loading(true, 'Mereset…');
        run('apiUserReset', S.token, u.nrp).then(function (r) {
          loading(false);
          modal('PASSWORD AWAL BARU', '<div class="tf"><p>Berikan ke <b>' + esc(r.nama) + '</b> (NRP ' + esc(r.nrp) + '). <b>Password ini hanya tampil sekali</b> dan wajib diganti saat login pertama.</p>' +
            '<div style="font-size:28px;font-weight:700;letter-spacing:2px;text-align:center;padding:16px;margin:8px 0;background:var(--soft-2);border-radius:10px;user-select:all" id="rsPw">' + esc(r.password) + '</div>' +
            (r.aktif === false ? '<p style="color:#b91c1c"><b>Akun ini nonaktif.</b> Aktifkan dulu di daftar pengguna, kalau tidak password ini tetap tidak bisa dipakai login.</p>' : '') +
            '<p class="mu">Ketuk/blok angka di atas untuk menyalin.</p></div>', '<button class="btn" data-close>Selesai</button>');
          $('#modalRoot .modal').classList.add('m-sm'); load();
        }).catch(fail);
      });
    });
    $('#usTbl').querySelectorAll('[data-tr]').forEach(function (cb) {
      cb.onchange = function () {
        var u = view[+cb.getAttribute('data-tr')], on = cb.checked; cb.disabled = true;
        run('apiUserTerima', S.token, u.nrp, on ? 1 : 0).then(function (r) { u.boleh_terima = !!r.boleh_terima; toast(u.nama + (u.boleh_terima ? ' boleh input penerimaan' : ' tidak lagi boleh input penerimaan')); draw(); })
          .catch(function (e) { cb.checked = !on; cb.disabled = false; fail(e); });
      };
    });
    $('#usTbl').querySelectorAll('[data-md]').forEach(function (sel) {
      sel.onchange = function () {
        var u = view[+sel.getAttribute('data-md')], nm = sel.value, old = u.mode || 'GENERAL';
        sel.value = old;   // keep showing the old mode until the admin confirms
        confirmBox('Ubah mode ' + u.nama + ' jadi ' + nm + '?', 'Semua sesi akun ini logout, login ulang dengan mode baru.', function () {
          run('apiUserMode', S.token, u.nrp, nm).then(function (r) { u.mode = r.mode; toast('Mode ' + u.nama + ' jadi ' + r.mode + (r.changed ? ', minta login ulang' : ' (tidak berubah)')); draw(); }).catch(fail);
        });
      };
    });
    one('data-ul', function (u) { run('apiUserUnlock', S.token, u.nrp).then(function (r) { toast(r && r.aktif === false ? 'Kunci dibuka, tapi akun ' + u.nrp + ' masih nonaktif' : 'Akun ' + u.nrp + ' dibuka'); load(); }).catch(fail); });
    one('data-del', function (u) {
      confirmBox('Hapus pengguna ' + u.nama + '?', 'Akun NRP ' + u.nrp + ' (' + u.nama + ') dihapus dari daftar dan tidak bisa login lagi. Data transaksi lama tetap ada, NRP bisa dipakai lagi untuk akun baru.', function () {
        loading(true, 'Menghapus…');
        run('apiUserDelete', S.token, u.nrp).then(function () { loading(false); toast('Pengguna ' + u.nama + ' dihapus'); load(); }).catch(fail);
      });
    });
    one('data-ac', function (u) {
      var go = function () { run('apiUserActive', S.token, u.nrp, u.aktif ? 0 : 1).then(function () { toast('Akun ' + u.nrp + (u.aktif ? ' dinonaktifkan' : ' diaktifkan')); load(); }).catch(fail); };
      if (u.aktif) confirmBox('Nonaktifkan ' + u.nama + '?', 'Akun tidak bisa login sampai diaktifkan lagi. Data tetap ada.', go); else go();
    });
  };
  var userForm = function (u) {
    var ed = !!(u && u.nrp); u = ed ? u : {};   // klik Tambah tidak boleh terbaca sebagai edit (event klik bukan pengguna)
    modal(ed ? 'EDIT PENGGUNA' : 'TAMBAH PENGGUNA',
      '<div class="tf"><div class="tf-sec"><div class="tf-g2">' +
        fldH('uNrp', 'NRP', u.nrp || '', { ph: 'contoh 00000000' }) + fldH('uNama', 'Nama', u.nama || '', { ph: 'nama lengkap' }) + '</div>' +
      '<div class="tf-g2 mt">' + fldH('uJab', 'Jabatan', u.jabatan || '', { ph: 'kosong bila tidak ada' }) +
        '<div class="field"><label for="uRole">Role</label><select id="uRole">' + opt([['FUELMAN', 'FUELMAN'], ['OPERATOR', 'OPERATOR'], ['ADMIN', 'ADMIN'], ['SCM', 'SCM'], ['GL', 'GL'], ['VIEWER', 'VIEWER']], u.role || 'FUELMAN') + '</select></div></div>' +
      '<div class="tf-g2 mt"><div class="field"><label for="uMode">Mode</label><select id="uMode">' + opt([['GENERAL', 'GENERAL'], ['TRANSFER', 'TRANSFER'], ['RECEIVING', 'RECEIVING']], u.mode || 'GENERAL') + '</select></div>' +
        '<div class="field"><label>Penerimaan</label><label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="uTerima"> Boleh input penerimaan</label><p class="mu" id="uTerimaNote">Hanya untuk akun FUELMAN.</p></div></div>' +
      (ed ? '<div class="tf-g2 mt"><div class="field"><label for="uPw">Password baru</label><div style="display:flex;gap:8px"><input id="uPw" type="text" autocomplete="new-password" placeholder="kosong = tidak diubah" style="flex:1;min-width:0"><button type="button" class="btn ghost sm" id="uPwGen">Buat acak</button></div><p class="mu">Minimal 8 karakter. Isi bila pemilik lupa password; password baru tampil ke admin setelah simpan.</p></div>' +
        '<div class="field"><label>Status</label><label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="uAktif"' + (u.aktif ? ' checked' : '') + '> Aktif</label>' +
        '<label style="display:flex;gap:8px;align-items:center;cursor:pointer;margin-top:8px"><input type="checkbox" id="uWajib"> Wajib diganti saat login</label></div></div>' +
        '<p class="mu mt">NRP tidak bisa diubah. Ganti role/mode, nonaktifkan, atau ganti password = semua sesi akun ini logout.</p>'
          : '<p class="mu mt">Akun baru langsung aktif. Password awal tampil sekali, wajib diganti saat login pertama.</p>') + '</div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="uSave">Simpan</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    if (ed) { $('#uNrp').disabled = true; }
    var syncTerima = function () {
      var fm = $('#uRole').value === 'FUELMAN';
      $('#uTerima').disabled = !fm;
      if (!fm) $('#uTerima').checked = false;
      $('#uTerimaNote').textContent = fm ? 'Fuelman ini boleh input penerimaan dari HP (Mode Receiving).' : 'Hanya untuk FUELMAN. ADMIN/SCM/GL selalu boleh, VIEWER hanya lihat, OPERATOR hanya Kelengkapan FT.';
    };
    $('#uRole').onchange = syncTerima; syncTerima();
    if (ed) $('#uPwGen').onclick = function () {
      var c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', out = '';
      var a = new Uint32Array(10); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.floor(Math.random() * 1e9); });
      for (var i = 0; i < 10; i++) out += c[a[i] % c.length];
      $('#uPw').value = out; $('#uPw').focus(); $('#uPw').select();
    };
    $('#uSave').onclick = function () {
      var b = this; b.disabled = true;
      loading(true, 'Menyimpan…');
      var rec = { nrp: $('#uNrp').value, nama: $('#uNama').value, jabatan: $('#uJab').value, role: $('#uRole').value, mode: $('#uMode').value, boleh_terima: $('#uTerima').checked ? 1 : 0 };
      if (ed) { rec.aktif = $('#uAktif').checked ? 1 : 0; rec.password = $('#uPw').value.trim(); rec.wajib_ganti = $('#uWajib').checked ? 1 : 0; }
      if (ed && rec.password && rec.password.length < 8) { b.disabled = false; toast('Password baru minimal 8 karakter'); return; }
      run(ed ? 'apiUserUpdate' : 'apiUserCreate', S.token, rec)
        .then(function (r) {
          loading(false);
          if (ed && r.password_diubah) {
            modal('PASSWORD BARU', '<div class="tf"><p>Berikan ke <b>' + esc(r.nama) + '</b> (NRP ' + esc(r.nrp) + '). Password lama sudah tidak berlaku' + (r.wajib_ganti ? ' dan wajib diganti saat login.' : ', langsung bisa dipakai login.') + '</p>' +
              '<div style="font-size:28px;font-weight:700;letter-spacing:2px;text-align:center;padding:16px;margin:8px 0;background:var(--soft-2);border-radius:10px;user-select:all">' + esc(rec.password) + '</div>' +
              '<p class="mu">Ketuk/blok tulisan di atas untuk menyalin.</p></div>', '<button class="btn" data-close>Selesai</button>');
            $('#modalRoot .modal').classList.add('m-sm'); load(); return;
          }
          if (ed) { closeModal(); toast('Pengguna ' + r.nama + ' disimpan'); load(); return; }
          modal('PASSWORD AWAL', '<div class="tf"><p>Berikan ke <b>' + esc(r.nama) + '</b> (NRP ' + esc(r.nrp) + '). <b>Password ini hanya tampil sekali</b> dan wajib diganti saat login pertama.</p>' +
            '<div style="font-size:28px;font-weight:700;letter-spacing:2px;text-align:center;padding:16px;margin:8px 0;background:var(--soft-2);border-radius:10px;user-select:all" id="rsPw">' + esc(r.password) + '</div>' +
            (r.aktif === false ? '<p style="color:#b91c1c"><b>Akun ini nonaktif.</b> Aktifkan dulu di daftar pengguna, kalau tidak password ini tetap tidak bisa dipakai login.</p>' : '') +
            '<p class="mu">Ketuk/blok angka di atas untuk menyalin.</p></div>', '<button class="btn" data-close>Selesai</button>');
          $('#modalRoot .modal').classList.add('m-sm'); load();
        }).catch(function (e) { b.disabled = false; fail(e); });
    };
  };
  var bulkForm = function () {
    modal('TAMBAH MASSAL',
      '<div class="tf"><div class="tf-sec"><div class="field"><label for="ubList">Daftar NRP dan nama, satu orang per baris</label>' +
        '<textarea id="ubList" rows="9" style="width:100%" placeholder="00000000 NAMA LENGKAP"></textarea><p class="mu" id="ubInfo"></p></div>' +
      '<div class="tf-g2 mt"><div class="field"><label for="ubRole">Role</label><select id="ubRole">' + opt([['OPERATOR', 'OPERATOR'], ['FUELMAN', 'FUELMAN'], ['VIEWER', 'VIEWER']], 'OPERATOR') + '</select></div>' +
        '<div class="field"><label for="ubMode">Mode</label><select id="ubMode">' + opt([['GENERAL', 'GENERAL'], ['TRANSFER', 'TRANSFER'], ['RECEIVING', 'RECEIVING']], 'GENERAL') + '</select></div></div>' +
      '<div class="tf-g2 mt">' + fldH('ubJab', 'Jabatan', '', { ph: 'contoh DRIVER FT' }) +
        '<div class="field"><label for="ubPw">Password awal untuk semua</label><input id="ubPw" type="text" autocomplete="off" placeholder="minimal 8 karakter"></div></div>' +
      '<p class="mu mt">Password awal wajib diganti saat login pertama. NRP yang sudah punya akun dilewati, akun lamanya tidak berubah.</p></div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="ubSave" disabled>Simpan</button>');
    var P = { list: [], rusak: [], dobel: [] }, punya = {}; all.forEach(function (u) { punya[u.nrp] = 1; });
    var baca = function () {
      P = userBulkParse($('#ubList').value); var lama = P.list.filter(function (x) { return punya[x.nrp]; }).length, baru = P.list.length - lama, o = [];
      if (P.list.length) o.push(P.list.length + ' orang terbaca, ' + baru + ' akun baru');
      if (lama) o.push(lama + ' sudah punya akun, dilewati');
      if (P.dobel.length) o.push('NRP dobel dihitung sekali: ' + P.dobel.join(', '));
      if (P.rusak.length) o.push('Baris tidak terbaca: ' + P.rusak.join(', '));
      $('#ubInfo').textContent = o.join('. ') + (o.length ? '.' : '');
      $('#ubSave').disabled = !baru || P.rusak.length > 0; $('#ubSave').textContent = baru ? 'Simpan ' + baru + ' akun' : 'Simpan';
    };
    $('#ubList').oninput = baca;
    $('#ubRole').onchange = function () { var f = this.value === 'FUELMAN'; $('#ubMode').disabled = !f; if (!f) $('#ubMode').value = 'GENERAL'; }; $('#ubRole').onchange();
    $('#ubSave').onclick = function () {
      var b = this, pw = $('#ubPw').value.trim(); if (pw.length < 8) { toast('Password awal minimal 8 karakter'); return; }
      b.disabled = true; loading(true, 'Membuat akun…');
      run('apiUserCreateBulk', S.token, { list: P.list, role: $('#ubRole').value, mode: $('#ubMode').value, jabatan: $('#ubJab').value, password: pw }).then(function (r) {
        loading(false);
        var baris = function (L) { return L.map(function (x) { return '<tr><td class="mono">' + esc(x.nrp) + '</td><td>' + esc(x.nama) + '</td></tr>'; }).join(''); };
        modal('TAMBAH MASSAL SELESAI', '<div class="tf"><p><b>' + r.dibuat.length + ' akun dibuat.</b> Minta mereka login dan ganti password hari ini juga.</p>' +
          (r.dilewati.length ? '<p>' + r.dilewati.length + ' NRP dilewati karena sudah punya akun:</p><div class="tbl-wrap"><table class="dense no-filter"><tbody>' + baris(r.dilewati) + '</tbody></table></div>' : '') + '</div>', '<button class="btn" data-close>Selesai</button>');
        $('#modalRoot .modal').classList.add('m-sm'); load();
      }).catch(function (e) { b.disabled = false; fail(e); });
    };
  };
  var load = function () { return run('apiUsersList', S.token).then(function (r) { all = r; draw(); }).catch(fail); };
  $('#usQ').oninput = draw;
  $('#usSeg').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; mode = F.usMode = b.dataset.v; $('#usSeg').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
  $('#usBulk').onclick = function () { bulkForm(); };
  $('#usAdd').onclick = function () { userForm(); };   // jangan oper event klik sebagai argumen pengguna
  load();
}

/* ---- DATABASE screen: read-only view of every table (admin, General mode) ---- */
function dbCell(v) {
  if (v === null || v === undefined) return '<span class="mu">-</span>';
  var s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(s)) s = s.replace('T', ' ').replace(/\.\d+Z$|Z$/, '');
  return s.length > 80 ? '<span title="' + esc(s) + '">' + esc(s.slice(0, 80)) + '…</span>' : esc(s);
}
function dbRowsHtml(r) {
  return '<table class="dense"><thead><tr>' + r.columns.map(function (c) {
    return '<th data-s="' + esc(c.name) + '" style="cursor:pointer;white-space:nowrap">' + esc(c.name) + (r.sort === c.name ? (r.dir === 'asc' ? ' ▲' : ' ▼') : '') + '</th>';
  }).join('') + '</tr></thead><tbody>' + (r.rows.length ? r.rows.map(function (x) {
    return '<tr>' + r.columns.map(function (c) { return '<td style="white-space:nowrap">' + dbCell(x[c.name]) + '</td>'; }).join('') + '</tr>';
  }).join('') : '<tr><td colspan="' + r.columns.length + '" class="empty">Tidak ada data</td></tr>') + '</tbody></table>';
}
function pgDb() {
  var page = $('#page'); if (!page) return;
  if (!S.user || ['ADMIN', 'SCM', 'GL'].indexOf(S.user.role) < 0 || S.mode !== 'GENERAL') { page.innerHTML = pageH('Database', '', '') + '<div class="empty">Hanya admin (Mode General).</div>'; return; }
  var st = F.db || (F.db = { t: '', q: '', sort: '', dir: 'desc', off: 0 }), H = { authorization: 'Bearer ' + S.token };
  var get = function (u) { return fetch(u, { headers: H }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; }); }); };
  page.innerHTML = pageH('Database', 'Semua tabel, hanya baca. Klik judul kolom untuk urutkan. Kolom password tidak ditampilkan.', '') +
    '<div class="card"><div class="tb-bar" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><select id="dbT" class="ft-sel"></select>' +
    '<input id="dbQ" class="q" placeholder="Cari di tabel ini…" value="' + esc(st.q) + '"><span class="sp"></span>' +
    '<button class="btn ghost sm" id="dbPrev">‹ Sebelumnya</button><span id="dbInfo" class="mu"></span><button class="btn ghost sm" id="dbNext">Berikutnya ›</button>' +
    '<button class="btn sm" id="dbCsv">Unduh CSV</button></div><div class="tbl-wrap" id="dbTbl" style="max-height:70vh"><div class="empty">Memuat…</div></div></div>';
  /* elemen render ini ditangkap sekali: callback async hanya menyentuh DOM bila elemen yang sama masih
   * terpasang (pengguna belum pindah halaman / halaman belum digambar ulang) */
  var elT = $('#dbT'), elQ = $('#dbQ'), elTbl = $('#dbTbl'), elInfo = $('#dbInfo'), elPrev = $('#dbPrev'), elNext = $('#dbNext'), elCsv = $('#dbCsv');
  var hidup = function () { return !!(elTbl && document.contains(elTbl)); };
  var seq = 0, last = null, load = function () {
    if (!st.t || !hidup()) return;
    var my = ++seq;
    elTbl.innerHTML = '<div class="empty">Memuat…</div>';
    get('/api/dbview/table/' + encodeURIComponent(st.t) + '?limit=100&offset=' + st.off + '&q=' + encodeURIComponent(st.q) + '&sort=' + encodeURIComponent(st.sort) + '&dir=' + st.dir).then(function (r) {
      if (my !== seq || !hidup()) return;
      last = r; elTbl.innerHTML = dbRowsHtml(r);
      if (elInfo) elInfo.textContent = (r.total ? (r.offset + 1) + '–' + (r.offset + r.rows.length) : 0) + ' dari ' + r.total.toLocaleString('id-ID');
      if (elPrev) elPrev.disabled = r.offset <= 0; if (elNext) elNext.disabled = r.offset + r.rows.length >= r.total;
      elTbl.querySelectorAll('th[data-s]').forEach(function (th) { th.onclick = function () { var c = th.dataset.s; st.dir = st.sort === c && st.dir === 'desc' ? 'asc' : 'desc'; st.sort = c; st.off = 0; load(); }; });
    }).catch(function (e) { if (my === seq && hidup()) elTbl.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  };
  get('/api/dbview/tables').then(function (T) {
    if (!hidup() || !elT) return;
    if (!st.t || !T.some(function (x) { return x.name === st.t; })) st.t = T[0] ? T[0].name : '';
    elT.innerHTML = T.map(function (x) { return '<option value="' + esc(x.name) + '"' + (x.name === st.t ? ' selected' : '') + '>' + esc(x.name) + (x.rows !== null ? ' (' + x.rows.toLocaleString('id-ID') + ')' : '') + '</option>'; }).join('');
    load();
  }).catch(function (e) { if (hidup()) fail(e); });
  if (elT) elT.onchange = function () { st.t = this.value; st.sort = ''; st.off = 0; st.q = ''; if (elQ) elQ.value = ''; load(); };
  var tm = null; if (elQ) elQ.oninput = function () { clearTimeout(tm); var v = this.value; tm = setTimeout(function () { if (!hidup()) return; st.q = v; st.off = 0; load(); }, 350); };
  if (elPrev) elPrev.onclick = function () { st.off = Math.max(0, st.off - 100); load(); };
  if (elNext) elNext.onclick = function () { st.off += 100; load(); };
  if (elCsv) elCsv.onclick = function () {
    if (!st.t) return; loading(true, 'Menyiapkan CSV…');
    fetch('/api/dbview/table/' + encodeURIComponent(st.t) + '?format=csv&q=' + encodeURIComponent(st.q) + '&sort=' + encodeURIComponent(st.sort) + '&dir=' + st.dir, { headers: H })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
      .then(function (b) { loading(false); var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = st.t + '.csv'; document.body.appendChild(a); a.click(); a.remove(); })
      .catch(fail);
  };
}
