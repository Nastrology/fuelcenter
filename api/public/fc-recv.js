/* FuelCenter: the ONE receiving input.
 * The main page's PENERIMAAN form (recvForm in index.html) is used by everybody: ADMIN/SCM/GL (full rights) and by FUELMAN accounts the admin
 * ticked (users.boleh_terima) who log in in Receiving mode ("field receivers"; the server enforces their create-only / today-yesterday /
 * flow-chain / GL-approval rules in api/src/receiving.js). In the main app a Receiving session sees only Dashboard Tangki and lands
 * there. The old /terima page is only a redirect to "/?terima=1" (installed 9.4.3 apps still open that URL): that entry is the
 * receiving-input exception — the login screen offers Receiving mode only and a successful login lands on the receiving page.
 * Everything used here (S, F, run, modal, toast, recvForm, fuInit, goPage, ...) is global in the page and called at use time. */

var FCTERIMA = false, FCAUTO = false;
/** entry lewat /terima (?terima=1): satu-satunya pintu input penerimaan di aplikasi utama */
function FCterimaUrl() { try { return /(^|[?&])terima=1(&|$)/.test(location.search); } catch (e) { return false; } }
FCTERIMA = FCterimaUrl();

/** a ticked fuelman in Receiving mode (not ADMIN/SCM/GL) */
function FCfieldRecv() { return !!(window.S && S.user && S.user.role === 'FUELMAN' && S.mode === 'RECEIVING'); }
/** pages a mode may open: field receivers get Dashboard Tangki only, except via /terima where they get the receiving page */
function FCmodePages(base) { return FCfieldRecv() ? (FCterimaUrl() ? ['fu-recv'] : FCRCV_PAGES.map(function (x) { return x[0]; })) : base; }
/** menu khusus Mode Receiving di aplikasi utama: Dashboard Tangki, Ringkasan Penerimaan, Sounding & Stok Akhir maintank */
var FCRCV_PAGES = [['fu-tangki', 'Tangki'], ['fu-rcv-sum', 'Ringkasan'], ['fu-rcv-snd', 'Sounding']];
/** layar HP/tablet: sama dengan batas sidebar off-canvas di theme.css (max-width:900px) */
var FCNARROW_MQ = '(max-width:900px)';
function FCnarrow() { try { return !!(window.matchMedia && window.matchMedia(FCNARROW_MQ).matches); } catch (e) { return false; } }
/** field receivers: on a phone/tablet the phone layout of Transfer mode (full-screen modal, sticky buttons, no sidebar, menu tabs on the page);
 *  on a computer the normal layout with the sidebar (only their menus), so pages use the full width instead of a 600px column */
function FCbodyClasses() {
  var f = FCfieldRecv();
  document.body.classList.toggle('md-field', f);
  if (f) document.body.classList.toggle('md-trf', FCnarrow());
}
if (typeof window !== 'undefined' && window.matchMedia) {
  var FCmq = window.matchMedia(FCNARROW_MQ), FCmqCh = function () { if (FCfieldRecv()) FCbodyClasses(); };
  if (FCmq.addEventListener) FCmq.addEventListener('change', FCmqCh); else if (FCmq.addListener) FCmq.addListener(FCmqCh);
}
function FCaddDays(ymd, n) { var d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/* ---------- entry from /terima (?terima=1) ---------- */
/** login screen: Receiving mode only */
function FCterimaLogin() {
  if (!FCTERIMA) return;
  document.querySelectorAll('#lgMode button').forEach(function (b) {
    if (b.dataset.v === 'RECEIVING') b.classList.add('on'); else { b.classList.remove('on'); b.style.display = 'none'; }
  });
  var lb = document.querySelector('.lg-mlb'); if (lb) lb.textContent = 'PENERIMAAN BBM · MODE RECEIVING';
}
/** the session cannot enter receivings: say why, end it, back to the login screen. Returns true when it refused. */
function FCterimaDeny(u) {
  if (!FCTERIMA || !u || u.terima) return false;
  var msg = u.role === 'FUELMAN' ? 'Akun Anda belum diizinkan input penerimaan. Minta admin mencentang di menu PENGGUNA.'
    : u.role === 'VIEWER' ? 'Akun ini hanya bisa melihat data, tidak bisa input penerimaan.'
    : 'Akun ini terkunci di Mode ' + u.mode + ' dan tidak bisa input penerimaan. Minta admin mengubah mode akun.';
  logout(true);
  var e = document.querySelector('#lerr'); if (e) { e.style.color = ''; e.textContent = msg; }
  return true;
}
/** enterApp hook: "?terima=1" logins land on the receiving page (input); a field receiver in the main app lands on
 *  Dashboard Tangki, the only menu of mode Receiving. Returns true when it took over. */
function FCrecvEnter() {
  var field = FCfieldRecv(), terima = FCterimaUrl();
  if (!field && !terima) return false;
  FCTERIMA = false;
  if (terima) {
    FCAUTO = field;
    fuInit().then(function () { goPage('fu-recv'); }).catch(fail);
    if (!field && S.mode === 'GENERAL') setTimeout(function () { loadMonth('').catch(function () {}); }, 400);   // dashboard data, General only
    return true;
  }
  FCAUTO = false;
  fuInit().then(function () { goPage('fu-tangki'); }).catch(fail);
  return true;
}

/* ---------- last jalur/tandon (phone convenience) and drafts ---------- */
function FClastGet() { try { return JSON.parse(localStorage.getItem('fcrecv_last:' + S.user.nrp) || '{}') || {}; } catch (e) { return {}; } }
var FCDRAFT_IDS = ['pTGL', 'pSH', 'pTR', 'pDO', 'pDOC', 'pPO', 'pNP', 'pDRV', 'pTD', 'pTB', 'pVIS', 'pDEN', 'pTMP', 'pJL', 'pST', 'pJ1', 'pJ2', 'pKET', 'pSF', 'pEF'];
function FCdraftKey() { return 'fcrecv_draft:' + (S.user ? S.user.nrp : ''); }
function FCdraftRead() { try { return JSON.parse(localStorage.getItem(FCdraftKey()) || 'null'); } catch (e) { return null; } }
function FCdraftDrop() { try { localStorage.removeItem(FCdraftKey()); } catch (e) { /* ignore */ } }
/** after a successful save (recvForm calls it): remember jalur/tandon, drop the draft */
function FCrecvSaved(rec) {
  if (!FCfieldRecv()) return;
  try { localStorage.setItem('fcrecv_last:' + S.user.nrp, JSON.stringify({ jalur: rec.JALUR, storage: rec.STORAGE })); } catch (e) { /* ignore */ }
  FCdraftDrop();
}

/** a new receiving as the phone starts it: date/shift from the WITA clock (shift 1 05:00-16:59, before 05:00 = yesterday's shift 2), last jalur/tandon if still offered */
function FCrecvNew() {
  var h = new Date(Date.now() + 8 * 3600e3).getUTCHours(), t = fuToday(), last = FClastGet();
  recvForm({ TANGGAL: h < 5 ? FCaddDays(t, -1) : t, SHIFT: h >= 5 && h < 17 ? 1 : 2, VISUAL: 'BERSIH',
    JALUR: JALUR_RCV.indexOf(last.jalur) >= 0 ? last.jalur : '', STORAGE: mtCodes().indexOf(last.storage) >= 0 ? last.storage : '' });
}

/* ---------- the receiving page of a field receiver: new form + own recent receivings (no table, no edit/delete) ---------- */
function FCpgRecvField() {
  var t = fuToday(), y = FCaddDays(t, -1);
  $('#page').innerHTML = pageH('PENERIMAAN', 'Tanggal hari ini atau kemarin. Edit data lewat admin.', '<button class="btn ghost" id="rvClose">Stok akhir shift</button> <button class="btn-add" id="rvAdd"><i>+</i>Form Penerimaan</button>') + FCdraftCard() +
    '<div class="card"><h3><span>PENERIMAAN SAYA (hari ini &amp; kemarin)</span><span class="tools"><button class="btn ghost sm" id="rvReload">Muat ulang</button></span></h3><div id="rvMine"><div class="empty">Memuat…</div></div></div>' +
    '<div id="rvRekap"></div>';
  $('#rvAdd').onclick = FCrecvNew;
  FCdraftLoad();
  $('#rvClose').onclick = function () { tgClosingForm(); };
  FCrecvRekap(t);
  $('#rvReload').onclick = function () { pgRecv(); };
  if (FCAUTO) { FCAUTO = false; setTimeout(FCrecvNew, 0); }
  var me = String(S.user.name), v = function (x) { return x === '' || x == null ? '-' : n0(x); };
  run('apiFuelList', S.token, 'PENERIMAAN', FCaddDays(t, -30), t).then(function (rows) {
    if (S.page !== 'fu-recv') return;
    F.recvRows = rows;     // transportir suggestions of the form
    var mine = rows.filter(function (r) { return String(r.CREATED_BY) === me && String(r.CREATED_AT || '').slice(0, 10) >= y; })
      .sort(function (a, b) { return String(b.CREATED_AT).localeCompare(String(a.CREATED_AT)); });
    $('#rvMine').innerHTML = mine.length ? mine.map(function (r) {
      var red = r.ANALISA && r.ANALISA.merah;
      return '<div class="mt-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="overflow-wrap:anywhere">' + esc(r.NO_DOKUMEN || '-') + ' · ' + esc(r.NOPOL || '') + '</b>' +
        '<span class="bq ' + (red ? 'bad' : 'ok') + '">' + (red ? 'MERAH' : 'OK') + '</span></div>' +
        '<div class="mu">' + esc(r.TANGGAL) + ' · Shift ' + esc(r.SHIFT) + ' · ' + esc(r.JALUR || '-') + ' → ' + esc(r.STORAGE || '') + '</div>' +
        '<div class="mu">Qty flow ' + v(r.QTY_FLOW) + ' L · vol tera ' + v(r.VOL_TERA) + ' L · deviasi ' + (r.DEV_ACT === '' || r.DEV_ACT == null ? '-' : n0(r.DEV_ACT) + ' L (' + fpct(r.LOST_PCT) + ')') + '</div></div>';
    }).join('') : '<div class="empty">Belum ada penerimaan yang Anda input hari ini atau kemarin.</div>';
  }).catch(function (e) { var b = $('#rvMine'); if (b) b.innerHTML = '<div class="empty">Daftar tidak bisa dimuat: ' + esc(e.message) + '</div>'; });
}

/** rekap penerimaan hari ini (semua penerima, semua tandon): total, per transportir, per jalur. Sumber sama dengan Dashboard Tangki. */
function FCrecvRekap(t) {
  run('apiTangkiDash', S.token, { from: t, to: t, shift: '' }).then(function (d) {
    var box = $('#rvRekap'); if (!box || S.page !== 'fu-recv') return;
    box.innerHTML = tgRecvBlock(d && d.penerimaan, 'hari ini');
  }).catch(function (e) { var box = $('#rvRekap'); if (box) box.innerHTML = '<div class="card"><div class="empty">Rekap penerimaan tidak bisa dimuat: ' + esc(e.message) + '</div></div>'; });
}

/* ---------- recvForm hooks (called by the page's receiving form) ---------- */
/** data unit master is admin-only: field receivers are told to ask the admin instead of opening the unit editor (the server refuses them anyway) */
function FCunitForm(u, after) {
  if (FCfieldRecv()) { toast('Data unit hanya bisa ditambah/diubah admin. Hubungi admin.', 4500); return; }
  dtUnitForm(u, after);
}
/** after the form is built: field receivers get the today/yesterday date limit and a draft kept on the phone (survives a dropped connection / expired session) */
function FCrecvForm(r) {
  var M = document.querySelector('#modalRoot'), tf = M && M.querySelector('.tf'), tgl = M && M.querySelector('#pTGL'), t = fuToday();
  if (!tf || !tgl) return;
  if (window.innerWidth <= 600) {   // phone width
    // this form is taller than the screen: a bottom-aligned (flex-end) sheet would push its top above the screen where it cannot be scrolled to
    var bg = M.querySelector('.modal-bg'); if (bg) bg.style.alignItems = 'flex-start';
  }
  if (!FCfieldRecv()) return;
  tgl.max = t; tgl.min = FCaddDays(t, -1);
  if (r && r.ID) return;
  var get = function (id) { return M.querySelector('#' + id); };
  var d = r && r._DRAFT_ID ? null : FCdraftRead();   // membuka draft server: isian HP tidak menimpa draft itu
  if (d && ['pDOC', 'pNP', 'pDO', 'pTD', 'pTB', 'pEF', 'pDRV', 'pKET', 'pDEN'].some(function (k) { return d[k]; })) {
    var touched = [];
    FCDRAFT_IDS.forEach(function (id) {
      var el = get(id); if (!el || d[id] == null || d[id] === '') return;
      var sg = M.querySelector('.seg[data-for="' + id + '"]');
      if (sg) { var hit = null; sg.querySelectorAll('button').forEach(function (b) { if (String(b.dataset.v) === String(d[id])) hit = b; }); if (!hit) return; sg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b === hit); }); }
      if (id === 'pTGL' && (d[id] < tgl.min || d[id] > tgl.max)) return;
      if (id === 'pSF' && el.readOnly) return;
      el.value = d[id]; touched.push(el);
    });
    touched.sort(function (a, b) { return (b.id === 'pJL') - (a.id === 'pJL'); }).forEach(function (el) { el.dispatchEvent(new Event('input', { bubbles: true })); });
    var b = document.createElement('div');
    b.setAttribute('style', 'margin:0 0 12px;padding:10px 12px;border-radius:10px;background:#fff7e6;color:#8a5200;font-size:13px;line-height:1.4');
    b.textContent = 'Isian yang belum tersimpan dipulihkan' + (d._at ? ' (' + new Date(d._at).toLocaleString('id-ID') + ')' : '') + '. ';
    var x = document.createElement('a'); x.href = '#'; x.textContent = 'Buang isian ini'; x.setAttribute('style', 'text-decoration:underline');
    x.onclick = function (e) { e.preventDefault(); FCdraftDrop(); closeModal(); FCrecvNew(); };
    b.appendChild(x); tf.insertBefore(b, tf.firstChild);
  }
  tf.addEventListener('input', function () {
    var o = { _at: Date.now() };
    FCDRAFT_IDS.forEach(function (id) { var el = get(id); if (el) o[id] = el.value; });
    try { localStorage.setItem(FCdraftKey(), JSON.stringify(o)); } catch (e) { /* storage full / blocked */ }
  });
}

/* ---------- Mode Receiving: tab antar menu penerima (sidebar disembunyikan di layout HP penerima lapangan) ---------- */
function FCrcvTabs(cur) {
  if (!FCfieldRecv() || FCterimaUrl()) return '';
  return '<div class="seg rcv-tabs" role="tablist" aria-label="Menu penerima" style="display:flex;margin:0 0 12px">' + FCRCV_PAGES.map(function (x) {
    return '<button type="button" role="tab" data-rcv-go="' + x[0] + '" aria-selected="' + (x[0] === cur) + '"' + (x[0] === cur ? ' class="on"' : '') + ' style="flex:1">' + esc(x[1]) + '</button>';
  }).join('') + '</div>';
}
if (typeof document !== 'undefined') document.addEventListener('click', function (e) {
  var b = e.target && e.target.closest && e.target.closest('[data-rcv-go]');
  if (!b || b.classList.contains('on')) return;
  e.preventDefault(); goPage(b.dataset.rcvGo);
});
/** STAFF/VIEWER yang login Mode Receiving: menu penerima hanya untuk penerima lapangan (guard backend sama) */
function FCrcvDeny(title) {
  if (S.mode !== 'RECEIVING' || tgFieldReceiver()) return false;
  $('#page').innerHTML = pageH(title, 'Mode Receiving khusus penerima lapangan.') +
    '<div class="card"><div class="empty" role="alert">Akun ini bukan penerima lapangan.<br>Login ulang dengan Mode General.</div></div>';
  return true;
}

/* ---------- Ringkasan Penerimaan (khusus Mode Receiving): total per jalur, per PO, per transportir, deviasi per PO ----------
 * GET /api/reports/penerimaan-ringkas. Volume = qty flow. Deviasi DO = qty flow - qty DO; deviasi tera = vol. tera - qty flow;
 * persen tertimbang qty flow. Draft penerimaan tidak ikut dihitung. */
var FCRS = { data: null, key: '' };
function FCrsState() {
  if (!F.rsState) F.rsState = { preset: 'month', from: fuMonth() + '-01', to: fuToday(), jalur: '', transportir: '', storage: '', po: '' };
  return F.rsState;
}
function FCrsRange(p) {
  var t = fuToday();
  if (p === 'today') return [t, t];
  if (p === 'yesterday') return [FCaddDays(t, -1), FCaddDays(t, -1)];
  if (p === '7d') return [FCaddDays(t, -6), t];
  return [fuMonth() + '-01', t];
}
function FCrsPct(v) { return v == null || !isFinite(v) ? '-' : (v > 0 ? '+' : '') + Number(v).toFixed(2).replace('.', ',') + '%'; }
function FCrsDevL(v, nn) { return !nn ? '<span class="mu">-</span>' : dev(v) + ' L'; }
function FCrsBad(p) { return p != null && Math.abs(p) > FAME.dev * 100; }
function FCrsTbl(head, rows, foot, empty) {
  return '<div class="tbl-wrap"><table class="dense"><thead><tr>' + head + '</tr></thead><tbody>' +
    (rows || '<tr><td colspan="9" class="empty">' + esc(empty || 'Belum ada penerimaan') + '</td></tr>') + '</tbody>' + (rows && foot ? '<tfoot>' + foot + '</tfoot>' : '') + '</table></div>';
}
function FCpgRcvSum() {
  if (FCrcvDeny('Ringkasan Penerimaan')) return;
  var st = FCrsState(), D = FCRS.data, O = (D && D.options) || { jalur: [], transportir: [], storage: [], po: [] };
  var presets = [['today', 'Hari ini'], ['yesterday', 'Kemarin'], ['7d', '7 hari'], ['month', 'Bulan ini']];
  var sel = function (id, lab, list, v) {
    var L = list.slice(); if (v && L.indexOf(v) < 0) L.unshift(v);
    return uiFld(lab, '<select id="' + id + '"><option value="">Semua</option>' + opt(L, v) + '</select>');
  };
  var n = ['jalur', 'transportir', 'storage', 'po'].filter(function (k) { return st[k]; }).length;
  $('#page').innerHTML = FCrcvTabs('fu-rcv-sum') +
    pageH('Ringkasan Penerimaan', 'Total per jalur, per PO, per transportir dan deviasi per PO. Volume = qty flow.', '<button type="button" class="btn ghost" id="rsReload">Muat ulang</button>') +
    uiFilter({ aria: 'Filter ringkasan penerimaan',
      presets: '<div class="seg rd-presets" role="group" aria-label="Preset rentang tanggal">' + presets.map(function (p) {
        return '<button type="button" data-rs-preset="' + p[0] + '" class="' + (st.preset === p[0] ? 'on' : '') + '" aria-pressed="' + (st.preset === p[0]) + '">' + p[1] + '</button>';
      }).join('') + '</div>',
      fields: [uiFld('Dari', '<input type="date" id="rsFrom" value="' + st.from + '" max="' + fuToday() + '">'), uiFld('Sampai', '<input type="date" id="rsTo" value="' + st.to + '" max="' + fuToday() + '">'),
        sel('rsJl', 'Jalur', O.jalur, st.jalur), sel('rsTr', 'Transportir', O.transportir, st.transportir), sel('rsSt', 'Tandon', O.storage, st.storage), sel('rsPo', 'PO', O.po, st.po)],
      tools: n ? '<button type="button" class="btn ghost sm" id="rsClear">Hapus filter (' + n + ')</button>' : '',
      meta: 'Rentang ' + sdate(st.from) + ' – ' + sdate(st.to) + ' · maks. 93 hari' }) +
    '<div id="rsBody"><div class="empty">Memuat…</div></div>';
  var load = function () { FCRS.data = null; FCpgRcvSum(); };
  $('#rsReload').onclick = load;
  $('#page').querySelectorAll('[data-rs-preset]').forEach(function (b) {
    b.onclick = function () { var r = FCrsRange(b.dataset.rsPreset); st.preset = b.dataset.rsPreset; st.from = r[0]; st.to = r[1]; load(); };
  });
  var dateCh = function () { var a = $('#rsFrom').value, b = $('#rsTo').value || a; if (!a) return; if (b < a) b = a; st.from = a; st.to = b; st.preset = 'custom'; load(); };
  $('#rsFrom').onchange = dateCh; $('#rsTo').onchange = dateCh;
  [['rsJl', 'jalur'], ['rsTr', 'transportir'], ['rsSt', 'storage'], ['rsPo', 'po']].forEach(function (x) {
    $('#' + x[0]).onchange = function () { st[x[1]] = this.value; load(); };
  });
  if ($('#rsClear')) $('#rsClear').onclick = function () { st.jalur = st.transportir = st.storage = st.po = ''; load(); };
  var key = [st.from, st.to, st.jalur, st.transportir, st.storage, st.po].join('|');
  if (D && FCRS.key === key) { FCrsBody(D); return; }
  FCRS.key = key;
  run('apiRecvRingkas', S.token, { from: st.from, to: st.to, jalur: st.jalur, transportir: st.transportir, storage: st.storage, po: st.po }).then(function (d) {
    if (S.page !== 'fu-rcv-sum' || FCRS.key !== key) return;
    FCRS.data = d; FCpgRcvSum();
  }).catch(function (e) { var b = $('#rsBody'); if (b) b.innerHTML = '<div class="card"><div class="empty">Ringkasan tidak bisa dimuat: ' + esc(e.message) + '</div></div>'; });
}
function FCrsBody(d) {
  var T = d.total || {}, box = $('#rsBody'); if (!box) return;
  var pc = function (p) { return '<span class="' + (FCrsBad(p) ? 'neg' : '') + '">' + FCrsPct(p) + '</span>'; };
  var porsi = function (x) { return tgPct(x.sharePct); };
  var grpRows = function (list) {
    return (list || []).map(function (x) {
      return '<tr><td><b>' + esc(x.label) + '</b></td><td class="r num">' + n0(x.ritase) + '</td><td class="r num">' + n0(x.volume) + '</td><td class="r num">' + n0(x.qtyDo) + '</td><td class="r num">' + porsi(x) + '</td></tr>';
    }).join('');
  };
  var grpHead = function (lab) { return '<th>' + lab + '</th><th class="r">Ritase</th><th class="r">Volume (L)</th><th class="r">Qty DO (L)</th><th class="r">Porsi</th>'; };
  var tot = '<tr><td>TOTAL</td><td class="r num">' + n0(T.ritase) + '</td><td class="r num">' + n0(T.volume) + '</td><td class="r num">' + n0(T.qtyDo) + '</td><td></td></tr>';
  var poRows = (d.perPo || []).map(function (x) {
    return '<tr><td class="mono"><b>' + esc(x.label) + '</b></td><td>' + esc((x.transportir || []).join(', ')) + '</td><td class="r num">' + n0(x.ritase) + '</td><td class="r num">' + n0(x.volume) + '</td><td class="r num">' + n0(x.qtyDo) + '</td><td class="r num">' + porsi(x) + '</td><td class="nowrap">' + esc(x.awal ? tgShortDate(x.awal) : '-') + (x.akhir && x.akhir !== x.awal ? ' – ' + esc(tgShortDate(x.akhir)) : '') + '</td></tr>';
  }).join('');
  var devRows = (d.deviasiPo || []).map(function (x) {
    return '<tr><td class="mono"><b>' + esc(x.label) + '</b></td><td class="r num">' + n0(x.volume) + '</td><td class="r">' + FCrsDevL(x.devDo, x.devDoN) + '</td><td class="r">' + pc(x.devDoPct) + '</td><td class="r">' + FCrsDevL(Math.round(x.devTera), x.devTeraN) + '</td><td class="r">' + pc(x.devTeraPct) + '</td><td class="r num">' + (x.lewatBatas ? '<span class="neg">' + n0(x.lewatBatas) + '</span>' : '0') + ' / ' + n0(x.ritase) + '</td></tr>';
  }).join('');
  var devTot = '<tr><td>TOTAL</td><td class="r num">' + n0(T.volume) + '</td><td class="r">' + FCrsDevL(T.devDo, T.devDoN) + '</td><td class="r">' + pc(T.devDoPct) + '</td><td class="r">' + FCrsDevL(Math.round(T.devTera || 0), T.devTeraN) + '</td><td class="r">' + pc(T.devTeraPct) + '</td><td class="r num">' + n0(T.lewatBatas) + ' / ' + n0(T.ritase) + '</td></tr>';
  box.innerHTML =
    '<div class="kpis k3">' + kpiU('Total penerimaan', n0(T.volume), 'L', n0(T.ritase) + ' ritase · Qty DO ' + n0(T.qtyDo) + ' L') +
      kpiU('Deviasi DO', FCrsPct(T.devDoPct), '', T.devDoN ? dev(T.devDo) + ' L (qty flow − qty DO)' : 'belum ada data', FCrsBad(T.devDoPct) ? 'bad' : '') +
      kpiU('Lewat batas 0,30%', n0(T.lewatBatas), 'ritase', 'Deviasi tera ' + FCrsPct(T.devTeraPct), T.lewatBatas ? 'bad' : 'ok') + '</div>' +
    '<div class="tg-rk"><div class="card"><h3>Per jalur</h3>' + FCrsTbl(grpHead('Jalur'), grpRows(d.perJalur), tot) + '</div>' +
      '<div class="card"><h3>Per transportir / vendor</h3>' + FCrsTbl(grpHead('Transportir'), grpRows(d.perTransportir), tot) + '</div></div>' +
    '<div class="card"><h3>Per PO</h3>' + FCrsTbl('<th>PO</th><th>Transportir</th><th class="r">Ritase</th><th class="r">Volume (L)</th><th class="r">Qty DO (L)</th><th class="r">Porsi</th><th>Tanggal</th>', poRows,
      '<tr><td colspan="2">TOTAL</td><td class="r num">' + n0(T.ritase) + '</td><td class="r num">' + n0(T.volume) + '</td><td class="r num">' + n0(T.qtyDo) + '</td><td colspan="2"></td></tr>') + '</div>' +
    '<div class="card"><h3>Deviasi per PO</h3><p class="mu" style="margin:0 0 8px">Deviasi DO = qty flow − qty DO. Deviasi tera = vol. tera − qty flow. Persen dari qty flow; merah bila lewat 0,30%. Urut dari deviasi DO terbesar.</p>' +
      FCrsTbl('<th>PO</th><th class="r">Volume (L)</th><th class="r">Dev. DO</th><th class="r">Dev. DO %</th><th class="r">Dev. tera</th><th class="r">Dev. tera %</th><th class="r">Lewat batas</th>', devRows, devTot, 'Belum ada deviasi pada rentang ini') + '</div>';
}

/* ---------- Sounding & Stok Akhir maintank (khusus Mode Receiving): semua maintank aktif (FS11–FS15) dalam satu halaman ----------
 * Backend sama dengan tombol "Stok akhir shift" (POST /api/closing, tabel fs_soundings): shift sekarang atau shift sebelumnya,
 * liter dari tabel tera (qty manual hanya bila tera belum ada). Bedanya: semua maintank diisi sekaligus, bukan satu per satu. */
function FCpgRcvSnd() {
  if (FCrcvDeny('Sounding & Stok Akhir')) return;
  $('#page').innerHTML = FCrcvTabs('fu-rcv-snd') + pageH('Sounding & Stok Akhir', 'Sounding akhir shift semua maintank. Liter dihitung dari tabel tera.', '<button type="button" class="btn ghost" id="snReload">Muat ulang</button>') +
    '<div id="snBody"><div class="empty">Memuat…</div></div>';
  $('#snReload').onclick = FCpgRcvSnd;
  run('apiClosingInfo', S.token).then(function (I) {
    if (S.page !== 'fu-rcv-snd') return;
    FCsndDraw(I, F.sndSlot || 0);
  }).catch(function (e) { var b = $('#snBody'); if (b) b.innerHTML = '<div class="card"><div class="empty">Data maintank tidak bisa dimuat: ' + esc(e.message) + '</div></div>'; });
}
function FCsndDraw(I, si) {
  var sl = [I.slots.now, I.slots.prev], s = sl[si] || sl[0], mt = I.maintank || [], box = $('#snBody'); if (!box) return;
  if (!mt.length) { box.innerHTML = '<div class="card"><div class="empty">Belum ada maintank aktif.</div></div>'; return; }
  var hit = function (m) { return (I.rows || []).filter(function (r) { return r.storage === m && r.tanggal === s.tanggal && Number(r.shift) === Number(s.shift); })[0]; };
  var dv = function (v) { return v == null || v === '' ? '' : String(v); };
  var rows = mt.map(function (m, i) {
    var h = hit(m);
    return '<div class="mt-card" data-mt="' + esc(m) + '"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>' + esc(m) + '</b>' +
      (h ? '<span class="bq ok" title="' + esc(h.updated_by_name || h.created_by_name || '') + '">Sudah diisi · ' + tgLit(h.qty) + '</span>' : '<span class="bq">Belum diisi</span>') + '</div>' +
      '<div class="tf-g3 mt">' + fldH('snS' + i, 'Sounding (cm)', dv(h && h.sounding), { num: 1, ph: '0' }) + fldH('snT' + i, 'Temp (°C)', dv(h && h.temp != null ? h.temp : (F.lastTemp || '')), { num: 1, ph: '31' }) +
      fldH('snQ' + i, 'Qty (L) manual', '', { num: 1, ph: 'otomatis dari tera' }) + '</div>' + fldH('snK' + i, 'Keterangan', h && h.keterangan || '', { ph: 'opsional' }) + '</div>';
  }).join('');
  box.innerHTML = '<div class="card"><div class="field"><label for="snSl">Shift</label><select id="snSl">' + sl.map(function (x, i) {
      return '<option value="' + i + '"' + (i === si ? ' selected' : '') + '>' + esc(tgShortDate(x.tanggal) + ' · shift ' + x.shift + (i === 0 ? ' (sekarang)' : ' (sebelumnya)')) + '</option>'; }).join('') + '</select></div>' +
    '<div class="hint">Isi sounding maintank yang sudah diukur. Qty manual hanya bila tabel tera maintank belum ada. Maintank yang kosong tidak disimpan.</div></div>' +
    '<div class="snd-g">' + rows + '</div><div class="card" style="display:flex;justify-content:flex-end"><button type="button" class="btn" id="snSave">Simpan semua</button></div>';
  $('#snSl').onchange = function () { F.sndSlot = +this.value; FCsndDraw(I, F.sndSlot); };
  $('#snSave').onclick = function () {
    var b = this, list = [];
    mt.forEach(function (m, i) {
      var sv = num($('#snS' + i).value);
      if (sv === '') return;
      list.push({ storage: m, tanggal: s.tanggal, shift: s.shift, sounding: sv, temp: num($('#snT' + i).value), qty: num($('#snQ' + i).value), keterangan: $('#snK' + i).value });
    });
    if (!list.length) { toast('Isi sounding minimal satu maintank.', 3500); return; }
    var t0 = list.filter(function (x) { return x.temp !== ''; })[0]; if (t0) F.lastTemp = t0.temp;
    b.disabled = true;
    var ok = [], bad = [];
    list.reduce(function (p, rec) {
      return p.then(function () {
        return run('apiClosingSave', S.token, rec).then(function (x) { ok.push(rec.storage + ' ' + n0(x.saved.qty) + ' L' + (x.qty_sumber === 'manual' ? ' (manual)' : '')); })
          .catch(function (e) { bad.push(rec.storage + ': ' + e.message); });
      });
    }, Promise.resolve()).then(function () {
      if (bad.length) toast((ok.length ? 'Tersimpan: ' + ok.join(', ') + '. ' : '') + 'Gagal: ' + bad.join(' · '), 9000);
      else toast('Tersimpan: ' + ok.join(', '), 6000);
      if (S.page === 'fu-rcv-snd') FCpgRcvSnd();
    });
  };
}

/* ---------- Draft penerimaan di server (POST/GET/DELETE /api/recv-draft): form boleh disimpan walau belum lengkap.
 * Draft tidak masuk total, laporan, stok atau sync; hilang otomatis saat penerimaan disimpan final. ---------- */
var FCDRAFT_KEYS = ['TANGGAL', 'SHIFT', 'TRANSPORTIR', 'DRIVER', 'NOPOL', 'NO_DOKUMEN', 'NO_PO', 'KAPASITAS', 'TERA_DEPAN', 'TERA_BELAKANG', 'VISUAL', 'DENSITY', 'TEMP', 'JALUR', 'STORAGE', 'JAM_START', 'JAM_STOP', 'START_FLOW', 'END_FLOW', 'KETERANGAN'];
function FCdraftPick(d) { var o = {}; FCDRAFT_KEYS.forEach(function (k) { if (d[k] != null && String(d[k]).trim() !== '') o[k] = String(d[k]).trim(); }); return o; }
/** tombol "Simpan draft" di form penerimaan baru: id draft lama ikut agar draft yang sama diperbarui */
function FCdraftSave(r, d, btn) {
  btn.disabled = true;
  run('apiRecvDraftSave', S.token, r._DRAFT_ID || '', FCdraftPick(d)).then(function () {
    closeModal(); FCdraftDrop(); toast('Draft tersimpan. Lanjutkan dari daftar Draft penerimaan.', 4500); pgRecv();
  }).catch(function (e) { btn.disabled = false; toast('⚠ ' + e.message, 5000); });
}
/** kartu daftar draft di halaman Penerimaan (penerima lapangan: draft sendiri; staf: semua) */
function FCdraftCard() { return '<div class="card" id="rvDraftCard"><h3><span>DRAFT PENERIMAAN (belum disimpan final)</span></h3><div id="rvDraft"><div class="empty">Memuat…</div></div></div>'; }
function FCdraftLoad() {
  run('apiRecvDraftList', S.token).then(function (rows) {
    var box = $('#rvDraft'); if (!box || S.page !== 'fu-recv') return;
    var card = $('#rvDraftCard');
    if (!rows.length) { if (card) card.classList.add('hidden'); return; }
    if (card) card.classList.remove('hidden');
    box.innerHTML = rows.map(function (x, i) {
      var d = x.data || {};
      return '<div class="mt-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b style="overflow-wrap:anywhere">' +
        esc(d.NO_DOKUMEN || 'Tanpa no dokumen') + ' · ' + esc(d.NOPOL || '-') + '</b><span class="nowrap"><button type="button" class="btn sm" data-dro="' + i + '">Lanjutkan</button> ' +
        (x.milik_saya || FCdraftStaff() ? '<button type="button" class="btn ghost sm" data-drd="' + i + '">Hapus</button>' : '') + '</span></div>' +
        '<div class="mu">' + esc(d.TANGGAL || '-') + (d.SHIFT ? ' · Shift ' + esc(d.SHIFT) : '') + ' · ' + esc(d.TRANSPORTIR || '-') + ' · PO ' + esc(d.NO_PO || '-') + ' · ' + esc(d.JALUR || '-') + ' → ' + esc(d.STORAGE || '-') + '</div>' +
        '<div class="mu">Disimpan ' + esc(new Date(x.updated_at).toLocaleString('id-ID')) + ' oleh ' + esc(x.updated_by_name || x.created_by_name || '') + '</div></div>';
    }).join('');
    box.querySelectorAll('[data-dro]').forEach(function (b) { b.onclick = function () { var x = rows[+b.dataset.dro]; recvForm(Object.assign({ VISUAL: 'BERSIH' }, x.data, { _DRAFT_ID: x.id })); }; });
    box.querySelectorAll('[data-drd]').forEach(function (b) {
      b.onclick = function () {
        var x = rows[+b.dataset.drd];
        confirmBox('Hapus draft?', 'Draft ' + ((x.data && x.data.NO_DOKUMEN) || 'tanpa no dokumen') + ' dihapus permanen.', function () {
          run('apiRecvDraftDelete', S.token, x.id).then(function () { toast('Draft dihapus'); FCdraftLoad(); }).catch(function (e) { toast('⚠ ' + e.message, 5000); });
        });
      };
    });
  }).catch(function (e) { var b = $('#rvDraft'); if (b) b.innerHTML = '<div class="empty">Draft tidak bisa dimuat: ' + esc(e.message) + '</div>'; });
}
function FCdraftStaff() { return !!(S.user && ['ADMIN', 'SCM', 'GL'].indexOf(S.user.role) >= 0 && S.mode !== 'TRANSFER'); }
