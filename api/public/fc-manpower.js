/* Setting Manpower tahap 1: satu layar, 9 tab, read-only dari spreadsheet.
   Login akun FuelCenter (ADMIN/SCM/GL Mode General). Nomor HP tidak ikut
   payload daftar; klik nama/FT -> reveal per orang lewat server (audit). */
var MANPOWER = { views: null, cur: null, data: {}, mode: 'sheet' };
function manpowerApi(path, opt) {
  opt = opt || {};
  return fetch(path, { method: opt.method || 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.token },
    body: opt.body ? JSON.stringify(opt.body) : undefined })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; }); });
}
function pgManpower() {
  var el = $('#page'); if (!el) return;
  el.innerHTML = pageH('Setting Manpower', 'Read-only dari spreadsheet · edit tetap manual di spreadsheet',
    '<button type="button" class="btn" id="mpRefresh">Refresh</button>') +
    '<div id="mpTabs" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px"></div>' +
    '<div id="mpMeta" class="mu" style="margin-bottom:8px"></div>' +
    '<div id="mpBody"><div class="empty">Memuat…</div></div>';
  $('#mpRefresh').onclick = function () { manpowerLoad(true); };
  if (MANPOWER.views) { manpowerTabs(); manpowerLoad(false); return; }
  manpowerApi('/api/manpower/views').then(function (d) {
    if (S.page !== 'fu-manpower') return;
    MANPOWER.views = d.views || [];
    MANPOWER.cur = MANPOWER.views.length ? MANPOWER.views[0].key : null;
    manpowerTabs(); manpowerLoad(false);
  }).catch(function (e) {
    var b = $('#mpBody'); if (b) b.innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
  });
}
function manpowerTabs() {
  var t = $('#mpTabs'); if (!t) return;
  t.innerHTML = (MANPOWER.views || []).map(function (v) {
    return '<button type="button" class="btn ' + (v.key === MANPOWER.cur ? '' : 'ghost') +
      ' sm" data-mp="' + esc(v.key) + '">' + esc(v.title) + '</button>';
  }).join('');
  t.querySelectorAll('[data-mp]').forEach(function (b) {
    b.onclick = function () { MANPOWER.cur = b.dataset.mp; manpowerTabs(); manpowerLoad(false); };
  });
}
function manpowerLoad(force) {
  var key = MANPOWER.cur;
  if (!key) return;
  var b = $('#mpBody'), m = $('#mpMeta');
  if (MANPOWER.data[key]) manpowerRender(MANPOWER.data[key]);
  else { if (b) b.innerHTML = '<div class="empty">Memuat…</div>'; if (m) m.innerHTML = ''; }
  manpowerApi('/api/manpower/view/' + encodeURIComponent(key) + (force ? '?refresh=1' : ''))
    .then(function (d) {
      MANPOWER.data[key] = d;
      // balasan yang telat dari tab lain tidak boleh menimpa tab yang sedang dibuka
      if (S.page !== 'fu-manpower' || MANPOWER.cur !== key) return;
      manpowerRender(d);
    })
    .catch(function (e) {
      if (S.page !== 'fu-manpower' || MANPOWER.cur !== key) return;
      var bb = $('#mpBody'); if (bb) bb.innerHTML = '<div class="empty">Gagal memuat: ' + esc(e.message) + '</div>';
    });
}
function manpowerRender(d) {
  var meta = $('#mpMeta'), b = $('#mpBody'); if (!b) return;
  var jam = d.fetchedAt ? new Date(d.fetchedAt).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' }) : '-';
  if (meta) meta.innerHTML = 'Data per ' + esc(jam) + ' WITA' +
    (d.stale ? ' <span class="bq warn">data terakhir, spreadsheet gagal dihubungi</span>' : '') +
    ' · Klik nama untuk kontak.';
  var v = d.view || {};
  var blocks = Array.isArray(v.blocks) ? v.blocks : [];
  if (!blocks.length) { b.innerHTML = '<div class="empty">Tidak ada data.</div>'; return; }
  b.innerHTML = blocks.map(function (blk, bi) {
    if (blk.error) return '<div class="card"><div class="empty">' + esc(blk.error) + '</div></div>';
    return '<div class="card" style="overflow:auto;margin-bottom:12px">' + manpowerTable(blk, bi) + '</div>';
  }).join('');
  b.querySelectorAll('[data-mp-name]').forEach(function (c) {
    c.style.cursor = 'pointer';
    c.onclick = function () { manpowerContact(c.dataset.mpName); };
  });
}
// Kata label di sheet (bukan nama orang). Nama satu kata tetap bisa diklik.
var MANPOWER_LABEL = /^(READY|BD|STB|STANDBY|SERVICE|SHIFT|PITSTOP|WORKSHOP|TANGGAL|DATE|MONTH|DRIVER|FUELMAN|OPERATOR|MANPOWER|LOKASI|ADMIN|RADIO|TRAINING|ANALOG|DIGITAL|UNIT|STATUS|FLOWMETER|SENIN|SELASA|RABU|KAMIS|JUMAT|SABTU|MINGGU|OPERASIONAL|KET|NAMA KARYAWAN|FRONT|FUEL TRUCK|LIST|PIKET|SETTINGAN|REFUELING|CLEANLINESS)(?![A-Z])|^(MERAK|RANGKONG|GARUDA|RAJAWALI|MURAI|ELANG|KASUARI)$/i;
function manpowerNameLike(s) {
  s = String(s || '').trim();
  return s.length >= 3 && s.length <= 45 && /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' .,-]*$/.test(s) && !MANPOWER_LABEL.test(s);
}
function manpowerTable(blk, bi) {
  var vals = blk.v || [], merges = blk.merges || [];
  var skip = {}, span = {};
  merges.forEach(function (m) {
    span[m[0] + ',' + m[1]] = m;
    for (var r = m[0]; r < m[0] + m[2]; r++)
      for (var c = m[1]; c < m[1] + m[3]; c++)
        if (r !== m[0] || c !== m[1]) skip[r + ',' + c] = 1;
  });
  var html = '<table class="tbl" style="border-collapse:collapse;min-width:100%">';
  vals.forEach(function (row, r) {
    html += '<tr>';
    (row || []).forEach(function (val, c) {
      if (skip[r + ',' + c]) return;
      var m = span[r + ',' + c];
      var bg = blk.bg && blk.bg[r] && blk.bg[r][c];
      var fc = blk.fc && blk.fc[r] && blk.fc[r][c];
      var fw = blk.fw && blk.fw[r] && blk.fw[r][c];
      var st = 'padding:4px 8px;border:1px solid var(--line,#ddd);white-space:pre-wrap;' +
        (bg && bg !== '#ffffff' ? 'background:' + bg + ';' : '') +
        (fc ? 'color:' + fc + ';' : '') + (fw === 'bold' ? 'font-weight:700;' : '');
      var name = manpowerNameLike(val) ? ' data-mp-name="' + esc(String(val).trim()) + '" title="Klik untuk kontak"' : '';
      html += '<td style="' + st + '"' + (m ? ' rowspan="' + m[2] + '" colspan="' + m[3] + '"' : '') + name + '>' +
        esc(val == null ? '' : val) + '</td>';
    });
    html += '</tr>';
  });
  return html + '</table>';
}
// 08xx, 8xx (nol depan hilang di sheet), +62xx -> 62xx
function manpowerWa(hp) {
  var d = String(hp || '').replace(/\D/g, '');
  return d.charAt(0) === '0' ? '62' + d.slice(1) : d.charAt(0) === '8' ? '62' + d : d;
}
function manpowerContact(name) {
  var seq = MANPOWER.seq = (MANPOWER.seq || 0) + 1;
  modal('Kontak ' + name, '<div class="empty">Memuat…</div>',
    '<button class="btn ghost" data-close>Tutup</button>');
  manpowerApi('/api/manpower/contact', { method: 'POST', body: { name: name } })
    .then(function (d) {
      if (seq !== MANPOWER.seq || S.page !== 'fu-manpower') return;
      var list = d.contacts || [];
      var body = list.length ? list.map(function (c) {
        var wa = manpowerWa(c.hp);   // nomor tidak ditulis di layar, cukup tombol
        return '<div style="margin-bottom:14px"><b>' + esc(c.n) + '</b>' +
          (c.p ? '<div class="mu">' + esc(c.p) + '</div>' : '') +
          '<div style="display:flex;gap:8px;margin-top:6px">' +
          '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + esc(wa) + '">Chat WhatsApp</a>' +
          '<a class="btn ghost" href="tel:+' + esc(wa) + '">Telepon</a></div></div>';
      }).join('') : '<div class="empty">Kontak tidak ditemukan.</div>';
      modal('Kontak ' + name, body, '<button class="btn ghost" data-close>Tutup</button>');
    })
    .catch(function (e) {
      if (seq !== MANPOWER.seq || S.page !== 'fu-manpower') return;
      modal('Kontak ' + name, '<div class="empty">' + esc(e.message) + '</div>',
        '<button class="btn ghost" data-close>Tutup</button>');
    });
}
