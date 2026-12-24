/* FuelCenter admin screen: JALUR & TANDON, plus the glue that makes the forms follow the admin's lists.
 * Loaded after the page's own scripts are defined at call time (everything it uses — run, modal, toast, $, S, F … — is global in the page). */

/* ---- lists from the server (apiFuelInit.jalur) replace the old hard-coded Jalur 1-7 / 5-7 ---- */
var JALUR_CFG = {};
function applyJalur(init) {
  var L = (init && init.jalur) || [];
  if (!L.length) return;                                  // old server / empty list: keep the page defaults
  var act = L.filter(function (j) { return j.aktif !== false; });
  JALUR_CFG = {}; L.forEach(function (j) { JALUR_CFG[j.kode] = j; });
  JALUR_ALL = L.map(function (j) { return j.kode; });     // reports show every jalur, also inactive ones that have history
  JALUR_TRF = act.filter(function (j) { return j.transfer; }).map(function (j) { return j.kode; });
  JALUR_RCV = act.filter(function (j) { return j.bongkar; }).map(function (j) { return j.kode; });
}
/* ---- helpers so every list that offers a jalur follows the admin's active flags (pure) ---- */
/** [value,label] pairs for a segmented jalur choice. `cur` = the value already on the row being edited: it stays selectable (marked) even if it is no longer offered. */
function FCjalurOpts(list, cur) {
  var L = (list || []).slice(), out;
  if (cur && L.indexOf(cur) < 0) L.push(cur);
  out = L.map(function (j) { return [j, String(j).replace('Jalur ', '') + ((list || []).indexOf(j) < 0 ? ' (nonaktif)' : '')]; });
  return out.length ? out : [['', '- tidak ada jalur aktif -']];
}
/** the preselected jalur: the row's own, else the last one used if it is still offered, else the first offered one (never a stale/inactive one) */
function FCjalurVal(list, cur, last) { return cur || ((list || []).indexOf(last) >= 0 ? last : ((list || [])[0] || '')); }
/** reports/dashboard: an inactive jalur is listed only when it has data (n>0) */
function FCjalurShow(kode, n) { var j = JALUR_CFG[kode]; return !j || j.aktif !== false || n > 0; }
/** jalur report buttons: the active jalur, plus the selected one (reached from the dashboard row of an inactive jalur with history) */
function FCjalurRep(sel) { return JALUR_ALL.filter(function (k) { var j = JALUR_CFG[k]; return !j || j.aktif !== false || k === sel; }); }
function FCjalurDefault() { var a = FCjalurRep(''); return a[0] || 'Jalur 1'; }
function FCjalurTag(kode) { var j = JALUR_CFG[kode]; return j && j.aktif === false ? ' (nonaktif)' : ''; }
function jalurTandonOf(kode) { var j = JALUR_CFG[kode]; return j && j.tandon ? j.tandon : ''; }

/* New transfer: choosing a jalur pre-selects that jalur's default tandon in "Dari" (until the user picks a Dari by hand). */
function FCjalurTandon(jalurInput, fromSel, isNew, hasDari) {
  if (!jalurInput || !fromSel || !isNew) return;
  var touched = false;
  var set = function () {
    var t = jalurTandonOf(jalurInput.value);
    if (t && fromSel.querySelector('option[value="' + t + '"]')) fromSel.value = t;
  };
  fromSel.addEventListener('change', function () { touched = true; });
  jalurInput.addEventListener('input', function () { if (!touched) set(); });
  if (!hasDari) set();
}

/* ---- Transfer mode: the fuelman only chooses the jalur (and, if needed, the shift). FT/tandon/flow awal/date/time come from the server. ---- */
function trfPrepText(p) {
  var n = function (v) { return typeof n0 === 'function' ? n0(v) : String(v); };
  var d = String(p.tanggal || '').split('-').reverse().join('/');
  var sh = 'Shift ' + p.shift + (p.manual ? ' (dipilih manual)' : ' (otomatis)');
  return 'FT ' + p.ft + ' · Tandon ' + p.tandon + ' · Flow awal ' + n(p.flowAwal) + ' (' + (p.sumber || '') + ') · ' + d + ' ' + (p.jam || '') + ' · ' + sh + ' · Pengisian ke-' + p.pengisian;
}
function FCtrfSimple(r) {
  if (!(window.S && S.mode === 'TRANSFER')) return;
  var isNew = !r.ID, M = document.querySelector('#modalRoot'), tf = M && M.querySelector('.tf');
  if (!tf) return;
  var el = function (id) { return M.querySelector('#' + id); };
  var lock = function (node) { if (node) { node.disabled = true; node.style.pointerEvents = 'none'; node.style.opacity = '.65'; } };
  var banner = document.createElement('div');
  banner.id = 'tpBanner'; banner.setAttribute('style', 'margin:0 0 12px;padding:10px 12px;border-radius:10px;background:#eff6ff;color:#1e3a8a;font-size:13px;line-height:1.4');
  banner.textContent = 'Memuat data jalur…'; tf.insertBefore(banner, tf.firstChild);
  [el('tD'), el('tFrom'), el('tTo')].forEach(lock);
  var seg = function (id, vals) { var sg = el(id); if (!sg) return null; sg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', vals.indexOf(b.dataset.v) >= 0); }); return sg; };
  if (el('tS')) {                                            // locked for good: the page's own flow check re-opens the field when a jalur has no history, so shadow the property
    var ts = el('tS'); ts.setAttribute('readonly', 'readonly'); ts.classList.add('auto'); ts.title = 'Diatur admin / dari flow akhir terakhir';
    try { Object.defineProperty(ts, 'readOnly', { get: function () { return true; }, set: function () {}, configurable: true }); } catch (e) { /* attribute above still applies */ }
  }
  if (el('tFl')) el('tFl').style.display = 'none';           // no "revisi flow awal" for fuelmen
  var tpSeg = el('tP'); if (tpSeg) tpSeg.style.pointerEvents = 'none';
  var shSeg = el('tShift'), jlSeg = M.querySelector('.seg[data-for="tJL"]');
  if (isNew && shSeg) {                                      // shift: Otomatis (clock) or a manual choice
    shSeg.innerHTML = '<button type="button" data-v="auto" class="on">Otomatis</button><button type="button" data-v="1">1</button><button type="button" data-v="2">2</button>';
  } else { lock(shSeg); lock(jlSeg); }                       // editing: route, shift and slot stay as saved
  var curShift = function () { var b = shSeg && shSeg.querySelector('.on'); return isNew && b ? b.dataset.v : 'auto'; };
  var load = function () {
    if (!isNew) { banner.textContent = 'Edit transfer: hanya flow akhir, sounding, dan keterangan.'; return; }
    var j = el('tJL') && el('tJL').value; if (!j) return;
    run('apiTransferPrep', S.token, j, curShift()).then(function (p) {
      banner.style.background = '#eff6ff'; banner.style.color = '#1e3a8a'; banner.textContent = trfPrepText(p);
      el('tD').value = p.tanggal; seg('tP', [String(p.pengisian)]);
      el('tFrom').value = p.tandon; el('tTo').value = p.ft; el('tS').value = p.flowAwal;
      el('tS').dispatchEvent(new Event('input', { bubbles: true }));
      ['tFrom', 'tTo'].forEach(function (id) { el(id).dispatchEvent(new Event('change', { bubbles: true })); });
    }).catch(function (e) { banner.style.background = '#fef2f2'; banner.style.color = '#991b1b'; banner.textContent = e.message; });
  };
  if (el('tJL')) el('tJL').addEventListener('input', load);
  if (shSeg && isNew) shSeg.addEventListener('click', function () { setTimeout(load, 0); });
  load();
}
/* header: show the FT of a Transfer-mode login with a "ganti FT" link */
function FCftHeader() {
  var box = document.querySelector('#userInfo');
  if (!box || !window.S || !S.user || S.user.mode !== 'TRANSFER' || !S.user.ft) return;
  ['ftBadge', 'ftChange'].forEach(function (id) { var o = box.querySelector('#' + id); if (o) o.remove(); });
  var host = box.querySelector('small') || box;
  var b = document.createElement('span'); b.id = 'ftBadge'; b.textContent = ' · FT ' + S.user.ft; b.setAttribute('style', 'font-weight:600');
  var a = document.createElement('a');
  a.id = 'ftChange'; a.href = '#'; a.textContent = 'ganti'; a.setAttribute('style', 'margin-left:6px;font-size:12px;color:#1d5bd8;text-decoration:underline');
  a.onclick = function (e) { e.preventDefault(); FCRPC.pickFt(S.user, function () { FCftHeader(); goPage(S.page); }, true); };
  host.appendChild(b); host.appendChild(a);
}

/* ---- table rows (pure: easy to test) ---- */
function settingTandonRows(list) {
  var n = function (v) { return typeof n0 === 'function' ? n0(v) : String(v); };
  return (list || []).map(function (t, i) {
    var tera = t.tera_titik > 0 ? '<span class="mu">' + n(t.tera_titik) + ' titik</span>' : '<span class="neg">belum ada</span>';
    return '<tr' + (t.aktif ? '' : ' class="off"') + '><td><b>' + esc(t.kode) + '</b></td><td>' + esc(t.keterangan || '') + '</td>' +
      '<td class="r">' + n(t.kapasitas || 0) + '</td><td>' + esc(t.kode_tera || '') + '</td><td>' + tera + '</td><td class="c">' + esc(t.urut == null ? '' : t.urut) + '</td>' +
      '<td>' + ((t.jalur || []).map(esc).join(', ') || '<span class="mu">-</span>') + '</td><td class="c">' + (t.aktif ? 'Aktif' : 'Nonaktif') + '</td>' +
      '<td class="c"><button class="btn ghost sm" data-et="' + i + '">Edit</button></td></tr>';
  }).join('');
}
function settingJalurRows(list) {
  var yn = function (b) { return b ? 'Ya' : '<span class="mu">Tidak</span>'; };
  return (list || []).map(function (j, i) {
    return '<tr' + (j.aktif ? '' : ' class="off"') + '><td><b>' + esc(j.kode) + '</b></td><td>' + esc(j.nama || '') + '</td>' +
      '<td>' + (j.tandon ? esc(j.tandon) : '<span class="mu">-</span>') + '</td><td class="c">' + yn(j.transfer) + '</td><td class="c">' + yn(j.bongkar) + '</td>' +
      '<td class="r">' + (j.fm_awal_efektif == null ? '<span class="mu">-</span>' : (typeof n0 === 'function' ? n0(j.fm_awal_efektif) : j.fm_awal_efektif) + '<br><small class="mu">' + esc(j.fm_awal_sumber || '') + '</small>') + '</td>' +
      '<td class="c"><span class="mu">' + esc(j.n_transfer || 0) + ' transfer · ' + esc(j.n_bongkar || 0) + ' bongkar</span></td><td class="c">' + esc(j.urut == null ? '' : j.urut) + '</td>' +
      '<td class="c">' + (j.aktif ? 'Aktif' : 'Nonaktif') + '</td><td class="c"><button class="btn ghost sm" data-ej="' + i + '">Edit</button></td></tr>';
  }).join('');
}

function settingProblemRows(list) {
  return (list || []).map(function (p) {
    var bad = !!p.error;
    var canRetry = bad && ['transfer', 'fm', 'fmawal'].indexOf(p.tipe) >= 0;
    return '<tr' + (bad ? '' : ' class="off"') + '><td>' + esc(p.waktu || '') + '</td><td>' + esc(p.tipe || '') + '</td><td>' + esc(p.nama || '') + ' <span class="mu">' + esc(p.nrp || '') + '</span></td>' +
      '<td>' + esc(p.ft || '') + '</td><td>' + esc(p.jalur || '') + '</td><td>' + (bad ? '<span class="neg">' + esc(p.error) + '</span>' : '<span class="mu">catatan: ' + esc(p.catatan) + '</span>') +
      (canRetry ? ' <button class="btn ghost sm" data-retry="' + esc(p.eid || '') + '">Proses ulang</button>' : '') + '</td></tr>';
  }).join('');
}

/* ---- the screen ---- */
function pgSetting() {
  if (!S.user || S.user.role !== 'ADMIN') { $('#page').innerHTML = pageH('Jalur & tandon', '', '') + '<div class="empty">Khusus admin.</div>'; return; }
  $('#page').innerHTML = pageH('Jalur & tandon', 'Berlaku langsung di Transfer, Penerimaan dan laporan. Jalur yang tidak dipakai: nonaktifkan.', '') +
    '<div class="card"><h3><span>Tandon (maintank)</span><span class="tools"><button class="btn sm" id="stNew">+ Tandon</button></span></h3><div class="tbl-wrap" id="stTbl"><div class="empty">Memuat…</div></div></div>' +
    '<div class="card"><h3><span>Jalur</span><span class="tools"><button class="btn sm" id="sjNew">+ Jalur</button></span></h3><div class="tbl-wrap" id="sjTbl"><div class="empty">Memuat…</div></div></div>' +
    '<div class="card"><h3><span>Aplikasi lapangan (Fuel SS6)</span></h3><div id="apBox"><div class="empty">Memuat…</div></div></div>';
  var st = { tandon: [], jalur: [] };
  var yn = function (b) { return b ? '1' : '0'; };
  var draw = function () {
    $('#stTbl').innerHTML = '<table class="dense"><thead><tr><th>Kode</th><th>Keterangan</th><th class="r">Kapasitas (L)</th><th>Kode tera</th><th>Tabel tera</th><th class="c">Urut</th><th>Jalur default</th><th class="c">Status</th><th></th></tr></thead><tbody>' + (settingTandonRows(st.tandon) || '<tr><td colspan="9" class="empty">Belum ada tandon</td></tr>') + '</tbody></table>';
    $('#sjTbl').innerHTML = '<table class="dense"><thead><tr><th>Jalur</th><th>Nama tampil</th><th>Tandon default</th><th class="c">Transfer</th><th class="c">Bongkar</th><th class="r">Flow awal sekarang</th><th class="c">Dipakai</th><th class="c">Urut</th><th class="c">Status</th><th></th></tr></thead><tbody>' + (settingJalurRows(st.jalur) || '<tr><td colspan="9" class="empty">Belum ada jalur</td></tr>') + '</tbody></table>';
    $('#stTbl').querySelectorAll('[data-et]').forEach(function (b) { b.onclick = function () { tandonForm(st.tandon[+b.dataset.et]); }; });
    $('#sjTbl').querySelectorAll('[data-ej]').forEach(function (b) { b.onclick = function () { jalurForm(st.jalur[+b.dataset.ej]); }; });
  };
  var load = function () {
    return run('apiSettingGet', S.token).then(function (r) { st = r; draw(); }).catch(fail);
  };
  var refreshAll = function () { F.init = null; return fuInit().then(load); };   // forms + lists pick up the change immediately

  var tandonForm = function (r) {
    var isNew = !r; r = r || { aktif: true };
    modal(isNew ? 'TANDON BARU' : 'EDIT TANDON ' + r.kode,
      '<div class="tf"><div class="tf-sec"><div class="tf-g2">' +
        fldH('xK', 'Kode tandon', r.kode || '', { ph: 'contoh FS16' }) + fldH('xT', 'Keterangan', r.keterangan || 'Maintank', {}) + '</div>' +
      '<div class="tf-g3 mt">' + fldH('xC', 'Kapasitas (liter)', r.kapasitas || '', { num: 1, ph: '545000' }) + fldH('xTr', 'Kode tera', r.kode_tera || '', { ph: 'kosong = kode tandon' }) + fldH('xU', 'Urut', r.urut == null ? '' : r.urut, { num: 1, ph: 'otomatis' }) + '</div>' +
      '<div class="mt">' + segH('xA', 'Status', [['1', 'Aktif'], ['0', 'Nonaktif']], yn(r.aktif)) + '</div>' +
      (isNew ? '<p class="mu mt">Setelah dibuat, isi <b>Stock awal</b> di menu Stock Awal dan cek tabel tera-nya.</p>' : '') + '</div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="xSave">Simpan</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    if (!isNew) { $('#xK').readOnly = true; $('#xK').classList.add('auto'); }
    $('#xSave').onclick = function () {
      var b = this; b.disabled = true;
      run('apiSettingTandonSave', S.token, { kode: $('#xK').value, keterangan: $('#xT').value, kapasitas: $('#xC').value, kode_tera: $('#xTr').value, urut: $('#xU').value, aktif: $('#xA').value })
        .then(function (x) { closeModal(); toast('Tandon ' + x.kode + ' tersimpan'); return refreshAll(); })
        .catch(function (e) { b.disabled = false; toast('⚠ ' + e.message, 5000); });
    };
  };
  var jalurForm = function (r) {
    var isNew = !r; r = r || { aktif: true, transfer: true, bongkar: false };
    var tandon = st.tandon.filter(function (t) { return t.aktif || t.kode === r.tandon; }).map(function (t) { return [t.kode, t.kode + (t.keterangan ? ' · ' + t.keterangan : '') + (t.aktif ? '' : ' (nonaktif)')]; });
    modal(isNew ? 'JALUR BARU' : 'EDIT ' + r.kode,
      '<div class="tf"><div class="tf-sec"><div class="tf-g2">' + fldH('yK', 'Kode jalur', r.kode || '', { ph: 'contoh Jalur 8' }) + fldH('yN', 'Nama tampil', r.nama || '', { ph: 'kosong = kode' }) + '</div>' +
      '<div class="tf-g2 mt"><div class="field"><label for="yT">Tandon default</label><select id="yT">' + opt([['', '— tidak ada —']].concat(tandon), r.tandon || '') + '</select></div>' + fldH('yFm', 'Flow awal (setting admin)', r.fm_awal == null ? '' : r.fm_awal, { num: 1, ph: 'kosong = ikut flow akhir terakhir' }) + '</div>' +
      '<p class="mu mt">Isi hanya untuk jalur baru atau meter diganti/reset. Setelah itu otomatis lanjut dari flow akhir terakhir.</p>' +
      '<label class="mt" style="display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="yFmReset" style="margin-top:3px"><span>Meter direset / diganti (pakai flow awal ini mulai sekarang)</span></label>' +
      '<p class="mu">Centang hanya bila meter direset ke angka yang <b>sama</b> dengan flow awal di atas.</p>' +
      '<div class="tf-g2 mt">' + segH('yTr', 'Dipakai untuk transfer', [['1', 'Ya'], ['0', 'Tidak']], yn(r.transfer)) + segH('yB', 'Dipakai untuk bongkar', [['1', 'Ya'], ['0', 'Tidak']], yn(r.bongkar)) + '</div>' +
      '<div class="tf-g3 mt">' + fldH('yU', 'Urut', r.urut == null ? '' : r.urut, { num: 1, ph: 'otomatis' }) + segH('yA', 'Status', [['1', 'Aktif'], ['0', 'Nonaktif']], yn(r.aktif)) + fldH('yKet', 'Catatan', r.keterangan || '', {}) + '</div>' +
      '<p class="mu mt">Tandon default = isi otomatis kolom <b>Dari</b> di transfer baru. Jalur nonaktif tidak bisa dipakai input baru, data lama tetap.</p></div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="ySave">Simpan</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    if (!isNew) { $('#yK').readOnly = true; $('#yK').classList.add('auto'); }
    $('#ySave').onclick = function () {
      var b = this; b.disabled = true;
      run('apiSettingJalurSave', S.token, { kode: $('#yK').value, nama: $('#yN').value, tandon: $('#yT').value, transfer: $('#yTr').value, bongkar: $('#yB').value, urut: $('#yU').value, aktif: $('#yA').value, keterangan: $('#yKet').value, fm_awal: $('#yFm').value, fm_awal_reset: $('#yFmReset').checked })
        .then(function (x) { closeModal(); toast(x.kode + ' tersimpan'); return refreshAll(); })
        .catch(function (e) { b.disabled = false; toast('⚠ ' + e.message, 5000); });
    };
  };
  var drawApp = function (d) {
    var c = d.cfg || {}, s = c.shift || {}, k = d.stats || {};
    $('#apBox').innerHTML = '<div class="tf"><div class="tf-sec"><div class="tf-g2">' +
        '<div class="field"><label>Alamat server (URL Web App)</label><input id="apUrl" readonly class="auto" value="' + esc(d.url) + '" onclick="this.select()"></div>' +
        '<div class="field"><label>Kode rahasia</label><input id="apKey" readonly class="auto" value="' + esc(d.key || '(belum diatur di server)') + '" onclick="this.select()"></div></div>' +
        '<p class="mu mt">Di tiap HP: buka <b>Spreadsheet</b> di aplikasi, isi <b>URL Web App</b> dan <b>Kode rahasia</b> di atas, tekan <b>TES &amp; SIMPAN</b>. Kode rahasia jangan dibagikan ke luar tim.</p></div>' +
      '<div class="tf-sec"><div class="tf-lb">Pengaturan yang dibaca aplikasi dan server</div><div class="tf-g3">' +
        fldH('apTol', 'Toleransi flowmeter vs tera (%)', c.toleransi, { num: 1 }) + fldH('apS1', 'Shift 1 mulai (JJ:MM)', s.s1 || '', { ph: '05:00' }) + fldH('apS2', 'Shift 2 mulai (JJ:MM)', s.s2 || '', { ph: '17:00' }) + '</div>' +
      '<div class="tf-g3 mt">' + fldH('apJd', 'Jeda deteksi kembar (menit)', c.jedaKembar, { num: 1 }) + segH('apBk', 'Blokir kiriman kembar', [['1', 'Ya'], ['0', 'Tidak']], c.blokirKembar ? '1' : '0') + '<div class="field"><label>&nbsp;</label><button class="btn" id="apSave">Simpan</button></div></div>' +
      '<div class="tf-g3 mt">' + segH('apHold', 'Tahan input penerimaan', [['1', 'Ya'], ['0', 'Tidak']], c.tahanPenerimaan ? '1' : '0') + '<div class="field"><label>&nbsp;</label><p class="mu" style="margin:0">Ya = input penerimaan baru ditolak (web dan aplikasi). Data lama tetap bisa dilihat dan diedit.</p></div></div>' +
      '<div class="tf-g3 mt">' + segH('apHoldBBM', 'Tahan input BBM', [['1', 'Ya'], ['0', 'Tidak']], c.tahanBBM ? '1' : '0') + '<div class="field"><label>&nbsp;</label><p class="mu" style="margin:0">Ya = input Isi BBM dari aplikasi masuk sheet INPUT TAHAN dulu, diteruskan ke SS6 setelah admin approve.</p></div>' +
      '<div class="field"><label>Antrean review BBM</label><p class="mu" style="margin:0" id="apBbmCount">' + esc((k.bbm && k.bbm.menunggu) || 0) + ' menunggu review' + ((k.bbm && k.bbm.gagal_sheet) ? ' · <b>' + esc(k.bbm.gagal_sheet) + '</b> gagal kirim ke sheet' : '') + '</p>' + ((k.bbm && k.bbm.gagal_sheet) ? '<button class="btn" id="apBbmResend" style="margin-top:6px">Kirim ulang ke Sheet</button>' : '') + '</div></div>' +
      '<p class="mu mt">Sebelum jam mulai shift 1, transfer dicatat shift 2 hari sebelumnya.</p></div>' +
      '<div class="tf-sec"><div class="tf-lb">Kiriman dari aplikasi</div><p class="mu">' + esc(k.events || 0) + ' event diterima · <b>' + esc(k.errors || 0) + '</b> tidak bisa diterapkan · ' + esc(k.notes || 0) + ' dengan catatan · ' + esc(k.devices || 0) + ' HP' + (k.last ? ' · terakhir ' + esc(k.last) : '') + '</p>' +
        ((d.problems || []).length ? '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Waktu</th><th>Jenis</th><th>Petugas</th><th>FT</th><th>Jalur</th><th>Masalah</th></tr></thead><tbody>' + settingProblemRows(d.problems) + '</tbody></table></div>'
          : '<div class="empty">Tidak ada kiriman bermasalah</div>') + '</div></div>';
    $('#apBox').querySelectorAll('.seg').forEach(function (sg) { sg.onclick = function (e) { var bt = e.target.closest('button'); if (!bt) return; sg.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === bt); }); var hi = $('#' + sg.dataset.for); if (hi) hi.value = bt.dataset.v; }; });
    $('#apSave').onclick = function () {
      var b = this; b.disabled = true;
      run('apiSettingAppSave', S.token, { toleransi: $('#apTol').value, jedaKembar: $('#apJd').value, blokirKembar: $('#apBk').value, tahanPenerimaan: $('#apHold').value, tahanBBM: $('#apHoldBBM').value, shift: { s1: $('#apS1').value, s2: $('#apS2').value } })
        .then(function () { toast('Pengaturan aplikasi tersimpan'); b.disabled = false; return loadApp(); })
        .catch(function (e) { b.disabled = false; toast('⚠ ' + e.message, 5000); });
    };
    $('#apBox').querySelectorAll('[data-retry]').forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        run('apiSettingSyncReprocess', S.token, b.dataset.retry)
          .then(function (x) { toast(x.ok ? 'Berhasil diproses, data masuk' : 'Masih gagal: ' + (x.error || ''), 6000); return loadApp(); })
          .catch(function (e) { b.disabled = false; toast('⚠ ' + e.message, 5000); });
      };
    });
    var rb = $('#apBbmResend');
    if (rb) rb.onclick = function () {
      var b = this; b.disabled = true;
      run('apiReviewBbmResend', S.token)
        .then(function (x) { toast('Terkirim ke sheet: ' + (x.sent || 0) + (x.failed && x.failed.length ? ' · gagal: ' + x.failed.length : '')); b.disabled = false; return loadApp(); })
        .catch(function (e) { b.disabled = false; toast('⚠ ' + e.message, 5000); });
    };
  };
  var loadApp = function () { return run('apiSettingSyncGet', S.token).then(drawApp).catch(fail); };
  $('#stNew').onclick = function () { tandonForm(null); };
  $('#sjNew').onclick = function () { jalurForm(null); };
  load(); loadApp();
}
