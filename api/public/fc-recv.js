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
function FCmodePages(base) { return FCfieldRecv() ? (FCterimaUrl() ? ['fu-recv'] : ['fu-tangki']) : base; }
/** field receivers reuse the phone layout of Transfer mode (full-screen modal, sticky buttons, no sidebar) */
function FCbodyClasses() {
  var f = FCfieldRecv();
  document.body.classList.toggle('md-field', f);
  if (f) document.body.classList.add('md-trf');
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
  $('#page').innerHTML = pageH('PENERIMAAN', 'Tanggal hari ini atau kemarin. Edit data lewat admin.', '<button class="btn ghost" id="rvClose">Stok akhir shift</button> <button class="btn-add" id="rvAdd"><i>+</i>Form Penerimaan</button>') +
    '<div class="card"><h3><span>PENERIMAAN SAYA (hari ini &amp; kemarin)</span><span class="tools"><button class="btn ghost sm" id="rvReload">Muat ulang</button></span></h3><div id="rvMine"><div class="empty">Memuat…</div></div></div>' +
    '<div id="rvRekap"></div>';
  $('#rvAdd').onclick = FCrecvNew;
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
  var d = FCdraftRead();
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
