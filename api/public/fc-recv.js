/* FuelCenter: the ONE receiving input.
 * The main page's PENERIMAAN form (recvForm in index.html) is used by everybody: ADMIN/SCM/GL (full rights) and by FUELMAN accounts the admin
 * ticked (users.boleh_terima) who log in in Receiving mode ("field receivers"; the server enforces their create-only / today-yesterday /
 * flow-chain / GL-approval rules in api/src/receiving.js). In the main app a Receiving session lands on Dashboard Tangki and can
 * open Input Penerimaan, Ringkasan, and Sounding from the same Receiving menu. The old /terima page is only a redirect to
 * "/?terima=1" (installed 9.4.3 apps still open that URL): that entry keeps the direct receiving-input landing for compatibility.
 * Everything used here (S, F, run, modal, toast, recvForm, fuInit, goPage, ...) is global in the page and called at use time. */

var FCTERIMA = false, FCAUTO = false;
/** entry lewat /terima (?terima=1): pintu langsung lama ke input penerimaan; web utama juga membuka input dari menu Receiving */
function FCterimaUrl() { try { return /(^|[?&])terima=1(&|$)/.test(location.search); } catch (e) { return false; } }
FCTERIMA = FCterimaUrl();

/** a ticked fuelman in Receiving mode (not ADMIN/SCM/GL) */
function FCfieldRecv() { return !!(window.S && S.user && S.user.role === 'FUELMAN' && S.mode === 'RECEIVING'); }
/** pages a mode may open: field receivers get every Receiving page in the main app; /terima stays input-only */
function FCmodePages(base) { return FCfieldRecv() ? ['fu-recv','fu-trf','fu-nonpo','fu-tangki','fu-flow','fu-rcv-snd','fu-closing'] : base; }
/** menu khusus Mode Receiving di aplikasi utama: Dashboard Tangki, Input Penerimaan, Ringkasan, Sounding & Stok Akhir */
var FCRCV_PAGES = [['fu-recv', 'PENERIMAAN SOLAR'], ['fu-trf', 'TRANSFER STOCK'], ['fu-nonpo', 'NON-PO'], ['fu-tangki', 'DASHBOARD'], ['fu-rcv-snd', 'SOUNDING AKHIR']];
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
 *  Dashboard Tangki and can open Input Penerimaan from the Receiving menu. Returns true when it took over. */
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
var FCDRAFT_IDS = ['pTGL', 'pSH', 'pTR', 'pDO', 'pDOC', 'pPO', 'pNP', 'pDRV', 'pTD', 'pTB', 'pVIS', 'pDEN', 'pTMP', 'pJL', 'pST', 'pJ1', 'pJ2', 'pKET', 'pSF', 'pEF', 'pQF'];
function FCdraftKey() { return 'fcrecv_draft:' + (S.user ? S.user.nrp : ''); }
function FCdraftRead() { try { return JSON.parse(localStorage.getItem(FCdraftKey()) || 'null'); } catch (e) { return null; } }
function FCdraftDrop() { try { localStorage.removeItem(FCdraftKey()); } catch (e) { /* ignore */ } }
/** after a successful save (recvForm calls it): remember jalur/tandon, drop the draft */
function FCrecvSaved(rec) {
  if (!FCfieldRecv()) return;
  try { localStorage.setItem('fcrecv_last:' + S.user.nrp, JSON.stringify({ jalur: rec.JALUR, storage: rec.STORAGE })); } catch (e) { /* ignore */ }
  FCdraftDrop();
}

/** a new receiving as the phone starts it: date/shift from the WITA clock (shift 1 05:00-16:59, before 05:00 = yesterday's shift 2);
 *  tandon mengikuti setting tandon aktif jalur itu (server), bukan isian terakhir di HP */
function FCrecvNew() {
  var h = new Date(Date.now() + 8 * 3600e3).getUTCHours(), t = fuToday(), last = FClastGet();
  var jl = JALUR_RCV.indexOf(last.jalur) >= 0 ? last.jalur : (JALUR_RCV[0] || '');
  var st = typeof jalurTandonOf === 'function' ? jalurTandonOf(jl) : '';
  recvForm({ TANGGAL: h < 5 ? FCaddDays(t, -1) : t, SHIFT: h >= 5 && h < 17 ? 1 : 2, VISUAL: 'BERSIH',
    JALUR: jl, STORAGE: mtCodes().indexOf(st) >= 0 ? st : (mtCodes().indexOf(last.storage) >= 0 ? last.storage : '') });
}

/* ---------- setting tandon aktif per jalur (penerima lapangan): Jalur 5/6/7 -> FS11–FS15, tersimpan di server ---------- */
var FCTANDON_JALUR = ['Jalur 5', 'Jalur 6', 'Jalur 7'];
var FCTANDON_FS = ['FS11', 'FS12', 'FS13', 'FS14', 'FS15'];
var FCTANDON_TRF_JALUR = ['Jalur 1', 'Jalur 2', 'Jalur 3'];
function FCtandonSectionHtml(title, jalurList, offered, editable) {
  var fs = FCTANDON_FS.filter(function (c) { return mtCodes().indexOf(c) >= 0; });
  if (!fs.length) fs = FCTANDON_FS;
  var rows = jalurList.filter(function (j) { return offered.indexOf(j) >= 0; }).map(function (j) {
    var cur = typeof jalurTandonOf === 'function' ? jalurTandonOf(j) : '';
    return '<div class="field"><label>' + esc(j) + ' — maintank</label><select data-tandon-jalur="' + esc(j) + '" aria-label="Tandon aktif ' + esc(j) + '"' + (editable ? '' : ' disabled') + '>' +
      '<option value="">— pilih tandon —</option>' + opt(fs, cur) + '</select></div>';
  }).join('');
  if (!rows) return '';
  return '<div class="tf-sec"><div class="tf-lb">' + title + '</div><div class="tf-g3">' + rows + '</div></div>';
}
function FCtandonGearHtml(kind) {
  return '<div style="display:flex;justify-content:flex-end;margin:0 0 8px"><button type="button" class="btn ghost sm" data-tandon-gear="' + kind + '" title="Setting tandon aktif" aria-label="Setting tandon aktif">' +
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg></button></div>';
}
function FCtandonAktifHtml() {
  if (!FCfieldRecv()) return '';
  return FCtandonGearHtml('penerimaan');
}
/** gear di dashboard bongkaran: penerima lapangan dan admin Mode General */
function FCtandonDashboardHtml() {
  var admin = !!(window.S && S.user && ['ADMIN', 'SCM', 'GL'].indexOf(S.user.role) >= 0 && S.mode === 'GENERAL');
  if (!FCfieldRecv() && !admin) return '';
  return FCtandonGearHtml('dashboard');
}
/** tandon aktif pengeluaran/transfer Jalur 1/2/3: fuelman Mode Transfer, penerima lapangan, dan admin Mode General */
function FCtandonTransferHtml() {
  if (!(window.S && S.user && (FCfieldRecv() || (S.user.role === 'FUELMAN' && S.mode === 'TRANSFER') ||
    (['ADMIN', 'SCM', 'GL'].indexOf(S.user.role) >= 0 && S.mode === 'GENERAL')))) return '';
  return FCtandonGearHtml('transfer');
}
function FCtandonGearOpen(kind) {
  var admin = ['ADMIN', 'SCM', 'GL'].indexOf(S.user.role) >= 0 && S.mode === 'GENERAL';
  var canTrf = admin || FCfieldRecv() || (S.user.role === 'FUELMAN' && S.mode === 'TRANSFER');
  var canRcv = admin || FCfieldRecv();
  var body = FCtandonSectionHtml('Jalur Transfer', FCTANDON_TRF_JALUR, JALUR_TRF, canTrf) +
    FCtandonSectionHtml('Jalur Penerimaan', FCTANDON_JALUR, JALUR_RCV, canRcv);
  modal('Setting tandon aktif', '<div class="tf">' + body + '</div>', '<span class="sp"></span><button class="btn" data-close>Selesai</button>');
  FCtandonAktifBind();
}
function FCtandonAktifBind() {
  document.querySelectorAll('[data-tandon-gear]').forEach(function (b) { b.onclick = function () { FCtandonGearOpen(b.dataset.tandonGear); }; });
  document.querySelectorAll('[data-tandon-jalur]').forEach(function (sel) {
    sel.onchange = function () {
      var jalur = sel.dataset.tandonJalur, tandon = sel.value;
      if (!tandon) return;
      var prev = typeof jalurTandonOf === 'function' ? jalurTandonOf(jalur) : '';
      sel.disabled = true;
      run('apiSettingJalurTandon', S.token, { jalur: jalur, tandon: tandon }).then(function (x) {
        if (typeof JALUR_CFG !== 'undefined' && JALUR_CFG[x.jalur]) JALUR_CFG[x.jalur].tandon = x.tandon;
        ((F.init && F.init.jalur) || []).forEach(function (j) { if (j.kode === x.jalur) j.tandon = x.tandon; });
        sel.disabled = false;
        toast(x.jalur + ' → ' + x.tandon + ' tersimpan');
      }).catch(function (e) { sel.value = prev; sel.disabled = false; toast('⚠ ' + e.message, 5000); });
    };
  });
}

/* ---------- 4 tombol rata halaman Penerimaan penerima lapangan (2026-12-27):
 * atas Form Penyedotan + Form Non-PO, bawah Sounding Akhir + Form Penerimaan Solar.
 * Grid 2x2, semua tombol lebar & tinggi sama, sisi kiri-kanan-atas-bawah rata. ---------- */
function FCrcvNow() {
  var h = new Date(Date.now() + 8 * 3600e3).getUTCHours(), t = fuToday();
  return { TANGGAL: h < 5 ? FCaddDays(t, -1) : t, SHIFT: h >= 5 && h < 17 ? 1 : 2 };
}
function FCrcvBtn4Html() {
  return '<div class="rcv-btn4">' +
    '<button type="button" class="btn-add" id="rvSedot"><i>+</i>Form Penyedotan</button>' +
    '<button type="button" class="btn-add" id="rvNonPo"><i>+</i>Form Non-PO</button>' +
    '<button type="button" class="btn-add" id="rvSnd"><i>◐</i>Sounding Akhir</button>' +
    '<button type="button" class="btn-add" id="rvAdd"><i>+</i>Form Penerimaan Solar</button></div>';
}
function FCrcvBtn4Bind() {
  var sedot = $('#rvSedot'), np = $('#rvNonPo'), snd = $('#rvSnd'), add = $('#rvAdd');
  if (sedot) sedot.onclick = function () { var n = FCrcvNow(); nonpoForm({ TANGGAL: n.TANGGAL, SHIFT: n.SHIFT, JENIS: 'PASOK', SUMBER: 'UNIT' }); };
  if (np) np.onclick = function () { var n = FCrcvNow(); nonpoForm({ TANGGAL: n.TANGGAL, SHIFT: n.SHIFT, JENIS: 'TRANSFER', SUMBER: 'BIB' }); };
  if (snd) snd.onclick = FCsoundingModal;
  if (add) add.onclick = FCrecvNew;
}

/* ---------- the receiving page of a field receiver: new form + own recent receivings with a clear Edit button ---------- */
function FCpgRecvField() {
  var t = fuToday(), y = FCaddDays(t, -1);
  $('#page').innerHTML = FCrcvTabs('fu-recv') + pageH('PENERIMAAN SOLAR', '', FCrcvBtn4Html()) + FCtandonAktifHtml() + FCdraftSatuCard() +
    '<div class="card"><h3><span>PENERIMAAN SAYA (hari ini &amp; kemarin)</span><span class="tools"><button class="btn ghost sm" id="rvReload">Muat ulang</button></span></h3><div id="rvMine"><div class="empty">Memuat…</div></div></div>' +
    '';
  FCrcvBtn4Bind();
  FCtandonAktifBind();
  FCdraftLoad(); FCnpDraftLoad();
  $('#rvReload').onclick = function () { pgRecv(); };
  if (FCAUTO) { FCAUTO = false; setTimeout(FCrecvNew, 0); }
  var me = String(S.user.name), v = function (x) { return x === '' || x == null ? '-' : n0(x); };
  run('apiFuelList', S.token, 'PENERIMAAN', FCaddDays(t, -30), t).then(function (rows) {
    if (S.page !== 'fu-recv') return;
    F.recvRows = rows;     // transportir suggestions of the form
    var mine = rows.filter(function (r) { return String(r.CREATED_BY) === me && String(r.CREATED_AT || '').slice(0, 10) >= y; })
      .sort(function (a, b) { return String(b.CREATED_AT).localeCompare(String(a.CREATED_AT)); });
    $('#rvMine').innerHTML = mine.length ? mine.map(function (r, i) {
      var red = r.ANALISA && r.ANALISA.merah;
      return '<div class="mt-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="overflow-wrap:anywhere">' + esc(r.NO_DOKUMEN || '-') + ' · ' + esc(r.NOPOL || '') + '</b>' +
        '<span class="bq ' + (red ? 'bad' : 'ok') + '">' + (red ? 'MERAH' : 'OK') + '</span></div>' +
        (r.APPROVAL_GL ? '<div class="mu">Approval GL ' + esc(r.APPROVAL_GL) + ' · ' + esc(r.APPROVAL_STATUS || 'MENUNGGU') + '</div>' : '') +
        '<div class="mu">' + esc(r.TANGGAL) + ' · Shift ' + esc(r.SHIFT) + ' · ' + esc(r.JALUR || '-') + ' → ' + esc(r.STORAGE || '') + '</div>' +
        '<div class="mu">Qty flow ' + v(r.QTY_FLOW) + ' L · vol tera ' + v(r.VOL_TERA) + ' L · deviasi ' + (r.DEV_ACT === '' || r.DEV_ACT == null ? '-' : n0(r.DEV_ACT) + ' L (' + fpct(r.LOST_PCT) + ')') + '</div>' + '<div style="margin-top:8px"><button type="button" class="btn ghost sm" data-rv-mine-edit="' + i + '">Edit</button></div></div>';
    }).join('') : '<div class="empty">Belum ada penerimaan yang Anda input hari ini atau kemarin.</div>';
    document.querySelectorAll('[data-rv-mine-edit]').forEach(function (b) { b.onclick = function () { recvForm(mine[+b.dataset.rvMineEdit]); }; });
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
/** field receivers may add/edit DATA UNIT from the receiving form and the Unit page (the server checks boleh_terima again) */
function FCunitForm(u, after) {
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
  if (!FCfieldRecv()) return '';
  return '<div class="seg rcv-tabs" role="tablist" aria-label="Menu penerima" style="display:flex;margin:0 0 12px">' + FCRCV_PAGES.map(function (x) {
    return '<button type="button" role="tab" data-rcv-go="' + x[0] + '" aria-selected="' + (x[0] === cur) + '"' + (x[0] === cur ? ' class="on"' : '') + ' style="flex:1">' + esc(x[1]) + '</button>';
  }).join('') + '</div>';
}
if (typeof document !== 'undefined') document.addEventListener('click', function (e) {
  var b = e.target && e.target.closest && e.target.closest('[data-rcv-go]');
  if (!b || b.classList.contains('on')) return;
  e.preventDefault();
  if (typeof modeOk === 'function' && !modeOk(b.dataset.rcvGo)) { toast('⚠ Akun ini bukan penerima lapangan, dashboard tidak bisa dibuka. Minta admin mencentang boleh terima di menu PENGGUNA.', 5000); return; }
  goPage(b.dataset.rcvGo);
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
      meta: '' }) +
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
  var simple = function (list, lab) {
    var rows = (list || []).map(function (x) {
      return '<tr><td><b>' + esc(lab ? lab(x.label) : x.label) + '</b></td><td class="r num">' + n0(x.volume) + ' L</td></tr>';
    }).join('');
    return FCrsTbl('<th></th><th class="r">Volume</th>', rows, '');
  };
  var hari = d.perHari || [], half = Math.ceil(hari.length / 2);
  var M = d.poPerHari || { tanggal: [], rows: [] };
  var poHead = '<th>No PO</th>' + M.tanggal.map(function (t) { return '<th class="r">' + esc(tgShortDate(t)) + '</th>'; }).join('') + '<th class="r">Total (L)</th>';
  var poRows = (M.rows || []).map(function (x) {
    return '<tr><td class="mono"><b>' + esc(x.po) + '</b></td>' + M.tanggal.map(function (t) {
      var v = x.perTanggal[t]; return '<td class="r num">' + (v ? n0(v) : '<span class="mu">-</span>') + '</td>';
    }).join('') + '<td class="r num"><b>' + n0(x.total) + '</b></td></tr>';
  }).join('');
  var poFoot = '<tr><td>TOTAL</td>' + M.tanggal.map(function (t) {
    var v = hari.filter(function (x) { return x.label === t; })[0];
    return '<td class="r num">' + n0(v ? v.volume : 0) + '</td>';
  }).join('') + '<td class="r num">' + n0(T.volume) + '</td></tr>';
  box.innerHTML =
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px">' +
      '<div class="card"><h3>Per jalur</h3>' + simple(d.perJalur) + '</div>' +
      '<div class="card"><h3>Per vendor</h3>' + simple(d.perTransportir) + '</div>' +
      '<div class="card"><h3>Per shift</h3>' + simple(d.perShift) + '</div></div>' +
    '<div class="card"><h3>Historical per hari</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:0 24px">' +
      '<div>' + simple(hari.slice(0, half), tgShortDate) + '</div>' +
      '<div>' + simple(hari.slice(half), tgShortDate) + '</div></div></div>' +
    '<div class="card"><h3>Total penerimaan per PO per hari</h3>' + FCrsTbl(poHead, poRows, poFoot) + '</div>';
}

/** ringkasan di dalam Dashboard penerima: rentang mengikuti filter Dashboard, tanpa filter/kartu dobel */
function FCrsEmbed(from, to) {
  var box = $('#rsBody'); if (!box) return;
  var key = from + '|' + to;
  if (FCRS.data && FCRS.key === key) { FCrsBody(FCRS.data); return; }
  FCRS.key = key;
  run('apiRecvRingkas', S.token, { from: from, to: to, jalur: '', transportir: '', storage: '', po: '' }).then(function (d) {
    if (S.page !== 'fu-tangki' || FCRS.key !== key) return;
    FCRS.data = d; FCrsBody(d);
  }).catch(function (e) { var b = $('#rsBody'); if (b) b.innerHTML = '<div class="card"><div class="empty">Ringkasan tidak bisa dimuat: ' + esc(e.message) + '</div></div>'; });
}

/* ---------- Sounding & Stok Akhir maintank (khusus Mode Receiving): semua maintank aktif (FS11–FS15) dalam satu halaman ----------
 * Backend sama dengan tombol "Stok akhir shift" (POST /api/closing, tabel fs_soundings): shift sekarang atau shift sebelumnya,
 * liter dari tabel tera (qty manual hanya bila tera belum ada). Bedanya: semua maintank diisi sekaligus, bukan satu per satu. */
function FCpgRcvSnd() {
  if (FCrcvDeny('Sounding Akhir')) return;
  $('#page').innerHTML = FCrcvTabs('fu-rcv-snd') + pageH('Sounding Akhir', '', '<button type="button" class="btn ghost" id="snReload">Muat ulang</button>') +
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
  /* nilai awal tiap baris seperti yang tampil: pembanding "tidak diubah" saat Simpan semua.
   * Qty lama ikut ditampilkan di kolom manual (backend tidak mengirim qty_sumber, jadi qty tera pun tampil di sini);
   * baris yang tidak diubah tidak dikirim ulang, supaya qty manual lama tidak tertimpa hitungan tera. */
  var awal = mt.map(function (m) {
    var h = hit(m);
    return { h: h || null, sounding: dv(h && h.sounding), temp: dv(h && h.temp != null ? h.temp : (F.lastTemp || '')),
      qty: dv(h && h.qty), keterangan: (h && h.keterangan) || '' };
  });
  var rows = mt.map(function (m, i) {
    var h = awal[i].h;
    return '<div class="mt-card" data-mt="' + esc(m) + '"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>' + esc(m) + '</b>' +
      (h ? '<span class="bq ok" title="' + esc(h.updated_by_name || h.created_by_name || '') + '">Sudah diisi · ' + tgLit(h.qty) + '</span>' : '<span class="bq">Belum diisi</span>') + '</div>' +
      '<div class="tf-g3 mt">' + fldH('snS' + i, 'Sounding (cm)', awal[i].sounding, { num: 1, ph: '0' }) + fldH('snT' + i, 'Temp (°C)', awal[i].temp, { num: 1, ph: '31' }) +
      fldH('snQ' + i, 'Qty (L) manual', awal[i].qty, { num: 1, ph: 'otomatis dari tera' }) + '</div>' + fldH('snK' + i, 'Keterangan', awal[i].keterangan, { ph: 'opsional' }) + '</div>';
  }).join('');
  box.innerHTML = '<div class="card"><div class="field"><label for="snSl">Shift</label><select id="snSl">' + sl.map(function (x, i) {
      return '<option value="' + i + '"' + (i === si ? ' selected' : '') + '>' + esc(tgShortDate(x.tanggal) + ' · shift ' + x.shift + (i === 0 ? ' (sekarang)' : ' (sebelumnya)')) + '</option>'; }).join('') + '</select></div>' +
    '</div>' +
    '<div class="snd-g">' + rows + '</div><div class="card" style="display:flex;justify-content:flex-end"><button type="button" class="btn" id="snSave">Simpan semua</button></div>';
  $('#snSl').onchange = function () { F.sndSlot = +this.value; FCsndDraw(I, F.sndSlot); };
  $('#snSave').onclick = function () {
    var b = this, list = [], sama = function (a, v) { return num(a) === num(v); };
    mt.forEach(function (m, i) {
      var elS = $('#snS' + i), elT = $('#snT' + i), elQ = $('#snQ' + i), elK = $('#snK' + i);
      if (!elS || !elT || !elQ || !elK) return;
      var a = awal[i], sv = num(elS.value);
      if (sv === '') {
        /* sounding baris lama dikosongkan = hapus. Backend: apiFuelDelete SOUNDING hanya untuk ADMIN/SCM/GL
         * Mode General; penerima lapangan ditolak server dan kegagalannya tampil, data lama tetap ada. */
        if (a.h && a.h.id) list.push({ storage: m, hapusId: a.h.id });
        return;
      }
      var tv = num(elT.value), qv = num(elQ.value), kv = elK.value;
      /* tidak diubah sama sekali: jangan kirim ulang (qty manual lama tidak tertimpa tera, updated_by tidak berubah) */
      if (a.h && sama(a.sounding, sv) && sama(a.temp, tv) && sama(a.qty, qv) && String(a.keterangan).trim() === String(kv).trim()) return;
      /* sounding/temp diubah tapi qty masih qty lama: kosongkan qty agar tera menghitung ulang (atau server minta
       * qty manual bila tera tidak ada), bukan menyimpan qty basi sebagai manual */
      if (a.h && qv !== '' && sama(a.qty, qv) && (!sama(a.sounding, sv) || !sama(a.temp, tv))) qv = '';
      list.push({ storage: m, tanggal: s.tanggal, shift: s.shift, sounding: sv, temp: tv, qty: qv, keterangan: kv });
    });
    if (!list.length) {
      toast(awal.some(function (a) { return a.h; }) ? 'Tidak ada perubahan, data lama tetap.' : 'Isi sounding minimal satu maintank.', 3500);
      return;
    }
    var t0 = list.filter(function (x) { return x.temp !== '' && x.temp != null; })[0]; if (t0) F.lastTemp = t0.temp;
    b.disabled = true;
    var ok = [], bad = [];
    list.reduce(function (p, rec) {
      return p.then(function () {
        if (rec.hapusId) return run('apiFuelDelete', S.token, 'SOUNDING', rec.hapusId)
          .then(function () { ok.push(rec.storage + ' dihapus'); })
          .catch(function (e) { bad.push(rec.storage + ' tidak terhapus: ' + e.message); });
        return run('apiClosingSave', S.token, rec).then(function (x) { ok.push(rec.storage + ' ' + n0(x.saved.qty) + ' L' + (x.qty_sumber === 'manual' ? ' (manual)' : '')); })
          .catch(function (e) { bad.push(rec.storage + ': ' + e.message); });
      });
    }, Promise.resolve()).then(function () {
      if (bad.length) toast((ok.length ? 'Tersimpan: ' + ok.join(', ') + '. ' : '') + 'Gagal: ' + bad.join(' · '), 9000);
      else toast('Tersimpan: ' + ok.join(', '), 6000);
      if (S.page === 'fu-rcv-snd') FCpgRcvSnd(); else b.disabled = false;
    });
  };
}

/* ---------- Draft penerimaan di server (POST/GET/DELETE /api/recv-draft): form boleh disimpan walau belum lengkap.
 * Draft tidak masuk total, laporan, stok atau sync; hilang otomatis saat penerimaan disimpan final. ---------- */
var FCDRAFT_KEYS = ['TANGGAL', 'SHIFT', 'TRANSPORTIR', 'DRIVER', 'NOPOL', 'NO_DOKUMEN', 'NO_PO', 'KAPASITAS', 'TERA_DEPAN', 'TERA_BELAKANG', 'VISUAL', 'DENSITY', 'TEMP', 'JALUR', 'STORAGE', 'JAM_START', 'JAM_STOP', 'START_FLOW', 'END_FLOW', 'KETERANGAN', 'STO_ROWS'];
function FCdraftPick(d) { var o = {}; FCDRAFT_KEYS.forEach(function (k) { if (d[k] != null && String(d[k]).trim() !== '') o[k] = String(d[k]).trim(); }); return o; }
/** tombol "Simpan draft" di form penerimaan baru: id draft lama ikut agar draft yang sama diperbarui */
function FCdraftSave(r, d, btn) {
  btn.disabled = true;
  var files = [[1, '#pFotoFlow'], [2, '#pFotoSample'], [3, '#pFotoBa']].map(function (x) {
    var el = $(x[1]); return [x[0], el && el.files && el.files[0]];
  }).filter(function (x) { return x[1]; });
  run('apiRecvDraftSave', S.token, r._DRAFT_ID || '', FCdraftPick(d), files.length > 0).then(function (saved) {
    r._DRAFT_ID = saved.id;   // foto gagal: Simpan draft lagi memperbarui draft yang sama, bukan membuat baru
    return FCfotoUnggah('/api/recv-draft/' + saved.id + '/foto/', files);
  }).then(function () {
    closeModal(); FCdraftDrop(); toast('Draft tersimpan' + (files.length ? ' dengan foto' : '') + '. Lanjutkan dari daftar Draft penerimaan.', 4500); pgRecv();
  }).catch(function (e) {
    btn.disabled = false;
    toast('⚠ ' + e.message + (r._DRAFT_ID ? ' Draft data tersimpan; foto lama tetap ada, coba Simpan draft lagi.' : ''), 7000);
  });
}
/** kartu daftar draft di halaman Penerimaan (draft bersama antar akun receiving) */
function FCdraftCard() { return '<div class="card" id="rvDraftCard"><h3><span>DRAFT PENERIMAAN (belum disimpan final)</span></h3><div id="rvDraft"><div class="empty">Memuat…</div></div></div>'; }
/** draft Penerimaan + Non-PO jadi satu kartu di halaman Penerimaan (2026-12-27); kartu tampil kalau salah satu ada isinya */
var FCDRAFT_SATU = { recv: null, np: null };
function FCdraftSatuCard() {
  FCDRAFT_SATU = { recv: null, np: null };
  return '<div class="card" id="draftSatuCard"><h3><span>DRAFT PENERIMAAN + NON-PO (belum disimpan final)</span></h3><div id="rvDraft"><div class="empty">Memuat…</div></div><div id="npDraft"></div></div>';
}
function FCdraftSatuSync() {
  var card = $('#draftSatuCard'); if (!card) return;
  card.classList.toggle('hidden', FCDRAFT_SATU.recv === 0 && FCDRAFT_SATU.np === 0);
}
function FCdraftLoad() {
  run('apiRecvDraftList', S.token).then(function (rows) {
    var box = $('#rvDraft'); if (!box || S.page !== 'fu-recv') return;
    var satu = $('#draftSatuCard'), card = $('#rvDraftCard');
    if (satu) { FCDRAFT_SATU.recv = rows.length; FCdraftSatuSync(); if (!rows.length) { box.innerHTML = ''; return; } }
    else if (!rows.length) { if (card) card.classList.add('hidden'); return; }
    else if (card) card.classList.remove('hidden');
    box.innerHTML = rows.map(function (x, i) {
      var d = x.data || {};
      return '<div class="mt-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b style="overflow-wrap:anywhere">' +
        esc(d.NO_DOKUMEN || 'Tanpa no dokumen') + ' · ' + esc(d.NOPOL || '-') + '</b><span class="nowrap"><button type="button" class="btn sm" data-dro="' + i + '">Lanjutkan</button> ' +
        '<button type="button" class="btn ghost sm" data-drd="' + i + '">Hapus</button>' + '</span></div>' +
        '<div class="mu">' + esc(d.TANGGAL || '-') + (d.SHIFT ? ' · Shift ' + esc(d.SHIFT) : '') + ' · ' + esc(d.TRANSPORTIR || '-') + ' · PO ' + esc(d.NO_PO || '-') + ' · ' + esc(d.JALUR || '-') + ' → ' + esc(d.STORAGE || '-') + '</div>' +
        '<div class="mu">Foto bukti ' + Number(x.foto_count || 0) + '/3 · Disimpan ' + esc(new Date(x.updated_at).toLocaleString('id-ID')) + ' oleh ' + esc(x.updated_by_name || x.created_by_name || '') + '</div></div>';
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

/* ---------- Draft Non-PO di server (tabel draft yang sama, FORM=NONPO): form Non-PO boleh disimpan
 * dulu walau belum lengkap, dilanjutkan akun receiving lain, hilang saat disimpan final. ---------- */
var FCNP_DRAFT_KEYS = ['FORM', 'TANGGAL', 'SHIFT', 'JENIS', 'DARI', 'KE', 'JALUR', 'FLOW_AWAL', 'FLOW_AKHIR', 'QTY',
  'NO_DOKUMEN', 'SUMBER', 'UNIT_SUMBER', 'ALASAN', 'KETERANGAN', 'REV_GL', 'FLOW_PREV', 'REV_ALASAN', 'KATEGORI', 'TRX'];
function FCnpDraftCard() { return '<div class="card hidden" id="npDraftCard"><h3><span>DRAFT NON-PO (belum disimpan final)</span></h3><div id="npDraft"></div></div>'; }
function FCnpDraftLoad() {
  run('apiRecvDraftList', S.token, 'NONPO').then(function (rows) {
    var box = $('#npDraft'); if (!box || (S.page !== 'fu-nonpo' && S.page !== 'fu-recv')) return;
    var satu = $('#draftSatuCard'), card = $('#npDraftCard');
    if (satu) { FCDRAFT_SATU.np = rows.length; FCdraftSatuSync(); if (!rows.length) { box.innerHTML = ''; return; } }
    else if (!rows.length) { if (card) card.classList.add('hidden'); return; }
    else if (card) card.classList.remove('hidden');
    box.innerHTML = rows.map(function (x, i) {
      var d = x.data || {};
      return '<div class="mt-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b style="overflow-wrap:anywhere">' +
        esc(d.KATEGORI ? d.KATEGORI : npJenisLabel(d.JENIS || 'TRANSFER')) + ' · ' + esc(d.DARI || d.UNIT_SUMBER || '(luar)') + ' → ' + esc(d.KE || '-') + '</b><span class="nowrap"><button type="button" class="btn sm" data-npdo="' + i + '">Lanjutkan</button> ' +
        '<button type="button" class="btn ghost sm" data-npdd="' + i + '">Hapus</button></span></div>' +
        '<div class="mu">' + esc(d.TANGGAL || '-') + (d.SHIFT ? ' · Shift ' + esc(d.SHIFT) : '') + ' · ' + esc(d.JALUR || 'tanpa jalur') + (d.QTY ? ' · Qty ' + esc(d.QTY) + ' L' : '') + (d.NO_DOKUMEN ? ' · BA ' + esc(d.NO_DOKUMEN) : '') + (d.ALASAN ? ' · ' + esc(d.ALASAN) : '') + '</div>' +
        '<div class="mu">Foto ' + Number(x.foto_count || 0) + '/2 · Disimpan ' + esc(new Date(x.updated_at).toLocaleString('id-ID')) + ' oleh ' + esc(x.updated_by_name || x.created_by_name || '') + '</div></div>';
    }).join('');
    box.querySelectorAll('[data-npdo]').forEach(function (b) { b.onclick = function () { var x = rows[+b.dataset.npdo]; nonpoForm(Object.assign({}, x.data, { _DRAFT_ID: x.id, FOTO_ADA: Number(x.foto_count || 0) > 0, FOTO_SLOTS: x.foto_slots || [] })); }; });
    box.querySelectorAll('[data-npdd]').forEach(function (b) {
      b.onclick = function () {
        var x = rows[+b.dataset.npdd];
        confirmBox('Hapus draft?', 'Draft Non-PO ini dihapus permanen.', function () {
          run('apiRecvDraftDelete', S.token, x.id).then(function () { toast('Draft dihapus'); FCnpDraftLoad(); }).catch(function (e) { toast('⚠ ' + e.message, 5000); });
        });
      };
    });
  }).catch(function () { if ($('#draftSatuCard')) { FCDRAFT_SATU.np = 0; FCdraftSatuSync(); } var card = $('#npDraftCard'); if (card) card.classList.add('hidden'); });
}
/** tombol "Simpan draft" di form Non-PO baru: tanpa validasi final, foto yang sudah dipilih ikut tersimpan */
function FCnpDraftSave(r, rec, btn, photos) {
  btn.disabled = true;
  var data = { FORM: 'NONPO' };
  FCNP_DRAFT_KEYS.forEach(function (k) { if (rec[k] != null && String(rec[k]).trim() !== '') data[k] = String(rec[k]).trim(); });
  var slots = [1, 2, 3].filter(function (sl) { return photos && photos[sl]; });
  run('apiRecvDraftSave', S.token, r._DRAFT_ID || '', data, slots.length > 0).then(function (saved) {
    r._DRAFT_ID = saved.id;
    return Promise.all(slots.map(function (sl) {
      return fetch('/api/recv-draft/' + saved.id + '/foto/' + sl, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.token }, body: JSON.stringify({ image: photos[sl] }) })
        .then(function (rr) { if (!rr.ok) return rr.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || ('HTTP ' + rr.status)); }); });
    }));
  }).then(function () {
    closeModal(); toast('Draft Non-PO tersimpan' + (slots.length ? ' dengan foto' : '') + '. Lanjutkan dari daftar draft.', 4500); if (S.page === 'fu-recv') pgRecv(); else pgNonPo();
  }).catch(function (e) {
    btn.disabled = false;
    toast('⚠ ' + e.message + (r._DRAFT_ID ? ' Draft data tersimpan; coba Simpan draft lagi.' : ''), 7000);
  });
}

/* ---------- Laporan penerimaan akhir shift (gambar PNG) ---------- */
function FCrcvLaporan() {
  var today = fuToday(), now = new Date(), jam = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Makassar' }).format(now));
  var shift = (jam >= 6 && jam < 18) ? 1 : 2;
  modal('Laporan Penerimaan', '<div class="tf"><div class="tf-g3">' +
    fldH('lpTgl', 'Tanggal', today, { type: 'date' }) +
    '<div class="field"><label for="lpShift">Shift</label><select id="lpShift">' +
    '<option value="1"' + (shift === 1 ? ' selected' : '') + '>Shift 1</option>' +
    '<option value="2"' + (shift === 2 ? ' selected' : '') + '>Shift 2</option>' +
    '<option value="all">All Shift</option></select></div>' +
    '<div class="field"><label for="lpGL">GL Fuel</label><select id="lpGL"><option value="">— pilih GL —</option></select></div>' +
    '</div></div>' +
    '<div id="lpPrev" style="margin-top:12px;text-align:center"></div>',
    '<button type="button" class="btn ghost" id="lpShare">Bagikan</button> <button type="button" class="btn acc" id="lpDl">Download PNG</button>');
  /* elemen modal ini ditangkap sekali: callback async memeriksa elemen yang sama masih terpasang,
   * jadi modal yang sudah ditutup/diganti tidak disentuh dan hasil lama tidak menimpa pilihan baru */
  var elTgl = $('#lpTgl'), elShift = $('#lpShift'), elGL = $('#lpGL'), elPrev = $('#lpPrev'), elDl = $('#lpDl'), elShare = $('#lpShare');
  var blob = null, nama = '', seq = 0, prevUrl = '';
  var hidup = function () { return !!(elPrev && document.contains(elPrev)); };
  var sibuk = function (on) { if (elDl) elDl.disabled = on; if (elShare) elShare.disabled = on; };
  sibuk(true);
  var buat = function () {
    if (!hidup() || !elTgl || !elShift) return;
    var my = ++seq, tgl = elTgl.value, sh = elShift.value, gl = elGL ? elGL.value : '';
    blob = null; nama = ''; sibuk(true);   // PNG pilihan sebelumnya tidak boleh terunduh selagi yang baru dibuat
    elPrev.innerHTML = '<div class="empty">Membuat laporan…</div>';
    var kosong = function () { return []; };
    Promise.all([run('apiRecvRingkas', S.token, { from: tgl, to: tgl, shift: sh === 'all' ? '' : sh }),
      run('apiFuelList', S.token, 'PENERIMAAN', tgl, tgl).catch(kosong),
      run('apiFuelList', S.token, 'TRANSFER', tgl, tgl).catch(kosong),
      run('apiFuelList', S.token, 'NONPO', tgl, tgl).catch(kosong)]).then(function (x) {
      if (my !== seq || !hidup()) return;
      var d = x[0], flowRows = [];
      (x[1] || []).concat(x[2] || [], x[3] || []).forEach(function (r) { if (sh === 'all' || Number(r.SHIFT) === Number(sh)) flowRows.push(r); });
      d._flow = flowRows; d._gl = gl; d._maker = (S.user && S.user.name) || '';
      var cv = FCrcvLaporanCanvas(d, tgl, sh);
      var nm = 'Laporan-Penerimaan-' + tgl + '-' + (sh === 'all' ? 'All-Shift' : 'Shift' + sh) + '.png';
      cv.toBlob(function (b) {
        if (my !== seq || !hidup()) return;
        if (!b) { elPrev.innerHTML = '<div class="empty">Gambar laporan gagal dibuat.</div>'; sibuk(false); return; }
        blob = b; nama = nm;
        if (prevUrl) URL.revokeObjectURL(prevUrl);
        prevUrl = URL.createObjectURL(b);
        elPrev.innerHTML = '<img alt="Laporan penerimaan" style="max-width:100%;border:1px solid #ddd;border-radius:10px" src="' + prevUrl + '">';
        sibuk(false);
      }, 'image/png');
    }).catch(function (e) {
      if (my !== seq || !hidup()) return;
      elPrev.innerHTML = '<div class="empty">Laporan tidak bisa dibuat: ' + esc(e.message || e) + '</div>';
      sibuk(false);   // jangan kunci Download/Bagikan selamanya sesudah error
      fail(e);
    });
  };
  runC('apiGlList', S.token).then(function (gl) {
    if (!hidup() || !elGL) return;
    var cur = elGL.value;
    elGL.innerHTML = '<option value="">— pilih GL —</option>' + (gl || []).map(function (g) { return '<option value="' + esc(g.nama) + '">' + esc(g.nama) + (g.jabatan ? ' · ' + esc(g.jabatan) : '') + '</option>'; }).join('');
    if (cur) elGL.value = cur;
    buat();
  }).catch(function () { buat(); });
  if (elTgl) elTgl.onchange = buat; if (elShift) elShift.onchange = buat; if (elGL) elGL.onchange = buat;
  if (elDl) elDl.onclick = function () { if (!blob) { toast('Laporan belum jadi. Ganti tanggal/shift atau coba lagi.',4000); return; } var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nama; a.click(); };
  if (elShare) elShare.onclick = function () {
    if (!blob) { toast('Laporan belum jadi. Ganti tanggal/shift atau coba lagi.',4000); return; }
    var f = new File([blob], nama, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: nama }).catch(function () {});
    else toast('Bagikan tidak tersedia di browser ini. Pakai Download PNG.');
  };
}
function FCrcvLaporanCanvas(d, tgl, sh) {
  var T = d.total || {}, tangki = (typeof TG !== 'undefined' && TG.data && TG.data.tangki) || [];
  var jalurFlow = ['JALUR 5', 'JALUR 6', 'JALUR 7'].map(function (j) {
    var L = (d._flow || []).filter(function (r) { return String(r.JALUR || '').toUpperCase() === j; })
      .sort(function (a, b) { return (Number(a.START_FLOW != null ? a.START_FLOW : a.FLOW_AWAL) || 0) - (Number(b.START_FLOW != null ? b.START_FLOW : b.FLOW_AWAL) || 0); });
    if (!L.length) return { j: j, aw: null, ak: null };
    return { j: j, aw: Number(L[0].START_FLOW != null ? L[0].START_FLOW : L[0].FLOW_AWAL),
             ak: Number(L[L.length - 1].END_FLOW != null ? L[L.length - 1].END_FLOW : L[L.length - 1].FLOW_AKHIR) };
  });
  var W = 1080, pad = 56;
  /* Penerimaan per vendor dirinci tandon yang menerima: satu tandon = satu baris "PPN  FS11";
   * dua tandon atau lebih = total vendor sekali, bawahnya rincian FS11, FS12, ... */
  var vendorRows = [];
  var pct0 = function (v) { return v == null ? '-' : (v > 0 ? '+' : '') + Number(v).toFixed(2).replace('.', ',') + '%'; };
  var sgn0 = function (v) { return (v > 0 ? '+' : '') + n0(v); };
  (d.perTransportir || []).forEach(function (x) {
    var st = x.perStorage || [];
    var angka = function (v) { return [n0(v.volume), n0(v.volume + v.devTera), sgn0(v.devTera), pct0(v.devTeraPct)]; };
    if (st.length === 1) vendorRows.push([x.label + '  ' + st[0].label].concat(angka(st[0])));
    else if (st.length > 1) {
      vendorRows.push([x.label].concat(angka(x)));
      st.forEach(function (s) { var r = ['    ' + s.label].concat(angka(s)); r._rincian = 1; vendorRows.push(r); });
    } else vendorRows.push([x.label].concat(angka(x)));
    vendorRows.forEach(function (r) { if (!r._rincian) r._b = 1; });
  });
  var rows = 3 + 3 + Math.max(tangki.length, 1) + 3 + vendorRows.length + (d.perPo || []).length;
  var cv = document.createElement('canvas'); cv.width = W; cv.height = 1150 + rows * 42;
  var c = cv.getContext('2d'), y = pad;
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, cv.height);
  c.fillStyle = '#b91c1c'; c.fillRect(0, 0, W, 14);
  var txt = function (s, x, yy, size, bold, color, align) { c.font = (bold ? '700 ' : '400 ') + size + 'px Arial'; c.fillStyle = color || '#111827'; c.textAlign = align || 'left'; c.fillText(s, x, yy); };
  var line = function (col) { c.strokeStyle = col || '#e5e7eb'; c.beginPath(); c.moveTo(pad, y); c.lineTo(W - pad, y); c.stroke(); };
  var sec = function (s) { y += 52; txt(s, pad, y, 27, true, '#b91c1c'); y += 20; line(); y += 4; };
  var pct = function (v) { return v == null ? '-' : (v > 0 ? '+' : '') + Number(v).toFixed(2).replace('.', ',') + '%'; };
  var sgn = function (v) { return (v > 0 ? '+' : '') + n0(v); };
  var table = function (cols, data) {
    y += 38; cols.forEach(function (h) { txt(h[0], h[1], y, 22, true, '#6b7280', h[2]); });
    y += 16; line('#d1d5db');
    data.forEach(function (r) { y += 40; r.forEach(function (v, i) { txt(v, cols[i][1], y, 26, !!r._b, '#111827', cols[i][2]); }); });
    y += 10;
  };
  txt('LAPORAN PENERIMAAN SOLAR', pad, y + 34, 40, true); y += 76;
  txt(fdate(tgl) + ' · ' + (sh === 'all' ? 'All Shift' : 'Shift ' + sh) + ' · PPA Site BIB', pad, y, 28, false, '#6b7280'); y += 26; line();
  table([['', pad, 'left'], ['Liter', 560, 'right'], ['Deviasi', 800, 'right'], ['%', W - pad, 'right']], [
    ['Total penerimaan (all)', n0(T.volume), sgn(T.devTera), pct(T.devTeraPct)],
    ['Deviasi dari DO', '-', sgn(T.devDo), pct(T.devDoPct)],
    ['Ritase', n0(T.ritase), '', '']]);
  sec(sh === 'all' ? 'FLOW AKHIR SHIFT 2' : 'FLOW AKHIR SHIFT');
  table([['Jalur', pad, 'left'], ['Flow akhir', W - pad, 'right']],
    jalurFlow.map(function (x) { return [x.j.replace('JALUR', 'Jalur'), x.ak == null ? '-' : n0(x.ak)]; }));
  sec(sh === 'all' ? 'STOK TANGKI AKHIR SHIFT 2' : 'STOK TANGKI AKHIR SHIFT');
  table([['Tangki', pad, 'left'], ['Stok (L)', W - pad, 'right']],
    tangki.length ? tangki.map(function (t) { return [t.kode || t.nama || '-', n0(t.stockAcuan)]; }) : [['-', '-']]);
  sec('PENERIMAAN PER JALUR');
  table([['Jalur', pad, 'left'], ['Awal', 420, 'right'], ['Akhir', 680, 'right'], ['Total (L)', W - pad, 'right']],
    jalurFlow.map(function (x) { return [x.j.replace('JALUR', 'Jalur'), x.aw == null ? '-' : n0(x.aw), x.ak == null ? '-' : n0(x.ak), x.aw == null ? '-' : n0(x.ak - x.aw)]; }));
  sec('PENERIMAAN PER VENDOR');
  table([['Vendor', pad, 'left'], ['FM (L)', 430, 'right'], ['Actual (L)', 650, 'right'], ['Dev (L)', 850, 'right'], ['%', W - pad, 'right']], vendorRows);
  sec('PENERIMAAN PER PO');
  table([['PO', pad, 'left'], ['FM (L)', 430, 'right'], ['Actual (L)', 650, 'right'], ['Dev (L)', 850, 'right'], ['%', W - pad, 'right']],
    (d.perPo || []).map(function (x) { return [x.label, n0(x.volume), n0(x.volume + x.devTera), sgn(x.devTera), pct(x.devTeraPct)]; }));
  y += 44; line(); y += 36;
  txt('GL Fuel', pad, y, 26, true); txt('Dibuat oleh', W - pad, y, 26, true, '#111827', 'right'); y += 42;
  txt(d._gl || '-', pad, y, 26); txt(d._maker || '-', W - pad, y, 26, false, '#111827', 'right');
  return cv;
}

/* ---------- Monitoring Flow per Jalur ---------- */
function FCpgFlow() {
  if (FCrcvDeny('Monitoring Jalur')) return;
  var today = fuToday(), jam = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Makassar' }).format(new Date()));
  var shift = (jam >= 6 && jam < 18) ? 1 : 2;
  $('#page').innerHTML = FCrcvTabs('fu-flow') + pageH('Monitoring Jalur', '',
    '<input type="date" id="flTgl" value="' + today + '" max="' + today + '"> <select id="flShift"><option value="1"' + (shift === 1 ? ' selected' : '') + '>Shift 1</option><option value="2"' + (shift === 2 ? ' selected' : '') + '>Shift 2</option></select> <button type="button" class="btn ghost" id="flReload">Muat ulang</button>') +
    '<div id="flBody"><div class="empty">Memuat…</div></div>';
  var load = function () {
    var tgl = $('#flTgl').value, sh = Number($('#flShift').value);
    var kosong = function () { return []; };
    Promise.all([
      run('apiFuelList', S.token, 'PENERIMAAN', tgl, tgl),
      run('apiFuelList', S.token, 'TRANSFER', tgl, tgl).catch(kosong),
      run('apiFuelList', S.token, 'NONPO', tgl, tgl).catch(kosong)
    ]).then(function (x) {
      if (S.page !== 'fu-flow') return;
      var rows = [];
      (x[0] || []).forEach(function (r) { rows.push({ k: 'R', r: r }); });
      (x[1] || []).forEach(function (r) { rows.push({ k: 'T', r: r }); });
      (x[2] || []).forEach(function (r) { rows.push({ k: 'N', r: r }); });
      rows = rows.filter(function (t) { return Number(t.r.SHIFT) === sh && t.r.JALUR; })
        .sort(function (a, b) { return (Number(a.r.START_FLOW != null ? a.r.START_FLOW : a.r.FLOW_AWAL) || 0) - (Number(b.r.START_FLOW != null ? b.r.START_FLOW : b.r.FLOW_AWAL) || 0); });
      var jalur = ['JALUR 5', 'JALUR 6', 'JALUR 7'];
      rows.forEach(function (t) { var j = String(t.r.JALUR || '').toUpperCase(); if (jalur.indexOf(j) < 0) jalur.push(j); });
      window._flRows = rows; window._flMeta = { tgl: tgl, sh: sh }; $('#flBody').innerHTML = '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px">' + jalur.map(function (j) {
        var list = rows.filter(function (t) { return String(t.r.JALUR || '').toUpperCase() === j; });
        var tot = 0, sel = 0, prevAkhir = null;
        var trs = list.map(function (t) {
          var r = t.r, awal = Number(r.START_FLOW != null ? r.START_FLOW : r.FLOW_AWAL), akhir = Number(r.END_FLOW != null ? r.END_FLOW : r.FLOW_AKHIR);
          var total = akhir - awal, qdo = t.k === 'R' ? Number(r.KAPASITAS || 0) : total, s = total - qdo;
          if (t.k === 'R') { tot += total; sel += s; }
          var loncat = prevAkhir !== null && awal !== prevAkhir;
          prevAkhir = akhir;
          var nama = t.k === 'R' ? (r.NO_LAMBUNG || r.NOPOL || '-') : (r.DARI || '-') + ' → ' + (r.KE || '-');
          var remark = t.k === 'R'
            ? '<b style="color:' + (!loncat && Number(r.FOTO_COUNT || 0) >= 2 ? '#15803d' : '#b91c1c') + '">' + (!loncat && Number(r.FOTO_COUNT || 0) >= 2 ? 'CLOSE' : 'OPEN') + '</b>'
            : '<b style="color:' + (t.k === 'T' ? '#1d4ed8' : '#b45309') + '">' + (t.k === 'T' ? 'TRANSFER' : 'NON-PO') + '</b>';
          var bg = t.k === 'T' ? 'background:#eff6ff' : t.k === 'N' ? 'background:#fffbeb' : '';
          return '<tr style="' + bg + '"><td><b>' + esc(nama) + '</b></td><td class="r num">' + (t.k === 'R' ? n0(qdo) : '-') + '</td><td>' + esc(t.k === 'R' ? (r.STORAGE || '-') : (r.KE || '-')) + '</td>' +
            '<td class="r num">' + n0(awal) + '</td><td class="r num">' + n0(akhir) + '</td><td class="r num">' + n0(total) + '</td><td class="r num">' + (t.k === 'R' ? (s > 0 ? '+' : '') + n0(s) : '-') + '</td><td>' + remark + '</td></tr>';
        }).join('');
        return '<div class="card"><h3>' + esc(j) + '</h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>FT</th><th class="r">QTY DO</th><th>Storage</th><th class="r">AWAL</th><th class="r">AKHIR</th><th class="r">TOTAL</th><th class="r">SELISIH</th><th>REMARK</th></tr></thead><tbody>' +
          (trs || '<tr><td colspan="8" class="mu">Belum ada penerimaan</td></tr>') +
          '<tr><td colspan="5"><b>Total flow bongkar</b></td><td class="r num"><b>' + n0(tot) + '</b></td><td class="r num"><b>' + (sel > 0 ? '+' : '') + n0(sel) + '</b></td><td></td></tr>' +
          (prevAkhir !== null ? '<tr><td colspan="3" class="mu">AWAL berikutnya</td><td class="r num"><b>' + n0(prevAkhir) + '</b></td><td colspan="4"></td></tr>' : '') +
          '</tbody></table></div></div>';
      }).join('') + '</div>';
    }).catch(fail);
  };
  $('#flTgl').onchange = load; $('#flShift').onchange = load; $('#flReload').onclick = load; load();
}
/* upload foto flow (slot 1) + sample solar (slot 2) + actual BA (slot 3) setelah penerimaan tersimpan.
 * ID langsung dipakai bila pemanggil memberinya (argumen kedua: id / baris tersimpan / hasil apiFuelSave,
 * atau rec.ID saat edit) supaya foto tidak salah tempel ke penerimaan lain yang NO_DOKUMEN-nya sama.
 * Tanpa ID: fallback lama cari NO_DOKUMEN di tanggal itu, dipersempit NOPOL/shift/jalur/storage bila dobel. */
function FCrecvFotoUpload(rec, saved) {
  var f1 = $('#pFotoFlow'), f2 = $('#pFotoSample'), f3 = $('#pFotoBa');
  var files = [[1, f1 && f1.files[0]], [2, f2 && f2.files[0]], [3, f3 && f3.files[0]]].filter(function (x) { return x[1]; });
  if (!files.length) return Promise.resolve();
  rec = rec || {};
  var idDari = function (v) {
    if (v == null || v === '') return '';
    if (Array.isArray(v)) return v.length ? idDari(v[0]) : '';
    if (typeof v === 'object') return idDari(v.ID != null ? v.ID : (v.id != null ? v.id : v.rows));
    var s = String(v);
    return s.indexOf('ROW-') === 0 ? '' : s;
  };
  var unggah = function (id) {
    return Promise.all(files.map(function (x) {
      return new Promise(function (res, rej) {
        var rd = new FileReader();
        rd.onload = function () {
          fetch('/api/fuel/PENERIMAAN/' + encodeURIComponent(id) + '/foto/' + x[0], { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.token }, body: JSON.stringify({ image: rd.result }) })
            .then(function (rr) { if (!rr.ok) throw new Error('Foto gagal diunggah'); return rr.json().catch(function(){return {};}); }).then(function(j){ if (j && j.drive === false) toast('Foto tersimpan di server, Google Drive gagal: ' + (j.driveError || '')); res(); }).catch(rej);
        };
        rd.onerror = rej; rd.readAsDataURL(x[1]);
      });
    }));
  };
  var ids = (Array.isArray(saved) ? saved.map(idDari) : [idDari(saved)]).filter(Boolean);
  if (!ids.length && (idDari(rec.ID) || idDari(rec.id))) ids = [idDari(rec.ID) || idDari(rec.id)];
  if (ids.length) return Promise.all(ids.map(unggah)).then(function () {});
  return run('apiFuelList', S.token, 'PENERIMAAN', rec.TANGGAL, rec.TANGGAL).then(function (rows) {
    var cocok = (rows || []).filter(function (r) { return String(r.NO_DOKUMEN || '') === String(rec.NO_DOKUMEN || ''); });
    ['NOPOL', 'SHIFT', 'JALUR', 'STORAGE'].forEach(function (k) {
      if (cocok.length > 1 && rec[k] != null && rec[k] !== '') {
        var sempit = cocok.filter(function (r) { return String(r[k] == null ? '' : r[k]) === String(rec[k]); });
        if (sempit.length) cocok = sempit;
      }
    });
    if (!cocok.length || !cocok[0].ID) throw new Error('Penerimaan tidak ditemukan untuk upload foto');
    return unggah(cocok[0].ID);
  });
}

/* Ambil foto tersimpan sebagai object URL. 404 = belum ada foto; error lain dilempar. */
function FCfotoAmbil(url) {
  return fetch(url + '?v=' + Date.now(), { headers: { authorization: 'Bearer ' + S.token }, cache: 'no-store' }).then(function (rr) {
    if (rr.status === 404) return null;
    if (!rr.ok) return rr.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || 'Foto gagal dimuat'); });
    return rr.blob().then(function (b) { return URL.createObjectURL(b); });
  });
}
function FCfotoUrlPenerimaan(id, slot) { return '/api/fuel/PENERIMAAN/' + encodeURIComponent(id) + '/foto/' + slot; }
function FCfotoUrlDraft(id, slot) { return '/api/recv-draft/' + encodeURIComponent(id) + '/foto/' + slot; }
/* Unggah berurutan; berhenti di kegagalan pertama supaya slot yang sudah berhasil tetap tersimpan. */
function FCfotoUnggah(prefix, files) {
  return files.reduce(function (chain, x) {
    return chain.then(function () {
      return new Promise(function (res, rej) {
        var rd = new FileReader();
        rd.onload = function () {
          fetch(prefix + x[0], { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.token }, body: JSON.stringify({ image: rd.result }) })
            .then(function (rr) {
              if (rr.ok) return res();
              return rr.json().catch(function () { return {}; }).then(function (j) { rej(new Error(j.error || 'Foto gagal diunggah')); });
            }).catch(rej);
        };
        rd.onerror = function () { rej(new Error('Foto gagal dibaca')); };
        rd.readAsDataURL(x[1]);
      });
    });
  }, Promise.resolve());
}
/* Form edit penerimaan / buka draft: foto tersimpan tampil lagi (tidak terlihat hilang).
   Memilih file baru hanya mengganti pratinjau; foto lama di server tetap sampai upload berhasil. */
function FCfotoIsiForm(r) {
  if (!r || (!r.ID && !r._DRAFT_ID)) return;
  [[1, 'pFotoFlow'], [2, 'pFotoSample'], [3, 'pFotoBa']].forEach(function (x) {
    var url = r.ID ? FCfotoUrlPenerimaan(r.ID, x[0]) : FCfotoUrlDraft(r._DRAFT_ID, x[0]);
    FCfotoAmbil(url).then(function (src) {
      if (!src) return;
      var inp = document.getElementById(x[1]), th = document.getElementById(x[1] + 'Th'), nm = document.getElementById(x[1] + 'Nm');
      if (!inp || !th || (inp.files && inp.files[0])) { URL.revokeObjectURL(src); return; }   // user sudah memilih foto baru
      th.src = src; th.classList.remove('hidden');
      var ic = th.parentNode.querySelector('.foto-ic'); if (ic) ic.classList.add('hidden');
      if (nm) nm.textContent = 'Foto tersimpan — klik untuk ganti';
    }).catch(function () { /* foto gagal dimuat tidak menghalangi edit data */ });
  });
}

/* Detail penerimaan: foto dipencet -> tampilan besar + Edit/Ganti + Hapus.
   Foto lama tetap tampil sampai foto baru berhasil tersimpan di server. */
function FCfotoEdit(row, awalSlot) {
  var labels = { 1: 'Foto Flow', 2: 'Foto Sample Solar', 3: 'Foto Actual BA' };
  var st = [1, 2, 3].map(function (slot) { return { slot: slot, label: labels[slot], url: null, ada: false, file: null, fileUrl: null, gagal: '' }; });
  var aktif = st.filter(function (x) { return x.slot === Number(awalSlot); })[0] || st[0];
  modal('Foto penerimaan',
    '<p class="mu">Dokumen ' + esc(row.NO_DOKUMEN || '-') + ' · foto tersimpan: <b id="feCount">…</b>/3. Klik foto untuk melihat besar.</p>' +
    '<div id="feBig"></div>' +
    '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:12px" id="feThumbs"></div>' +
    '<div id="feErr" class="neg" style="margin-top:10px"></div>',
    '<button type="button" class="btn ghost" data-close>Tutup</button><span class="sp"></span><button type="button" class="btn" id="feSave">Simpan foto</button>');
  var md = $('#modalRoot .modal'); if (md) md.classList.add('m-lg');
  var err = function (m) { var e = $('#feErr'); if (e) e.textContent = m || ''; };
  var hitung = function () {
    var n = st.filter(function (x) { return x.ada; }).length;
    row.FOTO_COUNT = n;
    var c = $('#feCount'); if (c) c.textContent = n;
  };
  var draw = function () {
    hitung();
    var x = aktif, src = x.fileUrl || x.url;
    $('#feBig').innerHTML =
      '<div style="border:1px solid var(--border);border-radius:12px;padding:12px;background:var(--surface)">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px"><b>' + esc(x.label) + '</b>' +
      '<span style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<label class="btn ghost sm" style="cursor:pointer">' + (x.ada ? 'Edit / Ganti foto' : 'Tambah foto') +
      '<input type="file" id="feFile" accept="image/*" class="hidden"></label>' +
      (x.ada ? '<button type="button" class="btn ghost sm danger" id="feDel">Hapus</button>' : '') +
      '</span></div>' +
      (src ? '<img src="' + src + '" alt="' + esc(x.label) + '" style="display:block;width:100%;max-height:55vh;object-fit:contain;border-radius:8px;background:#111">'
           : '<div class="empty">Belum ada ' + esc(x.label) + '</div>') +
      (x.file ? '<div class="mu" style="margin-top:8px">Foto baru belum tersimpan — klik Simpan foto. Foto lama tetap ada sampai simpan berhasil.</div>' : '') +
      (x.gagal ? '<div class="neg" style="margin-top:8px">' + esc(x.gagal) + ' Foto lama tetap tampil; klik Simpan foto untuk mencoba lagi.</div>' : '') +
      '</div>';
    $('#feThumbs').innerHTML = st.map(function (y) {
      var s2 = y.fileUrl || y.url;
      return '<button type="button" data-fe-slot="' + y.slot + '" style="border:' + (y === aktif ? '2px' : '1px') + ' solid ' + (y === aktif ? 'var(--accent,#c2410c)' : 'var(--border)') +
        ';border-radius:12px;padding:8px;background:var(--surface);cursor:pointer;text-align:left;min-width:0">' +
        (s2 ? '<img src="' + s2 + '" alt="" style="display:block;width:100%;height:110px;object-fit:cover;border-radius:8px">'
            : '<span style="display:flex;height:110px;align-items:center;justify-content:center;color:var(--muted);border:1px dashed var(--border);border-radius:8px">Belum ada foto</span>') +
        '<b style="display:block;margin-top:7px">' + esc(y.label) + '</b><small class="mu">' + (y.file ? 'Foto baru belum tersimpan' : y.ada ? 'Tersimpan' : 'Kosong') + '</small></button>';
    }).join('');
    document.querySelectorAll('[data-fe-slot]').forEach(function (b) {
      b.onclick = function () { aktif = st[Number(b.dataset.feSlot) - 1]; err(''); draw(); };
    });
    var inp = $('#feFile');
    if (inp) inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      if (x.fileUrl) URL.revokeObjectURL(x.fileUrl);
      x.file = f; x.fileUrl = URL.createObjectURL(f); x.gagal = ''; err(''); draw();
    };
    var del = $('#feDel');
    if (del) del.onclick = function () {
      if (!confirm('Hapus ' + x.label + ' tersimpan?')) return;
      del.disabled = true;
      fetch(FCfotoUrlPenerimaan(row.ID, x.slot), { method: 'DELETE', headers: { authorization: 'Bearer ' + S.token } })
        .then(function (rr) {
          if (rr.ok) return;
          return rr.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || 'Foto gagal dihapus'); });
        }).then(function () {
          if (x.url) URL.revokeObjectURL(x.url);
          x.url = null; x.ada = false; err(''); draw(); rcClear(); if (S.page === 'fu-recv') pgRecv();
          toast(x.label + ' dihapus');
        }).catch(function (e) { err(e.message); draw(); });
    };
  };
  draw();
  st.forEach(function (x) {
    FCfotoAmbil(FCfotoUrlPenerimaan(row.ID, x.slot)).then(function (src) {
      if (!src) return;
      if (x.url) URL.revokeObjectURL(x.url);
      x.url = src; x.ada = true; draw();
    }).catch(function (e) { err(e.message); });
  });
  $('#feSave').onclick = function () {
    var pending = st.filter(function (x) { return x.file; });
    if (!pending.length) { err('Pilih foto baru dulu lewat Edit / Ganti foto.'); return; }
    var btn = this; btn.disabled = true; err('');
    pending.reduce(function (chain, x) {
      return chain.then(function () {
        return FCfotoUnggah('/api/fuel/PENERIMAAN/' + encodeURIComponent(row.ID) + '/foto/', [[x.slot, x.file]])
          .then(function () { return FCfotoAmbil(FCfotoUrlPenerimaan(row.ID, x.slot)); })
          .then(function (src) {
            if (!src) throw new Error(x.label + ' belum terbaca setelah disimpan.');
            if (x.url) URL.revokeObjectURL(x.url);
            if (x.fileUrl) URL.revokeObjectURL(x.fileUrl);
            x.url = src; x.ada = true; x.file = null; x.fileUrl = null; x.gagal = ''; draw();
          })
          .catch(function (e) {
            x.gagal = e.message;
            if (x.fileUrl) { URL.revokeObjectURL(x.fileUrl); x.fileUrl = null; }   // pratinjau kembali ke foto lama
            draw();
            throw e;
          });
      });
    }, Promise.resolve()).then(function () {
      rcClear(); if (S.page === 'fu-recv') pgRecv();
      toast('Foto tersimpan'); draw();
    }).catch(function (e) { err(e.message); }).finally(function () { btn.disabled = false; });
  };
}
function FCsoundingModal() {
  modal('Sounding Akhir — closing stok maintank', '<div id="snBody"><div class="empty">Memuat…</div></div>');
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  run('apiClosingInfo', S.token).then(function (I) { FCsndDraw(I, F.sndSlot || 0); })
    .catch(function (e) { var b = $('#snBody'); if (b) b.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}
function FCflowEmbed() {
  var box = $('#rvFlow'); if (!box) return;
  var today = fuToday(), jam = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Makassar' }).format(new Date()));
  var shift = (jam >= 6 && jam < 18) ? 1 : 2;
  box.innerHTML = '<div class="card" data-noxp><h3><span>Monitoring Jalur</span></h3><div id="flBody"><div class="empty">Memuat…</div></div></div>';
  var load = function () {
    var tgl = ($('#rvB') && $('#rvB').value) || today, sh = Number(($('#rvShift') && $('#rvShift').value) || shift), kosong = function () { return []; };
    Promise.all([run('apiFuelList', S.token, 'PENERIMAAN', tgl, tgl),
      run('apiFuelList', S.token, 'TRANSFER', tgl, tgl).catch(kosong),
      run('apiFuelList', S.token, 'NONPO', tgl, tgl).catch(kosong)]).then(function (x) {
      if (!$('#flBody')) return;
      var rows = [];
      (x[0] || []).forEach(function (r) { rows.push({ k: 'R', r: r }); });
      (x[1] || []).forEach(function (r) { rows.push({ k: 'T', r: r }); });
      (x[2] || []).forEach(function (r) { rows.push({ k: 'N', r: r }); });
      rows = rows.filter(function (t) { return Number(t.r.SHIFT) === sh && t.r.JALUR; })
        .sort(function (a, b) { return (Number(a.r.START_FLOW != null ? a.r.START_FLOW : a.r.FLOW_AWAL) || 0) - (Number(b.r.START_FLOW != null ? b.r.START_FLOW : b.r.FLOW_AWAL) || 0); });
      window._flRows = rows; window._flMeta = { tgl: tgl, sh: sh }; $('#flBody').innerHTML = '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px">' + ['JALUR 5', 'JALUR 6', 'JALUR 7'].map(function (j) {
        var list = rows.filter(function (t) { return String(t.r.JALUR || '').toUpperCase() === j; });
        var tot = 0, sel = 0, prev = null;
        var trs = list.map(function (t) {
          var r = t.r, awal = Number(r.START_FLOW != null ? r.START_FLOW : r.FLOW_AWAL), akhir = Number(r.END_FLOW != null ? r.END_FLOW : r.FLOW_AKHIR);
          var total = akhir - awal, qdo = t.k === 'R' ? Number(r.KAPASITAS || 0) : total, sd = total - qdo;
          if (t.k === 'R') { tot += total; sel += sd; }
          var loncat = prev !== null && awal !== prev; prev = akhir;
          var nama = t.k === 'R' ? (r.NO_LAMBUNG || r.NOPOL || '-') : (r.DARI || '-') + ' → ' + (r.KE || '-');
          var remark = t.k === 'R' ? '<b style="color:' + (!loncat && Number(r.FOTO_COUNT || 0) >= 2 ? '#15803d' : '#b91c1c') + '">' + (!loncat && Number(r.FOTO_COUNT || 0) >= 2 ? 'CLOSE' : 'OPEN') + '</b>'
            : '<b style="color:' + (t.k === 'T' ? '#1d4ed8' : '#b45309') + '">' + (t.k === 'T' ? 'TRANSFER' : 'NON-PO') + '</b>';
          return '<tr style="' + (t.k === 'T' ? 'background:#eff6ff' : t.k === 'N' ? 'background:#fffbeb' : '') + '"><td><b>' + esc(nama) + '</b></td><td class="r num">' + (t.k === 'R' ? n0(qdo) : '-') + '</td><td>' + esc(t.k === 'R' ? (r.STORAGE || '-') : (r.KE || '-')) + '</td><td class="r num">' + n0(awal) + '</td><td class="r num">' + n0(akhir) + '</td><td class="r num">' + n0(total) + '</td><td class="r num">' + (t.k === 'R' ? (sd > 0 ? '+' : '') + n0(sd) : '-') + '</td><td>' + remark + '</td></tr>';
        }).join('');
        return '<div style="min-width:0"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 8px"><h4 style="margin:0">' + j + '</h4><button type="button" class="btn ghost sm" data-exp="' + j + '">\u2b07 Export</button></div><div class="tbl-wrap"><table class="dense"><thead><tr><th>FT</th><th class="r">QTY DO</th><th>Storage</th><th class="r">AWAL</th><th class="r">AKHIR</th><th class="r">TOTAL</th><th class="r">SELISIH</th><th>REMARK</th></tr></thead><tbody>' +
          (trs || '<tr><td colspan="8" class="mu">Belum ada penerimaan</td></tr>') +
          '<tr><td colspan="5"><b>Total flow bongkar</b></td><td class="r num"><b>' + n0(tot) + '</b></td><td class="r num"><b>' + (sel > 0 ? '+' : '') + n0(sel) + '</b></td><td></td></tr>' +
          (prev !== null ? '<tr><td colspan="3" class="mu">AWAL berikutnya</td><td class="r num"><b>' + n0(prev) + '</b></td><td colspan="4"></td></tr>' : '') + '</tbody></table></div></div>';
      }).join('') + '</div>';
    $('#flBody').querySelectorAll('[data-exp]').forEach(function (b) { b.onclick = function () {
        var j = b.dataset.exp, L = (window._flRows || []).filter(function (t) { return String(t.r.JALUR || '').toUpperCase() === j; });
        var prevCsv = null;
        var csv = 'FT,QTY DO,Storage,AWAL,AKHIR,TOTAL,SELISIH,REMARK\n' + L.map(function (t) { var r = t.r, aw = Number(r.START_FLOW != null ? r.START_FLOW : r.FLOW_AWAL), ak = Number(r.END_FLOW != null ? r.END_FLOW : r.FLOW_AKHIR), tot = ak - aw, qdo = t.k === 'R' ? Number(r.KAPASITAS || 0) : tot;
          var loncatCsv = prevCsv !== null && aw !== prevCsv; prevCsv = ak;
          return [(t.k === 'R' ? (r.NO_LAMBUNG || r.NOPOL || '-') : (r.DARI || '-') + '>' + (r.KE || '-')), t.k === 'R' ? qdo : '', t.k === 'R' ? (r.STORAGE || '-') : (r.KE || '-'), aw, ak, tot, t.k === 'R' ? tot - qdo : '', t.k === 'R' ? (!loncatCsv && Number(r.FOTO_COUNT || 0) >= 2 ? 'CLOSE' : 'OPEN') : t.k === 'T' ? 'TRANSFER' : 'NON-PO'].join(','); }).join('\n');
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'monitoring-' + j.toLowerCase().replace(' ', '-') + '-' + window._flMeta.tgl + '-shift' + window._flMeta.sh + '.csv'; a.click(); URL.revokeObjectURL(a.href);
      }; });
    }).catch(function (e) { var b = $('#flBody'); if (b) b.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  };
  load();
}

(function(){ if(typeof document==='undefined'||!document.createElement||!document.head) return; var st=document.createElement('style'); st.id='fc-full-style';
st.textContent='body.md-field .side,body.md-field .sb-back,body.md-field #hamBtn{display:none!important}body.md-field .shell{margin-left:0!important;width:100%!important}body.md-field main{max-width:none!important;width:100%}body.md-field .seg.rcv-tabs{display:flex!important;max-width:520px}';
document.head.appendChild(st); })();

(function(){ if(typeof document==='undefined'||!document.createElement||!document.head) return;
var st=document.createElement('style');
st.textContent='body.md-field #fc-brand-top{display:flex!important}body.md-field header.top .crumb{display:none!important}'
+ '#rvFlow #flBody{padding:2px 16px 16px}#flBody table{font-size:11.5px;width:100%}#flBody td,#flBody th{padding:5px 3px;white-space:nowrap}'
+ '#flBody .tbl-wrap{overflow-x:auto;max-width:100%}';
document.head.appendChild(st);
var pasang=function(){ if(document.getElementById('fc-brand-top')) return; var top=document.querySelector('header.top'); if(!top) return;
  var b=document.createElement('div'); b.id='fc-brand-top';
  var lg=document.getElementById('lgLogo');
  b.innerHTML=(lg&&lg.src?'<img alt="" src="'+lg.src+'" style="height:30px;width:auto">':'')
    +'<span style="display:flex;flex-direction:column;line-height:1.15"><b style="font-size:18px">FuelCenter</b><small style="color:#6b7280;font-size:10px;letter-spacing:.08em">PT PUTRA PERKASA ABADI</small></span>';
  b.style.cssText='display:none;align-items:center;gap:10px;margin-right:16px';
  top.insertBefore(b, top.firstChild); };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',pasang); else pasang(); })();
